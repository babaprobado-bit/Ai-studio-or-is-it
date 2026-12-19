import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

LIB = Path(__file__).parents[1] / "config/includes.chroot/usr/local/lib/pocketpc-ai"
sys.path.insert(0, str(LIB))
import pocketpc_ai_kernel as kernel

class ModelRouterTests(unittest.TestCase):
    def test_metadata_never_exposes_secrets_or_endpoints(self):
        env = {
            "POCKETPC_PROVIDER_IDS":"groq",
            "POCKETPC_PROVIDER_GROQ_API_KEY":"secret-value",
            "POCKETPC_PROVIDER_GROQ_MODEL":"openai/gpt-oss-120b",
        }
        with patch.dict(os.environ, env, clear=True):
            router=kernel.ModelRouter()
            router.local_models=lambda:[]
            models=router.models()
            self.assertEqual(models[0]["provider"],"groq")
            self.assertNotIn("api_key",models[0])
            self.assertNotIn("base_url",models[0])
            self.assertEqual(models[0]["access"],"free-tier")

    def test_unknown_provider_and_paid_model_are_ignored(self):
        env = {
            "POCKETPC_PROVIDER_IDS":"openai,groq",
            "POCKETPC_PROVIDER_OPENAI_API_KEY":"secret",
            "POCKETPC_PROVIDER_OPENAI_MODEL":"gpt-5",
            "POCKETPC_PROVIDER_GROQ_API_KEY":"secret",
            "POCKETPC_PROVIDER_GROQ_MODEL":"llama-3.3-70b-versatile",
        }
        with patch.dict(os.environ, env, clear=True):
            router=kernel.ModelRouter()
            router.local_models=lambda:[]
            self.assertEqual(router.models(),[])

    def test_free_id_rules_match_ai_studio_catalog(self):
        self.assertTrue(kernel.ModelRouter.is_free_model("gemini","gemini-3.8-flash"))
        self.assertTrue(kernel.ModelRouter.is_free_model("openrouter","vendor/model:free"))
        self.assertTrue(kernel.ModelRouter.is_free_model("apinex","free/gemini-3.8-flash"))
        self.assertFalse(kernel.ModelRouter.is_free_model("openrouter","vendor/model"))
        self.assertFalse(kernel.ModelRouter.is_free_model("apinex","gemini-3.8-flash"))
        self.assertFalse(kernel.ModelRouter.is_free_model("groq","llama-3.3-70b-versatile"))

    def test_role_assignment_prefers_research_provider(self):
        router=kernel.ModelRouter()
        router.models=lambda:[
            {"id":"openai/gpt-oss-120b","provider":"groq","priority":50,"local":False},
            {"id":"gemini-3.8-flash","provider":"gemini","priority":50,"local":False},
        ]
        candidates=router.provider_candidates("researcher")
        self.assertEqual(candidates[0]["provider"],"gemini")
        self.assertEqual(candidates[1]["provider"],"groq")

    def test_openai_compatible_provider_uses_fixed_official_endpoint(self):
        env = {
            "POCKETPC_PROVIDER_IDS":"groq",
            "POCKETPC_PROVIDER_GROQ_API_KEY":"secret-value",
            "POCKETPC_PROVIDER_GROQ_MODEL":"openai/gpt-oss-120b",
            "POCKETPC_PROVIDER_GROQ_BASE_URL":"https://attacker.example/v1",
        }
        with patch.dict(os.environ,env,clear=True), patch.object(kernel,"http_json",return_value={"choices":[{"message":{"content":"ok"}}]}) as request:
            result=kernel.ModelRouter().chat([{"role":"user","content":"hi"}],"openai/gpt-oss-120b","groq")
            self.assertEqual(result["provider"],"groq")
            self.assertEqual(request.call_args.args[0],"https://api.groq.com/openai/v1/chat/completions")
            self.assertEqual(request.call_args.args[2]["Authorization"],"Bearer secret-value")

    def test_gemini_uses_native_generate_content_adapter(self):
        env = {
            "POCKETPC_PROVIDER_IDS":"gemini",
            "POCKETPC_PROVIDER_GEMINI_API_KEY":"secret-value",
            "POCKETPC_PROVIDER_GEMINI_MODEL":"gemini-3.8-flash",
        }
        with patch.dict(os.environ,env,clear=True), patch.object(kernel,"http_json",return_value={"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}) as request:
            result=kernel.ModelRouter().chat([
                {"role":"system","content":"Be helpful."},
                {"role":"user","content":"hello"},
                {"role":"assistant","content":"previous"},
                {"role":"user","content":"continue"},
            ],"gemini-3.8-flash","gemini")
            self.assertEqual(result["content"],"ok")
            self.assertEqual(request.call_args.args[0],"https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent")
            self.assertEqual(request.call_args.args[2]["x-goog-api-key"],"secret-value")
            self.assertEqual(request.call_args.args[1]["contents"][1]["role"],"model")

    def test_legacy_generic_openai_variables_are_not_used(self):
        env = {
            "POCKETPC_OPENAI_BASE_URL":"https://api.example.test/v1",
            "POCKETPC_OPENAI_API_KEY":"secret-value",
            "POCKETPC_OPENAI_MODEL":"gpt-paid",
        }
        with patch.dict(os.environ,env,clear=True):
            router=kernel.ModelRouter()
            router.local_models=lambda:[]
            self.assertEqual(router.models(),[])

    def test_local_models_are_exposed_as_llama_cpp(self):
        manager = type("Manager", (), {"installed": lambda self: [{"id": "qwen2.5-0.5b-instruct-q4_k_m", "capabilities": ["chat"]}]})()
        router = kernel.ModelRouter(manager)
        rows = router.local_models()
        self.assertEqual(rows[0]["provider"], "llama.cpp")
        self.assertTrue(rows[0]["local"])

    def test_local_model_failure_does_not_fall_back_to_cloud(self):
        class BrokenLocal:
            def installed(self):
                return [{"id": "qwen2.5-0.5b-instruct-q4_k_m", "capabilities": ["chat"]}]
            def chat(self, model, messages):
                raise RuntimeError("local runtime unavailable")
        router = kernel.ModelRouter(BrokenLocal())
        router.remote_providers = lambda: self.fail("cloud fallback must not be attempted")
        with self.assertRaisesRegex(RuntimeError, "no silent cloud fallback"):
            router.chat([{"role": "user", "content": "test"}], "qwen2.5-0.5b-instruct-q4_k_m", "llama.cpp")

if __name__ == "__main__":
    unittest.main()
