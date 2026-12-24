//! `@std/edit-file` — the edit_file editing dialect as a wasm tool module.
//!
//! Claude Code's exact-string-replacement: one unique replacement per call
//! (`replace_all` for every occurrence), with the file's curly quotes found
//! and preserved. The dialect's locating rules and failure wording are
//! reproduced verbatim — that is the surface its model family was reinforced
//! on. Confinement, the `_ctx` session context, and the atomic file
//! operations live in the SDK's `scoped_fs`, shared with the sibling dialect
//! module.

#[allow(warnings)]
mod bindings;

use bindings::Guest;

use sakanacode_sdk::scoped_fs::{apply_ops, check_write_scope, respond, Ctx, FileOp};
use serde_json::Value;

struct Component;

/// Under the sandbox, writes go through the host's atomic, permission-
/// preserving `replace-file`; the native test builds keep the shared
/// crate's local stand-in (the generated import is an unlinkable stub off
/// wasm).
#[cfg(target_arch = "wasm32")]
fn host_replace_file(path: &str, content: &str) -> Result<(), String> {
    bindings::sakanacode::tool::host::replace_file(path, content)
}

#[cfg(target_arch = "wasm32")]
fn host_remove_file(path: &str) -> Result<(), String> {
    bindings::sakanacode::tool::host::remove_file(path)
}

impl Guest for Component {
    fn invoke(tool_name: String, args_json: String) -> String {
        #[cfg(target_arch = "wasm32")]
        {
            sakanacode_sdk::scoped_fs::set_host_replace_file(host_replace_file);
            sakanacode_sdk::scoped_fs::set_host_remove_file(host_remove_file);
        }
        let result = match tool_name.as_str() {
            "edit_file" => run(&args_json),
            other => Err(format!("unknown tool: {other}")),
        };
        respond(result)
    }
}

/// Lines of context shown on each side of an edit.
const SNIPPET_LINES: usize = 4;

pub fn run(args_json: &str) -> Result<String, String> {
    let args: Value =
        serde_json::from_str(args_json).map_err(|e| format!("invalid arguments: {e}"))?;
    let ctx = Ctx::from_args(&args);
    let file_path = args["file_path"]
        .as_str()
        .ok_or("missing required argument: file_path")?;
    let old_string = args["old_string"]
        .as_str()
        .ok_or("missing required argument: old_string")?;
    let new_string = args["new_string"]
        .as_str()
        .ok_or("missing required argument: new_string")?;
    let replace_all = args["replace_all"].as_bool().unwrap_or(false);

    let full = ctx.resolve(file_path);
    let shown = file_path;

    if old_string == new_string {
        return Err(
            "No changes to make: old_string and new_string are exactly the same.".to_owned(),
        );
    }
    let op = |content: String| FileOp::Write {
        path: full.clone(),
        content,
    };
    // Scope before anything probes the path, so a denied location is not
    // even confirmed to exist.
    check_write_scope(&ctx, std::slice::from_ref(&op(String::new())))?;

    if !std::path::Path::new(&full).exists() {
        if !old_string.is_empty() {
            return Err("File does not exist.".to_owned());
        }
        // An empty old_string on a missing file creates it.
        apply_ops(std::slice::from_ref(&op(new_string.to_owned())))?;
        return Ok(format!(
            "The file {shown} has been updated. Here's the result of running `cat -n` on a snippet of the edited file:\n{}",
            number_lines(new_string, 1)
        ));
    }
    if old_string.is_empty() {
        return Err("Cannot create new file - file already exists.".to_owned());
    }
    let content = std::fs::read_to_string(&full).map_err(|e| format!("{e}"))?;

    let Edited {
        content: new_content,
        first_at,
        matched_old,
    } = replace(&content, old_string, new_string, replace_all)?;
    let snippet = snippet(&content, &new_content, first_at, &matched_old, new_string);
    apply_ops(std::slice::from_ref(&op(new_content)))?;
    Ok(format!(
        "The file {shown} has been updated. Here's the result of running `cat -n` on a snippet of the edited file:\n{snippet}"
    ))
}

#[derive(Debug)]
pub(crate) struct Edited {
    pub(crate) content: String,
    /// Byte offset of the first replacement in the original content.
    pub(crate) first_at: usize,
    /// The text actually replaced — `old_string`, or its curly-quoted
    /// twin.
    pub(crate) matched_old: String,
}

/// Locate `old_string` and produce the new content.
pub(crate) fn replace(
    content: &str,
    old_string: &str,
    new_string: &str,
    replace_all: bool,
) -> Result<Edited, String> {
    let (actual_old, actual_new) = match find_actual(content, old_string) {
        Some(actual) if actual != old_string => {
            let styled = preserve_quote_style(old_string, &actual, new_string);
            (actual, styled)
        }
        Some(actual) => (actual, new_string.to_owned()),
        None => {
            return Err(format!(
                "String to replace not found in file.\nString: {old_string}"
            ))
        }
    };
    let hits: Vec<usize> = content
        .match_indices(&*actual_old)
        .map(|(i, _)| i)
        .collect();
    if hits.len() > 1 && !replace_all {
        return Err(format!(
            "Found {} matches of the string to replace, but replace_all is false. To replace all occurrences, set replace_all to true. To replace only one occurrence, please provide more context to uniquely identify the instance.\nString: {old_string}",
            hits.len()
        ));
    }
    let new_content = if replace_all {
        content.replace(&*actual_old, &actual_new)
    } else {
        content.replacen(&*actual_old, &actual_new, 1)
    };
    Ok(Edited {
        content: new_content,
        first_at: hits[0],
        matched_old: actual_old,
    })
}

/// The text in `content` that `old_string` denotes: itself when present
/// verbatim, else the span that equals it once typographic quotes are
/// folded to straight ones, else nothing.
fn find_actual(content: &str, old_string: &str) -> Option<String> {
    if content.contains(old_string) {
        return Some(old_string.to_owned());
    }
    let (folded, map) = fold_quotes_mapped(content);
    let needle = fold_quotes(old_string);
    if needle.is_empty() {
        return None;
    }
    let start = folded.find(&*needle)?;
    let end = start + needle.len();
    Some(content[map[start]..map[end]].to_owned())
}

fn fold_quote(c: char) -> char {
    match c {
        '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}' => '\'',
        '\u{201C}' | '\u{201D}' | '\u{201E}' | '\u{201F}' => '"',
        other => other,
    }
}

fn fold_quotes(s: &str) -> String {
    s.chars().map(fold_quote).collect()
}

/// `fold_quotes`, plus for every byte offset of the folded text (and one
/// past its end) the byte offset of the raw char it came from.
fn fold_quotes_mapped(s: &str) -> (String, Vec<usize>) {
    let mut out = String::with_capacity(s.len());
    let mut map = Vec::with_capacity(s.len() + 1);
    for (off, c) in s.char_indices() {
        let folded = fold_quote(c);
        out.push(folded);
        for _ in 0..folded.len_utf8() {
            map.push(off);
        }
    }
    map.push(s.len());
    (out, map)
}

/// When the file used curly quotes where the model typed straight ones,
/// give `new_string`'s straight quotes the same treatment so the edit
/// keeps the file's typography. Opening/closing is decided by what
/// precedes the quote.
fn preserve_quote_style(old_string: &str, actual_old: &str, new_string: &str) -> String {
    let curly_double = actual_old.contains(['\u{201C}', '\u{201D}']) && old_string.contains('"');
    let curly_single = actual_old.contains(['\u{2018}', '\u{2019}']) && old_string.contains('\'');
    if !curly_double && !curly_single {
        return new_string.to_owned();
    }
    let mut out = String::with_capacity(new_string.len());
    let mut prev: Option<char> = None;
    for c in new_string.chars() {
        let opening = prev.is_none_or(|p| p.is_whitespace() || "([{<".contains(p));
        let mapped = match c {
            '"' if curly_double => {
                if opening {
                    '\u{201C}'
                } else {
                    '\u{201D}'
                }
            }
            '\'' if curly_single => {
                if opening {
                    '\u{2018}'
                } else {
                    '\u{2019}'
                }
            }
            other => other,
        };
        out.push(mapped);
        prev = Some(c);
    }
    out
}

/// Claude Code's snippet: the lines around the (first) replacement in
/// the new content, numbered `cat -n` style.
pub(crate) fn snippet(
    original: &str,
    new_content: &str,
    first_at: usize,
    matched_old: &str,
    new_string: &str,
) -> String {
    debug_assert!(original[first_at..].starts_with(matched_old));
    let replacement_line = original[..first_at].matches('\n').count();
    let start_line = replacement_line.saturating_sub(SNIPPET_LINES);
    let end_line = replacement_line + SNIPPET_LINES + new_string.split('\n').count();
    let lines: Vec<&str> = new_content
        .split('\n')
        .skip(start_line)
        .take(end_line + 1 - start_line)
        .collect();
    number_lines(&lines.join("\n"), start_line + 1)
}

pub(crate) fn number_lines(content: &str, start_line: usize) -> String {
    content
        .split('\n')
        .enumerate()
        .map(|(i, line)| format!("{:>6}\t{line}", i + start_line))
        .collect::<Vec<_>>()
        .join("\n")
}

bindings::export!(Component with_types_in bindings);

#[cfg(test)]
mod tests;
