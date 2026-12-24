//! Session capabilities as tools exercise them.
//!
//! A [`ToolCapability`] names one gated thing a tool invocation can do to the
//! host, spoken in two tenses: a tool *declares* at registration the set it
//! may exercise (a static union — "may use", surfaced to middleware at
//! `tool.before_execute`), and a call *reports* on its output which of those
//! it actually exercised ("did use", surfaced at `tool.after_execute`).

use serde::{Deserialize, Serialize};

// The TypeScript binding for the wire form is generated from
// `protocol/middleware-api.v0.json`; this internal type is not ts-exported so
// the two cannot race to write the same file.

/// One gated capability a tool invocation can exercise on the host.
///
/// The vocabulary matches the session grants (`permissions::Capabilities` and
/// the filesystem tier) one-to-one, so a grant, a declaration, and a usage
/// record all speak the same language.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolCapability {
    /// Reads files from disk.
    FsRead,
    /// Writes or deletes files on disk.
    FsWrite,
    /// Runs an arbitrary child process.
    ProcessExec,
    /// Opens network connections.
    Network,
    /// Captures the screen.
    ScreenCapture,
    /// Drives the host mouse or keyboard.
    HostInput,
}

impl ToolCapability {
    /// Human-facing label for gate messages and logs.
    pub const fn label(self) -> &'static str {
        match self {
            Self::FsRead => "file read",
            Self::FsWrite => "file write",
            Self::ProcessExec => "process execution",
            Self::Network => "network access",
            Self::ScreenCapture => "screen capture",
            Self::HostInput => "host input control",
        }
    }

    /// The wire name (snake_case), for event payloads that carry plain strings.
    pub const fn wire_name(self) -> &'static str {
        match self {
            Self::FsRead => "fs_read",
            Self::FsWrite => "fs_write",
            Self::ProcessExec => "process_exec",
            Self::Network => "network",
            Self::ScreenCapture => "screen_capture",
            Self::HostInput => "host_input",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The serde wire form is snake_case and round-trips.
    #[test]
    fn wire_form_is_snake_case_and_round_trips() {
        let json = serde_json::to_string(&ToolCapability::ScreenCapture).unwrap();
        assert_eq!(json, "\"screen_capture\"");
        for cap in [
            ToolCapability::FsRead,
            ToolCapability::FsWrite,
            ToolCapability::ProcessExec,
            ToolCapability::Network,
            ToolCapability::ScreenCapture,
            ToolCapability::HostInput,
        ] {
            assert_eq!(
                serde_json::to_string(&cap).unwrap(),
                format!("\"{}\"", cap.wire_name())
            );
            let back: ToolCapability =
                serde_json::from_str(&serde_json::to_string(&cap).unwrap()).unwrap();
            assert_eq!(back, cap);
        }
    }
}
