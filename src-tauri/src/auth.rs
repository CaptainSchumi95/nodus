use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{Query, State};
use axum::response::Html;
use axum::routing::get;
use axum::Router;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::sync::oneshot;
use url::{form_urlencoded, Url};
use uuid::Uuid;

const KEYRING_SERVICE: &str = "dev.nodus.studio";
const CHUNK_CHAR_LIMIT: usize = 900;

const OPENAI_AUTH_URL: &str = "https://auth.openai.com/api/accounts/authorize";
const OPENAI_TOKEN_URL: &str = "https://auth.openai.com/api/accounts/oauth/token";
const OPENAI_RESOURCE: &str = "https://api.openai.com/v1";
const OPENAI_SCOPE: &str = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const OPENAI_DYNAMIC_CLIENT_ID: &str = "dynamic_agent_client";

const OPENROUTER_AUTH_URL: &str = "https://openrouter.ai/auth";
const OPENROUTER_KEY_URL: &str = "https://openrouter.ai/api/v1/auth/keys";

const CHATGPT_ACCESS_TOKEN_KEY: &str = "chatgpt:access_token";
const CHATGPT_REFRESH_TOKEN_KEY: &str = "chatgpt:refresh_token";
const CHATGPT_META_KEY: &str = "chatgpt:meta";
const CHATGPT_HOST_ID_KEY: &str = "chatgpt:host_id";

const OAUTH_TIMEOUT_SECS: u64 = 180;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ChatGptAuthInfo {
    pub connected: bool,
    pub email: Option<String>,
    pub name: Option<String>,
    pub client_id: Option<String>,
    pub expires_at: Option<i64>,
    pub host_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthStatus {
    pub has_api_key: BTreeMap<String, bool>,
    pub openrouter_connected: bool,
    pub chatgpt: ChatGptAuthInfo,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct ChatGptMeta {
    client_id: Option<String>,
    host_id: Option<String>,
    expires_at: Option<i64>,
    email: Option<String>,
    name: Option<String>,
    account_id: Option<String>,
}

#[derive(Debug, Clone, Default)]
struct JwtClaims {
    email: Option<String>,
    name: Option<String>,
    chatgpt_account_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    client_id: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

struct CallbackWaitState {
    tx: Mutex<Option<oneshot::Sender<CallbackQuery>>>,
    expected_state: Option<String>,
}

/// Encodes arbitrary UTF-8 string into pure-ASCII base64url chunks <= 900 chars each,
/// keeping every Windows Credential Manager UTF-16LE blob well below the 2560-byte limit.
pub fn encode_chunks(value: &str) -> Vec<String> {
    if value.is_empty() {
        return Vec::new();
    }
    let b64 = URL_SAFE_NO_PAD.encode(value.as_bytes());
    b64.as_bytes()
        .chunks(CHUNK_CHAR_LIMIT)
        .map(|slice| std::str::from_utf8(slice).unwrap_or_default().to_string())
        .collect()
}

pub fn decode_chunks(chunks: &[String]) -> Result<String, String> {
    if chunks.is_empty() {
        return Ok(String::new());
    }
    let joined: String = chunks.iter().map(String::as_str).collect();
    let bytes = URL_SAFE_NO_PAD
        .decode(joined.as_bytes())
        .map_err(|e| format!("Failed to decode stored credential: {e}"))?;
    String::from_utf8(bytes).map_err(|e| format!("Invalid UTF-8 in stored credential: {e}"))
}

fn keyring_entry(username: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, username)
        .map_err(|e| format!("Keyring entry error ({username}): {e}"))
}

fn keyring_read_raw(username: &str) -> Result<Option<String>, String> {
    let entry = keyring_entry(username)?;
    match entry.get_password() {
        Ok(val) => Ok(Some(val)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Keyring read error ({username}): {e}")),
    }
}

fn keyring_write_raw(username: &str, value: &str) -> Result<(), String> {
    let entry = keyring_entry(username)?;
    entry
        .set_password(value)
        .map_err(|e| format!("Keyring write error ({username}): {e}"))
}

fn keyring_delete_raw(username: &str) -> Result<(), String> {
    let entry = keyring_entry(username)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Keyring delete error ({username}): {e}")),
    }
}

pub fn secret_set(key: &str, value: &str) -> Result<(), String> {
    if value.is_empty() {
        return secret_delete(key);
    }
    let prev_count: usize = keyring_read_raw(&format!("{key}:chunks"))?
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(0);

    let chunks = encode_chunks(value);
    for (idx, chunk) in chunks.iter().enumerate() {
        keyring_write_raw(&format!("{key}:{idx}"), chunk)?;
    }
    for idx in chunks.len()..prev_count {
        let _ = keyring_delete_raw(&format!("{key}:{idx}"));
    }
    keyring_write_raw(&format!("{key}:chunks"), &chunks.len().to_string())
}

pub fn secret_get(key: &str) -> Result<Option<String>, String> {
    let Some(count_str) = keyring_read_raw(&format!("{key}:chunks"))? else {
        return Ok(None);
    };
    let count: usize = count_str
        .parse()
        .map_err(|_| format!("Corrupt chunk count for stored credential '{key}'"))?;
    let mut chunks = Vec::with_capacity(count);
    for idx in 0..count {
        let chunk = keyring_read_raw(&format!("{key}:{idx}"))?
            .ok_or_else(|| format!("Missing credential chunk {idx} for '{key}'"))?;
        chunks.push(chunk);
    }
    decode_chunks(&chunks).map(Some)
}

pub fn secret_delete(key: &str) -> Result<(), String> {
    if let Some(count_str) = keyring_read_raw(&format!("{key}:chunks"))? {
        if let Ok(count) = count_str.parse::<usize>() {
            for idx in 0..count {
                let _ = keyring_delete_raw(&format!("{key}:{idx}"));
            }
        }
    }
    keyring_delete_raw(&format!("{key}:chunks"))
}

pub fn validate_api_key_provider(provider: &str) -> Result<String, String> {
    match provider.trim().to_lowercase().as_str() {
        "gemini" => Ok("gemini".to_string()),
        "claude" | "anthropic" => Ok("claude".to_string()),
        "openai" => Ok("openai".to_string()),
        "openrouter" => Ok("openrouter".to_string()),
        other => Err(format!("Unsupported API key provider '{other}'")),
    }
}

pub fn get_provider_api_key(provider: &str) -> Result<Option<String>, String> {
    let norm = validate_api_key_provider(provider)?;
    secret_get(&format!("api_key:{norm}"))
}

pub fn set_provider_api_key(provider: &str, api_key: &str) -> Result<AuthStatus, String> {
    let norm = validate_api_key_provider(provider)?;
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        secret_delete(&format!("api_key:{norm}"))?;
    } else {
        secret_set(&format!("api_key:{norm}"), trimmed)?;
    }
    get_auth_status()
}

pub fn delete_provider_api_key(provider: &str) -> Result<AuthStatus, String> {
    let norm = validate_api_key_provider(provider)?;
    secret_delete(&format!("api_key:{norm}"))?;
    get_auth_status()
}

fn load_chatgpt_meta() -> ChatGptMeta {
    secret_get(CHATGPT_META_KEY)
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<ChatGptMeta>(&s).ok())
        .unwrap_or_default()
}

fn save_chatgpt_meta(meta: &ChatGptMeta) -> Result<(), String> {
    let json = serde_json::to_string(meta).map_err(|e| e.to_string())?;
    secret_set(CHATGPT_META_KEY, &json)
}

fn ensure_host_id() -> Result<String, String> {
    if let Some(existing) = secret_get(CHATGPT_HOST_ID_KEY)? {
        if !existing.trim().is_empty() {
            return Ok(existing);
        }
    }
    let host_id = format!("urn:uuid:{}", Uuid::new_v4());
    secret_set(CHATGPT_HOST_ID_KEY, &host_id)?;
    Ok(host_id)
}

pub fn get_auth_status() -> Result<AuthStatus, String> {
    let mut has_api_key = BTreeMap::new();
    for p in ["gemini", "claude", "openai", "openrouter"] {
        let present = secret_get(&format!("api_key:{p}"))?
            .is_some_and(|v| !v.trim().is_empty());
        has_api_key.insert(p.to_string(), present);
    }
    let openrouter_connected = *has_api_key.get("openrouter").unwrap_or(&false);

    let meta = load_chatgpt_meta();
    let has_access = secret_get(CHATGPT_ACCESS_TOKEN_KEY)?
        .is_some_and(|v| !v.trim().is_empty());
    let has_refresh = secret_get(CHATGPT_REFRESH_TOKEN_KEY)?
        .is_some_and(|v| !v.trim().is_empty());
    let host_id = meta
        .host_id
        .clone()
        .or_else(|| secret_get(CHATGPT_HOST_ID_KEY).ok().flatten());

    Ok(AuthStatus {
        has_api_key,
        openrouter_connected,
        chatgpt: ChatGptAuthInfo {
            connected: has_access || has_refresh,
            email: meta.email,
            name: meta.name,
            client_id: meta.client_id,
            expires_at: meta.expires_at,
            host_id,
        },
    })
}

pub fn sign_out_openrouter() -> Result<AuthStatus, String> {
    secret_delete("api_key:openrouter")?;
    get_auth_status()
}

pub fn sign_out_chatgpt(clear_client_registration: bool) -> Result<AuthStatus, String> {
    secret_delete(CHATGPT_ACCESS_TOKEN_KEY)?;
    secret_delete(CHATGPT_REFRESH_TOKEN_KEY)?;
    if clear_client_registration {
        secret_delete(CHATGPT_META_KEY)?;
    } else {
        let mut meta = load_chatgpt_meta();
        meta.email = None;
        meta.name = None;
        meta.account_id = None;
        meta.expires_at = None;
        save_chatgpt_meta(&meta)?;
    }
    get_auth_status()
}

pub fn random_base64url(num_bytes: usize) -> Result<String, String> {
    let mut buf = vec![0u8; num_bytes];
    getrandom::fill(&mut buf).map_err(|e| format!("CSPRNG error: {e}"))?;
    Ok(URL_SAFE_NO_PAD.encode(buf))
}

pub fn pkce_challenge_s256(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

pub fn html_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#x27;"),
            _ => out.push(ch),
        }
    }
    out
}

fn render_callback_html(ok: bool, title: &str, subtitle: &str) -> String {
    let accent = if ok { "#34D399" } else { "#FB7185" };
    let safe_title = html_escape(title);
    let safe_subtitle = html_escape(subtitle);
    format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Nodus — {safe_title}</title>
<style>
  body {{
    margin: 0;
    min-height: 100vh;
    background: #0B0D12;
    color: #F1F5F9;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
  }}
  .card {{
    width: min(440px, 88vw);
    padding: 28px 26px;
    border-radius: 12px;
    background: #11141C;
    border: 1px solid #232938;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  }}
  .badge {{
    display: inline-block;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: {accent};
    border: 1px solid {accent};
    margin-bottom: 14px;
  }}
  h1 {{ margin: 0 0 8px 0; font-size: 20px; font-weight: 700; }}
  p {{ margin: 0; font-size: 14px; line-height: 1.5; color: #94A3B8; }}
</style>
</head>
<body>
  <div class="card">
    <div class="badge">NODUS</div>
    <h1>{safe_title}</h1>
    <p>{safe_subtitle}</p>
  </div>
</body>
</html>"#
    )
}

async fn bind_loopback_listener(preferred_port: Option<u16>) -> Result<(tokio::net::TcpListener, u16), String> {
    if let Some(port) = preferred_port {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        if let Ok(listener) = tokio::net::TcpListener::bind(addr).await {
            let local_port = listener.local_addr().map_err(|e| e.to_string())?.port();
            return Ok((listener, local_port));
        }
    }
    let addr = SocketAddr::from(([127, 0, 0, 1], 0));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind local OAuth callback listener: {e}"))?;
    let local_port = listener.local_addr().map_err(|e| e.to_string())?.port();
    Ok((listener, local_port))
}

async fn handle_oauth_callback(
    State(state): State<Arc<CallbackWaitState>>,
    Query(query): Query<CallbackQuery>,
) -> Html<String> {
    if let Some(err) = &query.error {
        let desc = query
            .error_description
            .as_deref()
            .unwrap_or("Authorization was cancelled or denied.");
        let msg = format!("{err}: {desc}");
        if let Ok(mut guard) = state.tx.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(query);
            }
        }
        return Html(render_callback_html(false, "Sign-in failed", &msg));
    }

    if let Some(expected) = &state.expected_state {
        if query.state.as_deref() != Some(expected.as_str()) {
            if let Ok(mut guard) = state.tx.lock() {
                if let Some(tx) = guard.take() {
                    let _ = tx.send(CallbackQuery {
                        code: None,
                        state: query.state,
                        client_id: None,
                        error: Some("state_mismatch".to_string()),
                        error_description: Some(
                            "OAuth state verification failed. Please retry from Nodus.".to_string(),
                        ),
                    });
                }
            }
            return Html(render_callback_html(
                false,
                "State mismatch",
                "Security state check failed. Close this tab and retry sign-in in Nodus.",
            ));
        }
    }

    if query.code.as_deref().is_none_or(|c| c.trim().is_empty()) {
        if let Ok(mut guard) = state.tx.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(CallbackQuery {
                    code: None,
                    state: query.state,
                    client_id: query.client_id,
                    error: Some("missing_code".to_string()),
                    error_description: Some("Callback did not contain an authorization code.".to_string()),
                });
            }
        }
        return Html(render_callback_html(
            false,
            "Missing authorization code",
            "No code was returned. Close this tab and try again from Nodus.",
        ));
    }

    if let Ok(mut guard) = state.tx.lock() {
        if let Some(tx) = guard.take() {
            let _ = tx.send(query);
        }
    }

    Html(render_callback_html(
        true,
        "Signed in to Nodus",
        "Authentication succeeded. You can close this browser tab and return to Nodus.",
    ))
}

async fn wait_for_callback(
    listener: tokio::net::TcpListener,
    expected_state: Option<String>,
) -> Result<CallbackQuery, String> {
    let (tx, rx) = oneshot::channel::<CallbackQuery>();
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let shared = Arc::new(CallbackWaitState {
        tx: Mutex::new(Some(tx)),
        expected_state,
    });

    let app = Router::new()
        .route("/callback", get(handle_oauth_callback))
        .with_state(shared);

    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            })
            .await;
    });

    let wait_res = tokio::time::timeout(Duration::from_secs(OAUTH_TIMEOUT_SECS), rx).await;
    let _ = shutdown_tx.send(());
    let _ = server_handle.await;

    let query = wait_res
        .map_err(|_| "OAuth sign-in timed out after 3 minutes. Please try again.".to_string())?
        .map_err(|_| "OAuth callback channel closed unexpectedly.".to_string())?;

    if let Some(err) = query.error {
        let desc = query.error_description.unwrap_or_default();
        return Err(if desc.is_empty() {
            format!("OAuth error: {err}")
        } else {
            format!("OAuth error ({err}): {desc}")
        });
    }

    Ok(query)
}

pub fn build_openrouter_authorize_url(callback_url: &str, challenge: &str) -> Result<String, String> {
    let url = Url::parse_with_params(
        OPENROUTER_AUTH_URL,
        &[
            ("callback_url", callback_url),
            ("code_challenge", challenge),
            ("code_challenge_method", "S256"),
        ],
    )
    .map_err(|e| format!("Failed to construct OpenRouter auth URL: {e}"))?;
    Ok(url.to_string())
}

pub fn build_chatgpt_authorize_url(
    client_id: &str,
    redirect_uri: &str,
    challenge: &str,
    state: &str,
    host_id: &str,
) -> Result<String, String> {
    let mut params: Vec<(&str, &str)> = vec![
        ("response_type", "code"),
        ("client_id", client_id),
        ("redirect_uri", redirect_uri),
        ("scope", OPENAI_SCOPE),
        ("resource", OPENAI_RESOURCE),
        ("code_challenge", challenge),
        ("code_challenge_method", "S256"),
        ("state", state),
        ("ext_agent_host_id", host_id),
    ];
    if client_id == OPENAI_DYNAMIC_CLIENT_ID {
        params.push(("agent_name_hint", "Nodus"));
    }
    let url = Url::parse_with_params(OPENAI_AUTH_URL, &params)
        .map_err(|e| format!("Failed to construct ChatGPT auth URL: {e}"))?;
    Ok(url.to_string())
}

fn decode_jwt_claims(token: &str) -> JwtClaims {
    let mut parts = token.split('.');
    let _header = parts.next();
    let Some(payload) = parts.next() else {
        return JwtClaims::default();
    };
    let Ok(bytes) = URL_SAFE_NO_PAD.decode(payload.as_bytes()) else {
        return JwtClaims::default();
    };
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
        return JwtClaims::default();
    };
    let email = val
        .get("email")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let name = val
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let chatgpt_account_id = val
        .get("https://api.openai.com/auth")
        .and_then(|v| v.get("chatgpt_account_id"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    JwtClaims {
        email,
        name,
        chatgpt_account_id,
    }
}

pub async fn start_openrouter_oauth() -> Result<AuthStatus, String> {
    let (listener, port) = bind_loopback_listener(None).await?;
    let callback_url = format!("http://127.0.0.1:{port}/callback");
    let verifier = random_base64url(48)?;
    let challenge = pkce_challenge_s256(&verifier);
    let auth_url = build_openrouter_authorize_url(&callback_url, &challenge)?;

    open::that(&auth_url).map_err(|e| format!("Could not open browser for OpenRouter login: {e}"))?;

    let cb = wait_for_callback(listener, None).await?;
    let code = cb
        .code
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "OpenRouter callback did not provide an authorization code.".to_string())?;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .post(OPENROUTER_KEY_URL)
        .json(&serde_json::json!({
            "code": code,
            "code_verifier": verifier,
            "code_challenge_method": "S256"
        }))
        .send()
        .await
        .map_err(|e| format!("OpenRouter token exchange failed: {e}"))?;

    let status = resp.status();
    let val: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid OpenRouter token response: {e}"))?;
    if !status.is_success() {
        return Err(format!("OpenRouter key exchange HTTP {status}: {val}"));
    }

    let api_key = val
        .get("key")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "OpenRouter response did not include an API key.".to_string())?;

    set_provider_api_key("openrouter", api_key)
}

pub async fn start_chatgpt_oauth(
    custom_client_id: Option<String>,
    force_reregister: bool,
) -> Result<AuthStatus, String> {
    let host_id = ensure_host_id()?;
    let existing_meta = load_chatgpt_meta();
    let requested_client_id = custom_client_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or_else(|| {
            if !force_reregister {
                existing_meta
                    .client_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
            } else {
                None
            }
        })
        .unwrap_or_else(|| OPENAI_DYNAMIC_CLIENT_ID.to_string());

    let (listener, port) = bind_loopback_listener(Some(1455)).await?;
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let verifier = random_base64url(48)?;
    let challenge = pkce_challenge_s256(&verifier);
    let state = random_base64url(24)?;

    let auth_url = build_chatgpt_authorize_url(
        &requested_client_id,
        &redirect_uri,
        &challenge,
        &state,
        &host_id,
    )?;

    open::that(&auth_url).map_err(|e| format!("Could not open browser for ChatGPT sign-in: {e}"))?;

    let cb = wait_for_callback(listener, Some(state)).await?;
    let code = cb
        .code
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "ChatGPT callback did not return an authorization code.".to_string())?;
    let effective_client_id = cb
        .client_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| requested_client_id.clone());

    let form_body = form_urlencoded::Serializer::new(String::new())
        .append_pair("grant_type", "authorization_code")
        .append_pair("client_id", &effective_client_id)
        .append_pair("code", &code)
        .append_pair("code_verifier", &verifier)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("resource", OPENAI_RESOURCE)
        .finish();

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .post(OPENAI_TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(form_body)
        .send()
        .await
        .map_err(|e| format!("ChatGPT token exchange request failed: {e}"))?;

    let status = resp.status();
    let val: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid ChatGPT token response: {e}"))?;
    if !status.is_success() {
        return Err(format!("ChatGPT OAuth token HTTP {status}: {val}"));
    }

    let access_token = val
        .get("access_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "ChatGPT token response missing access_token.".to_string())?;

    let refresh_token = val
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let expires_in = val.get("expires_in").and_then(|v| v.as_i64()).unwrap_or(3600);
    let expires_at = Utc::now().timestamp() + expires_in;

    let token_client_id = val
        .get("client_id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let issued_client_id = token_client_id.unwrap_or(effective_client_id);

    let id_claims = val
        .get("id_token")
        .and_then(|v| v.as_str())
        .map(decode_jwt_claims)
        .unwrap_or_default();
    let access_claims = decode_jwt_claims(access_token);

    let meta = ChatGptMeta {
        client_id: Some(issued_client_id),
        host_id: Some(host_id),
        expires_at: Some(expires_at),
        email: id_claims.email.or(access_claims.email),
        name: id_claims.name.or(access_claims.name),
        account_id: id_claims
            .chatgpt_account_id
            .or(access_claims.chatgpt_account_id),
    };

    secret_set(CHATGPT_ACCESS_TOKEN_KEY, access_token)?;
    if let Some(rt) = refresh_token {
        secret_set(CHATGPT_REFRESH_TOKEN_KEY, rt)?;
    }
    save_chatgpt_meta(&meta)?;

    get_auth_status()
}

pub async fn get_valid_chatgpt_credentials(
    client: &reqwest::Client,
) -> Result<(String, Option<String>), String> {
    let mut meta = load_chatgpt_meta();
    let existing_access = secret_get(CHATGPT_ACCESS_TOKEN_KEY)?;
    let existing_refresh = secret_get(CHATGPT_REFRESH_TOKEN_KEY)?;

    if existing_access.is_none() && existing_refresh.is_none() {
        return Err(
            "Not signed in with ChatGPT. Click 'Sign in with ChatGPT' in Settings -> Project & AI."
                .to_string(),
        );
    }

    let now = Utc::now().timestamp();
    let needs_refresh = existing_access.is_none()
        || meta.expires_at.is_none_or(|exp| exp - 120 <= now);

    if !needs_refresh {
        if let Some(token) = existing_access {
            return Ok((token, meta.account_id));
        }
    }

    let refresh_token = existing_refresh.ok_or_else(|| {
        "ChatGPT session expired and no refresh token is available. Please sign in again."
            .to_string()
    })?;
    let client_id = meta
        .client_id
        .clone()
        .unwrap_or_else(|| OPENAI_DYNAMIC_CLIENT_ID.to_string());

    let form_body = form_urlencoded::Serializer::new(String::new())
        .append_pair("grant_type", "refresh_token")
        .append_pair("client_id", &client_id)
        .append_pair("refresh_token", &refresh_token)
        .append_pair("resource", OPENAI_RESOURCE)
        .finish();

    let resp = client
        .post(OPENAI_TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(form_body)
        .send()
        .await
        .map_err(|e| format!("ChatGPT token refresh failed: {e}"))?;

    let status = resp.status();
    let val: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid ChatGPT refresh response: {e}"))?;
    if !status.is_success() {
        return Err(format!(
            "ChatGPT session refresh failed (HTTP {status}). Please sign in again in Settings."
        ));
    }

    let new_access = val
        .get("access_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "ChatGPT refresh response missing access_token.".to_string())?
        .to_string();
    let expires_in = val.get("expires_in").and_then(|v| v.as_i64()).unwrap_or(3600);
    meta.expires_at = Some(Utc::now().timestamp() + expires_in);
    if let Some(new_rt) = val
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        secret_set(CHATGPT_REFRESH_TOKEN_KEY, new_rt)?;
    }
    let claims = decode_jwt_claims(&new_access);
    if claims.chatgpt_account_id.is_some() {
        meta.account_id = claims.chatgpt_account_id;
    }
    secret_set(CHATGPT_ACCESS_TOKEN_KEY, &new_access)?;
    save_chatgpt_meta(&meta)?;

    Ok((new_access, meta.account_id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_rfc7636_vector() {
        // RFC 7636 Appendix B test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(pkce_challenge_s256(verifier), expected);
    }

    #[test]
    fn chunked_encoding_roundtrip_respects_windows_limit() {
        let empty = encode_chunks("");
        assert!(empty.is_empty());
        assert_eq!(decode_chunks(&empty).unwrap(), "");

        let slovak = "Príliš žluťoučký kůň úpěl ďábelské ódy — Čučoriedka!";
        let sk_chunks = encode_chunks(slovak);
        assert_eq!(sk_chunks.len(), 1);
        assert_eq!(decode_chunks(&sk_chunks).unwrap(), slovak);

        let large = "x".repeat(4500);
        let large_chunks = encode_chunks(&large);
        assert!(large_chunks.len() > 1);
        for chunk in &large_chunks {
            assert!(chunk.len() <= CHUNK_CHAR_LIMIT);
            assert!(chunk.is_ascii());
        }
        assert_eq!(decode_chunks(&large_chunks).unwrap(), large);
    }

    #[test]
    fn chatgpt_authorize_url_includes_or_omits_agent_hint() {
        let dynamic_url = build_chatgpt_authorize_url(
            "dynamic_agent_client",
            "http://127.0.0.1:1455/callback",
            "chal123",
            "state123",
            "urn:uuid:00000000-0000-0000-0000-000000000001",
        )
        .unwrap();
        assert!(dynamic_url.contains("client_id=dynamic_agent_client"));
        assert!(dynamic_url.contains("agent_name_hint=Nodus"));
        assert!(dynamic_url.contains("chatgpt.tokens.use.direct"));
        assert!(dynamic_url.contains("code_challenge_method=S256"));

        let issued_url = build_chatgpt_authorize_url(
            "oaiapp_abc123",
            "http://127.0.0.1:1455/callback",
            "chal123",
            "state123",
            "urn:uuid:00000000-0000-0000-0000-000000000001",
        )
        .unwrap();
        assert!(issued_url.contains("client_id=oaiapp_abc123"));
        assert!(!issued_url.contains("agent_name_hint"));
    }

    #[test]
    fn decode_jwt_claims_extracts_profile_and_account() {
        let header = URL_SAFE_NO_PAD.encode(br#"{"alg":"none"}"#);
        let payload = URL_SAFE_NO_PAD.encode(
            br#"{"email":"user@example.com","name":"Michal","https://api.openai.com/auth":{"chatgpt_account_id":"acct_42"}}"#,
        );
        let jwt = format!("{header}.{payload}.sig");
        let claims = decode_jwt_claims(&jwt);
        assert_eq!(claims.email.as_deref(), Some("user@example.com"));
        assert_eq!(claims.name.as_deref(), Some("Michal"));
        assert_eq!(claims.chatgpt_account_id.as_deref(), Some("acct_42"));
    }

    #[test]
    fn html_escape_neutralizes_scripts() {
        assert_eq!(
            html_escape("<script>alert('x\"&')</script>"),
            "&lt;script&gt;alert(&#x27;x&quot;&amp;&#x27;)&lt;/script&gt;"
        );
    }
}
