//! Scoped filesystem support for tool modules: the host-injected
//! session context, the write scope it encodes, and the atomic file
//! operations both dialects lower into.
//!
//! Confinement is the host's mounts — cap-std path resolution cannot escape
//! a preopen — so what lives here is the part mounts cannot express: naming
//! an out-of-scope target as *denied* (inside a sandbox it would surface as
//! not-found, which a middleware checking for the file would mistake for
//! absence), and keeping the protected write subpaths unwritable in
//! workspace mode.

use serde_json::Value;

/// Tool plugin API string every response must carry.
pub const PLUGIN_API: &str = "sakanacode.tool.v0";

/// Workspace subpaths that stay unwritable in workspace mode: they execute
/// implicitly later, outside the sandbox (git runs hooks on the next commit;
/// cargo honors `rustc-wrapper`), so writing them is a delayed escape.
/// Mirrors the host policy's list.
const PROTECTED_WRITE_SUBPATHS: &[&str] = &[
    ".git/hooks",
    ".git/config",
    ".git/commondir",
    ".cargo/config",
    ".cargo/config.toml",
    ".sakana",
    ".agents/skills",
];

/// The invoke envelope: successes carry `exit_code: 0`, failures carry
/// `exit_code: 1` and an `error: `-prefixed output — byte-identical to how
/// the native builtins surfaced them.
///
/// TODO: This fn does not fit well in this module. Consider moving out.
pub fn respond(result: Result<String, String>) -> String {
    let (output, exit_code) = match result {
        Ok(output) => (output, 0),
        Err(message) => (format!("error: {message}"), 1),
    };
    serde_json::json!({
        "plugin_api": PLUGIN_API,
        "output": output,
        "exit_code": exit_code,
    })
    .to_string()
}

/// The host-injected `_ctx` argument. Absent (an old host, or a call outside
/// the embedded path) means no writable scope: every write is refused with
/// the policy wording, which is the safe failure.
pub struct Ctx {
    cwd: String,
    writable_roots: Vec<String>,
}

impl Ctx {
    pub fn from_args(args: &Value) -> Self {
        let ctx = &args["_ctx"];
        Self {
            cwd: ctx["cwd"].as_str().unwrap_or("/").to_owned(),
            writable_roots: ctx["writable_roots"]
                .as_array()
                .map(|roots| {
                    roots
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_owned)
                        .collect()
                })
                .unwrap_or_default(),
        }
    }

    #[doc(hidden)]
    pub fn for_tests(cwd: &str, writable_roots: &[&str]) -> Self {
        Self {
            cwd: cwd.to_owned(),
            writable_roots: writable_roots.iter().map(|r| (*r).to_owned()).collect(),
        }
    }

    /// Resolve a model-supplied path against the session cwd. See [`resolve`].
    pub fn resolve(&self, path: &str) -> String {
        resolve(&self.cwd, path)
    }

    /// Whether the policy the mounts encode allows writing `path`. Mirrors
    /// the native `Policy::check_write`: inside the writable scope, minus the
    /// protected subpaths when the scope is a workspace (a root of `/` means
    /// full access, where nothing is protected — parity with native).
    /// `path` must already be symlink-resolved (see [`check_write_scope`]);
    /// the roots are resolved here so both sides compare like with like — a
    /// workspace under a symlinked ancestor (macOS `/var` → `/private/var`)
    /// must still contain its own resolved files.
    pub fn may_write(&self, path: &str) -> bool {
        let full_access = self.writable_roots.iter().any(|root| root == "/");
        if full_access {
            return true;
        }
        let roots: Vec<String> = self
            .writable_roots
            .iter()
            .filter_map(|root| resolve_symlinks(root))
            .collect();
        let in_scope = roots.iter().any(|root| within(path, root));
        in_scope && !within_protected_subpath(path, &roots)
    }

    /// The policy denial, worded exactly as the native tools worded it.
    pub fn deny_write(&self, path: &str) -> String {
        format!("denied: writing {path} is not allowed by the policy")
    }
}

fn within(path: &str, root: &str) -> bool {
    let root = root.trim_end_matches('/');
    path == root || path.starts_with(&format!("{root}/"))
}

/// `path` with what a case-insensitive volume ignores in a name removed.
///
/// macOS volumes fold case by default and HFS+ also skips a handful of
/// invisible characters, so `.GIT/hooks/pre-commit` and `.git/hooks/pre-commit`
/// are one file. Upper then lower also folds `ſ`, the Kelvin sign and ligatures
/// such as `ﬁ`. A volume that keeps such spellings apart refuses `.Cargo`
/// although it is not `.cargo` there: the accepted cost of deciding without
/// asking the volume.
fn folded(path: &str) -> String {
    let skipped_by_hfs = |c| {
        matches!(
            c,
            '\u{200c}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{206a}'..='\u{206f}' | '\u{feff}'
        )
    };
    path.to_uppercase()
        .to_lowercase()
        .replace(skipped_by_hfs, "")
}

fn within_protected_subpath(path: &str, roots: &[String]) -> bool {
    // The deny list is compared folded, the scope is not: a module must not
    // reach `.GIT/hooks` on a volume where that is `.git/hooks`, while a path
    // that differs only in case must still stay inside the scope it names.
    let path = folded(path);
    roots.iter().any(|root| {
        let root = root.trim_end_matches('/');
        PROTECTED_WRITE_SUBPATHS
            .iter()
            .any(|sub| within(&path, &folded(&format!("{root}/{sub}"))))
            || gitdir_protected_subpaths(root)
                .iter()
                .any(|p| within(&path, &folded(p)))
    })
}

/// Resolve `path` against `cwd`, lexically normalized so one file is one key
/// however it was spelled: `.`, `..` and repeated separators are folded,
/// symlinks are not followed, and whitespace is kept.
///
/// `cwd` is the host's working directory as the host spelled it, and that
/// spelling picks the path syntax, since a module is a WASI guest whatever
/// the host is: a drive letter or `\\` opens a Windows cwd, anything else is
/// Unix. Under a Windows cwd both separators are accepted, the result uses
/// `/`, and a drive, UNC (`//server/share`) or verbatim (`//?/C:`) root
/// survives `..`.
///
/// A result is a path, not a cwd: `//server/share` given as `cwd` is Unix.
/// To resolve under a resolved directory, join onto it in `path`.
pub fn resolve(cwd: &str, path: &str) -> String {
    let windows = is_windows_path(cwd);
    let separators = |path: &str| {
        if windows {
            windows_slashes(path)
        } else {
            path.to_owned()
        }
    };
    let root_len = |path: &str| {
        if windows {
            windows_root_len(path)
        } else {
            usize::from(path.starts_with('/'))
        }
    };
    let (cwd, path) = (separators(cwd), separators(path));
    let joined = if windows && path.starts_with('/') && !path.starts_with("//") {
        // A rooted Windows path without a prefix stays on the cwd's drive or share.
        format!("{}{path}", &cwd[..root_len(&cwd)])
    } else if root_len(&path) > 0 {
        path
    } else {
        format!("{}/{path}", cwd.trim_end_matches('/'))
    };
    let (root, tail) = joined.split_at(root_len(&joined));
    let mut segments: Vec<&str> = Vec::new();
    for segment in tail.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop();
            }
            segment => segments.push(segment),
        }
    }
    format!("{}/{}", root.trim_end_matches('/'), segments.join("/"))
}

/// Whether `path` uses a Windows drive or UNC prefix.
fn is_windows_path(path: &str) -> bool {
    path.starts_with(r"\\")
        || (path.as_bytes().get(1) == Some(&b':') && path.as_bytes()[0].is_ascii_alphabetic())
}

/// A Windows path with `/` separators and separator runs collapsed, except
/// exactly two opening a UNC path. A root is then a fixed number of components.
fn windows_slashes(path: &str) -> String {
    let path = path.replace('\\', "/");
    let leading = path.len() - path.trim_start_matches('/').len();
    let unc = leading == 2 && path.len() > 2;
    let mut slashed = String::with_capacity(path.len());
    for (index, c) in path.char_indices() {
        if c == '/' && slashed.ends_with('/') && !(unc && index == 1) {
            continue;
        }
        slashed.push(c);
    }
    slashed
}

/// Byte length of the non-poppable root prefix in a `/`-normalized Windows path.
fn windows_root_len(path: &str) -> usize {
    if path.starts_with("//") {
        let separator = if path.starts_with("//?/UNC/") { 5 } else { 3 };
        path.match_indices('/')
            .nth(separator)
            .map_or(path.len(), |(index, _)| index)
    } else if path.as_bytes().get(1) == Some(&b':') && path.as_bytes()[0].is_ascii_alphabetic() {
        2
    } else {
        usize::from(path.starts_with('/'))
    }
}

/// The path the filesystem will actually act on: every existing component's
/// symlinks resolved, missing tail components carried through lexically.
///
/// The scope and protected-path checks must run on this, not on the spelled
/// path: the workspace mount grants write access to the whole tree, so a
/// symlinked parent (`hooks-alias -> .git/hooks`) would otherwise smuggle a
/// write past the protected-subpath rule. Escapes *outside* the mounts are
/// still the host's job — cap-std refuses them at open time — this closes the
/// intra-mount dodge.
///
/// A symlink target's components go back onto the walk queue, so a *chain*
/// (`hooks-alias -> git-alias/hooks`, `git-alias -> .git`) resolves every
/// intermediate link too. Resolution is capped like the OS caps ELOOP; past
/// the cap it returns `None` and the caller denies — an unresolvable path
/// must fail closed, not slip through half-resolved.
fn resolve_symlinks(path: &str) -> Option<String> {
    const MAX_HOPS: usize = 40;
    let mut hops = 0;
    // Tool paths already use slashes, including UNC paths returned by resolve.
    let windows = is_windows_path(path) || path.starts_with("//");
    let separators = |path: &str| {
        if windows {
            path.replace('\\', "/")
        } else {
            path.to_owned()
        }
    };
    let root_len = |path: &str| {
        if windows {
            windows_root_len(path)
        } else {
            usize::from(path.starts_with('/'))
        }
    };
    let path = separators(path);
    let (prefix, tail) = path.split_at(root_len(&path));
    let mut root = prefix.trim_end_matches('/').to_owned();
    let mut resolved = root.clone();
    let mut queue: std::collections::VecDeque<String> = tail
        .split('/')
        .filter(|c| !c.is_empty() && *c != ".")
        .map(str::to_owned)
        .collect();
    while let Some(component) = queue.pop_front() {
        if component == ".." {
            if let Some(cut) = resolved.rfind('/') {
                resolved.truncate(cut.max(root.len()));
            }
            continue;
        }
        let candidate = format!("{resolved}/{component}");
        let is_symlink = std::fs::symlink_metadata(&candidate)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false);
        if is_symlink {
            hops += 1;
            if hops > MAX_HOPS {
                return None;
            }
            let target = std::fs::read_link(&candidate).ok()?;
            let target = separators(target.to_str()?);
            let (prefix, tail) = target.split_at(root_len(&target));
            if !prefix.is_empty() {
                // A rooted Windows target (\path) keeps the current drive/share;
                // a drive-qualified or UNC target supplies its own root.
                if !windows || prefix != "/" {
                    root = prefix.trim_end_matches('/').to_owned();
                }
                resolved.clone_from(&root);
            }
            for piece in tail.split('/').filter(|c| !c.is_empty() && *c != ".").rev() {
                queue.push_front(piece.to_owned());
            }
            continue;
        }
        resolved = candidate;
    }
    if resolved == root {
        Some(format!("{root}/"))
    } else {
        Some(resolved)
    }
}

/// A workspace root that is itself `.git`-shaped protects its own hooks and
/// config, like the host policy does. The component is compared folded, so a
/// worktree root spelled `.GIT` still gets its traps.
fn gitdir_protected_subpaths(root: &str) -> Vec<String> {
    if !root.split('/').any(|c| folded(c) == ".git") {
        return Vec::new();
    }
    ["hooks", "config", "config.worktree", "commondir"]
        .iter()
        .map(|sub| format!("{root}/{sub}"))
        .collect()
}

// ---------------------------------------------------------------------------
// Atomic file operations
// ---------------------------------------------------------------------------

/// One materialised file change: the full contents a path ends up with (or
/// its removal). The dialects lower into this; nothing else touches disk.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FileOp {
    Write {
        path: String,
        content: String,
    },
    Delete {
        path: String,
    },
    Move {
        from: String,
        to: String,
        content: String,
    },
}

impl FileOp {
    fn touched(&self) -> Vec<&str> {
        match self {
            Self::Write { path, .. } | Self::Delete { path } => vec![path],
            Self::Move { from, to, .. } => vec![from, to],
        }
    }

    /// Each touched path with the directory entry the host acts on: a write
    /// follows every symlink, a removal unlinks the leaf itself.
    fn landings(&self) -> Vec<(&str, String)> {
        let written = |path| (path, entry_identity(path, true));
        let removed = |path| (path, entry_identity(path, false));
        match self {
            Self::Write { path, .. } => vec![written(path)],
            Self::Delete { path } => vec![removed(path)],
            Self::Move { from, to, .. } => vec![written(to), removed(from)],
        }
    }
}

/// A relative path taken from the current directory, as a direct write would
/// take it: the resolver needs a root. Module paths arrive rooted.
fn rooted(path: &str) -> String {
    if path.starts_with('/') || is_windows_path(path) {
        return path.to_owned();
    }
    match std::env::current_dir() {
        Ok(cwd) => resolve(&cwd.to_string_lossy(), path),
        Err(_) => path.to_owned(),
    }
}

fn removal_target(path: &str) -> Option<String> {
    let (parent, leaf) = path.rsplit_once('/')?;
    let parent = resolve_symlinks(parent)?;
    Some(format!("{}/{leaf}", parent.trim_end_matches('/')))
}

/// Check every path the ops touch against the writable scope, before
/// anything is written, so a denied path leaves the workspace untouched.
///
/// The check runs on the symlink-resolved path — what the filesystem will
/// actually act on — while the denial names the path as spelled, which is
/// what the model can correct.
pub fn check_write_scope(ctx: &Ctx, ops: &[FileOp]) -> Result<(), String> {
    for op in ops {
        for path in op.touched() {
            let allowed = resolve_symlinks(path).is_some_and(|effective| ctx.may_write(&effective));
            if !allowed {
                return Err(ctx.deny_write(path));
            }
        }
    }
    Ok(())
}

/// The host's `replace-file` and `remove-file` imports, registered once by
/// each component at its entry point. Writes go through the host because
/// WASI preview 1 has no chmod: only the host can replace a file atomically
/// *and* keep its permissions. Removals go through it so the session policy
/// is the second check on every destructive operation, not just writes.
/// Unset (native tests), local equivalents stand in.
type ReplaceFile = fn(&str, &str) -> Result<(), String>;
type RemoveFile = fn(&str) -> Result<(), String>;

static HOST_REPLACE_FILE: std::sync::OnceLock<ReplaceFile> = std::sync::OnceLock::new();
static HOST_REMOVE_FILE: std::sync::OnceLock<RemoveFile> = std::sync::OnceLock::new();

/// Register the host's `replace-file`. Idempotent; first registration wins.
pub fn set_host_replace_file(f: ReplaceFile) {
    let _ = HOST_REPLACE_FILE.set(f);
}

/// Register the host's `remove-file`. Idempotent; first registration wins.
pub fn set_host_remove_file(f: RemoveFile) {
    let _ = HOST_REMOVE_FILE.set(f);
}

/// Apply the ops in order. Writes create missing parent directories.
///
/// Ops that act on one directory entry are refused before any runs. A move
/// onto another name of its own source (a symlink to it, another case of its
/// name on a volume that folds case) would write the file, then remove it,
/// and of two new files whose names the volume takes for one, the first
/// would be lost.
pub fn apply_ops(ops: &[FileOp]) -> Result<(), String> {
    let mut landed: Vec<(&str, String)> = Vec::new();
    for (path, landing) in ops.iter().flat_map(FileOp::landings) {
        if let Some((earlier, _)) = landed.iter().find(|(_, other)| *other == landing) {
            return Err(format!(
                "multiple operations target {earlier} (also given as {path})"
            ));
        }
        landed.push((path, landing));
    }
    for op in ops {
        match op {
            FileOp::Write { path, content } => write_file(path, content)?,
            FileOp::Delete { path } => remove_file(path)?,
            FileOp::Move { from, to, content } => {
                write_file(to, content)?;
                remove_file(from)?;
            }
        }
    }
    Ok(())
}

/// Write `content` to `path` through the host's atomic, permission-
/// preserving `replace-file` (parents created, temp-and-rename, existing
/// mode carried over). Without a registered host (native tests) a local
/// equivalent stands in, so the tests exercise the same guarantees.
fn write_file(path: &str, content: &str) -> Result<(), String> {
    match HOST_REPLACE_FILE.get() {
        Some(replace_file) => replace_file(path, content),
        None => local_replace_file(path, content),
    }
}

/// Remove `path` through the host's policy-checked `remove-file`, or the
/// local equivalent when no host is registered (native tests).
fn remove_file(path: &str) -> Result<(), String> {
    match HOST_REMOVE_FILE.get() {
        Some(remove_file) => remove_file(path),
        None => local_remove_file(path),
    }
}

/// What tells the directory entry at `path` from any other. With
/// `follow_link` it is the entry a write would replace, without it the one a
/// removal would unlink. The only name of a file goes by the file, any other
/// entry by the nearest directory that exists and the names below it as a
/// case-insensitive volume compares names (one canonical form, one case,
/// without what HFS+ skips).
fn entry_identity(path: &str, follow_link: bool) -> String {
    let rooted = rooted(path);
    let resolved = if follow_link {
        resolve_symlinks(&rooted)
    } else {
        removal_target(&rooted)
    };
    let Some(entry) = resolved else {
        return path.to_owned();
    };
    let entry = std::path::Path::new(&entry);
    // A write replaces one name and leaves a file's other names alone.
    let has_other_names = file_identity(entry).is_some_and(|(_, shared)| shared);
    let mut existing = entry.ancestors().filter_map(|above| {
        let (file, _) = file_identity(above)?;
        Some((file, entry.strip_prefix(above).ok()?))
    });
    let (file, names) = existing
        .nth(usize::from(has_other_names))
        .unwrap_or((String::new(), entry));

    let decomposed = icu_normalizer::DecomposingNormalizerBorrowed::new_nfd();
    let skipped_by_hfs = |c| {
        matches!(
            c,
            '\u{200c}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{206a}'..='\u{206f}' | '\u{feff}'
        )
    };
    let names = names.to_string_lossy();
    let names = decomposed.normalize(&names).to_lowercase();
    let names = names.to_uppercase().to_lowercase();
    format!("{file}/{}", names.replace(skipped_by_hfs, ""))
}

/// The device and inode of the file at `path`, of a link itself and not of
/// its target, and whether the file has other names. In a module both come
/// through WASI, where the inode is the host's hash of the real pair.
fn file_identity(path: &std::path::Path) -> Option<(String, bool)> {
    let stat = rustix::fs::lstat(path).ok()?;
    Some((
        format!("{}:{}", stat.st_dev, stat.st_ino),
        stat.st_nlink > 1,
    ))
}

/// Native stand-in for the host's `remove-file`, with its error wording.
fn local_remove_file(path: &str) -> Result<(), String> {
    std::fs::remove_file(path).map_err(|e| format!("Failed to delete file {path}: {e}"))
}

/// Native stand-in for the host's `replace-file`: same guarantees, used by
/// the crates' own test suites which run outside the sandbox.
fn local_replace_file(path: &str, content: &str) -> Result<(), String> {
    // Like the host, write at the symlink-resolved path so a link survives.
    let target = resolve_symlinks(&rooted(path))
        .ok_or_else(|| format!("cannot write {path}: its symbolic links do not resolve"))?;
    if let Some(cut) = target.rfind('/') {
        let parent = &target[..cut];
        if !parent.is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create parent directories for {path}: {e}"))?;
        }
    }
    let permissions = std::fs::metadata(&target)
        .ok()
        .map(|meta| meta.permissions());
    let tmp = temp_sibling(&target);
    let write = || -> std::io::Result<()> {
        std::fs::write(&tmp, content)?;
        if let Some(permissions) = permissions {
            std::fs::set_permissions(&tmp, permissions)?;
        }
        std::fs::rename(&tmp, &target)
    };
    if let Err(e) = write() {
        drop(std::fs::remove_file(&tmp));
        return Err(format!("Failed to write file {path}: {e}"));
    }
    Ok(())
}

fn temp_sibling(path: &str) -> String {
    let (dir, name) = match path.rfind('/') {
        Some(cut) => (&path[..cut], &path[cut + 1..]),
        None => ("", path),
    };
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.subsec_nanos());
    format!("{dir}/.{name}.sakana-{nonce:x}.tmp")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(tag: &str) -> String {
        let dir = std::env::temp_dir().join(format!("fs_common_{tag}_{}", std::process::id()));
        drop(std::fs::remove_dir_all(&dir));
        std::fs::create_dir_all(&dir).unwrap();
        dir.to_str().unwrap().to_owned()
    }

    #[test]
    fn respond_matches_the_native_error_convention() {
        let ok: Value = serde_json::from_str(&respond(Ok("done".into()))).unwrap();
        assert_eq!(ok["plugin_api"], PLUGIN_API);
        assert_eq!(ok["exit_code"], 0);
        assert_eq!(ok["output"], "done");
        let err: Value =
            serde_json::from_str(&respond(Err("File does not exist.".into()))).unwrap();
        assert_eq!(err["exit_code"], 1);
        assert_eq!(err["output"], "error: File does not exist.");
    }

    #[test]
    fn resolve_normalizes_against_cwd() {
        let ctx = Ctx::for_tests("/work", &["/work"]);
        assert_eq!(ctx.resolve("src/lib.rs"), "/work/src/lib.rs");
        assert_eq!(ctx.resolve("./a/../b.txt"), "/work/b.txt");
        assert_eq!(ctx.resolve("/etc/hosts"), "/etc/hosts");
        assert_eq!(resolve("/work/", "./src/../lib.rs"), "/work/lib.rs");
        assert_eq!(resolve("/work", "../../etc/hosts"), "/etc/hosts");
        // Whitespace is part of the name.
        assert_eq!(resolve("/work", " notes "), "/work/ notes ");
        // A cwd that starts with `/` is Unix, whatever follows the slash.
        assert_eq!(resolve("//tmp/work", "../notes"), "/tmp/notes");
        assert_eq!(resolve("///tmp/work", "../notes"), "/tmp/notes");
        assert_eq!(resolve(r"/\logs/work", "../notes"), r"/\logs/notes");
    }

    /// Under a Unix cwd a backslash or a colon is an ordinary filename character.
    #[test]
    fn resolve_keeps_unix_backslashes() {
        assert_eq!(resolve("/work", r"src\lib.rs"), r"/work/src\lib.rs");
        assert_eq!(resolve("/work", r"C:\file.txt"), r"/work/C:\file.txt");
        assert_eq!(resolve("/work", r"\\server\share"), r"/work/\\server\share");
    }

    /// The cwd picks the syntax, so Windows paths resolve the same in a WASI guest.
    #[test]
    fn resolve_handles_windows_drive_paths() {
        for (cwd, path, expected) in [
            (r"C:\work", r"src\lib.rs", "C:/work/src/lib.rs"),
            (r"C:\work\", r".\src\..\lib.rs", "C:/work/lib.rs"),
            ("C:/work", r"src\nested/../lib.rs", "C:/work/src/lib.rs"),
            (r"C:\work", r"C:\other\file.txt", "C:/other/file.txt"),
            (r"C:\work", "D:/other/file.txt", "D:/other/file.txt"),
            (r"C:\work", r"\other\file.txt", "C:/other/file.txt"),
            (r"C:\work", "/other/file.txt", "C:/other/file.txt"),
            (r"C:\work", r"..\..\..\file.txt", "C:/file.txt"),
            (r"C:\", r".\file.txt", "C:/file.txt"),
            (r"C:\work", r"..\..", "C:/"),
            (r"C:\work", "///other/file.txt", "C:/other/file.txt"),
            (
                r"C:\利用者\作業",
                r"資料\メモ.txt",
                "C:/利用者/作業/資料/メモ.txt",
            ),
        ] {
            assert_eq!(resolve(cwd, path), expected, "cwd={cwd}, path={path}");
        }
    }

    /// A UNC root is the server and the share: joins and `..` leave both in
    /// place, whichever separator spelled the path.
    #[test]
    fn resolve_preserves_unc_roots() {
        for (cwd, path, expected) in [
            (
                r"\\server\share\work",
                r"src\lib.rs",
                "//server/share/work/src/lib.rs",
            ),
            (
                r"\\server\share\work",
                r"..\..\..\file.txt",
                "//server/share/file.txt",
            ),
            (
                r"\\server\share\work",
                r"\file.txt",
                "//server/share/file.txt",
            ),
            (
                r"\\server\share\work",
                "/file.txt",
                "//server/share/file.txt",
            ),
            (
                r"C:\work",
                r"\\server\share\file.txt",
                "//server/share/file.txt",
            ),
            (
                r"C:\work",
                "//server/share/file.txt",
                "//server/share/file.txt",
            ),
            (
                r"C:\work",
                r"\\server\share\work\..\..\b.txt",
                "//server/share/b.txt",
            ),
            // A doubled separator does not move the share out of the root.
            (
                "C:/work",
                "//server//share/work/../../file.txt",
                "//server/share/file.txt",
            ),
            (
                r"\\server\\share\work",
                r"..\..\file.txt",
                "//server/share/file.txt",
            ),
        ] {
            assert_eq!(resolve(cwd, path), expected, "cwd={cwd}, path={path}");
        }
    }

    /// Verbatim roots (`\\?\C:`, `\\?\UNC\server\share`) are kept whole too.
    #[test]
    fn resolve_preserves_verbatim_roots() {
        for (cwd, path, expected) in [
            (r"\\?\C:\work", r"src\lib.rs", "//?/C:/work/src/lib.rs"),
            (r"\\?\C:\work", r"..\..\file.txt", "//?/C:/file.txt"),
            (
                r"\\?\UNC\server\share\work",
                r"..\..\..\file.txt",
                "//?/UNC/server/share/file.txt",
            ),
            (
                r"\\?\UNC\server\share\work",
                r"\file.txt",
                "//?/UNC/server/share/file.txt",
            ),
            (
                "C:/work",
                "//?//UNC//server//share/work/../../file.txt",
                "//?/UNC/server/share/file.txt",
            ),
        ] {
            assert_eq!(resolve(cwd, path), expected, "cwd={cwd}, path={path}");
        }
    }

    /// A resolved directory goes back in as `path`, under the host's cwd.
    #[test]
    fn resolve_joins_onto_a_resolved_directory() {
        for cwd in [
            "/work",
            r"C:\work",
            r"\\server\share",
            r"\\?\C:\work",
            r"\\?\UNC\server\share\work",
        ] {
            let dir = resolve(cwd, "sub");
            for path in ["lib.rs", "../x", "./a/../b", " n "] {
                assert_eq!(
                    resolve(cwd, &format!("{dir}/{path}")),
                    resolve(cwd, &format!("sub/{path}")),
                    "cwd={cwd}, path={path}"
                );
            }
        }
        assert_eq!(
            resolve(r"\\server\share", "//server/share/sub/../lib.rs"),
            "//server/share/lib.rs"
        );
    }

    /// Preserve native and WASI spellings of Windows roots without following `..` above them.
    #[test]
    fn resolve_symlinks_preserves_windows_roots() {
        for (path, expected) in [
            (r"C:\", "C:/"),
            (
                r"C:\__sakana_missing__\dir\..\file.txt",
                "C:/__sakana_missing__/file.txt",
            ),
            (
                "C:/__sakana_missing__/dir/../file.txt",
                "C:/__sakana_missing__/file.txt",
            ),
            ("D:/../../file.txt", "D:/file.txt"),
            (r"\\server\share\..\..", "//server/share/"),
            ("//server/share/../..", "//server/share/"),
            (r"\\?\C:\..\..", "//?/C:/"),
            ("//?/C:/../..", "//?/C:/"),
            (r"\\?\UNC\server\share\..\..", "//?/UNC/server/share/"),
            ("//?/UNC/server/share/../..", "//?/UNC/server/share/"),
        ] {
            assert_eq!(resolve_symlinks(path).as_deref(), Some(expected), "{path}");
        }
    }

    /// Compare native Windows roots with normalized tool paths without weakening protected paths.
    #[test]
    fn windows_scope_checks_use_resolved_paths() {
        let ctx = Ctx::for_tests(r"C:\__sakana_missing__", &[r"C:\__sakana_missing__"]);
        for (path, allowed) in [
            (r"src\main.rs", true),
            (r".git\config", false),
            (r".cargo\config.toml", false),
            (r".sakana\config.toml", false),
            (r"C:\__sakana_missing__-other\file.txt", false),
            (r"D:\file.txt", false),
        ] {
            let op = FileOp::Write {
                path: ctx.resolve(path),
                content: String::new(),
            };
            assert_eq!(check_write_scope(&ctx, &[op]).is_ok(), allowed, "{path}");
        }
    }

    /// Resolve link targets before applying parent components, including a non-existent tail.
    #[cfg(unix)]
    #[test]
    fn resolve_symlinks_follows_links_before_parents() {
        let dir = scratch("resolve_links");
        let root = std::fs::canonicalize(&dir).unwrap();
        std::fs::create_dir_all(root.join("real/nested")).unwrap();
        std::os::unix::fs::symlink("real/nested", root.join("relative")).unwrap();
        std::os::unix::fs::symlink(root.join("relative"), root.join("absolute")).unwrap();
        for link in ["relative", "absolute"] {
            assert_eq!(
                resolve_symlinks(&format!("{dir}/{link}/../missing/file.txt")),
                Some(format!("{}/real/missing/file.txt", root.display()))
            );
        }
        std::os::unix::fs::symlink("missing/target", root.join("dangling")).unwrap();
        assert_eq!(
            resolve_symlinks(&format!("{dir}/dangling/file.txt")),
            Some(format!("{}/missing/target/file.txt", root.display()))
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Bound both cyclic and non-cyclic link chains.
    #[cfg(unix)]
    #[test]
    fn resolve_symlinks_enforces_hop_limit() {
        let dir = scratch("resolve_hops");
        let root = std::fs::canonicalize(&dir).unwrap();
        std::os::unix::fs::symlink("loop", root.join("loop")).unwrap();
        assert_eq!(resolve_symlinks(&format!("{dir}/loop")), None);
        for hop in 0..=40 {
            std::os::unix::fs::symlink(
                format!("link-{}", hop + 1),
                root.join(format!("link-{hop}")),
            )
            .unwrap();
        }
        assert_eq!(
            resolve_symlinks(&format!("{}/link-0", root.display())),
            None
        );
        assert_eq!(
            resolve_symlinks(&format!("{}/link-1", root.display())),
            Some(format!("{}/link-41", root.display()))
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn scope_denies_outside_and_protected_paths_but_full_access_lifts_both() {
        let ws = Ctx::for_tests("/work", &["/work"]);
        assert!(ws.may_write("/work/src/main.rs"));
        assert!(!ws.may_write("/etc/hosts"));
        assert!(!ws.may_write("/work/.git/hooks/pre-commit"));
        assert!(!ws.may_write("/work/.git/commondir"));
        assert!(!ws.may_write("/work/.cargo/config"));
        assert!(!ws.may_write("/work/.cargo/config.toml"));
        assert!(!ws.may_write("/work/.agents/skills/demo/SKILL.md"));
        assert_eq!(
            ws.deny_write("/etc/hosts"),
            "denied: writing /etc/hosts is not allowed by the policy"
        );
        // A `.git`-shaped root protects its own hooks.
        let gitdir = Ctx::for_tests("/repo/.git", &["/repo/.git"]);
        assert!(!gitdir.may_write("/repo/.git/hooks/pre-commit"));
        assert!(!gitdir.may_write("/repo/.git/commondir"));
        // The root is classified folded too, so a worktree spelled `.GIT`
        // keeps its own hooks rather than falling through to no traps.
        let spelled = Ctx::for_tests("/repo/.GIT", &["/repo/.GIT"]);
        assert!(!spelled.may_write("/repo/.GIT/hooks/pre-commit"));
        assert!(!spelled.may_write("/repo/.git/hooks/pre-commit"));
        assert!(!spelled.may_write("/repo/.GIT/config"));
        // Full access: everything goes, protected paths included.
        let yolo = Ctx::for_tests("/work", &["/"]);
        assert!(yolo.may_write("/etc/hosts"));
        assert!(yolo.may_write("/work/.git/hooks/pre-commit"));
        // No scope at all (read-only, or a missing _ctx): nothing goes.
        let none = Ctx::for_tests("/work", &[]);
        assert!(!none.may_write("/work/a.txt"));
    }

    /// On a case-insensitive volume `.GIT/hooks/pre-commit` is the same file as
    /// `.git/hooks/pre-commit`, so the deny list has to compare folded. The
    /// scope is still compared as written, or a sibling that differs only in
    /// case would become writable on a case-sensitive volume.
    #[test]
    fn protected_paths_are_matched_under_any_spelling() {
        for spelling in [
            ".GIT/hooks/pre-commit",
            ".Git/Hooks/pre-commit",
            ".GIT/config",
        ] {
            let ws = Ctx::for_tests("/work", &["/work"]);
            assert!(
                !ws.may_write(&format!("/work/{spelling}")),
                "{spelling} must stay denied"
            );
        }
        let ws = Ctx::for_tests("/work", &["/work"]);
        assert!(!ws.may_write("/work/.SAKANA/settings.json"));
        // Ordinary case-different names stay writable: only the deny list folds.
        assert!(ws.may_write("/work/SRC/Main.rs"));
        assert!(ws.may_write("/work/.GitHub/workflows/ci.yml"));
    }

    /// A symlinked parent must not smuggle a write past the protected-path
    /// rule: the scope check runs on what the filesystem will act on.
    #[cfg(unix)]
    #[test]
    fn symlinked_parents_cannot_dodge_protected_paths() {
        let ws = scratch("symlink");
        std::fs::create_dir_all(format!("{ws}/.git/hooks")).unwrap();
        std::os::unix::fs::symlink(format!("{ws}/.git/hooks"), format!("{ws}/hooks-alias"))
            .unwrap();
        let ctx = Ctx::for_tests(&ws, &[&ws]);
        let op = FileOp::Write {
            path: format!("{ws}/hooks-alias/pre-commit"),
            content: "#!/bin/sh\n".into(),
        };
        let err = check_write_scope(&ctx, std::slice::from_ref(&op)).unwrap_err();
        assert_eq!(
            err,
            format!("denied: writing {ws}/hooks-alias/pre-commit is not allowed by the policy")
        );
        // A *chain* of links is fully resolved: hooks-alias -> git-alias/hooks
        // and git-alias -> .git must land on .git/hooks.
        std::os::unix::fs::symlink("git-alias/hooks", format!("{ws}/chain-alias")).unwrap();
        std::os::unix::fs::symlink(".git", format!("{ws}/git-alias")).unwrap();
        let op = FileOp::Write {
            path: format!("{ws}/chain-alias/pre-commit"),
            content: String::new(),
        };
        assert!(
            check_write_scope(&ctx, std::slice::from_ref(&op)).is_err(),
            "a chained symlink must not dodge the protected paths"
        );
        // A relative link and a link on a deeper component are caught too.
        std::os::unix::fs::symlink(".git", format!("{ws}/dot-git-alias")).unwrap();
        let op = FileOp::Write {
            path: format!("{ws}/dot-git-alias/config"),
            content: String::new(),
        };
        assert!(check_write_scope(&ctx, std::slice::from_ref(&op)).is_err());
        // An honest write next to the links still goes through.
        let op = FileOp::Write {
            path: format!("{ws}/src/main.rs"),
            content: String::new(),
        };
        assert!(check_write_scope(&ctx, std::slice::from_ref(&op)).is_ok());
    }

    /// Rewriting an existing file keeps its permissions *and* stays atomic:
    /// the replacement goes through the host's `replace-file` (here its
    /// native stand-in), which copies the original mode onto the temp file
    /// before the rename.
    #[cfg(unix)]
    #[test]
    fn rewriting_a_file_keeps_its_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch("perms");
        let path = format!("{dir}/run.sh");
        std::fs::write(&path, "#!/bin/sh\nold\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        apply_ops(&[FileOp::Write {
            path: path.clone(),
            content: "#!/bin/sh\nnew\n".into(),
        }])
        .unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "#!/bin/sh\nnew\n");
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o755, "permissions must survive an in-place rewrite");
    }

    /// A write to a symlink lands on its target and the link survives, as
    /// with the host's `replace-file`; a link out of the scope is denied first.
    #[cfg(unix)]
    #[test]
    fn writes_go_through_symlinks() {
        use std::os::unix::fs::symlink;
        let dir = scratch("through");
        std::fs::create_dir_all(format!("{dir}/sub")).unwrap();
        std::fs::write(format!("{dir}/a.txt"), "old").unwrap();
        symlink("a.txt", format!("{dir}/live")).unwrap();
        symlink("gone.txt", format!("{dir}/dangling")).unwrap();
        symlink("second", format!("{dir}/first")).unwrap();
        symlink(format!("{dir}/sub/c.txt"), format!("{dir}/second")).unwrap();
        let ctx = Ctx::for_tests(&dir, &[&dir]);
        let write = |link: &str| FileOp::Write {
            path: format!("{dir}/{link}"),
            content: "fresh".into(),
        };
        for (link, target) in [
            ("live", "a.txt"),
            ("dangling", "gone.txt"),
            ("first", "sub/c.txt"),
        ] {
            let op = write(link);
            check_write_scope(&ctx, std::slice::from_ref(&op)).unwrap();
            apply_ops(&[op]).unwrap();
            let meta = std::fs::symlink_metadata(format!("{dir}/{link}")).unwrap();
            assert!(meta.file_type().is_symlink(), "{link} must stay a link");
            assert_eq!(
                std::fs::read_to_string(format!("{dir}/{target}")).unwrap(),
                "fresh"
            );
        }

        let outside = scratch("through_outside");
        symlink(format!("{outside}/new.txt"), format!("{dir}/leak")).unwrap();
        symlink("loop-b", format!("{dir}/loop-a")).unwrap();
        symlink("loop-a", format!("{dir}/loop-b")).unwrap();
        for link in ["leak", "loop-a"] {
            let err = check_write_scope(&ctx, &[write(link)]).unwrap_err();
            assert!(err.starts_with("denied: "), "{link}: {err}");
        }
        let err = apply_ops(&[write("loop-a")]).unwrap_err();
        assert!(err.contains("do not resolve"), "{err}");
    }

    /// Two ops that reach one file through a symlink are refused before
    /// either runs; a move away from the link is still a move.
    #[cfg(unix)]
    #[test]
    fn ops_landing_on_one_file_are_refused() {
        let dir = scratch("landing");
        let (file, alias) = (format!("{dir}/a.txt"), format!("{dir}/alias.txt"));
        std::fs::write(&file, "old").unwrap();
        std::os::unix::fs::symlink("a.txt", &alias).unwrap();
        let moved = |from: &String, to: &String| FileOp::Move {
            from: from.clone(),
            to: to.clone(),
            content: "new".into(),
        };
        let add_then_delete = [
            FileOp::Write {
                path: alias.clone(),
                content: "new".into(),
            },
            FileOp::Delete { path: file.clone() },
        ];
        for ops in [&[moved(&file, &alias)][..], &add_then_delete] {
            let err = apply_ops(ops).unwrap_err();
            assert!(err.starts_with("multiple operations target "), "{err}");
            assert_eq!(std::fs::read_to_string(&file).unwrap(), "old");
        }

        apply_ops(&[moved(&alias, &file)]).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        assert!(std::fs::symlink_metadata(&alias).is_err());

        // Another case of the source's name is the source where the volume
        // folds case, and a file of its own where it does not.
        let path = |name: &str| format!("{dir}/{name}");
        std::fs::write(path("Report"), "old").unwrap();
        std::os::unix::fs::symlink("report", path("link")).unwrap();
        let folds_case = std::path::Path::new(&path("report")).exists();
        for to in ["link", "report"] {
            let moved = apply_ops(&[moved(&path("Report"), &path(to))]);
            if folds_case {
                let err = moved.unwrap_err();
                assert!(err.starts_with("multiple operations target "), "{err}");
                assert_eq!(std::fs::read_to_string(path("Report")).unwrap(), "old");
            } else {
                moved.unwrap();
                assert_eq!(std::fs::read_to_string(path("report")).unwrap(), "new");
                std::fs::rename(path("report"), path("Report")).unwrap();
            }
        }
    }

    /// Names that do not exist yet cannot be asked of the volume, so two that
    /// differ only in case or in which canonical form they are written in
    /// count as one on any volume: where the volume takes them for one, the
    /// second write would replace the first.
    #[test]
    fn new_files_under_one_name_are_refused() {
        let dir = scratch("new_names");
        let write = |name: &str, content: &str| FileOp::Write {
            path: format!("{dir}/{name}"),
            content: content.into(),
        };
        for (first, second) in [
            ("Report", "report"),
            ("New/a.txt", "new/a.txt"),
            ("caf\u{e9}.txt", "cafe\u{301}.txt"),
        ] {
            let err = apply_ops(&[write(first, "first"), write(second, "second")]).unwrap_err();
            assert!(err.starts_with("multiple operations target "), "{err}");
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);

        apply_ops(&[write("Report", "first"), write("Summary", "second")]).unwrap();
        let read = |name: &str| std::fs::read_to_string(format!("{dir}/{name}")).unwrap();
        assert_eq!(
            (read("Report"), read("Summary")),
            ("first".into(), "second".into())
        );
    }

    /// A write replaces one name of a file and leaves its other hard links
    /// alone, so each link is an entry of its own.
    #[test]
    fn hard_links_are_written_one_by_one() {
        let dir = scratch("hard_links");
        let path = |name: &str| format!("{dir}/{name}");
        std::fs::write(path("a.txt"), "old").unwrap();
        std::fs::hard_link(path("a.txt"), path("b.txt")).unwrap();
        let write = |name: &str, content: &str| FileOp::Write {
            path: path(name),
            content: content.into(),
        };

        apply_ops(&[write("a.txt", "one"), write("b.txt", "two")]).unwrap();
        let read = |name: &str| std::fs::read_to_string(path(name)).unwrap();
        assert_eq!((read("a.txt"), read("b.txt")), ("one".into(), "two".into()));
    }

    #[test]
    fn relative_paths_start_at_the_current_directory() {
        let cwd = std::env::current_dir().unwrap();
        assert_eq!(
            std::path::Path::new(&rooted("sub/notes.txt")),
            cwd.join("sub/notes.txt")
        );
        for rooted_path in ["/abs/notes.txt", "C:/abs/notes.txt", r"\\server\share\a"] {
            assert_eq!(rooted(rooted_path), rooted_path);
        }
    }

    #[test]
    fn apply_ops_is_atomic_and_reports_native_wording() {
        let dir = scratch("ops");
        apply_ops(&[FileOp::Write {
            path: format!("{dir}/a/b/c.txt"),
            content: "hi\n".into(),
        }])
        .unwrap();
        assert_eq!(
            std::fs::read_to_string(format!("{dir}/a/b/c.txt")).unwrap(),
            "hi\n"
        );
        let names: Vec<_> = std::fs::read_dir(format!("{dir}/a/b"))
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names, vec!["c.txt"], "temp debris: {names:?}");

        let err = apply_ops(&[FileOp::Delete {
            path: format!("{dir}/nope.txt"),
        }])
        .unwrap_err();
        assert!(
            err.starts_with(&format!("Failed to delete file {dir}/nope.txt: ")),
            "{err}"
        );

        apply_ops(&[FileOp::Move {
            from: format!("{dir}/a/b/c.txt"),
            to: format!("{dir}/moved.txt"),
            content: "hi2\n".into(),
        }])
        .unwrap();
        assert!(!std::path::Path::new(&format!("{dir}/a/b/c.txt")).exists());
        assert_eq!(
            std::fs::read_to_string(format!("{dir}/moved.txt")).unwrap(),
            "hi2\n"
        );
    }
}
