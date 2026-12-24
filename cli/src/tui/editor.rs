//! The external editor (`/edit`, Ctrl+G): compose a prompt in `$VISUAL` or
//! `$EDITOR`.

use std::path::{Path, PathBuf};
use std::process::Command;

use sakanacode_core::transcript::new_session_id;

/// Outcome of opening the external editor on a temporary file.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The editor exited cleanly; the text goes back into the composer.
    ///
    /// An empty string is a legitimate answer: the user deleted the draft.
    Edited(String),
    /// Launching or running the editor failed, with a user-facing notice.
    Aborted(String),
}

/// Resolve the editor command from `$VISUAL` and `$EDITOR`, falling back to the
/// platform default (`vi` on Unix, `notepad` on Windows).
///
/// Follows the standard Unix and Git convention: `VISUAL` takes precedence over
/// `EDITOR`, and blank values are ignored.
fn resolve_editor_from(visual: Option<&str>, editor: Option<&str>) -> String {
    visual
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| editor.map(str::trim).filter(|s| !s.is_empty()))
        .unwrap_or(if cfg!(windows) { "notepad" } else { "vi" })
        .to_string()
}

/// Resolve the active editor command from the process environment.
pub fn resolve_editor() -> String {
    let visual = std::env::var("VISUAL").ok();
    let editor = std::env::var("EDITOR").ok();
    resolve_editor_from(visual.as_deref(), editor.as_deref())
}

/// RAII guard that removes the temporary prompt file when dropped.
struct TempPromptFile(PathBuf);

impl Drop for TempPromptFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Open `editor` on a temporary Markdown file seeded with `seed` and return the
/// text the editor saved.
pub fn open_editor_with(editor: &str, seed: &str) -> Outcome {
    let path = std::env::temp_dir().join(format!("sakana-prompt-{}.md", new_session_id()));
    let temp = TempPromptFile(path);
    let initial = if seed.is_empty() || seed.ends_with('\n') {
        seed.to_string()
    } else {
        format!("{seed}\n")
    };
    if let Err(e) = std::fs::write(&temp.0, initial) {
        return Outcome::Aborted(format!("· Could not prepare temporary file: {e}"));
    }
    match run_editor_command(editor, &temp.0) {
        Err(e) => Outcome::Aborted(format!("· Could not launch {editor}: {e}")),
        Ok(status) if !status.success() => Outcome::Aborted(format!(
            "· Editor exited with {status} — the draft is unchanged"
        )),
        Ok(_) => match std::fs::read_to_string(&temp.0) {
            // The trailing newline an editor adds is not part of the prompt.
            Ok(content) => Outcome::Edited(content.trim_end().to_string()),
            Err(e) => Outcome::Aborted(format!("· Could not read the edited prompt: {e}")),
        },
    }
}

/// Open the user's configured `$VISUAL` or `$EDITOR` on a temporary file.
pub fn open_editor(seed: &str) -> Outcome {
    let editor = resolve_editor();
    open_editor_with(&editor, seed)
}

/// Spawn `editor` via the platform shell so flags (such as `code --wait`) are
/// respected while `path` is passed safely as a single argument.
fn run_editor_command(editor: &str, path: &Path) -> std::io::Result<std::process::ExitStatus> {
    #[cfg(unix)]
    {
        Command::new("sh")
            .arg("-c")
            .arg(format!("{editor} \"$1\""))
            .arg("sh")
            .arg(path)
            .status()
    }
    #[cfg(not(unix))]
    {
        Command::new("cmd")
            .arg("/C")
            .arg(format!("{editor} \"{}\"", path.display()))
            .status()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefers_visual_over_editor_and_falls_back_when_unset_or_blank() {
        assert_eq!(
            resolve_editor_from(Some("nvim"), Some("vim")),
            "nvim",
            "VISUAL wins when both are set"
        );
        assert_eq!(
            resolve_editor_from(Some("  "), Some("emacs -nw")),
            "emacs -nw",
            "blank VISUAL falls through to EDITOR"
        );
        assert_eq!(
            resolve_editor_from(None, Some("code --wait")),
            "code --wait",
            "EDITOR is used when VISUAL is unset"
        );
        let fallback = if cfg!(windows) { "notepad" } else { "vi" };
        assert_eq!(resolve_editor_from(None, None), fallback);
        assert_eq!(resolve_editor_from(Some(""), Some("   ")), fallback);
    }

    #[cfg(unix)]
    #[test]
    fn open_editor_returns_saved_text_and_aborts_on_failure() {
        // An editor command that writes a multi-line instruction into "$1".
        let saved = open_editor_with("printf 'first line\\nsecond line\\n' >", "");
        assert_eq!(
            saved,
            Outcome::Edited("first line\nsecond line".to_string())
        );

        // An editor that touches nothing hands the seed back unchanged.
        let seeded = open_editor_with("true", "seeded prompt");
        assert_eq!(seeded, Outcome::Edited("seeded prompt".to_string()));

        // Deleting everything is an answer too: the composer becomes empty.
        let empty = open_editor_with(": >", "discarded draft");
        assert_eq!(empty, Outcome::Edited(String::new()));

        // Non-zero exit status (e.g. `vim :cq`) aborts even if the file has text.
        let aborted = open_editor_with("false", "kept draft");
        assert!(matches!(
            aborted,
            Outcome::Aborted(msg) if msg.contains("unchanged")
        ));
    }
}
