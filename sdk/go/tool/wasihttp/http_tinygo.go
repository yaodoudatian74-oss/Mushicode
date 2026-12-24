//go:build tinygo.wasm

package wasihttp

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"unsafe"
)

const (
	wasiHTTPSchemeHTTP  = 0
	wasiHTTPSchemeHTTPS = 1
	maxHTTPResponseSize = 1 << 20
)

type wasiHTTPTransport struct{}

// Client returns an HTTP client backed by wasi:http. The plugin manifest must
// enable both links.wasi and links.wasi_http. The transport supports outgoing
// GET requests and does not expose response headers.
func Client() *http.Client {
	return &http.Client{Transport: wasiHTTPTransport{}}
}

func (wasiHTTPTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	if request.Method != http.MethodGet {
		return nil, fmt.Errorf("sakanacode tool HTTP client supports GET only")
	}
	statusCode, body, err := httpGet(request.URL)
	if err != nil {
		return nil, err
	}
	return &http.Response{
		Status:        fmt.Sprintf("%d %s", statusCode, http.StatusText(statusCode)),
		StatusCode:    statusCode,
		Header:        make(http.Header),
		Body:          io.NopCloser(bytes.NewReader(body)),
		ContentLength: int64(len(body)),
		Request:       request,
	}, nil
}

type wasiResultU32 struct {
	isErr bool
	_     [3]byte
	data  uint32
}

type wasiResultBytes struct {
	isErr bool
	_     [3]byte
	data  *byte
	len   uintptr
}

type wasiResultFuture struct {
	isErr bool
	_     [7]byte
	_     [0]uint64
	data  [40]byte
}

type wasiFutureIncomingResponseGetResult struct {
	isSome   bool
	_        [7]byte
	outerErr bool
	_        [7]byte
	innerErr bool
	_        [7]byte
	_        [0]uint64
	data     [40]byte
}

//go:wasmimport wasi:http/types@0.2.12 [constructor]fields
//go:noescape
func wasiNewFields() uint32

//go:wasmimport wasi:http/types@0.2.12 [resource-drop]outgoing-request
//go:noescape
func wasiDropOutgoingRequest(self uint32)

//go:wasmimport wasi:http/types@0.2.12 [constructor]outgoing-request
//go:noescape
func wasiNewOutgoingRequest(headers uint32) uint32

//go:wasmimport wasi:http/types@0.2.12 [method]outgoing-request.set-path-with-query
//go:noescape
func wasiOutgoingRequestSetPathWithQuery(self uint32, isSome uint32, data *byte, len uint32) uint32

//go:wasmimport wasi:http/types@0.2.12 [method]outgoing-request.set-scheme
//go:noescape
func wasiOutgoingRequestSetScheme(self uint32, isSome uint32, tag uint32, data *byte, len uint32) uint32

//go:wasmimport wasi:http/types@0.2.12 [method]outgoing-request.set-authority
//go:noescape
func wasiOutgoingRequestSetAuthority(self uint32, isSome uint32, data *byte, len uint32) uint32

//go:wasmimport wasi:http/types@0.2.12 [resource-drop]future-incoming-response
//go:noescape
func wasiDropFutureIncomingResponse(self uint32)

//go:wasmimport wasi:http/types@0.2.12 [method]future-incoming-response.subscribe
//go:noescape
func wasiFutureIncomingResponseSubscribe(self uint32) uint32

//go:wasmimport wasi:http/types@0.2.12 [method]future-incoming-response.get
//go:noescape
func wasiFutureIncomingResponseGet(self uint32, result *wasiFutureIncomingResponseGetResult)

//go:wasmimport wasi:http/types@0.2.12 [resource-drop]incoming-response
//go:noescape
func wasiDropIncomingResponse(self uint32)

//go:wasmimport wasi:http/types@0.2.12 [method]incoming-response.status
//go:noescape
func wasiIncomingResponseStatus(self uint32) uint32

//go:wasmimport wasi:http/types@0.2.12 [method]incoming-response.consume
//go:noescape
func wasiIncomingResponseConsume(self uint32, result *wasiResultU32)

//go:wasmimport wasi:http/types@0.2.12 [resource-drop]incoming-body
//go:noescape
func wasiDropIncomingBody(self uint32)

//go:wasmimport wasi:http/types@0.2.12 [method]incoming-body.stream
//go:noescape
func wasiIncomingBodyStream(self uint32, result *wasiResultU32)

//go:wasmimport wasi:http/outgoing-handler@0.2.12 handle
//go:noescape
func wasiOutgoingHandlerHandle(request uint32, optionsIsSome uint32, options uint32, result *wasiResultFuture)

//go:wasmimport wasi:io/poll@0.2.12 [resource-drop]pollable
//go:noescape
func wasiDropPollable(self uint32)

//go:wasmimport wasi:io/poll@0.2.12 [method]pollable.block
//go:noescape
func wasiPollableBlock(self uint32)

//go:wasmimport wasi:io/streams@0.2.12 [resource-drop]input-stream
//go:noescape
func wasiDropInputStream(self uint32)

//go:wasmimport wasi:io/streams@0.2.12 [method]input-stream.blocking-read
//go:noescape
func wasiInputBlockingRead(self uint32, len uint64, result *wasiResultBytes)

func httpGet(parsed *url.URL) (int, []byte, error) {
	scheme, err := wasiHTTPScheme(parsed.Scheme)
	if err != nil {
		return 0, nil, err
	}
	if parsed.Host == "" {
		return 0, nil, fmt.Errorf("HTTP URL must include a host")
	}

	request, err := newWASIHTTPRequest(scheme, parsed)
	if err != nil {
		return 0, nil, err
	}

	var handled wasiResultFuture
	wasiOutgoingHandlerHandle(request, 0, 0, &handled)
	if handled.isErr {
		return 0, nil, fmt.Errorf("WASI HTTP request failed before dispatch")
	}

	future := binary.LittleEndian.Uint32(handled.data[:4])
	defer wasiDropFutureIncomingResponse(future)

	response, err := waitWASIHTTPResponse(future)
	if err != nil {
		return 0, nil, err
	}
	defer wasiDropIncomingResponse(response)

	status := int(wasiIncomingResponseStatus(response))
	body, err := readWASIHTTPBody(response, maxHTTPResponseSize)
	return status, body, err
}

func wasiHTTPScheme(scheme string) (uint32, error) {
	switch scheme {
	case "http":
		return wasiHTTPSchemeHTTP, nil
	case "https":
		return wasiHTTPSchemeHTTPS, nil
	default:
		return 0, fmt.Errorf("unsupported URL scheme %q", scheme)
	}
}

func newWASIHTTPRequest(scheme uint32, parsed *url.URL) (uint32, error) {
	headers := wasiNewFields()
	request := wasiNewOutgoingRequest(headers)

	if err := setWASIHTTPScheme(request, scheme); err != nil {
		wasiDropOutgoingRequest(request)
		return 0, err
	}
	if err := setWASIHTTPAuthority(request, parsed.Host); err != nil {
		wasiDropOutgoingRequest(request)
		return 0, err
	}

	path := parsed.EscapedPath()
	if path == "" {
		path = "/"
	}
	if parsed.RawQuery != "" {
		path += "?" + parsed.RawQuery
	}
	if err := setWASIHTTPPathWithQuery(request, path); err != nil {
		wasiDropOutgoingRequest(request)
		return 0, err
	}

	return request, nil
}

func setWASIHTTPScheme(request uint32, scheme uint32) error {
	if wasiOutgoingRequestSetScheme(request, 1, scheme, nil, 0) != 0 {
		return fmt.Errorf("invalid HTTP scheme")
	}
	return nil
}

func setWASIHTTPAuthority(request uint32, value string) error {
	if wasiOutgoingRequestSetAuthority(request, 1, unsafe.StringData(value), uint32(len(value))) != 0 {
		return fmt.Errorf("invalid HTTP request target")
	}
	return nil
}

func setWASIHTTPPathWithQuery(request uint32, value string) error {
	if wasiOutgoingRequestSetPathWithQuery(request, 1, unsafe.StringData(value), uint32(len(value))) != 0 {
		return fmt.Errorf("invalid HTTP request target")
	}
	return nil
}

func waitWASIHTTPResponse(future uint32) (uint32, error) {
	pollable := wasiFutureIncomingResponseSubscribe(future)
	defer wasiDropPollable(pollable)

	for {
		var result wasiFutureIncomingResponseGetResult
		wasiFutureIncomingResponseGet(future, &result)
		if !result.isSome {
			wasiPollableBlock(pollable)
			continue
		}
		if result.outerErr {
			return 0, fmt.Errorf("WASI HTTP response future was already consumed")
		}
		if result.innerErr {
			return 0, fmt.Errorf("WASI HTTP request failed")
		}
		return binary.LittleEndian.Uint32(result.data[:4]), nil
	}
}

func readWASIHTTPBody(response uint32, max int) ([]byte, error) {
	var consumed wasiResultU32
	wasiIncomingResponseConsume(response, &consumed)
	if consumed.isErr {
		return nil, fmt.Errorf("WASI HTTP response body was already consumed")
	}
	body := consumed.data
	defer wasiDropIncomingBody(body)

	var streamed wasiResultU32
	wasiIncomingBodyStream(body, &streamed)
	if streamed.isErr {
		return nil, fmt.Errorf("WASI HTTP response body stream was already consumed")
	}
	stream := streamed.data
	defer wasiDropInputStream(stream)

	var out []byte
	for len(out) <= max {
		readSize := 4096
		if remaining := max + 1 - len(out); remaining < readSize {
			readSize = remaining
		}
		var chunk wasiResultBytes
		wasiInputBlockingRead(stream, uint64(readSize), &chunk)
		if chunk.isErr || chunk.len == 0 {
			break
		}
		out = append(out, unsafe.Slice(chunk.data, int(chunk.len))...)
	}
	if len(out) > max {
		return nil, fmt.Errorf("HTTP response exceeded %d bytes", max)
	}
	return out, nil
}
