"""Probe an MCP endpoint from a HiClaw Worker without printing credentials."""

from __future__ import annotations

import argparse
import json
import urllib.error
import urllib.request


def parse_key_values(items: list[str]) -> dict[str, object]:
    result: dict[str, object] = {}
    for item in items:
        key, separator, value = item.partition("=")
        if not separator or not key.strip():
            raise SystemExit(f"Expected key=value, got: {item}")
        normalized = value.strip()
        if normalized.lower() in {"true", "false"}:
            parsed: object = normalized.lower() == "true"
        elif normalized.lower() == "null":
            parsed = None
        else:
            try:
                parsed = int(normalized)
            except ValueError:
                try:
                    parsed = float(normalized)
                except ValueError:
                    parsed = value
        result[key.strip()] = parsed
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", default="./mcporter-servers.json")
    parser.add_argument("--server", default="lamboo-skill-runtime")
    parser.add_argument("--url", default="")
    parser.add_argument("--method", default="initialize")
    parser.add_argument("--tool-name", default="")
    parser.add_argument("--mission-id", default="")
    parser.add_argument("--work-package-id", default="")
    parser.add_argument("--lamboo-agent-id", default="")
    parser.add_argument("--skill-id", default="")
    parser.add_argument("--input", action="append", default=[])
    args = parser.parse_args()

    with open(args.config, "r", encoding="utf-8") as handle:
        config = json.load(handle)
    server = (config.get("mcpServers") or {}).get(args.server) or {}
    url = str(args.url or server.get("url") or "").strip()
    headers = dict(server.get("headers") or {})
    if not url:
        raise SystemExit(f"MCP server is missing from {args.config}: {args.server}")

    message = {"jsonrpc": "2.0", "id": 1, "method": args.method}
    if args.method == "initialize":
        message["params"] = {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": {"name": "lamboo-live-probe", "version": "1.0"},
        }
    elif args.method == "tools/call":
        required = {
            "tool-name": args.tool_name,
            "mission-id": args.mission_id,
            "work-package-id": args.work_package_id,
            "lamboo-agent-id": args.lamboo_agent_id,
        }
        missing = [name for name, value in required.items() if not value]
        if missing:
            raise SystemExit(f"tools/call is missing required arguments: {', '.join(missing)}")
        tool_arguments = {
            "missionId": args.mission_id,
            "workPackageId": args.work_package_id,
            "lambooAgentId": args.lamboo_agent_id,
        }
        if args.skill_id:
            tool_arguments["skillId"] = args.skill_id
            tool_arguments["input"] = parse_key_values(args.input)
        message["params"] = {
            "name": args.tool_name,
            "arguments": tool_arguments,
        }
    payload = json.dumps(message).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=payload,
        method="POST",
        headers={
            **headers,
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            status = response.status
            content_type = response.headers.get("content-type", "")
            response_headers = response.headers
            body = response.read(8192).decode("utf-8", errors="replace")
    except urllib.error.HTTPError as error:
        status = error.code
        content_type = error.headers.get("content-type", "")
        response_headers = error.headers
        body = error.read(8192).decode("utf-8", errors="replace")

    print(
        json.dumps(
            {
                "status": status,
                "contentType": content_type,
                "responseHeaders": {
                    name: response_headers.get(name, "")
                    for name in (
                        "server",
                        "x-envoy-upstream-service-time",
                        "x-envoy-decorator-operation",
                        "via",
                    )
                    if response_headers.get(name)
                },
                "body": body,
                "authorizationConfigured": bool(headers.get("Authorization")),
            },
            ensure_ascii=False,
        )
    )
    return 0 if 200 <= status < 300 else 1


if __name__ == "__main__":
    raise SystemExit(main())
