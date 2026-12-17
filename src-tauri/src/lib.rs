mod auth;
mod commands;
mod copilot;
mod mcp_clients;
mod watcher;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use nodus_core::command::BusEvent;
use nodus_core::git;
use nodus_core::model::Project;
use nodus_core::storage::{load_project, save_project};
use nodus_mcp::{serve_http_with_fallback, EngineState};
use tauri::{Emitter, Manager};
use tokio::sync::Mutex;

use crate::commands::AppState;
use crate::watcher::start_workspace_watcher;

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;

            let app_data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("nodus"));
            let showcase_dir = app_data.join("showcase").join("ecommerce-platform");

            let (project, ws_dir) = init_empty_draft_workspace(&app_data);
            let engine = EngineState::shared(project, ws_dir.clone(), true);

            let mut rx = {
                let st = tauri::async_runtime::block_on(engine.read());
                st.event_tx.subscribe()
            };

            let bound_port = tauri::async_runtime::block_on(serve_http_with_fallback(
                engine.clone(),
                4812,
            ))
            .unwrap_or(4812);
            tracing::info!("Nodus embedded MCP server running on http://127.0.0.1:{bound_port}");

            let watcher = ws_dir.as_ref().and_then(|dir| {
                start_workspace_watcher(app.handle().clone(), engine.clone(), dir.clone()).ok()
            });

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                while let Ok(ev) = rx.recv().await {
                    match &ev {
                        BusEvent::StateDelta { .. } => {
                            let _ = app_handle.emit("nodus://state-delta", &ev);
                        }
                        BusEvent::AiActivity { .. } => {
                            let _ = app_handle.emit("nodus://ai-activity", &ev);
                        }
                    }
                }
            });

            app.manage(AppState {
                engine,
                watcher: Arc::new(Mutex::new(watcher)),
                showcase_dir,
                app_data_dir: app_data,
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_state,
            commands::execute_command,
            commands::execute_batch,
            commands::undo,
            commands::redo,
            commands::undo_last_ai_batch,
            commands::open_workspace,
            commands::create_workspace,
            commands::list_known_workspaces,
            commands::delete_workspace,
            commands::reset_showcase,
            commands::get_diagram_dsl,
            commands::apply_diagram_dsl,
            commands::get_xray_impact,
            commands::run_linter_cmd,
            commands::apply_quick_fix_cmd,
            commands::git_init_cmd,
            commands::git_status_cmd,
            commands::git_commit_cmd,
            commands::git_branches_cmd,
            commands::git_checkout_cmd,
            commands::git_log_cmd,
            commands::git_visual_diff_cmd,
            commands::git_push_or_publish,
            commands::export_svg_cmd,
            commands::export_plantuml_cmd,
            commands::get_valid_archimate_relations,
            commands::import_archimate_file,
            commands::export_archimate_xml_cmd,
            commands::export_archimate_report_cmd,
            commands::save_text_file,
            commands::save_binary_base64_file,
            commands::read_workspace_file,
            commands::save_workspace_file,
            commands::run_python_script,
            commands::copilot_chat,
            commands::list_provider_models,
            commands::get_auth_status,
            commands::set_provider_api_key,
            commands::delete_provider_api_key,
            commands::start_openrouter_oauth,
            commands::start_chatgpt_oauth,
            commands::sign_out_openrouter,
            commands::sign_out_chatgpt,
            commands::get_mcp_client_statuses,
            commands::get_mcp_command_info,
            commands::connect_mcp_client,
            commands::disconnect_mcp_client,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nodus");
}

fn init_empty_draft_workspace(app_data: &Path) -> (Project, Option<PathBuf>) {
    let drafts_dir = app_data.join("drafts");
    if drafts_dir.is_dir() {
        if let Ok(entries) = std::fs::read_dir(&drafts_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                let is_untitled = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|name| name.starts_with("untitled-"));
                if is_untitled && path.is_dir() {
                    if let Ok(existing) = load_project(&path) {
                        if existing.elements.is_empty() && existing.diagrams.is_empty() {
                            let _ = std::fs::remove_dir_all(&path);
                        }
                    }
                }
            }
        }
    }

    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let base_name = format!("untitled-{stamp}");
    let mut candidate = drafts_dir.join(&base_name);
    let mut idx = 2usize;
    while candidate.exists() {
        candidate = drafts_dir.join(format!("{base_name}-{idx}"));
        idx += 1;
    }

    let mut project = Project::new("Untitled Project");
    project.version = "0.1.0".to_string();

    if let Err(err) = std::fs::create_dir_all(&candidate) {
        tracing::warn!("Could not create empty draft folder ({err}); using in-memory project");
        return (project, None);
    }
    if let Err(err) = save_project(&project, &candidate) {
        tracing::warn!("Could not save empty draft project ({err}); using in-memory project");
        return (project, None);
    }
    if let Err(err) = git::git_init(&candidate) {
        tracing::warn!("Could not initialize git in draft folder: {err}");
    } else {
        let _ = git::git_commit(&candidate, "chore: initialize empty workspace");
    }

    (project, Some(candidate))
}
