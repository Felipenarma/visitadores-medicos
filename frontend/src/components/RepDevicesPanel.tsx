import React, { useEffect, useState } from 'react';
import { Smartphone, Check, X, ShieldX, Trash2, ChevronDown, ChevronUp, Clock } from 'lucide-react';
import { repsApi, RepDevice } from '../api';

const fmt = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso.endsWith('Z') ? iso : iso + 'Z');
  return d.toLocaleString('es-CL', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** Teléfonos de los visitadores: aprobar los nuevos y bloquear los que ya no deben entrar. */
export default function RepDevicesPanel() {
  const [devices, setDevices] = useState<RepDevice[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  const load = () => repsApi.devices().then(setDevices).catch(() => {});
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);   // para ver en seguida cuando un visitador intenta entrar
    return () => clearInterval(t);
  }, []);

  const act = async (d: RepDevice, action: 'approved' | 'revoked' | 'delete') => {
    if (action === 'revoked' && !confirm(`¿Bloquear el teléfono de ${d.rep_name}? Su sesión se cerrará de inmediato.`)) return;
    if (action === 'delete' && !confirm('¿Quitar este teléfono de la lista? Si vuelve a intentar entrar, quedará pendiente de nuevo.')) return;
    setBusy(d.id);
    try {
      if (action === 'delete') await repsApi.deleteDevice(d.id);
      else await repsApi.setDeviceStatus(d.id, action);
      await load();
    } catch (e: any) {
      alert(e?.response?.data?.detail || 'No se pudo actualizar');
    } finally {
      setBusy(null);
    }
  };

  const pending = devices.filter(d => d.status === 'pending');
  const others = devices.filter(d => d.status !== 'pending');
  const approvedCount = devices.filter(d => d.status === 'approved').length;

  return (
    <div className="mb-4 space-y-3">
      {pending.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
          <p className="text-sm font-semibold text-blue-900 flex items-center gap-2 mb-3">
            <Clock size={16} /> {pending.length} teléfono{pending.length > 1 ? 's' : ''} esperando tu aprobación
          </p>
          <div className="space-y-2">
            {pending.map(d => (
              <div key={d.id} className="bg-white rounded-lg border border-blue-100 p-3 flex flex-wrap items-center gap-3">
                <Smartphone size={18} className="text-blue-600 shrink-0" />
                <div className="flex-1 min-w-[160px]">
                  <p className="text-sm font-medium text-gray-900">{d.rep_name}</p>
                  <p className="text-xs text-gray-500">{d.label || 'Teléfono'} · intentó entrar {fmt(d.created_at)}</p>
                </div>
                <button disabled={busy === d.id} onClick={() => act(d, 'approved')}
                  className="flex items-center gap-1 px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white text-xs font-medium rounded-lg disabled:opacity-50">
                  <Check size={14} /> Aprobar
                </button>
                <button disabled={busy === d.id} onClick={() => act(d, 'revoked')}
                  className="flex items-center gap-1 px-3 py-1.5 border border-red-200 text-red-600 hover:bg-red-50 text-xs font-medium rounded-lg disabled:opacity-50">
                  <X size={14} /> Rechazar
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card p-0">
        <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between px-4 py-3 text-sm">
          <span className="flex items-center gap-2 font-medium text-gray-800">
            <Smartphone size={16} className="text-gray-500" /> Teléfonos autorizados
            <span className="text-xs text-gray-500 font-normal">({approvedCount} aprobado{approvedCount !== 1 ? 's' : ''})</span>
          </span>
          {open ? <ChevronUp size={16} className="text-gray-400" /> : <ChevronDown size={16} className="text-gray-400" />}
        </button>
        {open && (
          <div className="border-t border-gray-100 divide-y divide-gray-100">
            {others.length === 0 && (
              <p className="px-4 py-4 text-sm text-gray-500">
                Aún no hay teléfonos aprobados. Cuando un visitador ingrese desde la app por primera vez, aparecerá arriba para que lo apruebes.
              </p>
            )}
            {others.map(d => (
              <div key={d.id} className="px-4 py-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[160px]">
                  <p className="text-sm text-gray-900">
                    {d.rep_name} <span className="text-gray-500">· {d.label || 'Teléfono'}</span>
                  </p>
                  <p className="text-xs text-gray-500">
                    {d.status === 'approved' ? `Último ingreso ${fmt(d.last_login_at || d.approved_at)}` : 'Bloqueado'}
                  </p>
                </div>
                {d.status === 'approved' ? (
                  <button disabled={busy === d.id} onClick={() => act(d, 'revoked')}
                    className="flex items-center gap-1 px-2.5 py-1 border border-red-200 text-red-600 hover:bg-red-50 text-xs rounded-lg disabled:opacity-50">
                    <ShieldX size={13} /> Bloquear
                  </button>
                ) : (
                  <button disabled={busy === d.id} onClick={() => act(d, 'approved')}
                    className="flex items-center gap-1 px-2.5 py-1 border border-green-200 text-green-700 hover:bg-green-50 text-xs rounded-lg disabled:opacity-50">
                    <Check size={13} /> Aprobar
                  </button>
                )}
                <button disabled={busy === d.id} onClick={() => act(d, 'delete')} title="Quitar de la lista"
                  className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-50">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
