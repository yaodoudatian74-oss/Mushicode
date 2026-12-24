//! Clients and wire fixtures for tests.

use serde_json::Value;
use wiremock::{Request, ResponseTemplate};

use super::message::Reply;
use super::{LlmError, LlmStreamOutput};

/// An SSE reply of one text delta, then completion with unit usage.
pub fn completion_response(content: &str) -> ResponseTemplate {
    let body = format!(
        "data: {{\"type\":\"response.output_text.delta\",\"delta\":{content:?}}}\n\n\
         data: {{\"type\":\"response.completed\",\"response\":{{\"usage\":{{\"input_tokens\":1,\"output_tokens\":1,\"total_tokens\":2}}}}}}\n\n"
    );
    ResponseTemplate::new(200).set_body_raw(body.into_bytes(), "text/event-stream")
}

fn input_messages(request: &Request) -> Option<Vec<Value>> {
    let body = request.body_json::<Value>().ok()?;
    body["input"].as_array().cloned()
}

/// True when the request carries a `role` message with exactly `content`
/// (`tool` matches a function-call output).
pub fn request_has_message(request: &Request, role: &str, content: &str) -> bool {
    input_messages(request).is_some_and(|messages| {
        messages.iter().any(|message| {
            if role == "tool" {
                message["type"] == "function_call_output"
                    && message["output"].as_str() == Some(content)
            } else {
                message["role"].as_str() == Some(role)
                    && message["content"].as_str() == Some(content)
            }
        })
    })
}

/// True when the request carries a `role` message whose content contains
/// `needle`.
pub fn request_has_message_containing(request: &Request, role: &str, needle: &str) -> bool {
    input_messages(request).is_some_and(|messages| {
        messages.iter().any(|message| {
            message["role"].as_str() == Some(role)
                && message["content"]
                    .as_str()
                    .is_some_and(|value| value.contains(needle))
        })
    })
}

/// True when the request carries any message of `role` (`tool` matches a
/// function-call output).
pub fn request_has_role(request: &Request, role: &str) -> bool {
    input_messages(request).is_some_and(|messages| {
        messages.iter().any(|message| {
            if role == "tool" {
                message["type"] == "function_call_output"
            } else {
                message["role"].as_str() == Some(role)
            }
        })
    })
}

/// Fails with the given (typically retryable) error a fixed number of times,
/// then answers every call with a fixed assistant message.
#[derive(Clone, Debug)]
pub struct FlakyMockClient {
    failures: std::sync::Arc<std::sync::atomic::AtomicU32>,
    initial_error: LlmError,
    final_result: Result<Reply, LlmError>,
}

impl FlakyMockClient {
    pub fn new(
        failures: u32,
        initial_error: LlmError,
        final_result: Result<Reply, LlmError>,
    ) -> Self {
        Self {
            failures: std::sync::Arc::new(std::sync::atomic::AtomicU32::new(failures)),
            initial_error,
            final_result,
        }
    }

    pub(super) fn get_result<'a>(&'a self) -> LlmStreamOutput<'a, Result<Reply, LlmError>> {
        Box::pin(async {
            let remaining = self.failures.load(std::sync::atomic::Ordering::SeqCst);
            if remaining > 0 {
                self.failures
                    .store(remaining - 1, std::sync::atomic::Ordering::SeqCst);
                return Err(self.initial_error.clone());
            }
            self.final_result.clone()
        })
    }
}
