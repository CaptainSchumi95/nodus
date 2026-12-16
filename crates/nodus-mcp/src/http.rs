use std::convert::Infallible;
use std::net::SocketAddr;

use axum::extract::State;
use axum::http::Method;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::stream::Stream;
use nodus_core::command::{ActorTag, Command};
use nodus_core::dsl;
use nodus_core::export::{export_plantuml, export_svg, SvgTheme};
use nodus_core::git;
use nodus_core::linter::{apply_quick_fix, run_linter, QuickFix};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt as _;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use uuid::Uuid;

use crate::tools::{execute_batch_calls, handle_json_rpc, ToolCallItem};
use crate::SharedEngine;

pub fn build_router(engine: SharedEngine) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin, _req_parts| {
            let s = origin.to_str().unwrap_or("");
            s.starts_with("http://localhost")
                || s.starts_with("http://127.0.0.1")
                || s == "tauri://localhost"
                || s == "http://tauri.localhost"
                || s == "https://tauri.localhost"
        }))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers(Any);

    Router::new()
        .route("/health", get(health_handler))
        .route("/", post(mcp_handler))
        .route("/mcp", post(mcp_handler))
        .route("/batch", post(batch_handler))
        .route("/rpc", post(rpc_handler))
        .route("/sse", get(sse_handler))
        .layer(cors)
        .with_state(engine)
}

pub async fn serve_http(engine: SharedEngine, port: u16) -> std::io::Result<u16> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let listener = TcpListener::bind(addr).await?;
    let bound_port = listener.local_addr()?.port();
    {
        let mut st = engine.write().await;
        st.mcp_port = bound_port;
    }
    let router = build_router(engine);
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, router).await {
            tracing::error!("nodus-mcp HTTP server stopped: {e}");
        }
    });
    Ok(bound_port)
}

/// Binds `preferred_port`, or falls back to `4813..=4820` if already in use.
pub async fn serve_http_with_fallback(
    engine: SharedEngine,
    preferred_port: u16,
) -> std::io::Result<u16> {
    match serve_http(engine.clone(), preferred_port).await {
        Ok(p) => Ok(p),
        Err(_) => {
            for p in 4813..=4820 {
                if let Ok(bound) = serve_http(engine.clone(), p).await {
                    return Ok(bound);
                }
            }
            serve_http(engine, 0).await
        }
    }
}

async fn health_handler(State(engine): State<SharedEngine>) -> Json<Value> {
    let st = engine.read().await;
    Json(json!({
        "status": "ok",
        "project": st.bus.project().name,
        "port": st.mcp_port,
        "diagrams": st.bus.project().diagrams.len(),
        "elements": st.bus.project().elements.len()
    }))
}

async fn mcp_handler(State(engine): State<SharedEngine>, Json(req): Json<Value>) -> Json<Value> {
    match handle_json_rpc(&engine, req).await {
        Some(resp) => Json(resp),
        None => Json(json!({ "ok": true })),
    }
}

#[derive(Deserialize)]
struct BatchRequest {
    #[serde(default = "default_batch_label")]
    label: String,
    #[serde(default)]
    actor: Option<String>,
    calls: Vec<ToolCallItem>,
}

fn default_batch_label() -> String {
    "Batch Tool Call".to_string()
}

async fn batch_handler(
    State(engine): State<SharedEngine>,
    Json(req): Json<BatchRequest>,
) -> Json<Value> {
    let actor = match req.actor.as_deref() {
        Some("human") => ActorTag::Human,
        Some("script") => ActorTag::Script,
        _ => ActorTag::AiAgent,
    };
    match execute_batch_calls(&engine, &req.label, actor, &req.calls).await {
        Ok(val) => Json(val),
        Err(err) => Json(json!({ "error": err.to_string() })),
    }
}

async fn sse_handler(
    State(engine): State<SharedEngine>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = {
        let st = engine.read().await;
        st.event_tx.subscribe()
    };
    let stream = BroadcastStream::new(rx).filter_map(|res| match res {
        Ok(ev) => {
            let data = serde_json::to_string(&ev).unwrap_or_default();
            Some(Ok(Event::default().data(data)))
        }
        Err(_) => None,
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

#[derive(Deserialize)]
struct RpcCall {
    action: String,
    #[serde(default)]
    params: Value,
}

async fn rpc_handler(State(engine): State<SharedEngine>, Json(req): Json<RpcCall>) -> Json<Value> {
    match dispatch_rpc(&engine, &req.action, &req.params).await {
        Ok(data) => Json(json!({ "ok": true, "data": data })),
        Err(err) => Json(json!({ "ok": false, "error": err })),
    }
}

async fn dispatch_rpc(
    engine: &SharedEngine,
    action: &str,
    params: &Value,
) -> std::result::Result<Value, String> {
    match action {
        "get_app_state" => {
            let st = engine.read().await;
            let workspace_files = st
                .workspace_dir
                .as_deref()
                .and_then(|d| nodus_core::storage::list_workspace_files(d).ok())
                .unwrap_or_default();
            let git_status = st
                .workspace_dir
                .as_deref()
                .and_then(|d| git::git_status(d).ok());
            Ok(json!({
                "project": st.bus.project(),
                "can_undo": st.bus.can_undo(),
                "can_redo": st.bus.can_redo(),
                "can_undo_ai": st.bus.can_undo_ai(),
                "last_ai_label": st.bus.last_ai_label(),
                "ai_attributions": st.ai_attributions(),
                "ai_log": st.ai_log,
                "mcp_port": st.mcp_port,
                "workspace_dir": st.workspace_dir,
                "workspace_files": workspace_files,
                "git_status": git_status,
            }))
        }
        "execute_command" => {
            let cmd: Command = serde_json::from_value(params.get("command").cloned().unwrap_or(Value::Null))
                .map_err(|e| e.to_string())?;
            let actor: ActorTag = params
                .get("actor")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or(ActorTag::Human);
            let mut st = engine.write().await;
            let out = st.execute(actor, cmd).map_err(|e| e.to_string())?;
            Ok(json!(out))
        }
        "undo" => {
            let mut st = engine.write().await;
            let out = st.undo().map_err(|e| e.to_string())?;
            Ok(json!(out))
        }
        "redo" => {
            let mut st = engine.write().await;
            let out = st.redo().map_err(|e| e.to_string())?;
            Ok(json!(out))
        }
        "undo_last_ai_batch" => {
            let mut st = engine.write().await;
            let out = st.undo_last_ai_batch().map_err(|e| e.to_string())?;
            Ok(json!(out))
        }
        "get_diagram_dsl" => {
            let did: Uuid = serde_json::from_value(params.get("diagram_id").cloned().unwrap_or(Value::Null))
                .map_err(|e| e.to_string())?;
            let st = engine.read().await;
            let dsl_text = dsl::format_diagram_dsl(st.bus.project(), did).map_err(|e| e.to_string())?;
            Ok(json!({ "dsl": dsl_text }))
        }
        "apply_diagram_dsl" => {
            let did: Uuid = serde_json::from_value(params.get("diagram_id").cloned().unwrap_or(Value::Null))
                .map_err(|e| e.to_string())?;
            let source = params.get("source").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let mut st = engine.write().await;
            let out = st
                .execute(ActorTag::Human, Command::ApplyDsl { diagram_id: did, source })
                .map_err(|e| e.to_string())?;
            Ok(json!(out))
        }
        "get_xray_impact" => {
            let eid: Uuid = serde_json::from_value(params.get("element_id").cloned().unwrap_or(Value::Null))
                .map_err(|e| e.to_string())?;
            let st = engine.read().await;
            let impact = st.bus.project().x_ray_impact(eid).map_err(|e| e.to_string())?;
            Ok(json!(impact))
        }
        "run_linter" => {
            let st = engine.read().await;
            Ok(json!(run_linter(st.bus.project())))
        }
        "apply_quick_fix" => {
            let fix: QuickFix = serde_json::from_value(params.get("quick_fix").cloned().unwrap_or(Value::Null))
                .map_err(|e| e.to_string())?;
            let mut st = engine.write().await;
            let mut working = st.bus.project().clone();
            apply_quick_fix(&mut working, &fix, ActorTag::Human).map_err(|e| e.to_string())?;
            let out = st
                .execute(ActorTag::Human, Command::ReplaceProject { project: working })
                .map_err(|e| e.to_string())?;
            Ok(json!(out))
        }
        "export_svg" => {
            let did: Uuid = serde_json::from_value(params.get("diagram_id").cloned().unwrap_or(Value::Null))
                .map_err(|e| e.to_string())?;
            let theme: SvgTheme = params
                .get("theme")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or(SvgTheme::DarkStudio);
            let st = engine.read().await;
            let svg = export_svg(st.bus.project(), did, theme).map_err(|e| e.to_string())?;
            Ok(json!({ "svg": svg }))
        }
        "export_plantuml" => {
            let did: Uuid = serde_json::from_value(params.get("diagram_id").cloned().unwrap_or(Value::Null))
                .map_err(|e| e.to_string())?;
            let st = engine.read().await;
            let puml = export_plantuml(st.bus.project(), did).map_err(|e| e.to_string())?;
            Ok(json!({ "plantuml": puml }))
        }
        "git_status" => {
            let st = engine.read().await;
            let dir = st.workspace_dir.as_deref().ok_or("no workspace open")?;
            let rep = git::git_status(dir).map_err(|e| e.to_string())?;
            Ok(json!(rep))
        }
        "git_log" => {
            let st = engine.read().await;
            let dir = st.workspace_dir.as_deref().ok_or("no workspace open")?;
            let log = git::git_log(dir, 20).map_err(|e| e.to_string())?;
            Ok(json!(log))
        }
        "git_branches" => {
            let st = engine.read().await;
            let dir = st.workspace_dir.as_deref().ok_or("no workspace open")?;
            let branches = git::git_branches(dir).map_err(|e| e.to_string())?;
            Ok(json!(branches))
        }
        "git_visual_diff" => {
            let base = params.get("base_ref").and_then(|v| v.as_str()).unwrap_or("HEAD~1");
            let head = params.get("head_ref").and_then(|v| v.as_str()).unwrap_or("HEAD");
            let did: Uuid = serde_json::from_value(params.get("diagram_id").cloned().unwrap_or(Value::Null))
                .map_err(|e| e.to_string())?;
            let st = engine.read().await;
            let dir = st.workspace_dir.as_deref().ok_or("no workspace open")?;
            let diff = git::git_visual_diff(dir, base, head, did).map_err(|e| e.to_string())?;
            Ok(json!(diff))
        }
        other => Err(format!("unsupported rpc action '{other}'")),
    }
}
