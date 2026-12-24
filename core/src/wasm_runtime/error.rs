use std::path::PathBuf;

use semver::Version;

#[derive(Debug)]
pub enum ManifestLoadError {
    Read(std::io::Error),
    TomlParse(toml::de::Error),
    Validation(ManifestError),
}

impl ManifestLoadError {
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Read(_) => "manifest.read",
            Self::TomlParse(_) => "manifest.parse",
            Self::Validation(e) => e.code(),
        }
    }
}

impl std::fmt::Display for ManifestLoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Read(e) => write!(f, "failed to read manifest: {e}"),
            Self::TomlParse(e) => {
                write!(f, "failed to parse toml: {e}")
            }
            Self::Validation(e) => {
                write!(f, "failed to validate manifest toml: {e}")
            }
        }
    }
}

impl std::error::Error for ManifestLoadError {}

#[derive(Debug)]
pub enum RuntimeError {
    ReadByteCode(std::io::Error),
    LoadByteCode(wasmtime::Error),
}

impl RuntimeError {
    #[allow(dead_code, reason = "for reserving codes")]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::ReadByteCode(_) => "wasm_runtime.read_byte_code",
            Self::LoadByteCode(_) => "wasm_runtime.load_byte_code",
        }
    }
}

impl std::fmt::Display for RuntimeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::ReadByteCode(e) => write!(f, "failed to read component file: {e}"),
            Self::LoadByteCode(e) => {
                write!(f, "failed to load component file: {e}")
            }
        }
    }
}

impl std::error::Error for RuntimeError {}

/// Why a manifest failed to load or validate.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ManifestError {
    /// TOML could not be parsed.
    Parse(String),
    /// `api_version` is not supported by the host.
    WrongApiVersion { actual: Version, expected: String },
    /// `kind` is not supported.
    WrongKind { actual: String, expected: String },
    /// (only for middleware) A `contributes.hooks` entry is not one of the host-supported hook points.
    UnknownHook { hook: String },
    /// (only for middleware)  A `permissions.middleware_actions` entry is not a known action type.
    UnknownActionPermission { action: String },
    /// (only for middleware) A UI-read-only parameter is not declared in `[parameters]`.
    UnknownReadonlyParameter { parameter: String },
    /// `source` is empty/missing.
    MissingSource,
    /// `name` is empty.
    MissingName,
    /// A WASI needs to be enabled for using the feature specified.
    WasiRequired { feature: String },
    /// Some runtime limits must not be zero.
    LimitMustNotBeZero { field: String },
    /// `source` is not a readable file.
    UnreadableSource { path: PathBuf },
    /// Tool plugin specific error
    InvalidToolDef { reason: String },
}

impl std::fmt::Display for ManifestError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Parse(e) => write!(f, "manifest parse error: {e}"),
            Self::WrongApiVersion { actual, expected } => {
                write!(f, "manifest api_version must be {expected}, found {actual}")
            }
            Self::WrongKind { actual, expected } => {
                write!(f, "manifest kind must be {expected:?}, found {actual:?}")
            }
            Self::UnknownHook { hook } => {
                write!(f, "manifest contributes unknown hook {hook:?}")
            }
            Self::UnknownActionPermission { action } => {
                write!(f, "manifest permits unknown action {action:?}")
            }
            Self::UnknownReadonlyParameter { parameter } => write!(
                f,
                "manifest marks undeclared parameter {parameter:?} as plugin-read-only"
            ),
            Self::MissingSource => write!(f, "manifest is missing a non-empty source"),
            Self::MissingName => write!(f, "manifest is missing a non-empty name"),
            Self::WasiRequired { feature } => {
                write!(f, "manifest links.{feature} requires links.wasi = true")
            }
            Self::LimitMustNotBeZero { field } => {
                write!(f, "runtime limit `{field}` must not be zero")
            }
            Self::UnreadableSource { path } => {
                write!(
                    f,
                    "specified source file ({}) is not readable.",
                    path.to_string_lossy()
                )
            }
            Self::InvalidToolDef { reason } => {
                write!(f, "tool manifest error: reason={reason}")
            }
        }
    }
}

impl std::error::Error for ManifestError {}

impl ManifestError {
    /// The stable, open dotted `code` for this manifest failure.
    ///
    /// Codes are an extensible string key (like an effect `Method` / injection
    /// `Point`), so a finer class can be added later without a breaking change
    /// to consumers.
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Parse(_) => "manifest.parse",
            Self::WrongApiVersion { .. } => "manifest.wrong_abi",
            Self::WrongKind { .. } => "manifest.wrong_kind",
            Self::UnknownHook { .. } => "manifest.unknown_hook",
            Self::UnknownActionPermission { .. } => "manifest.unknown_action",
            Self::UnknownReadonlyParameter { .. } => "manifest.unknown_readonly_parameter",
            Self::MissingSource => "manifest.missing_source",
            Self::MissingName => "manifest.missing_name",
            Self::WasiRequired { .. } => "manifest.wasi_required",
            Self::LimitMustNotBeZero { .. } => "manifest.invalid_limit",
            Self::UnreadableSource { .. } => "manifest.unreadable_source",
            Self::InvalidToolDef { .. } => "manifest.invalid_tool_def",
        }
    }
}
