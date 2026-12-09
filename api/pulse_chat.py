"""Stateless Vercel HTTP adapter for Pulse Chat's deterministic engines.

This endpoint deliberately does not claim to provide authenticated accounts,
persistent cross-device storage, or WebRTC signaling. Local-first operation
continues to work without this optional API.
"""
from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlsplit

from python_pulse.crdt_messages import merge, materialize
from python_pulse.search_summary import search, summarize

MAX_BODY_BYTES = 1_048_576


def _route(raw_path: str) -> str:
    parsed = urlsplit(raw_path)
    routed = parse_qs(parsed.query).get("path", [parsed.path])[0]
    if routed.startswith("/api/"):
        routed = routed[4:]
    return "/" + routed.strip("/")


def dispatch(method: str, raw_path: str, payload=None):
    """Return a (status, JSON-compatible body) pair for a request."""
    path = _route(raw_path)
    data = payload if isinstance(payload, dict) else {}

    if method == "GET" and path == "/health":
        return 200, {
            "ok": True,
            "service": "pulse-chat",
            "mode": "stateless-engine-api",
            "capabilities": {
                "search": True,
                "summaries": True,
                "crdtMerge": True,
                "persistentSync": False,
                "websocketSignaling": False,
                "authentication": False,
            },
        }

    if method == "GET":
        if path in ("/search", "/summarize", "/crdt/merge", "/sync") or path.startswith("/signal"):
            return 405, {"error": "Method not allowed"}
        return 404, {"error": "Endpoint not found"}
    if method != "POST":
        return 405, {"error": "Method not allowed"}

    if path == "/search":
        documents, query = data.get("documents"), data.get("query")
        if not isinstance(documents, list) or not isinstance(query, str):
            return 400, {"error": "Expected documents array and query string"}
        return 200, {"results": search(documents, query)}

    if path == "/summarize":
        messages = data.get("messages")
        count = data.get("count", 3)
        if not isinstance(messages, list) or type(count) is not int or not 1 <= count <= 5:
            return 400, {"error": "Expected messages array and count between 1 and 5"}
        return 200, {"summary": summarize(messages, count)}

    if path == "/crdt/merge":
        replicas = data.get("replicas")
        if not isinstance(replicas, list) or any(not isinstance(replica, list) for replica in replicas):
            return 400, {"error": "Expected replicas as an array of operation arrays"}
        operations = merge(*replicas)
        return 200, {"operations": operations, "messages": materialize(operations)}

    if path == "/sync":
        local_ops, remote_ops = data.get("operations", []), data.get("remoteOperations", [])
        if not isinstance(local_ops, list) or not isinstance(remote_ops, list):
            return 400, {"error": "Expected operations and remoteOperations arrays"}
        operations = merge(local_ops, remote_ops)
        return 200, {
            "operations": operations,
            "messages": materialize(operations),
            "persisted": False,
            "mode": "stateless-merge",
        }

    if path.startswith("/signal"):
        return 501, {"error": "WebRTC signaling is not configured on this deployment"}
    return 404, {"error": "Endpoint not found"}


class handler(BaseHTTPRequestHandler):
    """Vercel Python function entry point."""

    def _send(self, status, body):
        encoded = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(encoded)

    def do_OPTIONS(self):
        self._send(204, {})

    def do_GET(self):
        try:
            status, body = dispatch("GET", self.path)
        except Exception:
            status, body = 500, {"error": "Internal engine error"}
        self._send(status, body)

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 0 or length > MAX_BODY_BYTES:
                self._send(413, {"error": "Request body exceeds 1 MiB"})
                return
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8") or "{}")
            if not isinstance(payload, dict):
                self._send(400, {"error": "JSON request body must be an object"})
                return
            status, body = dispatch("POST", self.path, payload)
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
            status, body = 400, {"error": "Invalid JSON request"}
        except Exception:
            status, body = 500, {"error": "Internal engine error"}
        self._send(status, body)

    def log_message(self, _format, *_args):
        return
