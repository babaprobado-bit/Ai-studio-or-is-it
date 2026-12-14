import sys
import tempfile
import unittest
from pathlib import Path

LIB = Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"
sys.path.insert(0, str(LIB))
from pocketpc_agent_orchestrator import AgentOrchestrator, AgentRunStore

class FakeTasks:
    def __init__(self):
        self.rows = []
    def create(self, title):
        row = {"id": "task-test", "title": title}
        self.rows.append(row)
        return row
    def finish(self, ident, status, detail=""):
        self.rows[-1].update(status=status, detail=detail)
        return self.rows[-1]

class FakeRouter:
    def __init__(self, outputs=None):
        self.outputs = list(outputs or ["stage output"])
        self.calls = []
    def chat(self, messages, model):
        self.calls.append(messages)
        content = self.outputs.pop(0) if self.outputs else "stage output"
        return {"provider": "test", "model": "fake", "content": content}

class AgentOrchestratorTests(unittest.TestCase):
    def test_plan_is_bounded_and_has_dependencies(self):
        plan = AgentOrchestrator.plan("Araştır, geliştir ve test et; güvenliği kontrol et.")
        self.assertLessEqual(plan["stage_count"], 4)
        self.assertFalse(plan["tools_enabled"])
        self.assertEqual(plan["stages"][1]["depends_on"], [plan["stages"][0]["id"]])

    def test_security_intent_uses_security_role(self):
        plan = AgentOrchestrator.plan("Gizlilik ve güvenlik izinlerini denetle")
        self.assertEqual(plan["stages"][-1]["role"], "security")

    def test_empty_and_oversized_tasks_rejected(self):
        with self.assertRaises(ValueError):
            AgentOrchestrator.plan("")
        with self.assertRaises(ValueError):
            AgentOrchestrator.plan("x" * 6001)

    def test_sequential_run_persists_result(self):
        with tempfile.TemporaryDirectory() as folder:
            store = AgentRunStore(Path(folder) / "runs.json")
            tasks = FakeTasks()
            router = FakeRouter(["plan", "review"])
            result = AgentOrchestrator(store).run("Genel bir konuyu açıkla", router, tasks)
            self.assertEqual(result["status"], "completed")
            self.assertEqual(len(router.calls), 2)
            self.assertEqual(store.list()[0]["id"], result["id"])
            self.assertEqual(tasks.rows[0]["status"], "completed")

    def test_secret_output_stops_later_stages(self):
        with tempfile.TemporaryDirectory() as folder:
            store = AgentRunStore(Path(folder) / "runs.json")
            tasks = FakeTasks()
            router = FakeRouter(["api_key=abcdefghijk12345"])
            result = AgentOrchestrator(store).run("Genel bir konuyu açıkla", router, tasks)
            self.assertEqual(result["status"], "blocked")
            self.assertEqual(len(router.calls), 1)
            self.assertNotIn("content", result["stages"][0])

    def test_agent_run_store_is_private(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "runs.json"
            AgentRunStore(path).save({"id": "run-1"})
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)

if __name__ == "__main__":
    unittest.main()
