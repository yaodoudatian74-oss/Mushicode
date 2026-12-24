//! Test helpers shared by the builtin tool modules' unit tests.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio_util::sync::CancellationToken;

use crate::agent::AgentState;
use crate::policy::Policy;
use crate::tools::tooldefs::ToolArgs;

pub(super) fn nocancel() -> CancellationToken {
    CancellationToken::new()
}

pub(super) fn nopolicy() -> Policy {
    Policy::full_access()
}

pub(super) fn cwd() -> PathBuf {
    std::env::current_dir().unwrap()
}

pub(super) fn tool_args(
    args: &str,
    cwd: &Path,
    policy: &Policy,
    cancel: &CancellationToken,
    agent_state: Arc<AgentState>,
) -> ToolArgs {
    ToolArgs::new(args, cwd, policy, cancel, agent_state, "test_session").unwrap()
}
