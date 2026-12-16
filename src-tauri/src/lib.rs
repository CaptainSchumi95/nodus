mod commands;
mod copilot;
mod watcher;

use std::path::Path;
use std::sync::Arc;

use nodus_core::command::BusEvent;
use nodus_core::storage::load_project;
use nodus_core::storage::showcase::{create_showcase_project, init_showcase_workspace};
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
        .setup(|app| {
            let app_data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("nodus"));
            let showcase_dir = app_data.join("showcase").join("ecommerce-platform");

            let (project, ws_dir) = load_or_init_showcase(&showcase_dir);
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
            commands::save_text_file,
            commands::save_binary_base64_file,
            commands::read_workspace_file,
            commands::save_workspace_file,
            commands::run_python_script,
            commands::copilot_chat,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nodus");
}

fn load_or_init_showcase(dir: &Path) -> (nodus_core::model::Project, Option<std::path::PathBuf>) {
    if dir.join("nodus.toml").exists() {
        if let Ok(p) = load_project(dir) {
            return (p, Some(dir.to_path_buf()));
        }
    }
    match init_showcase_workspace(dir) {
        Ok(p) => (p, Some(dir.to_path_buf())),
        Err(err) => {
            tracing::warn!("Could not initialize showcase on disk ({err}); using in-memory project");
            (create_showcase_project(), None)
        }
    }
}
