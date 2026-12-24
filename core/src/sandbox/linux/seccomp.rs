//! Network filter: a policy without network access as a seccomp program.

use ::seccompiler::{
    BpfProgram, SeccompAction, SeccompCmpArgLen, SeccompCmpOp, SeccompCondition, SeccompFilter,
    SeccompRule, TargetArch,
};
use anyhow::Context as _;

/// Deny every non-`AF_UNIX` socket, and `io_uring`.
///
/// Without an IP socket there is nothing for `connect` or `sendto` to use,
/// while `AF_UNIX` stays open for local tooling (D-Bus, ssh-agent). `io_uring`
/// goes too: operations submitted through a ring bypass seccomp.
pub fn network_filter() -> anyhow::Result<BpfProgram> {
    let unix_only = SeccompRule::new(vec![SeccompCondition::new(
        0, // the address family
        SeccompCmpArgLen::Dword,
        SeccompCmpOp::Ne,
        libc::AF_UNIX as u64,
    )?])?;
    let rules = [
        (libc::SYS_socket, vec![unix_only.clone()]),
        (libc::SYS_socketpair, vec![unix_only]),
        // An empty rule list matches the syscall unconditionally.
        (libc::SYS_io_uring_setup, Vec::new()),
        (libc::SYS_io_uring_enter, Vec::new()),
        (libc::SYS_io_uring_register, Vec::new()),
    ]
    .into_iter()
    .collect();
    // An unknown architecture errors: a filter for the wrong one matches nothing.
    let arch = TargetArch::try_from(std::env::consts::ARCH)?;
    let filter = SeccompFilter::new(
        rules,
        SeccompAction::Allow,
        SeccompAction::Errno(libc::EPERM as u32),
        arch,
    )?;
    filter
        .try_into()
        .context("seccomp: assemble the network filter")
}
