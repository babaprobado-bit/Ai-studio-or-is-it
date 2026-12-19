import ast
import unittest
from pathlib import Path

SHELL = (
    Path(__file__).parents[1]
    / "config/includes.chroot/usr/local/share/pocketpc/pocketpc_shell.py"
)


class AgentShieldDesktopTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = SHELL.read_text(encoding="utf-8")
        cls.tree = ast.parse(cls.source)
        cls.shell_class = next(
            node for node in cls.tree.body
            if isinstance(node, ast.ClassDef) and node.name == "PocketPCShell"
        )
        cls.methods = {
            node.name: node for node in cls.shell_class.body
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
        }

    def test_agent_shield_screen_is_exposed_from_desktop(self):
        self.assertIn("open_agent_shield", self.methods)
        self.assertIn("refresh_agent_shield", self.methods)
        self.assertIn("self.open_agent_shield", self.source)

    def test_approval_and_apply_each_require_a_separate_confirmation(self):
        for name in ("approve_agent_proposal", "apply_agent_proposal"):
            method = self.methods[name]
            calls = [
                node for node in ast.walk(method)
                if isinstance(node, ast.Call)
            ]
            self.assertTrue(any(
                isinstance(node.func, ast.Attribute)
                and node.func.attr == "askyesno"
                for node in calls
            ), name)
            self.assertIn('{"confirm": True}', ast.get_source_segment(self.source, method))

    def test_apply_requires_previously_approved_status(self):
        segment = ast.get_source_segment(
            self.source, self.methods["apply_agent_proposal"]
        )
        self.assertIn('row.get("status") != "approved"', segment)
        self.assertIn('/apply', segment)

    def test_agentshield_action_handlers_do_not_launch_processes(self):
        for name in ("approve_agent_proposal", "apply_agent_proposal"):
            method = self.methods[name]
            calls = [
                node for node in ast.walk(method)
                if isinstance(node, ast.Call)
            ]
            forbidden = []
            for call in calls:
                if isinstance(call.func, ast.Attribute) and call.func.attr in (
                    "Popen", "system", "exec", "spawn"
                ):
                    forbidden.append(call.func.attr)
            self.assertEqual(forbidden, [], name)


if __name__ == "__main__":
    unittest.main()
