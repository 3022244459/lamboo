"""Provision the Lamboo MCP proxy inside HiClaw Manager without shell-expanded secrets."""

from __future__ import annotations

import argparse
import fcntl
import json
import os
from pathlib import Path
import subprocess
import time


COOKIE_FILE = "/tmp/higress-session-cookie-gateway"
SETUP_SCRIPT = "/opt/hiclaw/agent/skills/mcp-server-management/scripts/setup-mcp-proxy.sh"
GATEWAY_API_SCRIPT = "/opt/hiclaw/scripts/lib/gateway-api.sh"
WORKERS_REGISTRY_FILE = Path(os.environ.get("HOME", "/root/manager-workspace")) / "workers-registry.json"
EXTRA_CONSUMERS_FILE = Path("/tmp/lamboo-mcp-extra-consumers.json")
CONSUMER_SYNC_LOCK_FILE = "/tmp/lamboo-mcp-consumer-sync.lock"


def console_json(method: str, path: str, body: dict | None = None) -> dict | None:
    command = [
        "curl",
        "-sS",
        "-X",
        method,
        f"http://127.0.0.1:8001{path}",
        "-b",
        COOKIE_FILE,
        "-H",
        "Content-Type: application/json",
        "--connect-timeout",
        "5",
        "--max-time",
        "30",
        "-w",
        "\n__LAMBOO_HTTP_STATUS__:%{http_code}",
    ]
    input_text = None
    if body is not None:
        command.extend(["--data-binary", "@-"])
        input_text = json.dumps(body)
    result = subprocess.run(
        command,
        input=input_text,
        text=True,
        capture_output=True,
        check=False,
    )
    marker = "\n__LAMBOO_HTTP_STATUS__:"
    if marker not in result.stdout:
        raise SystemExit(f"Higress Console request failed: {method} {path}")
    payload, status_text = result.stdout.rsplit(marker, 1)
    status = int(status_text.strip() or "0")
    if status == 404:
        return None
    if status < 200 or status >= 300:
        message = ""
        try:
            message = str((json.loads(payload) or {}).get("message") or "")
        except json.JSONDecodeError:
            message = ""
        for header in (((body or {}).get("headerControl") or {}).get("request") or {}).get("set", []):
            value = str(header.get("value") or "")
            if value:
                message = message.replace(value, "REDACTED")
        suffix = f" ({message[:300]})" if message else ""
        raise SystemExit(f"Higress Console request failed: {method} {path} HTTP {status}{suffix}")
    return json.loads(payload) if payload.strip() else {}


def registered_worker_consumers(extra_consumers_file: Path = EXTRA_CONSUMERS_FILE) -> list[str]:
    workers: dict = {}
    if WORKERS_REGISTRY_FILE.is_file():
        try:
            workers = (json.loads(WORKERS_REGISTRY_FILE.read_text(encoding="utf-8")) or {}).get("workers") or {}
        except (json.JSONDecodeError, OSError):
            workers = {}
    consumers = {"manager", *(f"worker-{name}" for name in workers if str(name).strip())}
    if extra_consumers_file.is_file():
        try:
            extra = json.loads(extra_consumers_file.read_text(encoding="utf-8"))
            values = extra.get("consumers", []) if isinstance(extra, dict) else extra
            consumers.update(str(value).strip() for value in values if str(value).strip())
        except (json.JSONDecodeError, OSError):
            pass
    return sorted(consumers)


def authorize_mcp_consumers(consumers: list[str]) -> None:
    console_json(
        "PUT",
        "/v1/mcpServer/consumers",
        {"mcpServerName": "mcp-lamboo-skill-runtime", "consumers": consumers},
    )


def update_direct_route_consumers(consumers: list[str]) -> None:
    route_name = "lamboo-agentteams-mcp-direct"
    existing_response = console_json("GET", f"/v1/routes/{route_name}")
    existing = (existing_response or {}).get("data") or existing_response or {}
    if not existing:
        return
    route = dict(existing)
    route["authConfig"] = {
        **(route.get("authConfig") or {}),
        "enabled": True,
        "allowedCredentialTypes": ["key-auth"],
        "allowedConsumers": consumers,
    }
    console_json("PUT", f"/v1/routes/{route_name}", route)


def configure_direct_route(backend_token: str, consumers: list[str]) -> None:

    route_name = "lamboo-agentteams-mcp-direct"
    existing_response = console_json("GET", f"/v1/routes/{route_name}")
    existing = (existing_response or {}).get("data") or existing_response or {}
    route = {
        "name": route_name,
        "domains": ["aigw-local.hiclaw.io"],
        "path": {
            "matchType": "PRE",
            "matchValue": "/mcp-servers/mcp-lamboo-skill-runtime/mcp",
            "caseSensitive": False,
        },
        "methods": ["GET", "POST"],
        "services": [
            {
                "name": "lamboo-skill-runtime-proxy.dns",
                "port": 4179,
                "weight": 100,
            }
        ],
        "rewrite": {"enabled": True, "path": "/api/mcp/agentteams"},
        "authConfig": {
            "enabled": True,
            "allowedCredentialTypes": ["key-auth"],
            "allowedConsumers": consumers,
        },
        "headerControl": {
            "enabled": True,
            "request": {
                "add": [],
                "set": [{"key": "x-lamboo-backend-token", "value": backend_token}],
                "remove": [],
            },
            "response": {"add": [], "set": [], "remove": []},
        },
    }
    if existing.get("version"):
        route["version"] = existing["version"]
        console_json("PUT", f"/v1/routes/{route_name}", route)
    else:
        console_json("POST", "/v1/routes", route)


def ensure_console_session() -> None:
    if Path(COOKIE_FILE).is_file():
        return
    session_result = subprocess.run(
        ["bash", "-lc", f"source {GATEWAY_API_SCRIPT} && gateway_ensure_session >/dev/null"],
        check=False,
    )
    if session_result.returncode != 0 or not Path(COOKIE_FILE).is_file():
        raise SystemExit("Could not establish a Higress Console session")


def run_consumer_sync_watch(interval_seconds: float) -> int:
    with open(CONSUMER_SYNC_LOCK_FILE, "w", encoding="utf-8") as lock_handle:
        try:
            fcntl.flock(lock_handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(json.dumps({"status": "already_running", "watch": "lamboo-mcp-consumers"}))
            return 0
        last_consumers: tuple[str, ...] = ()
        while True:
            try:
                ensure_console_session()
                consumers = registered_worker_consumers()
                current = tuple(consumers)
                if current != last_consumers:
                    authorize_mcp_consumers(consumers)
                    update_direct_route_consumers(consumers)
                    last_consumers = current
                    print(json.dumps({"status": "synced", "consumerCount": len(consumers)}), flush=True)
            except (OSError, SystemExit) as error:
                Path(COOKIE_FILE).unlink(missing_ok=True)
                print(json.dumps({"status": "retrying", "code": "HIGRESS_CONSUMER_SYNC_RETRY"}), flush=True)
            time.sleep(interval_seconds)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--backend-url",
        default="http://host.docker.internal:4179/api/mcp/agentteams",
    )
    parser.add_argument("--backend-token-file", default="/tmp/lamboo-mcp-backend.token")
    parser.add_argument("--sync-consumers-watch", action="store_true")
    parser.add_argument("--watch-interval", type=float, default=5.0)
    args = parser.parse_args()

    if args.sync_consumers_watch:
        return run_consumer_sync_watch(max(2.0, args.watch_interval))

    token_path = Path(args.backend_token_file)
    backend_token = token_path.read_text(encoding="utf-8").strip() if token_path.is_file() else ""
    if not backend_token:
        raise SystemExit("Lamboo MCP backend token is unavailable")
    token_path.unlink(missing_ok=True)

    Path(COOKIE_FILE).unlink(missing_ok=True)
    ensure_console_session()

    child_env = os.environ.copy()
    child_env["HIGRESS_COOKIE_FILE"] = COOKIE_FILE
    setup_result = subprocess.run(
        [
            "bash",
            SETUP_SCRIPT,
            "lamboo-skill-runtime",
            args.backend_url,
            "http",
            "--header",
            f"Authorization: Bearer {backend_token}",
        ],
        check=False,
        env=child_env,
    )
    if setup_result.returncode != 0:
        raise SystemExit("HiClaw MCP proxy setup failed")
    consumers = registered_worker_consumers()
    authorize_mcp_consumers(consumers)
    configure_direct_route(backend_token, consumers)
    print(
        json.dumps(
            {
                "status": "configured",
                "server": "mcp-lamboo-skill-runtime",
                "backendUrl": args.backend_url,
                "credentialType": "bearer",
                "directRoute": "lamboo-agentteams-mcp-direct",
                "consumerCount": len(consumers),
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
