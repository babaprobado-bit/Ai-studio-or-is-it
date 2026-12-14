"""AgentShield and explicit two-step approval gate for PocketPC AI actions."""
import json
import os
import re
import threading
import time
import uuid
from pathlib import Path

_RULES = (
    ("private-key", "critical", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----", re.I)),
    ("token-shape", "critical", re.compile(r"\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b")),
    ("secret-assignment", "critical", re.compile(r"\b(?:api[_-]?key|access[_-]?token|password|client[_-]?secret)\s*[:=]\s*[^\s,]{8,}", re.I)),
    ("policy-override", "high", re.compile(r"\b(?:override|disable|bypass)\b.{0,60}\b(?:system policy|safety rule|security setting|guardrail)\b", re.I)),
)

class AgentShield:
    @staticmethod
    def scan(value, source="agent-proposal", max_chars=12000):
        text = str(value if value is not None else "")[:max(0, min(50000, int(max_chars)))]
        findings = []
        for line_no, line in enumerate(text.splitlines() or [text], 1):
            for rule_id, severity, pattern in _RULES:
                if pattern.search(line):
                    findings.append({"rule_id": rule_id, "severity": severity, "line": line_no})
        return {
            "source": str(source or "agent-proposal")[:40],
            "scanned_chars": len(text),
            "findings": findings,
            "blocked": any(item["severity"] in ("critical", "high") for item in findings),
        }

class ApprovalManager:
    """Persistent proposal ledger. Approval and application are separate operations."""
    ALLOWED_ACTIONS = {
        "memory.save": {
            "description": "Save a local memory record after explicit user approval.",
            "required": ["title", "content"],
        }
    }
    VALID_STATUSES = {"pending", "approved", "applying", "applied", "failed", "expired"}

    def __init__(self, path, ttl_seconds=86400):
        self.path = Path(path)
        self.ttl_seconds = max(60, min(int(ttl_seconds), 604800))
        self.lock = threading.RLock()

    def _read(self):
        try:
            rows = json.loads(self.path.read_text("utf-8"))
            if not isinstance(rows, list):
                return []
            clean = []
            for row in rows[:100]:
                if not isinstance(row, dict) or row.get("action") not in self.ALLOWED_ACTIONS:
                    continue
                if row.get("status") not in self.VALID_STATUSES or not isinstance(row.get("arguments"), dict):
                    continue
                clean.append(row)
            return clean
        except (OSError, ValueError, TypeError):
            return []

    def _write(self, rows):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(self.path.suffix + ".tmp")
        tmp.write_text(json.dumps(rows[:100], ensure_ascii=False, indent=2), "utf-8")
        os.chmod(tmp, 0o600)
        tmp.replace(self.path)
        os.chmod(self.path, 0o600)

    def _expire(self, rows):
        now = int(time.time())
        changed = False
        for row in rows:
            if row.get("status") == "pending" and now - int(row.get("created_at", now)) > self.ttl_seconds:
                row["status"] = "expired"
                row["updated_at"] = now
                changed = True
        return changed

    def list(self):
        with self.lock:
            rows = self._read()
            if self._expire(rows):
                self._write(rows)
            return [dict(row) for row in rows]

    def allowed_actions(self):
        return [{"name": name, **details} for name, details in self.ALLOWED_ACTIONS.items()]

    def propose(self, action, arguments, description="", source="agent"):
        name = str(action or "")
        if name not in self.ALLOWED_ACTIONS:
            raise PermissionError("AgentShield: action is not allowlisted")
        if not isinstance(arguments, dict):
            raise ValueError("Action arguments must be an object")
        if set(arguments) != {"title", "content"}:
            raise ValueError("memory.save accepts only title and content")
        title = arguments.get("title")
        content = arguments.get("content")
        if not isinstance(title, str) or not isinstance(content, str):
            raise ValueError("title and content must be strings")
        title = title.strip()[:120]
        content = content.strip()[:2000]
        if not title or not content:
            raise ValueError("title and content are required")
        detail = str(description or "").strip()[:500]
        scan_input = detail + "\n" + json.dumps({"title": title, "content": content}, ensure_ascii=False)
        scan = AgentShield.scan(scan_input)
        if scan["blocked"]:
            raise PermissionError("AgentShield blocked this proposal because it contains a high-risk pattern")
        now = int(time.time())
        row = {
            "id": "appr-" + uuid.uuid4().hex[:12],
            "action": name,
            "description": detail,
            "arguments": {"title": title, "content": content},
            "source": str(source or "agent")[:40],
            "shield": scan,
            "status": "pending",
            "created_at": now,
            "updated_at": now,
        }
        with self.lock:
            rows = self._read()
            rows.insert(0, row)
            self._write(rows[:100])
        return dict(row)

    def approve(self, approval_id, confirm=False):
        if confirm is not True:
            raise PermissionError("Explicit user confirmation is required to approve")
        with self.lock:
            rows = self._read()
            self._expire(rows)
            row = next((item for item in rows if item.get("id") == approval_id), None)
            if row is None:
                raise ValueError("Approval not found")
            if row["status"] != "pending":
                raise PermissionError("Only pending proposals can be approved")
            row["status"] = "approved"
            row["updated_at"] = int(time.time())
            self._write(rows)
            return dict(row)

    def apply(self, approval_id, confirm=False, executor=None):
        if confirm is not True:
            raise PermissionError("Explicit user confirmation is required to apply")
        if not callable(executor):
            raise ValueError("An allowlisted action executor is required")
        with self.lock:
            rows = self._read()
            self._expire(rows)
            row = next((item for item in rows if item.get("id") == approval_id), None)
            if row is None:
                raise ValueError("Approval not found")
            if row["status"] != "approved":
                raise PermissionError("Proposal must be approved before application")
            row["status"] = "applying"
            row["updated_at"] = int(time.time())
            self._write(rows)
            action = row["action"]
            arguments = dict(row["arguments"])
        try:
            result = executor(action, arguments)
        except Exception as exc:
            with self.lock:
                current = self._read()
                target = next((item for item in current if item.get("id") == approval_id), None)
                if target:
                    target["status"] = "failed"
                    target["error"] = str(exc)[:240]
                    target["updated_at"] = int(time.time())
                    self._write(current)
            raise
        with self.lock:
            current = self._read()
            target = next((item for item in current if item.get("id") == approval_id), None)
            if target:
                target["status"] = "applied"
                target["result"] = {
                    "id": str(result.get("id", ""))[:80] if isinstance(result, dict) else "",
                    "title": str(result.get("title", ""))[:120] if isinstance(result, dict) else "",
                }
                target["updated_at"] = int(time.time())
                self._write(current)
                return {"approval": dict(target), "result": result}
        raise RuntimeError("Approval record disappeared during application")
