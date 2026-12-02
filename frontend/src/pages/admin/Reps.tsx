import React, { useEffect, useState } from 'react';
import { Plus, Edit2, Trash2, Users, MapPin, ChevronRight, Lock, Unlock, KeyRound, Copy, Check, AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import Modal from '../../components/Modal';
import RepDevicesPanel from '../../components/RepDevicesPanel';
import { repsApi, businessLinesApi } from '../../api';
import type { MedicalRep, BusinessLine } from '../../types';

const emptyForm = () => ({
  name: '', email: '', phone: '', territory: '', zone: '', is_active: true, business_line_ids: [] as number[]
});

export default function Reps() {
  const navigate = useNavigate();
  const [reps, setReps] = useState<MedicalRep[]>([]);
  const [businessLines, setBusinessLines] = useState<BusinessLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MedicalRep | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [r, bls] = await Promise.all([repsApi.getAll(), businessLinesApi.getAll()]);
      setReps(r);
      setBusinessLines(bls);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Clave de acceso del visitador
  const [pwRep, setPwRep] = useState<MedicalRep | null>(null);
  const [pwValue, setPwValue] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSaved, setPwSaved] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const openPassword = (rep: MedicalRep) => {
    setPwRep(rep); setPwValue(''); setPwError(''); setPwSaved(null); setCopied(false);
  };
  const generatePassword = () => {
    const n = new Uint32Array(1);
    crypto.getRandomValues(n);
    setPwValue(String(100000 + (n[0] % 900000)));  // 6 dígitos
  };
  const savePassword = async () => {
    if (!pwRep) return;
    if (pwValue.trim().length < 4) { setPwError('La clave debe tener al menos 4 caracteres'); return; }
    setPwSaving(true); setPwError('');
    try {
      const res = await repsApi.setPassword(pwRep.id, pwValue.trim());
      setReps(prev => prev.map(r => r.id === pwRep.id ? { ...r, has_password: true, password_updated_at: res.password_updated_at } : r));
      setPwSaved(pwValue.trim());
    } catch (e: any) {
      setPwError(e?.response?.data?.detail || 'No se pudo guardar la clave.');
    } finally { setPwSaving(false); }
  };
  const copyPassword = () => {
    if (!pwSaved || !pwRep) return;
    const text = `Tu clave para la app de visitadores Narma es: ${pwSaved}`;
    navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => {});
  };
  const withoutPassword = reps.filter(r => r.is_active && r.access_enabled !== false && !r.has_password);

  // Habilitar / deshabilitar el acceso del visitador a la plataforma
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const toggleAccess = async (rep: MedicalRep) => {
    const enabled = rep.access_enabled !== false;
    const msg = enabled
      ? `¿Bloquear el acceso de ${rep.name} a la plataforma?\n\nNo podrá entrar y, si está conectado, su sesión se cerrará en unos minutos. Sus médicos, visitas y ventas no cambian.`
      : `¿Habilitar nuevamente el acceso de ${rep.name}?`;
    if (!window.confirm(msg)) return;
    setTogglingId(rep.id);
    try {
      const res = await repsApi.setAccess(rep.id, !enabled);
      setReps(prev => prev.map(r => r.id === rep.id ? { ...r, access_enabled: res.access_enabled } : r));
    } catch {
      alert('No se pudo cambiar el acceso. Intenta de nuevo.');
    } finally {
      setTogglingId(null);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setError('');
    setModalOpen(true);
  };

  const openEdit = (rep: MedicalRep) => {
    setEditing(rep);
    setForm({
      name: rep.name,
      email: rep.email,
      phone: rep.phone || '',
      territory: rep.territory || '',
      zone: rep.zone || '',
      is_active: rep.is_active,
      business_line_ids: (rep.business_lines || []).map(bl => bl.id),
    });
    setError('');
    setModalOpen(true);
  };

  const toggleBL = (id: number) => {
    setForm(f => ({
      ...f,
      business_line_ids: f.business_line_ids.includes(id)
        ? f.business_line_ids.filter(x => x !== id)
        : [...f.business_line_ids, id],
    }));
  };

  const handleSave = async () => {
    if (!form.name || !form.email) { setError('Nombre y correo son requeridos'); return; }
    setSaving(true);
    setError('');
    try {
      if (editing) {
        await repsApi.update(editing.id, form);
      } else {
        await repsApi.create(form);
      }
      setModalOpen(false);
      load();
    } catch (e: any) {
      setError(e.response?.data?.detail || 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rep: MedicalRep) => {
    const doctorCount = rep.doctor_count ?? 0;
    const msg = doctorCount > 0
      ? `¿Eliminar a ${rep.name}?\n\nEsto desasignará ${doctorCount} médico(s) y eliminará todas sus visitas programadas. Esta acción no se puede deshacer.`
      : `¿Eliminar a ${rep.name}? Esta acción no se puede deshacer.`;
    if (!confirm(msg)) return;
    try {
      const res = await repsApi.delete(rep.id);
      alert(res.message || 'Visitador eliminado');
      load();
    } catch (e: any) {
      alert(e.response?.data?.detail || 'No se pudo eliminar');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Visitadores Médicos</h1>
          <p className="text-gray-500 text-sm mt-1">{reps.length} visitadores registrados</p>
        </div>
        <button onClick={openCreate} className="btn-primary flex items-center gap-2">
          <Plus size={18} /> Nuevo Visitador
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
        </div>
      ) : (
        <>
        <RepDevicesPanel />
        {withoutPassword.length > 0 && (
          <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800 flex items-start gap-2">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <span>
              <strong>{withoutPassword.length} visitador{withoutPassword.length > 1 ? 'es' : ''} sin clave</strong>
              {' '}({withoutPassword.map(r => r.name).join(', ')}): no podrán entrar a la plataforma hasta que les asignes una.
            </span>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {reps.map(rep => (
            <div key={rep.id} className="card hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
                    <span className="text-blue-600 font-semibold">{rep.name.charAt(0).toUpperCase()}</span>
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900">{rep.name}</p>
                    <p className="text-xs text-gray-500">{rep.email}</p>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openEdit(rep)} className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors">
                    <Edit2 size={16} />
                  </button>
                  <button onClick={() => handleDelete(rep)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              <div className="space-y-2 text-sm">
                {rep.phone && (
                  <div className="flex items-center gap-2 text-gray-500">
                    <span>📞</span> {rep.phone}
                  </div>
                )}
                {(rep.territory || rep.zone) && (
                  <div className="flex items-center gap-2 text-gray-500">
                    <MapPin size={14} />
                    {[rep.territory, rep.zone].filter(Boolean).join(' · ')}
                  </div>
                )}
                <div className="flex items-center gap-2 text-gray-500">
                  <Users size={14} />
                  <span>{rep.doctor_count ?? 0} médicos asignados</span>
                </div>
                {(rep.business_lines || []).length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {(rep.business_lines || []).map(bl => (
                      <span
                        key={bl.id}
                        className="text-xs px-2 py-0.5 rounded-full font-medium text-white"
                        style={{ backgroundColor: bl.color }}
                      >
                        {bl.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Clave de acceso */}
              <div className={`mt-3 flex items-center justify-between rounded-lg px-3 py-2 ${rep.has_password ? 'bg-gray-50' : 'bg-amber-50'}`}>
                <span className={`text-xs font-medium flex items-center gap-1.5 ${rep.has_password ? 'text-gray-600' : 'text-amber-700'}`}>
                  <KeyRound size={13} />
                  {rep.has_password
                    ? `Clave asignada${rep.password_updated_at ? ` · ${new Date(rep.password_updated_at.endsWith('Z') ? rep.password_updated_at : rep.password_updated_at + 'Z').toLocaleDateString('es-CL')}` : ''}`
                    : 'Sin clave: no puede entrar'}
                </span>
                <button
                  onClick={() => openPassword(rep)}
                  className={`text-xs font-medium px-2 py-1 rounded-lg transition-colors ${rep.has_password ? 'text-blue-600 hover:bg-blue-50' : 'bg-amber-500 text-white hover:bg-amber-600'}`}
                >
                  {rep.has_password ? 'Cambiar clave' : 'Asignar clave'}
                </button>
              </div>

              {/* Acceso a la plataforma */}
              <div className={`mt-3 flex items-center justify-between rounded-lg px-3 py-2 ${rep.access_enabled !== false ? 'bg-green-50' : 'bg-red-50'}`}>
                <span className={`text-xs font-medium flex items-center gap-1.5 ${rep.access_enabled !== false ? 'text-green-700' : 'text-red-600'}`}>
                  {rep.access_enabled !== false ? <Unlock size={13} /> : <Lock size={13} />}
                  Acceso a la plataforma: {rep.access_enabled !== false ? 'Habilitado' : 'Bloqueado'}
                </span>
                <button
                  onClick={() => toggleAccess(rep)}
                  disabled={togglingId === rep.id}
                  role="switch"
                  aria-checked={rep.access_enabled !== false}
                  title={rep.access_enabled !== false ? 'Bloquear acceso' : 'Habilitar acceso'}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${rep.access_enabled !== false ? 'bg-green-500' : 'bg-gray-300'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${rep.access_enabled !== false ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </button>
              </div>

              <div className="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between">
                <span className={`text-xs font-medium px-2 py-1 rounded-full ${rep.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {rep.is_active ? 'Activo' : 'Inactivo'}
                </span>
                <button
                  onClick={() => navigate(`/admin/reps/${rep.id}`)}
                  className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium hover:bg-blue-50 px-2 py-1 rounded-lg transition-colors"
                >
                  Ver detalle <ChevronRight size={13} />
                </button>
              </div>
            </div>
          ))}

          {reps.length === 0 && (
            <div className="col-span-3 text-center py-12 text-gray-400">
              <Users size={40} className="mx-auto mb-3 opacity-50" />
              <p>No hay visitadores registrados</p>
              <p className="text-sm">Crea el primero con el botón "Nuevo Visitador"</p>
            </div>
          )}
        </div>
        </>
      )}

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Editar Visitador' : 'Nuevo Visitador'}>
        <div className="space-y-4">
          <div>
            <label className="label">Nombre completo *</label>
            <input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Nombre del visitador" />
          </div>
          <div>
            <label className="label">Correo electrónico *</label>
            <input className="input" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="correo@empresa.com" />
          </div>
          <div>
            <label className="label">Teléfono</label>
            <input className="input" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="555-0000" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Territorio</label>
              <input className="input" value={form.territory} onChange={e => setForm({ ...form, territory: e.target.value })} placeholder="Norte, Sur..." />
            </div>
            <div>
              <label className="label">Zona</label>
              <input className="input" value={form.zone} onChange={e => setForm({ ...form, zone: e.target.value })} placeholder="Santiago, Valparaíso..." />
            </div>
          </div>

          {/* Líneas de negocio */}
          <div>
            <label className="label">Líneas de negocio</label>
            <div className="flex flex-wrap gap-2 mt-1">
              {businessLines.map(bl => {
                const selected = form.business_line_ids.includes(bl.id);
                return (
                  <button
                    key={bl.id}
                    type="button"
                    onClick={() => toggleBL(bl.id)}
                    className={`text-sm px-3 py-1.5 rounded-full font-medium border-2 transition-all ${
                      selected ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'
                    }`}
                    style={selected ? { backgroundColor: bl.color, borderColor: bl.color } : {}}
                  >
                    {bl.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input type="checkbox" id="is_active" checked={form.is_active} onChange={e => setForm({ ...form, is_active: e.target.checked })} className="rounded" />
            <label htmlFor="is_active" className="text-sm text-gray-700">Activo</label>
          </div>
          {error && <p className="text-red-600 text-sm">{error}</p>}
          <div className="flex gap-3 pt-2">
            <button onClick={() => setModalOpen(false)} className="btn-secondary flex-1">Cancelar</button>
            <button onClick={handleSave} disabled={saving} className="btn-primary flex-1">
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Clave de acceso */}
      <Modal isOpen={!!pwRep} onClose={() => setPwRep(null)} title={pwRep ? `Clave de acceso — ${pwRep.name}` : 'Clave de acceso'}>
        {pwRep && (pwSaved ? (
          <div className="space-y-4">
            <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
              <p className="text-sm text-green-700 mb-2">Clave guardada. Envíasela a {pwRep.name}:</p>
              <p className="text-3xl font-bold tracking-widest text-gray-900 font-mono">{pwSaved}</p>
            </div>
            <p className="text-xs text-gray-500">
              Por seguridad la clave no se puede volver a ver: si se pierde, asigna una nueva.
              {' '}Si {pwRep.name} tenía la app abierta, se le pedirá ingresar de nuevo con esta clave.
            </p>
            <div className="flex gap-3">
              <button onClick={copyPassword} className="btn-secondary flex-1 flex items-center justify-center gap-2">
                {copied ? <><Check size={15} /> Copiado</> : <><Copy size={15} /> Copiar mensaje</>}
              </button>
              <button onClick={() => setPwRep(null)} className="btn-primary flex-1">Listo</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              {pwRep.has_password
                ? 'La clave actual dejará de funcionar y la sesión abierta del visitador se cerrará.'
                : 'Asigna la clave con la que este visitador entrará a la plataforma.'}
            </p>
            <div>
              <label className="label">Nueva clave (mínimo 4 caracteres)</label>
              <div className="flex gap-2">
                <input className="input flex-1 font-mono" value={pwValue} onChange={e => setPwValue(e.target.value)}
                  placeholder="Ej: 482913" autoFocus />
                <button type="button" onClick={generatePassword} className="btn-secondary whitespace-nowrap">Generar</button>
              </div>
            </div>
            {pwError && <p className="text-red-600 text-sm">{pwError}</p>}
            <div className="flex gap-3 pt-2">
              <button onClick={() => setPwRep(null)} className="btn-secondary flex-1">Cancelar</button>
              <button onClick={savePassword} disabled={pwSaving} className="btn-primary flex-1">
                {pwSaving ? 'Guardando...' : 'Guardar clave'}
              </button>
            </div>
          </div>
        ))}
      </Modal>
    </div>
  );
}
