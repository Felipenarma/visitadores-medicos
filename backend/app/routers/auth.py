import hmac
from fastapi import APIRouter, HTTPException

from ..auth import admin_password, is_locked, register_fail, register_ok, make_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/admin-login")
def admin_login(data: dict):
    """Verifica la clave del administrador en el servidor (antes estaba escrita en la página)."""
    key = "admin"
    rem = is_locked(key)
    if rem:
        raise HTTPException(status_code=429, detail=f"Demasiados intentos. Espera {rem // 60 + 1} min.")
    pw = str(data.get("password") or "")
    if not hmac.compare_digest(pw.encode(), admin_password().encode()):
        register_fail(key)
        raise HTTPException(status_code=401, detail="Clave incorrecta")
    register_ok(key)
    return {"ok": True, "token": make_token("admin")}
