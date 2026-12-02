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
