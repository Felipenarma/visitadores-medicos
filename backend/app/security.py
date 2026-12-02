"""Control de acceso a la API: toda consulta exige una sesión firmada (salvo unas pocas públicas).

- Administrador: acceso total.
- Visitador: solo a lo que usa su vista y solo a SUS datos (rep_id propio).
- Sesión de visitador se revoca al bloquear su acceso o cambiar su clave.
- Visitador: solo desde la app instalada en un teléfono aprobado (rep_devices).
"""
import json
import os
import re
import time
from urllib.parse import parse_qsl, urlencode

from .auth import INTERNAL_TOKEN, read_token

# Rutas que no requieren sesión
PUBLIC = [
    ("GET", r"^/$"), ("GET", r"^/health$"),
    ("POST", r"^/api/auth/admin-login$"),
    ("POST", r"^/api/reps/login$"),
    ("GET", r"^/api/reps/login-options/?$"),
    # Archivos que se comparten por enlace (QR y folletos para médicos) y descargas con token propio
    ("GET", r"^/api/images/\d+/file$"),
    ("GET", r"^/api/knowledge/\d+/file$"),
    ("GET", r"^/api/mike/export/[^/]+$"),
]
# API externa (Tablero CEO): tiene su propio token (EXPORT_API_TOKEN)
EXTERNAL = [r"^/api/export(/|$)"]

# Lo que un visitador puede consultar ({rep} = su propio id)
REP_ALLOWED = [
    ("GET", r"^/api/reps/{rep}(/access|/target)?/?$"),
    ("GET", r"^/api/business-lines/?$"),
    ("GET", r"^/api/doctors/?$"), ("POST", r"^/api/doctors/?$"),
    ("GET", r"^/api/doctors/\d+/?$"), ("PUT", r"^/api/doctors/\d+/?$"),
    ("GET", r"^/api/visits/?$"), ("POST", r"^/api/visits/?$"), ("PUT", r"^/api/visits/\d+/?$"),
    ("GET", r"^/api/dashboard/rep/{rep}/[\w-]+/?$"),
    ("GET", r"^/api/dashboard/doctor-ranking/?$"),
    ("GET", r"^/api/dashboard/rep-commissions/?$"),
    ("GET", r"^/api/dashboard/commissions-comparison/?$"),
    ("GET", r"^/api/dashboard/doctor/\d+/sales-history/?$"),
    ("POST", r"^/api/agent/chat/?$"),
    ("GET", r"^/api/agent/history/{rep}/?$"), ("DELETE", r"^/api/agent/history/{rep}/?$"),
    ("POST", r"^/api/sessions/(start|heartbeat|end)/?$"),
]
# En estas consultas del visitador se fuerza rep_id = el suyo
FORCE_REP_QUERY = [r"^/api/doctors/?$", r"^/api/visits/?$", r"^/api/dashboard/doctor-ranking/?$"]

_rep_cache: dict = {}   # rep_id -> (expira, access_ok, pw_at)


def _rep_state(rep_id: int):
    now = time.time()
    hit = _rep_cache.get(rep_id)
    if hit and hit[0] > now:
        return hit[1], hit[2]
    from .database import SessionLocal
    from .models import MedicalRep
    db = SessionLocal()
    try:
        rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
        ok = bool(rep and rep.is_active and rep.access_enabled and rep.password_hash)
        pw = rep.password_updated_at.isoformat() if rep and rep.password_updated_at else None
    finally:
        db.close()
    _rep_cache[rep_id] = (now + 30, ok, pw)
    return ok, pw


def invalidate_rep(rep_id: int) -> None:
    _rep_cache.pop(rep_id, None)
    for k in [k for k in _dev_cache if k[0] == rep_id]:
        _dev_cache.pop(k, None)


_dev_cache: dict = {}   # (rep_id, device_id) -> (expira, aprobado)


def _device_ok(rep_id: int, device_id: str) -> bool:
    now = time.time()
    hit = _dev_cache.get((rep_id, device_id))
    if hit and hit[0] > now:
        return hit[1]
    from .database import SessionLocal
    from .models import RepDevice
    db = SessionLocal()
    try:
        d = db.query(RepDevice).filter(RepDevice.rep_id == rep_id, RepDevice.device_id == device_id).first()
        ok = bool(d and d.status == "approved")
    finally:
        db.close()
    _dev_cache[(rep_id, device_id)] = (now + 30, ok)
    return ok


def _match(rules, method, path, rep_id=None):
    for m, pat in rules:
        if m != method:
            continue
        if rep_id is not None:
            pat = pat.replace("{rep}", str(rep_id))
        if re.match(pat, path):
            return True
    return False


async def _send_json(send, status, detail, code=None):
    data = {"detail": detail}
    if code:
        data["code"] = code
    body = json.dumps(data).encode()
    await send({"type": "http.response.start", "status": status,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
    await send({"type": "http.response.body", "body": body})


class AuthMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        method = scope["method"].upper()
        path = scope["path"]
        if method == "OPTIONS" or _match(PUBLIC, method, path) or any(re.match(p, path) for p in EXTERNAL):
            return await self.app(scope, receive, send)

        headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
        state = scope.setdefault("state", {})

        # Llamadas internas del propio servidor (reporte semanal de Mike)
        if headers.get("x-internal-token") == INTERNAL_TOKEN:
            state.update(role="admin", rep_id=None)
            return await self.app(scope, receive, send)

        # Descarga automática del respaldo en el Mac (token propio)
        backup_tok = (os.getenv("BACKUP_TOKEN") or "").strip()
        if backup_tok and path == "/api/backups/latest/download" and method == "GET" \
                and headers.get("x-backup-token", "") == backup_tok:
            state.update(role="admin", rep_id=None)
            return await self.app(scope, receive, send)

        auth = headers.get("authorization", "")
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        payload = read_token(token) if token else None
        if not payload:
            return await _send_json(send, 401, "Sesión no válida o vencida. Ingresa nuevamente.")

        role = payload.get("r")
        if role == "admin":
            state.update(role="admin", rep_id=None)
            return await self.app(scope, receive, send)

        if role != "rep" or not payload.get("id"):
            return await _send_json(send, 401, "Sesión no válida. Ingresa nuevamente.")
        rep_id = int(payload["id"])
        ok, pw = _rep_state(rep_id)
        if not ok or (pw or None) != (payload.get("pw") or None):
            return await _send_json(send, 401, "Tu sesión fue cerrada (acceso o clave cambiados). Ingresa nuevamente.")
        # Solo desde la app instalada en un teléfono aprobado por el administrador
        dev = str(payload.get("d") or "")
        if not dev or not _device_ok(rep_id, dev):
            return await _send_json(send, 401, "Este teléfono ya no está autorizado. Contacta al administrador.", code="device")
        if not _match(REP_ALLOWED, method, path, rep_id):
            return await _send_json(send, 403, "No tienes permiso para esta acción.")

        if any(re.match(p, path) for p in FORCE_REP_QUERY):
            qs = [(k, v) for k, v in parse_qsl(scope.get("query_string", b"").decode(), keep_blank_values=True) if k != "rep_id"]
            qs.append(("rep_id", str(rep_id)))
            scope = dict(scope, query_string=urlencode(qs).encode())
        state.update(role="rep", rep_id=rep_id)
        return await self.app(scope, receive, send)
