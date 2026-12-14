import os
import sys
import unittest
from unittest.mock import patch

LIB = __import__("pathlib").Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"
sys.path.insert(0, str(LIB))
import pocketpc_ai_kernel as kernel

class ModelRouterTests(unittest.TestCase):
    def test_provider_metadata_never_exposes_secrets(self):
        env = {
            "POCKETPC_PROVIDER_IDS": "groq",
            "POCKETPC_PROVIDER_GROQ_BASE_URL": "https://api.example.test/v1",
            "POCKETPC_PROVIDER_GROQ_API_KEY": "secret-value",
            "POCKETPC_PROVIDER_GROQ_MODEL": "model-a",
            "POCKETPC_PROVIDER_GROQ_NAME": "Groq Test",
            "POCKETPC_PROVIDER_GROQ_PRIORITY": "not-a-number",
        }
        with patch.dict(os.environ, env, clear=True):
            router = kernel.ModelRouter()
            router.local_models = lambda: []
            models = router.models()
            self.assertEqual(models[0]["provider"], "groq")
            self.assertNotIn("api_key", models[0])
            self.assertNotIn("base_url", models[0])
            self.assertEqual(models[0]["priority"], 50)

    def test_incomplete_or_insecure_remote_provider_is_ignored(self):
        env = {
            "POCKETPC_PROVIDER_IDS": "bad;unsafe",
            "POCKETPC_PROVIDER_BAD_BASE_URL": "http://example.test/v1",
            "POCKETPC_PROVIDER_BAD_API_KEY": "secret",
            "POCKETPC_PROVIDER_BAD_MODEL": "model",
            "POCKETPC_PROVIDER_UNSAFE_BASE_URL": "https://safe.example.test/v1",
        }
        with patch.dict(os.environ, env, clear=True):
            router = kernel.ModelRouter()
            router.local_models = lambda: []
            self.assertEqual(router.models(), [])

    def test_role_assignment_prefers_configured_role_provider(self):
        router = kernel.ModelRouter()
        router.models = lambda: [
            {"id":"model-x","provider":"groq","priority":50,"local":False},
            {"id":"model-y","provider":"gemini","priority":50,"local":False},
        ]
        candidates = router.provider_candidates("researcher")
        self.assertEqual(candidates[0]["provider"], "gemini")
        self.assertEqual(candidates[1]["provider"], "groq")

    def test_chat_uses_explicit_provider(self):
        env = {
            "POCKETPC_PROVIDER_IDS": "groq",
            "POCKETPC_PROVIDER_GROQ_BASE_URL": "https://api.example.test/v1",
            "POCKETPC_PROVIDER_GROQ_API_KEY": "secret-value",
            "POCKETPC_PROVIDER_GROQ_MODEL": "model-a",
        }
        with patch.dict(os.environ, env, clear=True), patch.object(kernel, "http_json", return_value={"choices":[{"message":{"content":"ok"}}]}) as request:
            router = kernel.ModelRouter()
            result = router.chat([{"role":"user","content":"hi"}], "model-a", "groq")
            self.assertEqual(result["provider"], "groq")
            self.assertEqual(request.call_args.args[0], "https://api.example.test/v1/chat/completions")
            self.assertEqual(request.call_args.args[2]["Authorization"], "Bearer secret-value")

if __name__ == "__main__":
    unittest.main()
