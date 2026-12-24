//! Code-fence primitives, shared by the block renderer, the stream-commit
//! scanner, and the resize tail extractor — the three must always agree on
//! what opens and closes a fence (and that `markdown`/`md` fences are
//! content, not code).

/// Whether a fence language tag marks CONTENT rather than code. The
/// renderer unwraps such fences and the stream-commit scanner sees through
/// them — the two must always agree, so the predicate lives once.
pub(super) fn is_markdown_lang(lang: &str) -> bool {
    matches!(lang.trim(), "markdown" | "md")
}

/// `(fence_char, lang)` if `s` opens a code fence.
pub(super) fn parse_fence(s: &str) -> Option<(char, &str)> {
    let trimmed = s.trim_start();
    let fc = trimmed.chars().next()?;
    if fc != '`' && fc != '~' {
        return None;
    }
    let run = trimmed.chars().take_while(|&c| c == fc).count();
    if run < 3 {
        return None;
    }
    let lang = trimmed[run..].trim();
    Some((fc, lang))
}

pub(super) fn is_closing_fence(s: &str, fc: char) -> bool {
    let trimmed = s.trim();
    !trimmed.is_empty() && trimmed.chars().all(|c| c == fc) && trimmed.chars().count() >= 3
}

/// The last `max_lines` source lines of `src`, with the opening fence
/// re-added when the cut lands inside one, so the tail keeps its code
/// treatment.
///
/// The resize replay needs only its last rows; parsing, wrapping, and
/// allocating a huge block whole to keep a fraction of them can visibly
/// stall a resize. Trimming SOURCE first bounds that work — a
/// linear byte scan instead of a full render. Callers pass a small multiple
/// of the rows they need (blank lines render to no row of their own, so
/// source lines and rows are not one-to-one; under-producing only shortens
/// the replay, which is cosmetic).
pub(in crate::tui) fn tail_source(src: &str, max_lines: usize) -> std::borrow::Cow<'_, str> {
    let total = src.split('\n').count();
    if total <= max_lines {
        return std::borrow::Cow::Borrowed(src);
    }
    let skip = total - max_lines;
    // Track the fence state over the skipped prefix (same rules as the
    // stream boundary scanner: markdown/md fences are transparent).
    let mut fence: Option<(char, &str)> = None;
    let mut cut = 0usize;
    for (i, line) in src.split_inclusive('\n').enumerate() {
        if i == skip {
            break;
        }
        let raw = line.trim_end_matches('\n');
        if let Some((fc, _)) = fence {
            if is_closing_fence(raw, fc) {
                fence = None;
            }
        } else if let Some((fc, lang)) = parse_fence(raw) {
            if !is_markdown_lang(lang) {
                fence = Some((fc, raw));
            }
        }
        cut += line.len();
    }
    let tail = &src[cut..];
    match fence {
        None => std::borrow::Cow::Borrowed(tail),
        Some((_, opener)) => std::borrow::Cow::Owned(format!("{opener}\n{tail}")),
    }
}
