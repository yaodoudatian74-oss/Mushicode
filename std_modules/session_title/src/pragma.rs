//! Reading the session-title pragma out of an assistant reply.
//!
//! The rules are the ones `sample_modules/predictive_input` established for
//! its own pragma, kept deliberately identical so there is one pragma dialect
//! in Sakana Code rather than two: only the standard spelling is accepted, and
//! anything malformed is ordinary assistant text.

/// The only accepted marker spelling. The obsolete `#pragma` and outer-bracket
/// forms are not recognised, exactly as in `predictive_input`.
const MARKER: &str = "pragma[@std/session-title]";

/// Longest title this module will carry to the host. The host enforces its own
/// ceiling on everything it is handed; this one keeps a runaway model's essay
/// from travelling that far in the first place.
const MAX_TITLE_CHARS: usize = 120;

/// The title `message` asks for, if it asks for a well-formed one.
///
/// When a reply carries several, the last wins: it is the model's final word.
pub(crate) fn read(message: &str) -> Option<String> {
    let mut found = None;
    let mut cursor = 0;

    while let Some(comment_start) = message[cursor..].find("<!--").map(|at| cursor + at) {
        let Some(comment_end) = message[comment_start + 4..]
            .find("-->")
            .map(|at| comment_start + 4 + at)
        else {
            break;
        };
        let body = message[comment_start + 4..comment_end].trim();
        if let Some(title) = body.strip_prefix(MARKER).and_then(title_in) {
            found = Some(title);
        }
        cursor = comment_end + 3;
    }
    found
}

/// The `title` of a pragma payload, when it is one this module can use.
///
/// A malformed payload is not a module failure: the comment stays in the reply
/// as the ordinary assistant text it turned out to be.
fn title_in(payload: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(payload.trim()).ok()?;
    let title = value.get("title")?.as_str()?.trim();
    if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
        return None;
    }
    Some(title.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_requested_pragma_form() {
        assert_eq!(
            read(r#"Done. <!--pragma[@std/session-title] {"title":"Rust build errors"}-->"#),
            Some("Rust build errors".to_owned())
        );
    }

    #[test]
    fn supports_json_escaping_and_multibyte_titles() {
        assert_eq!(
            read(r#"<!--pragma[@std/session-title] {"title":"Use \"quotes\" and } braces"}-->"#),
            Some(r#"Use "quotes" and } braces"#.to_owned())
        );
        assert_eq!(
            read(
                r#"ビルドを直した。<!--pragma[@std/session-title] {"title":"Rust のビルドエラー"}-->"#
            ),
            Some("Rust のビルドエラー".to_owned())
        );
    }

    #[test]
    fn rejects_obsolete_outer_bracket_and_hash_spellings() {
        assert_eq!(
            read(concat!(
                "<!--[pragma[@std/session-title] {\"title\":\"Old bracket\"}-->\n",
                "<!--#pragma[@std/session-title] {\"title\":\"Old hash\"}-->",
            )),
            None
        );
    }

    #[test]
    fn ignores_malformed_blank_over_long_and_unrelated_pragmas() {
        let long = "x".repeat(MAX_TITLE_CHARS + 1);
        for message in [
            r#"<!--pragma[@std/session-title] not-json-->"#,
            r#"<!--pragma[@std/session-title] {"title":"   "}-->"#,
            r#"<!--pragma[@std/session-title] {"title":42}-->"#,
            r#"<!--pragma[@std/session-title] {"predicted":"wrong key"}-->"#,
            r#"<!--pragma[@std/predictive_input] {"title":"someone else's"}-->"#,
            r#"<!--pragma[@std/session_title] {"title":"old module id"}-->"#,
            &format!(r#"<!--pragma[@std/session-title] {{"title":"{long}"}}-->"#),
        ] {
            assert_eq!(read(message), None, "should ignore: {message}");
        }
        // The boundary itself is still a usable title.
        let ok = "x".repeat(MAX_TITLE_CHARS);
        assert_eq!(
            read(&format!(
                r#"<!--pragma[@std/session-title] {{"title":"{ok}"}}-->"#
            )),
            Some(ok)
        );
    }

    #[test]
    fn the_last_title_in_a_reply_wins() {
        assert_eq!(
            read(concat!(
                "First. <!--pragma[@std/session-title] {\"title\":\"Early guess\"}-->\n",
                "Then more. <!--pragma[@std/session-title] {\"title\":\"Better guess\"}-->",
            )),
            Some("Better guess".to_owned())
        );
    }

    #[test]
    fn keeps_an_unterminated_or_absent_comment_as_text() {
        assert_eq!(read("no pragma here"), None);
        assert_eq!(
            read(r#"<!--pragma[@std/session-title] {"title":"unterminated""#),
            None
        );
    }
}
