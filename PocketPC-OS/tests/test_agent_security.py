import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"))
from pocketpc_agent_security import AgentShield, ApprovalManager

class AgentSecurityTests(unittest.TestCase):
    def test_shield_blocks_secret_assignment(self):
        result = AgentShield.scan("api_key=abcdefghijk12345")
        self.assertTrue(result["blocked"])
        self.assertEqual(result["findings"][0]["rule_id"], "secret-assignment")

    def test_unknown_action_is_not_allowlisted(self):
        with tempfile.TemporaryDirectory() as folder:
            manager = ApprovalManager(Path(folder) / "approvals.json")
            with self.assertRaises(PermissionError):
                manager.propose("shell.exec", {"command": "echo test"})

    def test_proposal_starts_pending(self):
        with tempfile.TemporaryDirectory() as folder:
            manager = ApprovalManager(Path(folder) / "approvals.json")
            row = manager.propose("memory.save", {"title": "Test", "content": "safe content"})
            self.assertEqual(row["status"], "pending")

    def test_secrets_are_blocked_in_proposal(self):
        with tempfile.TemporaryDirectory() as folder:
            manager = ApprovalManager(Path(folder) / "approvals.json")
            with self.assertRaises(PermissionError):
                manager.propose("memory.save", {"title": "Token", "content": "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456"})

    def test_approve_requires_explicit_confirmation(self):
        with tempfile.TemporaryDirectory() as folder:
            manager = ApprovalManager(Path(folder) / "approvals.json")
            row = manager.propose("memory.save", {"title": "Test", "content": "safe"})
            with self.assertRaises(PermissionError):
                manager.approve(row["id"], False)

    def test_apply_requires_prior_approval(self):
        with tempfile.TemporaryDirectory() as folder:
            manager = ApprovalManager(Path(folder) / "approvals.json")
            row = manager.propose("memory.save", {"title": "Test", "content": "safe"})
            with self.assertRaises(PermissionError):
                manager.apply(row["id"], True, lambda action, args: {"id": "x"})

    def test_apply_is_separate_and_single_use(self):
        with tempfile.TemporaryDirectory() as folder:
            manager = ApprovalManager(Path(folder) / "approvals.json")
            row = manager.propose("memory.save", {"title": "Test", "content": "safe"})
            manager.approve(row["id"], True)
            called = []
            result = manager.apply(row["id"], True, lambda action, args: called.append((action, args)) or {"id": "mem-1", "title": args["title"]})
            self.assertEqual(result["approval"]["status"], "applied")
            self.assertEqual(len(called), 1)
            with self.assertRaises(PermissionError):
                manager.apply(row["id"], True, lambda action, args: {"id": "duplicate"})

    def test_approval_ledger_persists_privately(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "approvals.json"
            manager = ApprovalManager(path)
            manager.propose("memory.save", {"title": "Test", "content": "safe"})
            self.assertEqual(ApprovalManager(path).list()[0]["status"], "pending")
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)

if __name__ == "__main__":
    unittest.main()
