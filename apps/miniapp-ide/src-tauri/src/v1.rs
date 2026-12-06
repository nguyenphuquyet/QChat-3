//! `/api/v1` client for the desktop IDE (M10 task 7).
//!
//! Every HTTP call and every credential touch happens here, in Rust, so the
//! WebView never sees the refresh secret and never needs CORS. The access token
//! lives in this process only; the refresh secret lives in the OS credential
//! store (Windows Credential Manager, macOS Keychain, Secret Service on Linux)
//! under one entry per server. A 401 on any request is answered by one refresh
//! and one retry, never by a silent fallback.

use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::State;

const KEYRING_SERVICE: &str = "qchat-miniapp-studio";
const DEVICE_NAME: &str = "QChat Mini App Studio";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_BUNDLE_BYTES: u64 = 48 * 1024 * 1024;

#[derive(Default)]
pub struct V1State {
    session: Mutex<Option<Session>>,
}

struct Session {
    server: String,
    user_id: String,
    access_token: String,
    nickname: String,
    qchat_id: String,
    email: String,
    role: String,
    developer_role: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct V1Account {
    server: String,
    user_id: String,
    nickname: String,
    qchat_id: String,
    email: String,
    role: String,
    developer_role: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct V1SessionInfo {
    server: String,
    user_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct V1Download {
    path: String,
    bytes: u64,
}

/// The shape Tauri rejects a command with. It mirrors the v1 error envelope so
/// the UI can show the same code and request id as the server.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct V1Error {
    code: String,
    message: String,
    status: u16,
    request_id: Option<String>,
    details: Option<Value>,
}

impl V1Error {
    fn new(code: &str, message: impl Into<String>, status: u16) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
            status,
            request_id: None,
            details: None,
        }
    }

    fn network(message: impl Into<String>) -> Self {
        Self::new("NETWORK_ERROR", message, 0)
    }

    fn credential(message: impl Into<String>) -> Self {
        Self::new("CREDENTIAL_STORE_FAILED", message, 0)
    }

    fn invalid_server() -> Self {
        Self::new(
            "INVALID_SERVER",
            "Enter an https:// server URL (http:// is accepted only for localhost).",
            0,
        )
    }
}

fn client() -> Result<reqwest::Client, V1Error> {
    reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .user_agent("QChat-MiniApp-Studio/1.0")
        .build()
        .map_err(|error| V1Error::network(error.to_string()))
}

fn normalize_server(server: &str) -> Result<String, V1Error> {
    let trimmed = server.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(V1Error::invalid_server());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("https://") && !lower.starts_with("http://") {
        return Err(V1Error::invalid_server());
    }
    if let Some(rest) = lower.strip_prefix("http://") {
        let authority = rest.split('/').next().unwrap_or("");
        let host = authority.rsplit('@').next().unwrap_or(authority);
        let host = host.split(':').next().unwrap_or(host);
        if host != "localhost" && host != "127.0.0.1" && host != "[::1]" {
            return Err(V1Error::invalid_server());
        }
    }
    Ok(trimmed.to_string())
}

fn refresh_entry(server: &str) -> Result<keyring::Entry, V1Error> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("refresh:{server}"))
        .map_err(|error| V1Error::credential(error.to_string()))
}

fn read_secret(server: &str) -> Result<Option<String>, V1Error> {
    match refresh_entry(server)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(V1Error::credential(error.to_string())),
    }
}

fn write_secret(server: &str, secret: &str) -> Result<(), V1Error> {
    refresh_entry(server)?
        .set_password(secret)
        .map_err(|error| V1Error::credential(error.to_string()))
}

fn clear_secret(server: &str) -> Result<(), V1Error> {
    match refresh_entry(server)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(V1Error::credential(error.to_string())),
    }
}

fn request_id(response: &reqwest::Response) -> Option<String> {
    response
        .headers()
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string)
}

fn error_from(status: u16, request_id: Option<String>, body: &Value) -> V1Error {
    let error = body.get("error");
    let code = error
        .and_then(|value| value.get("code"))
        .and_then(Value::as_str)
        .unwrap_or("HTTP_ERROR")
        .to_string();
    let details = error.and_then(|value| value.get("details")).cloned();
    let message = details
        .as_ref()
        .and_then(|value| value.get("message"))
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| code.clone());
    V1Error {
        code,
        message,
        status,
        request_id: request_id.or_else(|| {
            body.get("requestId")
                .and_then(Value::as_str)
                .map(str::to_string)
        }),
        details,
    }
}

async fn read_body(response: reqwest::Response) -> Result<(u16, Option<String>, Value), V1Error> {
    let status = response.status().as_u16();
    let request_id = request_id(&response);
    let bytes = response
        .bytes()
        .await
        .map_err(|error| V1Error::network(error.to_string()))?;
    if bytes.is_empty() {
        return Ok((status, request_id, Value::Null));
    }
    let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    Ok((status, request_id, body))
}

struct Refreshed {
    access_token: String,
    refresh_token: String,
    user_id: String,
}

async fn refresh_secret(
    client: &reqwest::Client,
    server: &str,
    secret: &str,
) -> Result<Refreshed, V1Error> {
    let response = client
        .post(format!("{server}/api/v1/auth/developer/refresh"))
        .json(&json!({ "refreshToken": secret }))
        .send()
        .await
        .map_err(|error| V1Error::network(error.to_string()))?;
    let (status, request_id, body) = read_body(response).await?;
    if !(200..300).contains(&status) {
        return Err(error_from(status, request_id, &body));
    }
    let data = body.get("data").cloned().unwrap_or(Value::Null);
    let access_token = data
        .get("accessToken")
        .and_then(Value::as_str)
        .ok_or_else(|| V1Error::new("INVALID_RESPONSE", "The refresh response has no access token.", 502))?
        .to_string();
    let refresh_token = data
        .get("refreshToken")
        .and_then(Value::as_str)
        .ok_or_else(|| V1Error::new("INVALID_RESPONSE", "The refresh response has no refresh token.", 502))?
        .to_string();
    let user_id = data
        .get("userId")
        .and_then(Value::as_str)
        .ok_or_else(|| V1Error::new("INVALID_RESPONSE", "The refresh response has no user id.", 502))?
        .to_string();
    Ok(Refreshed {
        access_token,
        refresh_token,
        user_id,
    })
}

fn remember_refreshed(state: &V1State, server: &str, refreshed: &Refreshed) {
    let mut guard = state.session.lock().expect("v1 session lock");
    let previous = guard.take();
    let label = previous
        .as_ref()
        .filter(|session| session.server == server && session.user_id == refreshed.user_id);
    *guard = Some(Session {
        server: server.to_string(),
        user_id: refreshed.user_id.clone(),
        access_token: refreshed.access_token.clone(),
        nickname: label.map(|session| session.nickname.clone()).unwrap_or_default(),
        qchat_id: label.map(|session| session.qchat_id.clone()).unwrap_or_default(),
        email: label.map(|session| session.email.clone()).unwrap_or_default(),
        role: label.map(|session| session.role.clone()).unwrap_or_default(),
        developer_role: label
            .map(|session| session.developer_role.clone())
            .unwrap_or_default(),
    });
}

async fn refresh_from_store(
    state: &V1State,
    client: &reqwest::Client,
    server: &str,
) -> Result<Refreshed, V1Error> {
    let secret = read_secret(server)?.ok_or_else(|| {
        V1Error::new("NOT_SIGNED_IN", "Sign in to the server before calling the API.", 401)
    })?;
    match refresh_secret(client, server, &secret).await {
        Ok(refreshed) => {
            write_secret(server, &refreshed.refresh_token)?;
            remember_refreshed(state, server, &refreshed);
            Ok(refreshed)
        }
        Err(error) => {
            // A revoked or expired secret is dead; a network error is not.
            if error.code == "INVALID_REFRESH" {
                let _ = clear_secret(server);
            }
            Err(error)
        }
    }
}

async fn access_token(
    state: &V1State,
    client: &reqwest::Client,
    server: &str,
) -> Result<String, V1Error> {
    if let Some(token) = state
        .session
        .lock()
        .expect("v1 session lock")
        .as_ref()
        .filter(|session| session.server == server)
        .map(|session| session.access_token.clone())
    {
        return Ok(token);
    }
    Ok(refresh_from_store(state, client, server)
        .await?
        .access_token)
}

#[tauri::command]
pub async fn v1_login(
    state: State<'_, V1State>,
    server: String,
    identifier: String,
    password: String,
) -> Result<V1Account, V1Error> {
    let server = normalize_server(&server)?;
    let client = client()?;
    let response = client
        .post(format!("{server}/api/v1/auth/developer/session"))
        .json(&json!({
            "identifier": identifier,
            "password": password,
            "deviceName": DEVICE_NAME,
        }))
        .send()
        .await
        .map_err(|error| V1Error::network(error.to_string()))?;
    let (status, request_id, body) = read_body(response).await?;
    if !(200..300).contains(&status) {
        return Err(error_from(status, request_id, &body));
    }
    let data = body.get("data").cloned().unwrap_or(Value::Null);
    let access_token = data
        .get("accessToken")
        .and_then(Value::as_str)
        .ok_or_else(|| V1Error::new("INVALID_RESPONSE", "The login response has no access token.", 502))?
        .to_string();
    let refresh_token = data
        .get("refreshToken")
        .and_then(Value::as_str)
        .ok_or_else(|| V1Error::new("INVALID_RESPONSE", "The login response has no refresh token.", 502))?
        .to_string();
    let user_id = data
        .get("userId")
        .and_then(Value::as_str)
        .ok_or_else(|| V1Error::new("INVALID_RESPONSE", "The login response has no user id.", 502))?
        .to_string();
    let user = data.get("user").cloned().unwrap_or(Value::Null);
    let text = |value: &Value, key: &str| {
        value
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let account = V1Account {
        server: server.clone(),
        user_id: user_id.clone(),
        nickname: text(&user, "nickname"),
        qchat_id: text(&user, "qchatId"),
        email: text(&user, "email"),
        role: text(&user, "role"),
        developer_role: text(&data, "role"),
    };

    // Persist before reporting success: a session the IDE cannot restore is a
    // half sign-in. If the store refuses, revoke the fresh session best-effort.
    if let Err(error) = write_secret(&server, &refresh_token) {
        let _ = client
            .delete(format!("{server}/api/v1/auth/developer/session"))
            .bearer_auth(&access_token)
            .send()
            .await;
        return Err(error);
    }
    *state.session.lock().expect("v1 session lock") = Some(Session {
        server: account.server.clone(),
        user_id: account.user_id.clone(),
        access_token,
        nickname: account.nickname.clone(),
        qchat_id: account.qchat_id.clone(),
        email: account.email.clone(),
        role: account.role.clone(),
        developer_role: account.developer_role.clone(),
    });
    Ok(account)
}

#[tauri::command]
pub async fn v1_restore(
    state: State<'_, V1State>,
    server: String,
) -> Result<Option<V1SessionInfo>, V1Error> {
    let server = normalize_server(&server)?;
    if read_secret(&server)?.is_none() {
        return Ok(None);
    }
    let client = client()?;
    let refreshed = refresh_from_store(&state, &client, &server).await?;
    Ok(Some(V1SessionInfo {
        server,
        user_id: refreshed.user_id,
    }))
}

#[tauri::command]
pub async fn v1_logout(state: State<'_, V1State>, server: String) -> Result<(), V1Error> {
    let server = normalize_server(&server)?;
    let token = state
        .session
        .lock()
        .expect("v1 session lock")
        .as_ref()
        .filter(|session| session.server == server)
        .map(|session| session.access_token.clone());
    *state.session.lock().expect("v1 session lock") = None;
    if let Some(token) = token {
        // The session is going away either way; a network failure here must not
        // keep the local secret alive.
        let client = client()?;
        let _ = client
            .delete(format!("{server}/api/v1/auth/developer/session"))
            .bearer_auth(token)
            .send()
            .await;
    }
    clear_secret(&server)
}

#[tauri::command]
pub async fn v1_request(
    state: State<'_, V1State>,
    server: String,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<Value, V1Error> {
    let server = normalize_server(&server)?;
    let method = reqwest::Method::from_bytes(method.trim().to_ascii_uppercase().as_bytes())
        .map_err(|_| V1Error::new("INVALID_METHOD", "Unsupported HTTP method.", 0))?;
    if !path.starts_with("/api/v1/") || path.contains("://") {
        return Err(V1Error::new(
            "INVALID_PATH",
            "Studio only calls paths under /api/v1/.",
            0,
        ));
    }
    let client = client()?;
    let mut retried = false;
    loop {
        let token = access_token(&state, &client, &server).await?;
        let mut request = client
            .request(method.clone(), format!("{server}{path}"))
            .bearer_auth(&token);
        if let Some(body) = &body {
            request = request.json(body);
        }
        let response = request
            .send()
            .await
            .map_err(|error| V1Error::network(error.to_string()))?;
        let (status, request_id, value) = read_body(response).await?;
        if status == 401 && !retried {
            retried = true;
            refresh_from_store(&state, &client, &server).await?;
            continue;
        }
        if !(200..300).contains(&status) {
            return Err(error_from(status, request_id, &value));
        }
        return Ok(value);
    }
}

#[tauri::command]
pub async fn v1_upload_bundle(
    state: State<'_, V1State>,
    server: String,
    project_id: String,
    bundle_path: String,
) -> Result<Value, V1Error> {
    let server = normalize_server(&server)?;
    if !project_id
        .chars()
        .all(|character| character.is_ascii_hexdigit() || character == '-')
    {
        return Err(V1Error::new("INVALID_PROJECT", "Project id is invalid.", 0));
    }
    let path = Path::new(&bundle_path);
    let metadata = fs::metadata(path).map_err(|error| {
        V1Error::new(
            "BUNDLE_ARCHIVE_MISSING",
            format!("Cannot read the bundle archive: {error}"),
            0,
        )
    })?;
    if metadata.len() > MAX_BUNDLE_BYTES {
        return Err(V1Error::new(
            "BUNDLE_TOO_LARGE",
            "The bundle archive is larger than 48 MB.",
            0,
        ));
    }
    let bytes = fs::read(path).map_err(|error| {
        V1Error::new(
            "BUNDLE_ARCHIVE_MISSING",
            format!("Cannot read the bundle archive: {error}"),
            0,
        )
    })?;
    let client = client()?;
    let mut retried = false;
    loop {
        let token = access_token(&state, &client, &server).await?;
        let response = client
            .put(format!("{server}/api/v1/projects/{project_id}/bundle"))
            .bearer_auth(&token)
            .header(reqwest::header::CONTENT_TYPE, "application/zip")
            .body(bytes.clone())
            .send()
            .await
            .map_err(|error| V1Error::network(error.to_string()))?;
        let (status, request_id, value) = read_body(response).await?;
        if status == 401 && !retried {
            retried = true;
            refresh_from_store(&state, &client, &server).await?;
            continue;
        }
        if !(200..300).contains(&status) {
            return Err(error_from(status, request_id, &value));
        }
        return Ok(value);
    }
}

#[tauri::command]
pub async fn v1_download(
    server: String,
    url: String,
    destination: String,
) -> Result<V1Download, V1Error> {
    let _ = normalize_server(&server)?;
    let lower = url.to_ascii_lowercase();
    if !lower.starts_with("https://") && !lower.starts_with("http://") {
        return Err(V1Error::new("INVALID_URL", "The download URL is invalid.", 0));
    }
    // Signed URLs carry their own authorisation; never send the bearer token to
    // a storage host.
    let client = client()?;
    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|error| V1Error::network(error.to_string()))?;
    let status = response.status().as_u16();
    let request_id = request_id(&response);
    if !(200..300).contains(&status) {
        let (_, _, body) = read_body(response).await?;
        return Err(error_from(status, request_id, &body));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|error| V1Error::network(error.to_string()))?;
    let path = Path::new(&destination);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| {
            V1Error::new(
                "DOWNLOAD_WRITE_FAILED",
                format!("Cannot create the download folder: {error}"),
                0,
            )
        })?;
    }
    fs::write(path, &bytes).map_err(|error| {
        V1Error::new(
            "DOWNLOAD_WRITE_FAILED",
            format!("Cannot write the package: {error}"),
            0,
        )
    })?;
    Ok(V1Download {
        path: destination,
        bytes: bytes.len() as u64,
    })
}
