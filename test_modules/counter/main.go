package main

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/SakanaAI/sakanacode/sdk/go/middleware"
)

// Plugin-owned data stays local; only protocol types belong in the SDK.
type moduleState struct {
	Count int `json:"count"`
}

type moduleParameters struct {
	PrefixPrompt string `json:"prefix_prompt"`
}

func handle(event *middleware.Event) []middleware.Action {
	if event.Point != middleware.HookModelBeforeCall {
		return nil
	}

	var parameters moduleParameters
	if err := json.Unmarshal([]byte(middleware.Parameters()), &parameters); err != nil {
		middleware.Log("warn", "counter: invalid parameters: "+err.Error())
		return nil
	}

	var state moduleState
	if err := json.Unmarshal([]byte(middleware.GetState()), &state); err != nil {
		middleware.Log("warn", "counter: invalid state: "+err.Error())
		return nil
	}
	state.Count++
	updatedState, err := json.Marshal(state)
	if err != nil {
		middleware.Log("warn", "counter: could not serialize state: "+err.Error())
		return nil
	}
	middleware.SetState(string(updatedState))

	prompt := fmt.Sprintf("%s%d", parameters.PrefixPrompt, state.Count)
	middleware.Log("info", prompt)

	return []middleware.Action{middleware.ModelSystemReplace{
		Content: appendSection(event.SystemPrompt(), prompt),
	}}
}

func appendSection(existingSystemPrompt, section string) string {
	existing := strings.TrimRight(existingSystemPrompt, " \t\r\n")
	if existing == "" {
		return section
	}
	return existing + "\n\n" + section
}

// main is intentionally empty; TinyGo requires a main package entrypoint.
func main() {}
