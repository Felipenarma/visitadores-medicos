from sqlalchemy import Column, Integer, String, Float, DateTime, Date, Boolean, ForeignKey, Text, LargeBinary, Table, UniqueConstraint
from sqlalchemy.orm import relationship, validates, column_property
from .constants import IVA_RATE

RUT_MAX = 50  # RUT o pasaporte (ej. 'A74161639 (Estados Unidos)')


def _fit(value, size=RUT_MAX):
    """Recorta textos que superan el largo de la columna para que una fila no haga fallar toda la carga."""
    if value is None:
        return None
    value = str(value).strip()
    return value[:size] if len(value) > size else value
from sqlalchemy.sql import func
from .database import Base

# Tabla de asociación rep ↔ líneas de negocio
rep_business_lines = Table(
    "rep_business_lines",
    Base.metadata,
    Column("rep_id", Integer, ForeignKey("medical_reps.id"), primary_key=True),
    Column("business_line_id", Integer, ForeignKey("business_lines.id"), primary_key=True),
)


class BusinessLine(Base):
    __tablename__ = "business_lines"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)
    description = Column(Text, nullable=True)
    color = Column(String(20), default="#3B82F6")
    created_at = Column(DateTime, server_default=func.now())

    doctors = relationship("Doctor", back_populates="business_line")


class MedicalRep(Base):
    __tablename__ = "medical_reps"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    email = Column(String(150), unique=True, nullable=False)
    phone = Column(String(20), nullable=True)
    territory = Column(String(100), nullable=True)
    zone = Column(String(100), nullable=True)
    created_at = Column(DateTime, server_default=func.now())
    is_active = Column(Boolean, default=True)
    # Acceso a la plataforma (independiente de is_active, que también afecta comisiones/reportes).
    # False = no aparece en el login del visitador y su sesión abierta se cierra sola.
    access_enabled = Column(Boolean, default=True, nullable=False, server_default="true")
    # Clave de acceso del visitador (hash PBKDF2; nunca se guarda la clave en texto)
    password_hash = Column(String(200), nullable=True)
    password_updated_at = Column(DateTime, nullable=True)

    doctors = relationship("Doctor", back_populates="rep")
    visits = relationship("Visit", back_populates="rep")
    business_lines = relationship("BusinessLine", secondary=rep_business_lines, lazy="selectin")


class Doctor(Base):
    __tablename__ = "doctors"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    rut = Column(String(RUT_MAX), nullable=True, index=True)
    specialty = Column(String(100), nullable=True)
    medical_center = Column(String(200), nullable=True)
    city = Column(String(100), nullable=True)
    commune = Column(String(100), nullable=True)
    address = Column(Text, nullable=True)
    phone = Column(String(20), nullable=True)
    email = Column(String(150), nullable=True)
    notes = Column(Text, nullable=True)
    business_line_id = Column(Integer, ForeignKey("business_lines.id"), nullable=True)
    rep_id = Column(Integer, ForeignKey("medical_reps.id"), nullable=True)
    prescribes_products = Column(Text, nullable=True)
    visit_frequency = Column(Integer, default=30)
    created_at = Column(DateTime, server_default=func.now())
    is_active = Column(Boolean, default=True)
    created_from = Column(String(50), nullable=True)  # ej. "auto_import" = creado automáticamente desde carga de ventas
    # Quién creó la ficha desde la app (visitador) y dónde estaba al crearla
    # Sin ForeignKey a propósito: una segunda FK a medical_reps vuelve ambigua la relación MedicalRep.doctors
    created_by_rep_id = Column(Integer, nullable=True, index=True)
    created_latitude = Column(Float, nullable=True)
    created_longitude = Column(Float, nullable=True)
    # Momento en que el médico quedó con teléfono+correo+centro+especialidad tras una edición.
    # 2000-01-01 = ya estaba completo antes de que existiera este seguimiento.
    info_completed_at = Column(DateTime, nullable=True)
    # Médico con comisión por sus recetas (se ve en Admin → Comisiones Médicos)
    has_commission = Column(Boolean, default=False, nullable=False, server_default="false")

    business_line = relationship("BusinessLine", back_populates="doctors")
    rep = relationship("MedicalRep", back_populates="doctors")

    @validates("rut")
    def _v_rut(self, key, value):
        return _fit(value)
    visits = relationship("Visit", back_populates="doctor")
    sales = relationship("Sale", back_populates="doctor")


class Visit(Base):
    __tablename__ = "visits"

    id = Column(Integer, primary_key=True, index=True)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=False)
    rep_id = Column(Integer, ForeignKey("medical_reps.id"), nullable=False)
    scheduled_date = Column(DateTime, nullable=False)
    actual_date = Column(DateTime, nullable=True)
    status = Column(String(20), default="scheduled")  # scheduled, completed, missed, cancelled
    notes = Column(Text, nullable=True)
    origin = Column(String(30), nullable=True)  # None = manual; "low_sales" = agendada por venta baja
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    created_at = Column(DateTime, server_default=func.now())

    doctor = relationship("Doctor", back_populates="visits")
    rep = relationship("MedicalRep", back_populates="visits")


class SalesUpload(Base):
    __tablename__ = "sales_uploads"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(255), nullable=False)
    upload_date = Column(DateTime, server_default=func.now())
    rows_processed = Column(Integer, default=0)

    sales = relationship("Sale", back_populates="upload")


class Sale(Base):
    __tablename__ = "sales"

    id = Column(Integer, primary_key=True, index=True)
    doctor_id = Column(Integer, ForeignKey("doctors.id"), nullable=True)
    product = Column(String(200), nullable=True)
    # Columna física 'amount' = monto tal como viene en el archivo (precio público CON IVA).
    gross_amount = Column("amount", Float, default=0.0)
    # Sale.amount = VENTA NETA (sin IVA), solo lectura. Todo lo que se informa en la plataforma usa este valor.
    amount = column_property(gross_amount / (1 + IVA_RATE))
    sale_date = Column(DateTime, nullable=True)
    upload_id = Column(Integer, ForeignKey("sales_uploads.id"), nullable=True)
    doctor_name_raw = Column(String(200), nullable=True)
    rut_doctor = Column(String(RUT_MAX), nullable=True, index=True)
    rut_paciente = Column(String(RUT_MAX), nullable=True)
    nombre_paciente = Column(String(200), nullable=True)
    categoria = Column(String(200), nullable=True)
    external_id = Column(String(200), nullable=True, unique=True, index=True)
    created_at = Column(DateTime, server_default=func.now())

    doctor = relationship("Doctor", back_populates="sales")
    upload = relationship("SalesUpload", back_populates="sales")

    @validates("rut_doctor", "rut_paciente")
    def _v_ruts(self, key, value):
        return _fit(value)

    @validates("product", "doctor_name_raw", "nombre_paciente", "categoria", "external_id")
    def _v_texts(self, key, value):
        return _fit(value, 200)


class CardexUpload(Base):
    __tablename__ = "cardex_uploads"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(255), nullable=False)
    upload_date = Column(DateTime, server_default=func.now())
    rows_processed = Column(Integer, default=0)


class KnowledgeEntry(Base):
    __tablename__ = "knowledge_entries"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(300), nullable=False)
    category = Column(String(50), default="general")
    content = Column(Text, nullable=False)
    business_line_id = Column(Integer, ForeignKey("business_lines.id"), nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, server_default=func.now())
    file_data = Column(LargeBinary, nullable=True)
    original_filename = Column(String(255), nullable=True)

    business_line = relationship("BusinessLine")


class RepTarget(Base):
    __tablename__ = "rep_targets"

    id = Column(Integer, primary_key=True, index=True)
    rep_id = Column(Integer, ForeignKey("medical_reps.id"), nullable=False)
    month = Column(Integer, nullable=False)
    year = Column(Integer, nullable=False)
    target_visits = Column(Integer, default=0)
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now())

    rep = relationship("MedicalRep")


class UserSession(Base):
    __tablename__ = "user_sessions"

    id = Column(Integer, primary_key=True, index=True)
    rep_id = Column(Integer, ForeignKey("medical_reps.id"), nullable=False)
    login_at = Column(DateTime, server_default=func.now(), nullable=False)
    last_activity = Column(DateTime, server_default=func.now(), nullable=False)
    logout_at = Column(DateTime, nullable=True)
    duration_minutes = Column(Integer, default=0)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    # Estado del permiso de ubicación del teléfono: granted / prompt / denied / unsupported / unknown / error
    geo_permission = Column(String(20), nullable=True)
    geo_checked_at = Column(DateTime, nullable=True)

    rep = relationship("MedicalRep")


class LocationPing(Base):
    __tablename__ = "location_pings"

    id = Column(Integer, primary_key=True, index=True)
    rep_id = Column(Integer, ForeignKey("medical_reps.id"), nullable=False, index=True)
    session_id = Column(Integer, ForeignKey("user_sessions.id"), nullable=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    recorded_at = Column(DateTime, server_default=func.now(), nullable=False, index=True)
    # Qué generó el punto: open (abrir la app), resume (volver a la app), heartbeat, doctor_create, doctor_update
    source = Column(String(30), nullable=True)
    doctor_id = Column(Integer, ForeignKey("doctors.id", ondelete="SET NULL"), nullable=True)

    rep = relationship("MedicalRep")


class MikeMemory(Base):
    __tablename__ = "mike_memory"

    id = Column(Integer, primary_key=True, index=True)
    content = Column(Text, nullable=False)          # El hecho o conclusión a recordar
    category = Column(String(50), default="general")  # general, visitador, medico, venta, decision
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())


class AgentMemory(Base):
    """Memoria persistente del Agente IA de cada visitador (equivalente a MikeMemory,
    pero acotada por rep_id: cada visitador tiene su propia memoria)."""
    __tablename__ = "agent_memory"

    id = Column(Integer, primary_key=True, index=True)
    rep_id = Column(Integer, ForeignKey("medical_reps.id"), nullable=False, index=True)
    content = Column(Text, nullable=False)
    category = Column(String(50), default="general")  # general, medico, preferencia, pendiente, alerta
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())

    rep = relationship("MedicalRep")


class AgentConversationMessage(Base):
    """Historial persistente de la conversación entre un visitador y su Agente IA,
    guardado en el servidor para que no se pierda al recargar la página o cambiar
    de dispositivo."""
    __tablename__ = "agent_conversation_messages"

    id = Column(Integer, primary_key=True, index=True)
    rep_id = Column(Integer, ForeignKey("medical_reps.id"), nullable=False, index=True)
    role = Column(String(20), nullable=False)  # user | assistant
    content = Column(Text, nullable=False)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    created_at = Column(DateTime, server_default=func.now())

    rep = relationship("MedicalRep")


class ImageFile(Base):
    __tablename__ = "image_files"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    filename = Column(String(255), nullable=False)
    category = Column(String(50), default="general")  # qr, product, general
    business_line_id = Column(Integer, ForeignKey("business_lines.id"), nullable=True)
    content_type = Column(String(100), default="image/png")
    data = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime, server_default=func.now())

    business_line = relationship("BusinessLine")


class DoctorCompletenessSnapshot(Base):
    """Foto diaria de cuántos médicos de cada visitador tienen información completa
    (teléfono, correo, centro médico y especialidad). Permite ver la evolución en el tiempo."""
    __tablename__ = "doctor_completeness_snapshots"
    __table_args__ = (UniqueConstraint("rep_id", "snapshot_date", name="uq_completeness_rep_date"),)

    id = Column(Integer, primary_key=True, index=True)
    rep_id = Column(Integer, ForeignKey("medical_reps.id", ondelete="CASCADE"), nullable=False, index=True)
    snapshot_date = Column(Date, nullable=False, index=True)
    total = Column(Integer, nullable=False, default=0)
    with_phone = Column(Integer, nullable=False, default=0)
    with_email = Column(Integer, nullable=False, default=0)
    with_center = Column(Integer, nullable=False, default=0)
    with_specialty = Column(Integer, nullable=False, default=0)
    complete = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())


class DataBackup(Base):
    """Respaldo semanal (Excel) de médicos, ventas y visitas. Sin datos de pacientes."""
    __tablename__ = "data_backups"

    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime, server_default=func.now(), index=True)
    filename = Column(String(200), nullable=False)
    size_bytes = Column(Integer, default=0)
    data = Column(LargeBinary, nullable=False)
    trigger = Column(String(20), default="manual")   # semanal | manual
    summary = Column(Text, nullable=True)            # JSON con conteos
    emailed = Column(Boolean, default=False)
    email_error = Column(Text, nullable=True)


class RepDevice(Base):
    """Teléfono desde el que un visitador usa la app instalada.
    Un dispositivo nuevo queda 'pending' hasta que el administrador lo aprueba."""
    __tablename__ = "rep_devices"
    __table_args__ = (UniqueConstraint("rep_id", "device_id", name="uq_rep_device"),)

    id = Column(Integer, primary_key=True, index=True)
    rep_id = Column(Integer, ForeignKey("medical_reps.id", ondelete="CASCADE"), nullable=False, index=True)
    device_id = Column(String(64), nullable=False, index=True)
    label = Column(String(120), nullable=True)        # p. ej. "iPhone · App instalada"
    user_agent = Column(String(400), nullable=True)
    status = Column(String(20), nullable=False, default="pending", server_default="pending")  # pending | approved | revoked
    created_at = Column(DateTime, server_default=func.now())
    approved_at = Column(DateTime, nullable=True)
    last_login_at = Column(DateTime, nullable=True)

