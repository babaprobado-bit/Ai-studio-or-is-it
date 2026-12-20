from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

REPO_LIB = Path(__file__).resolve().parents[1] / "config" / "includes.chroot" / "usr" / "local" / "share" / "pocketpc"
LIB = Path(os.environ.get("POCKETPC_LIB_DIR", str(REPO_LIB)))
sys.path.insert(0, str(LIB))

from pocketpc_control_client import PocketPcControlClient, validate_target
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

    def test_client_is_read_only_and_endpoint_allowlisted(self):
        self.assertIn(("POST", "/api/read/screenshot"), PocketPcControlClient.ALLOWED)
        self.assertIn(("POST", "/api/read/windows"), PocketPcControlClient.ALLOWED)
        self.assertNotIn(("POST", "/api/actions/propose"), PocketPcControlClient.ALLOWED)
        self.assertNotIn(("POST", "/api/actions/id/execute"), PocketPcControlClient.ALLOWED)
        client = PocketPcControlClient()
        with self.assertRaises(ValueError):
            client._request("POST", "/api/actions/propose", {})


class PocketPcShellIntegrationTests(unittest.TestCase):
    def test_dashboard_opens_real_workspaces(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn("self.open_social_studio, CYAN", source)
        self.assertIn("self.open_pocketpc_control, GREEN", source)
        self.assertIn('self.button(side, "◉   Social Media Studio", self.open_social_studio)', source)

    def test_social_generation_only_uses_local_models(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn('provider != "llama.cpp"', source)
        self.assertIn('"use_memory": False', source)
        self.assertIn('self.api_request("/v1/chat"', source)

    def test_control_panel_handles_bridge_image_formats(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn('"image/jpeg"', source)
        self.assertIn('"image/webp"', source)
        self.assertIn("Image.Resampling.LANCZOS", source)
        package_list = (Path(__file__).resolve().parents[1] / "config" /
                        "package-lists" / "pocketpc.list.chroot")
        package_text = package_list.read_text(encoding="utf-8")
        self.assertIn("python3-pil", package_text)

    def test_control_ui_explains_read_only_boundary(self):
        source = (LIB / "pocketpc_shell.py").read_text(encoding="utf-8")
        self.assertIn("AgentShield onay zinciri", source)
        self.assertIn("self.control_client.refresh", source)
        self.assertNotIn('"/api/actions/propose"', source)


if __name__ == "__main__":
    unittest.main()
