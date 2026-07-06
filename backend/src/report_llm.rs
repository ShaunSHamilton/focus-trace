//! Generic, user-configured LLM endpoint for summarizing activity reports.
//!
//! The user supplies a full request shape (URL, headers, JSON body template with
//! `{{content}}`/`{{prompt}}` placeholders, and a response JSON pointer) so this
//! works against any HTTP LLM API — Anthropic, OpenAI-compatible, or self-hosted.
//! Config is stored as scalar `app_config` rows (no JSON blobs).

use crate::db::queries;
use crate::error::{Error, ErrorKind};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

const KEY_URL: &str = "report_llm_url";
const KEY_HEADERS: &str = "report_llm_headers";
const KEY_BODY_TEMPLATE: &str = "report_llm_body_template";
const KEY_RESPONSE_PATH: &str = "report_llm_response_path";

/// User-configured LLM endpoint. `extra_headers` is newline-delimited `Name: Value`
/// lines; `body_template` is the raw request body with `{{content}}` (the report)
/// and optional `{{prompt}}` placeholders; `response_path` is a JSON pointer used
/// to extract the summary from the response (empty = return the raw body).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportLlmConfig {
    pub url: String,
    pub extra_headers: String,
    pub body_template: String,
    pub response_path: String,
}

impl ReportLlmConfig {
    pub fn load(conn: &Connection) -> Result<Self, Error> {
        Ok(Self {
            url: queries::get_config(conn, KEY_URL)?.unwrap_or_default(),
            extra_headers: queries::get_config(conn, KEY_HEADERS)?.unwrap_or_default(),
            body_template: queries::get_config(conn, KEY_BODY_TEMPLATE)?.unwrap_or_default(),
            response_path: queries::get_config(conn, KEY_RESPONSE_PATH)?.unwrap_or_default(),
        })
    }

    pub fn save(&self, conn: &Connection) -> Result<(), Error> {
        queries::set_config(conn, KEY_URL, &self.url)?;
        queries::set_config(conn, KEY_HEADERS, &self.extra_headers)?;
        queries::set_config(conn, KEY_BODY_TEMPLATE, &self.body_template)?;
        queries::set_config(conn, KEY_RESPONSE_PATH, &self.response_path)?;
        Ok(())
    }
}

/// JSON-escape a string for interpolation inside a JSON string literal (without
/// the surrounding quotes) — so `{{content}}`/`{{prompt}}` substitution keeps the
/// body valid JSON.
fn json_escape(s: &str) -> String {
    // serde_json produces a quoted string; strip the outer quotes.
    let quoted = serde_json::to_string(s).unwrap_or_else(|_| "\"\"".to_string());
    quoted[1..quoted.len() - 1].to_string()
}

/// Send `report_text` (+ optional `prompt`) to the configured endpoint and return
/// the extracted summary text.
pub async fn summarize(
    cfg: &ReportLlmConfig,
    report_text: &str,
    prompt: Option<&str>,
) -> Result<String, Error> {
    if cfg.url.trim().is_empty() {
        return Err(Error::new(
            ErrorKind::Request,
            "report LLM url not configured".to_string(),
            "No LLM endpoint is configured. Set one in Settings.",
        ));
    }

    let body = cfg
        .body_template
        .replace("{{content}}", &json_escape(report_text))
        .replace("{{prompt}}", &json_escape(prompt.unwrap_or("")));

    let mut req = reqwest::Client::new()
        .post(cfg.url.trim())
        .header("content-type", "application/json");

    for line in cfg.extra_headers.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some((name, value)) = line.split_once(':') {
            req = req.header(name.trim(), value.trim());
        }
    }

    let resp = req.body(body).send().await?;
    let status = resp.status();
    let text = resp.text().await?;

    if !status.is_success() {
        return Err(Error::new(
            ErrorKind::Request,
            format!("LLM endpoint returned {status}: {text}"),
            "The LLM endpoint returned an error.",
        ));
    }

    if cfg.response_path.trim().is_empty() {
        return Ok(text);
    }

    let value: serde_json::Value = serde_json::from_str(&text).map_err(|e| {
        Error::new(
            ErrorKind::Serialization,
            format!("LLM response was not JSON: {e}"),
            "The LLM endpoint returned an unexpected response.",
        )
    })?;

    match value.pointer(cfg.response_path.trim()) {
        Some(serde_json::Value::String(s)) => Ok(s.clone()),
        Some(other) => Ok(other.to_string()),
        None => Err(Error::new(
            ErrorKind::Serialization,
            format!("response path {} not found in {text}", cfg.response_path),
            "Could not find the summary in the LLM response (check the response path).",
        )),
    }
}
