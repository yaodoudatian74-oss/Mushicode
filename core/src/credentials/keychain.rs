//! OS credential store via `keyring`: macOS Keychain, Windows Credential
//! Manager, Linux Secret Service. One entry per blob, account
//! `cred:<namespace>/<key>`.

use anyhow::{Context, Result};

use super::KeyStore;

const SERVICE: &str = "sakanacode";

pub fn get(qualified: &str) -> Option<String> {
    match entry(qualified).ok()?.get_password() {
        Ok(value) => Some(value),
        Err(keyring::Error::NoEntry) => None,
        // Locked keychain or a denied prompt: not the same as signed out.
        Err(e) => {
            log::warn!("keychain read failed for {qualified}: {e}");
            None
        }
    }
}

pub fn set(qualified: &str, value: &str) -> Result<KeyStore> {
    entry(qualified)?
        .set_password(value)
        .context("write keychain entry")?;
    Ok(KeyStore::Keychain)
}

pub fn delete(qualified: &str) -> Result<bool> {
    match entry(qualified)?.delete_credential() {
        Ok(()) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(e).context("delete keychain entry"),
    }
}

fn entry(qualified: &str) -> Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, &format!("cred:{qualified}")).context("open keychain entry")
}
