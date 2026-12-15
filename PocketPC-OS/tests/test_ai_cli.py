import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch

CLI_PATH = Path(__file__).parents[1] / "config/includes.chroot/usr/local/bin/pocketpc-ai-core"
cli = types.ModuleType("pocketpc_ai_core")
cli.__file__ = str(CLI_PATH)
exec(compile(CLI_PATH.read_text(encoding="utf-8"), str(CLI_PATH), "exec"), cli.__dict__)

class PocketPCCliTests(unittest.TestCase):
    def test_only_loopback_url_is_accepted(self):
        self.assertEqual(cli.validate_base_url("http://127.0.0.1:8765"), "http://127.0.0.1:8765")
        with self.assertRaises(ValueError):
            cli.validate_base_url("http://example.com:8765")
        with self.assertRaises(ValueError):
            cli.validate_base_url("https://127.0.0.1:8765")
        with self.assertRaises(ValueError):
            cli.validate_base_url("http://127.0.0.1:8765/secret")

    def test_status_reports_health(self):
        with patch.object(cli, "request_json", return_value={"ok": True, "service": "pocketpc-ai-kernel", "version": "0.1"}):
            with patch("builtins.print") as output:
                code = cli.main(["status"])
        self.assertEqual(code, 0)
        self.assertTrue(output.called)

    def test_chat_sends_prompt_to_kernel(self):
        with patch.object(cli, "request_json", return_value={"content":"hello"}) as request:
            with patch("builtins.print"):
                code = cli.main(["chat", "merhaba"])
        self.assertEqual(code, 0)
        self.assertEqual(request.call_args.args[1], "/v1/chat")
        self.assertEqual(request.call_args.args[2]["prompt"], "merhaba")

    def test_model_command_never_prints_secret_fields(self):
        with patch.object(cli, "request_json", return_value={"models":[{"id":"gemini-3.8-flash","provider":"gemini","api_key":"secret"}]}):
            with patch("builtins.print") as output:
                code = cli.main(["models"])
        self.assertEqual(code, 0)
        self.assertNotIn("secret", str(output.call_args_list))

if __name__ == "__main__":
    unittest.main()
