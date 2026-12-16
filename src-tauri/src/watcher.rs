use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use nodus_core::command::{ActorTag, BusEvent, Command};
use nodus_core::storage::load_project;
use nodus_mcp::SharedEngine;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

pub struct WorkspaceWatcher {
    _watcher: RecommendedWatcher,
    stop_tx: Option<mpsc::Sender<()>>,
}

impl Drop for WorkspaceWatcher {
    fn drop(&mut self) {
        if let Some(tx) = self.stop_tx.take() {
            let _ = tx.send(());
        }
    }
}

pub fn start_workspace_watcher(
    app: AppHandle,
    engine: SharedEngine,
    dir: PathBuf,
) -> Result<WorkspaceWatcher, String> {
    let (fs_tx, fs_rx) = mpsc::channel::<notify::Result<Event>>();
    let (stop_tx, stop_rx) = mpsc::channel::<()>();

    let mut watcher = notify::recommended_watcher(move |res| {
        let _ = fs_tx.send(res);
    })
    .map_err(|e| format!("failed to initialize file watcher: {e}"))?;

    watcher
        .watch(&dir, RecursiveMode::Recursive)
        .map_err(|e| format!("failed to watch {}: {e}", dir.display()))?;

    let handle = app.clone();
    std::thread::spawn(move || {
        let debounce = Duration::from_millis(250);
        let mut pending_model_reload = false;
        let mut pending_tree_refresh = false;
        let mut last_event_at: Option<Instant> = None;

        loop {
            if stop_rx.try_recv().is_ok() {
                break;
            }

            match fs_rx.recv_timeout(Duration::from_millis(120)) {
                Ok(Ok(ev)) => {
                    let relevant: Vec<&PathBuf> = ev
                        .paths
                        .iter()
                        .filter(|p| !is_ignored_path(p))
                        .collect();
                    if relevant.is_empty() {
                        continue;
                    }
                    for p in relevant {
                        let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("");
                        if matches!(ext, "toml" | "yaml" | "yml" | "json") {
                            pending_model_reload = true;
                        } else {
                            pending_tree_refresh = true;
                        }
                    }
                    last_event_at = Some(Instant::now());
                }
                Ok(Err(err)) => {
                    tracing::warn!("file watcher error: {err}");
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }

            if let Some(t) = last_event_at {
                if t.elapsed() >= debounce && (pending_model_reload || pending_tree_refresh) {
                    let reload_model = pending_model_reload;
                    pending_model_reload = false;
                    pending_tree_refresh = false;
                    last_event_at = None;

                    let engine_clone = engine.clone();
                    let dir_clone = dir.clone();
                    let app_clone = handle.clone();
                    tauri::async_runtime::block_on(async move {
                        let mut st = engine_clone.write().await;
                        if let Some(last_w) = st.last_self_write {
                            if last_w.elapsed() < Duration::from_millis(450) {
                                return;
                            }
                        }
                        if reload_model {
                            match load_project(&dir_clone) {
                                Ok(new_proj) => {
                                    if new_proj != *st.bus.project()
                                        && st
                                            .bus
                                            .execute(
                                                ActorTag::FileWatcher,
                                                Command::ReplaceProject { project: new_proj },
                                            )
                                            .is_ok()
                                    {
                                        st.flush_bus_events();
                                    }
                                }
                                Err(e) => {
                                    tracing::debug!("skipping reload during partial write: {e}");
                                }
                            }
                        } else {
                            let ev = BusEvent::StateDelta {
                                batch_id: Uuid::new_v4(),
                                actor: ActorTag::FileWatcher,
                                label: "Workspace files updated".to_string(),
                                changed_element_ids: Vec::new(),
                                changed_diagram_ids: Vec::new(),
                            };
                            let _ = app_clone.emit("nodus://state-delta", &ev);
                        }
                    });
                }
            }
        }
    });

    Ok(WorkspaceWatcher {
        _watcher: watcher,
        stop_tx: Some(stop_tx),
    })
}

fn is_ignored_path(path: &Path) -> bool {
    path.components().any(|c| {
        let s = c.as_os_str().to_string_lossy();
        s == ".git" || s == "node_modules" || s == "target" || s == "__pycache__"
    })
}
