//! Tab progress indicator (ConEmu `OSC 9;4`): the terminal shows a pulsing
//! bar on the tab or taskbar while an operation runs.
//!
//! Sent once per second while busy, and only to terminals known to implement
//! it. Plain `OSC 9` is a desktop notification in iTerm2 before 3.6.6, which
//! would pop one reading `4;3;0`.

use std::sync::{Mutex, OnceLock, PoisonError};
use std::time::{Duration, Instant};

/// Indeterminate progress: a turn has no known percentage.
const BUSY: &str = "\x1b]9;4;3;0\x07";
const CLEAR: &str = "\x1b]9;4;0;0\x07";

/// Ghostty resets the indicator after about 15 s without a refresh and asks
/// for one per second.
const KEEP_ALIVE: Duration = Duration::from_secs(1);

/// When [`BUSY`] was last written; `None` while the indicator is cleared.
static LAST_BUSY: Mutex<Option<Instant>> = Mutex::new(None);

/// Show the indicator while `busy`, clear it otherwise. Best-effort.
pub fn set(busy: bool) {
    static SUPPORTED: OnceLock<bool> = OnceLock::new();
    let supported = *SUPPORTED.get_or_init(|| supported(|key| std::env::var(key).ok()));
    if !supported {
        return;
    }
    let mut last = LAST_BUSY.lock().unwrap_or_else(PoisonError::into_inner);
    let now = Instant::now();
    if !needs_write(*last, busy, now) {
        return;
    }
    *last = busy.then_some(now);
    super::terminal::emit(if busy { BUSY } else { CLEAR });
}

/// A change is written once; a continuing busy state is refreshed every
/// [`KEEP_ALIVE`].
fn needs_write(last: Option<Instant>, busy: bool, now: Instant) -> bool {
    match (last, busy) {
        (None, false) => false,
        (None, true) | (Some(_), false) => true,
        (Some(at), true) => now.duration_since(at) >= KEEP_ALIVE,
    }
}

/// Whether the terminal described by `env` renders `OSC 9;4`.
fn supported(env: impl Fn(&str) -> Option<String>) -> bool {
    // tmux drops the sequence unless it is wrapped in passthrough.
    if env("TMUX").is_some() {
        return false;
    }
    if env("WT_SESSION").is_some() || env("ConEmuANSI").as_deref() == Some("ON") {
        return true;
    }
    match env("TERM_PROGRAM").as_deref() {
        Some("ghostty") => true,
        Some("iTerm.app") => env("TERM_PROGRAM_VERSION").is_some_and(|v| version(&v) >= [3, 6, 6]),
        _ => false,
    }
}

/// `major.minor.patch`, tolerating a suffix such as `3.6.6beta1`.
fn version(text: &str) -> [u32; 3] {
    let mut parts = text.split('.').map(|part| {
        let digits = part.chars().take_while(char::is_ascii_digit);
        digits.collect::<String>().parse().unwrap_or(0)
    });
    std::array::from_fn(|_| parts.next().unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env(vars: &'static [(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> {
        move |key| {
            vars.iter()
                .find(|(k, _)| *k == key)
                .map(|(_, v)| v.to_string())
        }
    }

    /// The wire format is the contract with the terminal.
    #[test]
    fn sequences_are_conemu_progress() {
        assert_eq!(BUSY, "\x1b]9;4;3;0\x07");
        assert_eq!(CLEAR, "\x1b]9;4;0;0\x07");
    }

    /// A long turn must keep refreshing, or Ghostty shows it as idle.
    #[test]
    fn busy_is_refreshed_every_second_and_cleared_once() {
        let start = Instant::now();
        let later = |ms| start + Duration::from_millis(ms);
        assert!(needs_write(None, true, start));
        assert!(!needs_write(Some(start), true, later(900)));
        assert!(needs_write(Some(start), true, later(1000)));
        assert!(needs_write(Some(start), false, later(10)));
        assert!(!needs_write(None, false, later(20)));
    }

    #[test]
    fn only_known_terminals_get_the_sequence() {
        assert!(supported(env(&[("TERM_PROGRAM", "ghostty")])));
        assert!(supported(env(&[("WT_SESSION", "abc")])));
        assert!(supported(env(&[("ConEmuANSI", "ON")])));
        assert!(!supported(env(&[("TERM_PROGRAM", "Apple_Terminal")])));
        assert!(!supported(env(&[])));
    }

    /// Older iTerm2 would show the sequence as a notification.
    #[test]
    fn iterm_needs_3_6_6() {
        let iterm = |v: &'static str| -> bool {
            supported(move |key| match key {
                "TERM_PROGRAM" => Some("iTerm.app".into()),
                "TERM_PROGRAM_VERSION" => Some(v.into()),
                _ => None,
            })
        };
        assert!(iterm("3.6.6"));
        assert!(iterm("3.6.6beta1"));
        assert!(iterm("3.7.0"));
        assert!(iterm("4.0"));
        assert!(!iterm("3.6.5"));
        assert!(!iterm("3.5.14"));
        assert!(!supported(env(&[("TERM_PROGRAM", "iTerm.app")])));
    }

    #[test]
    fn tmux_is_skipped() {
        assert!(!supported(env(&[
            ("TERM_PROGRAM", "ghostty"),
            ("TMUX", "/tmp/tmux-501/default,1,0"),
        ])));
    }
}
