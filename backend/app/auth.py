"""Claves de acceso: hash seguro (PBKDF2-SHA256 con sal) y límite de intentos fallidos."""
import hashlib
import hmac
import os
import secrets
import threading
import time

_ITER = 200_000
_LOCK = threading.Lock()
_FAILS: dict = {}          # clave -> (intentos, bloqueado_hasta)
MAX_FAILS = 5
LOCK_SECONDS = 5 * 60


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _ITER)
    return f"pbkdf2_sha256${_ITER}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_hex, hash_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iters))
        return hmac.compare_digest(dk.hex(), hash_hex)
    except Exception:
        return False


def is_locked(key: str) -> int:
    """Segundos que faltan de bloqueo (0 = no bloqueado)."""
    with _LOCK:
        n, until = _FAILS.get(key, (0, 0))
        rem = int(until - time.time())
        return rem if rem > 0 else 0


def register_fail(key: str) -> None:
    with _LOCK:
        n, until = _FAILS.get(key, (0, 0))
        if until and until < time.time():
            n = 0
        n += 1
        _FAILS[key] = (n, time.time() + LOCK_SECONDS if n >= MAX_FAILS else 0)


def register_ok(key: str) -> None:
    with _LOCK:
        _FAILS.pop(key, None)


def admin_password() -> str:
    # Definir ADMIN_PASSWORD en Railway; si no existe se mantiene la clave anterior para no dejar fuera al admin.
    return (os.getenv("ADMIN_PASSWORD") or "narma2026").strip()


# ── Sesiones firmadas ─────────────────────────────────────────────────────────
import base64
import json

ADMIN_TTL = 12 * 3600            # 12 horas
REP_TTL = 30 * 24 * 3600         # 30 días (se revoca antes si se bloquea o se cambia la clave)
INTERNAL_TOKEN = secrets.token_urlsafe(32)   # solo para llamadas internas del propio servidor


def _secret() -> bytes:
    s = (os.getenv("SECRET_KEY") or "").strip()
    if not s:
        # Respaldo estable entre reinicios si no se definió SECRET_KEY (recomendado definirla en Railway)
        s = "vm-" + (os.getenv("DATABASE_URL") or "local") + "|" + admin_password()
    return hashlib.sha256(s.encode("utf-8")).digest()


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def make_token(role: str, rep_id=None, pw_at=None, device=None) -> str:
    now = int(time.time())
    payload = {"r": role, "id": rep_id, "pw": pw_at, "iat": now,
               "exp": now + (ADMIN_TTL if role == "admin" else REP_TTL)}
    if device:
        payload["d"] = device
    body = _b64(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64(hmac.new(_secret(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def read_token(token: str):
    try:
        body, sig = token.split(".")
        good = _b64(hmac.new(_secret(), body.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, good):
            return None
        payload = json.loads(_unb64(body))
        if int(payload.get("exp", 0)) < time.time():
            return None
        return payload
    except Exception:
        return None
