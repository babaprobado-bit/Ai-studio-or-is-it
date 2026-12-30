from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

REPO_LIB = Path(__file__).resolve().parents[1] / "config" / "includes.chroot" / "usr" / "local" / "share" / "pocketpc"
LIB = Path(os.environ.get("POCKETPC_LIB_DIR", str(REPO_LIB)))
KERNEL_LIB = Path(__file__).resolve().parents[1] / "config" / "includes.chroot" / "usr" / "local" / "lib" / "pocketpc-ai"
sys.path.insert(0, str(LIB))

from pocketpc_control_client import PocketPcControlClient, validate_target, validate_action_suggestion
from pocketpc_social_studio import CreatorDraftStore, build_creator_prompt


class CreatorStudioTests(unittest.TestCase):
    def test_all_creator_modes_have_distinct_safe_prompts(self):
        what_if = build_creator_prompt("What If", "Yağmur hiç yağmasaydı?")
        town = build_creator_prompt("In My Town", "Adana'da kitap festivali")
        clips = build_creator_prompt("Clips", "Kendi çektiğim gezi videosu")
        self.assertIn("varsayımsal", what_if)
        self.assertIn("[DOĞRULA]", town)
        self.assertIn("video dosyasını kesmez", clips)

    def test_prompt_rejects_empty_idea_and_unknown_mode(self):
        with self.assertRaises(ValueError):
            build_creator_prompt("What If", " ")
        with self.assertRaises(ValueError):
            build_creator_prompt("Other", "Bir fikir")

    def test_drafts_are_local_and_private(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "creator" / "drafts.json"
            store = CreatorDraftStore(path)
            row = store.save("What If", "Bir fikir", "Başlık ve sahne planı")
            self.assertEqual(row["mode"], "what_if")
            self.assertEqual(store.list()[0]["content"], "Başlık ve sahne planı")
            self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)


class PocketPcControlClientTests(unittest.TestCase):
    PIN = "A" * 64

    def test_private_lan_target_is_accepted(self):
        host, pin, code = validate_target("https://192.168.1.20:8787", self.PIN, "123456")
        self.assertEqual((host, pin, code), ("192.168.1.20", self.PIN, "123456"))

    def test_public_or_invalid_targets_are_rejected(self):
        bad = [
            ("http://192.168.1.20:8787", self.PIN, "123456"),
            ("https://8.8.8.8:8787", self.PIN, "123456"),
            ("https://127.0.0.1:8787", self.PIN, "123456"),
            ("https://192.168.1.20:8080", self.PIN, "123456"),
            ("https://192.168.1.20:8787/path", self.PIN, "123456"),
            ("https://192.168.1.20:8787", "bad-pin", "123456"),
            ("https://192.168.1.20:8787", self.PIN, "12"),
        ]
        for target in bad:
            with self.subTest(target=target):
                with self.assertRaises(ValueError):
                    validate_target(*target)

    def test_client_allows_only_paired_read_and_agent_shield_routes(self):
        self.assertIn(("POST", "/api/read/screenshot"), PocketPcControlClient.ALLOWED)
        self.assertIn(("POST", "/api/read/windows"), PocketPcControlClient.ALLOWED)
        self.assertTrue(PocketPcControlClient.request_is_allowed("POST", "/api/actions/propose"))
        action_id = "12345678-1234-1234-1234-123456789abc"
        for operation in ("approve", "deny", "cancel", "execute"):
            self.assertTrue(PocketPcControlClient.request_is_allowed("POST", f"/api/actions/{action_id}/{operation}"))
        self.assertFalse(PocketPcControlClient.request_is_allowed("GET", f"/api/actions/{action_id}/execute"))
        self.assertFalse(PocketPcControlClient.request_is_allowed("POST", "/api/actions/not-a-uuid/execute"))
        self.assertFalse(PocketPcControlClient.request_is_allowed("POST", "/api/terminal"))
        client = PocketPcControlClient()
        with self.assertRaises(ValueError):
            client._request("POST", "/api/terminal", {})

    def test_proposal_revalidates_against_original_task_context(self):
        client = PocketPcControlClient()
        client.token = "paired-token"
        calls = []
        client._request = lambda method, path, payload=None, auth=True: calls.append(
            (method, path, payload)
        ) or {"proposal": {"status": "pending"}}
        suggestion = {
            "summary": "Click at the coordinates explicitly supplied by the user.",
            "tool": "mouse_click",
            "args": {"x": 1200, "y": 900},
        }

        with self.assertRaises(ValueError):
            client.propose_action(
                suggestion, task="click the button", window_text="Browser"
            )
        self.assertEqual(calls, [], "invalid task context must not reach AgentShield")

        with self.assertRaises(ValueError):
            client.propose_action(
                suggestion, task="click x=1200 y=900", window_text="Windows PowerShell"
            )
        self.assertEqual(calls, [], "terminal-window suggestions must be blocked")

        client.propose_action(
            suggestion, task="click x=1200 y=900", window_text="Browser"
        )
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1], "/api/actions/propose")
        self.assertEqual(calls[0][2]["args"], {
            "x": 1200, "y": 900, "button": "left", "click_count": 1
        })

    def test_model_action_suggestion_is_strictly_validated(self):
        valid = validate_action_suggestion({
            "summary": "Click at the coordinates explicitly supplied by the user.",
            "tool": "mouse_click", "args": {"x": 1200, "y": 900}
        }, task="click x=1200 y=900")
        self.assertEqual(valid["args"], {"x": 1200, "y": 900, "button": "left", "click_count": 1})
        none = validate_action_suggestion({"summary": "Coordinates are missing.", "tool": "none", "args": {}})
        self.assertEqual(none["tool"], "none")
        invalid = [
            {"summary": "bad", "tool": "shell", "args": {"command": "whoami"}},
            {"summary": "bad", "tool": "mouse_click", "args": {"x": 20000, "y": 1}},
            {"summary": "bad", "tool": "type_text", "args": {"text": ""}},
            {"summary": "bad", "tool": "key_press", "args": {"key": "NotAKey"}},
            {"summary": "bad", "tool": "mouse_click", "args": {"x": 1, "y": 2, "extra": True}},
        ]
        for item in invalid:
            with self.subTest(item=item):
                with self.assertRaises(ValueError):
                    validate_action_suggestion(item)
        with self.assertRaises(ValueError):
            validate_action_suggestion({"summary": "invented", "tool": "mouse_click", "args": {"x": 500, "y": 600}}, task="click the button")
        with self.assertRaises(ValueError):
            validate_action_suggestion({"summary": "invented text", "tool": "type_text", "args": {"text": "secret"}}, task="type hello")
        with self.assertRaises(ValueError):
            validate_action_suggestion({"summary": "terminal window", "tool": "key_press", "args": {"key": "Enter"}}, task="press Enter", window_text="Windows PowerShell")


class PocketPcShellIntegrationTests(unittest.TestCase):
    def test_visible_desktop_branding_uses_ai_os(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn('self.title("AI OS")', source)
        self.assertIn('self.label(side, "AI OS"', source)
        self.assertIn("AI OS  /  AI WORKSPACE", source)
        self.assertNotIn('self.title("PocketPC OS")', source)
        self.assertNotIn("on-device PocketPC Kernel", source)

    def test_dashboard_opens_real_workspaces(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn("self.show_ai_team, CYAN", source)
        self.assertIn("self.open_pocketpc_control, GREEN", source)
        self.assertNotIn('self.button(side, "◉   Social Media Studio"', source)
        self.assertNotIn('"Social Media Studio",\n            "Create and manage social content', source)

    def test_social_generation_only_uses_local_models(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn('provider != "llama.cpp"', source)
        self.assertIn('"use_memory": False', source)
        self.assertIn('self.api_request("/v1/chat"', source)

    def test_task_manager_has_a_real_package_and_launcher(self):
        shell = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        packages = (Path(__file__).resolve().parents[1] / "config" /
                    "package-lists" / "pocketpc.list.chroot").read_text(encoding="utf-8")
        self.assertIn("xfce4-taskmanager", packages.splitlines())
        self.assertIn('("Task Manager", "System"', shell)
        self.assertIn('"xfce4-taskmanager"', shell)

    def test_control_panel_handles_bridge_image_formats(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn('"image/jpeg"', source)
        self.assertIn('"image/webp"', source)
        self.assertIn("Image.Resampling.LANCZOS", source)
        package_list = (Path(__file__).resolve().parents[1] / "config" /
                        "package-lists" / "pocketpc.list.chroot")
        package_text = package_list.read_text(encoding="utf-8")
        self.assertIn("python3-pil", package_text)

    def test_control_ui_uses_separate_suggest_propose_approve_apply_steps(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        for name in ("suggest_control_action", "propose_control_action", "approve_control_action", "apply_control_action"):
            self.assertIn(f"def {name}(self):", source)
        self.assertIn('"/v1/chat"', source)
        self.assertIn('"use_memory": False', source)
        control_client_source = (LIB / "pocketpc_control_client.py").read_text(encoding="utf-8")
        self.assertIn('"/api/actions/propose"', control_client_source)
        self.assertIn("task=task, window_text=window_text", source)
        self.assertIn("self.control_suggestion_task = task", source)
        self.assertIn("current_task != task or self.control_last_windows != window_text", source)
        self.assertIn('proposal_status in ("pending", "approved")', source)
        self.assertIn("ekran piksellerini görmez", source)
        self.assertNotIn("/api/terminal", source)



    def test_ai_team_workspace_exposes_harness_event_timeline(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn('"◎   AI Team"', source)
        self.assertIn('def show_ai_team(self):', source)
        self.assertIn('self.api_request("/v1/agents/runs"', source)
        self.assertIn('self.api_request(\n                    "/v1/agents/run"', source)
        self.assertIn('def _render_ai_team_run(self, row):', source)
        for event_type in (
            "agent_started", "stage_started", "model_attempt_started",
            "model_attempt_succeeded", "model_attempt_failed",
            "stage_blocked", "stage_completed", "agent_completed", "agent_failed"
        ):
            self.assertIn('"' + event_type + '"', source)

    def test_ai_team_timeline_displays_model_selection_and_failover_reasons(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        for field in (
            "route_reason", "candidate_rank", "candidate_count", "affinity_rank",
            "priority", "local_model", "failover_enabled", "backup_provider",
            "backup_model", "fallback_from", "fallback_reason",
        ):
            self.assertIn('"' + field + '"', source)
        self.assertIn('"selection reason"', source)
        self.assertIn('"fallback reason"', source)

    def test_ai_team_workspace_supports_legacy_runs_without_event_history(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn('Bu eski çalışmada olay günlüğü bulunmuyor.', source)
        self.assertIn('events = row.get("events", [])', source)
        self.assertIn('self.after(1800, self.refresh_ai_team)', source)

    def test_ai_team_workspace_exposes_cancel_and_resume_controls(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        kernel = (KERNEL_LIB / "pocketpc_ai_kernel.py").read_text(encoding="utf-8")
        self.assertIn('"Cancel selected run"', source)
        self.assertIn('"Resume from failed stage"', source)
        self.assertIn('def cancel_ai_team_run(self):', source)
        self.assertIn('def retry_ai_team_run(self):', source)
        self.assertIn('/v1/agents/runs/" + ident + "/cancel', source)
        self.assertIn('/v1/agents/runs/" + ident + "/retry', source)
        self.assertIn('self.ai_team_cancel_button.config(state=tk.NORMAL if cancel_ready else tk.DISABLED)', source)
        self.assertIn('self.ai_team_retry_button.config(state=tk.NORMAL if retry_ready else tk.DISABLED)', source)
        self.assertIn('agent_orchestrator.cancel(parts[3],d.get("confirm") is True)', kernel)
        self.assertIn('agent_orchestrator.retry(parts[3],router,tasks,memory_rows,stage_id=d.get("stage_id"))', kernel)
        self.assertIn('agent-[a-f0-9]{12}', kernel)

    def test_ai_team_workspace_supports_explicit_selected_stage_retry(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        kernel = (KERNEL_LIB / "pocketpc_ai_kernel.py").read_text(encoding="utf-8")
        orchestrator = (Path(__file__).resolve().parents[1] / "config" /
                        "includes.chroot" / "usr" / "local" / "lib" /
                        "pocketpc-ai" / "pocketpc_agent_orchestrator.py").read_text(encoding="utf-8")
        self.assertIn('self.ai_team_retry_stage = ttk.Combobox(', source)
        self.assertIn('def retry_ai_team_stage(self):', source)
        self.assertIn('"stage_id"] = stage_id', source)
        self.assertIn('Earlier completed stages and the event history will be preserved.', source)
        self.assertIn('agent_orchestrator.retry(parts[3],router,tasks,memory_rows,stage_id=d.get("stage_id"))', kernel)
        self.assertIn('"agent_stage_retry_requested"', orchestrator)
        self.assertIn('"invalidated_stage_count"', orchestrator)
        self.assertIn('item["stages"] = completed[:start_index]', orchestrator)
        self.assertIn('self.ai_team_retry_stage_choices = choices', source)
        self.assertIn('"agent_stage_retry_requested": "Selected stage retry requested · downstream outputs replaced"', source)

if __name__ == "__main__":
    unittest.main()
