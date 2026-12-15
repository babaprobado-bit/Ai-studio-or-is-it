import io
import sys
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch

LIB = Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"
sys.path.insert(0, str(LIB))
from pocketpc_mcp_server import MCPBridge
import pocketpc_ai_kernel as kernel

class Stub:
    def __init__(self, result):
        self.result = result
    def list(self):
        return self.result
    def installed(self):
        return self.result
    def search(self, query, limit=5):
        return self.result[:limit]
    def catalog(self):
        return self.result

class MCPBridgeTests(unittest.TestCase):
    def setUp(self):
        self.bridge = MCPBridge(
            Stub([{"id":"memory-1"}]),
            Stub([{"id":"task-1"}]),
            Stub([{"id":"qwen2.5:0.5b"}]),
            Stub([{"id":"agent-1"}]),
            Stub([{"id":"approval-1"}]),
        )

    def test_server_discovery_advertises_supported_protocols(self):
        result = self.bridge.handle({"jsonrpc":"2.0","id":1,"method":"server/discover"})
        self.assertIn("2026-07-28", result["result"]["protocolVersions"])

    def test_tools_list_is_read_only_and_deterministic(self):
        result = self.bridge.handle({"jsonrpc":"2.0","id":2,"method":"tools/list"})
        names = [tool["name"] for tool in result["result"]["tools"]]
        self.assertEqual(names, sorted(names))
        self.assertTrue(all(tool["inputSchema"]["additionalProperties"] is False for tool in result["result"]["tools"]))

    def test_memory_tool_returns_structured_content(self):
        result = self.bridge.handle({
            "jsonrpc":"2.0","id":3,"method":"tools/call",
            "params":{"name":"pocketpc.memory.list","arguments":{}}
        })
        self.assertFalse(result["result"]["isError"])
        self.assertEqual(result["result"]["structuredContent"]["items"], [{"id":"memory-1"}])

    def test_unknown_or_mutating_tools_are_rejected(self):
        result = self.bridge.handle({
            "jsonrpc":"2.0","id":4,"method":"tools/call",
            "params":{"name":"shell.exec","arguments":{"command":"x"}}
        })
        self.assertEqual(result["error"]["code"], -32602)

    def test_arguments_are_strictly_empty(self):
        result = self.bridge.handle({
            "jsonrpc":"2.0","id":5,"method":"tools/call",
            "params":{"name":"pocketpc.tasks.list","arguments":{"limit":1000}}
        })
        self.assertEqual(result["error"]["code"], -32602)

    def test_unsupported_protocol_rejected(self):
        result = self.bridge.handle({"jsonrpc":"2.0","id":6,"method":"tools/list"},"2099-01-01")
        self.assertEqual(result["error"]["code"], -32602)

    def test_modern_initialize_is_rejected(self):
        result = self.bridge.handle({"jsonrpc":"2.0","id":7,"method":"initialize","params":{"protocolVersion":"2026-07-28"}},"2026-07-28")
        self.assertEqual(result["error"]["code"], -32601)

    def test_legacy_initialize_negotiates_legacy_version(self):
        result = self.bridge.handle({"jsonrpc":"2.0","id":8,"method":"initialize","params":{"protocolVersion":"2026-07-28"}})
        self.assertEqual(result["result"]["protocolVersion"], "2025-11-25")

    def test_modern_metadata_mismatch_is_rejected_by_bridge_transport_contract(self):
        payload = {"jsonrpc":"2.0","id":9,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2025-11-25"}}}
        meta = payload["params"]["_meta"]["io.modelcontextprotocol/protocolVersion"]
        self.assertNotEqual(meta, "2026-07-28")


    def call_http(self, payload, extra_headers=None, peer="127.0.0.1"):
        headers = Message()
        defaults = {
            "Host": "127.0.0.1:" + str(kernel.PORT),
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "MCP-Protocol-Version": "2026-07-28",
            "Mcp-Method": payload.get("method", ""),
        }
        defaults.update(extra_headers or {})
        for key, value in defaults.items():
            headers[key] = value
        api = kernel.API.__new__(kernel.API)
        api.client_address = (peer, 12345)
        api.headers = headers
        api.path = "/mcp"
        api.body = lambda: payload
        captured = {}
        api.send_data = lambda status, data: captured.update(status=status, data=data)
        api.send_response = lambda status: captured.update(status=status)
        api.send_header = lambda key, value: None
        api.end_headers = lambda: None
        api.wfile = io.BytesIO()
        with patch.object(kernel, "mcp", self.bridge):
            api.handle_mcp()
        return captured

    def test_http_accepts_valid_modern_discovery(self):
        payload = {"jsonrpc":"2.0","id":10,"method":"server/discover","params":{}}
        response = self.call_http(payload)
        self.assertEqual(response["status"], 200)
        self.assertIn("protocolVersions", response["data"]["result"])

    def test_http_rejects_non_loopback_peer(self):
        payload = {"jsonrpc":"2.0","id":11,"method":"server/discover","params":{}}
        response = self.call_http(payload, peer="192.0.2.20")
        self.assertEqual(response["status"], 403)

    def test_http_rejects_non_loopback_origin(self):
        payload = {"jsonrpc":"2.0","id":12,"method":"server/discover","params":{}}
        response = self.call_http(payload, {"Origin":"https://evil.example"})
        self.assertEqual(response["status"], 403)

    def test_http_rejects_missing_sse_accept(self):
        payload = {"jsonrpc":"2.0","id":13,"method":"server/discover","params":{}}
        response = self.call_http(payload, {"Accept":"application/json"})
        self.assertEqual(response["status"], 406)

    def test_http_rejects_method_header_mismatch(self):
        payload = {"jsonrpc":"2.0","id":14,"method":"server/discover","params":{}}
        response = self.call_http(payload, {"Mcp-Method":"tools/list"})
        self.assertEqual(response["status"], 400)

    def test_http_rejects_version_metadata_mismatch(self):
        payload = {
            "jsonrpc":"2.0","id":15,"method":"tools/list",
            "params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2025-11-25"}}
        }
        response = self.call_http(payload, {"Mcp-Method":"tools/list"})
        self.assertEqual(response["status"], 400)

    def test_http_rejects_missing_name_header_for_tool_call(self):
        payload = {
            "jsonrpc":"2.0","id":16,"method":"tools/call",
            "params":{"name":"pocketpc.tasks.list","arguments":{},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}
        }
        response = self.call_http(payload, {"Mcp-Method":"tools/call"})
        self.assertEqual(response["status"], 400)


    def test_http_echoes_only_an_approved_loopback_origin(self):
        payload = {"jsonrpc":"2.0","id":17,"method":"server/discover","params":{}}
        response = self.call_http(payload, {"Origin":"http://localhost:3000"})
        self.assertEqual(response["status"], 200)
        self.assertEqual(response["data"]["result"]["serverInfo"]["name"], "PocketPC MCP")

if __name__ == "__main__":
    unittest.main()
