import json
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
    ROLE_AFFINITY = {"architect": ["primary", "backup"]}
    def __init__(self):
        self.calls = []
    def provider_candidates(self, role):
        return [
            {"id": "primary-model", "provider": "primary", "priority": 90, "local": False},
            {"id": "backup-model", "provider": "backup", "priority": 60, "local": False},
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

    def test_model_route_events_explain_affinity_priority_and_fallback(self):
        with tempfile.TemporaryDirectory() as folder:
            router = FailoverRouter()
            result = AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                "Genel bir konuyu açıkla", router, FakeTasks()
            )
            events = result["events"]
            attempts = [
                event for event in events
                if event["type"] == "model_attempt_started"
                and event.get("stage_id") == "architecture"
            ]
            self.assertEqual(len(attempts), 2)
            primary, backup = attempts
            self.assertEqual(primary["provider"], "primary")
            self.assertEqual(primary["candidate_rank"], 1)
            self.assertEqual(primary["candidate_count"], 2)
            self.assertEqual(primary["affinity_rank"], 1)
            self.assertEqual(primary["priority"], 90)
            self.assertEqual(primary["backup_provider"], "backup")
            self.assertEqual(primary["backup_model"], "backup-model")
            self.assertTrue(primary["failover_enabled"])
            self.assertFalse(primary["local_model"])
            self.assertIn("role affinity #1", primary["route_reason"])

            self.assertEqual(backup["provider"], "backup")
            self.assertEqual(backup["candidate_rank"], 2)
            self.assertEqual(backup["affinity_rank"], 2)
            self.assertEqual(backup["priority"], 60)
            self.assertEqual(backup["fallback_from"], "primary/primary-model")
            self.assertEqual(backup["fallback_reason"], "RuntimeError")
            self.assertIn("backup after RuntimeError", backup["route_reason"])

    def test_empty_or_non_text_model_output_is_rejected(self):
        invalid_outputs = ["", "   ", None, [], 7, {"unexpected": "shape"}]
        for invalid_output in invalid_outputs:
            with self.subTest(invalid_output=invalid_output):
                with tempfile.TemporaryDirectory() as folder:
                    path = Path(folder) / "runs.json"
                    router = FakeRouter([invalid_output])
                    with self.assertRaises(ValueError):
                        AgentOrchestrator(AgentRunStore(path)).run(
                            "Genel bir konuyu açıkla", router, FakeTasks()
                        )
                    failed = AgentRunStore(path).list()[0]
                    self.assertEqual(failed["status"], "failed")
                    self.assertEqual(failed["failed_stage_id"], "architecture")
                    self.assertEqual(failed["stages"], [])
                    self.assertTrue(any(
                        event["type"] == "model_attempt_failed"
                        and event["error_type"] == "ValueError"
                        for event in failed["events"]
                    ))
                    self.assertFalse(any(
                        event["type"] == "model_attempt_succeeded"
                        for event in failed["events"]
                    ))

    def test_invalid_primary_text_response_uses_enabled_backup(self):
        class InvalidPrimaryRouter(FailoverRouter):
            def chat(self, messages, model, provider_id=""):
                self.calls.append(provider_id)
                if provider_id == "primary":
                    return {"provider": "primary", "model": model, "content": "  "}
                return {"provider": "backup", "model": model, "content": "backup valid output"}

        with tempfile.TemporaryDirectory() as folder:
            router = InvalidPrimaryRouter()
            result = AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                "Genel bir konuyu açıkla", router, FakeTasks()
            )
            self.assertEqual(result["status"], "completed")
            self.assertEqual(router.calls, ["primary", "backup", "primary", "backup"])
            self.assertTrue(all(stage["provider"] == "backup" for stage in result["stages"]))
            self.assertTrue(all(stage["content"] == "backup valid output" for stage in result["stages"]))
            failed = [
                event for event in result["events"]
                if event["type"] == "model_attempt_failed"
            ]
            succeeded = [
                event for event in result["events"]
                if event["type"] == "model_attempt_succeeded"
            ]
            self.assertEqual(len(failed), 2)
            self.assertTrue(all(event["error_type"] == "ValueError" for event in failed))
            self.assertEqual(len(succeeded), 2)
            self.assertTrue(all(event["provider"] == "backup" for event in succeeded))

    def test_empty_candidate_list_never_falls_back_to_unfiltered_router_default(self):
        class NoEligibleCandidates:
            allow_failover = True
            def __init__(self):
                self.chat_calls = 0
            def provider_candidates(self, role):
                return []
            def chat(self, messages, model, provider_id=""):
                self.chat_calls += 1
                return {"provider": "default", "model": "fallback", "content": "must not run"}

        with tempfile.TemporaryDirectory() as folder:
            router = NoEligibleCandidates()
            with self.assertRaisesRegex(RuntimeError, "No eligible provider"):
                AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                    "Genel bir konuyu açıkla", router, FakeTasks()
                )
            self.assertEqual(router.chat_calls, 0)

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


    def test_run_events_are_typed_sequenced_and_do_not_record_prompt_or_output(self):
        with tempfile.TemporaryDirectory() as folder:
            task_text = "PocketPC harness event trace test"
            router = FakeRouter(["private stage output", "final review output"])
            result = AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                task_text, router, FakeTasks()
            )
            events = result["events"]
            self.assertEqual(events[0]["type"], "agent_started")
            self.assertEqual(events[-1]["type"], "agent_completed")
            self.assertEqual([event["seq"] for event in events], list(range(1, len(events) + 1)))
            self.assertTrue(any(event["type"] == "stage_started" for event in events))
            self.assertTrue(any(event["type"] == "stage_completed" for event in events))
            encoded = json.dumps(events, ensure_ascii=False)
            self.assertNotIn(task_text, encoded)
            self.assertNotIn("private stage output", encoded)
            self.assertNotIn("final review output", encoded)

    def test_failed_primary_model_attempt_is_traced_before_backup_success(self):
        with tempfile.TemporaryDirectory() as folder:
            router = FailoverRouter()
            result = AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json")).run(
                "Genel bir konuyu açıkla", router, FakeTasks()
            )
            events = result["events"]
            failed = next(event for event in events if event["type"] == "model_attempt_failed")
            succeeded = next(event for event in events if event["type"] == "model_attempt_succeeded")
            self.assertEqual(failed["provider"], "primary")
            self.assertEqual(failed["error_type"], "RuntimeError")
            self.assertEqual(succeeded["provider"], "backup")
            self.assertLess(failed["seq"], succeeded["seq"])

    def test_event_history_is_bounded_and_sequence_remains_monotonic(self):
        with tempfile.TemporaryDirectory() as folder:
            store = AgentRunStore(Path(folder) / "runs.json")
            orchestrator = AgentOrchestrator(store)
            item = {"id": "agent-events", "status": "running", "events": [], "event_count": 0}
            for index in range(105):
                orchestrator._emit(
                    item, "agent_started", stage_count=index,
                    execution_mode="sequential-text-only", tools_enabled=False,
                )
            self.assertEqual(len(item["events"]), 100)
            self.assertEqual(item["events"][0]["seq"], 6)
            self.assertEqual(item["events"][-1]["seq"], 105)
            self.assertEqual(item["event_count"], 105)

    def test_cancel_stops_before_the_next_stage_and_requires_confirmation(self):
        with tempfile.TemporaryDirectory() as folder:
            store = AgentRunStore(Path(folder) / "runs.json")
            orchestrator = AgentOrchestrator(store)
            tasks = FakeTasks()
            router = FakeRouter(["architecture result", "review result"])
            original_emit = orchestrator._emit

            def cancel_after_architecture(item, event_type, **fields):
                event = original_emit(item, event_type, **fields)
                if event_type == "stage_completed" and fields.get("stage_id") == "architecture":
                    with self.assertRaises(PermissionError):
                        orchestrator.cancel(item["id"])
                    orchestrator.cancel(item["id"], confirm=True)
                return event

            orchestrator._emit = cancel_after_architecture
            result = orchestrator.run("Genel bir konuyu açıkla", router, tasks)
            self.assertEqual(result["status"], "cancelled")
            self.assertEqual(len(result["stages"]), 1)
            self.assertEqual(result["stages"][0]["id"], "architecture")
            self.assertEqual(len(router.calls), 1)
            self.assertEqual(tasks.rows[0]["status"], "cancelled")
            event_types = [event["type"] for event in result["events"]]
            self.assertIn("agent_cancel_requested", event_types)
            self.assertEqual(event_types[-1], "agent_cancelled")

    def test_retry_resumes_at_first_failed_stage_and_preserves_completed_output(self):
        class FailOnSecondCall:
            def __init__(self):
                self.calls = 0
            def chat(self, messages, model, provider_id=""):
                self.calls += 1
                if self.calls == 2:
                    raise RuntimeError("temporary provider failure")
                return {"provider": "test", "model": "fake", "content": "architecture kept"}

        with tempfile.TemporaryDirectory() as folder:
            store = AgentRunStore(Path(folder) / "runs.json")
            orchestrator = AgentOrchestrator(store)
            tasks = FakeTasks()
            with self.assertRaises(RuntimeError):
                orchestrator.run("Genel bir konuyu açıkla", FailOnSecondCall(), tasks)
            failed = store.list()[0]
            self.assertEqual(failed["status"], "failed")
            self.assertEqual([row["id"] for row in failed["stages"]], ["architecture"])
            preserved_content = failed["stages"][0]["content"]

            retry_router = FakeRouter(["review resumed"])
            resumed = orchestrator.retry(failed["id"], retry_router, tasks)
            self.assertEqual(resumed["status"], "completed")
            self.assertEqual(resumed["retry_count"], 1)
            self.assertEqual(len(retry_router.calls), 1)
            self.assertEqual(resumed["stages"][0]["content"], preserved_content)
            self.assertEqual([row["id"] for row in resumed["stages"]], ["architecture", "final-review"])
            self.assertTrue(any(event["type"] == "agent_resumed" for event in resumed["events"]))
            self.assertEqual(tasks.rows[-1]["status"], "completed")

    def test_selected_stage_retry_preserves_prefix_and_replaces_dependent_outputs(self):
        class FailOnFourthCall:
            def __init__(self):
                self.calls = 0
            def chat(self, messages, model, provider_id=""):
                self.calls += 1
                if self.calls == 4:
                    raise RuntimeError("final review provider unavailable")
                return {
                    "provider": "test", "model": "fake",
                    "content": "original output " + str(self.calls),
                }

        with tempfile.TemporaryDirectory() as folder:
            store = AgentRunStore(Path(folder) / "runs.json")
            orchestrator = AgentOrchestrator(store)
            tasks = FakeTasks()
            with self.assertRaises(RuntimeError):
                orchestrator.run("Araştır ve geliştir", FailOnFourthCall(), tasks)
            failed = store.list()[0]
            self.assertEqual(failed["status"], "failed")
            self.assertEqual(failed["failed_stage_id"], "final-review")
            self.assertEqual(
                [row["id"] for row in failed["stages"]],
                ["architecture", "research", "implementation"],
            )
            original_architecture = failed["stages"][0]["content"]
            original_research = failed["stages"][1]["content"]

            retry_router = FakeRouter([
                "replacement research", "replacement implementation", "replacement final review"
            ])
            result = orchestrator.retry(
                failed["id"], retry_router, tasks, stage_id="research"
            )
            self.assertEqual(result["status"], "completed")
            self.assertEqual(len(retry_router.calls), 3)
            self.assertEqual(result["stages"][0]["id"], "architecture")
            self.assertEqual(result["stages"][0]["content"], original_architecture)
            self.assertEqual(result["stages"][1]["id"], "research")
            self.assertEqual(result["stages"][1]["content"], "replacement research")
            self.assertNotEqual(result["stages"][1]["content"], original_research)
            self.assertEqual(
                [row["id"] for row in result["stages"]],
                ["architecture", "research", "implementation", "final-review"],
            )
            retry_event = next(
                event for event in result["events"]
                if event["type"] == "agent_stage_retry_requested"
            )
            self.assertEqual(retry_event["stage_id"], "research")
            self.assertEqual(retry_event["stage_index"], 2)
            self.assertEqual(retry_event["invalidated_stage_count"], 2)
            self.assertEqual(tasks.rows[-1]["status"], "completed")
            self.assertEqual(
                [event["seq"] for event in result["events"]],
                sorted(event["seq"] for event in result["events"]),
            )

    def test_selected_stage_retry_rejects_unreached_future_stage(self):
        class FailOnSecondCall:
            def __init__(self):
                self.calls = 0
            def chat(self, messages, model, provider_id=""):
                self.calls += 1
                if self.calls == 2:
                    raise RuntimeError("temporary failure")
                return {"provider": "test", "model": "fake", "content": "safe output"}

        with tempfile.TemporaryDirectory() as folder:
            store = AgentRunStore(Path(folder) / "runs.json")
            orchestrator = AgentOrchestrator(store)
            with self.assertRaises(RuntimeError):
                orchestrator.run("Araştır ve geliştir", FailOnSecondCall(), FakeTasks())
            failed = store.list()[0]
            with self.assertRaises(ValueError):
                orchestrator.retry(failed["id"], FakeRouter(), FakeTasks(), stage_id="implementation")
            self.assertEqual(store.get(failed["id"])["status"], "failed")

    def test_agentshield_blocked_run_cannot_be_retried(self):
        with tempfile.TemporaryDirectory() as folder:
            orchestrator = AgentOrchestrator(AgentRunStore(Path(folder) / "runs.json"))
            result = orchestrator.run(
                "Genel bir konuyu açıkla", FakeRouter(["api_key=abcdefghijk12345"]), FakeTasks()
            )
            self.assertEqual(result["status"], "blocked")
            with self.assertRaises(ValueError):
                orchestrator.retry(result["id"], FakeRouter(), FakeTasks())

if __name__ == "__main__":
    unittest.main()
