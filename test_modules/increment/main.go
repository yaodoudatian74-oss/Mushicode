package main

// A test-fixture component providing one file-backed counter tool. Protocol
// dispatch and host imports live in the SDK; this file is only tool logic.
//
// It exercises a disk-installed module's filesystem access through the host's
// preopen mounts: given a `path`, an absent file is created holding `0` and
// `0` is returned; otherwise the integer is read, the incremented value is
// written back, and that value is returned. Non-integer contents, or any
// other failure to open the file, is an error.

import (
	"encoding/json"
	"os"
	"strconv"
	"strings"

	"github.com/SakanaAI/sakanacode/sdk/go/tool"
)

type toolArgs struct {
	Path string `json:"path"`
	// Injected by the host for embedded and disk modules alike: the session
	// cwd used to resolve a relative path. The schema does not declare it.
	Ctx *struct {
		Cwd string `json:"cwd"`
	} `json:"_ctx"`
}

func invoke(toolName, argsJSON string) tool.Response {
	if toolName != "increment" {
		return tool.Errorf("unknown tool: %s", toolName)
	}

	var args toolArgs
	if err := json.Unmarshal([]byte(argsJSON), &args); err != nil {
		return tool.Errorf("invalid arguments: %v", err)
	}
	path := strings.TrimSpace(args.Path)
	if path == "" {
		return tool.Errorf("missing required argument: path")
	}
	full := resolvePath(args, path)

	data, err := os.ReadFile(full)
	if err != nil {
		if os.IsNotExist(err) {
			if writeErr := os.WriteFile(full, []byte("0"), 0o644); writeErr != nil {
				return tool.Errorf("failed to create %q: %v", path, writeErr)
			}
			return tool.Text("0")
		}
		return tool.Errorf("failed to open %q: %v", path, err)
	}

	contents := strings.TrimSpace(string(data))
	current, err := strconv.ParseInt(contents, 10, 64)
	if err != nil {
		return tool.Errorf("file %q is not an integer: %q", path, contents)
	}
	next := strconv.FormatInt(current+1, 10)
	if writeErr := os.WriteFile(full, []byte(next), 0o644); writeErr != nil {
		return tool.Errorf("failed to write %q: %v", path, writeErr)
	}
	return tool.Text(next)
}

// resolvePath resolves a relative Tool path against the host-injected cwd.
func resolvePath(args toolArgs, path string) string {
	if strings.HasPrefix(path, "/") {
		return path
	}
	if args.Ctx != nil && args.Ctx.Cwd != "" {
		return args.Ctx.Cwd + "/" + path
	}
	return path
}

func main() {}
