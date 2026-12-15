from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import text
from datetime import datetime, timedelta
import random

from .database import engine, get_db, Base
from .models import BusinessLine, MedicalRep, Doctor, Visit, Sale
from .routers import auth as auth_router
from .routers import business_lines, reps, doctors, visits, sales, cardex, dashboard, ai_agent, images, mike, knowledge, sessions, export, backups

# Create tables (checkfirst=True avoids errors if tables already exist)
Base.metadata.create_all(bind=engine, checkfirst=True)

# Migración segura: cada statement en su propia conexión para evitar transacciones abortadas
def run_migrations():
    migrations = [
        "ALTER TABLE sales ADD COLUMN IF NOT EXISTS rut_doctor VARCHAR(20)",
        "ALTER TABLE sales ADD COLUMN IF NOT EXISTS rut_paciente VARCHAR(20)",
        "ALTER TABLE sales ADD COLUMN IF NOT EXISTS nombre_paciente VARCHAR(200)",
        "ALTER TABLE sales ADD COLUMN IF NOT EXISTS categoria VARCHAR(200)",
        "ALTER TABLE sales ALTER COLUMN categoria TYPE VARCHAR(200)",
        "ALTER TABLE sales ADD COLUMN IF NOT EXISTS external_id VARCHAR(200)",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS rut VARCHAR(20)",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS medical_center VARCHAR(200)",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS city VARCHAR(100)",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS commune VARCHAR(100)",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS created_from VARCHAR(50)",
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_sales_external_id ON sales (external_id) WHERE external_id IS NOT NULL",
        "CREATE INDEX IF NOT EXISTS ix_sales_rut_doctor ON sales (rut_doctor) WHERE rut_doctor IS NOT NULL",
        "CREATE INDEX IF NOT EXISTS ix_doctors_rut ON doctors (rut) WHERE rut IS NOT NULL",
        "ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS file_data BYTEA",
        "ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS original_filename VARCHAR(255)",
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_rep_targets_rep_month_year ON rep_targets (rep_id, month, year)",
        "CREATE TABLE IF NOT EXISTS rep_business_lines (rep_id INTEGER REFERENCES medical_reps(id) ON DELETE CASCADE, business_line_id INTEGER REFERENCES business_lines(id) ON DELETE CASCADE, PRIMARY KEY (rep_id, business_line_id))",
        "CREATE TABLE IF NOT EXISTS mike_memory (id SERIAL PRIMARY KEY, content TEXT NOT NULL, category VARCHAR(50) DEFAULT 'general', created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())",
        "CREATE TABLE IF NOT EXISTS agent_memory (id SERIAL PRIMARY KEY, rep_id INTEGER REFERENCES medical_reps(id) ON DELETE CASCADE, content TEXT NOT NULL, category VARCHAR(50) DEFAULT 'general', created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW())",
        "CREATE INDEX IF NOT EXISTS ix_agent_memory_rep_id ON agent_memory (rep_id)",
        "CREATE TABLE IF NOT EXISTS agent_conversation_messages (id SERIAL PRIMARY KEY, rep_id INTEGER REFERENCES medical_reps(id) ON DELETE CASCADE, role VARCHAR(20) NOT NULL, content TEXT NOT NULL, created_at TIMESTAMP DEFAULT NOW())",
        "CREATE INDEX IF NOT EXISTS ix_agent_conversation_messages_rep_id ON agent_conversation_messages (rep_id)",
        "ALTER TABLE visits ADD COLUMN IF NOT EXISTS latitude FLOAT",
        "ALTER TABLE visits ADD COLUMN IF NOT EXISTS longitude FLOAT",
        "ALTER TABLE agent_conversation_messages ADD COLUMN IF NOT EXISTS latitude FLOAT",
        "ALTER TABLE agent_conversation_messages ADD COLUMN IF NOT EXISTS longitude FLOAT",
        "ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS latitude FLOAT",
        "ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS longitude FLOAT",
        "CREATE TABLE IF NOT EXISTS location_pings (id SERIAL PRIMARY KEY, rep_id INTEGER REFERENCES medical_reps(id) ON DELETE CASCADE, session_id INTEGER REFERENCES user_sessions(id) ON DELETE SET NULL, latitude FLOAT NOT NULL, longitude FLOAT NOT NULL, recorded_at TIMESTAMP DEFAULT NOW())",
        "CREATE INDEX IF NOT EXISTS ix_location_pings_rep_id ON location_pings (rep_id)",
        "CREATE INDEX IF NOT EXISTS ix_location_pings_recorded_at ON location_pings (recorded_at)",
        "ALTER TABLE doctor_completeness_snapshots ADD COLUMN IF NOT EXISTS with_specialty INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS info_completed_at TIMESTAMP",
        "ALTER TABLE visits ADD COLUMN IF NOT EXISTS origin VARCHAR(30)",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS has_commission BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE medical_reps ADD COLUMN IF NOT EXISTS access_enabled BOOLEAN NOT NULL DEFAULT TRUE",
        "ALTER TABLE medical_reps ADD COLUMN IF NOT EXISTS password_hash VARCHAR(200)",
        "ALTER TABLE medical_reps ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMP",
        # RUT/pasaporte de hasta 50 caracteres (antes 20: un pasaporte extranjero hacía fallar la carga de ventas)
        "ALTER TABLE sales ALTER COLUMN rut_paciente TYPE VARCHAR(50)",
        "ALTER TABLE sales ALTER COLUMN rut_doctor TYPE VARCHAR(50)",
        "ALTER TABLE doctors ALTER COLUMN rut TYPE VARCHAR(50)",
        # Seguimiento de ubicación: permiso del teléfono, origen de cada punto y quién/dónde creó cada médico
        "ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS geo_permission VARCHAR(20)",
        "ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS geo_checked_at TIMESTAMP",
        "ALTER TABLE location_pings ADD COLUMN IF NOT EXISTS source VARCHAR(30)",
        "ALTER TABLE location_pings ADD COLUMN IF NOT EXISTS doctor_id INTEGER REFERENCES doctors(id) ON DELETE SET NULL",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS created_by_rep_id INTEGER",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS created_latitude FLOAT",
        "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS created_longitude FLOAT",
    ]
    for stmt in migrations:
        try:
            with engine.connect() as conn:
                conn.execute(text(stmt))
                conn.commit()
        except Exception:
            pass

try:
    run_migrations()
except Exception:
    pass

def clean_nan_values():
    """Limpia valores NaN guardados como float en PostgreSQL."""
    with engine.connect() as conn:
        try:
            conn.execute(text("UPDATE sales SET amount = NULL WHERE amount = 'NaN'::float"))
            conn.commit()
        except Exception:
            pass

clean_nan_values()

import os as _os
_docs = _os.getenv("ENABLE_API_DOCS", "").lower() in ("1", "true", "yes")
app = FastAPI(title="Visitadores Médicos API", version="1.0.0",
              docs_url="/docs" if _docs else None, redoc_url=None,
              openapi_url="/openapi.json" if _docs else None)

# Toda la API exige sesión firmada (ver app/security.py). Se agrega antes que CORS
# para que CORS quede por fuera y las respuestas 401/403 lleguen al navegador.
from .security import AuthMiddleware
app.add_middleware(AuthMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

# Include routers
app.include_router(business_lines.router)
app.include_router(auth_router.router)
app.include_router(reps.router)
app.include_router(doctors.router)
app.include_router(visits.router)
app.include_router(sales.router)
app.include_router(cardex.router)
app.include_router(dashboard.router)
app.include_router(ai_agent.router)
app.include_router(images.router)
app.include_router(mike.router)
app.include_router(knowledge.router)
app.include_router(sessions.router)
app.include_router(export.router)
app.include_router(backups.router)


def seed_business_lines(db: Session):
    default_lines = [
        {"name": "Cannabis Medicinal", "description": "Productos de cannabis medicinal", "color": "#10B981"},
        {"name": "Hormonas", "description": "Tratamientos hormonales", "color": "#8B5CF6"},
        {"name": "Dermatología", "description": "Productos dermatológicos", "color": "#F59E0B"},
        {"name": "Control de Peso", "description": "Soluciones para control de peso", "color": "#EF4444"},
        {"name": "Suero Terapia", "description": "Terapias con sueros", "color": "#3B82F6"},
        {"name": "Veterinaria", "description": "Productos veterinarios", "color": "#84CC16"},
    ]
    for line_data in default_lines:
        existing = db.query(BusinessLine).filter(BusinessLine.name == line_data["name"]).first()
        if not existing:
            line = BusinessLine(**line_data)
            db.add(line)
    db.commit()


def run_weekly_report_job():
    """Called by APScheduler every Monday at 8:00 AM Chile time."""
    try:
        # Call own endpoint internally
        import urllib.request
        import os
        from .auth import INTERNAL_TOKEN
        req = urllib.request.Request(
            f"http://127.0.0.1:{os.getenv('PORT', '8000')}/api/mike/weekly-report",
            method="POST",
            headers={"Content-Type": "application/json", "X-Internal-Token": INTERNAL_TOKEN}
        )
        urllib.request.urlopen(req, timeout=60)
    except Exception:
        pass


def run_completeness_snapshot_job():
    """Guarda la foto diaria de completitud de datos de médicos por visitador."""
    from .database import SessionLocal
    from .completeness import record_all_snapshots
    db = SessionLocal()
    try:
        record_all_snapshots(db)
    except Exception:
        pass
    finally:
        db.close()


# APScheduler setup
try:
    from apscheduler.schedulers.background import BackgroundScheduler
    from apscheduler.triggers.cron import CronTrigger
    import pytz

    scheduler = BackgroundScheduler(timezone=pytz.utc)
    # Every Monday at 8:00 AM Chile time (UTC-3 / UTC-4 depending on DST)
    # Chile Standard Time = UTC-3, Chile Summer Time = UTC-4
    # Using America/Santiago which handles DST automatically
    chile_tz = pytz.timezone("America/Santiago")
    scheduler.add_job(
        run_weekly_report_job,
        CronTrigger(day_of_week="mon", hour=8, minute=0, timezone=chile_tz)
    )
    # Respaldo semanal de médicos + ventas (lunes 6:00 hora Chile)
    from .backup import run_weekly_backup_job
    scheduler.add_job(
        run_weekly_backup_job,
        CronTrigger(day_of_week="mon", hour=6, minute=0, timezone=chile_tz)
    )
    # Visitas automáticas a prescriptores con venta baja vs mes anterior (7:00 hora Chile)
    from .low_sales import run_low_sales_job
    scheduler.add_job(
        run_low_sales_job,
        CronTrigger(hour=7, minute=0, timezone=chile_tz)
    )
    # Foto diaria de completitud de datos de médicos (23:50 hora Chile)
    scheduler.add_job(
        run_completeness_snapshot_job,
        CronTrigger(hour=23, minute=50, timezone=chile_tz)
    )
except ImportError:
    scheduler = None


@app.on_event("startup")
def startup_event():
    db = next(get_db())
    try:
        seed_business_lines(db)
    finally:
        db.close()

    # Foto inicial del día (el historial de completitud parte desde el primer arranque)
    run_completeness_snapshot_job()

    # Revisión de venta baja al arrancar (idempotente: no duplica visitas)
    try:
        from .low_sales import run_low_sales_job
        run_low_sales_job()
    except Exception:
        pass

    if scheduler is not None:
        scheduler.start()


@app.on_event("shutdown")
def shutdown_event():
    if scheduler is not None and scheduler.running:
        scheduler.shutdown(wait=False)


@app.get("/")
def root():
    return {"message": "Visitadores Médicos API", "version": "1.0.0", "status": "running"}


@app.get("/health")
def health():
    return {"status": "healthy", "timestamp": datetime.utcnow().isoformat()}


@app.post("/api/seed")
def seed_sample_data(db: Session = Depends(get_db)):
    """Seed sample data for testing."""
    # Create sample reps
    rep_data = [
        {"name": "María González", "email": "maria@pharma.com", "phone": "555-0001", "territory": "Norte", "zone": "CDMX"},
        {"name": "Carlos Ramírez", "email": "carlos@pharma.com", "phone": "555-0002", "territory": "Sur", "zone": "Guadalajara"},
        {"name": "Ana Martínez", "email": "ana@pharma.com", "phone": "555-0003", "territory": "Centro", "zone": "Monterrey"},
    ]

    reps = []
    for data in rep_data:
        existing = db.query(MedicalRep).filter(MedicalRep.email == data["email"]).first()
        if not existing:
            rep = MedicalRep(**data)
            db.add(rep)
            db.flush()
            reps.append(rep)
        else:
            reps.append(existing)

    business_lines = db.query(BusinessLine).all()
    bl_map = {bl.name: bl for bl in business_lines}

    specialties = ["Dermatología", "Endocrinología", "Medicina General", "Ginecología", "Oncología", "Neurología"]
    doctor_data = [
        {"name": "Dr. Juan Pérez", "specialty": "Dermatología", "phone": "555-1001", "visit_frequency": 30},
        {"name": "Dra. Laura Sánchez", "specialty": "Endocrinología", "phone": "555-1002", "visit_frequency": 14},
        {"name": "Dr. Roberto Flores", "specialty": "Medicina General", "phone": "555-1003", "visit_frequency": 21},
        {"name": "Dra. Carmen López", "specialty": "Ginecología", "phone": "555-1004", "visit_frequency": 30},
        {"name": "Dr. Miguel Torres", "specialty": "Oncología", "phone": "555-1005", "visit_frequency": 7},
        {"name": "Dra. Patricia Ruiz", "specialty": "Neurología", "phone": "555-1006", "visit_frequency": 14},
        {"name": "Dr. Alejandro Morales", "specialty": "Dermatología", "phone": "555-1007", "visit_frequency": 30},
        {"name": "Dra. Sofía Herrera", "specialty": "Endocrinología", "phone": "555-1008", "visit_frequency": 21},
        {"name": "Dr. Fernando Castro", "specialty": "Medicina General", "phone": "555-1009", "visit_frequency": 30},
        {"name": "Dra. Isabel Díaz", "specialty": "Ginecología", "phone": "555-1010", "visit_frequency": 14},
    ]

    bl_list = list(bl_map.values())
    doctors = []
    for i, data in enumerate(doctor_data):
        existing = db.query(Doctor).filter(Doctor.name == data["name"]).first()
        if not existing:
            bl = bl_list[i % len(bl_list)] if bl_list else None
            rep = reps[i % len(reps)] if reps else None
            doc = Doctor(
                name=data["name"],
                specialty=data["specialty"],
                phone=data["phone"],
                address=f"Calle {i+1} No. {100+i}, Col. Centro",
                visit_frequency=data["visit_frequency"],
                business_line_id=bl.id if bl else None,
                rep_id=rep.id if rep else None,
                prescribes_products=f"Producto {chr(65+i)}, Producto {chr(66+i)}"
            )
            db.add(doc)
            db.flush()
            doctors.append(doc)
        else:
            doctors.append(existing)

    # Create visits for past 3 months and next 3 months
    now = datetime.utcnow()
    visits_created = 0
    for doc in doctors:
        if not doc.rep_id or not doc.visit_frequency:
            continue
        freq = doc.visit_frequency
        # Past visits
        date = now - timedelta(days=90)
        while date < now:
            statuses = ["completed", "completed", "completed", "missed"]
            visit = Visit(
                doctor_id=doc.id,
                rep_id=doc.rep_id,
                scheduled_date=date,
                actual_date=date if random.choice([True, True, False]) else None,
                status=random.choice(statuses),
                notes="Visita registrada" if random.choice([True, False]) else None
            )
            db.add(visit)
            visits_created += 1
            date += timedelta(days=freq)
        # Future visits
        date = now + timedelta(days=freq)
        end = now + timedelta(days=90)
        while date < end:
            visit = Visit(
                doctor_id=doc.id,
                rep_id=doc.rep_id,
                scheduled_date=date,
                status="scheduled"
            )
            db.add(visit)
            visits_created += 1
            date += timedelta(days=freq)

    db.commit()

    return {
        "message": "Datos de muestra creados exitosamente",
        "reps_created": len([r for r in reps if r.id]),
        "doctors_created": len([d for d in doctors if d.id]),
        "visits_created": visits_created
    }
