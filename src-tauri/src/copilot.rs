use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;

use nodus_core::command::ActorTag;
use nodus_mcp::tools::{execute_batch_calls, tool_definitions, ToolCallItem};
use nodus_mcp::SharedEngine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::auth;

const MAX_TOOL_TURNS: usize = 16;

#[derive(Debug, Clone, Deserialize)]
pub struct CopilotConfig {
    pub provider: String, // "chatgpt" | "openrouter" | "gemini" | "claude" | "openai" | "ollama"
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub base_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CopilotAttachment {
    pub name: String,
    pub mime_type: String,
    pub data_base64: String,
    #[serde(default)]
    pub extracted_text: Option<String>,
    #[serde(default)]
    pub image_detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CopilotMessage {
    pub role: String, // "user" | "assistant"
    pub content: String,
    #[serde(default)]
    pub attachments: Vec<CopilotAttachment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExecutedToolLog {
    pub name: String,
    pub status: String,
    pub summary: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct TokenUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cached_tokens: u64,
    pub total_tokens: u64,
}

impl TokenUsage {
    fn add_assign(&mut self, other: &TokenUsage) {
        self.input_tokens = self.input_tokens.saturating_add(other.input_tokens);
        self.output_tokens = self.output_tokens.saturating_add(other.output_tokens);
        self.cached_tokens = self.cached_tokens.saturating_add(other.cached_tokens);
        self.total_tokens = self.total_tokens.saturating_add(other.total_tokens);
    }

    fn is_empty(&self) -> bool {
        self.total_tokens == 0 && self.input_tokens == 0 && self.output_tokens == 0
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlanStep {
    pub title: String,
    pub status: String, // "pending" | "in_progress" | "done" | "failed"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CopilotStatusEvent {
    pub phase: String, // "thinking" | "streaming" | "text_delta" | "progress" | "note" | "tool" | "done"
    pub turn: usize,
    pub detail: String,
    pub tool_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focus: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steps: Option<Vec<PlanStep>>,
}

pub type StatusCallback = Arc<dyn Fn(CopilotStatusEvent) + Send + Sync>;

fn emit_status_full(cb: &Option<StatusCallback>, ev: CopilotStatusEvent) {
    if let Some(f) = cb {
        f(ev);
    }
}

fn emit_status(
    cb: &Option<StatusCallback>,
    phase: &str,
    turn: usize,
    detail: impl Into<String>,
    tool_count: usize,
) {
    emit_status_full(
        cb,
        CopilotStatusEvent {
            phase: phase.to_string(),
            turn,
            detail: detail.into(),
            tool_count,
            focus: None,
            note: None,
            steps: None,
        },
    );
}

fn format_tool_batch_hint(items: &[ToolCallItem]) -> String {
    if items.is_empty() {
        return String::new();
    }
    let first = &items[0];
    if items.len() == 1 {
        if first.name == "batch_tools" {
            if let Some(cnt) = first.arguments.get("calls").and_then(|v| v.as_array()).map(|a| a.len()) {
                return format!("batch_tools ({cnt})");
            }
        }
        first.name.clone()
    } else {
        format!("{} (+{})", first.name, items.len() - 1)
    }
}

fn report_progress_tool_def() -> Value {
    json!({
        "name": "report_progress",
        "description": "Reports live plan steps, current focus, and a concise note to the user during multi-step tasks. Always call this in parallel with modeling tool calls (never in an empty turn by itself).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "focus": { "type": "string", "description": "Short present-participle phrase describing what you are doing right now." },
                "note": { "type": "string", "description": "Optional brief 1-sentence explanation of what was done and what comes next." },
                "steps": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": { "type": "string" },
                            "status": { "type": "string", "enum": ["pending", "in_progress", "done", "failed"] }
                        },
                        "required": ["title", "status"]
                    }
                }
            }
        }
    })
}

pub fn parse_report_progress_args(args: &Value) -> (Option<String>, Option<String>, Option<Vec<PlanStep>>) {
    let focus = args
        .get("focus")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let note = args
        .get("note")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let steps = args
        .get("steps")
        .and_then(|v| serde_json::from_value::<Vec<PlanStep>>(v.clone()).ok())
        .map(|list| {
            list.into_iter()
                .filter(|s| !s.title.trim().is_empty())
                .take(10)
                .collect::<Vec<_>>()
        });
    (focus, note, steps)
}

async fn execute_agent_turn_calls(
    engine: &SharedEngine,
    items: &[ToolCallItem],
    logs: &mut Vec<ExecutedToolLog>,
    on_status: &Option<StatusCallback>,
    turn: usize,
) -> Vec<Value> {
    let mut real_indices = Vec::new();
    let mut real_items = Vec::new();
    let mut out = vec![json!({ "ok": true }); items.len()];

    for (idx, item) in items.iter().enumerate() {
        if item.name == "report_progress" {
            let (focus, note, steps) = parse_report_progress_args(&item.arguments);
            emit_status_full(
                on_status,
                CopilotStatusEvent {
                    phase: "progress".to_string(),
                    turn,
                    detail: focus.clone().unwrap_or_default(),
                    tool_count: logs.len(),
                    focus,
                    note,
                    steps,
                },
            );
        } else {
            real_indices.push(idx);
            real_items.push(item.clone());
        }
    }

    if !real_items.is_empty() {
        emit_status(
            on_status,
            "tool",
            turn,
            format_tool_batch_hint(&real_items),
            logs.len(),
        );
        let batch_res = execute_batch_with_logs(engine, "NodusBot turn", &real_items, logs).await;
        for (orig_idx, res) in real_indices.into_iter().zip(batch_res) {
            out[orig_idx] = res;
        }
    }

    out
}

pub fn compact_tool_result_for_llm(tool_name: &str, val: &Value) -> Value {
    if val.get("error").is_some() {
        return val.clone();
    }
    match tool_name {
        "batch_tools" => {
            let count = val.get("count").cloned().unwrap_or(json!(0));
            let mut extra = Vec::new();
            if let Some(arr) = val.get("results").and_then(|v| v.as_array()) {
                for r in arr {
                    if let Some(diags) = r.get("diagnostics") {
                        extra.push(compact_tool_result_for_llm("run_linter", &json!({
                            "count": r.get("count").cloned().unwrap_or(json!(0)),
                            "diagnostics": diags
                        })));
                    } else if let (Some(id), Some(name)) = (r.get("diagram_id"), r.get("name")) {
                        extra.push(json!({ "diagram_id": id, "name": name }));
                    }
                }
            }
            if extra.is_empty() {
                json!({ "ok": true, "count": count })
            } else {
                json!({ "ok": true, "count": count, "notes": extra })
            }
        }
        "create_diagram" => {
            json!({
                "ok": true,
                "id": val.get("diagram_id").cloned().unwrap_or(Value::Null),
                "name": val.get("name").cloned().unwrap_or(Value::Null)
            })
        }
        "create_class"
        | "create_bpmn_node"
        | "create_use_case_node"
        | "create_ep_process"
        | "create_note"
        | "create_sequence_flow"
        | "connect_nodes"
        | "add_class_member"
        | "update_class_members"
        | "auto_layout"
        | "apply_dsl"
        | "apply_quick_fix" => {
            if let Some(name) = val.get("name").and_then(|v| v.as_str()) {
                json!({ "ok": true, "name": name })
            } else {
                json!({ "ok": true })
            }
        }
        "run_linter" => {
            let count = val.get("count").cloned().unwrap_or(json!(0));
            let issues: Vec<Value> = val
                .get("diagnostics")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .take(25)
                        .map(|d| {
                            json!({
                                "code": d["code"],
                                "sev": d["severity"],
                                "msg": d["message"]
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            json!({ "count": count, "issues": issues })
        }
        _ => val.clone(),
    }
}

pub fn extract_responses_usage(val: &Value) -> TokenUsage {
    let u = &val["usage"];
    let input = u["input_tokens"].as_u64().unwrap_or(0);
    let output = u["output_tokens"].as_u64().unwrap_or(0);
    let total = u["total_tokens"]
        .as_u64()
        .unwrap_or_else(|| input.saturating_add(output));
    let cached = u["input_tokens_details"]["cached_tokens"]
        .as_u64()
        .unwrap_or(0);
    TokenUsage {
        input_tokens: input,
        output_tokens: output,
        cached_tokens: cached,
        total_tokens: total,
    }
}

fn extract_chat_completions_usage(val: &Value) -> TokenUsage {
    let u = &val["usage"];
    let input = u["prompt_tokens"].as_u64().unwrap_or(0);
    let output = u["completion_tokens"].as_u64().unwrap_or(0);
    let total = u["total_tokens"]
        .as_u64()
        .unwrap_or_else(|| input.saturating_add(output));
    let cached = u["prompt_tokens_details"]["cached_tokens"]
        .as_u64()
        .unwrap_or(0);
    TokenUsage {
        input_tokens: input,
        output_tokens: output,
        cached_tokens: cached,
        total_tokens: total,
    }
}

fn extract_claude_usage(val: &Value) -> TokenUsage {
    let u = &val["usage"];
    let input = u["input_tokens"].as_u64().unwrap_or(0);
    let output = u["output_tokens"].as_u64().unwrap_or(0);
    let cached = u["cache_read_input_tokens"].as_u64().unwrap_or(0);
    TokenUsage {
        input_tokens: input,
        output_tokens: output,
        cached_tokens: cached,
        total_tokens: input.saturating_add(output),
    }
}

fn extract_gemini_usage(val: &Value) -> TokenUsage {
    let u = &val["usageMetadata"];
    let input = u["promptTokenCount"].as_u64().unwrap_or(0);
    let output = u["candidatesTokenCount"].as_u64().unwrap_or(0);
    let cached = u["cachedContentTokenCount"].as_u64().unwrap_or(0);
    let total = u["totalTokenCount"]
        .as_u64()
        .unwrap_or_else(|| input.saturating_add(output));
    TokenUsage {
        input_tokens: input,
        output_tokens: output,
        cached_tokens: cached,
        total_tokens: total,
    }
}

fn extract_ollama_usage(val: &Value) -> TokenUsage {
    let input = val["prompt_eval_count"].as_u64().unwrap_or(0);
    let output = val["eval_count"].as_u64().unwrap_or(0);
    TokenUsage {
        input_tokens: input,
        output_tokens: output,
        cached_tokens: 0,
        total_tokens: input.saturating_add(output),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CopilotResponse {
    pub reply: String,
    pub tool_calls: Vec<ExecutedToolLog>,
    #[serde(default)]
    pub used_model: Option<String>,
    #[serde(default)]
    pub usage: Option<TokenUsage>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelOption {
    pub id: String,
    pub label: String,
    pub provider: String,
    pub supports_vision: bool,
    pub badge: Option<String>,
}

fn resolve_api_key(provider: &str, config: &CopilotConfig) -> Result<String, String> {
    if let Ok(Some(stored)) = auth::get_provider_api_key(provider) {
        if !stored.trim().is_empty() {
            return Ok(stored);
        }
    }
    let fallback = config.api_key.trim();
    if !fallback.is_empty() {
        return Ok(fallback.to_string());
    }
    Err(format!(
        "No credentials saved for provider '{provider}'. Sign in or add an API key in Settings."
    ))
}

pub fn prettify_model_label(id: &str) -> String {
    let bare = id.rsplit('/').next().unwrap_or(id);
    // Strip trailing YYYYMMDD date snapshots such as -20250514
    let stripped = if bare.len() > 9
        && bare.as_bytes()[bare.len() - 9] == b'-'
        && bare[bare.len() - 8..].bytes().all(|b| b.is_ascii_digit())
    {
        &bare[..bare.len() - 9]
    } else {
        bare
    };

    let lower = stripped.to_ascii_lowercase();
    if lower.starts_with("gpt-") {
        let rest = &stripped[4..];
        let parts: Vec<String> = rest
            .split('-')
            .enumerate()
            .map(|(i, p)| {
                if i == 0 {
                    p.to_string()
                } else {
                    capitalize_token(p)
                }
            })
            .collect();
        return format!("GPT-{}", parts.join("-"));
    }

    stripped
        .split('-')
        .map(capitalize_token)
        .collect::<Vec<_>>()
        .join(" ")
}

fn capitalize_token(tok: &str) -> String {
    let lower = tok.to_ascii_lowercase();
    match lower.as_str() {
        "ai" | "vl" => lower.to_ascii_uppercase(),
        _ => {
            let mut chars = tok.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
            }
        }
    }
}

fn is_chat_capable_openai_id(id: &str, provider: &str) -> bool {
    let l = id.to_ascii_lowercase();
    if l.is_empty() {
        return false;
    }
    const EXCLUDE: &[&str] = &[
        "whisper",
        "tts",
        "dall-e",
        "gpt-image",
        "embedding",
        "moderation",
        "babbage",
        "davinci",
        "realtime",
        "transcribe",
        "sora",
        "audio",
        "search-",
        "computer-use",
    ];
    if EXCLUDE.iter().any(|bad| l.contains(bad)) {
        return false;
    }
    // OpenAI /v1/models on a ChatGPT OAuth token returns only the accessible Codex/ChatGPT catalog,
    // which can include newer model families (e.g. gpt-6.2-sol, sol, luna).
    if provider == "chatgpt" {
        return true;
    }
    l.starts_with("gpt-")
        || l.starts_with("o1")
        || l.starts_with("o3")
        || l.starts_with("o4")
        || l.contains("codex")
}

fn is_vision_openai_id(id: &str) -> bool {
    let l = id.to_ascii_lowercase();
    l.contains("gpt-4o")
        || l.contains("gpt-4.1")
        || l.contains("gpt-4.5")
        || l.contains("gpt-5")
        || l.contains("gpt-6")
        || l.contains("sol")
        || l.contains("luna")
        || l.starts_with("o1")
        || l.starts_with("o3")
        || l.starts_with("o4")
        || l.contains("codex")
}

fn openai_model_rank(id: &str) -> i32 {
    let l = id.to_ascii_lowercase();
    let mut score = if l.contains("gpt-6") {
        600
    } else if l.contains("gpt-5.3") {
        530
    } else if l.contains("gpt-5.2") {
        520
    } else if l.contains("gpt-5.1") {
        510
    } else if l.starts_with("gpt-5") {
        500
    } else if l.starts_with("gpt-4.1") {
        410
    } else if l.starts_with("gpt-4o") {
        400
    } else if l.starts_with("o4") {
        390
    } else if l.starts_with("o3") {
        380
    } else {
        300
    };

    if l.contains("codex") {
        score += 35;
    }
    if l.contains("-mini") || l.contains("-nano") {
        score -= 25;
    }
    // Prefer un-dated canonical aliases over pinned -YYYY-MM-DD snapshots
    if l.len() > 11 && l.as_bytes()[l.len() - 11] == b'-' && l[l.len() - 4..].bytes().all(|b| b.is_ascii_digit()) {
        score -= 15;
    }
    score
}

pub fn parse_openai_models_response(val: &Value, provider: &str) -> Vec<ModelOption> {
    let items = val["data"]
        .as_array()
        .or_else(|| val["models"].as_array())
        .cloned()
        .unwrap_or_default();

    let mut seen = HashSet::new();
    let mut rows: Vec<(i32, i64, ModelOption)> = Vec::new();

    for item in items {
        let id = item["id"]
            .as_str()
            .or_else(|| item["slug"].as_str())
            .map(str::trim)
            .unwrap_or("");
        if !is_chat_capable_openai_id(id, provider) || !seen.insert(id.to_string()) {
            continue;
        }
        let created = item["created"].as_i64().unwrap_or(0);
        let label = item["display_name"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| prettify_model_label(id));
        let rank = openai_model_rank(id);
        rows.push((
            rank,
            created,
            ModelOption {
                id: id.to_string(),
                label,
                provider: provider.to_string(),
                supports_vision: is_vision_openai_id(id),
                badge: None,
            },
        ));
    }

    rows.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.cmp(&a.1))
            .then_with(|| a.2.id.cmp(&b.2.id))
    });

    let mut out: Vec<ModelOption> = rows.into_iter().take(40).map(|(_, _, m)| m).collect();
    if let Some(first) = out.first_mut() {
        first.badge = Some("Recommended".to_string());
    }
    out
}

pub fn format_api_error(
    provider: &str,
    model: &str,
    status: reqwest::StatusCode,
    val: &Value,
) -> String {
    let raw_msg = val["error"]["message"]
        .as_str()
        .or_else(|| val["detail"].as_str())
        .or_else(|| val["error"].as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            let s = val.to_string();
            let mut end = s.len().min(220);
            while end > 0 && !s.is_char_boundary(end) {
                end -= 1;
            }
            s[..end].to_string()
        });

    if is_model_not_found_error(status, val) {
        return format!(
            "Model '{model}' is not available on your {provider} account ({raw_msg}). Choose another model in the switcher below."
        );
    }

    format!("{provider} HTTP {}: {raw_msg}", status.as_u16())
}

fn parse_json_or_text(raw: &str) -> Value {
    serde_json::from_str::<Value>(raw).unwrap_or_else(|_| json!({ "detail": raw.trim() }))
}

async fn read_status_and_json(
    resp: reqwest::Response,
) -> Result<(reqwest::StatusCode, Value), String> {
    let status = resp.status();
    let raw = resp.text().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Ok((status, parse_json_or_text(&raw)));
    }
    let val = serde_json::from_str::<Value>(&raw)
        .map_err(|e| format!("Invalid JSON response (HTTP {}): {e}", status.as_u16()))?;
    Ok((status, val))
}

fn is_model_not_found_value(val: &Value) -> bool {
    let code = val["error"]["code"].as_str().unwrap_or("");
    let subreason = val["error"]["subreason"].as_str().unwrap_or("");
    let msg = val["error"]["message"]
        .as_str()
        .or_else(|| val["detail"].as_str())
        .or_else(|| val["message"].as_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    code == "model_not_found"
        || subreason == "model_not_in_accessible_catalog"
        || (msg.contains("model") && (msg.contains("not supported") || msg.contains("not found")))
}

fn is_model_not_found_error(status: reqwest::StatusCode, val: &Value) -> bool {
    if status.as_u16() != 400 && status.as_u16() != 404 {
        return false;
    }
    is_model_not_found_value(val)
}

pub async fn list_provider_models(
    provider: &str,
    base_url: Option<&str>,
) -> Result<Vec<ModelOption>, String> {
    let prov = provider.trim().to_ascii_lowercase();
    let timeout_secs = if prov == "ollama" { 4 } else { 20 };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| e.to_string())?;

    match prov.as_str() {
        "chatgpt" => {
            let (access_token, account_id) = auth::get_valid_chatgpt_credentials(&client).await?;
            let base = base_url
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("https://api.openai.com/v1");
            let url = format!("{}/models", base.trim_end_matches('/'));
            let mut req = client.get(&url).bearer_auth(&access_token);
            if let Some(aid) = account_id.as_deref().filter(|s| !s.trim().is_empty()) {
                req = req.header("ChatGPT-Account-Id", aid);
            }
            let resp = req.send().await.map_err(|e| format!("ChatGPT models failed: {e}"))?;
            let (status, val) = read_status_and_json(resp).await?;
            if !status.is_success() {
                return Err(format_api_error("ChatGPT", "catalog", status, &val));
            }
            Ok(parse_openai_models_response(&val, "chatgpt"))
        }
        "openai" => {
            let key = auth::get_provider_api_key("openai")?
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| "OpenAI API key is not configured.".to_string())?;
            let base = base_url
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("https://api.openai.com/v1");
            let url = format!("{}/models", base.trim_end_matches('/'));
            let resp = client
                .get(&url)
                .bearer_auth(key.trim())
                .send()
                .await
                .map_err(|e| format!("OpenAI models failed: {e}"))?;
            let (status, val) = read_status_and_json(resp).await?;
            if !status.is_success() {
                return Err(format_api_error("OpenAI", "catalog", status, &val));
            }
            Ok(parse_openai_models_response(&val, "openai"))
        }
        "openrouter" => {
            let base = base_url
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("https://openrouter.ai/api/v1");
            let url = format!("{}/models", base.trim_end_matches('/'));
            let mut req = client.get(&url);
            if let Ok(Some(key)) = auth::get_provider_api_key("openrouter") {
                if !key.trim().is_empty() {
                    req = req.bearer_auth(key.trim());
                }
            }
            let resp = req
                .send()
                .await
                .map_err(|e| format!("OpenRouter models failed: {e}"))?;
            let (status, val) = read_status_and_json(resp).await?;
            if !status.is_success() {
                return Err(format_api_error("OpenRouter", "catalog", status, &val));
            }
            let items = val["data"].as_array().cloned().unwrap_or_default();
            let mut scored: Vec<(i32, ModelOption)> = Vec::new();
            for item in items {
                let id = item["id"].as_str().map(str::trim).unwrap_or("");
                if id.is_empty() {
                    continue;
                }
                let l = id.to_ascii_lowercase();
                let is_free = item["pricing"]["prompt"]
                    .as_str()
                    .is_some_and(|p| p == "0" || p == "0.0")
                    || l.ends_with(":free");
                let has_vision = item["architecture"]["input_modalities"]
                    .as_array()
                    .is_some_and(|arr| arr.iter().any(|m| m.as_str() == Some("image")));
                let mut priority = if l.starts_with("google/gemini-2.5")
                    || l.starts_with("anthropic/claude-sonnet-4")
                    || l.starts_with("openai/gpt-5")
                    || l.starts_with("openai/gpt-4.1")
                    || l.starts_with("openai/gpt-4o")
                {
                    300
                } else if l.starts_with("google/")
                    || l.starts_with("anthropic/")
                    || l.starts_with("openai/")
                {
                    200
                } else if is_free {
                    150
                } else {
                    50
                };
                if has_vision {
                    priority += 25;
                }
                if is_free {
                    priority += 10;
                }
                let raw_name = item["name"]
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| prettify_model_label(id));
                scored.push((
                    priority,
                    ModelOption {
                        id: id.to_string(),
                        label: raw_name,
                        provider: "openrouter".to_string(),
                        supports_vision: has_vision,
                        badge: if is_free {
                            Some("Free".to_string())
                        } else {
                            None
                        },
                    },
                ));
            }
            scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
            Ok(scored.into_iter().take(80).map(|(_, m)| m).collect())
        }
        "gemini" => {
            let key = auth::get_provider_api_key("gemini")?
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| "Gemini API key is not configured.".to_string())?;
            let base = base_url
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("https://generativelanguage.googleapis.com/v1beta");
            let url = format!("{}/models?key={}", base.trim_end_matches('/'), key.trim());
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Gemini models failed: {e}"))?;
            let (status, val) = read_status_and_json(resp).await?;
            if !status.is_success() {
                return Err(format_api_error("Gemini", "catalog", status, &val));
            }
            let items = val["models"].as_array().cloned().unwrap_or_default();
            let mut list: Vec<ModelOption> = items
                .into_iter()
                .filter_map(|item| {
                    let full_name = item["name"].as_str()?;
                    let id = full_name.strip_prefix("models/").unwrap_or(full_name);
                    if !id.to_ascii_lowercase().starts_with("gemini") {
                        return None;
                    }
                    let supports_chat = item["supportedGenerationMethods"]
                        .as_array()
                        .is_some_and(|arr| arr.iter().any(|m| m.as_str() == Some("generateContent")));
                    if !supports_chat {
                        return None;
                    }
                    let label = item["displayName"]
                        .as_str()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| prettify_model_label(id));
                    Some(ModelOption {
                        id: id.to_string(),
                        label,
                        provider: "gemini".to_string(),
                        supports_vision: true,
                        badge: None,
                    })
                })
                .collect();
            list.sort_by(|a, b| b.id.cmp(&a.id));
            if let Some(first) = list.first_mut() {
                first.badge = Some("Recommended".to_string());
            }
            Ok(list.into_iter().take(30).collect())
        }
        "claude" | "anthropic" => {
            let key = auth::get_provider_api_key("claude")?
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| "Claude API key is not configured.".to_string())?;
            let url = "https://api.anthropic.com/v1/models";
            let resp = client
                .get(url)
                .header("x-api-key", key.trim())
                .header("anthropic-version", "2023-06-01")
                .send()
                .await
                .map_err(|e| format!("Claude models failed: {e}"))?;
            let (status, val) = read_status_and_json(resp).await?;
            if !status.is_success() {
                return Err(format_api_error("Claude", "catalog", status, &val));
            }
            let items = val["data"].as_array().cloned().unwrap_or_default();
            let mut list: Vec<ModelOption> = items
                .into_iter()
                .filter_map(|item| {
                    let id = item["id"].as_str()?.trim().to_string();
                    let label = item["display_name"]
                        .as_str()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| prettify_model_label(&id));
                    Some(ModelOption {
                        id,
                        label,
                        provider: "claude".to_string(),
                        supports_vision: true,
                        badge: None,
                    })
                })
                .collect();
            if let Some(first) = list.first_mut() {
                first.badge = Some("Recommended".to_string());
            }
            Ok(list)
        }
        "ollama" => {
            let base = base_url
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("http://127.0.0.1:11434");
            let url = format!("{}/api/tags", base.trim_end_matches('/'));
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Ollama unreachable: {e}"))?;
            let (status, val) = read_status_and_json(resp).await?;
            if !status.is_success() {
                return Err(format_api_error("Ollama", "tags", status, &val));
            }
            let items = val["models"].as_array().cloned().unwrap_or_default();
            let list: Vec<ModelOption> = items
                .into_iter()
                .filter_map(|item| {
                    let name = item["name"].as_str()?.trim().to_string();
                    let l = name.to_ascii_lowercase();
                    let vision = l.contains("vision")
                        || l.contains("-vl")
                        || l.contains("llava")
                        || l.contains("gemma3")
                        || l.contains("gemma4")
                        || l.contains("llama4")
                        || l.contains("pixtral")
                        || l.contains("minicpm-v")
                        || l.contains("mistral-small3");
                    Some(ModelOption {
                        label: name.clone(),
                        id: name,
                        provider: "ollama".to_string(),
                        supports_vision: vision,
                        badge: Some("Local".to_string()),
                    })
                })
                .collect();
            Ok(list)
        }
        other => Err(format!("Unsupported provider '{other}'")),
    }
}

pub fn build_user_text_with_extracted(m: &CopilotMessage) -> String {
    let mut parts = Vec::new();
    let trimmed = m.content.trim();
    if !trimmed.is_empty() {
        parts.push(trimmed.to_string());
    }
    for att in &m.attachments {
        if let Some(txt) = att
            .extracted_text
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            parts.push(format!("[Extracted PDF text — {}]:\n{}", att.name, txt));
        }
    }
    if parts.is_empty() && !m.attachments.is_empty() {
        return "Analyze the attached diagram/document and recreate it in Nodus.".to_string();
    }
    parts.join("\n\n")
}

pub fn build_responses_input(messages: &[CopilotMessage]) -> Vec<Value> {
    messages
        .iter()
        .map(|m| {
            if m.role == "assistant" {
                json!({
                    "type": "message",
                    "role": "assistant",
                    "content": [{ "type": "output_text", "text": m.content }]
                })
            } else {
                let mut content_blocks = Vec::new();
                let combined_text = build_user_text_with_extracted(m);
                if !combined_text.is_empty() {
                    content_blocks.push(json!({
                        "type": "input_text",
                        "text": combined_text
                    }));
                }
                for att in &m.attachments {
                    if !att.data_base64.trim().is_empty() {
                        let detail = att
                            .image_detail
                            .as_deref()
                            .filter(|d| matches!(*d, "high" | "low" | "auto"))
                            .unwrap_or("high");
                        content_blocks.push(json!({
                            "type": "input_image",
                            "image_url": format!("data:{};base64,{}", att.mime_type, att.data_base64),
                            "detail": detail
                        }));
                    }
                }
                json!({
                    "type": "message",
                    "role": "user",
                    "content": content_blocks
                })
            }
        })
        .collect()
}

pub async fn run_copilot_chat(
    engine: &SharedEngine,
    config: CopilotConfig,
    messages: Vec<CopilotMessage>,
    active_diagram_name: Option<String>,
    on_status: Option<StatusCallback>,
) -> Result<CopilotResponse, String> {
    let provider = config.provider.trim().to_lowercase();
    let has_attachments = messages.iter().any(|m| !m.attachments.is_empty());

    let workspace_ctx = {
        let st = engine.read().await;
        let p = st.bus.project();
        let diags: Vec<String> = p
            .diagrams
            .values()
            .map(|d| format!("{} ({:?})", d.name, d.kind))
            .collect();
        let els: Vec<String> = p
            .elements
            .values()
            .take(35)
            .map(|e| format!("{} [{}]", e.name, e.kind.label()))
            .collect();
        let diag_label = active_diagram_name
            .as_deref()
            .unwrap_or("NONE (empty workspace — call create_diagram first)");

        let mut prompt = format!(
            "You are NodusBot, an elite software & business architecture modeling agent. \
             Project: '{}'. Diagrams: [{}]. Active: {}. Elements: [{}]. \
             RESPONSE STYLE: Format explanations in crisp Markdown (headings, nested bullet/numbered lists, bold key terms, tables for comparisons, fenced code blocks). \
             LIVE PROGRESS: On multi-step modeling or PDF/image import tasks, call `report_progress` in PARALLEL alongside `batch_tools` (never waste an extra turn solely on `report_progress`) with 2-6 short checklist steps in the user's language, updating statuses as phases finish, plus a 1-sentence note explaining what you are doing and what comes next. For simple Q&A, answer directly without `report_progress`. \
             EFFICIENCY: The workspace summary above is current — do not call `get_workspace` unnecessarily. \
             Emit ALL elements, relations, `auto_layout`, and `run_linter` inside ONE `batch_tools` call (1-2 turns total). Call `get_diagram` with `compact: true` when inspecting.",
            p.name,
            diags.join(", "),
            diag_label,
            els.join(", ")
        );

        if p.mode == nodus_core::archimate::ProjectMode::ArchiMate {
            prompt.push_str(
                "\n\nARCHIMATE 3.2 STUDIO MODE:\
                 Use `create_diagram` (`kind: 'archimate_view'` or `'archimate_sketch'`, optional `viewpoint`), \
                 `create_archimate_element` (any of the 62 snake_case ArchiMate concepts, optional `parent` container node for nesting, `tags`), \
                 `connect_archimate` (validates against the ArchiMate 3.2 matrix — call `get_valid_archimate_relations` if unsure), \
                 and `set_diagram_viewpoint`. Organize top-to-bottom: Motivation/Strategy -> Business -> Application -> Technology/Physical."
            );
        }

        if has_attachments {
            prompt.push_str(
                "\n\nMODELIO / PDF / IMAGE RULES:\
                 1. Use extracted PDF text for exact spelling/diacritics/guards, and images for topology, lanes, gateways, and arrowheads.\
                 2. Call `create_diagram` first if no active diagram matches.\
                 3. For BPMN: Pools first, Swimlanes inside Pools (`lane`), Events/Tasks/Gateways/DataStores (`lane`, `attached_to` for boundary), then `connect_nodes` (`sequence_flow` with `guard`, `message_flow`, `data_association`).\
                 4. For Class/UseCase/Sequence/EP: keep stereotypes, visibility (`+`/`-`/`#`), multiplicities, fragments, and `create_note`.\
                 5. Finish with `auto_layout` + `run_linter` in the same `batch_tools` call; keep all labels verbatim in their original language. Note any blurry parts briefly."
            );
        }
        prompt
    };

    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|e| e.to_string())?;

    let mut all_tool_logs = Vec::new();
    let mut tools: Vec<Value> = tool_definitions()
        .into_iter()
        .filter(|t| t["name"].as_str() != Some("export_svg"))
        .collect();
    tools.push(report_progress_tool_def());

    let result = match provider.as_str() {
        "chatgpt" => {
            let (access_token, account_id) = auth::get_valid_chatgpt_credentials(&client).await?;
            let initial_model = if config.model.trim().is_empty() {
                match list_provider_models("chatgpt", config.base_url.as_deref()).await {
                    Ok(list) if !list.is_empty() => list[0].id.clone(),
                    _ => "gpt-5.3-codex".to_string(),
                }
            } else {
                config.model.trim().to_string()
            };

            match run_openai_responses(
                &client,
                engine,
                &config,
                &initial_model,
                &access_token,
                account_id.as_deref(),
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
                &on_status,
            )
            .await
            {
                Ok(resp) => Ok(resp),
                Err((true, first_err)) => {
                    // Model wasn't in the account's accessible catalog; try 1 live catalog fallback
                    let mut fallback_resp: Option<CopilotResponse> = None;
                    if let Ok(catalog) =
                        list_provider_models("chatgpt", config.base_url.as_deref()).await
                    {
                        if let Some(alt) = catalog.into_iter().find(|m| m.id != initial_model) {
                            let mut retry_logs = Vec::new();
                            if let Ok(resp) = run_openai_responses(
                                &client,
                                engine,
                                &config,
                                &alt.id,
                                &access_token,
                                account_id.as_deref(),
                                &workspace_ctx,
                                &messages,
                                &tools,
                                &mut retry_logs,
                                &on_status,
                            )
                            .await
                            {
                                all_tool_logs = retry_logs;
                                fallback_resp = Some(resp);
                            }
                        }
                    }
                    fallback_resp.ok_or(first_err)
                }
                Err((false, err)) => Err(err),
            }
        }
        "openrouter" => {
            let api_key = resolve_api_key("openrouter", &config)?;
            run_openai_compatible(
                &client,
                engine,
                &config,
                &api_key,
                "https://openrouter.ai/api/v1",
                "google/gemini-2.5-flash",
                "OpenRouter",
                Some(("https://github.com/CaptainSchumi95/nodus", "Nodus")),
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
                &on_status,
            )
            .await
        }
        "gemini" => {
            let api_key = resolve_api_key("gemini", &config)?;
            run_gemini(
                &client,
                engine,
                &config,
                &api_key,
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
                &on_status,
            )
            .await
        }
        "claude" | "anthropic" => {
            let api_key = resolve_api_key("claude", &config)?;
            run_claude(
                &client,
                engine,
                &config,
                &api_key,
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
                &on_status,
            )
            .await
        }
        "ollama" => {
            run_ollama(
                &client,
                engine,
                &config,
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
                &on_status,
            )
            .await
        }
        _ => {
            let api_key = resolve_api_key("openai", &config)?;
            run_openai_compatible(
                &client,
                engine,
                &config,
                &api_key,
                "https://api.openai.com/v1",
                "gpt-4o-mini",
                "OpenAI",
                None,
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
                &on_status,
            )
            .await
        }
    };
    emit_status(&on_status, "done", 0, "", all_tool_logs.len());
    result
}

#[allow(clippy::too_many_arguments)]
async fn run_gemini(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
    api_key: &str,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
    on_status: &Option<StatusCallback>,
) -> Result<CopilotResponse, String> {
    let mut total_usage = TokenUsage::default();
    let model = if config.model.trim().is_empty() {
        "gemini-2.5-flash"
    } else {
        config.model.trim()
    };
    let base = config
        .base_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("https://generativelanguage.googleapis.com/v1beta");
    let url = format!(
        "{}/models/{}:generateContent?key={}",
        base.trim_end_matches('/'),
        model,
        api_key.trim()
    );

    let func_decls: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "name": t["name"],
                "description": t["description"],
                "parameters": sanitize_gemini_schema(&t["inputSchema"])
            })
        })
        .collect();

    let mut contents: Vec<Value> = messages
        .iter()
        .map(|m| {
            let mut parts = Vec::new();
            let text = if m.role == "assistant" {
                m.content.clone()
            } else {
                build_user_text_with_extracted(m)
            };
            if !text.is_empty() {
                parts.push(json!({ "text": text }));
            }
            for att in &m.attachments {
                if !att.data_base64.trim().is_empty() {
                    parts.push(json!({
                        "inlineData": {
                            "mimeType": att.mime_type,
                            "data": att.data_base64
                        }
                    }));
                }
            }
            if parts.is_empty() {
                parts.push(json!({ "text": "" }));
            }
            json!({
                "role": if m.role == "assistant" { "model" } else { "user" },
                "parts": parts
            })
        })
        .collect();

    for turn in 0..MAX_TOOL_TURNS {
        emit_status(on_status, "thinking", turn + 1, "", logs.len());
        let body = json!({
            "systemInstruction": { "parts": [{ "text": system_prompt }] },
            "contents": contents,
            "tools": [{ "functionDeclarations": func_decls }]
        });
        let resp = client
            .post(&url)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Gemini request failed: {e}"))?;
        let (status, val) = read_status_and_json(resp).await?;
        if !status.is_success() {
            return Err(format_api_error("Gemini", model, status, &val));
        }
        total_usage.add_assign(&extract_gemini_usage(&val));

        let parts = val["candidates"][0]["content"]["parts"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        contents.push(json!({ "role": "model", "parts": parts }));

        let mut call_items = Vec::new();
        let mut text_parts = Vec::new();
        for p in &parts {
            if let Some(fc) = p.get("functionCall") {
                let name = fc["name"].as_str().unwrap_or("").to_string();
                let args = fc.get("args").cloned().unwrap_or_else(|| json!({}));
                call_items.push(ToolCallItem {
                    name,
                    arguments: args,
                });
            } else if let Some(t) = p.get("text").and_then(|v| v.as_str()) {
                text_parts.push(t.to_string());
            }
        }

        if call_items.is_empty() {
            return Ok(CopilotResponse {
                reply: text_parts.join("\n"),
                tool_calls: logs.clone(),
                used_model: Some(model.to_string()),
                usage: if total_usage.is_empty() { None } else { Some(total_usage) },
            });
        }

        let note_text = text_parts.join("\n").trim().to_string();
        if !note_text.is_empty() {
            emit_status_full(
                on_status,
                CopilotStatusEvent {
                    phase: "note".to_string(),
                    turn: turn + 1,
                    detail: String::new(),
                    tool_count: logs.len(),
                    focus: None,
                    note: Some(note_text),
                    steps: None,
                },
            );
        }

        let batch_res =
            execute_agent_turn_calls(engine, &call_items, logs, on_status, turn + 1).await;
        let mut resp_parts = Vec::new();
        for (item, res_val) in call_items.iter().zip(batch_res) {
            let compact = compact_tool_result_for_llm(&item.name, &res_val);
            resp_parts.push(json!({
                "functionResponse": {
                    "name": item.name,
                    "response": compact
                }
            }));
        }
        contents.push(json!({ "role": "user", "parts": resp_parts }));
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
        used_model: Some(model.to_string()),
        usage: if total_usage.is_empty() { None } else { Some(total_usage) },
    })
}

#[allow(clippy::too_many_arguments)]
async fn run_claude(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
    api_key: &str,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
    on_status: &Option<StatusCallback>,
) -> Result<CopilotResponse, String> {
    let mut total_usage = TokenUsage::default();
    let model = if config.model.trim().is_empty() {
        "claude-sonnet-4-20250514"
    } else {
        config.model.trim()
    };
    let url = config
        .base_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("https://api.anthropic.com/v1/messages");

    let claude_tools: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "name": t["name"],
                "description": t["description"],
                "input_schema": t["inputSchema"]
            })
        })
        .collect();

    let mut conv: Vec<Value> = messages
        .iter()
        .map(|m| {
            if m.role == "assistant" || m.attachments.is_empty() {
                json!({
                    "role": m.role,
                    "content": if m.role == "assistant" { m.content.clone() } else { build_user_text_with_extracted(m) }
                })
            } else {
                let mut blocks = Vec::new();
                for att in &m.attachments {
                    if !att.data_base64.trim().is_empty() {
                        blocks.push(json!({
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": att.mime_type,
                                "data": att.data_base64
                            }
                        }));
                    }
                }
                let text = build_user_text_with_extracted(m);
                if !text.is_empty() {
                    blocks.push(json!({ "type": "text", "text": text }));
                }
                json!({ "role": "user", "content": blocks })
            }
        })
        .collect();

    for turn in 0..MAX_TOOL_TURNS {
        emit_status(on_status, "thinking", turn + 1, "", logs.len());
        let body = json!({
            "model": model,
            "max_tokens": 8192,
            "system": system_prompt,
            "messages": conv,
            "tools": claude_tools
        });
        let resp = client
            .post(url)
            .header("x-api-key", api_key.trim())
            .header("anthropic-version", "2023-06-01")
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Claude request failed: {e}"))?;
        let (status, val) = read_status_and_json(resp).await?;
        if !status.is_success() {
            return Err(format_api_error("Claude", model, status, &val));
        }
        total_usage.add_assign(&extract_claude_usage(&val));

        let content = val["content"].as_array().cloned().unwrap_or_default();
        conv.push(json!({ "role": "assistant", "content": content }));

        let mut call_ids = Vec::new();
        let mut call_items = Vec::new();
        let mut text_parts = Vec::new();

        for block in &content {
            match block["type"].as_str() {
                Some("tool_use") => {
                    call_ids.push(block["id"].as_str().unwrap_or("").to_string());
                    call_items.push(ToolCallItem {
                        name: block["name"].as_str().unwrap_or("").to_string(),
                        arguments: block.get("input").cloned().unwrap_or_else(|| json!({})),
                    });
                }
                Some("text") => {
                    if let Some(t) = block["text"].as_str() {
                        text_parts.push(t.to_string());
                    }
                }
                _ => {}
            }
        }

        if call_items.is_empty() {
            return Ok(CopilotResponse {
                reply: text_parts.join("\n"),
                tool_calls: logs.clone(),
                used_model: Some(model.to_string()),
                usage: if total_usage.is_empty() { None } else { Some(total_usage) },
            });
        }

        let note_text = text_parts.join("\n").trim().to_string();
        if !note_text.is_empty() {
            emit_status_full(
                on_status,
                CopilotStatusEvent {
                    phase: "note".to_string(),
                    turn: turn + 1,
                    detail: String::new(),
                    tool_count: logs.len(),
                    focus: None,
                    note: Some(note_text),
                    steps: None,
                },
            );
        }

        let batch_res =
            execute_agent_turn_calls(engine, &call_items, logs, on_status, turn + 1).await;
        let tool_results: Vec<Value> = call_ids
            .into_iter()
            .zip(call_items.iter().zip(batch_res))
            .map(|(cid, (item, res))| {
                let compact = compact_tool_result_for_llm(&item.name, &res);
                json!({
                    "type": "tool_result",
                    "tool_use_id": cid,
                    "content": compact.to_string()
                })
            })
            .collect();
        conv.push(json!({ "role": "user", "content": tool_results }));
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
        used_model: Some(model.to_string()),
        usage: if total_usage.is_empty() { None } else { Some(total_usage) },
    })
}

#[allow(clippy::too_many_arguments)]
async fn run_openai_compatible(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
    api_key: &str,
    default_base_url: &str,
    default_model: &str,
    provider_label: &str,
    openrouter_headers: Option<(&str, &str)>,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
    on_status: &Option<StatusCallback>,
) -> Result<CopilotResponse, String> {
    let mut total_usage = TokenUsage::default();
    let model = if config.model.trim().is_empty() {
        default_model
    } else {
        config.model.trim()
    };
    let base = config
        .base_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(default_base_url);
    let url = format!("{}/chat/completions", base.trim_end_matches('/'));

    let oa_tools: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "type": "function",
                "function": {
                    "name": t["name"],
                    "description": t["description"],
                    "parameters": t["inputSchema"]
                }
            })
        })
        .collect();

    let mut conv = vec![json!({ "role": "system", "content": system_prompt })];
    for m in messages {
        if m.role == "assistant" || m.attachments.is_empty() {
            conv.push(json!({
                "role": m.role,
                "content": if m.role == "assistant" { m.content.clone() } else { build_user_text_with_extracted(m) }
            }));
        } else {
            let mut content_blocks = Vec::new();
            let text = build_user_text_with_extracted(m);
            if !text.is_empty() {
                content_blocks.push(json!({ "type": "text", "text": text }));
            }
            for att in &m.attachments {
                if !att.data_base64.trim().is_empty() {
                    let detail = att
                        .image_detail
                        .as_deref()
                        .filter(|d| matches!(*d, "high" | "low" | "auto"))
                        .unwrap_or("high");
                    content_blocks.push(json!({
                        "type": "image_url",
                        "image_url": {
                            "url": format!("data:{};base64,{}", att.mime_type, att.data_base64),
                            "detail": detail
                        }
                    }));
                }
            }
            conv.push(json!({ "role": "user", "content": content_blocks }));
        }
    }

    for turn in 0..MAX_TOOL_TURNS {
        emit_status(on_status, "thinking", turn + 1, "", logs.len());
        let body = json!({
            "model": model,
            "messages": conv,
            "tools": oa_tools
        });
        let mut req = client.post(&url).bearer_auth(api_key.trim());
        if let Some((referer, title)) = openrouter_headers {
            req = req
                .header("HTTP-Referer", referer)
                .header("X-Title", title);
        }
        let resp = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("{provider_label} request failed: {e}"))?;
        let (status, val) = read_status_and_json(resp).await?;
        if !status.is_success() {
            return Err(format_api_error(provider_label, model, status, &val));
        }
        total_usage.add_assign(&extract_chat_completions_usage(&val));

        let msg = val["choices"][0]["message"].clone();
        conv.push(msg.clone());

        let tcs = msg["tool_calls"].as_array().cloned().unwrap_or_default();
        if tcs.is_empty() {
            return Ok(CopilotResponse {
                reply: msg["content"].as_str().unwrap_or("").to_string(),
                tool_calls: logs.clone(),
                used_model: Some(model.to_string()),
                usage: if total_usage.is_empty() { None } else { Some(total_usage) },
            });
        }

        let mut call_ids = Vec::new();
        let mut call_items = Vec::new();
        for tc in &tcs {
            call_ids.push(tc["id"].as_str().unwrap_or("").to_string());
            let fname = tc["function"]["name"].as_str().unwrap_or("").to_string();
            let raw_args = tc["function"]["arguments"].as_str().unwrap_or("{}");
            let args: Value = serde_json::from_str(raw_args).unwrap_or_else(|_| json!({}));
            call_items.push(ToolCallItem {
                name: fname,
                arguments: args,
            });
        }

        let note_text = msg["content"].as_str().unwrap_or("").trim().to_string();
        if !note_text.is_empty() {
            emit_status_full(
                on_status,
                CopilotStatusEvent {
                    phase: "note".to_string(),
                    turn: turn + 1,
                    detail: String::new(),
                    tool_count: logs.len(),
                    focus: None,
                    note: Some(note_text),
                    steps: None,
                },
            );
        }

        let batch_res =
            execute_agent_turn_calls(engine, &call_items, logs, on_status, turn + 1).await;
        for (cid, (item, res)) in call_ids.into_iter().zip(call_items.iter().zip(batch_res)) {
            let compact = compact_tool_result_for_llm(&item.name, &res);
            conv.push(json!({
                "role": "tool",
                "tool_call_id": cid,
                "content": compact.to_string()
            }));
        }
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
        used_model: Some(model.to_string()),
        usage: if total_usage.is_empty() { None } else { Some(total_usage) },
    })
}

#[derive(Default)]
struct ResponsesSseParser {
    byte_buf: Vec<u8>,
    completed_response: Option<Value>,
    done_items: Vec<Value>,
    streamed_text: String,
    pending_calls: BTreeMap<String, (String, String, String)>,
    call_order: Vec<String>,
    last_stream_hint: Option<String>,
}

impl ResponsesSseParser {
    fn feed(&mut self, bytes: &[u8]) -> std::result::Result<(), (bool, Value)> {
        self.byte_buf.extend_from_slice(bytes);
        while let Some((idx, sep_len)) = find_sse_boundary(&self.byte_buf) {
            let block: Vec<u8> = self.byte_buf.drain(..idx).collect();
            self.byte_buf.drain(..sep_len);
            let text = String::from_utf8_lossy(&block);
            self.process_event_block(&text)?;
        }
        Ok(())
    }

    fn finish(mut self) -> std::result::Result<Value, (bool, Value)> {
        if !self.byte_buf.is_empty() {
            let text = String::from_utf8_lossy(&self.byte_buf).into_owned();
            self.byte_buf.clear();
            self.process_event_block(&text)?;
        }

        if let Some(resp) = self.completed_response {
            let has_output = resp["output"]
                .as_array()
                .is_some_and(|arr| !arr.is_empty());
            let has_text = resp["output_text"]
                .as_str()
                .is_some_and(|s| !s.is_empty());
            if has_output || (has_text && self.done_items.is_empty()) {
                return Ok(resp);
            }
        }

        if !self.done_items.is_empty() {
            return Ok(json!({ "output": self.done_items }));
        }

        let mut synthesized = Vec::new();
        for key in self.call_order {
            if let Some((call_id, name, args)) = self.pending_calls.get(&key) {
                synthesized.push(json!({
                    "type": "function_call",
                    "call_id": call_id,
                    "name": name,
                    "arguments": if args.is_empty() { "{}" } else { args.as_str() }
                }));
            }
        }
        if !self.streamed_text.is_empty() {
            synthesized.push(json!({
                "type": "message",
                "content": [{ "type": "output_text", "text": self.streamed_text }]
            }));
        }

        Ok(json!({ "output": synthesized }))
    }

    fn process_event_block(&mut self, block: &str) -> std::result::Result<(), (bool, Value)> {
        let mut data_lines = Vec::new();
        for line in block.lines() {
            let clean = line.trim_end_matches('\r');
            if let Some(rest) = clean.strip_prefix("data:") {
                data_lines.push(rest.strip_prefix(' ').unwrap_or(rest));
            }
        }
        if data_lines.is_empty() {
            return Ok(());
        }
        let payload = data_lines.join("\n");
        let trimmed = payload.trim();
        if trimmed.is_empty() || trimmed == "[DONE]" {
            return Ok(());
        }
        let Ok(ev) = serde_json::from_str::<Value>(trimmed) else {
            return Ok(());
        };

        match ev["type"].as_str() {
            Some("response.completed") => {
                if ev.get("response").is_some_and(|v| !v.is_null()) {
                    self.completed_response = Some(ev["response"].clone());
                }
            }
            Some("response.failed") => {
                let err_val = if ev["response"]["error"].is_object() {
                    json!({ "error": ev["response"]["error"] })
                } else if ev.get("error").is_some_and(|v| !v.is_null()) {
                    ev.clone()
                } else {
                    ev["response"].clone()
                };
                return Err((is_model_not_found_value(&err_val), err_val));
            }
            Some("error") => {
                let err_val = if ev.get("error").is_some_and(|v| v.is_object()) {
                    ev.clone()
                } else {
                    json!({ "error": ev })
                };
                return Err((is_model_not_found_value(&err_val), err_val));
            }
            Some("response.output_item.done") => {
                if let Some(item) = ev.get("item").filter(|v| v.is_object()) {
                    self.done_items.push(item.clone());
                }
            }
            Some("response.output_item.added") => {
                if let Some(item) = ev.get("item").filter(|v| v["type"].as_str() == Some("function_call")) {
                    let key = item["id"]
                        .as_str()
                        .or_else(|| item["call_id"].as_str())
                        .unwrap_or("")
                        .to_string();
                    let call_id = item["call_id"]
                        .as_str()
                        .or_else(|| item["id"].as_str())
                        .unwrap_or("")
                        .to_string();
                    let name = item["name"].as_str().unwrap_or("").to_string();
                    let args = item["arguments"].as_str().unwrap_or("").to_string();
                    if !name.is_empty() {
                        self.last_stream_hint = Some(name.clone());
                    }
                    if !key.is_empty() {
                        if !self.pending_calls.contains_key(&key) {
                            self.call_order.push(key.clone());
                        }
                        self.pending_calls.insert(key, (call_id, name, args));
                    }
                }
            }
            Some("response.function_call_arguments.delta") => {
                let key = ev["item_id"].as_str().unwrap_or("");
                let delta = ev["delta"].as_str().unwrap_or("");
                if let Some(entry) = self.pending_calls.get_mut(key) {
                    entry.2.push_str(delta);
                }
            }
            Some("response.function_call_arguments.done") => {
                let key = ev["item_id"].as_str().unwrap_or("");
                let args = ev["arguments"].as_str().unwrap_or("");
                if let Some(entry) = self.pending_calls.get_mut(key) {
                    entry.2 = args.to_string();
                }
            }
            Some("response.output_text.delta") => {
                if let Some(delta) = ev["delta"].as_str() {
                    if self.streamed_text.is_empty() {
                        self.last_stream_hint = Some("reply".to_string());
                    }
                    self.streamed_text.push_str(delta);
                }
            }
            _ => {}
        }

        Ok(())
    }
}

fn find_sse_boundary(buf: &[u8]) -> Option<(usize, usize)> {
    let mut i = 0usize;
    while i + 1 < buf.len() {
        if i + 3 < buf.len()
            && buf[i] == b'\r'
            && buf[i + 1] == b'\n'
            && buf[i + 2] == b'\r'
            && buf[i + 3] == b'\n'
        {
            return Some((i, 4));
        }
        if buf[i] == b'\n' && buf[i + 1] == b'\n' {
            return Some((i, 2));
        }
        i += 1;
    }
    None
}

#[cfg(test)]
pub fn parse_responses_sse_bytes(raw: &[u8]) -> std::result::Result<Value, (bool, Value)> {
    let mut parser = ResponsesSseParser::default();
    parser.feed(raw)?;
    parser.finish()
}

#[allow(clippy::too_many_arguments)]
async fn run_openai_responses(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
    model: &str,
    access_token: &str,
    account_id: Option<&str>,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
    on_status: &Option<StatusCallback>,
) -> std::result::Result<CopilotResponse, (bool, String)> {
    let mut total_usage = TokenUsage::default();
    let base = config
        .base_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("https://api.openai.com/v1");
    let url = format!("{}/responses", base.trim_end_matches('/'));

    let resp_tools: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "type": "function",
                "name": t["name"],
                "description": t["description"],
                "parameters": t["inputSchema"]
            })
        })
        .collect();

    let mut input_items = build_responses_input(messages);

    for turn in 0..MAX_TOOL_TURNS {
        emit_status(on_status, "thinking", turn + 1, "", logs.len());
        let body = json!({
            "model": model,
            "instructions": system_prompt,
            "store": false,
            "stream": true,
            "input": input_items,
            "tools": resp_tools
        });
        let mut req = client
            .post(&url)
            .bearer_auth(access_token.trim())
            .header("Accept", "text/event-stream");
        if let Some(aid) = account_id.filter(|s| !s.trim().is_empty()) {
            req = req.header("ChatGPT-Account-Id", aid);
        }
        let mut resp = req
            .json(&body)
            .send()
            .await
            .map_err(|e| (false, format!("ChatGPT request failed: {e}")))?;
        let status = resp.status();
        if !status.is_success() {
            let raw_err = resp.text().await.unwrap_or_default();
            let val = parse_json_or_text(&raw_err);
            let can_retry = turn == 0 && is_model_not_found_error(status, &val);
            return Err((can_retry, format_api_error("ChatGPT", model, status, &val)));
        }

        let mut parser = ResponsesSseParser::default();
        let mut emitted_hint: Option<String> = None;
        let mut text_emitted_len: usize = 0;
        let mut last_delta_flush = std::time::Instant::now();
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|e| (false, format!("ChatGPT stream error: {e}")))?
        {
            if let Err((is_model_err, err_val)) = parser.feed(&chunk) {
                let st = if is_model_err {
                    reqwest::StatusCode::BAD_REQUEST
                } else {
                    status
                };
                return Err((
                    turn == 0 && is_model_err,
                    format_api_error("ChatGPT", model, st, &err_val),
                ));
            }
            if parser.last_stream_hint != emitted_hint {
                emitted_hint = parser.last_stream_hint.clone();
                if let Some(ref hint) = emitted_hint {
                    emit_status(on_status, "streaming", turn + 1, hint.as_str(), logs.len());
                }
            }
            let pending = parser.streamed_text.len().saturating_sub(text_emitted_len);
            if pending >= 32
                || (pending > 0 && last_delta_flush.elapsed() >= std::time::Duration::from_millis(55))
            {
                let delta = parser.streamed_text[text_emitted_len..].to_string();
                text_emitted_len = parser.streamed_text.len();
                last_delta_flush = std::time::Instant::now();
                emit_status(on_status, "text_delta", turn + 1, delta, logs.len());
            }
        }
        if parser.streamed_text.len() > text_emitted_len {
            let delta = parser.streamed_text[text_emitted_len..].to_string();
            emit_status(on_status, "text_delta", turn + 1, delta, logs.len());
        }
        let val = match parser.finish() {
            Ok(v) => v,
            Err((is_model_err, err_val)) => {
                let st = if is_model_err {
                    reqwest::StatusCode::BAD_REQUEST
                } else {
                    status
                };
                return Err((
                    turn == 0 && is_model_err,
                    format_api_error("ChatGPT", model, st, &err_val),
                ));
            }
        };
        total_usage.add_assign(&extract_responses_usage(&val));

        let output_arr = val["output"].as_array().cloned().unwrap_or_default();
        let mut call_ids = Vec::new();
        let mut call_items = Vec::new();
        let mut raw_calls = Vec::new();
        let mut text_parts = Vec::new();

        for item in &output_arr {
            match item["type"].as_str() {
                Some("function_call") => {
                    let cid = item["call_id"]
                        .as_str()
                        .or_else(|| item["id"].as_str())
                        .unwrap_or("")
                        .to_string();
                    let fname = item["name"].as_str().unwrap_or("").to_string();
                    let raw_args = item["arguments"].as_str().unwrap_or("{}");
                    let args: Value = serde_json::from_str(raw_args).unwrap_or_else(|_| json!({}));
                    call_ids.push(cid.clone());
                    raw_calls.push((cid, fname.clone(), raw_args.to_string()));
                    call_items.push(ToolCallItem {
                        name: fname,
                        arguments: args,
                    });
                }
                Some("message") => {
                    if let Some(blocks) = item["content"].as_array() {
                        for b in blocks {
                            if let Some(t) = b["text"].as_str() {
                                text_parts.push(t.to_string());
                            }
                        }
                    }
                }
                _ => {}
            }
        }

        if call_items.is_empty() {
            let reply = if text_parts.is_empty() {
                val["output_text"].as_str().unwrap_or("").to_string()
            } else {
                text_parts.join("\n")
            };
            return Ok(CopilotResponse {
                reply,
                tool_calls: logs.clone(),
                used_model: Some(model.to_string()),
                usage: if total_usage.is_empty() { None } else { Some(total_usage) },
            });
        }

        if !text_parts.is_empty() {
            let joined = text_parts.join("\n");
            let trimmed = joined.trim();
            if !trimmed.is_empty() {
                emit_status_full(
                    on_status,
                    CopilotStatusEvent {
                        phase: "note".to_string(),
                        turn: turn + 1,
                        detail: String::new(),
                        tool_count: logs.len(),
                        focus: None,
                        note: Some(trimmed.to_string()),
                        steps: None,
                    },
                );
            }
            input_items.push(json!({
                "type": "message",
                "role": "assistant",
                "content": [{ "type": "output_text", "text": joined }]
            }));
        }
        for (cid, fname, raw_args) in raw_calls {
            input_items.push(json!({
                "type": "function_call",
                "call_id": cid,
                "name": fname,
                "arguments": raw_args
            }));
        }

        let batch_res =
            execute_agent_turn_calls(engine, &call_items, logs, on_status, turn + 1).await;
        for (cid, (item, res)) in call_ids.into_iter().zip(call_items.iter().zip(batch_res)) {
            let compact = compact_tool_result_for_llm(&item.name, &res);
            input_items.push(json!({
                "type": "function_call_output",
                "call_id": cid,
                "output": compact.to_string()
            }));
        }
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
        used_model: Some(model.to_string()),
        usage: if total_usage.is_empty() { None } else { Some(total_usage) },
    })
}

#[allow(clippy::too_many_arguments)]
async fn run_ollama(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
    on_status: &Option<StatusCallback>,
) -> Result<CopilotResponse, String> {
    let mut total_usage = TokenUsage::default();
    let model = if config.model.trim().is_empty() {
        "llama3.2-vision"
    } else {
        config.model.trim()
    };
    let base = config
        .base_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("http://127.0.0.1:11434");
    let url = format!("{}/api/chat", base.trim_end_matches('/'));

    let ol_tools: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "type": "function",
                "function": {
                    "name": t["name"],
                    "description": t["description"],
                    "parameters": t["inputSchema"]
                }
            })
        })
        .collect();

    let mut conv = vec![json!({ "role": "system", "content": system_prompt })];
    for m in messages {
        if m.role == "assistant" || m.attachments.is_empty() {
            conv.push(json!({
                "role": m.role,
                "content": if m.role == "assistant" { m.content.clone() } else { build_user_text_with_extracted(m) }
            }));
        } else {
            let images: Vec<String> = m
                .attachments
                .iter()
                .filter(|a| !a.data_base64.trim().is_empty())
                .map(|a| a.data_base64.clone())
                .collect();
            let mut msg_obj = json!({
                "role": m.role,
                "content": build_user_text_with_extracted(m)
            });
            if !images.is_empty() {
                msg_obj["images"] = Value::Array(images.into_iter().map(Value::String).collect());
            }
            conv.push(msg_obj);
        }
    }

    for turn in 0..MAX_TOOL_TURNS {
        emit_status(on_status, "thinking", turn + 1, "", logs.len());
        let body = json!({
            "model": model,
            "messages": conv,
            "stream": false,
            "tools": ol_tools
        });
        let resp = client
            .post(&url)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Ollama request failed: {e}"))?;
        let (status, val) = read_status_and_json(resp).await?;
        if !status.is_success() {
            return Err(format_api_error("Ollama", model, status, &val));
        }
        total_usage.add_assign(&extract_ollama_usage(&val));

        let msg = val["message"].clone();
        conv.push(msg.clone());
        let tcs = msg["tool_calls"].as_array().cloned().unwrap_or_default();
        if tcs.is_empty() {
            return Ok(CopilotResponse {
                reply: msg["content"].as_str().unwrap_or("").to_string(),
                tool_calls: logs.clone(),
                used_model: Some(model.to_string()),
                usage: if total_usage.is_empty() { None } else { Some(total_usage) },
            });
        }

        let mut call_items = Vec::new();
        for tc in &tcs {
            call_items.push(ToolCallItem {
                name: tc["function"]["name"].as_str().unwrap_or("").to_string(),
                arguments: tc["function"].get("arguments").cloned().unwrap_or_else(|| json!({})),
            });
        }

        let note_text = msg["content"].as_str().unwrap_or("").trim().to_string();
        if !note_text.is_empty() {
            emit_status_full(
                on_status,
                CopilotStatusEvent {
                    phase: "note".to_string(),
                    turn: turn + 1,
                    detail: String::new(),
                    tool_count: logs.len(),
                    focus: None,
                    note: Some(note_text),
                    steps: None,
                },
            );
        }

        let batch_res =
            execute_agent_turn_calls(engine, &call_items, logs, on_status, turn + 1).await;
        for (item, res) in call_items.iter().zip(batch_res) {
            let compact = compact_tool_result_for_llm(&item.name, &res);
            conv.push(json!({ "role": "tool", "content": compact.to_string() }));
        }
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
        used_model: Some(model.to_string()),
        usage: if total_usage.is_empty() { None } else { Some(total_usage) },
    })
}

async fn execute_batch_with_logs(
    engine: &SharedEngine,
    label: &str,
    items: &[ToolCallItem],
    logs: &mut Vec<ExecutedToolLog>,
) -> Vec<Value> {
    match execute_batch_calls(engine, label, ActorTag::AiAgent, items).await {
        Ok(val) => {
            let mut results = val["results"].as_array().cloned().unwrap_or_default();
            for item in items {
                logs.push(ExecutedToolLog {
                    name: item.name.clone(),
                    status: "ok".to_string(),
                    summary: format!("mcp.{}({})", item.name, item.arguments),
                });
            }
            while results.len() < items.len() {
                results.push(json!({ "ok": true }));
            }
            results.truncate(items.len());
            results
        }
        Err(err) => {
            let msg = err.to_string();
            for item in items {
                logs.push(ExecutedToolLog {
                    name: item.name.clone(),
                    status: "error".to_string(),
                    summary: msg.clone(),
                });
            }
            vec![
                json!({
                    "error": msg,
                    "note": "Batch rolled back atomically; inspect arguments and retry."
                });
                items.len()
            ]
        }
    }
}

fn sanitize_gemini_schema(schema: &Value) -> Value {
    let mut cloned = schema.clone();
    if let Some(obj) = cloned.as_object_mut() {
        obj.remove("$schema");
        if let Some(props) = obj.get_mut("properties").and_then(|v| v.as_object_mut()) {
            for (_, v) in props.iter_mut() {
                *v = sanitize_gemini_schema(v);
            }
        }
    }
    cloned
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prettifies_common_model_ids() {
        assert_eq!(prettify_model_label("gpt-5.3-codex"), "GPT-5.3-Codex");
        assert_eq!(prettify_model_label("gpt-4o-mini"), "GPT-4o-Mini");
        assert_eq!(
            prettify_model_label("google/gemini-2.5-flash"),
            "Gemini 2.5 Flash"
        );
        assert_eq!(
            prettify_model_label("claude-sonnet-4-20250514"),
            "Claude Sonnet 4"
        );
    }

    #[test]
    fn parse_openai_models_filters_non_chat_and_ranks_newest_first() {
        let payload = json!({
            "data": [
                { "id": "whisper-1", "created": 9999999 },
                { "id": "text-embedding-3-large", "created": 9999999 },
                { "id": "gpt-4o-mini", "created": 1700000 },
                { "id": "gpt-5.3-codex", "created": 1750000 }
            ]
        });
        let parsed = parse_openai_models_response(&payload, "chatgpt");
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].id, "gpt-5.3-codex");
        assert_eq!(parsed[0].badge.as_deref(), Some("Recommended"));
        assert!(parsed[0].supports_vision);
        assert_eq!(parsed[1].id, "gpt-4o-mini");
    }

    #[test]
    fn format_api_error_gives_concise_model_catalog_message() {
        let body = json!({
            "detail": "The 'gpt-5.4' model is not supported when using Codex with a ChatGPT account.",
            "error": {
                "code": "model_not_found",
                "message": "The 'gpt-5.4' model is not supported when using Codex with a ChatGPT account.",
                "subreason": "model_not_in_accessible_catalog"
            }
        });
        let msg = format_api_error("ChatGPT", "gpt-5.4", reqwest::StatusCode::BAD_REQUEST, &body);
        assert!(msg.contains("not available on your ChatGPT account"));
        assert!(msg.contains("Choose another model"));
        assert!(!msg.contains("model_not_in_accessible_catalog"));
    }

    #[test]
    fn extracted_pdf_text_and_responses_input_are_formatted() {
        let msgs = vec![
            CopilotMessage {
                role: "user".to_string(),
                content: "Prerob tento BPMN proces".to_string(),
                attachments: vec![CopilotAttachment {
                    name: "proces.pdf (p.1/1)".to_string(),
                    mime_type: "image/png".to_string(),
                    data_base64: "AAAA".to_string(),
                    extracted_text: Some("Schválenie objednávky".to_string()),
                    image_detail: Some("high".to_string()),
                }],
            },
            CopilotMessage {
                role: "assistant".to_string(),
                content: "Hotovo".to_string(),
                attachments: Vec::new(),
            },
        ];

        let combined = build_user_text_with_extracted(&msgs[0]);
        assert!(combined.contains("Prerob tento BPMN proces"));
        assert!(combined.contains("[Extracted PDF text — proces.pdf (p.1/1)]"));
        assert!(combined.contains("Schválenie objednávky"));

        let items = build_responses_input(&msgs);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0]["type"], "message");
        assert_eq!(items[0]["role"], "user");
        assert_eq!(items[0]["content"][0]["type"], "input_text");
        assert_eq!(items[0]["content"][1]["type"], "input_image");
        assert_eq!(
            items[0]["content"][1]["image_url"],
            "data:image/png;base64,AAAA"
        );
        assert_eq!(items[1]["type"], "message");
        assert_eq!(items[1]["role"], "assistant");
        assert_eq!(items[1]["content"][0]["type"], "output_text");
    }

    #[test]
    fn sse_parser_handles_split_utf8_text_deltas_and_function_calls() {
        let ev1 = r#"event: response.output_text.delta
data: {"type":"response.output_text.delta","delta":"Schválenie "}

"#
        .as_bytes();
        let ev2 = br#"event: response.output_item.done
data: {"type":"response.output_item.done","item":{"type":"function_call","call_id":"call_1","name":"create_diagram","arguments":"{\"name\":\"Hotel\",\"kind\":\"bpmn\"}"}}

data: {"type":"response.completed","response":{"output":[{"type":"function_call","call_id":"call_1","name":"create_diagram","arguments":"{\"name\":\"Hotel\",\"kind\":\"bpmn\"}"}]}}

"#;

        let mut parser = ResponsesSseParser::default();
        // Split right in the middle of the multi-byte 'á' inside ev1!
        let split_at = ev1
            .windows(2)
            .position(|w| w == "á".as_bytes())
            .expect("utf8 á")
            + 1;
        parser.feed(&ev1[..split_at]).unwrap();
        parser.feed(&ev1[split_at..]).unwrap();
        parser.feed(ev2).unwrap();
        let out = parser.finish().unwrap();
        assert_eq!(out["output"][0]["type"], "function_call");
        assert_eq!(out["output"][0]["name"], "create_diagram");

        // Text-only delta fallback (no response.completed)
        let text_only = b"data: {\"type\":\"response.output_text.delta\",\"delta\":\"Hotovo \xC5\xA1\"}\n\ndata: [DONE]\n\n";
        let txt_out = parse_responses_sse_bytes(text_only).unwrap();
        assert_eq!(txt_out["output"][0]["content"][0]["text"], "Hotovo š");
    }

    #[test]
    fn sse_parser_handles_response_failed_event() {
        let failed = br#"data: {"type":"response.failed","response":{"error":{"code":"model_not_found","message":"bad model","subreason":"model_not_in_accessible_catalog"}}}

"#;
        let err = parse_responses_sse_bytes(failed).unwrap_err();
        assert!(err.0);
        assert_eq!(err.1["error"]["code"], "model_not_found");
    }

    #[test]
    fn compact_tool_result_shrinks_batch_and_preserves_errors() {
        let huge_batch = json!({
            "ok": true,
            "count": 12,
            "results": [
                { "diagram_id": "d1", "name": "Hotel", "kind": "bpmn" },
                { "element_id": "e1", "name": "Very verbose payload" }
            ]
        });
        let compacted = compact_tool_result_for_llm("batch_tools", &huge_batch);
        assert_eq!(compacted["ok"], true);
        assert_eq!(compacted["count"], 12);
        assert_eq!(compacted["notes"][0]["diagram_id"], "d1");

        let err_val = json!({ "error": "batch_tools call #1 failed" });
        assert_eq!(compact_tool_result_for_llm("batch_tools", &err_val), err_val);
    }

    #[test]
    fn extract_responses_usage_reads_cached_tokens() {
        let val = json!({
            "usage": {
                "input_tokens": 12400,
                "output_tokens": 950,
                "total_tokens": 13350,
                "input_tokens_details": { "cached_tokens": 8192 }
            }
        });
        let u = extract_responses_usage(&val);
        assert_eq!(u.input_tokens, 12400);
        assert_eq!(u.output_tokens, 950);
        assert_eq!(u.cached_tokens, 8192);
        assert_eq!(u.total_tokens, 13350);
    }

    #[test]
    fn report_progress_is_virtual_and_parses_steps() {
        let def = report_progress_tool_def();
        assert_eq!(def["name"], "report_progress");

        let args = json!({
            "focus": "Navrhujem BPMN proces hotela",
            "note": "Vytváram bazén a dráhy, potom prepojím toky.",
            "steps": [
                { "title": "Vytvoriť bazén a dráhy", "status": "done" },
                { "title": "Pridať úlohy a brány", "status": "in_progress" },
                { "title": "", "status": "pending" }
            ]
        });
        let (focus, note, steps) = parse_report_progress_args(&args);
        assert_eq!(focus.as_deref(), Some("Navrhujem BPMN proces hotela"));
        assert!(note.unwrap().contains("Vytváram bazén"));
        let steps = steps.unwrap();
        assert_eq!(steps.len(), 2);
        assert_eq!(steps[0].status, "done");
        assert_eq!(steps[1].title, "Pridať úlohy a brány");
        assert_eq!(steps[1].status, "in_progress");
    }
}
