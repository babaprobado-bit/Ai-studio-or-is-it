#!/usr/bin/env python3
"""PocketPC AI Kernel v0.1: loopback-only AI service."""
import json,os,re,threading,time,uuid
from collections import deque
from pathlib import Path
from pocketpc_agent_security import ApprovalManager
from pocketpc_agent_orchestrator import AgentOrchestrator, AgentRunStore
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.request import Request,urlopen
from urllib.error import URLError,HTTPError
HOST="127.0.0.1";PORT=int(os.getenv("POCKETPC_AI_PORT","8765"))
OLLAMA=os.getenv("POCKETPC_OLLAMA_URL","http://127.0.0.1:11434").rstrip("/")
REMOTE=os.getenv("POCKETPC_OPENAI_BASE_URL","").rstrip("/");KEY=os.getenv("POCKETPC_OPENAI_API_KEY","")
REMOTE_MODEL=os.getenv("POCKETPC_OPENAI_MODEL","");FALLBACK=os.getenv("POCKETPC_ALLOW_REMOTE_FALLBACK","0")=="1"
MEMORY=Path(os.getenv("POCKETPC_AI_MEMORY_FILE","/var/lib/pocketpc-ai/memory.json"))
APPROVALS=Path(os.getenv("POCKETPC_AI_APPROVALS_FILE",str(MEMORY.with_name("approvals.json"))))
AGENT_RUNS=Path(os.getenv("POCKETPC_AI_RUNS_FILE",str(MEMORY.with_name("agent-runs.json"))))
SECRETS=[re.compile(x,re.I) for x in (r"-----BEGIN [A-Z ]*PRIVATE KEY-----",r"\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b",r"\b(?:api[_-]?key|access[_-]?token|password|client[_-]?secret)\s*[:=]\s*\S{8,}")]
def http_json(url,payload=None,headers=None,timeout=35):
 req=Request(url,data=None if payload is None else json.dumps(payload).encode(),headers={"Content-Type":"application/json",**(headers or {})})
 with urlopen(req,timeout=timeout) as res:return json.loads(res.read(2*1024*1024))
class ContextManager:
 @staticmethod
 def build(history,prompt):
  source=history[-22:] if isinstance(history,list) else []
  rows=[{"role":x["role"],"content":x["content"][:12000]} for x in source if isinstance(x,dict) and x.get("role") in ("system","user","assistant") and isinstance(x.get("content"),str)]
  rows.append({"role":"user","content":prompt[:12000]});out=[];used=0
  for x in reversed(rows):
   n=len(x["content"])
   if used+n>48000:
    if not out and x["role"]=="user":raise ValueError("Context limit exceeded")
    break
   out.append(x);used+=n
  return list(reversed(out))
class TaskManager:
 def __init__(self):self.lock=threading.Lock();self.rows=deque(maxlen=100)
 def create(self,title):
  x={"id":"task-"+uuid.uuid4().hex[:12],"title":title[:120],"status":"queued","created_at":int(time.time())}
  with self.lock:self.rows.appendleft(x)
  return dict(x)
 def finish(self,ident,status,detail=""):
  if status not in ("completed","failed","cancelled"):raise ValueError("Invalid task status")
  with self.lock:
   for x in self.rows:
    if x["id"]==ident:x.update(status=status,detail=detail[:240]);return dict(x)
 def list(self):
  with self.lock:return [dict(x) for x in self.rows]
class MemoryManager:
 def __init__(self,path):self.path=path;self.lock=threading.Lock()
 def list(self):
  try:
   x=json.loads(self.path.read_text("utf-8"));return x if isinstance(x,list) else []
  except (OSError,ValueError):return []
 def save(self,title,content,consent):
  if consent is not True:raise PermissionError("Explicit consent required")
  title=str(title).strip()[:120];content=str(content).strip()[:2000]
  if not title or not content:raise ValueError("Title and content required")
  if any(p.search(title+"\n"+content) for p in SECRETS):raise ValueError("Secret-like content rejected")
  row={"id":"mem-"+uuid.uuid4().hex[:12],"title":title,"content":content,"created_at":int(time.time())}
  with self.lock:
   rows=self.list();rows.insert(0,row);self.path.parent.mkdir(parents=True,exist_ok=True)
   tmp=self.path.with_suffix(".tmp");tmp.write_text(json.dumps(rows[:120],ensure_ascii=False,indent=2),"utf-8")
   os.chmod(tmp,0o600);tmp.replace(self.path);os.chmod(self.path,0o600)
  return row
 def delete(self,confirm):
  if confirm is not True:raise PermissionError("Explicit confirmation required")
  with self.lock:self.path.unlink(missing_ok=True)
class ToolRegistry:
 def __init__(self,memory):self.memory=memory
 def describe(self):return [{"name":"memory.list","description":"Read-only local approved memory"}]
 def call(self,name,args):
  if name!="memory.list":raise PermissionError("Tool is not allowlisted")
  if not isinstance(args,dict):raise ValueError("Tool arguments must be an object")
  return self.memory.list()
class ModelRouter:
 def local_models(self):
  try:
   d=http_json(OLLAMA+"/api/tags",timeout=3)
   return [{"id":x["name"],"provider":"ollama","local":True,"capabilities":["chat"]} for x in d.get("models",[]) if isinstance(x,dict) and x.get("name")]
  except (OSError,ValueError,HTTPError,URLError):return []
 def models(self):
  out=self.local_models()
  if REMOTE and KEY and REMOTE_MODEL:out.append({"id":REMOTE_MODEL,"provider":"openai-compatible","local":False,"capabilities":["chat"]})
  return out
 def chat(self,messages,model=""):
  local=self.local_models();chosen=next((x for x in local if x["id"]==model),None) if model else None
  if chosen is None and local:chosen=local[0]
  if chosen:
   try:
    d=http_json(OLLAMA+"/api/chat",{"model":chosen["id"],"messages":messages,"stream":False,"options":{"num_predict":2048}})
    return {"provider":"ollama","model":chosen["id"],"content":str(d.get("message",{}).get("content",""))}
   except (OSError,ValueError,HTTPError,URLError):
    if not FALLBACK:raise RuntimeError("Local model failed; remote fallback disabled")
  if REMOTE and KEY and REMOTE_MODEL:
   d=http_json(REMOTE+"/chat/completions",{"model":REMOTE_MODEL,"messages":messages,"max_tokens":2048},{"Authorization":"Bearer "+KEY})
   c=d.get("choices",[]);return {"provider":"openai-compatible","model":REMOTE_MODEL,"content":str(c[0].get("message",{}).get("content","") if c else "")}
  raise RuntimeError("No model configured; install/start Ollama or configure an explicit remote provider")
memory=MemoryManager(MEMORY);tasks=TaskManager();router=ModelRouter();registry=ToolRegistry(memory);approvals=ApprovalManager(APPROVALS);agent_store=AgentRunStore(AGENT_RUNS);agent_orchestrator=AgentOrchestrator(agent_store)
def execute_approved_action(name,args):
 if name=="memory.save":return memory.save(args["title"],args["content"],True)
 raise PermissionError("AgentShield: action is not allowlisted")
class API(BaseHTTPRequestHandler):
 server_version="PocketPC-AI-Kernel/0.1"
 def log_message(self,fmt,*args):print("pocketpc-ai-kernel:",fmt%args)
 def send_data(self,status,data):
  raw=json.dumps(data,ensure_ascii=False).encode();self.send_response(status)
  self.send_header("Content-Type","application/json; charset=utf-8");self.send_header("Content-Length",str(len(raw)));self.send_header("Cache-Control","no-store");self.send_header("X-Content-Type-Options","nosniff");self.end_headers();self.wfile.write(raw)
 def body(self):
  try:n=int(self.headers.get("Content-Length","0"))
  except ValueError:raise ValueError("Bad Content-Length")
  if n<1 or n>262144:raise ValueError("Bad request size")
  d=json.loads(self.rfile.read(n).decode())
  if not isinstance(d,dict):raise ValueError("JSON object required")
  return d
 def do_GET(self):
  routes={"/health":lambda:{"ok":True,"service":"pocketpc-ai-kernel","version":"0.1"},"/v1/models":lambda:{"models":router.models()},"/v1/tasks":lambda:{"tasks":tasks.list()},"/v1/memory":lambda:{"records":memory.list()},"/v1/tools":lambda:{"tools":registry.describe()},"/v1/approvals":lambda:{"approvals":approvals.list()},"/v1/approvals/actions":lambda:{"actions":approvals.allowed_actions()},"/v1/agents/runs":lambda:{"runs":agent_orchestrator.list_runs()}}
  fn=routes.get(self.path);self.send_data(200,fn()) if fn else self.send_data(404,{"error":"not_found"})
 def do_POST(self):
  try:
   d=self.body()
   if self.path=="/v1/chat":
    prompt=str(d.get("prompt","")).strip()
    if not prompt or len(prompt)>12000:raise ValueError("Prompt is empty or too long")
    msgs=ContextManager.build(d.get("history",[]),prompt);task=tasks.create(prompt)
    try:r=router.chat(msgs,str(d.get("model",""))[:140]);tasks.finish(task["id"],"completed");self.send_data(200,{"task":task["id"],**r})
    except Exception as e:tasks.finish(task["id"],"failed",str(e));raise
   elif self.path=="/v1/memory":self.send_data(201,{"record":memory.save(d.get("title",""),d.get("content",""),d.get("consent") is True)})
   elif self.path=="/v1/agents/plan":
    self.send_data(200,{"plan":agent_orchestrator.plan(d.get("task",""))})
   elif self.path=="/v1/agents/run":
    self.send_data(200,{"run":agent_orchestrator.run(d.get("task",""),router,tasks)})
   elif self.path=="/v1/approvals":
    row=approvals.propose(d.get("tool"),d.get("arguments",{}),d.get("description",""),d.get("source","agent"));self.send_data(201,{"approval":row})
   elif self.path.startswith("/v1/approvals/"):
    parts=self.path.strip("/").split("/")
    if len(parts)!=4 or parts[:2]!=["v1","approvals"]:self.send_data(404,{"error":"not_found"});return
    if parts[3]=="approve":self.send_data(200,{"approval":approvals.approve(parts[2],d.get("confirm") is True)})
    elif parts[3]=="apply":self.send_data(200,approvals.apply(parts[2],d.get("confirm") is True,execute_approved_action))
    else:self.send_data(404,{"error":"not_found"})
   elif self.path=="/v1/tools/call":self.send_data(200,{"result":registry.call(str(d.get("name","")),d.get("arguments",{}))})
   else:self.send_data(404,{"error":"not_found"})
  except PermissionError as e:self.send_data(403,{"error":str(e)})
  except ValueError as e:self.send_data(400,{"error":str(e)})
  except (RuntimeError,OSError,HTTPError,URLError) as e:self.send_data(503,{"error":str(e)[:300]})
  except Exception:self.send_data(500,{"error":"internal_error"})
 def do_DELETE(self):
  if self.path!="/v1/memory":self.send_data(404,{"error":"not_found"});return
  try:memory.delete(self.body().get("confirm") is True);self.send_data(200,{"ok":True})
  except PermissionError as e:self.send_data(403,{"error":str(e)})
  except Exception:self.send_data(500,{"error":"delete_failed"})
def main():
 server=ThreadingHTTPServer((HOST,PORT),API);server.daemon_threads=True
 print("PocketPC AI Kernel at http://127.0.0.1:"+str(PORT));server.serve_forever()
if __name__=="__main__":main()
