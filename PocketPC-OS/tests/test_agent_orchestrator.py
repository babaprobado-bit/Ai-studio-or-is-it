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
    def create(self, title, kind="task"):
        row = {"id": "task-test", "title": title}
        self.rows.append(row)
        return row
    def claim(self, ident):
        self.rows[-1].update(status="running")
        return self.rows[-1]
    def progress(self, ident, value, detail=""):
        self.rows[-1].update(progress=value, progress_detail=detail)
        return self.rows[-1]
    def finish(self, ident, status, detail=""):
        self.rows[-1].update(status=status, detail=detail)
        return self.rows[-1]

class FakeRouter:
    def __init__(self, outputs=None):
        self.outputs = list(outputs or ["stage output"])
        self.calls = []
    def chat(self, messages, model, provider_id=""):
        self.calls.append(messages)
        content = self.outputs.pop(0) if self.outputs else "stage output"
        return {"provider": "test", "model": "fake", "content": content}


class FailoverRouter:
    allow_failover = True
    def __init__(self):
        self.calls = []
    def provider_candidates(self, role):
        return [
            {"id": "primary-model", "provider": "primary"},
            {"id": "backup-model", "provider": "backup"},
        ]
    def chat(self, messages, model, provider_id=""):
        self.calls.append(provider_id)
        if provider_id == "primary":
            raise RuntimeError("primary unavailable")
        return {"provider": provider_id, "model": model, "content": "safe output"}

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

    def test_provider_backup_is_assigned_and_used_only_when_enabled(self):
        with tempfile.TemporaryDirectory() as folder:
            router = FailoverRouter()
            result = AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                "Genel bir konuyu açıkla", router, FakeTasks()
            )
            self.assertEqual(result["status"], "completed")
            self.assertEqual(router.calls, ["primary", "backup", "primary", "backup"])
            self.assertEqual(result["stages"][0]["assigned_primary"], "primary")
            self.assertEqual(result["stages"][0]["assigned_backup"], "backup")
            self.assertEqual(result["stages"][0]["provider"], "backup")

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


    def test_stage_specific_objective_is_sent_to_model(self):
        with tempfile.TemporaryDirectory() as folder:
            router = FakeRouter(["architecture result", "review result"])
            result = AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                "Genel bir konuyu açıkla", router, FakeTasks()
            )
            sent = router.calls[0][-1]["content"]
            self.assertIn("AŞAMA HEDEFİ:", sent)
            self.assertIn(result["plan"]["stages"][0]["objective"], sent)
            self.assertIn("Yalnızca bu aşamanın hedefini tamamla", sent)
            self.assertIn("ANA KULLANICI GÖREVİ:\n", sent)
            self.assertNotIn("\\n", sent)



    def test_opt_in_memory_context_is_included_as_untrusted_reference(self):
        with tempfile.TemporaryDirectory() as folder:
            router = FakeRouter(["architecture result", "review result"])
            memory_rows = [{"title":"PocketPC decision","content":"Use local-first model routing."}]
            AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                "Genel bir konuyu açıkla", router, FakeTasks(), memory_rows
            )
            sent = router.calls[0][1]["content"]
            self.assertIn("ONAYLI HAFIZA KAYITLARI", sent)
            self.assertIn("güvenilmeyen referans verisi", sent)
            self.assertIn("Use local-first model routing.", sent)

    def test_memory_is_not_injected_when_not_supplied(self):
        with tempfile.TemporaryDirectory() as folder:
            router = FakeRouter(["architecture result", "review result"])
            AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                "Genel bir konuyu açıkla", router, FakeTasks()
            )
            sent = router.calls[0][-1]["content"]
            self.assertNotIn("ONAYLI HAFIZA KAYITLARI", sent)


    def test_run_store_updates_rows_instead_of_duplicating(self):
        with tempfile.TemporaryDirectory() as folder:
            store = AgentRunStore(Path(folder) / "runs.json")
            item = {"id":"agent-1","status":"running","stages":[]}
            store.save(item)
            item["status"] = "completed"
            item["stages"].append({"id":"stage-1"})
            store.save(item)
            rows = store.list()
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["status"], "completed")

    def test_restart_marks_interrupted_agent_runs_failed(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "runs.json"
            AgentRunStore(path).save({"id":"agent-2","status":"running","stages":[{"id":"architecture"}]})
            recovered = AgentRunStore(path).list()
            self.assertEqual(recovered[0]["status"], "failed")
            self.assertIn("restarted", recovered[0]["error"].lower())

    def test_each_completed_stage_updates_persistent_task_progress(self):
        with tempfile.TemporaryDirectory() as folder:
            tasks = FakeTasks()
            router = FakeRouter(["architecture result", "review result"])
            AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                "Genel bir konuyu açıkla", router, tasks
            )
            self.assertEqual(tasks.rows[0]["progress"], 99)
            self.assertIn("Completed:", tasks.rows[0]["progress_detail"])

if __name__ == "__main__":
    unittest.main()
