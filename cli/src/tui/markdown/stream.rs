//! Streaming boundaries: where a partially streamed reply can be committed.

use super::fence::{is_closing_fence, is_markdown_lang, parse_fence};
use super::inline::{comment_open_after, starts_comment};

/// Byte offset just past the LAST blank line outside any open code fence —
/// the prefix of a streaming reply that is safe to commit as finished
/// Markdown blocks.
///
/// Blank lines are the block separator in this renderer, so everything
/// before one renders identically whether committed now or with the full
/// text later. Blank lines INSIDE a fence separate nothing — cutting there
/// would split the fence and render its tail as prose.
/// Kept as the test oracle for [`BoundaryScanner`] — production streams
/// use the scanner incrementally.
#[cfg(test)]
pub(in crate::tui) fn stream_commit_boundary(text: &str) -> usize {
    let mut scanner = BoundaryScanner::default();
    scanner.scan(text)
}

/// Incremental form of [`stream_commit_boundary`]: carries the fence state
/// and the scanned offset across calls, so each call inspects only the
/// bytes appended since the last one — a reply streamed in small deltas
/// costs O(n), not O(n²).
///
/// Only COMPLETE lines advance the scan; a partial trailing line waits for
/// its newline, since a fence opener or blank could still be forming.
#[derive(Default)]
pub(in crate::tui) struct BoundaryScanner {
    /// Open code fence at the scanned offset, if any.
    fence: Option<char>,
    /// Inside a line-opening HTML comment at the scanned offset. The renderer
    /// hides one across blank lines, so those blanks separate nothing; an
    /// opener that never closes waits for finalize.
    comment: bool,
    /// Bytes of the buffer already scanned (always a line boundary).
    pos: usize,
    /// The latest safe boundary found (bytes; 0 = none).
    boundary: usize,
}

impl BoundaryScanner {
    /// Scan the complete lines appended past the last scan; returns the
    /// latest safe boundary found so far.
    pub(in crate::tui) fn scan(&mut self, text: &str) -> usize {
        for line in text[self.pos..].split_inclusive('\n') {
            if !line.ends_with('\n') {
                break; // partial line — a boundary can't be confirmed yet
            }
            let raw = line.trim_end_matches('\n');
            if let Some(fc) = self.fence {
                if is_closing_fence(raw, fc) {
                    self.fence = None;
                }
            } else if self.comment || starts_comment(raw) {
                self.comment = comment_open_after(raw, self.comment);
            } else if let Some((fc, lang)) = parse_fence(raw) {
                // `markdown`/`md` fences are TRANSPARENT here: the renderer
                // unwraps them into content, so blanks inside them are real
                // block boundaries. The math still holds per-chunk — an
                // unclosed md opener renders its body as content, and the
                // eventual stray closer renders as an empty, invisible code
                // block. (Its closer does look like an untagged OPENER to
                // this scanner, so prose after a mid-message md fence waits
                // for finalize — degraded, never wrong.)
                if !is_markdown_lang(lang) {
                    self.fence = Some(fc);
                }
            } else if raw.trim().is_empty() {
                self.boundary = self.pos + line.len();
            }
            self.pos += line.len();
        }
        self.boundary
    }

    /// The caller drained `n` bytes off the buffer's front (`n` is at most
    /// the reported boundary); shift the scan state to match.
    pub(in crate::tui) fn consumed(&mut self, n: usize) {
        self.pos -= n;
        self.boundary = self.boundary.saturating_sub(n);
    }
}

/// A streaming tail as the live window shows it: HTML comments outside code
/// fences removed, and one still open at the end of the tail held back so a
/// pragma never flashes before its `-->` arrives.
///
/// The live window paints source text, so [`super::inline`] never sees it.
/// Inline code is not exempt here, and an opener that never closes hides the
/// rest of the tail; the settled render restores both.
pub(in crate::tui) fn visible_live(live: &str) -> String {
    let mut out = String::with_capacity(live.len());
    let mut fence = None;
    // Inside a comment whose `-->` has not come yet; it may span lines.
    let mut in_comment = false;
    let mut lines = live.split('\n').peekable();
    while let Some(line) = lines.next() {
        let last = lines.peek().is_none();
        if in_comment {
            push_without_comments(&mut out, line, &mut in_comment, last);
        } else if let Some(fc) = fence {
            if is_closing_fence(line, fc) {
                fence = None;
            }
            out.push_str(line);
        } else if let Some((fc, lang)) = parse_fence(line) {
            if !is_markdown_lang(lang) {
                fence = Some(fc);
            }
            out.push_str(line);
        } else {
            push_without_comments(&mut out, line, &mut in_comment, last);
        }
        if !last && !in_comment {
            out.push('\n');
        }
    }
    out
}

/// Append `line` minus its comments, tracking one left open in `in_comment`.
/// On the `last` line a partial `<!--` at the very end is held back too.
fn push_without_comments(out: &mut String, line: &str, in_comment: &mut bool, last: bool) {
    let mut rest = line;
    loop {
        if *in_comment {
            let Some(end) = rest.find("-->") else {
                return;
            };
            rest = &rest[end + 3..];
            *in_comment = false;
        } else if let Some(at) = rest.find("<!--") {
            out.push_str(&rest[..at]);
            rest = &rest[at + 4..];
            *in_comment = true;
        } else {
            break;
        }
    }
    if last {
        if let Some(held) = ["<!-", "<!", "<"].iter().find_map(|p| rest.strip_suffix(p)) {
            rest = held;
        }
    }
    out.push_str(rest);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_live_window_never_shows_a_comment() {
        let pragma = r#"<!--pragma[@std/session-title] {"title":"Rust errors"}-->"#;
        assert_eq!(visible_live(&format!("Done.\n{pragma}")), "Done.\n");
        assert_eq!(visible_live(&format!("a {pragma} b")), "a  b");
        // Still being typed: nothing of it shows, from the first `<` on.
        for partial in ["<", "<!", "<!-", "<!--", "<!--pragma[@std/sess"] {
            assert_eq!(visible_live(&format!("Done.\n{partial}")), "Done.\n");
        }
        // A pragma may carry its payload on the next line.
        let split = "Done.\n<!--pragma[@std/session-title]\n{\"title\":\"Rust\"}";
        assert_eq!(visible_live(split), "Done.\n");
        assert_eq!(visible_live(&format!("{split}-->\nmore")), "Done.\n\nmore");
        assert_eq!(visible_live("a < b"), "a < b");
    }

    /// A blank line inside a comment is not a block boundary: committing
    /// there would paint the two halves as text.
    #[test]
    fn a_comment_holds_the_commit_boundary_across_blank_lines() {
        let open = "Done.\n\n<!-- pragma[@std/session-title]\n\n";
        assert_eq!(stream_commit_boundary(open), "Done.\n\n".len());
        let closed = format!("{open}{{\"title\":\"Rust\"}} -->\n\nmore");
        assert_eq!(stream_commit_boundary(&closed), closed.len() - "more".len());
        assert_eq!(visible_live(&closed), "Done.\n\n\n\nmore");
    }

    #[test]
    fn the_live_window_keeps_comments_inside_code_fences() {
        let src = "```html\n<!-- kept -->\n<!--";
        assert_eq!(visible_live(src), src);
        assert_eq!(
            visible_live("```\ncode\n```\n<!-- gone -->"),
            "```\ncode\n```\n"
        );
    }
}
