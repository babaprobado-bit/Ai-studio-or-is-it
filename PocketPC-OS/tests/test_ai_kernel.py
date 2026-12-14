import importlib.util,sys,tempfile,unittest
from pathlib import Path
kernel_path=Path(__file__).parents[1]/"config/includes.chroot/usr/local/lib/pocketpc-ai/pocketpc_ai_kernel.py"
sys.path.insert(0,str(kernel_path.parent))
sys.path.insert(0,str(Path(__file__).parents[1]/"config/includes.chroot/usr/local/lib/pocketpc-ai"))
spec=importlib.util.spec_from_file_location("kernel",kernel_path)
k=importlib.util.module_from_spec(spec);spec.loader.exec_module(k)
class KernelTests(unittest.TestCase):
 def test_context_filters_tool_role(self):
  self.assertEqual([x["role"] for x in k.ContextManager.build([{"role":"tool","content":"x"}],"hello")],["user"])
 def test_memory_consent(self):
  with tempfile.TemporaryDirectory() as d:
   with self.assertRaises(PermissionError):k.MemoryManager(Path(d)/"m").save("a","b",False)
 def test_secret_rejection(self):
  with tempfile.TemporaryDirectory() as d:
   with self.assertRaises(ValueError):k.MemoryManager(Path(d)/"m").save("x","api_key=abcdefghijk12345",True)
 def test_memory_permissions(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/"m";m=k.MemoryManager(p);m.save("p","safe",True);self.assertEqual(p.stat().st_mode&0o777,0o600)
 def test_tool_allowlist(self):
  with tempfile.TemporaryDirectory() as d:
   with self.assertRaises(PermissionError):k.ToolRegistry(k.MemoryManager(Path(d)/"m")).call("shell.exec",{})
 def test_task_state(self):
  with tempfile.TemporaryDirectory() as d:
   t=k.TaskManager(Path(d)/"tasks.json");x=t.create("test");t.claim(x["id"]);self.assertEqual(t.finish(x["id"],"completed")["status"],"completed")
if __name__=="__main__":unittest.main()
