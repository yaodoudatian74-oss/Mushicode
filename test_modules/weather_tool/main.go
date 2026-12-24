package main

// A sample component providing two weather tools. Protocol dispatch, host
// imports, and WASI HTTP live in the SDK; this file contains only tool logic.

import (
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"strings"

	"github.com/SakanaAI/sakanacode/sdk/go/tool"
	"github.com/SakanaAI/sakanacode/sdk/go/tool/wasihttp"
)

const maxWeatherResponseBytes = 1 << 20

type toolArgs struct {
	Location    string `json:"location"`
	APIEndpoint string `json:"api_endpoint"`
}

type wttrResponse struct {
	CurrentCondition []struct {
		TempC       string `json:"temp_C"`
		FeelsLikeC  string `json:"FeelsLikeC"`
		Humidity    string `json:"humidity"`
		WindKmph    string `json:"windspeedKmph"`
		WeatherDesc []struct {
			Value string `json:"value"`
		} `json:"weatherDesc"`
	} `json:"current_condition"`
}

func invoke(toolName, argsJSON string) tool.Response {
	if toolName != "get_weather" && toolName != "get_weather_condition" {
		return tool.Errorf("unknown tool: %s", toolName)
	}

	var args toolArgs
	if err := json.Unmarshal([]byte(argsJSON), &args); err != nil {
		return tool.Errorf("invalid arguments: %v", err)
	}
	location := strings.TrimSpace(args.Location)
	if location == "" {
		return tool.Errorf("missing required argument: location")
	}

	if toolName == "get_weather_condition" {
		return invokeCondition(location, args.APIEndpoint)
	}
	return invokeWeather(location, args.APIEndpoint)
}

func invokeWeather(location, apiEndpoint string) tool.Response {
	endpoint, err := weatherEndpoint(location, apiEndpoint, "j1")
	if err != nil {
		return tool.Errorf("%v", err)
	}
	tool.Log("info", "fetching weather for "+location)
	body, err := fetch(endpoint)
	if err != nil {
		return tool.Errorf("%v", err)
	}

	var weather wttrResponse
	if err := json.Unmarshal(body, &weather); err != nil {
		return tool.Errorf("weather API JSON was invalid: %v", err)
	}
	if len(weather.CurrentCondition) == 0 {
		return tool.Errorf("weather API returned no current conditions")
	}
	current := weather.CurrentCondition[0]
	description := "unknown"
	if len(current.WeatherDesc) > 0 && current.WeatherDesc[0].Value != "" {
		description = current.WeatherDesc[0].Value
	}

	return tool.Text(fmt.Sprintf(
		"Weather for %s: %s, %sC (feels like %sC), humidity %s%%, wind %s km/h.",
		location,
		description,
		current.TempC,
		current.FeelsLikeC,
		current.Humidity,
		current.WindKmph,
	))
}

func invokeCondition(location, apiEndpoint string) tool.Response {
	endpoint, err := weatherEndpoint(location, apiEndpoint, "%c")
	if err != nil {
		return tool.Errorf("%v", err)
	}
	tool.Log("info", "fetching weather condition for "+location)
	body, err := fetch(endpoint)
	if err != nil {
		return tool.Errorf("%v", err)
	}

	condition := strings.TrimSpace(string(body))
	if condition == "" {
		return tool.Errorf("weather API returned no condition")
	}
	return tool.Text(fmt.Sprintf("Weather condition for %s: %s", location, condition))
}

func fetch(endpoint string) ([]byte, error) {
	response, err := wasihttp.Client().Get(endpoint)
	if err != nil {
		return nil, fmt.Errorf("weather API request failed: %w", err)
	}
	defer response.Body.Close()

	body, err := io.ReadAll(io.LimitReader(response.Body, maxWeatherResponseBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read weather API response: %w", err)
	}
	if len(body) > maxWeatherResponseBytes {
		return nil, fmt.Errorf("weather API response exceeded %d bytes", maxWeatherResponseBytes)
	}
	if response.StatusCode < 200 || response.StatusCode > 299 {
		message := strings.TrimSpace(string(body))
		if message != "" {
			return nil, fmt.Errorf("%s", message)
		}
		return nil, fmt.Errorf("weather API returned HTTP %d", response.StatusCode)
	}
	return body, nil
}

func weatherEndpoint(location, apiEndpoint, format string) (string, error) {
	base := strings.TrimSpace(apiEndpoint)
	if base == "" {
		base = "http://wttr.in"
	}
	parsed, err := url.Parse(base)
	if err != nil {
		return "", fmt.Errorf("invalid api_endpoint: %w", err)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", fmt.Errorf("api_endpoint must use http or https")
	}
	if parsed.Host == "" {
		return "", fmt.Errorf("api_endpoint must include a host")
	}
	// Keep the decoded and encoded forms together so URL.String escapes the
	// location exactly once, including a slash that belongs to the location.
	basePath := strings.TrimRight(parsed.Path, "/")
	baseEscapedPath := strings.TrimRight(parsed.EscapedPath(), "/")
	parsed.Path = basePath + "/" + location
	parsed.RawPath = baseEscapedPath + "/" + url.PathEscape(location)
	query := parsed.Query()
	query.Set("format", format)
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func main() {}
