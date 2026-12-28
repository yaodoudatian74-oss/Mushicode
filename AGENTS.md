# Project layout

- `core/` — Frontend-agnostic agent library used by the CLI.
- `cli/` — `mushi` TUI/headless frontend over `core`; no agent logic.
- `android/` — Android app that runs `mushi` behind a touch screen; no agent
  logic. Built by `android/build.sh`.
- `sdk/` — Rust and Go plugin SDKs. `sdk/rust` compiles for Wasm targets only;
  do not add implementations for other targets.
- `protocol/` — v0 JSON Schema contracts for plugins/relay; WIT is in
  `core/wit/`.
- `std_modules/` — Built-in plugins shipped with Mushi Code.
- `test_modules/` — Test-only fixtures; a module that is both belongs in
  `std_modules/`.
- `docs/` — Documents.
- `white-dog-life/` — A separate Android game, unrelated to Mushi Code; see its
  README.

# Background

Mushi Code is an unofficial insect-themed fork of Sakana AI's Sakana Code
0.2.1. Everything the user sees is Mushi (`mushi`, `~/.mushi`, `MUSHI_*`).
These names stay upstream's on purpose; do not rename them:

- The plugin contract: `sakanacode:*` WIT packages, `sakanacode.*.v0`,
  `sakanacode-sdk`, `sakanacode_abi`. Renaming breaks existing plugins.
- The model service: Sakana AI, `api.sakana.ai`, provider id `sakana`,
  `SAKANA_API_KEY`, `SAKANA_BASE_URL`, `SAKANA_CONSOLE_URL`, `fugu-*` models.

# Build and test

`core` and `cli` are separate Cargo projects with separate locks (no root
workspace). Pass `--manifest-path` from the repo root.

Builds need Rust + a native toolchain, `cargo-component`
(`cargo install cargo-component --locked`), and `wasm32-wasip1`
(`rustup target add wasm32-wasip1`). `core/build.rs` embeds the components
built in `std_modules/` and linked under `core/embedded_wasm/`, so build those
first (see `core/README.md`, "Embedded modules").

```sh
# core
cargo build --manifest-path core/Cargo.toml
cargo test --manifest-path core/Cargo.toml

# CLI (also builds core and embeds std_modules)
cargo build --manifest-path cli/Cargo.toml
cargo test --manifest-path cli/Cargo.toml
cargo run --manifest-path cli/Cargo.toml --
```

After changing exported Rust types, run
`cargo test --manifest-path core/Cargo.toml export_bindings`.
After changing `protocol/`, run `./protocol/check-contracts.sh`.

For CLI development, `SAKANA_API_KEY` skips `mushi login`, and `MUSHI_HOME`
(default `~/.mushi`) isolates state; use a temp directory. `SAKANA_BASE_URL`,
`MUSHI_MODEL`, and `MUSHI_REASONING_EFFORT` override defaults.

# Guidelines

- Keep changes focused.
- Add features as standalone modules/plugins, not by changing `core` or
  `cli`. Don't add general features to `std_modules/`; use `test_modules/`
  only for test fixtures.
- Preserve v0 protocol compatibility; don't hand-edit generated files
  (`core/bindings/*.ts`, `sdk/go/protocol/generated.go`).
- Add tests and run the relevant `cargo test`. Respect `core`'s Clippy lints.
  Don't commit secrets, `.mushi/`, or build artifacts.

# Rust Style Guides

## Comments

Provide rustdoc comments for all public functions. Use the following format:

```rust
/// Headline (~70 characters describing the function)
///
/// Long description
///
/// # Returns
///
/// # Errors
///
/// # Examples
```

Only the headline is required. Depending on the function's complexity, the
long description and subsequent sections may be omitted. For functions with
restricted visibility (e.g., `pub(super)` or `pub(crate)`), sections other than
the headline and long description are generally optional. The long description
may also be omitted when the function is straightforward.

Do not include decision rationales or implementation details in rustdoc
comments. Describe the function so that developers can use it without needing
to understand its broader context. If needed, implementation details can be
included in the function body. In the function body, focus on the motivation
and trade-offs rather than explaining how the implementation works.

## Centralize Adjustable Constants and Reuse Utilities

Before implementing something, check `constants.rs` to see whether any 
constants you plan to add should be defined there.
Also, check `*utils.rs` to see whether any utility functions you can reuse are
already defined.

## Miscellaneous Rust Conventions

- Derive `Clone` and `Debug` whenever practical; deriving them is generally
  inexpensive and provides useful functionality.
- In general, avoid deriving `Copy`; use it only for types that we can
  guarantee will remain `Copy` for the lifetime of the project.
- Avoid nested braces in `use` statements.
