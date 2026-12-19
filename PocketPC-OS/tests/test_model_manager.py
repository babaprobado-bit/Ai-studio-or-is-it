import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

LIB = Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"
import sys
sys.path.insert(0, str(LIB))
import pocketpc_model_manager as models

class ModelManagerTests(unittest.TestCase):
    def test_catalog_is_fixed_and_does_not_expose_download_urls(self):
        manager = models.ModelManager(Mock(), model_dir=tempfile.mkdtemp())
        rows = manager.catalog()
        self.assertEqual(len(rows), 2)
        self.assertTrue(all("url" not in row and "sha256" not in row for row in rows))
        self.assertTrue(all(row["id"] in models.MODEL_CATALOG for row in rows))

    def test_download_progress_uses_content_length_and_reserves_verification(self):
        self.assertEqual(models.ModelManager._download_progress(50, 100), 47)
        self.assertEqual(models.ModelManager._download_progress(100, 100), 95)
        self.assertLessEqual(models.ModelManager._download_progress(1024 * 1024 * 100, 0), 90)

    def test_download_requires_explicit_confirmation(self):
        manager = models.ModelManager(Mock(), model_dir=tempfile.mkdtemp())
        with self.assertRaises(PermissionError):
            manager.pull("qwen2.5-0.5b-instruct-q4_k_m", confirm=False)

    def test_unknown_model_is_rejected(self):
        manager = models.ModelManager(Mock(), model_dir=tempfile.mkdtemp())
        with self.assertRaises(PermissionError):
            manager.pull("https://example.invalid/model.gguf", confirm=True)

    def test_installed_requires_gguf_magic(self):
        root = Path(tempfile.mkdtemp())
        manager = models.ModelManager(Mock(), model_dir=root)
        path = manager.model_path("qwen2.5-0.5b-instruct-q4_k_m")
        path.write_bytes(b"NOPE" + b"x" * (1024 * 1024))
        self.assertEqual(manager.installed(), [])
        path.write_bytes(b"GGUF" + b"x" * (1024 * 1024))
        self.assertEqual(manager.installed()[0]["provider"], "llama.cpp")

    def test_server_startup_health_check_runs_under_model_lock(self):
        root = Path(tempfile.mkdtemp())
        manager = models.ModelManager(Mock(), model_dir=root, server_binary="/fake/llama-server")
        model = "qwen2.5-0.5b-instruct-q4_k_m"
        model_file = manager.model_path(model)
        model_file.write_bytes(b"GGUF" + b"x" * (1024 * 1024))

        class FakeProcess:
            def poll(self):
                return None
            def terminate(self):
                pass
            def wait(self, timeout=None):
                return 0
            def kill(self):
                pass

        process = FakeProcess()
        def health_check():
            self.assertTrue(manager.lock._is_owned())
            return True

        manager._server_ready = health_check
        with patch.object(models.os.path, "isfile", return_value=True), \
             patch.object(models.os, "access", return_value=True), \
             patch.object(models.subprocess, "Popen", return_value=process):
            manager.ensure_server(model)
        self.assertIs(manager.process, process)
        self.assertEqual(manager.active_model, model)

    def test_chat_holds_model_lock_until_completion_request_finishes(self):
        manager = models.ModelManager(Mock(), model_dir=tempfile.mkdtemp())
        model = "qwen2.5-0.5b-instruct-q4_k_m"
        manager.ensure_server = Mock(
            side_effect=lambda selected: self.assertTrue(manager.lock._is_owned())
        )

        class FakeResponse:
            status = 200
            def __enter__(self):
                return self
            def __exit__(self, exc_type, exc, tb):
                return False
            def read(self, limit):
                return json.dumps({
                    "choices": [{"message": {"content": "hello"}}]
                }).encode("utf-8")

        def fake_urlopen(request, timeout):
            self.assertTrue(manager.lock._is_owned())
            self.assertEqual(timeout, 180)
            return FakeResponse()

        with patch.object(models, "urlopen", side_effect=fake_urlopen):
            result = manager.chat(model, [{"role": "user", "content": "hi"}])
        self.assertEqual(result["content"], "hello")
        manager.ensure_server.assert_called_once_with(model)

if __name__ == "__main__":
    unittest.main()

