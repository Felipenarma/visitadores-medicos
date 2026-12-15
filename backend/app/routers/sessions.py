from fastapi import APIRouter, Depends, Query, Request, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import datetime, timedelta
import pytz
from typing import Optional
from ..database import get_db
from ..models import UserSession, MedicalRep, LocationPing

router = APIRouter(prefix="/api/sessions", tags=["sessions"])


def _compute_duration(session: UserSession) -> int:
    """Minutos entre login_at y last_activity."""
    if not session.login_at or not session.last_activity:
        return 0
    delta = session.last_activity - session.login_at
    return max(0, int(delta.total_seconds() / 60))


CHILE_TZ = pytz.timezone("America/Santiago")
GEO_STATES = {"granted", "prompt", "denied", "unsupported", "unknown", "error"}
PING_SOURCES = {"open", "resume", "heartbeat", "doctor_create", "doctor_update"}


def _chile_day(dt_utc: datetime):
    return pytz.utc.localize(dt_utc).astimezone(CHILE_TZ).date()


def _coords(data: dict):
    lat, lng = data.get("latitude"), data.get("longitude")
    try:
        if lat is None or lng is None:
            return None, None
        lat, lng = float(lat), float(lng)
    except (TypeError, ValueError):
        return None, None
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None, None
    return lat, lng


def _apply_permission(session: UserSession, data: dict, now: datetime) -> None:
    perm = data.get("geo_permission")
    if perm in GEO_STATES:
        session.geo_permission = perm
        session.geo_checked_at = now


def _add_ping(db: Session, session: UserSession, lat, lng, now: datetime, data: dict) -> None:
    session.latitude, session.longitude = lat, lng
    src = data.get("source")
    src = src if src in PING_SOURCES else "heartbeat"
    doctor_id = int(data["doctor_id"]) if str(data.get("doctor_id") or "").isdigit() else None
    if doctor_id is not None:
        from ..models import Doctor
        doctor = db.query(Doctor).filter(Doctor.id == doctor_id).first()
        if doctor is None:
            doctor_id = None
        elif src == "doctor_create" and doctor.created_by_rep_id == session.rep_id and doctor.created_latitude is None:
            doctor.created_latitude, doctor.created_longitude = lat, lng
    db.add(LocationPing(
        rep_id=session.rep_id, session_id=session.id, latitude=lat, longitude=lng, recorded_at=now,
        source=src, doctor_id=doctor_id,
    ))


def _check_rep_access(db: Session, rep_id) -> None:
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if rep is not None and (not rep.access_enabled or not rep.is_active):
        raise HTTPException(status_code=403, detail="Acceso deshabilitado")


def _open_session(db: Session, rep_id: int, data: dict, now: datetime) -> UserSession:
    session = UserSession(rep_id=rep_id, login_at=now, last_activity=now)
    _apply_permission(session, data, now)
    db.add(session)
    db.flush()
    lat, lng = _coords(data)
    if lat is not None:
        _add_ping(db, session, lat, lng, now, data)
    return session


@router.post("/start")
def start_session(data: dict, request: Request, db: Session = Depends(get_db)):
    """Registrar inicio de sesión de un visitador."""
    rep_id = data.get("rep_id")
    if getattr(request.state, "role", None) == "rep" and str(rep_id) != str(request.state.rep_id):
        raise HTTPException(status_code=403, detail="No tienes permiso para esta acción.")
    if not rep_id:
        return {"error": "rep_id requerido"}
    _check_rep_access(db, rep_id)
    session = _open_session(db, int(rep_id), data, datetime.utcnow())
    db.commit()
    return {"session_id": session.id}


@router.post("/heartbeat")
def heartbeat(data: dict, request: Request, db: Session = Depends(get_db)):
    """Actualizar actividad (y ubicación, si viene) de la sesión del visitador.

    Se llama al abrir la app, al volver a ella, cada 5 min y al crear/editar un médico.
    Si la sesión guardada en el teléfono no existe, es de otro visitador, ya se cerró o es
    de un día anterior (hora Chile), se abre una nueva y se devuelve su id: así cada día
    con uso queda como una activación aunque el visitador nunca cierre sesión.
    """
    now = datetime.utcnow()
    role = getattr(request.state, "role", None)
    req_rep = request.state.rep_id if role == "rep" else data.get("rep_id")
    session_id = data.get("session_id")
    session = db.query(UserSession).filter(UserSession.id == session_id).first() if session_id else None

    stale = (
        session is None
        or (req_rep is not None and str(session.rep_id) != str(req_rep))
        or session.logout_at is not None
        or _chile_day(session.login_at) != _chile_day(now)
    )
    if stale:
        rep_id = req_rep if req_rep is not None else (session.rep_id if session else None)
        if not rep_id:
            return {"ok": False}
        _check_rep_access(db, rep_id)
        session = _open_session(db, int(rep_id), data, now)
        db.commit()
        return {"ok": True, "session_id": session.id, "new_session": True, "duration_minutes": 0}

    session.last_activity = now
    session.duration_minutes = _compute_duration(session)
    _apply_permission(session, data, now)
    lat, lng = _coords(data)
    if lat is not None:
        _add_ping(db, session, lat, lng, now, data)
    db.commit()
    return {"ok": True, "session_id": session.id, "new_session": False, "duration_minutes": session.duration_minutes}


@router.post("/end")
def end_session(data: dict, db: Session = Depends(get_db)):
    """Registrar cierre de sesión."""
    session_id = data.get("session_id")
    if not session_id:
        return {"ok": False}
    session = db.query(UserSession).filter(UserSession.id == session_id).first()
    if not session:
        return {"ok": False}
    now = datetime.utcnow()
    session.logout_at = now
    session.last_activity = now
    session.duration_minutes = _compute_duration(session)
    db.commit()
    return {"ok": True, "duration_minutes": session.duration_minutes}


@router.get("/rep/{rep_id}/stats")
def get_rep_session_stats(
    rep_id: int,
    days: int = Query(default=7),
    db: Session = Depends(get_db)
):
    """Estadísticas de sesión de un visitador en los últimos N días."""
    since = datetime.utcnow() - timedelta(days=days)
    # Por última actividad (no por inicio): una sesión abierta hace días pero usada hoy también cuenta
    sessions = db.query(UserSession).filter(
        UserSession.rep_id == rep_id,
        UserSession.last_activity >= since
    ).order_by(UserSession.login_at.desc()).all()

    # Agrupar por día
    from collections import defaultdict
    by_day: dict = defaultdict(lambda: {"count": 0, "duration_minutes": 0, "sessions": []})
    for s in sessions:
        day = _chile_day(s.login_at).isoformat()
        by_day[day]["count"] += 1
        by_day[day]["duration_minutes"] += s.duration_minutes or 0
        by_day[day]["sessions"].append({
            "id": s.id,
            "login_at": s.login_at.isoformat(),
            "logout_at": s.logout_at.isoformat() if s.logout_at else None,
            "duration_minutes": s.duration_minutes or 0,
        })

    total_sessions = len(sessions)
    total_minutes = sum(s.duration_minutes or 0 for s in sessions)
    days_with_activity = len(by_day)
    avg_sessions_per_day = round(total_sessions / days, 1) if days > 0 else 0
    avg_duration = round(total_minutes / total_sessions, 1) if total_sessions > 0 else 0

    return {
        "rep_id": rep_id,
        "period_days": days,
        "total_sessions": total_sessions,
        "total_minutes": total_minutes,
        "days_with_activity": days_with_activity,
        "avg_sessions_per_day": avg_sessions_per_day,
        "avg_duration_minutes": avg_duration,
        "by_day": dict(sorted(by_day.items(), reverse=True)),
    }


@router.get("/summary")
def get_all_sessions_summary(
    days: int = Query(default=7),
    db: Session = Depends(get_db)
):
    """Resumen de sesiones de todos los visitadores."""
    since = datetime.utcnow() - timedelta(days=days)
    sessions = db.query(UserSession).filter(
        UserSession.last_activity >= since
    ).order_by(UserSession.last_activity.asc()).all()
    reps = {r.id: r for r in db.query(MedicalRep).filter(MedicalRep.is_active == True).all()}

    from collections import defaultdict
    by_rep: dict = defaultdict(lambda: {"sessions": 0, "total_minutes": 0, "last_seen": None, "geo_permission": None})
    for s in sessions:  # orden ascendente: la última sesión deja su permiso y su actividad
        by_rep[s.rep_id]["sessions"] += 1
        by_rep[s.rep_id]["total_minutes"] += s.duration_minutes or 0
        by_rep[s.rep_id]["last_seen"] = s.last_activity.isoformat()
        if s.geo_permission:
            by_rep[s.rep_id]["geo_permission"] = s.geo_permission

    # Puntos de ubicación por visitador en el período
    ping_counts = dict(
        db.query(LocationPing.rep_id, func.count(LocationPing.id))
        .filter(LocationPing.recorded_at >= since)
        .group_by(LocationPing.rep_id).all()
    )

    result = []
    for rep_id, rep in reps.items():
        data = by_rep.get(rep_id, {"sessions": 0, "total_minutes": 0, "last_seen": None, "geo_permission": None})
        result.append({
            "rep_id": rep_id,
            "rep_name": rep.name,
            "sessions": data["sessions"],
            "total_minutes": data["total_minutes"],
            "avg_sessions_per_day": round(data["sessions"] / days, 1),
            "avg_duration_minutes": round(data["total_minutes"] / data["sessions"], 1) if data["sessions"] > 0 else 0,
            "last_seen": data["last_seen"],
            "geo_permission": data["geo_permission"],
            "location_points": ping_counts.get(rep_id, 0),
        })
    result.sort(key=lambda x: x["last_seen"] or "", reverse=True)
    return {"period_days": days, "reps": result}
