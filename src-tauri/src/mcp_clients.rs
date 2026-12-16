use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpClientStatus {
    pub id: String,
    pub name: String,
    pub config_path: String,
    pub installed_hint: bool,
    pub connected: bool,
    pub parse_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpCommandInfo {
    pub command: String,
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Copy)]
struct McpClientDef {
    id: &'static str,
    name: &'static str,
}

const CLIENTS: &[McpClientDef] = &[
    McpClientDef {
        id: "claude_desktop",
        name: "Claude Desktop",
    },
    McpClientDef {
        id: "cursor",
        name: "Cursor",
    },
    McpClientDef {
        id: "gemini_cli",
        name: "Gemini CLI",
    },
    McpClientDef {
        id: "claude_code",
        name: "Claude Code",
    },
];

pub fn current_mcp_command(mcp_port: u16) -> McpCommandInfo {
    let exe = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "nodus-desktop".to_string());
    McpCommandInfo {
        command: exe,
        args: vec![
            "--mcp-stdio".to_string(),
            "--rpc-url".to_string(),
            format!("http://127.0.0.1:{mcp_port}"),
        ],
    }
}

fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        std::env::var_os("USERPROFILE")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("HOME").map(PathBuf::from)
    }
}

pub fn resolve_client_config_path(client_id: &str) -> Result<PathBuf, String> {
    let home = home_dir().ok_or_else(|| "Could not determine user home directory.".to_string())?;
    match client_id {
        "claude_desktop" => {
            #[cfg(windows)]
            {
                let appdata = std::env::var_os("APPDATA")
                    .map(PathBuf::from)
                    .unwrap_or_else(|| home.join("AppData").join("Roaming"));
                Ok(appdata.join("Claude").join("claude_desktop_config.json"))
            }
            #[cfg(target_os = "macos")]
            {
                Ok(home
                    .join("Library")
                    .join("Application Support")
                    .join("Claude")
                    .join("claude_desktop_config.json"))
            }
            #[cfg(all(not(windows), not(target_os = "macos")))]
            {
                Ok(home
                    .join(".config")
                    .join("Claude")
                    .join("claude_desktop_config.json"))
            }
        }
        "cursor" => Ok(home.join(".cursor").join("mcp.json")),
        "gemini_cli" => Ok(home.join(".gemini").join("settings.json")),
        "claude_code" => Ok(home.join(".claude.json")),
        other => Err(format!("Unknown MCP client '{other}'")),
    }
}

pub fn inspect_mcp_file(path: &Path) -> (bool, Option<String>) {
    if !path.exists() {
        return (false, None);
    }
    let content = match std::fs::read_to_string(path) {
        Ok(c) => c,
        Err(e) => return (false, Some(format!("Read error: {e}"))),
    };
    if content.trim().is_empty() {
        return (false, None);
    }
    let val: Value = match serde_json::from_str(&content) {
        Ok(v) => v,
        Err(e) => return (false, Some(format!("Invalid JSON: {e}"))),
    };
    let connected = val
        .get("mcpServers")
        .and_then(|s| s.as_object())
        .is_some_and(|servers| servers.contains_key("nodus"));
    (connected, None)
}

pub fn upsert_mcp_server_in_file(
    path: &Path,
    command: &str,
    args: &[String],
) -> Result<(), String> {
    let mut root_obj: Map<String, Value> = if path.exists() {
        let content = std::fs::read_to_string(path)
            .map_err(|e| format!("Failed to read '{}': {e}", path.display()))?;
        if content.trim().is_empty() {
            Map::new()
        } else {
            let val: Value = serde_json::from_str(&content).map_err(|e| {
                format!(
                    "Refusing to overwrite malformed JSON in '{}': {e}",
                    path.display()
                )
            })?;
            match val {
                Value::Object(map) => map,
                _ => {
                    return Err(format!(
                        "Refusing to overwrite '{}': root JSON value is not an object.",
                        path.display()
                    ));
                }
            }
        }
    } else {
        Map::new()
    };

    let servers_val = root_obj
        .entry("mcpServers".to_string())
        .or_insert_with(|| Value::Object(Map::new()));
    let servers_obj = servers_val.as_object_mut().ok_or_else(|| {
        format!(
            "Existing 'mcpServers' in '{}' is not a JSON object.",
            path.display()
        )
    })?;

    servers_obj.insert(
        "nodus".to_string(),
        json!({
            "command": command,
            "args": args,
        }),
    );

    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create '{}': {e}", parent.display()))?;
    }
    let formatted = serde_json::to_string_pretty(&Value::Object(root_obj))
        .map_err(|e| format!("JSON serialization error: {e}"))?;
    std::fs::write(path, format!("{formatted}\n"))
        .map_err(|e| format!("Failed to write '{}': {e}", path.display()))
}

pub fn remove_mcp_server_from_file(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    let content = std::fs::read_to_string(path)
        .map_err(|e| format!("Failed to read '{}': {e}", path.display()))?;
    if content.trim().is_empty() {
        return Ok(());
    }
    let val: Value = serde_json::from_str(&content).map_err(|e| {
        format!(
            "Refusing to modify malformed JSON in '{}': {e}",
            path.display()
        )
    })?;
    let mut root_obj = match val {
        Value::Object(map) => map,
        _ => {
            return Err(format!(
                "Refusing to modify '{}': root JSON value is not an object.",
                path.display()
            ));
        }
    };

    if let Some(servers_obj) = root_obj
        .get_mut("mcpServers")
        .and_then(|v| v.as_object_mut())
    {
        servers_obj.remove("nodus");
    }

    let formatted = serde_json::to_string_pretty(&Value::Object(root_obj))
        .map_err(|e| format!("JSON serialization error: {e}"))?;
    std::fs::write(path, format!("{formatted}\n"))
        .map_err(|e| format!("Failed to write '{}': {e}", path.display()))
}

pub fn get_mcp_client_statuses() -> Vec<McpClientStatus> {
    CLIENTS
        .iter()
        .map(|def| {
            let path = resolve_client_config_path(def.id).ok();
            let config_path = path
                .as_ref()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default();
            let installed_hint = path
                .as_ref()
                .is_some_and(|p| p.exists() || p.parent().is_some_and(Path::exists));
            let (connected, parse_error) = path
                .as_deref()
                .map(inspect_mcp_file)
                .unwrap_or((false, None));
            McpClientStatus {
                id: def.id.to_string(),
                name: def.name.to_string(),
                config_path,
                installed_hint,
                connected,
                parse_error,
            }
        })
        .collect()
}

pub fn connect_mcp_client(client_id: &str, mcp_port: u16) -> Result<Vec<McpClientStatus>, String> {
    let path = resolve_client_config_path(client_id)?;
    let cmd = current_mcp_command(mcp_port);
    upsert_mcp_server_in_file(&path, &cmd.command, &cmd.args)?;
    Ok(get_mcp_client_statuses())
}

pub fn disconnect_mcp_client(client_id: &str) -> Result<Vec<McpClientStatus>, String> {
    let path = resolve_client_config_path(client_id)?;
    remove_mcp_server_from_file(&path)?;
    Ok(get_mcp_client_statuses())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upsert_creates_missing_file_and_parent_dirs() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = dir.path().join("nested").join("claude_desktop_config.json");
        let args = vec![
            "--mcp-stdio".to_string(),
            "--rpc-url".to_string(),
            "http://127.0.0.1:4812".to_string(),
        ];
        upsert_mcp_server_in_file(&cfg, "C:\\Program Files\\Nodus\\Nodus.exe", &args).unwrap();
        let (connected, err) = inspect_mcp_file(&cfg);
        assert!(connected);
        assert!(err.is_none());
    }

    #[test]
    fn upsert_and_remove_preserve_existing_keys_and_sibling_servers() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = dir.path().join("settings.json");
        std::fs::write(
            &cfg,
            r#"{
  "theme": "dark",
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "fs-server"]
    }
  }
}"#,
        )
        .unwrap();

        let args = vec!["--mcp-stdio".to_string()];
        upsert_mcp_server_in_file(&cfg, "/opt/nodus", &args).unwrap();
        let text = std::fs::read_to_string(&cfg).unwrap();
        let parsed: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["theme"], "dark");
        assert_eq!(parsed["mcpServers"]["filesystem"]["command"], "npx");
        assert_eq!(parsed["mcpServers"]["nodus"]["command"], "/opt/nodus");

        remove_mcp_server_from_file(&cfg).unwrap();
        let text_after = std::fs::read_to_string(&cfg).unwrap();
        let parsed_after: Value = serde_json::from_str(&text_after).unwrap();
        assert_eq!(parsed_after["theme"], "dark");
        assert!(parsed_after["mcpServers"]["filesystem"].is_object());
        assert!(parsed_after["mcpServers"].get("nodus").is_none());
    }

    #[test]
    fn malformed_json_is_refused_without_modifying_file() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = dir.path().join("mcp.json");
        let raw = "{ invalid json";
        std::fs::write(&cfg, raw).unwrap();

        let res = upsert_mcp_server_in_file(&cfg, "nodus", &[]);
        assert!(res.is_err());
        assert_eq!(std::fs::read_to_string(&cfg).unwrap(), raw);

        let (connected, err) = inspect_mcp_file(&cfg);
        assert!(!connected);
        assert!(err.is_some());
    }
}
