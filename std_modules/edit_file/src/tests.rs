use serde_json::{json, Value};

use super::*;

const TOOL: &str = "edit_file";
const SIBLING: &str = "apply_patch";

fn scratch(tag: &str) -> String {
    let dir = std::env::temp_dir().join(format!(
        "{}_{tag}_{}",
        env!("CARGO_PKG_NAME"),
        std::process::id()
    ));
    drop(std::fs::remove_dir_all(&dir));
    std::fs::create_dir_all(&dir).unwrap();
    dir.to_str().unwrap().to_owned()
}

/// Args as the host sends them: the model's arguments plus the injected
/// `_ctx` naming the cwd and the writable scope.
fn with_ctx(mut args: Value, cwd: &str, writable_roots: &[&str]) -> String {
    args["_ctx"] = json!({ "cwd": cwd, "writable_roots": writable_roots });
    args.to_string()
}

fn read(dir: &str, name: &str) -> String {
    std::fs::read_to_string(format!("{dir}/{name}")).unwrap()
}

#[test]
fn replace_semantics_and_wording() {
    let e = replace("a\nb\nc\n", "b", "B", false).unwrap();
    assert_eq!((e.content.as_str(), e.first_at), ("a\nB\nc\n", 2));
    assert_eq!(
        replace("a\n", "z", "y", false).unwrap_err(),
        "String to replace not found in file.\nString: z"
    );
    assert_eq!(
        replace("x\ny\nx\n", "x", "w", false).unwrap_err(),
        "Found 2 matches of the string to replace, but replace_all is false. To replace all occurrences, set replace_all to true. To replace only one occurrence, please provide more context to uniquely identify the instance.\nString: x"
    );
    assert_eq!(
        replace("x\ny\nx\n", "x", "w", true).unwrap().content,
        "w\ny\nw\n"
    );
    // Straight quotes find curly ones; new_string inherits the file's style.
    let file = "say \u{201C}hi\u{201D}\n";
    let e = replace(file, "say \"hi\"", "say \"yo\"", false).unwrap();
    assert_eq!(e.content, "say \u{201C}yo\u{201D}\n");
}

#[test]
fn edit_file_reports_the_snippet_and_validates() {
    let dir = scratch("edit");
    std::fs::write(format!("{dir}/f.py"), "a\nb\nc\n").unwrap();
    let out = run(&with_ctx(
        json!({"file_path": "f.py", "old_string": "b", "new_string": "B"}),
        &dir,
        &[&dir],
    ))
    .unwrap();
    assert_eq!(
        out,
        "The file f.py has been updated. Here's the result of running `cat -n` on a snippet of the edited file:\n     1\ta\n     2\tB\n     3\tc\n     4\t"
    );
    assert_eq!(read(&dir, "f.py"), "a\nB\nc\n");

    let err = run(&with_ctx(
        json!({"file_path": "f.py", "old_string": "x", "new_string": "x"}),
        &dir,
        &[&dir],
    ))
    .unwrap_err();
    assert_eq!(
        err,
        "No changes to make: old_string and new_string are exactly the same."
    );
    let err = run(&with_ctx(
        json!({"file_path": "ghost.txt", "old_string": "x", "new_string": "y"}),
        &dir,
        &[&dir],
    ))
    .unwrap_err();
    assert_eq!(err, "File does not exist.");
    let err = run(&with_ctx(
        json!({"file_path": "f.py", "old_string": "", "new_string": "y"}),
        &dir,
        &[&dir],
    ))
    .unwrap_err();
    assert_eq!(err, "Cannot create new file - file already exists.");
    // An empty old_string on a missing path creates the file.
    let out = run(&with_ctx(
        json!({"file_path": "new/n.txt", "old_string": "", "new_string": "made\n"}),
        &dir,
        &[&dir],
    ))
    .unwrap();
    assert!(out.contains("has been updated"), "{out}");
    assert_eq!(read(&dir, "new/n.txt"), "made\n");
}

#[test]
fn atomic_write_leaves_no_temp_debris() {
    let dir = scratch("atomic");
    std::fs::write(format!("{dir}/f.txt"), "x\n").unwrap();
    run(&with_ctx(
        json!({"file_path": "f.txt", "old_string": "x", "new_string": "y"}),
        &dir,
        &[&dir],
    ))
    .unwrap();
    let names: Vec<String> = std::fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    assert_eq!(names, vec!["f.txt"], "temp debris: {names:?}");
}

#[test]
fn snippet_numbers_like_cat_n() {
    assert_eq!(number_lines("a\nb", 12), "    12\ta\n    13\tb");
}

#[test]
fn out_of_scope_and_protected_writes_are_denied_with_the_policy_wording() {
    let ws = scratch("scope_ws");
    let outside = scratch("scope_out");
    std::fs::write(format!("{outside}/o.txt"), "x\n").unwrap();
    let err = run(&with_ctx(
        json!({"file_path": format!("{outside}/o.txt"), "old_string": "x", "new_string": "y"}),
        &ws,
        &[&ws],
    ))
    .unwrap_err();
    assert_eq!(
        err,
        format!("denied: writing {outside}/o.txt is not allowed by the policy")
    );
    std::fs::create_dir_all(format!("{ws}/.git/hooks")).unwrap();
    let err = run(&with_ctx(
        json!({"file_path": ".git/hooks/pre-commit", "old_string": "", "new_string": "#!/bin/sh\n"}),
        &ws,
        &[&ws],
    ))
    .unwrap_err();
    assert!(err.starts_with("denied: writing "), "{err}");
    // A writable root of `/` is full access: the outside edit goes through.
    let ok = run(&with_ctx(
        json!({"file_path": format!("{outside}/o.txt"), "old_string": "x", "new_string": "y"}),
        &ws,
        &["/"],
    ))
    .unwrap();
    assert!(ok.starts_with(&format!("The file {outside}/o.txt has been updated. ")));
    assert_eq!(read(&outside, "o.txt"), "y\n");
}

/// Failures carry `exit_code: 1` and an `error: `-prefixed output.
#[test]
fn invoke_envelope_matches_the_native_error_convention() {
    let dir = scratch("envelope");
    std::fs::write(format!("{dir}/a.txt"), "x\n").unwrap();
    let raw = <Component as Guest>::invoke(
        "edit_file".into(),
        with_ctx(
            json!({"file_path": "a.txt", "old_string": "zz", "new_string": "y"}),
            &dir,
            &[&dir],
        ),
    );
    let v: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(v["exit_code"], 1);
    assert_eq!(
        v["output"],
        "error: String to replace not found in file.\nString: zz"
    );
}

/// The description opens with this module's own choosing-a-tool block. It
/// never names the sibling dialect — the two ship as separate modules so a
/// deployment can enable exactly one — and speaks of "another in-place
/// editing tool" instead, which is true in every configuration.
#[test]
fn manifest_description_is_self_contained() {
    let manifest: toml::Value = toml::from_str(include_str!("../manifest.toml")).unwrap();
    // The settings row shows this, not the raw module id.
    assert_eq!(manifest["display_name"].as_str(), Some("Edit File"));
    let tools = manifest["tools"].as_array().unwrap();
    assert_eq!(tools.len(), 1);
    let tool = &tools[0];
    assert_eq!(tool["name"].as_str(), Some(TOOL));
    let d = tool["description"].as_str().unwrap();
    assert!(
        d.starts_with(&format!("Choosing among the file tools: use `{TOOL}`")),
        "{d}"
    );
    assert!(d.contains(
        "If another in-place editing tool is offered beside this one, they are equivalent — use whichever you prefer."
    ));
    assert!(d.contains("normally does not require a registered `read_file` call."));
    assert!(
        !d.contains(&format!("`{SIBLING}`")),
        "must not name the sibling dialect"
    );
}
