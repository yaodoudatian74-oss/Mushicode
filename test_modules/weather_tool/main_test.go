package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestInvokeConditionUsesStandardHTTPClient(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/San Francisco" {
			t.Errorf("unexpected path %q", request.URL.Path)
		}
		if got := request.URL.Query().Get("format"); got != "%c" {
			t.Errorf("format = %q", got)
		}
		fmt.Fprint(writer, "☀️")
	}))
	t.Cleanup(server.Close)

	response := invoke("get_weather_condition", fmt.Sprintf(
		`{"location":"San Francisco","api_endpoint":%q}`,
		server.URL,
	))
	if response.ExitCode != nil {
		t.Fatalf("unexpected error response: %+v", response)
	}
	if !strings.Contains(response.Output, "Weather condition for San Francisco") {
		t.Fatalf("unexpected output: %q", response.Output)
	}
}

func TestInvokeRejectsUnknownTool(t *testing.T) {
	response := invoke("unknown", `{}`)
	if response.ExitCode == nil || *response.ExitCode != 1 {
		t.Fatalf("expected an error response: %+v", response)
	}
}

func TestWeatherEndpointEscapesLocationOnce(t *testing.T) {
	endpoint, err := weatherEndpoint("New York/50%", "https://example.test/base", "%c")
	if err != nil {
		t.Fatal(err)
	}
	if endpoint != "https://example.test/base/New%20York%2F50%25?format=%25c" {
		t.Fatalf("unexpected endpoint %q", endpoint)
	}
}
