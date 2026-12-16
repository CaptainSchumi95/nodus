/// Zero-external-dependency Python 3 client written to `<project>/scripts/nodus_sdk.py`.
pub const NODUS_SDK_PY: &str = r#""""Nodus Python Automation SDK (zero external dependencies).

Connects to the live Nodus MCP/RPC server (default: http://127.0.0.1:4812/mcp)
or the address passed via NODUS_RPC_URL when executed via `nodus exec`.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from contextlib import contextmanager
from typing import Any, Dict, List, Optional


class NodusRpcError(RuntimeError):
    """Raised when Nodus returns a JSON-RPC or HTTP error."""


class NodusClient:
    """Client for automating Nodus diagrams via JSON-RPC / MCP."""

    def __init__(self, rpc_url: Optional[str] = None, actor: str = "script") -> None:
        raw = rpc_url or os.environ.get("NODUS_RPC_URL") or "http://127.0.0.1:4812/mcp"
        self.rpc_url = raw.rstrip("/")
        self.actor = actor
        self._req_id = 0
        self._batch_queue: Optional[List[Dict[str, Any]]] = None
        self._batch_label: str = "Python script batch"

    def _base_url(self) -> str:
        for suffix in ("/mcp", "/rpc", "/batch"):
            if self.rpc_url.endswith(suffix):
                return self.rpc_url[: -len(suffix)]
        return self.rpc_url

    def _post_json(self, url: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            raise NodusRpcError(f"HTTP {exc.code}: {body}") from exc
        except urllib.error.URLError as exc:
            raise NodusRpcError(f"Failed to reach Nodus at {url}: {exc}") from exc

    def call_tool(self, name: str, arguments: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        args = dict(arguments or {})
        if self._batch_queue is not None:
            self._batch_queue.append({"name": name, "arguments": args})
            return {"queued": True, "tool": name}

        self._req_id += 1
        mcp_url = f"{self._base_url()}/mcp"
        res = self._post_json(
            mcp_url,
            {
                "jsonrpc": "2.0",
                "id": self._req_id,
                "method": "tools/call",
                "params": {"name": name, "arguments": args, "_actor": self.actor},
            },
        )
        if "error" in res and res["error"]:
            raise NodusRpcError(str(res["error"]))
        result = res.get("result", {})
        if result.get("isError"):
            content = result.get("content", [])
            msg = content[0].get("text") if content else "Unknown MCP error"
            raise NodusRpcError(str(msg))
        content = result.get("content", [])
        if content and isinstance(content[0], dict) and "text" in content[0]:
            text = content[0]["text"]
            try:
                return json.loads(text)
            except ValueError:
                return {"text": text}
        return result

    @contextmanager
    def batch(self, label: str = "Python script batch"):
        """Group multiple tool calls into one atomic CommandBus undo step."""
        self._batch_queue = []
        self._batch_label = label
        try:
            yield self
            calls = self._batch_queue
            self._batch_queue = None
            if calls:
                res = self._post_json(
                    f"{self._base_url()}/batch",
                    {"label": label, "actor": self.actor, "calls": calls},
                )
                if res.get("error"):
                    raise NodusRpcError(str(res["error"]))
        finally:
            self._batch_queue = None

    def get_workspace(self) -> Dict[str, Any]:
        return self.call_tool("get_workspace")

    def list_diagrams(self) -> Dict[str, Any]:
        return self.call_tool("list_diagrams")

    def get_diagram(self, diagram: str) -> Dict[str, Any]:
        return self.call_tool("get_diagram", {"diagram": diagram})

    def create_class(
        self,
        name: str,
        diagram: Optional[str] = None,
        stereotype: Optional[str] = None,
        attributes: Optional[List[str]] = None,
        operations: Optional[List[str]] = None,
        x: Optional[float] = None,
        y: Optional[float] = None,
    ) -> Dict[str, Any]:
        return self.call_tool(
            "create_class",
            {
                "name": name,
                "diagram": diagram,
                "stereotype": stereotype,
                "attributes": attributes or [],
                "operations": operations or [],
                "x": x,
                "y": y,
            },
        )

    def add_member(self, element: str, signature: str, member_kind: str = "auto") -> Dict[str, Any]:
        return self.call_tool(
            "add_class_member",
            {"element": element, "signature": signature, "member_kind": member_kind},
        )

    def connect(
        self,
        source: str,
        target: str,
        relation_kind: str = "dependency",
        diagram: Optional[str] = None,
        label: Optional[str] = None,
        stereotype: Optional[str] = None,
    ) -> Dict[str, Any]:
        return self.call_tool(
            "connect_nodes",
            {
                "source": source,
                "target": target,
                "relation_kind": relation_kind,
                "diagram": diagram,
                "label": label,
                "stereotype": stereotype,
            },
        )

    def apply_dsl(self, diagram: str, dsl: str) -> Dict[str, Any]:
        return self.call_tool("apply_dsl", {"diagram": diagram, "dsl": dsl})

    def auto_layout(self, diagram: str, keep_pinned: bool = True) -> Dict[str, Any]:
        return self.call_tool("auto_layout", {"diagram": diagram, "keep_pinned": keep_pinned})

    def run_linter(self) -> Dict[str, Any]:
        return self.call_tool("run_linter")

    def export_svg(self, diagram: str, theme: str = "dark") -> Dict[str, Any]:
        return self.call_tool("export_svg", {"diagram": diagram, "theme": theme})

    def undo_ai(self) -> Dict[str, Any]:
        return self.call_tool("undo_last_ai_batch")
"#;

/// Sample automation script placed in the showcase workspace (`scripts/demo_add_notification.py`).
pub const DEMO_ADD_NOTIFICATION_PY: &str = r#""""Demo automation script: adds NotificationService and connects it to Order."""

from nodus_sdk import NodusClient


def main() -> None:
    client = NodusClient()
    with client.batch("Add NotificationService via Python SDK"):
        client.create_class(
            name="NotificationService",
            diagram="ORDER_SYSTEM",
            stereotype="service",
            operations=[
                "+ sendEmail(to: String, subject: String): Bool",
                "+ sendSms(phone: String, text: String): Bool",
            ],
            x=640.0,
            y=500.0,
        )
        client.connect(
            source="Order",
            target="NotificationService",
            relation_kind="dependency",
            diagram="ORDER_SYSTEM",
            label="<<notifies>>",
            stereotype="notifies",
        )
    print("NotificationService added and connected to Order.")


if __name__ == "__main__":
    main()
"#;
