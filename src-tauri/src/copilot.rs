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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CopilotResponse {
    pub reply: String,
    pub tool_calls: Vec<ExecutedToolLog>,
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
        "No credentials saved for provider '{provider}'. Sign in or save an API key in Settings -> Project & AI."
    ))
}

pub fn build_user_text_with_extracted(m: &CopilotMessage) -> String {
    let mut parts = Vec::new();
    let trimmed = m.content.trim();
    if !trimmed.is_empty() {
        parts.push(trimmed.to_string());
    }
    for att in &m.attachments {
        if let Some(txt) = att.extracted_text.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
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
                        content_blocks.push(json!({
                            "type": "input_image",
                            "image_url": format!("data:{};base64,{}", att.mime_type, att.data_base64),
                            "detail": "high"
                        }));
                    }
                }
                json!({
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
            .take(50)
            .map(|e| format!("{} [{}]", e.name, e.kind.label()))
            .collect();
        let diag_label = active_diagram_name
            .as_deref()
            .unwrap_or("NONE (empty workspace — call create_diagram first)");

        let mut prompt = format!(
            "You are Nodus AI Co-Pilot, an elite software & business architecture modeling agent. \
             Active project: '{}'. Diagrams: [{}]. Active diagram: {}. Existing elements: [{}]. \
             Use the provided MCP tools to inspect and modify the live model cleanly. When creating classes or nodes, place them on the active diagram when relevant and avoid overlapping existing nodes.",
            p.name,
            diags.join(", "),
            diag_label,
            els.join(", ")
        );

        if has_attachments {
            prompt.push_str(
                "\n\nMODELIO / PDF / IMAGE RECONSTRUCTION RULES:\
                 1. The user attached diagram image(s) and/or PDF pages (plus extracted PDF text when selectable). Trust extracted PDF text for exact spelling, diacritics, parameter types, and guards, and use the visual image for topology, pools/lanes, gateways, arrowheads, and containment.\
                 2. If there is no active diagram or the user asks for a separate diagram, call `create_diagram` first with the appropriate kind (`bpmn`, `class`, `use_case`, `sequence`, or `eriksson_penker`).\
                 3. For BPMN 2.0 diagrams: create Pools first, then Swimlanes inside Pools (passing `lane`), then Events/Tasks/Gateways/DataStores (passing `lane`, and `attached_to` for boundary events), then `connect_nodes` with `sequence_flow` (including `guard`), `message_flow`, or `data_association`.\
                 4. For UML Class / Use Case / Sequence / Eriksson-Penker: preserve stereotypes, visibility (`+`/`-`/`#`), attribute/operation signatures, multiplicities, fragments, and callout annotations using `create_note`.\
                 5. Always finish structural imports by calling `auto_layout` on the created/updated diagram and `run_linter` to verify quality. Keep all labels verbatim in their original language (do not translate Slovak/Czech/English labels unless asked). If part of the image is blurry or ambiguous, reconstruct what is clear and note the uncertainty in your final reply.\
                 6. Each turn's tool batch executes atomically: if an error is returned, inspect arguments and retry cleanly."
            );
        }
        prompt
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())?;

    let mut all_tool_logs = Vec::new();
    let tools = tool_definitions();

    match provider.as_str() {
        "chatgpt" => {
            let (access_token, account_id) = auth::get_valid_chatgpt_credentials(&client).await?;
            run_openai_responses(
                &client,
                engine,
                &config,
                &access_token,
                account_id.as_deref(),
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
            )
            .await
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
                Some(("https://github.com/CaptainSchumi95/nodus", "Nodus")),
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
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
                None,
                &workspace_ctx,
                &messages,
                &tools,
                &mut all_tool_logs,
            )
            .await
        }
    }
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
) -> Result<CopilotResponse, String> {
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

    for _turn in 0..MAX_TOOL_TURNS {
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
        let status = resp.status();
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("Gemini HTTP {status}: {val}"));
        }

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
            });
        }

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await;
        let mut resp_parts = Vec::new();
        for (item, res_val) in call_items.iter().zip(batch_res) {
            resp_parts.push(json!({
                "functionResponse": {
                    "name": item.name,
                    "response": res_val
                }
            }));
        }
        contents.push(json!({ "role": "user", "parts": resp_parts }));
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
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
) -> Result<CopilotResponse, String> {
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

    for _turn in 0..MAX_TOOL_TURNS {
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
        let status = resp.status();
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("Claude HTTP {status}: {val}"));
        }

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
            });
        }

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await;
        let tool_results: Vec<Value> = call_ids
            .into_iter()
            .zip(batch_res)
            .map(|(cid, res)| {
                json!({
                    "type": "tool_result",
                    "tool_use_id": cid,
                    "content": res.to_string()
                })
            })
            .collect();
        conv.push(json!({ "role": "user", "content": tool_results }));
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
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
    openrouter_headers: Option<(&str, &str)>,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
) -> Result<CopilotResponse, String> {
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
                    content_blocks.push(json!({
                        "type": "image_url",
                        "image_url": {
                            "url": format!("data:{};base64,{}", att.mime_type, att.data_base64),
                            "detail": "high"
                        }
                    }));
                }
            }
            conv.push(json!({ "role": "user", "content": content_blocks }));
        }
    }

    for _turn in 0..MAX_TOOL_TURNS {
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
            .map_err(|e| format!("LLM request failed: {e}"))?;
        let status = resp.status();
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("LLM HTTP {status}: {val}"));
        }

        let msg = val["choices"][0]["message"].clone();
        conv.push(msg.clone());

        let tcs = msg["tool_calls"].as_array().cloned().unwrap_or_default();
        if tcs.is_empty() {
            return Ok(CopilotResponse {
                reply: msg["content"].as_str().unwrap_or("").to_string(),
                tool_calls: logs.clone(),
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

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await;
        for (cid, res) in call_ids.into_iter().zip(batch_res) {
            conv.push(json!({
                "role": "tool",
                "tool_call_id": cid,
                "content": res.to_string()
            }));
        }
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
    })
}

#[allow(clippy::too_many_arguments)]
async fn run_openai_responses(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
    access_token: &str,
    account_id: Option<&str>,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
) -> Result<CopilotResponse, String> {
    let model = if config.model.trim().is_empty() {
        "gpt-5.4"
    } else {
        config.model.trim()
    };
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

    for _turn in 0..MAX_TOOL_TURNS {
        let body = json!({
            "model": model,
            "instructions": system_prompt,
            "store": false,
            "input": input_items,
            "tools": resp_tools
        });
        let mut req = client.post(&url).bearer_auth(access_token.trim());
        if let Some(aid) = account_id.filter(|s| !s.trim().is_empty()) {
            req = req.header("ChatGPT-Account-Id", aid);
        }
        let resp = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("ChatGPT Responses request failed: {e}"))?;
        let status = resp.status();
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("ChatGPT Responses HTTP {status}: {val}"));
        }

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
            });
        }

        if !text_parts.is_empty() {
            input_items.push(json!({
                "role": "assistant",
                "content": [{ "type": "output_text", "text": text_parts.join("\n") }]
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

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await;
        for (cid, res) in call_ids.into_iter().zip(batch_res) {
            input_items.push(json!({
                "type": "function_call_output",
                "call_id": cid,
                "output": res.to_string()
            }));
        }
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
    })
}

async fn run_ollama(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
) -> Result<CopilotResponse, String> {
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

    for _turn in 0..MAX_TOOL_TURNS {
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
        let status = resp.status();
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("Ollama HTTP {status}: {val}"));
        }

        let msg = val["message"].clone();
        conv.push(msg.clone());
        let tcs = msg["tool_calls"].as_array().cloned().unwrap_or_default();
        if tcs.is_empty() {
            return Ok(CopilotResponse {
                reply: msg["content"].as_str().unwrap_or("").to_string(),
                tool_calls: logs.clone(),
            });
        }

        let mut call_items = Vec::new();
        for tc in &tcs {
            call_items.push(ToolCallItem {
                name: tc["function"]["name"].as_str().unwrap_or("").to_string(),
                arguments: tc["function"].get("arguments").cloned().unwrap_or_else(|| json!({})),
            });
        }

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await;
        for res in batch_res {
            conv.push(json!({ "role": "tool", "content": res.to_string() }));
        }
    }

    Ok(CopilotResponse {
        reply: "Completed tool operations.".to_string(),
        tool_calls: logs.clone(),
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
        assert_eq!(items[0]["role"], "user");
        assert_eq!(items[0]["content"][0]["type"], "input_text");
        assert_eq!(items[0]["content"][1]["type"], "input_image");
        assert_eq!(items[0]["content"][1]["image_url"], "data:image/png;base64,AAAA");
        assert_eq!(items[1]["role"], "assistant");
        assert_eq!(items[1]["content"][0]["type"], "output_text");
    }
}
