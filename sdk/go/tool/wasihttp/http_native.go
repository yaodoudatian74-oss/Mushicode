//go:build !tinygo.wasm

package wasihttp

import "net/http"

// Client returns a standard HTTP client. Native tests use Go's default
// transport; Wasm plugins use Sakana Code's wasi:http transport.
func Client() *http.Client { return &http.Client{} }
