"""Allowlisted GGUF model downloads and a loopback-only llama.cpp runner."""
import hashlib
import json
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

MODEL_DIR = Path(os.getenv("POCKETPC_MODEL_DIR", "/var/lib/pocketpc-ai/models"))
LLAMA_SERVER = os.getenv("POCKETPC_LLAMA_SERVER", "/usr/local/bin/llama-server")
LLAMA_HOST = "127.0.0.1"
LLAMA_PORT = 8766

# Fixed upstream revisions and SHA-256 values. User input never supplies a URL.
# Hard ceilings prevent a mirror/CDN error from exhausting the live system disk.
DOWNLOAD_LIMITS = {
    "qwen2.5-0.5b-instruct-q4_k_m": 600 * 1024 * 1024,
    "qwen2.5-1.5b-instruct-q4_k_m": 1400 * 1024 * 1024,
}
DISK_RESERVE_BYTES = 128 * 1024 * 1024

MODEL_CATALOG = {
    "qwen2.5-0.5b-instruct-q4_k_m": {
        "name": "Qwen 2.5 Instruct · 0.5B Q4_K_M",
        "purpose": "Hafif genel sohbet ve temel görevler",
        "estimated_size": "~491 MB",
        "file": "qwen2.5-0.5b-instruct-q4_k_m.gguf",
        "url": "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/df5bf01389a39c743ab467d734bf501681e041c5/qwen2.5-0.5b-instruct-q4_k_m.gguf",
        "sha256": "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db",
        "capabilities": ["chat"],
    },
    "qwen2.5-1.5b-instruct-q4_k_m": {
        "name": "Qwen 2.5 Instruct · 1.5B Q4_K_M",
        "purpose": "Daha güçlü çok dilli sohbet ve temel akıl yürütme",
        "estimated_size": "~1.12 GB",
        "file": "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        "url": "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/dd26da440ef0330c47919d1ecae0966d24022222/qwen2.5-1.5b-instruct-q4_k_m.gguf",
        "sha256": "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
        "capabilities": ["chat"],
    },
}

class ModelManager:
    def __init__(self, task_manager, model_dir=None, server_binary=None):
        self.tasks = task_manager
        self.model_dir = Path(model_dir or MODEL_DIR)
        self.server_binary = str(server_binary or LLAMA_SERVER)
        self.lock = threading.RLock()
        self.active = set()
        self.process = None
        self.active_model = None

    def catalog(self):
        return [{"id": key, **{k: v for k, v in value.items() if k not in ("url", "sha256", "file")}}
                for key, value in MODEL_CATALOG.items()]

    def model_path(self, name):
        item = MODEL_CATALOG.get(str(name or ""))
        if not item:
            raise PermissionError("Model is not in the PocketPC allowlisted catalog")
        return self.model_dir / item["file"]

    def installed(self):
        rows = []
        for name, item in MODEL_CATALOG.items():
            path = self.model_dir / item["file"]
            try:
                if path.is_file() and path.stat().st_size > 1024 * 1024:
                    with path.open("rb") as stream:
                        valid = stream.read(4) == b"GGUF"
                    if valid:
                        rows.append({"id": name, "name": item["name"], "size_bytes": path.stat().st_size,
                                     "path": str(path), "provider": "llama.cpp", "local": True,
                                     "capabilities": list(item["capabilities"])})
            except OSError:
                continue
        return rows

    def pull(self, model, confirm=False):
        name = str(model or "").strip()
        if confirm is not True:
            raise PermissionError("Model download requires explicit confirmation")
        if name not in MODEL_CATALOG:
            raise PermissionError("Model is not in the PocketPC allowlisted catalog")
        with self.lock:
            if name in self.active:
                raise RuntimeError("This model is already being downloaded")
            if any(row["id"] == name for row in self.installed()):
                raise RuntimeError("This model is already installed")
            self.active.add(name)
        task = self.tasks.create("Local model download: " + name, "model-download")
        threading.Thread(target=self._download_worker, args=(name, task["id"]), daemon=True,
                         name="pocketpc-gguf-download").start()
        return task

    @staticmethod
    def validate_download_capacity(name, expected_bytes, free_bytes):
        """Reject oversized downloads and preserve room for the running OS."""
        maximum = DOWNLOAD_LIMITS.get(name)
        if maximum is None:
            raise PermissionError("Model is not in the bounded download catalog")
        if isinstance(expected_bytes, bool) or not isinstance(expected_bytes, int) or expected_bytes < 0:
            raise RuntimeError("Model download returned an invalid Content-Length")
        if expected_bytes > maximum:
            raise RuntimeError("Model download exceeds its per-model size limit")
        if isinstance(free_bytes, bool) or not isinstance(free_bytes, int) or free_bytes < 0:
            raise RuntimeError("Could not determine free model-storage space")
        required = expected_bytes if expected_bytes > 0 else maximum
        if free_bytes < required + DISK_RESERVE_BYTES:
            raise RuntimeError("Not enough free disk space; PocketPC reserves 128 MiB for system operation")
        return required

    @staticmethod
    def _download_progress(received, expected):
        """Return honest progress; reserve the final 5% for validation."""
        try:
            total = max(0, int(expected or 0))
        except (TypeError, ValueError):
            total = 0
        if total:
            return min(95, max(0, int(max(0, received) * 95 / total)))
        # Some mirrors omit Content-Length. Keep this estimate capped below
        # completion and continue showing the downloaded byte count in detail.
        return min(90, max(0, int(max(0, received) / (1024 * 1024 * 12))))

    def _download_worker(self, name, task_id):
        item = MODEL_CATALOG[name]
        target = self.model_dir / item["file"]
        part = target.with_suffix(target.suffix + ".part")
        try:
            self.tasks.claim(task_id)
            self.model_dir.mkdir(parents=True, exist_ok=True)
            digest = hashlib.sha256()
            request = Request(item["url"], headers={"User-Agent": "PocketPC-OS/0.2", "Accept": "application/octet-stream"})
            received = 0
            maximum = DOWNLOAD_LIMITS[name]
            with urlopen(request, timeout=60) as response:
                try:
                    expected = int(response.headers.get("Content-Length", "0") or 0)
                except (TypeError, ValueError):
                    raise RuntimeError("Model download returned an invalid Content-Length")
                self.validate_download_capacity(
                    name, expected, shutil.disk_usage(self.model_dir).free
                )
                with part.open("wb") as output:
                    while True:
                        chunk = response.read(1024 * 1024)
                        if not chunk:
                            break
                        if received + len(chunk) > maximum:
                            raise RuntimeError("Model download exceeded its per-model size limit")
                        if shutil.disk_usage(self.model_dir).free < len(chunk) + DISK_RESERVE_BYTES:
                            raise RuntimeError("Free disk space fell below the PocketPC system reserve")
                        output.write(chunk)
                        digest.update(chunk)
                        received += len(chunk)
                        self.tasks.progress(
                            task_id,
                            self._download_progress(received, expected),
                            "Downloaded " + str(received // (1024 * 1024)) + " MB"
                        )
                    output.flush()
                    os.fsync(output.fileno())
            if expected and received != expected:
                raise RuntimeError("Model download ended before Content-Length was reached")
            self.tasks.progress(
                task_id, 95, "Download complete; verifying SHA-256 and GGUF signature"
            )
            if received < 1024 * 1024:
                raise RuntimeError("Downloaded model is unexpectedly small")
            with part.open("rb") as stream:
                if stream.read(4) != b"GGUF":
                    raise RuntimeError("Downloaded file is not a GGUF model")
            if digest.hexdigest() != item["sha256"]:
                raise RuntimeError("Model SHA-256 verification failed")
            os.chmod(part, 0o600)
            part.replace(target)
            self.tasks.finish(task_id, "completed", "Installed and verified: " + name)
        except Exception as exc:
            try:
                part.unlink(missing_ok=True)
            except OSError:
                pass
            self.tasks.finish(task_id, "failed", str(exc)[:240])
        finally:
            with self.lock:
                self.active.discard(name)

    def _server_ready(self):
        request = Request("http://" + LLAMA_HOST + ":" + str(LLAMA_PORT) + "/health")
        try:
            with urlopen(request, timeout=1) as response:
                return response.status == 200
        except (OSError, HTTPError, URLError):
            return False

    def ensure_server(self, model):
        path = self.model_path(model)
        if not any(row["id"] == model for row in self.installed()):
            raise RuntimeError("Requested local GGUF model is not installed")
        # Keep the lock through health polling. Otherwise a second request can
        # terminate this server while the first request is waiting for startup.
        with self.lock:
            if (self.active_model == model and self.process
                    and self.process.poll() is None and self._server_ready()):
                return
            if self.process and self.process.poll() is None:
                self.process.terminate()
                try:
                    self.process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait(timeout=2)
            if not os.path.isfile(self.server_binary) or not os.access(self.server_binary, os.X_OK):
                raise RuntimeError("llama-server is not installed in this PocketPC OS image")
            command = [self.server_binary, "--host", LLAMA_HOST, "--port", str(LLAMA_PORT),
                       "--model", str(path), "--ctx-size", "4096"]
            process = subprocess.Popen(
                command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, close_fds=True,
                env={"PATH": "/usr/bin:/bin", "HOME": str(self.model_dir)}
            )
            self.process = process
            self.active_model = model
            deadline = time.monotonic() + 45
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    if self.process is process:
                        self.process = None
                        self.active_model = None
                    raise RuntimeError("llama-server exited during startup")
                if self._server_ready():
                    return
                time.sleep(0.25)
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=2)
            if self.process is process:
                self.process = None
                self.active_model = None
            raise RuntimeError("llama-server did not become ready")

    def chat(self, model, messages):
        # Model selection, server readiness, and the request must be atomic
        # with respect to other chat calls; otherwise the server could switch
        # models between ensure_server() and the completion request.
        with self.lock:
            self.ensure_server(model)
            payload = {"model": "local-model", "messages": messages,
                       "temperature": 0.4, "max_tokens": 2048}
            request = Request(
                "http://" + LLAMA_HOST + ":" + str(LLAMA_PORT) + "/v1/chat/completions",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "Accept": "application/json"},
                method="POST"
            )
            with urlopen(request, timeout=180) as response:
                data = json.loads(response.read(2 * 1024 * 1024).decode("utf-8"))
            choices = data.get("choices", [])
            content = choices[0].get("message", {}).get("content", "") if choices else ""
            if not isinstance(content, str) or not content.strip():
                raise RuntimeError("llama.cpp returned no text")
            return {"provider": "llama.cpp", "model": model, "content": content}
