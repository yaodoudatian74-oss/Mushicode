# TypeScript bindings

Every `.ts` file here is generated from `#[derive(TS)]` types in `core/src`.
Do not edit them, and do not add hand-written `.ts` files to this directory.

```bash
rm -f core/bindings/*.ts
cargo test --manifest-path core/Cargo.toml export_bindings
```
