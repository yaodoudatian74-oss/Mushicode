//go:build tinygo.wasm

package middleware

//go:wasmimport sakanacode:middleware/host@0.1.0 log
func hostLog(level string, message string)

//go:wasmimport sakanacode:middleware/host@0.1.0 parameters
//go:noescape
func hostParameters(result *string)

//go:wasmimport sakanacode:middleware/host@0.1.0 get-state
//go:noescape
func hostGetState(result *string)

//go:wasmimport sakanacode:middleware/host@0.1.0 set-state
func hostSetState(valueJSON string)

//go:wasmimport sakanacode:middleware/host@0.1.0 simple-call-llm
//go:noescape
func hostSimpleCallLLM(systemPrompt string, userMessage string, result *string)

func Log(level, message string) { hostLog(level, message) }

func Parameters() string {
	var result string
	hostParameters(&result)
	return result
}

func GetState() string {
	var result string
	hostGetState(&result)
	return result
}

func SetState(valueJSON string) { hostSetState(valueJSON) }

func SimpleCallLLM(systemPrompt, userMessage string) string {
	var result string
	hostSimpleCallLLM(systemPrompt, userMessage, &result)
	return result
}
