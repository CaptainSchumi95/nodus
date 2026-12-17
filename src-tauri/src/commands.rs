use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command as StdCommand;
use std::sync::Arc;

use base64::Engine as _;
use nodus_core::archimate::matrix::allowed_relations;
use nodus_core::archimate::report::{
    export_archimate_html_report, export_archimate_markdown_report,
};
use nodus_core::archimate::xml::{
    export_archimate_exchange, export_archimate_native, import_archimate_xml,
};
use nodus_core::archimate::{ArchiConcept, ArchiRelationKind, ProjectMode};
use nodus_core::command::{ActorTag, AiAttribution, Command, CommandOutcome};
use nodus_core::diagram::DiagramKind;
use nodus_core::dsl;
use nodus_core::export::{export_plantuml, export_svg, SvgTheme};
use nodus_core::git::{self, GitCommitInfo, GitStatusReport, VisualDiffReport};
use nodus_core::linter::{apply_quick_fix, run_linter, Diagnostic, QuickFix};
use nodus_core::model::{slugify, Project, XRayImpact};
use nodus_core::storage::archimate_showcase::init_archimate_showcase_workspace;
use nodus_core::storage::showcase::init_showcase_workspace;
use nodus_core::storage::{list_workspace_files, load_project, save_project};
use nodus_mcp::{AiLogEntry, SharedEngine};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::auth::{self, AuthStatus};
use crate::copilot::{self, CopilotConfig, CopilotMessage, CopilotResponse, ModelOption};
use crate::mcp_clients::{self, McpClientStatus, McpCommandInfo};
use crate::watcher::{start_workspace_watcher, WorkspaceWatcher};

pub struct AppState {
    pub engine: SharedEngine,
    pub watcher: Arc<Mutex<Option<WorkspaceWatcher>>>,
    pub showcase_dir: PathBuf,
    pub app_data_dir: PathBuf,
}

#[derive(Debug, Serialize)]
pub struct WorkspaceSummary {
    pub name: String,
    pub path: String,
    pub mode: ProjectMode,
    pub description: String,
    pub diagram_count: usize,
    pub element_count: usize,
    pub updated_at_ms: u64,
}

#[derive(Debug, Serialize)]
pub struct AppStateSnapshot {
    pub project: Project,
    pub can_undo: bool,
    pub can_redo: bool,
    pub can_undo_ai: bool,
    pub last_ai_label: Option<String>,
    pub ai_attributions: BTreeMap<Uuid, AiAttribution>,
    pub ai_log: Vec<AiLogEntry>,
    pub mcp_port: u16,
    pub workspace_dir: Option<String>,
    pub workspace_files: Vec<String>,
    pub git_status: Option<GitStatusReport>,
}

async fn build_snapshot(engine: &SharedEngine) -> AppStateSnapshot {
    let st = engine.read().await;
    let workspace_dir = st
        .workspace_dir
        .as_ref()
        .map(|p| p.to_string_lossy().to_string());
    let workspace_files = st
        .workspace_dir
        .as_deref()
        .and_then(|d| list_workspace_files(d).ok())
        .unwrap_or_default();
    let git_status = st
        .workspace_dir
        .as_deref()
        .and_then(|d| git::git_status(d).ok());

    AppStateSnapshot {
        project: st.bus.project().clone(),
        can_undo: st.bus.can_undo(),
        can_redo: st.bus.can_redo(),
        can_undo_ai: st.bus.can_undo_ai(),
        last_ai_label: st.bus.last_ai_label().map(|s| s.to_string()),
        ai_attributions: st.ai_attributions().clone(),
        ai_log: st.ai_log.clone(),
        mcp_port: st.mcp_port,
        workspace_dir,
        workspace_files,
        git_status,
    }
}

#[tauri::command]
pub async fn get_app_state(state: State<'_, AppState>) -> Result<AppStateSnapshot, String> {
    Ok(build_snapshot(&state.engine).await)
}

#[tauri::command]
pub async fn execute_command(
    state: State<'_, AppState>,
    command: Command,
    actor: Option<ActorTag>,
) -> Result<CommandOutcome, String> {
    let mut st = state.engine.write().await;
    st.execute(actor.unwrap_or(ActorTag::Human), command)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn execute_batch(
    state: State<'_, AppState>,
    label: String,
    commands: Vec<Command>,
    actor: Option<ActorTag>,
) -> Result<CommandOutcome, String> {
    let mut st = state.engine.write().await;
    st.execute_batch(actor.unwrap_or(ActorTag::Human), label, commands)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn undo(state: State<'_, AppState>) -> Result<CommandOutcome, String> {
    let mut st = state.engine.write().await;
    st.undo().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn redo(state: State<'_, AppState>) -> Result<CommandOutcome, String> {
    let mut st = state.engine.write().await;
    st.redo().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn undo_last_ai_batch(state: State<'_, AppState>) -> Result<CommandOutcome, String> {
    let mut st = state.engine.write().await;
    st.undo_last_ai_batch().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<AppStateSnapshot, String> {
    let dir = PathBuf::from(&path);
    let project = load_project(&dir).map_err(|e| e.to_string())?;
    {
        let mut st = state.engine.write().await;
        st.workspace_dir = Some(dir.clone());
        st.execute(ActorTag::System, Command::ReplaceProject { project })
            .map_err(|e| e.to_string())?;
    }
    restart_watcher(&app, &state, dir).await?;
    Ok(build_snapshot(&state.engine).await)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn create_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
    name: String,
    description: Option<String>,
    showcase: bool,
    initial_diagram: Option<DiagramKind>,
    mode: Option<ProjectMode>,
) -> Result<AppStateSnapshot, String> {
    let trimmed_name = if name.trim().is_empty() {
        "Nodus Project".to_string()
    } else {
        name.trim().to_string()
    };
    let studio_mode = mode.unwrap_or(ProjectMode::Modeling);

    let dir = match path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => PathBuf::from(p),
        None => {
            let base_root = state.app_data_dir.join("projects");
            let base_slug = slugify(&trimmed_name);
            let mut candidate = base_root.join(&base_slug);
            let mut idx = 2usize;
            while candidate.exists() {
                candidate = base_root.join(format!("{base_slug}-{idx}"));
                idx += 1;
            }
            candidate
        }
    };

    let project = if showcase {
        if studio_mode == ProjectMode::ArchiMate {
            init_archimate_showcase_workspace(&dir).map_err(|e| e.to_string())?
        } else {
            init_showcase_workspace(&dir).map_err(|e| e.to_string())?
        }
    } else {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut p = if studio_mode == ProjectMode::ArchiMate {
            Project::new_archimate(&trimmed_name)
        } else {
            Project::new(&trimmed_name)
        };
        if let Some(desc) = description {
            p.description = desc.trim().to_string();
        }
        if let Some(kind) = initial_diagram {
            let diag_name = match kind {
                DiagramKind::Class => "Class Diagram",
                DiagramKind::UseCase => "Use Case Diagram",
                DiagramKind::Sequence => "Sequence Diagram",
                DiagramKind::Activity => "Activity Diagram",
                DiagramKind::StateMachine => "State Machine",
                DiagramKind::Component => "Component Diagram",
                DiagramKind::Bpmn => "BPMN Process",
                DiagramKind::ErikssonPenker => "Eriksson-Penker Process",
                DiagramKind::ArchiMateView => "Architecture View",
                DiagramKind::ArchiMateSketch => "Architecture Sketch",
            };
            let d = nodus_core::diagram::Diagram::new(diag_name, kind, slugify(diag_name));
            let did = d.id;
            p.diagrams.insert(did, d);
            p.default_diagram_id = Some(did);
        }
        save_project(&p, &dir).map_err(|e| e.to_string())?;
        git::git_init(&dir).map_err(|e| e.to_string())?;
        let _ = git::git_commit(&dir, "chore: initialize project");
        p
    };
    {
        let mut st = state.engine.write().await;
        st.workspace_dir = Some(dir.clone());
        st.execute(ActorTag::System, Command::ReplaceProject { project })
            .map_err(|e| e.to_string())?;
    }
    restart_watcher(&app, &state, dir).await?;
    Ok(build_snapshot(&state.engine).await)
}

fn dir_updated_at_ms(dir: &Path) -> u64 {
    let manifest = dir.join("nodus.toml");
    let meta = std::fs::metadata(&manifest).or_else(|_| std::fs::metadata(dir));
    meta.ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn norm_path_key(p: &Path) -> String {
    let raw = std::fs::canonicalize(p)
        .unwrap_or_else(|_| p.to_path_buf())
        .to_string_lossy()
        .replace('\\', "/");
    let trimmed = raw.strip_prefix("//?/").unwrap_or(&raw);
    if cfg!(windows) {
        trimmed.to_ascii_lowercase()
    } else {
        trimmed.to_string()
    }
}

#[tauri::command]
pub async fn list_known_workspaces(
    state: State<'_, AppState>,
    extra_paths: Option<Vec<String>>,
) -> Result<Vec<WorkspaceSummary>, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    let projects_root = state.app_data_dir.join("projects");
    if projects_root.is_dir() {
        if let Ok(entries) = std::fs::read_dir(&projects_root) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() && p.join("nodus.toml").is_file() {
                    candidates.push(p);
                }
            }
        }
    }
    if let Some(extras) = extra_paths {
        for raw in extras {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let p = PathBuf::from(trimmed);
            if p.is_dir() && p.join("nodus.toml").is_file() {
                candidates.push(p);
            }
        }
    }

    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for dir in candidates {
        let key = norm_path_key(&dir);
        if !seen.insert(key) {
            continue;
        }
        let dir_norm = dir.to_string_lossy().replace('\\', "/").to_ascii_lowercase();
        if let Ok(proj) = load_project(&dir) {
            if dir_norm.contains("/drafts/untitled-")
                && proj.elements.is_empty()
                && proj.diagrams.is_empty()
            {
                continue;
            }
            out.push(WorkspaceSummary {
                name: proj.name,
                path: dir.to_string_lossy().to_string(),
                mode: proj.mode,
                description: proj.description,
                diagram_count: proj.diagrams.len(),
                element_count: proj.elements.len(),
                updated_at_ms: dir_updated_at_ms(&dir),
            });
        }
    }
    out.sort_by_key(|a| std::cmp::Reverse(a.updated_at_ms));
    Ok(out)
}

#[tauri::command]
pub async fn delete_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<bool, String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Ok(false);
    }
    let canon_target = std::fs::canonicalize(&target).map_err(|e| e.to_string())?;
    let allowed_roots = [
        state.app_data_dir.join("projects"),
        state.app_data_dir.join("drafts"),
    ];
    let is_managed = allowed_roots.iter().any(|root| {
        std::fs::canonicalize(root)
            .map(|cr| canon_target.starts_with(&cr) && canon_target != cr)
            .unwrap_or(false)
    });
    if !is_managed {
        return Err(
            "Only workspaces inside Nodus's managed projects directory can be deleted from the dashboard."
                .into(),
        );
    }

    let was_current = {
        let st = state.engine.read().await;
        st.workspace_dir
            .as_deref()
            .is_some_and(|cur| norm_path_key(cur) == norm_path_key(&canon_target))
    };

    if was_current {
        let mut guard = state.watcher.lock().await;
        *guard = None;
    }

    std::fs::remove_dir_all(&canon_target).map_err(|e| e.to_string())?;

    if was_current {
        let mut st = state.engine.write().await;
        st.workspace_dir = None;
        st.execute(
            ActorTag::System,
            Command::ReplaceProject {
                project: Project::new("Untitled Project"),
            },
        )
        .map_err(|e| e.to_string())?;
        let _ = app.emit("nodus://workspace-cleared", ());
    }

    Ok(true)
}

#[tauri::command]
pub async fn reset_showcase(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppStateSnapshot, String> {
    let dir = state.showcase_dir.clone();
    if dir.exists() {
        let _ = std::fs::remove_dir_all(&dir);
    }
    let project = init_showcase_workspace(&dir).map_err(|e| e.to_string())?;
    {
        let mut st = state.engine.write().await;
        st.workspace_dir = Some(dir.clone());
        st.execute(ActorTag::System, Command::ReplaceProject { project })
            .map_err(|e| e.to_string())?;
    }
    restart_watcher(&app, &state, dir).await?;
    Ok(build_snapshot(&state.engine).await)
}

#[tauri::command]
pub async fn get_diagram_dsl(
    state: State<'_, AppState>,
    diagram_id: Uuid,
) -> Result<String, String> {
    let st = state.engine.read().await;
    dsl::format_diagram_dsl(st.bus.project(), diagram_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn apply_diagram_dsl(
    state: State<'_, AppState>,
    diagram_id: Uuid,
    source: String,
) -> Result<CommandOutcome, String> {
    let mut st = state.engine.write().await;
    st.execute(
        ActorTag::Human,
        Command::ApplyDsl { diagram_id, source },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_xray_impact(
    state: State<'_, AppState>,
    element_id: Uuid,
) -> Result<XRayImpact, String> {
    let st = state.engine.read().await;
    st.bus
        .project()
        .x_ray_impact(element_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_linter_cmd(state: State<'_, AppState>) -> Result<Vec<Diagnostic>, String> {
    let st = state.engine.read().await;
    Ok(run_linter(st.bus.project()))
}

#[tauri::command]
pub async fn apply_quick_fix_cmd(
    state: State<'_, AppState>,
    quick_fix: QuickFix,
) -> Result<CommandOutcome, String> {
    let mut st = state.engine.write().await;
    let mut working = st.bus.project().clone();
    apply_quick_fix(&mut working, &quick_fix, ActorTag::Human).map_err(|e| e.to_string())?;
    st.execute(ActorTag::Human, Command::ReplaceProject { project: working })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_init_cmd(state: State<'_, AppState>) -> Result<GitStatusReport, String> {
    let dir = workspace_dir(&state).await?;
    git::git_init(&dir).map_err(|e| e.to_string())?;
    git::git_status(&dir).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_status_cmd(state: State<'_, AppState>) -> Result<GitStatusReport, String> {
    let dir = workspace_dir(&state).await?;
    git::git_status(&dir).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_commit_cmd(
    state: State<'_, AppState>,
    message: String,
) -> Result<String, String> {
    let dir = workspace_dir(&state).await?;
    git::git_commit(&dir, &message).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_branches_cmd(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let dir = workspace_dir(&state).await?;
    git::git_branches(&dir).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_checkout_cmd(
    state: State<'_, AppState>,
    target: String,
    create_if_missing: bool,
) -> Result<AppStateSnapshot, String> {
    let dir = workspace_dir(&state).await?;
    git::git_checkout(&dir, &target, create_if_missing).map_err(|e| e.to_string())?;
    let project = load_project(&dir).map_err(|e| e.to_string())?;
    {
        let mut st = state.engine.write().await;
        st.execute(ActorTag::System, Command::ReplaceProject { project })
            .map_err(|e| e.to_string())?;
    }
    Ok(build_snapshot(&state.engine).await)
}

#[tauri::command]
pub async fn git_log_cmd(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<GitCommitInfo>, String> {
    let dir = workspace_dir(&state).await?;
    git::git_log(&dir, limit.unwrap_or(20)).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_visual_diff_cmd(
    state: State<'_, AppState>,
    base_ref: String,
    head_ref: String,
    diagram_id: Uuid,
) -> Result<VisualDiffReport, String> {
    let dir = workspace_dir(&state).await?;
    git::git_visual_diff(&dir, &base_ref, &head_ref, diagram_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_push_or_publish(
    state: State<'_, AppState>,
    repo_name: Option<String>,
    private: bool,
) -> Result<String, String> {
    let dir = workspace_dir(&state).await?;
    git::git_push_or_publish_github(&dir, repo_name.as_deref(), private).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn export_svg_cmd(
    state: State<'_, AppState>,
    diagram_id: Uuid,
    theme: SvgTheme,
) -> Result<String, String> {
    let st = state.engine.read().await;
    export_svg(st.bus.project(), diagram_id, theme).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn export_plantuml_cmd(
    state: State<'_, AppState>,
    diagram_id: Uuid,
) -> Result<String, String> {
    let st = state.engine.read().await;
    export_plantuml(st.bus.project(), diagram_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_valid_archimate_relations(
    source_concept: ArchiConcept,
    target_concept: ArchiConcept,
) -> Result<Vec<ArchiRelationKind>, String> {
    Ok(allowed_relations(source_concept, target_concept))
}

#[tauri::command]
pub async fn import_archimate_file(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
    target_dir: Option<String>,
) -> Result<AppStateSnapshot, String> {
    let xml = std::fs::read_to_string(&file_path)
        .map_err(|e| format!("failed to read ArchiMate file '{file_path}': {e}"))?;
    let project = import_archimate_xml(&xml).map_err(|e| e.to_string())?;
    let base_slug = slugify(&project.name);

    let dir = match target_dir.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => PathBuf::from(p),
        None => {
            let base_root = state.app_data_dir.join("projects");
            let safe_slug = if base_slug.is_empty() {
                "archimate_import".to_string()
            } else {
                base_slug
            };
            let mut candidate = base_root.join(&safe_slug);
            let mut idx = 2usize;
            while candidate.exists() {
                candidate = base_root.join(format!("{safe_slug}-{idx}"));
                idx += 1;
            }
            candidate
        }
    };

    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    save_project(&project, &dir).map_err(|e| e.to_string())?;
    git::git_init(&dir).map_err(|e| e.to_string())?;
    let _ = git::git_commit(&dir, "feat: import ArchiMate model");

    {
        let mut st = state.engine.write().await;
        st.workspace_dir = Some(dir.clone());
        st.execute(ActorTag::System, Command::ReplaceProject { project })
            .map_err(|e| e.to_string())?;
    }
    restart_watcher(&app, &state, dir).await?;
    Ok(build_snapshot(&state.engine).await)
}

#[tauri::command]
pub async fn export_archimate_xml_cmd(
    state: State<'_, AppState>,
    format: String,
) -> Result<String, String> {
    let st = state.engine.read().await;
    match format.trim().to_lowercase().as_str() {
        "exchange" | "opengroup" => {
            export_archimate_exchange(st.bus.project()).map_err(|e| e.to_string())
        }
        _ => export_archimate_native(st.bus.project()).map_err(|e| e.to_string()),
    }
}

#[tauri::command]
pub async fn export_archimate_report_cmd(
    state: State<'_, AppState>,
    format: String,
) -> Result<String, String> {
    let st = state.engine.read().await;
    match format.trim().to_lowercase().as_str() {
        "markdown" | "md" => {
            export_archimate_markdown_report(st.bus.project()).map_err(|e| e.to_string())
        }
        _ => export_archimate_html_report(st.bus.project()).map_err(|e| e.to_string()),
    }
}

#[tauri::command]
pub async fn save_text_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_binary_base64_file(path: String, base64_data: String) -> Result<(), String> {
    let stripped = base64_data
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&base64_data);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(stripped)
        .map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_workspace_file(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<String, String> {
    let dir = workspace_dir(&state).await?;
    let target = resolve_safe_rel(&dir, &rel_path)?;
    std::fs::read_to_string(&target).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_workspace_file(
    state: State<'_, AppState>,
    rel_path: String,
    content: String,
) -> Result<(), String> {
    let dir = workspace_dir(&state).await?;
    let target = resolve_safe_rel(&dir, &rel_path)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&target, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_python_script(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<String, String> {
    let dir = workspace_dir(&state).await?;
    let script = resolve_safe_rel(&dir, &rel_path)?;
    let port = state.engine.read().await.mcp_port;
    let rpc_url = format!("http://127.0.0.1:{port}/mcp");
    let scripts_dir = dir.join("scripts");
    let mut py_path = scripts_dir.to_string_lossy().to_string();
    if let Ok(existing) = std::env::var("PYTHONPATH") {
        let sep = if cfg!(windows) { ";" } else { ":" };
        py_path = format!("{py_path}{sep}{existing}");
    }

    let output = tokio::task::spawn_blocking(move || {
        let candidates: &[(&str, &[&str])] = if cfg!(windows) {
            &[("py", &["-3"]), ("python", &[]), ("python3", &[])]
        } else {
            &[("python3", &[]), ("python", &[])]
        };
        for (bin, args) in candidates {
            let mut cmd = StdCommand::new(bin);
            for a in *args {
                cmd.arg(a);
            }
            cmd.arg(&script)
                .env("NODUS_RPC_URL", &rpc_url)
                .env("PYTHONPATH", &py_path);
            match cmd.output() {
                Ok(out) => return Ok(out),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e.to_string()),
            }
        }
        Err("Python 3 interpreter not found on PATH".to_string())
    })
    .await
    .map_err(|e| e.to_string())??;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if output.status.success() {
        Ok(if stdout.trim().is_empty() {
            "Script executed successfully.".to_string()
        } else {
            stdout
        })
    } else {
        Err(format!("Script failed: {stderr}\n{stdout}"))
    }
}

#[tauri::command]
pub async fn copilot_chat(
    app: AppHandle,
    state: State<'_, AppState>,
    config: CopilotConfig,
    messages: Vec<CopilotMessage>,
    active_diagram_name: Option<String>,
) -> Result<CopilotResponse, String> {
    let app_clone = app.clone();
    let cb: copilot::StatusCallback = Arc::new(move |ev| {
        let _ = app_clone.emit("nodus://copilot-status", &ev);
    });
    copilot::run_copilot_chat(&state.engine, config, messages, active_diagram_name, Some(cb)).await
}

#[tauri::command]
pub async fn list_provider_models(
    provider: String,
    base_url: Option<String>,
) -> Result<Vec<ModelOption>, String> {
    copilot::list_provider_models(&provider, base_url.as_deref()).await
}

#[tauri::command]
pub async fn get_auth_status() -> Result<AuthStatus, String> {
    auth::get_auth_status()
}

#[tauri::command]
pub async fn set_provider_api_key(provider: String, api_key: String) -> Result<AuthStatus, String> {
    auth::set_provider_api_key(&provider, &api_key)
}

#[tauri::command]
pub async fn delete_provider_api_key(provider: String) -> Result<AuthStatus, String> {
    auth::delete_provider_api_key(&provider)
}

#[tauri::command]
pub async fn start_openrouter_oauth() -> Result<AuthStatus, String> {
    auth::start_openrouter_oauth().await
}

#[tauri::command]
pub async fn start_chatgpt_oauth(
    custom_client_id: Option<String>,
    force_reregister: Option<bool>,
) -> Result<AuthStatus, String> {
    auth::start_chatgpt_oauth(custom_client_id, force_reregister.unwrap_or(false)).await
}

#[tauri::command]
pub async fn sign_out_openrouter() -> Result<AuthStatus, String> {
    auth::sign_out_openrouter()
}

#[tauri::command]
pub async fn sign_out_chatgpt(
    clear_client_registration: Option<bool>,
) -> Result<AuthStatus, String> {
    auth::sign_out_chatgpt(clear_client_registration.unwrap_or(false))
}

#[tauri::command]
pub async fn get_mcp_client_statuses() -> Result<Vec<McpClientStatus>, String> {
    Ok(mcp_clients::get_mcp_client_statuses())
}

#[tauri::command]
pub async fn get_mcp_command_info(state: State<'_, AppState>) -> Result<McpCommandInfo, String> {
    let port = state.engine.read().await.mcp_port;
    Ok(mcp_clients::current_mcp_command(port))
}

#[tauri::command]
pub async fn connect_mcp_client(
    state: State<'_, AppState>,
    client_id: String,
) -> Result<Vec<McpClientStatus>, String> {
    let port = state.engine.read().await.mcp_port;
    mcp_clients::connect_mcp_client(&client_id, port)
}

#[tauri::command]
pub async fn disconnect_mcp_client(client_id: String) -> Result<Vec<McpClientStatus>, String> {
    mcp_clients::disconnect_mcp_client(&client_id)
}

async fn workspace_dir(state: &State<'_, AppState>) -> Result<PathBuf, String> {
    state
        .engine
        .read()
        .await
        .workspace_dir
        .clone()
        .ok_or_else(|| "no workspace directory is currently open".to_string())
}

fn resolve_safe_rel(base: &Path, rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    if p.is_absolute()
        || p.components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("invalid relative workspace path".into());
    }
    Ok(base.join(p))
}

async fn restart_watcher(
    app: &AppHandle,
    state: &State<'_, AppState>,
    dir: PathBuf,
) -> Result<(), String> {
    let mut guard = state.watcher.lock().await;
    *guard = None;
    let new_watcher = start_workspace_watcher(app.clone(), state.engine.clone(), dir)?;
    *guard = Some(new_watcher);
    Ok(())
}
