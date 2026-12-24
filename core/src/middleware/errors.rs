//! Typed errors for the injection layer. These are *results*, not panics: a
//! module's input or output is never trusted, so every fallible boundary returns
//! one of these and the caller traces + continues.

use std::fmt;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::wasm_runtime::{ManifestError, ManifestLoadError};

/// Which stage of loading a module produced a failure.
///
/// Serialized `snake_case` for the UI wire (`"manifest"` | `"component"` |
/// `"link"`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum LoadStage {
    /// Reading, parsing, or validating the manifest.
    Manifest,
    /// Reading / compiling the component bytes.
    Component,
    /// Instantiating the compiled component (missing exports, unsatisfied
    /// imports such as an unexpected WASI dependency, or a wrong-world binary).
    Link,
}

/// A structured, UI-facing reason a configured module failed to load.
///
/// `code` is an **open, dotted string** (like an effect `Method` or injection
/// `Point`), so finer classes can be added later as a purely additive change —
/// consumers that don't recognize a code fall back to `stage` + `message`.
/// `message` always carries the verbatim underlying detail, so a coarse code
/// never loses information.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModuleLoadError {
    // Construction stays inside this module; external consumers receive the
    // structured fields through serialization and a stable Display message.
    stage: LoadStage,
    code: String,
    message: String,
}

impl ModuleLoadError {
    fn new<C: Into<String>, M: Into<String>>(stage: LoadStage, code: C, message: M) -> Self {
        Self {
            stage,
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn manifest<C: Into<String>, M: Into<String>>(code: C, message: M) -> Self {
        Self::new(LoadStage::Manifest, code, message)
    }

    pub fn component<C: Into<String>, M: Into<String>>(code: C, message: M) -> Self {
        Self::new(LoadStage::Component, code, message)
    }

    pub fn link<C: Into<String>, M: Into<String>>(code: C, message: M) -> Self {
        Self::new(LoadStage::Link, code, message)
    }
}

impl fmt::Display for ModuleLoadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl From<ManifestError> for ModuleLoadError {
    fn from(e: ManifestError) -> Self {
        // `code()` is stable; `Display` is the verbatim, human-readable detail.
        Self::manifest(e.code(), e.to_string())
    }
}

impl From<ManifestLoadError> for ModuleLoadError {
    fn from(e: ManifestLoadError) -> Self {
        Self::manifest(e.code(), e.to_string())
    }
}

/// The outcome of attempting to load one configured module.
///
/// Carries the parsed id (when the manifest was readable) and a structured
/// error (when it failed). Produced by the loader and surfaced to the UI so an
/// invalid module is never mistaken for a loaded one.
#[derive(Debug, Clone, Serialize)]
pub struct ModuleLoadReport {
    pub manifest_path: PathBuf,
    pub module_id: Option<String>,
    pub error: Option<ModuleLoadError>,
}

/// Why a single invocation failed. The turn continues after these failures.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InvokeError {
    /// The module ran past its `timeout_ms`.
    Timeout { timeout_ms: u64 },
    /// The module returned more than `max_output_bytes`.
    OutputTooLarge { limit: u64, actual: usize },
    /// The module returned non-JSON or a response that failed schema checks.
    InvalidJson { detail: String },
    /// The module body errored / trapped / panicked inside the runner.
    Runner { error: String },
    /// The runtime link of dependency component is failed.
    Linker { reason: String },
}

impl InvokeError {
    pub fn linker_error<E: std::fmt::Display>(e: E) -> Self {
        Self::Linker {
            reason: e.to_string(),
        }
    }
}

impl fmt::Display for InvokeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Timeout { timeout_ms } => write!(f, "module timed out after {timeout_ms}ms"),
            Self::OutputTooLarge { limit, actual } => {
                write!(f, "module output {actual}B exceeds limit {limit}B")
            }
            Self::InvalidJson { detail } => write!(f, "module returned invalid response: {detail}"),
            Self::Runner { error } => write!(f, "module runner error: {error}"),
            Self::Linker { reason } => write!(f, "module linker error: {reason}"),
        }
    }
}

impl std::error::Error for InvokeError {}
