import React, { useCallback, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin from '@fullcalendar/interaction';
import { Calendar } from 'lucide-react';
import { visitsApi } from '../api';
import type { Visit } from '../types';
import Modal from './Modal';

const STATUS_COLORS: Record<string, string> = {
  scheduled: '#3B82F6',
  completed: '#10B981',
  missed: '#EF4444',
  cancelled: '#9CA3AF',
};
const STATUS_LABELS: Record<string, string> = {
  scheduled: 'Programada',
  completed: 'Completada',
  missed: 'Perdida',
  cancelled: 'Cancelada',
};

const fmtDateTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('es-CL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

/** Calendario de visitas de un visitador (vista admin, dentro del detalle del visitador). */
export default function RepVisitsCalendar({ repId, initialDate }: { repId: number; initialDate?: Date }) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCancelled, setShowCancelled] = useState(false);
  const [selected, setSelected] = useState<Visit | null>(null);
  const [form, setForm] = useState({ status: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const range = useRef<{ from: string; to: string } | null>(null);

  const load = useCallback(async () => {
    if (!range.current) return;
    setLoading(true);
    try {
      const v = await visitsApi.getAll({ rep_id: repId, date_from: range.current.from, date_to: range.current.to });
      setVisits(v);
    } catch {
      setVisits([]);
    } finally {
      setLoading(false);
    }
  }, [repId]);

  const handleDatesSet = (arg: { start: Date; end: Date }) => {
    range.current = { from: arg.start.toISOString(), to: arg.end.toISOString() };
    load();
  };

  const shown = visits.filter(v => showCancelled || v.status !== 'cancelled');
  const events = shown.map(v => ({
    id: String(v.id),
    title: `${v.origin === 'low_sales' ? '▼ ' : ''}${v.doctor_name || 'Médico'}`,
    start: v.scheduled_date,
    backgroundColor: STATUS_COLORS[v.status] || STATUS_COLORS.scheduled,
    borderColor: STATUS_COLORS[v.status] || STATUS_COLORS.scheduled,
    extendedProps: { visit: v },
  }));

  const counts = visits.reduce<Record<string, number>>((acc, v) => {
    acc[v.status] = (acc[v.status] || 0) + 1;
    return acc;
  }, {});

  const openVisit = (info: any) => {
    const v: Visit = info.event.extendedProps.visit;
    setSelected(v);
    setForm({ status: v.status, notes: v.notes || '' });
  };

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await visitsApi.update(selected.id, {
        status: form.status as Visit['status'],
        notes: form.notes,
        actual_date: form.status === 'completed' && !selected.actual_date ? new Date().toISOString() : undefined,
      });
      setSelected(null);
      load();
    } catch {
      alert('No se pudo actualizar la visita');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-gray-800 flex items-center gap-2">
          <Calendar size={16} className="text-blue-500" />
          Calendario de visitas
          {loading && <span className="ml-1 animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-blue-500" />}
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {(['scheduled', 'completed', 'missed', 'cancelled'] as const).map(s => (
            <span key={s} className="flex items-center gap-1.5 text-gray-600">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_COLORS[s] }} />
              {STATUS_LABELS[s]} <span className="font-semibold text-gray-800">{counts[s] || 0}</span>
            </span>
          ))}
          <span className="text-gray-400">▼ = agendada por venta baja</span>
          <label className="flex items-center gap-1.5 text-gray-600 cursor-pointer">
            <input type="checkbox" checked={showCancelled} onChange={e => setShowCancelled(e.target.checked)} />
            Mostrar canceladas
          </label>
        </div>
      </div>
      <div className="p-4">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          initialDate={initialDate}
          headerToolbar={{ left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,listMonth' }}
          buttonText={{ today: 'Hoy', month: 'Mes', week: 'Semana', list: 'Lista' }}
          locale="es"
          firstDay={1}
          height={640}
          dayMaxEvents={4}
          events={events}
          datesSet={handleDatesSet}
          eventClick={openVisit}
          noEventsText="Sin visitas en este período"
        />
      </div>

      <Modal isOpen={!!selected} onClose={() => setSelected(null)} title="Detalle de visita">
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-gray-400 text-xs mb-1">Médico</p>
                <p className="font-medium">{selected.doctor_name || '—'}</p>
              </div>
              <div>
                <p className="text-gray-400 text-xs mb-1">Especialidad</p>
                <p className="font-medium">{selected.doctor_specialty || '—'}</p>
              </div>
              <div>
                <p className="text-gray-400 text-xs mb-1">Programada</p>
                <p className="font-medium">{fmtDateTime(selected.scheduled_date)}</p>
              </div>
              <div>
                <p className="text-gray-400 text-xs mb-1">Realizada</p>
                <p className="font-medium">{fmtDateTime(selected.actual_date)}</p>
              </div>
              <div className="col-span-2">
                <p className="text-gray-400 text-xs mb-1">Origen</p>
                <p className="font-medium">{selected.origin === 'low_sales' ? 'Automática por venta baja' : 'Manual'}</p>
              </div>
            </div>
            <div>
              <label className="label">Estado</label>
              <select className="input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
                {Object.entries(STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Notas</label>
              <textarea className="input" rows={3} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="flex gap-3">
              <button onClick={() => setSelected(null)} className="btn-secondary flex-1">Cerrar</button>
              <button onClick={save} disabled={saving} className="btn-primary flex-1">{saving ? 'Guardando...' : 'Guardar cambios'}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
