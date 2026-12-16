use nodus_core::command::ActorTag;
use nodus_mcp::tools::{execute_batch_calls, tool_definitions, ToolCallItem};
use nodus_mcp::SharedEngine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Deserialize)]
pub struct CopilotConfig {
    pub provider: String, // "gemini" | "claude" | "openai" | "ollama"
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub base_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CopilotMessage {
    pub role: String, // "user" | "assistant"
    pub content: String,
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

pub async fn run_copilot_chat(
    engine: &SharedEngine,
    config: CopilotConfig,
    messages: Vec<CopilotMessage>,
    active_diagram_name: Option<String>,
) -> Result<CopilotResponse, String> {
    let provider = config.provider.trim().to_lowercase();
    if provider != "ollama" && config.api_key.trim().is_empty() {
        return Err(format!(
            "API key is required for provider '{provider}'. Configure it in AI Co-Pilot settings."
        ));
    }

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
            .take(40)
            .map(|e| format!("{} [{}]", e.name, e.kind.label()))
            .collect();
        format!(
            "You are Nodus AI Co-Pilot, an elite software & business architecture modeling agent. \
             Active project: '{}'. Diagrams: [{}]. Active diagram: {}. Existing elements: [{}]. \
             Use the provided MCP tools to inspect and modify the live model cleanly. When creating classes or nodes, place them on the active diagram when relevant and avoid overlapping existing nodes.",
            p.name,
            diags.join(", "),
            active_diagram_name.as_deref().unwrap_or("ORDER_SYSTEM"),
            els.join(", ")
        )
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;

    let mut all_tool_logs = Vec::new();
    let tools = tool_definitions();

    match provider.as_str() {
        "gemini" => {
            run_gemini(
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
        "claude" | "anthropic" => {
            run_claude(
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
            run_openai(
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
    }
}

async fn run_gemini(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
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
        config.api_key.trim()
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
            json!({
                "role": if m.role == "assistant" { "model" } else { "user" },
                "parts": [{ "text": m.content }]
            })
        })
        .collect();

    for _turn in 0..8 {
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

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await?;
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

async fn run_claude(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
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
        .map(|m| json!({ "role": m.role, "content": m.content }))
        .collect();

    for _turn in 0..8 {
        let body = json!({
            "model": model,
            "max_tokens": 2048,
            "system": system_prompt,
            "messages": conv,
            "tools": claude_tools
        });
        let resp = client
            .post(url)
            .header("x-api-key", config.api_key.trim())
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

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await?;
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

async fn run_openai(
    client: &reqwest::Client,
    engine: &SharedEngine,
    config: &CopilotConfig,
    system_prompt: &str,
    messages: &[CopilotMessage],
    tools: &[Value],
    logs: &mut Vec<ExecutedToolLog>,
) -> Result<CopilotResponse, String> {
    let model = if config.model.trim().is_empty() {
        "gpt-4o-mini"
    } else {
        config.model.trim()
    };
    let base = config
        .base_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("https://api.openai.com/v1");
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
        conv.push(json!({ "role": m.role, "content": m.content }));
    }

    for _turn in 0..8 {
        let body = json!({
            "model": model,
            "messages": conv,
            "tools": oa_tools
        });
        let resp = client
            .post(&url)
            .bearer_auth(config.api_key.trim())
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("OpenAI request failed: {e}"))?;
        let status = resp.status();
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("OpenAI HTTP {status}: {val}"));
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

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await?;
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
        "llama3.1"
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
        conv.push(json!({ "role": m.role, "content": m.content }));
    }

    for _turn in 0..8 {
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

        let batch_res = execute_batch_with_logs(engine, "AI Co-Pilot turn", &call_items, logs).await?;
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
) -> Result<Vec<Value>, String> {
    match execute_batch_calls(engine, label, ActorTag::AiAgent, items).await {
        Ok(val) => {
            let results = val["results"].as_array().cloned().unwrap_or_default();
            for item in items {
                logs.push(ExecutedToolLog {
                    name: item.name.clone(),
                    status: "ok".to_string(),
                    summary: format!("mcp.{}({})", item.name, item.arguments),
                });
            }
            Ok(results)
        }
        Err(err) => {
            for item in items {
                logs.push(ExecutedToolLog {
                    name: item.name.clone(),
                    status: "error".to_string(),
                    summary: err.to_string(),
                });
            }
            Err(err.to_string())
        }
    }
}

fn sanitize_gemini_schema(schema: &Value) -> Value {
    // Gemini expects type fields and clean properties without unsupported JSON schema keys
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
