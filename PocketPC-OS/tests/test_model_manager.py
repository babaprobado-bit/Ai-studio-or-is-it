import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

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

if __name__ == "__main__":
    unittest.main()
