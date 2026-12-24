# Middleware load-check probes

Hand-crafted manifests for exercising the Settings → Project Middleware load
check in the UI. Add each `manifest.toml` via **Add manifest**; the row shows a
status badge, and any failure prints its `code — message` beneath the row.

| Directory | Expected status | stage | code |
|---|---|---|---|
| `00-valid` | **Ready** ✓ | — | — |
| `01-malformed-toml` | Invalid manifest | manifest | `manifest.parse` |
| `02-wrong-abi` | Invalid manifest | manifest | `manifest.wrong_abi` |
| `03-wrong-kind` | Invalid manifest | manifest | `manifest.wrong_kind` |
| `04-unknown-hook` | Invalid manifest | manifest | `manifest.unknown_hook` |
| `05-missing-source` | Invalid manifest | manifest | `manifest.missing_source` |
| `06-missing-wasm` | Load failed | component | `component.source_not_found` |
| `07-corrupt-wasm` | Load failed | component | `component.invalid` |
| `08-wrong-world` | Load failed | link | `link.instantiate_failed` |

Notes:

- `00-valid` reuses the bundled `counter.wasm`; it is the control that proves a
  good module still loads.
- `08-wrong-world` reuses the engine `std_engine.wasm` renamed to
  `wrong-world.wasm`: a *valid component of the wrong world*. It compiles but
  fails to instantiate as middleware — the case a compile-only check misses and
  the new instantiate **probe** catches.
- A broken module is reported as broken **regardless of its checkbox** — the
  full check (manifest → component → instantiate) always runs. The `Disabled`
  status is reserved for modules that *would* load but are unchecked. So
  `06-missing-wasm` shows `Load failed` even when its box is off; a valid module
  that is off shows `Disabled`.
- The row's id is the manifest's declared `name` whenever the TOML parses (even
  if it fails validation, e.g. `@probe/wrong-abi`); only genuinely unparseable
  TOML (`01-malformed-toml`) falls back to the folder name.
- Toggling never changes anything else; other modules keep loading independently.
- The whole folder is a throwaway test fixture — safe to delete.
