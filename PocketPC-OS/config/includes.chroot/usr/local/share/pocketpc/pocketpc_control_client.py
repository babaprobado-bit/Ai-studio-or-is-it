"""Pinned-TLS, read-only PocketPC desktop pairing client."""
from __future__ import annotations

import hashlib
import http.client
import ipaddress
import json
import re
import ssl
from urllib.parse import urlsplit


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
    }

    def __init__(self):
        self.host = ""
        self.fingerprint = ""
        self.token = ""

    def _request(self, method: str, path: str, payload: dict | None = None, auth: bool = True) -> dict:
        if (method, path) not in self.ALLOWED or not self.host or not self.fingerprint:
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

    def unpair(self) -> None:
        try:
            if self.token:
                self._request("POST", "/api/unpair", {})
        finally:
            self.token = ""
            self.host = ""
            self.fingerprint = ""
