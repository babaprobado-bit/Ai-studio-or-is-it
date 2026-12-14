"""Allowlisted local model catalog and explicit Ollama pull manager."""
import json
import threading
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

MODEL_CATALOG = {
    "qwen2.5:0.5b": {
        "name": "Qwen 2.5 · 0.5B",
        "purpose": "Hafif genel sohbet ve temel görevler",
        "estimated_size": "~398 MB",
        "capabilities": ["chat"],
    },
    "qwen2.5:1.5b": {
        "name": "Qwen 2.5 · 1.5B",
        "purpose": "Daha güçlü çok dilli sohbet ve temel akıl yürütme",
        "estimated_size": "~986 MB",
        "capabilities": ["chat"],
    },
    "qwen2.5-coder:0.5b": {
        "name": "Qwen 2.5 Coder · 0.5B",
        "purpose": "Hafif kod tamamlama ve kod açıklama",
        "estimated_size": "model kütüphanesine göre değişebilir",
        "capabilities": ["chat", "code"],
    },
}

class ModelManager:
    def __init__(self, ollama_url, task_manager):
        self.base = str(ollama_url or "").rstrip("/")
        self.tasks = task_manager
        self.lock = threading.RLock()
        self.active = set()

    def catalog(self):
        return [{"id": key, **dict(value)} for key, value in MODEL_CATALOG.items()]

    def installed(self):
        request = Request(self.base + "/api/tags", headers={"Accept": "application/json"})
        try:
            with urlopen(request, timeout=5) as response:
                payload = json.loads(response.read(1024 * 1024).decode("utf-8"))
            return [
                {"id": row.get("name", ""), "size_bytes": row.get("size", 0),
                 "modified_at": row.get("modified_at", "")}
                for row in payload.get("models", []) if isinstance(row, dict) and row.get("name")
            ]
        except (OSError, ValueError, HTTPError, URLError):
            return []

    def pull(self, model, confirm=False):
        name = str(model or "").strip()
        if confirm is not True:
            raise PermissionError("Model download requires explicit confirmation")
        if name not in MODEL_CATALOG:
            raise PermissionError("Model is not in the PocketPC allowlisted catalog")
        with self.lock:
            if name in self.active:
                raise RuntimeError("This model is already being downloaded")
            self.active.add(name)
        task = self.tasks.create("Local model download: " + name, "model-download")
        worker = threading.Thread(target=self._pull_worker, args=(name, task["id"]), daemon=True,
                                  name="pocketpc-model-pull")
        worker.start()
        return task

    def _pull_worker(self, name, task_id):
        try:
            self.tasks.claim(task_id)
            request = Request(
                self.base + "/api/pull",
                data=json.dumps({"name": name, "stream": True}).encode("utf-8"),
                headers={"Content-Type": "application/json", "Accept": "application/json"},
                method="POST",
            )
            last_detail = "Model download started"
            with urlopen(request, timeout=1800) as response:
                for raw in response:
                    if not raw.strip():
                        continue
                    try:
                        item = json.loads(raw.decode("utf-8"))
                    except (UnicodeDecodeError, ValueError):
                        continue
                    status = str(item.get("status", "Downloading"))[:120]
                    total = int(item.get("total", 0) or 0)
                    completed = int(item.get("completed", 0) or 0)
                    percent = int(completed * 100 / total) if total > 0 else 0
                    self.tasks.progress(task_id, percent, status)
                    last_detail = status
                    if item.get("error"):
                        raise RuntimeError(str(item["error"])[:240])
            installed = {x["id"] for x in self.installed()}
            if name not in installed and not any(x.split(":")[0] == name.split(":")[0] for x in installed):
                raise RuntimeError("Ollama ended the pull without listing the requested model")
            self.tasks.finish(task_id, "completed", "Installed: " + name)
        except Exception as exc:
            self.tasks.finish(task_id, "failed", str(exc)[:240])
        finally:
            with self.lock:
                self.active.discard(name)
