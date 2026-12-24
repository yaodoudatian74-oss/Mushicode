package protocol

//go:generate go run github.com/atombender/go-jsonschema@v0.21.0 --package protocol --output generated.go --struct-name-from-title --min-sized-ints --only-models --tags json --capitalization ID --capitalization API --capitalization JSON --capitalization LLM --capitalization URL --capitalization HTTP --capitalization WASM --capitalization CWD --capitalization MS ../../../protocol/middleware-api.v0.json ../../../protocol/tool-api.v0.json ../../../protocol/engine-api.v0.json
