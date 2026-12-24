//go:build tinygo.wasm

package tool

//go:wasmimport sakanacode:tool/host@0.1.0 log
func hostLog(level string, message string)

//go:wasmimport sakanacode:tool/host@0.1.0 parameters
//go:noescape
func hostParameters(result *string)

func Log(level, message string) { hostLog(level, message) }

func Parameters() string {
	var result string
	hostParameters(&result)
	return result
}
