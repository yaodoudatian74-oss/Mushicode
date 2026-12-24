//! Inline Markdown: styled spans within one logical line.

use ratatui::style::{Modifier, Style};

use crate::tui::theme;

/// An inline span: a run of plain text plus the styles that apply to it.
#[derive(Clone)]
pub(super) struct InlineSpan {
    pub(super) text: String,
    pub(super) bold: bool,
    pub(super) italic: bool,
    pub(super) code: bool,
    pub(super) strike: bool,
    pub(super) link: Option<String>,
}

impl InlineSpan {
    pub(super) fn plain(text: String, bold: bool, italic: bool, strike: bool) -> Self {
        InlineSpan {
            text,
            bold,
            italic,
            code: false,
            strike,
            link: None,
        }
    }
}

/// Parse inline Markdown into a flat list of styled spans. Handles `**`/`__`
/// bold, `*`/`_` italic, `` `code` ``, `~~strike~~`, `[text](url)` links and
/// `<autolinks>` and bare web URLs. Hides HTML comments and emits unmatched
/// emphasis markers literally, as in `foo_bar` or `2 * 3`.
pub(super) fn parse_inline(src: &str) -> Vec<InlineSpan> {
    let chars: Vec<char> = src.chars().collect();
    let mut spans: Vec<InlineSpan> = Vec::new();
    let mut buf = String::new();
    let (mut bold, mut italic, mut strike) = (false, false, false);
    let mut i = 0usize;

    macro_rules! flush {
        () => {
            if !buf.is_empty() {
                spans.push(InlineSpan::plain(
                    std::mem::take(&mut buf),
                    bold,
                    italic,
                    strike,
                ));
            }
        };
    }

    while i < chars.len() {
        let ch = chars[i];
        let next = chars.get(i + 1).copied();

        // Backslash escape — emit the next char literally.
        if ch == '\\' {
            if let Some(n) = next {
                if "\\`*_~[]()<>!#.+-".contains(n) {
                    buf.push(n);
                    i += 2;
                    continue;
                }
            }
        }

        // Image ![alt](url) — drop the "!" only when this is a real image, then
        // let the normal link parser below render the alt text as a link-styled
        // span. Invalid/incomplete image syntax keeps the literal `!`.
        if ch == '!' && next == Some('[') {
            if let Some(close) = find_from(&chars, i + 2, ']') {
                if chars.get(close + 1) == Some(&'(')
                    && destination_end(&chars, close + 2).is_some()
                {
                    i += 1;
                    continue;
                }
            }
        }

        // HTML comment — hidden, as Markdown renders it. Modules ask the model
        // for pragma comments (`@std/session-title`). Unclosed, it is literal.
        if let Some(end) = comment_end(&chars, i) {
            i = end;
            continue;
        }

        // Break tags and autolinks.
        if ch == '<' {
            if let Some(end) = find_from(&chars, i + 1, '>') {
                let inner: String = chars[i + 1..end].iter().collect();
                if ["br", "br/", "br /"]
                    .iter()
                    .any(|tag| inner.eq_ignore_ascii_case(tag))
                {
                    flush!();
                    spans.push(InlineSpan::plain("\n".into(), false, false, false));
                    i = end + 1;
                    continue;
                }
                if inner.starts_with("https://")
                    || inner.starts_with("http://")
                    || inner.starts_with("mailto:")
                {
                    flush!();
                    spans.push(InlineSpan {
                        text: inner.clone(),
                        bold,
                        italic,
                        code: false,
                        strike,
                        link: Some(inner),
                    });
                    i = end + 1;
                    continue;
                }
            }
        }

        // Inline code — literal, no nested parsing.
        if ch == '`' {
            if let Some(end) = find_from(&chars, i + 1, '`') {
                flush!();
                spans.push(InlineSpan {
                    text: chars[i + 1..end].iter().collect(),
                    bold,
                    italic,
                    code: true,
                    strike,
                    link: None,
                });
                i = end + 1;
                continue;
            }
        }

        // Link [text](url).
        if ch == '[' {
            if let Some(close) = find_from(&chars, i + 1, ']') {
                if chars.get(close + 1) == Some(&'(') {
                    if let Some(paren) = destination_end(&chars, close + 2) {
                        flush!();
                        spans.push(InlineSpan {
                            text: chars[i + 1..close].iter().collect(),
                            bold,
                            italic,
                            code: false,
                            strike,
                            link: Some(chars[close + 2..paren].iter().collect()),
                        });
                        i = paren + 1;
                        continue;
                    }
                }
            }
        }

        if let Some(url) = bare_url(&chars, i, bold, italic, strike) {
            flush!();
            i += url.len();
            let url: String = url.iter().collect();
            spans.push(InlineSpan {
                link: Some(url.clone()),
                ..InlineSpan::plain(url, bold, italic, strike)
            });
            continue;
        }

        // Strong / strikethrough. Double markers win over single markers, but we
        // only consume a delimiter when it can be paired. Otherwise it is literal.
        if (ch == '*' || ch == '_' || ch == '~') && next == Some(ch) {
            let active = match ch {
                '~' => strike,
                _ => bold,
            };
            if active {
                if can_close_marker(&chars, i, 2, ch) {
                    flush!();
                    match ch {
                        '~' => strike = false,
                        _ => bold = false,
                    }
                    i += 2;
                    continue;
                }
            } else if can_open_marker(&chars, i, 2, ch)
                && find_closing_marker(&chars, i + 2, ch, 2).is_some()
            {
                flush!();
                match ch {
                    '~' => strike = true,
                    _ => bold = true,
                }
                i += 2;
                continue;
            }
            buf.push(ch);
            buf.push(ch);
            i += 2;
            continue;
        }

        // Emphasis. As above, unmatched markers are literal; underscores inside
        // words (e.g. `snake_case`) are treated literally too.
        if ch == '*' || ch == '_' {
            if italic {
                if can_close_marker(&chars, i, 1, ch) {
                    flush!();
                    italic = false;
                    i += 1;
                    continue;
                }
            } else if can_open_marker(&chars, i, 1, ch)
                && find_closing_marker(&chars, i + 1, ch, 1).is_some()
            {
                flush!();
                italic = true;
                i += 1;
                continue;
            }
            buf.push(ch);
            i += 1;
            continue;
        }

        buf.push(ch);
        i += 1;
    }
    flush!();
    spans
}

fn marker_run_at(chars: &[char], idx: usize, marker: char, len: usize) -> bool {
    idx + len <= chars.len() && (0..len).all(|off| chars[idx + off] == marker)
}

fn marker_is_escaped(chars: &[char], idx: usize) -> bool {
    let mut n = 0usize;
    let mut j = idx;
    while j > 0 && chars[j - 1] == '\\' {
        n += 1;
        j -= 1;
    }
    n % 2 == 1
}

fn can_open_marker(chars: &[char], idx: usize, len: usize, marker: char) -> bool {
    let after = idx + len;
    let Some(&next) = chars.get(after) else {
        return false;
    };
    if next.is_whitespace() {
        return false;
    }
    // CommonMark-style practical guard: underscores surrounded by word chars are
    // identifiers, not emphasis delimiters (`foo_bar_baz`).
    if marker == '_' {
        let prev_word = idx
            .checked_sub(1)
            .and_then(|p| chars.get(p))
            .is_some_and(|c| c.is_alphanumeric());
        if prev_word && next.is_alphanumeric() {
            return false;
        }
    }
    true
}

fn can_close_marker(chars: &[char], idx: usize, len: usize, marker: char) -> bool {
    let Some(&prev) = idx.checked_sub(1).and_then(|p| chars.get(p)) else {
        return false;
    };
    if prev.is_whitespace() {
        return false;
    }
    if marker == '_' {
        let next_word = chars.get(idx + len).is_some_and(|c| c.is_alphanumeric());
        if prev.is_alphanumeric() && next_word {
            return false;
        }
    }
    true
}

fn find_closing_marker(chars: &[char], start: usize, marker: char, len: usize) -> Option<usize> {
    let mut j = start;
    while j + len <= chars.len() {
        if marker_run_at(chars, j, marker, len)
            && !marker_is_escaped(chars, j)
            && can_close_marker(chars, j, len, marker)
        {
            return Some(j);
        }
        j += 1;
    }
    None
}

/// Index just past the `<!-- … -->` comment opening at `start`, if one does.
fn comment_end(chars: &[char], start: usize) -> Option<usize> {
    if !chars[start..].starts_with(&['<', '!', '-', '-']) {
        return None;
    }
    (start + 4..chars.len())
        .find(|&k| chars[k..].starts_with(&['-', '-', '>']))
        .map(|k| k + 3)
}

/// How many of the leading `lines` hold HTML comments and nothing else: they
/// render to nothing and must not open a block. A comment that starts a line
/// runs to its `-->` across blank lines, as a Markdown HTML block does.
pub(super) fn comment_only_lines(lines: &[&str]) -> usize {
    if !lines.first().is_some_and(|l| starts_comment(l)) {
        return 0;
    }
    let mut joined = String::new();
    for (n, line) in lines.iter().enumerate() {
        joined.push_str(line);
        joined.push('\n');
        if line.contains("-->") && is_comment_only(&joined) {
            return n + 1;
        }
    }
    0
}

/// Whether `line` opens with an HTML comment.
pub(super) fn starts_comment(line: &str) -> bool {
    line.trim_start().starts_with("<!--")
}

/// Whether a comment is still open at the end of `line`, given whether one
/// was `open` at its start.
pub(super) fn comment_open_after(line: &str, mut open: bool) -> bool {
    let mut rest = line;
    loop {
        let (marker, len) = if open { ("-->", 3) } else { ("<!--", 4) };
        let Some(at) = rest.find(marker) else {
            return open;
        };
        rest = &rest[at + len..];
        open = !open;
    }
}

/// Whether `text` holds HTML comments and nothing else.
fn is_comment_only(text: &str) -> bool {
    let mut rest = text.trim();
    if rest.is_empty() {
        return false;
    }
    while let Some(after) = rest.strip_prefix("<!--") {
        let Some(end) = after.find("-->") else {
            return false;
        };
        rest = after[end + 3..].trim_start();
    }
    rest.is_empty()
}

fn find_from(chars: &[char], start: usize, target: char) -> Option<usize> {
    (start..chars.len()).find(|&k| chars[k] == target)
}

fn destination_end(chars: &[char], start: usize) -> Option<usize> {
    let mut depth = 0;
    for (i, ch) in chars.iter().enumerate().skip(start) {
        match ch {
            '(' => depth += 1,
            ')' if depth == 0 => return Some(i),
            ')' => depth -= 1,
            _ => {}
        }
    }
    None
}

fn bare_url(
    chars: &[char],
    start: usize,
    bold: bool,
    italic: bool,
    strike: bool,
) -> Option<&[char]> {
    let (before, chars) = chars.split_at(start);
    if !matches!(chars.first(), Some('h' | 'H'))
        || before
            .last()
            .is_some_and(|&ch| ch.is_alphanumeric() || ch == '_' && !italic && !bold)
    {
        return None;
    }
    let lowercase = chars.iter().map(char::to_ascii_lowercase);
    let scheme = ["https://", "http://"]
        .into_iter()
        .find(|scheme| lowercase.clone().take(scheme.len()).eq(scheme.chars()))?;
    let (mut parens, mut brackets) = (0, 0);
    let mut end = scheme.len();
    for &ch in &chars[end..] {
        match ch {
            '(' => parens += 1,
            '[' => brackets += 1,
            ')' if parens > 0 => parens -= 1,
            ']' if brackets > 0 => brackets -= 1,
            ')' | ']' | '<' | '>' | '"' | '\'' | '`' | '\\' => break,
            ch if ch.is_whitespace() || ch.is_control() => break,
            _ => {}
        }
        end += 1;
    }

    // Keep sentence punctuation and closing Markdown delimiters outside the link.
    let mut url = &chars[..end];
    loop {
        url = match url {
            [rest @ .., '.' | ',' | ';' | ':' | '!' | '?'] => rest,
            [rest @ .., '*', '*'] | [rest @ .., '_', '_'] if bold => rest,
            [rest @ .., '*' | '_'] if italic => rest,
            [rest @ .., '~', '~'] if strike => rest,
            _ => break,
        };
    }
    (url.len() > scheme.len()).then_some(url)
}

/// Build a ratatui `Style` for a span's text.
pub(super) fn span_style(sp: &InlineSpan) -> Style {
    if sp.code {
        return Style::default().fg(theme::tool());
    }
    let mut style = Style::default().fg(theme::ink());
    if sp.link.is_some() {
        style = style.fg(theme::link()).add_modifier(Modifier::UNDERLINED);
    }
    if sp.bold {
        style = style.add_modifier(Modifier::BOLD);
    }
    if sp.italic {
        style = style.add_modifier(Modifier::ITALIC);
    }
    if sp.strike {
        // Strike text is painted dim.
        style = style.fg(theme::dim()).add_modifier(Modifier::CROSSED_OUT);
    }
    style
}
