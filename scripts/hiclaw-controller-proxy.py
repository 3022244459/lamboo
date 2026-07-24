"""Loopback-only TCP bridge for the HiClaw Controller API.

The Docker port binding is responsible for limiting host access to 127.0.0.1.
This process runs inside hiclaw-net and forwards traffic to the Controller's
unpublished port 8090 without inspecting or logging authorization headers.
"""

from __future__ import annotations

import os
import select
import socket
import socketserver


UPSTREAM_HOST = os.getenv("HICLAW_PROXY_UPSTREAM_HOST", "hiclaw-controller")
UPSTREAM_PORT = int(os.getenv("HICLAW_PROXY_UPSTREAM_PORT", "8090"))
LISTEN_PORT = int(os.getenv("HICLAW_PROXY_LISTEN_PORT", "18090"))


class ProxyHandler(socketserver.BaseRequestHandler):
    def handle(self) -> None:
        with socket.create_connection((UPSTREAM_HOST, UPSTREAM_PORT), timeout=15) as upstream:
            peers = (self.request, upstream)
            for peer in peers:
                peer.setblocking(False)
            while True:
                readable, _, exceptional = select.select(peers, [], peers, 30)
                if exceptional or not readable:
                    return
                for source in readable:
                    target = upstream if source is self.request else self.request
                    try:
                        payload = source.recv(65536)
                    except (ConnectionError, OSError):
                        return
                    if not payload:
                        return
                    try:
                        target.sendall(payload)
                    except (ConnectionError, OSError):
                        return


class ThreadingProxy(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    with ThreadingProxy(("0.0.0.0", LISTEN_PORT), ProxyHandler) as server:
        print(
            f"HiClaw Controller proxy listening on :{LISTEN_PORT} -> "
            f"{UPSTREAM_HOST}:{UPSTREAM_PORT}",
            flush=True,
        )
        server.serve_forever(poll_interval=0.5)
