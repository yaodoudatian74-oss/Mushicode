//! `@std/continue` — a tool the model calls to run one more reasoning step.

use std::sync::Arc;

use super::BuiltinModule;
use crate::client::protocol::ToolSpec;
use crate::tools::macros::define_tool;
use crate::tools::registry::ModuleSpec;
use crate::tools::tooldefs::{ToolImpl, ToolOutput};
use crate::tools::ToolCapability;

pub(super) struct ContinueModule;

impl BuiltinModule for ContinueModule {
    fn spec(&self) -> ModuleSpec {
        ModuleSpec::new(
            "@std/continue",
            "Continue",
            "Lets the model explicitly request one more reasoning step.",
            true,
        )
    }

    fn tools(&self) -> Vec<(ToolSpec, Arc<ToolImpl>, Vec<ToolCapability>)> {
        vec![
            // Pure control flow — one more reasoning step; no gated capability.
            (cont_spec(), ToolImpl::from_async_fn(cont), Vec::new()),
        ]
    }
}

define_tool!(
    name = "continue",
    description = "continue reasoning step one more turn. In the standard engine, additional reasoning step is introduced when the tool have an extra inputs from the tools. This tool is basically noop, but by calling this tool, the agent can explicitly instruct the engine to run an additional reasoning step.",
    args = {
        reason: Option<String> => ( type = "string", description = "the reason why the LLM should run an additional reasoning step." ),
    },
    required = [],
    spec_fn = cont_spec,
    async fn cont(args, _cwd, _policy, _cancel) {
        Ok(ToolOutput::text(args.reason.unwrap_or_default()))
    }
);
