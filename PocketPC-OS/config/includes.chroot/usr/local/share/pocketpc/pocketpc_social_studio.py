"""Offline-first creator drafts for PocketPC OS."""
from __future__ import annotations

import json
import os
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

CREATOR_MODES = {
    "What If": "what_if",
    "In My Town": "in_my_town",
    "Clips": "clips",
}


def build_creator_prompt(mode: str, idea: str, audience: str = "genel izleyici") -> str:
    mode_key = CREATOR_MODES.get(str(mode or "").strip())
    clean_idea = str(idea or "").strip()[:3000]
    clean_audience = str(audience or "genel izleyici").strip()[:180]
    if mode_key is None:
        raise ValueError("Geçerli bir Creator Studio modu seç.")
    if not clean_idea:
        raise ValueError("Önce video fikrini veya içerik açıklamasını yaz.")
    if mode_key == "what_if":
        brief = (
            "What If modu: fikri açıkça varsayımsal/kurgu olarak sun. "
            "Gerçekmiş gibi anlatma; 5 kısa sahneden oluşan merak uyandırıcı bir senaryo yaz."
        )
    elif mode_key == "in_my_town":
        brief = (
            "In My Town modu: kullanıcının verdiği şehir/etkinlik fikrini temel al. "
            "Tarih, adres, fiyat, yerel haber veya istatistik uydurma. Doğrulanması gereken "
            "bilgileri [DOĞRULA] diye işaretle; 5 kısa sahnelik bir tanıtım taslağı yaz."
        )
    else:
        brief = (
            "Clips modu: kullanıcının sahip olduğu veya işleme izni bulunan video için "
            "bir kurgu/klip planı, güçlü ama dürüst açılış, altyazı fikri ve açıklama üret. "
            "Bu mod video dosyasını kesmez veya yüklemez; yalnızca düzenleme planı hazırlar."
        )
    return "\n".join([
        "Sen PocketPC Creator Studio içindeki kısa video editörüsün.",
        brief,
        f"Hedef kitle: {clean_audience}. Dil: Türkçe.",
        f"Kullanıcının fikri/açıklaması: {clean_idea}",
        "Yalnızca şu alanları içeren düzenlenebilir bir içerik taslağı üret:",
        "Başlık, Açılış, Seslendirme, Sahne Planı (zaman + görsel + anlatım), Açıklama, Etiketler, Kapanış.",
        "4-6 kısa sahne kullan. Gerçek dışı istatistik, sahte tanıklık, uydurma destek veya garanti verme.",
        "Gerçek kişileri taklit etme, özel bilgileri açığa çıkarma, telifli şarkı sözü veya başkasına ait özel görüntü kullanma.",
        "Sponsorlu/ticari içerikse reklam veya iş birliği olduğunu açıkça belirt.",
        "Yanıt Türkçe olsun; çıktıyı başlıklarla okunabilir düz metin olarak ver."
    ])


class CreatorDraftStore:
    """Small local-only draft store; never stores API keys or provider credentials."""

    def __init__(self, path: Path | None = None):
        root = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share"))
        self.path = Path(path) if path else root / "pocketpc" / "creator-studio" / "drafts.json"

    def list(self) -> list[dict]:
        try:
            if self.path.stat().st_size > 2_000_000:
                return []
            value = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError, json.JSONDecodeError):
            return []
        if not isinstance(value, list):
            return []
        return [row for row in value[:50] if isinstance(row, dict)]

    def save(self, mode: str, idea: str, content: str) -> dict:
        mode_key = CREATOR_MODES.get(str(mode or "").strip())
        clean_idea = str(idea or "").strip()[:3000]
        clean_content = str(content or "").strip()[:20000]
        if mode_key is None or not clean_idea or not clean_content:
            raise ValueError("Taslak için mod, fikir ve içerik gerekli.")
        rows = self.list()
        row = {
            "id": uuid.uuid4().hex,
            "mode": mode_key,
            "idea": clean_idea,
            "content": clean_content,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        rows.insert(0, row)
        rows = rows[:50]
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        try:
            os.chmod(self.path.parent, 0o700)
        except OSError:
            pass
        fd, tmp_name = tempfile.mkstemp(prefix=".drafts-", suffix=".tmp", dir=self.path.parent)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(rows, handle, ensure_ascii=False, indent=2)
                handle.flush()
                os.fsync(handle.fileno())
            os.chmod(tmp_name, 0o600)
            os.replace(tmp_name, self.path)
        finally:
            try:
                os.unlink(tmp_name)
            except FileNotFoundError:
                pass
        return row
