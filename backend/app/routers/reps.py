import traceback
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import List
from datetime import datetime
from ..database import get_db
from ..models import MedicalRep, Doctor, Visit, RepTarget, BusinessLine, UserSession, AgentConversationMessage, RepDevice
import re
from ..schemas import MedicalRepCreate, MedicalRepUpdate, MedicalRepOut

router = APIRouter(prefix="/api/reps", tags=["reps"])


def _rep_out(rep: MedicalRep, db: Session) -> MedicalRepOut:
    count = db.query(func.count(Doctor.id)).filter(
        Doctor.rep_id == rep.id,
        Doctor.is_active == True
    ).scalar()
    out = MedicalRepOut.model_validate(rep)
    out.doctor_count = count
    out.has_password = bool(rep.password_hash)
    out.business_lines = list(rep.business_lines)
    return out


def _set_business_lines(rep: MedicalRep, ids: List[int], db: Session):
    if ids is None:
        return
    bls = db.query(BusinessLine).filter(BusinessLine.id.in_(ids)).all() if ids else []
    rep.business_lines = bls


@router.get("/", response_model=List[MedicalRepOut])
def get_reps(db: Session = Depends(get_db)):
    reps = db.query(MedicalRep).all()
    return [_rep_out(r, db) for r in reps]


_DEVICE_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")


@router.post("/login")
def rep_login(data: dict, request: Request, db: Session = Depends(get_db)):
    """Ingreso del visitador con su clave. Bloquea 5 min tras 5 intentos fallidos."""
    from ..auth import verify_password, is_locked, register_fail, register_ok
    try:
        rep_id = int(data.get("rep_id"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Selecciona tu perfil")
    password = str(data.get("password") or "")
    key = f"rep:{rep_id}"
    rem = is_locked(key)
    if rem:
        raise HTTPException(status_code=429, detail=f"Demasiados intentos fallidos. Espera {rem // 60 + 1} min y vuelve a intentar.")
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if not rep or not rep.is_active or not rep.access_enabled:
        raise HTTPException(status_code=403, detail="Tu acceso a la plataforma está deshabilitado. Contacta al administrador.")
    if not rep.password_hash:
        raise HTTPException(status_code=403, detail="Aún no tienes clave asignada. Pídela al administrador.")
    if not verify_password(password, rep.password_hash):
        register_fail(key)
        raise HTTPException(status_code=401, detail="Clave incorrecta")
    register_ok(key)

    # Solo desde la app instalada y en un teléfono aprobado por el administrador
    device_id = str(data.get("device_id") or "")
    if data.get("app_mode") != "standalone" or not _DEVICE_RE.match(device_id):
        raise HTTPException(status_code=403, detail={
            "code": "app_required",
            "message": "El ingreso solo está permitido desde la app Narma instalada en tu teléfono."})
    dev = db.query(RepDevice).filter(RepDevice.rep_id == rep.id, RepDevice.device_id == device_id).first()
    if not dev:
        dev = RepDevice(rep_id=rep.id, device_id=device_id, status="pending",
                        label=str(data.get("device_label") or "")[:120] or None,
                        user_agent=(request.headers.get("user-agent") or "")[:400] or None)
        db.add(dev)
        db.commit()
    if dev.status != "approved":
        code = "device_revoked" if dev.status == "revoked" else "device_pending"
        msg = ("Este teléfono fue bloqueado por el administrador." if code == "device_revoked" else
               "Este teléfono está pendiente de aprobación. Avísale al administrador para que lo autorice y vuelve a ingresar.")
        raise HTTPException(status_code=403, detail={"code": code, "message": msg})
    dev.last_login_at = datetime.utcnow()
    db.commit()

    from ..auth import make_token
    pw_at = rep.password_updated_at.isoformat() if rep.password_updated_at else None
    return {"rep_id": rep.id, "name": rep.name, "email": rep.email, "password_updated_at": pw_at,
            "token": make_token("rep", rep.id, pw_at, device=device_id)}


@router.get("/login-options")
def login_options(db: Session = Depends(get_db)):
    """Lista pública mínima para la pantalla de ingreso: solo id y nombre de visitadores habilitados."""
    reps = db.query(MedicalRep).filter(MedicalRep.is_active == True, MedicalRep.access_enabled == True)  # noqa: E712
    return [{"id": r.id, "name": r.name} for r in reps.order_by(MedicalRep.name).all()]


def _device_out(d: RepDevice, rep_name=None):
    return {"id": d.id, "rep_id": d.rep_id, "rep_name": rep_name, "label": d.label, "user_agent": d.user_agent,
            "status": d.status,
            "created_at": d.created_at.isoformat() if d.created_at else None,
            "approved_at": d.approved_at.isoformat() if d.approved_at else None,
            "last_login_at": d.last_login_at.isoformat() if d.last_login_at else None}


@router.get("/devices")
def list_devices(rep_id: int = Query(default=None), status: str = Query(default=None), db: Session = Depends(get_db)):
    """Teléfonos registrados por los visitadores (solo administrador)."""
    q = db.query(RepDevice, MedicalRep.name).join(MedicalRep, MedicalRep.id == RepDevice.rep_id)
    if rep_id:
        q = q.filter(RepDevice.rep_id == rep_id)
    if status:
        q = q.filter(RepDevice.status == status)
    rows = q.order_by(RepDevice.created_at.desc()).all()
    return [_device_out(d, n) for d, n in rows]


@router.put("/devices/{device_pk}")
def set_device_status(device_pk: int, data: dict, db: Session = Depends(get_db)):
    """Aprobar o bloquear un teléfono (solo administrador)."""
    status = str(data.get("status") or "")
    if status not in ("approved", "revoked"):
        raise HTTPException(status_code=400, detail="Estado no válido")
    d = db.query(RepDevice).filter(RepDevice.id == device_pk).first()
    if not d:
        raise HTTPException(status_code=404, detail="Dispositivo no encontrado")
    d.status = status
    if status == "approved":
        d.approved_at = datetime.utcnow()
    if label := str(data.get("label") or "").strip():
        d.label = label[:120]
    db.commit()
    from ..security import invalidate_rep
    invalidate_rep(d.rep_id)
    return _device_out(d)


@router.delete("/devices/{device_pk}")
def delete_device(device_pk: int, db: Session = Depends(get_db)):
    """Eliminar un teléfono de la lista (si vuelve a ingresar, quedará pendiente)."""
    d = db.query(RepDevice).filter(RepDevice.id == device_pk).first()
    if not d:
        raise HTTPException(status_code=404, detail="Dispositivo no encontrado")
    rep_id = d.rep_id
    db.delete(d)
    db.commit()
    from ..security import invalidate_rep
    invalidate_rep(rep_id)
    return {"ok": True}


@router.put("/{rep_id}/password")
def set_rep_password(rep_id: int, data: dict, db: Session = Depends(get_db)):
    """El administrador asigna o cambia la clave de un visitador. Mínimo 4 caracteres."""
    from ..auth import hash_password
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Visitador no encontrado")
    password = str(data.get("password") or "").strip()
    if len(password) < 4:
        raise HTTPException(status_code=400, detail="La clave debe tener al menos 4 caracteres")
    rep.password_hash = hash_password(password)
    rep.password_updated_at = datetime.utcnow()
    from ..security import invalidate_rep
    invalidate_rep(rep_id)
    # Cerrar sesiones abiertas: tendrá que volver a entrar con la clave nueva
    now = datetime.utcnow()
    for s in db.query(UserSession).filter(UserSession.rep_id == rep_id, UserSession.logout_at.is_(None)).all():
        s.logout_at = now
    db.commit()
    return {"rep_id": rep_id, "has_password": True, "password_updated_at": rep.password_updated_at.isoformat()}


@router.get("/{rep_id}/access")
def get_rep_access(rep_id: int, db: Session = Depends(get_db)):
    """Consulta liviana que hace la app del visitador para saber si sigue habilitado."""
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if not rep:
        return {"rep_id": rep_id, "access_enabled": False, "exists": False}
    enabled = bool(rep.access_enabled) and bool(rep.is_active)
    return {"rep_id": rep_id, "access_enabled": enabled, "exists": True,
            "has_password": bool(rep.password_hash),
            "password_updated_at": rep.password_updated_at.isoformat() if rep.password_updated_at else None}


@router.put("/{rep_id}/access")
def set_rep_access(rep_id: int, data: dict, db: Session = Depends(get_db)):
    """Habilita o deshabilita el acceso de un visitador a la plataforma (admin)."""
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Visitador no encontrado")
    rep.access_enabled = bool(data.get("enabled"))
    from ..security import invalidate_rep
    invalidate_rep(rep_id)
    if not rep.access_enabled:
        # Cerrar las sesiones de seguimiento abiertas
        now = datetime.utcnow()
        for s in db.query(UserSession).filter(UserSession.rep_id == rep_id, UserSession.logout_at.is_(None)).all():
            s.logout_at = now
    db.commit()
    return {"rep_id": rep_id, "access_enabled": rep.access_enabled}


@router.get("/{rep_id}", response_model=MedicalRepOut)
def get_rep(rep_id: int, db: Session = Depends(get_db)):
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Visitador no encontrado")
    return _rep_out(rep, db)


@router.post("/", response_model=MedicalRepOut)
def create_rep(data: MedicalRepCreate, db: Session = Depends(get_db)):
    existing = db.query(MedicalRep).filter(MedicalRep.email == data.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Ya existe un visitador con ese email")
    bl_ids = data.business_line_ids or []
    rep_data = data.model_dump(exclude={"business_line_ids"})
    rep = MedicalRep(**rep_data)
    db.add(rep)
    db.flush()
    _set_business_lines(rep, bl_ids, db)
    db.commit()
    db.refresh(rep)
    return _rep_out(rep, db)


@router.put("/{rep_id}", response_model=MedicalRepOut)
def update_rep(rep_id: int, data: MedicalRepUpdate, db: Session = Depends(get_db)):
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Visitador no encontrado")
    update_data = data.model_dump(exclude_unset=True, exclude={"business_line_ids"})
    for key, value in update_data.items():
        setattr(rep, key, value)
    if data.business_line_ids is not None:
        _set_business_lines(rep, data.business_line_ids, db)
    db.commit()
    db.refresh(rep)
    return _rep_out(rep, db)


@router.get("/{rep_id}/target")
def get_rep_target(rep_id: int, month: int = Query(default=None), year: int = Query(default=None), db: Session = Depends(get_db)):
    now = datetime.utcnow()
    m = month or now.month
    y = year or now.year
    target = db.query(RepTarget).filter(
        RepTarget.rep_id == rep_id, RepTarget.month == m, RepTarget.year == y
    ).first()
    return {"rep_id": rep_id, "month": m, "year": y, "target_visits": target.target_visits if target else 0}


@router.post("/{rep_id}/target")
def set_rep_target(rep_id: int, data: dict, db: Session = Depends(get_db)):
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Visitador no encontrado")
    month = data.get("month", datetime.utcnow().month)
    year = data.get("year", datetime.utcnow().year)
    target_visits = int(data.get("target_visits", 0))
    target = db.query(RepTarget).filter(
        RepTarget.rep_id == rep_id, RepTarget.month == month, RepTarget.year == year
    ).first()
    if target:
        target.target_visits = target_visits
    else:
        target = RepTarget(rep_id=rep_id, month=month, year=year, target_visits=target_visits)
        db.add(target)
    db.commit()
    return {"rep_id": rep_id, "month": month, "year": year, "target_visits": target_visits}


@router.delete("/{rep_id}")
def delete_rep(rep_id: int, db: Session = Depends(get_db)):
    rep = db.query(MedicalRep).filter(MedicalRep.id == rep_id).first()
    if not rep:
        raise HTTPException(status_code=404, detail="Visitador no encontrado")
    try:
        doctors_updated = db.query(Doctor).filter(Doctor.rep_id == rep_id).update({"rep_id": None}, synchronize_session=False)
        visits_deleted = db.query(Visit).filter(Visit.rep_id == rep_id).delete(synchronize_session=False)
        db.query(RepTarget).filter(RepTarget.rep_id == rep_id).delete(synchronize_session=False)
        db.query(UserSession).filter(UserSession.rep_id == rep_id).delete(synchronize_session=False)
        db.query(AgentConversationMessage).filter(AgentConversationMessage.rep_id == rep_id).delete(synchronize_session=False)
        db.query(RepDevice).filter(RepDevice.rep_id == rep_id).delete(synchronize_session=False)
        db.delete(rep)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Error al eliminar: {str(e)}\n{traceback.format_exc()}")
    return {
        "message": f"Visitador eliminado. {doctors_updated} médico(s) desasignados, {visits_deleted} visita(s) eliminadas."
    }
