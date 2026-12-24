//! root module for LLM tools.

mod auth_host;
pub mod builtins;
pub mod capability;
pub mod catalog;
pub(crate) mod macros;
pub mod media;
pub mod registry;
mod sidecar_host;
pub mod tooldefs;
pub mod wasm;

pub use capability::ToolCapability;
pub use registry::ToolRegistry;
