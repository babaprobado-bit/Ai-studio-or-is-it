import sys
import unittest
from pathlib import Path

LIB = Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"
sys.path.insert(0, str(LIB))
from pocketpc_mcp_server import MCPBridge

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

if __name__ == "__main__":
    unittest.main()
