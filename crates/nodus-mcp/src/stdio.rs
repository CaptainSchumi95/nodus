use std::io::{self, BufRead, Write};

use nodus_core::Result;
use serde_json::Value;

use crate::tools::handle_json_rpc;
use crate::SharedEngine;

/// Serves newline-delimited JSON-RPC 2.0 MCP messages over stdin/stdout.
pub async fn serve_stdio(engine: SharedEngine) -> Result<()> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    for line_res in stdin.lock().lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                let err_resp = serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32700, "message": format!("Parse error: {e}") }
                });
                writeln!(out, "{err_resp}")?;
                out.flush()?;
                continue;
            }
        };

        if let Some(resp) = handle_json_rpc(&engine, req).await {
            writeln!(out, "{resp}")?;
            out.flush()?;
        }
    }

    Ok(())
}

/// Bridges stdin/stdout MCP JSON-RPC calls to a running Nodus desktop HTTP MCP server.
pub async fn proxy_stdio_to_http(mcp_url: &str) -> Result<()> {
    let client = reqwest_client();
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    for line_res in stdin.lock().lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                let err_resp = serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32700, "message": format!("Parse error: {e}") }
                });
                writeln!(out, "{err_resp}")?;
                out.flush()?;
                continue;
            }
        };

        let is_notification = req
            .get("method")
            .and_then(|m| m.as_str())
            .is_some_and(|m| m.starts_with("notifications/"));

        let resp_text = client.post(mcp_url, &req).await?;
        if !is_notification && !resp_text.trim().is_empty() {
            writeln!(out, "{resp_text}")?;
            out.flush()?;
        }
    }

    Ok(())
}

struct SimpleHttpPoster;

fn reqwest_client() -> SimpleHttpPoster {
    SimpleHttpPoster
}

impl SimpleHttpPoster {
    async fn post(&self, url: &str, body: &Value) -> Result<String> {
        let parsed = url.trim_start_matches("http://");
        let (host_port, path) = match parsed.split_once('/') {
            Some((hp, p)) => (hp, format!("/{p}")),
            None => (parsed, "/mcp".to_string()),
        };

        let payload = serde_json::to_string(body)?;
        let mut stream = tokio::net::TcpStream::connect(host_port).await?;
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let req_raw = format!(
            "POST {path} HTTP/1.1\r\nHost: {host_port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
            payload.len()
        );
        stream.write_all(req_raw.as_bytes()).await?;
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await?;
        let text = String::from_utf8_lossy(&buf);
        if let Some((_, body_part)) = text.split_once("\r\n\r\n") {
            Ok(body_part.trim().to_string())
        } else {
            Ok(String::new())
        }
    }
}
