"""Minimal local-only MCP Streamable HTTP JSON-RPC bridge."""
import json

SUPPORTED_PROTOCOLS = ("2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26")
LEGACY_PROTOCOLS = ("2025-11-25", "2025-06-18", "2025-03-26")

class MCPBridge:
    def __init__(self, memory, tasks, model_manager, agent_store, approvals):
        self.memory = memory
        self.tasks = tasks
        self.models = model_manager
        self.agents = agent_store
        self.approvals = approvals
        self.tools = [
            {
                "name": "pocketpc.memory.list",
                "description": "List locally stored, user-approved PocketPC memory records.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "pocketpc.memory.search",
                "description": "Search locally stored user-approved memory using a short text query.",
                "inputSchema": {"type": "object", "properties": {"query": {"type": "string", "maxLength": 3000}, "limit": {"type": "integer", "minimum": 1, "maximum": 5}}, "required": ["query"], "additionalProperties": False},
            },
            {
                "name": "pocketpc.tasks.list",
                "description": "List persisted PocketPC task states and progress.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "pocketpc.models.installed",
                "description": "List locally installed Ollama model names and sizes.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "pocketpc.models.catalog",
                "description": "List the bounded PocketPC local model catalog.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "pocketpc.agents.runs",
                "description": "List recent AI Team run summaries and stage results.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
            {
                "name": "pocketpc.approvals.list",
                "description": "List pending and completed AgentShield approval records.",
                "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
            },
        ]
        self.tools.sort(key=lambda item: item["name"])

    @staticmethod
    def _error(ident, code, message):
        return {"jsonrpc": "2.0", "id": ident, "error": {"code": code, "message": message}}

    @staticmethod
    def _result(ident, result):
        return {"jsonrpc": "2.0", "id": ident, "result": result}

    def handle(self, payload, protocol_version=""):
        if not isinstance(payload, dict) or payload.get("jsonrpc") != "2.0":
            return self._error(payload.get("id") if isinstance(payload, dict) else None, -32600, "Invalid JSON-RPC request")
        ident = payload.get("id")
        method = payload.get("method")
        params = payload.get("params", {})
        if not isinstance(method, str) or not isinstance(params, dict):
            return self._error(ident, -32600, "Invalid method or params")
        if protocol_version and protocol_version not in SUPPORTED_PROTOCOLS:
            return self._error(ident, -32602, "Unsupported MCP protocol version")
        if method.startswith("notifications/"):
            return None
        if method == "ping":
            return self._result(ident, {})
        if method == "server/discover":
            return self._result(ident, {
                "protocolVersions": list(SUPPORTED_PROTOCOLS),
                "serverInfo": {"name": "PocketPC MCP", "version": "0.1.0"},
                "capabilities": {"tools": {"listChanged": False}},
            })
        if protocol_version == "2026-07-28" and method == "initialize":
            return self._error(ident, -32601, "Modern MCP uses server/discover instead of initialize")
        if method == "initialize":
            requested = params.get("protocolVersion", "2025-11-25")
            selected = requested if requested in LEGACY_PROTOCOLS else "2025-11-25"
            return self._result(ident, {
                "protocolVersion": selected,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": "PocketPC MCP", "version": "0.1.0"},
                "instructions": "Local read-only PocketPC tools. Mutating actions are not exposed over MCP.",
            })
        if protocol_version == "2026-07-28" and method == "initialize":
            return self._error(ident, -32601, "Modern MCP uses server/discover instead of initialize")
        if method == "tools/list":
            return self._result(ident, {"tools": list(self.tools)})
        if method != "tools/call":
            return self._error(ident, -32601, "Method not found")
        name = str(params.get("name", ""))
        arguments = params.get("arguments", {})
        if not isinstance(arguments, dict):
            return self._error(ident, -32602, "Tool arguments must be an object")
        if name == "pocketpc.memory.search":
            if set(arguments) - {"query", "limit"} or not isinstance(arguments.get("query"), str):
                return self._error(ident, -32602, "Invalid memory search arguments")
            try:
                limit = max(1, min(5, int(arguments.get("limit", 5))))
            except (TypeError, ValueError):
                return self._error(ident, -32602, "limit must be an integer from 1 to 5")
            try:
                value = self.memory.search(arguments["query"], limit)
                rendered = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
                return self._result(ident, {"content": [{"type": "text", "text": rendered}], "structuredContent": {"items": value}, "isError": False})
            except Exception:
                return self._result(ident, {"content": [{"type": "text", "text": "Tool execution failed"}], "isError": True})
        if arguments:
            return self._error(ident, -32602, "This read-only tool accepts no arguments")
        handlers = {
            "pocketpc.memory.list": self.memory.list,
            "pocketpc.tasks.list": self.tasks.list,
            "pocketpc.models.installed": self.models.installed,
            "pocketpc.models.catalog": self.models.catalog,
            "pocketpc.agents.runs": self.agents.list,
            "pocketpc.approvals.list": self.approvals.list,
        }
        handler = handlers.get(name)
        if handler is None:
            return self._error(ident, -32602, "Tool is not allowlisted")
        try:
            value = handler()
            rendered = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
            return self._result(ident, {
                "content": [{"type": "text", "text": rendered}],
                "structuredContent": {"items": value},
                "isError": False,
            })
        except Exception:
            return self._result(ident, {
                "content": [{"type": "text", "text": "Tool execution failed"}],
                "isError": True,
            })
