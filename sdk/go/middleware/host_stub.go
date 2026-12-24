//go:build !tinygo.wasm

package middleware

var (
	TestLog           = func(level, message string) {}
	TestParameters    = func() string { return "{}" }
	TestGetState      = func() string { return "null" }
	TestSetState      = func(valueJSON string) {}
	TestSimpleCallLLM = func(systemPrompt, userMessage string) string { return "" }
)

func Log(level, message string) { TestLog(level, message) }
func Parameters() string        { return TestParameters() }
func GetState() string          { return TestGetState() }
func SetState(valueJSON string) { TestSetState(valueJSON) }
func SimpleCallLLM(systemPrompt, userMessage string) string {
	return TestSimpleCallLLM(systemPrompt, userMessage)
}
