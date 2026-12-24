// Package wasihttp provides an opt-in net/http client backed by WASI HTTP.
//
// Keeping the transport separate from package tool means plugins that do not
// use HTTP do not import net/http or the WASI HTTP canonical ABI.
package wasihttp
