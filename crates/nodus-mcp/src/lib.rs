pub mod http;
pub mod stdio;
pub mod tools;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use chrono::{DateTime, Utc};
use nodus_core::command::{ActorTag, AiAttribution, BusEvent, Command, CommandBus, CommandOutcome};
use nodus_core::model::Project;
use nodus_core::storage::{load_project, save_project};
use nodus_core::Result;
use serde::{Deserialize, Serialize};
use tokio::sync::{broadcast, RwLock};
use uuid::Uuid;

pub use http::{build_router, serve_http, serve_http_with_fallback};
pub use stdio::{proxy_stdio_to_http, serve_stdio};
pub use tools::{handle_json_rpc, tool_definitions};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiLogEntry {
    pub id: Uuid,
    pub timestamp: DateTime<Utc>,
    pub actor: ActorTag,
    pub tool_name: String,
    pub status: String,
    pub summary: String,
}

pub struct EngineState {
    pub bus: CommandBus,
    pub workspace_dir: Option<PathBuf>,
    pub auto_save: bool,
    pub last_self_write: Option<Instant>,
    pub event_tx: broadcast::Sender<BusEvent>,
    pub ai_log: Vec<AiLogEntry>,
    pub mcp_port: u16,
    bus_rx: std::sync::Mutex<std::sync::mpsc::Receiver<BusEvent>>,
}

pub type SharedEngine = Arc<RwLock<EngineState>>;

impl EngineState {
    pub fn new(project: Project, workspace_dir: Option<PathBuf>, auto_save: bool) -> Self {
        let mut bus = CommandBus::new(project);
        let bus_rx = std::sync::Mutex::new(bus.subscribe());
        let (event_tx, _) = broadcast::channel(256);
        Self {
            bus,
            workspace_dir,
            auto_save,
            last_self_write: None,
            event_tx,
            ai_log: Vec::new(),
            mcp_port: 4812,
            bus_rx,
        }
    }

    pub fn shared(project: Project, workspace_dir: Option<PathBuf>, auto_save: bool) -> SharedEngine {
        Arc::new(RwLock::new(Self::new(project, workspace_dir, auto_save)))
    }

    pub fn open_from_dir(dir: &Path, auto_save: bool) -> Result<SharedEngine> {
        let project = load_project(dir)?;
        Ok(Self::shared(project, Some(dir.to_path_buf()), auto_save))
    }

    pub fn flush_bus_events(&mut self) {
        if let Ok(rx) = self.bus_rx.lock() {
            while let Ok(ev) = rx.try_recv() {
                let _ = self.event_tx.send(ev);
            }
        }
    }

    pub fn persist_if_enabled(&mut self) -> Result<()> {
        if self.auto_save {
            if let Some(dir) = &self.workspace_dir {
                self.last_self_write = Some(Instant::now());
                save_project(self.bus.project(), dir)?;
                self.last_self_write = Some(Instant::now());
            }
        }
        Ok(())
    }

    pub fn execute(&mut self, actor: ActorTag, cmd: Command) -> Result<CommandOutcome> {
        let out = self.bus.execute(actor, cmd)?;
        self.flush_bus_events();
        self.persist_if_enabled()?;
        Ok(out)
    }

    pub fn execute_batch(
        &mut self,
        actor: ActorTag,
        label: impl Into<String>,
        commands: Vec<Command>,
    ) -> Result<CommandOutcome> {
        let out = self.bus.execute_batch(actor, label, commands)?;
        self.flush_bus_events();
        self.persist_if_enabled()?;
        Ok(out)
    }

    pub fn undo(&mut self) -> Result<CommandOutcome> {
        let out = self.bus.undo()?;
        self.flush_bus_events();
        self.persist_if_enabled()?;
        Ok(out)
    }

    pub fn redo(&mut self) -> Result<CommandOutcome> {
        let out = self.bus.redo()?;
        self.flush_bus_events();
        self.persist_if_enabled()?;
        Ok(out)
    }

    pub fn undo_last_ai_batch(&mut self) -> Result<CommandOutcome> {
        let out = self.bus.undo_last_ai_batch()?;
        self.flush_bus_events();
        self.persist_if_enabled()?;
        Ok(out)
    }

    pub fn record_ai_activity(
        &mut self,
        batch_id: Uuid,
        actor: ActorTag,
        tool_name: &str,
        status: &str,
        summary: &str,
    ) {
        let ts = Utc::now();
        self.ai_log.push(AiLogEntry {
            id: Uuid::new_v4(),
            timestamp: ts,
            actor,
            tool_name: tool_name.to_string(),
            status: status.to_string(),
            summary: summary.to_string(),
        });
        if self.ai_log.len() > 200 {
            self.ai_log.remove(0);
        }
        let _ = self.event_tx.send(BusEvent::AiActivity {
            batch_id,
            actor,
            tool_name: tool_name.to_string(),
            status: status.to_string(),
            summary: summary.to_string(),
            timestamp: ts,
        });
    }

    pub fn ai_attributions(&self) -> &BTreeMap<Uuid, AiAttribution> {
        self.bus.ai_attributions()
    }
}
