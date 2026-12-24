//go:build !tinygo.wasm

package tool

var (
	TestLog        = func(level, message string) {}
	TestParameters = func() string { return "{}" }
)

func Log(level, message string) { TestLog(level, message) }
func Parameters() string        { return TestParameters() }
