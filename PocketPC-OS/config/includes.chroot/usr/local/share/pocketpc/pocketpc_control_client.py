"""Pinned-TLS, read-only PocketPC desktop pairing client."""
from __future__ import annotations

import hashlib
import http.client
import ipaddress
import json
import re
import ssl
from urllib.parse import urlsplit


_ACTION_ROUTE = re.compile(
    r"^/api/actions/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(approve|deny|cancel|execute)$",
    re.IGNORECASE,
)
_WRITE_TOOLS = {"mouse_move", "mouse_drag", "mouse_click", "type_text", "key_press"}
_KEY_NAMES = {
    "Enter", "Return", "Tab", "Escape", "Backspace", "Delete", "Space",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End",
    "PageUp", "PageDown", "Insert", "CapsLock", "PrintScreen",
} | {f"F{number}" for number in range(1, 13)}


def validate_action_suggestion(value: dict, task: str | None = None, window_text: str = "") -> dict:
    """Validate one model-generated action before it can reach AgentShield."""
    if not isinstance(value, dict) or set(value) != {"summary", "tool", "args"}:
        raise ValueError("Model yanıtı summary, tool ve args alanlarını içeren tek JSON nesnesi olmalı.")
    summary = value.get("summary")
    tool = value.get("tool")
    args = value.get("args")
    if not isinstance(summary, str) or not summary.strip() or len(summary) > 240:
        raise ValueError("Eylem özeti 1-240 karakter olmalı.")
    if not isinstance(tool, str) or not isinstance(args, dict):
        raise ValueError("Eylem aracı veya argümanları geçersiz.")
    summary = summary.strip()
    if tool == "none":
        if args:
            raise ValueError("Eylem yok yanıtı boş argüman taşımalı.")
        return {"summary": summary, "tool": "none", "args": {}}
    if tool not in _WRITE_TOOLS:
        raise ValueError("Model yalnızca izin verilen fare/klavye eylemlerini önerebilir.")
    terminal_markers = ("powershell", "cmd.exe", "command prompt", "windows terminal", "terminal", "bash", "zsh", "xterm")
    if any(marker in str(window_text).casefold() for marker in terminal_markers):
        raise ValueError("Açık terminal/komut penceresi varken uzaktan yazma eylemi engellendi.")
    if task is not None and (not isinstance(task, str) or not task.strip()):
        raise ValueError("Eylem doğrulaması için kullanıcı görevi gerekli.")

    def coordinate(name):
        number = args.get(name)
        if isinstance(number, bool) or not isinstance(number, int) or not 0 <= number <= 16384:
            raise ValueError(f"{name}, 0-16384 arasında tam sayı olmalı.")
        return number

    if tool == "mouse_move":
        if set(args) != {"x", "y"}:
            raise ValueError("mouse_move yalnızca x ve y kabul eder.")
        safe = {"x": coordinate("x"), "y": coordinate("y")}
    elif tool == "mouse_click":
        if not {"x", "y"}.issubset(args) or not set(args).issubset({"x", "y", "button", "click_count"}):
            raise ValueError("mouse_click argümanları geçersiz.")
        button = args.get("button", "left")
        count = args.get("click_count", 1)
        if button not in {"left", "right", "middle"} or isinstance(count, bool) or count not in (1, 2):
            raise ValueError("Fare düğmesi veya tıklama sayısı geçersiz.")
        safe = {"x": coordinate("x"), "y": coordinate("y"), "button": button, "click_count": count}
    elif tool == "mouse_drag":
        required = {"from_x", "from_y", "to_x", "to_y"}
        if not required.issubset(args) or not set(args).issubset(required | {"button"}):
            raise ValueError("mouse_drag argümanları geçersiz.")
        button = args.get("button", "left")
        if button not in {"left", "right", "middle"}:
            raise ValueError("Fare düğmesi geçersiz.")
        safe = {name: coordinate(name) for name in ("from_x", "from_y", "to_x", "to_y")}
        safe["button"] = button
    elif tool == "type_text":
        text = args.get("text")
        if set(args) != {"text"} or not isinstance(text, str) or not 1 <= len(text) <= 1200 or "\x00" in text:
            raise ValueError("Yazılacak metin 1-1200 karakter olmalı ve NUL içermemeli.")
        safe = {"text": text}
    else:  # key_press
        if not set(args).issubset({"key", "modifiers"}) or "key" not in args:
            raise ValueError("key_press argümanları geçersiz.")
        key = args.get("key")
        modifiers = args.get("modifiers", [])
        if not isinstance(key, str) or len(key) > 24 or not (_KEY_NAMES.__contains__(key) or (len(key) == 1 and key.isascii() and key.isalnum())):
            raise ValueError("Desteklenmeyen klavye tuşu.")
        if not isinstance(modifiers, list) or len(modifiers) > 3 or any(item not in {"ctrl", "alt", "shift", "meta"} for item in modifiers) or len(set(modifiers)) != len(modifiers):
            raise ValueError("Klavye değiştiricileri geçersiz.")
        safe = {"key": key, "modifiers": modifiers}

    if task is not None:
        task_folded = task.casefold()
        coordinate_names = (
            ("x", "y") if tool in {"mouse_move", "mouse_click"}
            else ("from_x", "from_y", "to_x", "to_y") if tool == "mouse_drag"
            else ()
        )
        for name in coordinate_names:
            explicit = re.search(r"\b" + re.escape(name) + r"\s*[=:]\s*(\d{1,5})\b", task_folded)
            if not explicit or int(explicit.group(1)) != safe[name]:
                raise ValueError(f"Model {name} koordinatını kullanıcı görevinden aynen alamadı; öneri reddedildi.")
        if tool == "type_text" and safe["text"] not in task:
            raise ValueError("Modelin yazı önerisi kullanıcı görevindeki açık metinle eşleşmiyor.")
        if tool == "key_press":
            if safe["key"].casefold() not in task_folded:
                raise ValueError("Modelin tuş önerisi kullanıcı görevinde açıkça belirtilmemiş.")
            aliases = {"ctrl": ("ctrl", "control"), "alt": ("alt",), "shift": ("shift",), "meta": ("meta", "win", "command")}
            for modifier in safe["modifiers"]:
                if not any(alias in task_folded for alias in aliases[modifier]):
                    raise ValueError("Modelin klavye değiştiricisi kullanıcı görevinde belirtilmemiş.")
        if safe.get("button", "left") == "right" and not any(token in task_folded for token in ("right click", "right-click", "sağ tık", "button=right")):
            raise ValueError("Sağ tıklama kullanıcı görevinde açıkça belirtilmemiş.")
        if safe.get("click_count", 1) == 2 and not any(token in task_folded for token in ("double click", "double-click", "çift tık", "click_count=2")):
            raise ValueError("Çift tıklama kullanıcı görevinde açıkça belirtilmemiş.")
    return {"summary": summary, "tool": tool, "args": safe}


def validate_target(address: str, fingerprint: str, code: str) -> tuple[str, str, str]:
    raw = str(address or "").strip()
    parsed = urlsplit(raw)
    if parsed.scheme != "https" or not parsed.hostname or parsed.port != 8787:
        raise ValueError("Windows adresi https://özel-IP:8787 biçiminde olmalı.")
    if parsed.username or parsed.password or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise ValueError("Windows adresinde yol, kullanıcı bilgisi veya ek parametre olamaz.")
    try:
        ip = ipaddress.ip_address(parsed.hostname)
    except ValueError as exc:
        raise ValueError("Yalnızca özel ağdaki IPv4 adresi kabul edilir.") from exc
    private_ranges = (
        ipaddress.ip_network("10.0.0.0/8"),
        ipaddress.ip_network("172.16.0.0/12"),
        ipaddress.ip_network("192.168.0.0/16"),
    )
    if ip.version != 4 or not any(ip in network for network in private_ranges):
        raise ValueError("Windows adresi RFC1918 özel ağ aralıklarından birinde olmalı.")
    pin = re.sub(r"[:\s]", "", str(fingerprint or "")).upper()
    if not re.fullmatch(r"[A-F0-9]{64}", pin):
        raise ValueError("SHA-256 sertifika parmak izi 64 onaltılık karakter olmalı.")
    pair_code = str(code or "").strip()
    if not re.fullmatch(r"[0-9]{6}", pair_code):
        raise ValueError("6 haneli Windows lobi kodunu gir.")
    return parsed.hostname, pin, pair_code


class PocketPcControlClient:
    """Can pair and read status/screen/windows; deliberately exposes no write-action API."""

    ALLOWED = {
        ("GET", "/api/health"),
        ("POST", "/api/pair"),
        ("GET", "/api/session"),
        ("POST", "/api/read/screenshot"),
        ("POST", "/api/read/windows"),
        ("POST", "/api/unpair"),
        ("POST", "/api/actions/propose"),
    }

    @classmethod
    def request_is_allowed(cls, method: str, path: str) -> bool:
        return (method, path) in cls.ALLOWED or (method == "POST" and bool(_ACTION_ROUTE.fullmatch(path)))

    def __init__(self):
        self.host = ""
        self.fingerprint = ""
        self.token = ""

    def _request(self, method: str, path: str, payload: dict | None = None, auth: bool = True) -> dict:
        if not self.request_is_allowed(method, path) or not self.host or not self.fingerprint:
            raise ValueError("PocketPC kontrol isteği izin verilen uç noktalardan biri değil.")
        context = ssl._create_unverified_context()
        connection = http.client.HTTPSConnection(self.host, 8787, context=context, timeout=8)
        try:
            connection.connect()
            cert = connection.sock.getpeercert(binary_form=True) if connection.sock else b""
            actual = hashlib.sha256(cert).hexdigest().upper()
            if not cert or actual != self.fingerprint:
                raise PermissionError("Windows sertifika parmak izi eşleşmedi; bağlantı reddedildi.")
            body = None if payload is None else json.dumps(payload).encode("utf-8")
            headers = {"Accept": "application/json"}
            if body is not None:
                headers["Content-Type"] = "application/json"
            if auth and self.token:
                headers["Authorization"] = "Bearer " + self.token
            connection.request(method, path, body=body, headers=headers)
            response = connection.getresponse()
            raw = response.read(2 * 1024 * 1024 + 1)
            if len(raw) > 2 * 1024 * 1024:
                raise RuntimeError("PocketPC yanıtı izin verilen boyutu aştı.")
            if response.status < 200 or response.status >= 300:
                try:
                    detail = json.loads(raw.decode("utf-8")).get("error", response.reason)
                except Exception:
                    detail = response.reason
                raise RuntimeError(f"PocketPC HTTP {response.status}: {detail}")
            result = json.loads(raw.decode("utf-8") or "{}")
            if not isinstance(result, dict):
                raise RuntimeError("PocketPC geçersiz yanıt döndürdü.")
            return result
        finally:
            connection.close()

    def pair(self, address: str, fingerprint: str, code: str) -> dict:
        host, pin, pair_code = validate_target(address, fingerprint, code)
        self.host, self.fingerprint = host, pin
        health = self._request("GET", "/api/health", auth=False)
        if health.get("ok") is not True:
            raise RuntimeError("Windows kontrol köprüsü hazır değil.")
        result = self._request(
            "POST", "/api/pair",
            {"code": pair_code, "deviceName": "PocketPC OS"},
            auth=False,
        )
        token = result.get("token")
        if not isinstance(token, str) or not token or len(token) > 2048:
            raise RuntimeError("Windows kontrol köprüsü geçerli eşleştirme anahtarı vermedi.")
        self.token = token
        return self._request("GET", "/api/session")

    def refresh(self) -> dict:
        if not self.token:
            raise RuntimeError("Önce Windows bilgisayarı eşleştir.")
        session = self._request("GET", "/api/session")
        screen = self._request("POST", "/api/read/screenshot", {})
        windows = self._request("POST", "/api/read/windows", {})
        return {"session": session, "screen": screen, "windows": windows}


    def propose_action(
        self, suggestion: dict, *, task: str, window_text: str = ""
    ) -> dict:
        """Revalidate a suggestion against the task and window snapshot that produced it."""
        if not self.token:
            raise RuntimeError("Önce Windows bilgisayarı eşleştir.")
        checked = validate_action_suggestion(
            suggestion, task=task, window_text=window_text
        )
        if checked["tool"] == "none":
            raise ValueError("Model uygulanabilir bir eylem önermedi.")
        return self._request("POST", "/api/actions/propose", {
            "tool": checked["tool"], "args": checked["args"]
        })

    def approve_action(self, proposal_id: str) -> dict:
        return self._request("POST", f"/api/actions/{proposal_id}/approve", {"confirm": True})

    def deny_action(self, proposal_id: str) -> dict:
        return self._request("POST", f"/api/actions/{proposal_id}/deny", {})

    def execute_action(self, proposal_id: str) -> dict:
        return self._request("POST", f"/api/actions/{proposal_id}/execute", {})

    def unpair(self) -> None:
        try:
            if self.token:
                self._request("POST", "/api/unpair", {})
        finally:
            self.token = ""
            self.host = ""
            self.fingerprint = ""
