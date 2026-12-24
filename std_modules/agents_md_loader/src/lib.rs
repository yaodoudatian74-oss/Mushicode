//! AGENTS.md loader middleware.
//!
//! A Sakana Code WASM middleware component (`sakanacode:middleware` world) that runs at the
//! `model.before_call` hook. On each turn it looks for an `AGENTS.md` file in
//! the project working directory (`event.runtime.cwd`) and, if present and
//! non-empty, appends its contents to the existing base system prompt via
//! `model.system.replace`. This keeps the project instructions in the leading
//! system message instead of adding them as a detached context block.
//!
//! Security / capability notes:
//! - The module only *reads* one file at a known path under the cwd.
//! - Reading requires the host to link WASI (`links.wasi = true` in the
//!   manifest) and to preopen the project cwd read-only. The host mounts the
//!   cwd at the exact path handed to us via `event.runtime.cwd`, so we can open
//!   `{cwd}/AGENTS.md` directly.

#[rustfmt::skip]
#[allow(warnings)]
mod bindings;

use bindings::sakanacode::middleware::host;
use bindings::Guest;
use protocol::{MiddlewareEventEnvelope, MiddlewareEventPayload};
use sakanacode_sdk::middleware as protocol;
use serde_json::{json, Value};

/// The file we look for, relative to the project cwd.
const AGENTS_FILE: &str = "AGENTS.md";

struct Component;

impl Guest for Component {
    /// Handle one serialized `MiddlewareEventEnvelope`, returning a serialized
    /// `MiddlewareModuleResponse`.
    fn handle(event_json: String) -> String {
        handle_inner(&event_json)
    }

    /// Offer no slash commands.
    fn slash_commands(_context_json: String) -> String {
        protocol::no_slash_commands()
    }
}

/// A valid, action-free response.
fn empty_response(invocation_id: &str) -> String {
    response(invocation_id, Vec::new())
}

fn response(invocation_id: &str, actions: Vec<Value>) -> String {
    json!({
        "plugin_api": "sakanacode.middleware.v0",
        "invocation_id": invocation_id,
        "actions": actions,
    })
    .to_string()
}

fn handle_inner(event_json: &str) -> String {
    let event: MiddlewareEventEnvelope = match serde_json::from_str(event_json) {
        Ok(event) => event,
        Err(error) => {
            host::log("warn", &format!("agents_md_loader: invalid event: {error}"));
            return empty_response("");
        }
    };

    // We need the assembled request messages so we can preserve the existing
    // base system prompt while adding AGENTS.md to it.
    let MiddlewareEventPayload::ModelBeforeCallPayload(payload) = &event.payload else {
        return empty_response(&event.invocation_id);
    };

    let cwd = event.runtime.cwd.trim_end_matches('/');
    if cwd.is_empty() {
        host::log(
            "debug",
            "agents_md_loader: no cwd in runtime context; skipping",
        );
        return empty_response(&event.invocation_id);
    }

    let path = format!("{cwd}/{AGENTS_FILE}");
    let content = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => {
            // Missing file (or no read access) is the common, non-error case.
            host::log("debug", &format!("agents_md_loader: no readable {path}"));
            return empty_response(&event.invocation_id);
        }
    };

    let trimmed = content.trim();
    if trimmed.is_empty() {
        return empty_response(&event.invocation_id);
    }

    let existing_system_prompt = payload
        .messages
        .iter()
        .find(|message| message.role == "system")
        .and_then(|message| message.content.as_deref())
        .unwrap_or("");

    let agents_section = format!(
        "The following project-specific instructions come from the workspace's AGENTS.md file:\n\n{trimmed}"
    );
    let replacement = append_section(existing_system_prompt, &agents_section);

    host::log(
        "info",
        &format!(
            "agents_md_loader: adding {} bytes from {path} to the base system prompt",
            trimmed.len()
        ),
    );

    response(
        &event.invocation_id,
        vec![json!({
            "type": "model.system.replace",
            "content": replacement,
        })],
    )
}

fn append_section(existing_system_prompt: &str, section: &str) -> String {
    let existing = existing_system_prompt.trim_end();
    if existing.is_empty() {
        section.to_owned()
    } else {
        format!("{existing}\n\n{section}")
    }
}

#[cfg(test)]
mod tests {
    use super::append_section;

    #[test]
    fn append_section_preserves_existing_prompt() {
        assert_eq!(
            append_section("base prompt", "agents"),
            "base prompt\n\nagents"
        );
    }

    #[test]
    fn append_section_becomes_prompt_when_existing_is_empty() {
        assert_eq!(append_section("   ", "agents"), "agents");
    }
}

bindings::export!(Component with_types_in bindings);
