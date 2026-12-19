import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

LIB = Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"
sys.path.insert(0, str(LIB))
import pocketpc_model_manager as model_module
from pocketpc_ai_kernel import TaskManager

class TaskManagerTests(unittest.TestCase):
    def test_task_persists_and_transitions(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"tasks.json"
            manager=TaskManager(path)
            row=manager.create("persist me","test")
            manager.claim(row["id"])
            manager.progress(row["id"],42,"working")
            restored=TaskManager(path)
            item=restored.list()[0]
            self.assertEqual(item["status"],"failed")
            self.assertIn("restarted",item["detail"].lower())
            self.assertEqual(path.stat().st_mode&0o777,0o600)

    def test_queued_tasks_survive_restart(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"tasks.json"
            row=TaskManager(path).create("queued")
            self.assertEqual(TaskManager(path).list()[0]["id"],row["id"])

    def test_only_queued_tasks_can_be_cancelled(self):
        with tempfile.TemporaryDirectory() as folder:
            manager=TaskManager(Path(folder)/"tasks.json")
            row=manager.create("queued")
            manager.cancel(row["id"],True)
            self.assertEqual(manager.list()[0]["status"],"cancelled")

    def test_cancel_requires_confirmation(self):
        with tempfile.TemporaryDirectory() as folder:
            manager=TaskManager(Path(folder)/"tasks.json")
            row=manager.create("queued")
            with self.assertRaises(PermissionError):
                manager.cancel(row["id"],False)

class ModelManagerTests(unittest.TestCase):
    def test_pull_requires_confirmation_and_allowlist(self):
        with tempfile.TemporaryDirectory() as folder:
            manager=TaskManager(Path(folder)/"tasks.json")
            models=model_module.ModelManager(manager, model_dir=Path(folder)/"models")
            with self.assertRaises(PermissionError):
                models.pull("qwen2.5-0.5b-instruct-q4_k_m",False)
            with self.assertRaises(PermissionError):
                models.pull("unknown:latest",True)

    def test_catalog_is_bounded(self):
        with tempfile.TemporaryDirectory() as folder:
            manager=TaskManager(Path(folder)/"tasks.json")
            catalog=model_module.ModelManager(manager, model_dir=Path(folder)/"models").catalog()
            self.assertEqual({x["id"] for x in catalog},{"qwen2.5-0.5b-instruct-q4_k_m","qwen2.5-1.5b-instruct-q4_k_m"})

if __name__ == "__main__":
    unittest.main()
