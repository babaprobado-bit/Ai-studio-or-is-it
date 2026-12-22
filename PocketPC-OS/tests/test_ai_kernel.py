import importlib.util
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

kernel_path=Path(__file__).parents[1]/"config/includes.chroot/usr/local/lib/pocketpc-ai/pocketpc_ai_kernel.py"
sys.path.insert(0,str(kernel_path.parent))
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


class FakeAgentStore:
 def get(self,run_id):
  return {"id":run_id,"task":"test task"}


class FakeMemory:
 def search(self,query,limit=5):
  return []


class FakeAgentOrchestrator:
 def __init__(self):
  self.calls=[]
 def retry(self,run_id,router,tasks,memory_rows,stage_id=None):
  self.calls.append({
   "run_id":run_id,"router":router,"tasks":tasks,
   "memory_rows":memory_rows,"stage_id":stage_id,
  })
  if stage_id=="future-stage":
   raise ValueError("Selected stage is not retryable yet")
  return {"id":run_id,"status":"completed","retried_from":stage_id}


class AgentRetryHTTPTests(unittest.TestCase):
 def setUp(self):
  self.server=k.ThreadingHTTPServer(("127.0.0.1",0),k.API)
  self.server.daemon_threads=True
  self.port=self.server.server_address[1]
  self.port_patch=patch.object(k,"PORT",self.port)
  self.port_patch.start()
  self.orchestrator=FakeAgentOrchestrator()
  self.patches=[
   patch.object(k,"agent_store",FakeAgentStore()),
   patch.object(k,"agent_orchestrator",self.orchestrator),
   patch.object(k,"memory",FakeMemory()),
   patch.object(k,"router",object()),
   patch.object(k,"tasks",object()),
  ]
  for item in self.patches:item.start()
  self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
  self.thread.start()

 def tearDown(self):
  self.server.shutdown()
  self.server.server_close()
  self.thread.join(timeout=2)
  for item in reversed(self.patches):item.stop()
  self.port_patch.stop()

 def post(self,path,payload):
  request=Request(
   "http://127.0.0.1:"+str(self.port)+path,
   data=json.dumps(payload).encode("utf-8"),
   headers={"Content-Type":"application/json"},
   method="POST",
  )
  with urlopen(request,timeout=3) as response:
   return response.status,json.loads(response.read().decode("utf-8"))

 def test_retry_endpoint_forwards_selected_stage(self):
  status,body=self.post(
   "/v1/agents/runs/agent-aaaaaaaaaaaa/retry",
   {"stage_id":"research"},
  )
  self.assertEqual(status,200)
  self.assertEqual(body["run"]["retried_from"],"research")
  self.assertEqual(len(self.orchestrator.calls),1)
  call=self.orchestrator.calls[0]
  self.assertEqual(call["run_id"],"agent-aaaaaaaaaaaa")
  self.assertEqual(call["stage_id"],"research")
  self.assertEqual(call["memory_rows"],[])

 def test_retry_endpoint_maps_unretryable_stage_to_bad_request(self):
  request=Request(
   "http://127.0.0.1:"+str(self.port)+"/v1/agents/runs/agent-aaaaaaaaaaaa/retry",
   data=json.dumps({"stage_id":"future-stage"}).encode("utf-8"),
   headers={"Content-Type":"application/json"},
   method="POST",
  )
  with self.assertRaises(HTTPError) as caught:
   urlopen(request,timeout=3)
  self.assertEqual(caught.exception.code,400)
  body=json.loads(caught.exception.read().decode("utf-8"))
  self.assertIn("retryable",body["error"])
  self.assertEqual(len(self.orchestrator.calls),1)

 def test_retry_endpoint_rejects_malformed_run_id(self):
  request=Request(
   "http://127.0.0.1:"+str(self.port)+"/v1/agents/runs/not-a-run/retry",
   data=json.dumps({"stage_id":"research"}).encode("utf-8"),
   headers={"Content-Type":"application/json"},
   method="POST",
  )
  with self.assertRaises(HTTPError) as caught:
   urlopen(request,timeout=3)
  self.assertEqual(caught.exception.code,404)
  self.assertEqual(self.orchestrator.calls,[])


if __name__=="__main__":
 unittest.main()
