//! Tool-output limit middleware.
//!
//! Runs at `tool.after_execute` and rewrites a result over `max_bytes` to its
//! head and tail. The cut is announced in-band (original size, line count,
//! bytes removed) so the model can fetch the missing part with a narrower
//! command.

#[rustfmt::skip]
#[allow(warnings)]
mod bindings;

use bindings::sakanacode::middleware::host;
use bindings::Guest;
use protocol::{MiddlewareEventEnvelope, MiddlewareEventPayload};
use sakanacode_sdk::middleware as protocol;
use serde::Deserialize;
use serde_json::{json, Value};

/// Smallest `max_bytes` honoured: below it the warning itself would not fit,
/// and a result shortened without it would pass for a whole one.
const MIN_MAX_BYTES: usize = 1024;

#[derive(Deserialize)]
struct Parameters {
    /// Signed, so a negative setting parses and is raised to the minimum
    /// rather than failing and leaving every result as it is.
    max_bytes: i64,
}

impl Parameters {
    fn max_bytes(&self) -> usize {
        usize::try_from(self.max_bytes.max(0))
            .unwrap_or(usize::MAX)
            .max(MIN_MAX_BYTES)
    }
}

struct Component;

impl Guest for Component {
    fn handle(event_json: String) -> String {
        handle_inner(&event_json)
    }

    /// Offer no slash commands.
    fn slash_commands(_context_json: String) -> String {
        protocol::no_slash_commands()
    }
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
            host::log("warn", &format!("output_limit: invalid event: {error}"));
            return response("", Vec::new());
        }
    };
    let MiddlewareEventPayload::ToolAfterExecutePayload(payload) = &event.payload else {
        return response(&event.invocation_id, Vec::new());
    };
    let parameters = match serde_json::from_str::<Parameters>(&host::parameters()) {
        Ok(parameters) => parameters,
        Err(error) => {
            host::log(
                "warn",
                &format!("output_limit: invalid parameters; result left as is: {error}"),
            );
            return response(&event.invocation_id, Vec::new());
        }
    };
    let actions = truncate(&payload.tool_result, parameters.max_bytes())
        .map(rewrite)
        .into_iter()
        .collect();
    response(&event.invocation_id, actions)
}

fn rewrite(result: String) -> Value {
    json!({
        "type": "tool.result.rewrite",
        "result": result,
        "edit_kind_code": "truncated",
    })
}

/// Shorten `output` to at most `max_bytes`, or `None` when it already fits.
///
/// Head and tail are kept because the start carries the first errors and the
/// end carries the final error and summary. The header and marker spend the
/// same budget as the body, so the result never exceeds `max_bytes`.
fn truncate(output: &str, max_bytes: usize) -> Option<String> {
    if output.len() <= max_bytes {
        return None;
    }
    let total_bytes = output.len();
    let total_lines = output.lines().count();
    let header = format!(
        "Warning: tool output truncated (original {total_bytes} bytes, {total_lines} lines)\n\n"
    );
    // 20 digits reserved for the removed count covers u64::MAX.
    let marker_reserve = "\n…[ bytes truncated]…\n".len() + 20;
    let body_budget = max_bytes.saturating_sub(header.len() + marker_reserve);
    let (head, tail) = split_head_tail(output, body_budget);
    let removed = total_bytes - head.len() - tail.len();
    Some(format!(
        "{header}{head}\n…[{removed} bytes truncated]…\n{tail}"
    ))
}

/// Split `s` into a head and a tail totalling at most `max_bytes`, each cut
/// snapped inward to a UTF-8 character boundary.
fn split_head_tail(s: &str, max_bytes: usize) -> (&str, &str) {
    let head_budget = max_bytes / 2;
    let tail_budget = max_bytes - head_budget;
    let mut head_end = head_budget.min(s.len());
    while !s.is_char_boundary(head_end) {
        head_end -= 1;
    }
    let mut tail_start = s.len().saturating_sub(tail_budget);
    while !s.is_char_boundary(tail_start) {
        tail_start += 1;
    }
    (&s[..head_end], &s[tail_start.max(head_end)..])
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAX_BYTES: usize = 40_000;

    #[test]
    fn within_budget_is_left_alone() {
        assert_eq!(truncate("exit code 0\nshort output", MAX_BYTES), None);
        assert_eq!(truncate(&"x".repeat(MAX_BYTES), MAX_BYTES), None);
    }

    #[test]
    fn oversized_output_keeps_head_and_tail_and_reports_loss() {
        let text = format!("FIRST-LINE\n{}\nLAST-LINE", "x".repeat(3 * MAX_BYTES));
        let total_bytes = text.len();

        let truncated = truncate(&text, MAX_BYTES).unwrap();

        assert!(truncated.starts_with(&format!(
            "Warning: tool output truncated (original {total_bytes} bytes, 3 lines)\n\nFIRST-LINE"
        )));
        assert!(truncated.ends_with("LAST-LINE"));
        // Retained bytes plus the reported removed count give the original size.
        let (_, body) = truncated.split_once("\n\n").unwrap();
        let marker_start = body.find("\n…[").unwrap();
        let marker_end = body.find(" bytes truncated]…\n").unwrap();
        let removed: usize = body[marker_start + "\n…[".len()..marker_end]
            .parse()
            .unwrap();
        let marker_len = marker_end + " bytes truncated]…\n".len() - marker_start;
        assert_eq!(body.len() - marker_len + removed, total_bytes);
    }

    #[test]
    fn result_fits_the_budget_and_never_grows() {
        assert!(
            truncate(&"y".repeat(20 * MAX_BYTES), MAX_BYTES)
                .unwrap()
                .len()
                <= MAX_BYTES
        );
        let barely_over = truncate(&"z".repeat(MAX_BYTES + 1), MAX_BYTES).unwrap();
        assert!(barely_over.len() <= MAX_BYTES);
    }

    #[test]
    fn smallest_budget_still_carries_the_warning() {
        let truncated = truncate(&"x".repeat(MIN_MAX_BYTES + 1), MIN_MAX_BYTES).unwrap();
        assert!(truncated.starts_with("Warning: tool output truncated"));
        assert!(truncated.len() <= MIN_MAX_BYTES);
    }

    #[test]
    fn a_negative_budget_counts_as_the_smallest() {
        let parameters: Parameters = serde_json::from_str(r#"{"max_bytes": -1}"#).unwrap();
        assert_eq!(parameters.max_bytes(), MIN_MAX_BYTES);
    }

    /// JSON writes a control character as six bytes, so the manifest's
    /// response limit has to hold the largest supported `max_bytes` of them.
    #[test]
    fn one_mib_of_control_characters_fits_the_response_limit() {
        let limit: usize = include_str!("../manifest.toml")
            .lines()
            .find_map(|line| line.strip_prefix("max_output_bytes = "))
            .unwrap()
            .parse()
            .unwrap();
        let result = truncate(&"\u{1b}".repeat(2 << 20), 1 << 20).unwrap();

        let response = response("invocation", vec![rewrite(result)]);

        assert!(response.len() <= limit, "{}", response.len());
    }

    #[test]
    fn multibyte_text_is_cut_on_character_boundaries() {
        // 3-byte characters put both cuts mid-character unless they are snapped.
        let truncated = truncate(&"あ".repeat(MAX_BYTES), MAX_BYTES).unwrap();
        assert!(truncated.contains("bytes truncated"));
        assert!(truncated.len() <= MAX_BYTES);
    }
}

bindings::export!(Component with_types_in bindings);
