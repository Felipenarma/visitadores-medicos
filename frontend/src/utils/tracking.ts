import { sessionsApi } from '../api';
import { getGeoPosition, getGeoPermissionState } from './geo';

export const SESSION_KEY = 'vm_session_id';

export type TrackSource = 'open' | 'resume' | 'heartbeat' | 'doctor_create' | 'doctor_update';

function storedRepId(): number | null {
  try {
    const u = JSON.parse(localStorage.getItem('vm_user') || 'null');
    return u?.role === 'rep' && u.rep_id ? Number(u.rep_id) : null;
  } catch { return null; }
}

/**
 * Registra actividad del visitador con su ubicación (si el teléfono la entrega) y el estado
 * del permiso. El servidor abre una sesión nueva cuando la guardada no sirve (otro día, cerrada,
 * inexistente) y devuelve su id, que se guarda aquí. Nunca lanza error.
 */
export async function trackActivity(source: TrackSource, doctorId?: number): Promise<void> {
  const repId = storedRepId();
  if (!repId) return;
  try {
    const [permission, geo] = await Promise.all([
      getGeoPermissionState().catch(() => 'unknown' as const),
      getGeoPosition(source !== 'heartbeat').catch(() => null),
    ]);
    // Si el permiso está concedido pero no llegó posición (GPS apagado, tiempo agotado), se informa como error
    const geoPermission = geo ? 'granted' : permission === 'granted' ? 'error' : permission;
    const sid = localStorage.getItem(SESSION_KEY);
    const res = await sessionsApi.heartbeat({
      session_id: sid ? parseInt(sid) : undefined,
      rep_id: repId,
      latitude: geo?.latitude,
      longitude: geo?.longitude,
      geo_permission: geoPermission,
      source,
      doctor_id: doctorId,
    });
    if (res?.session_id) localStorage.setItem(SESSION_KEY, String(res.session_id));
  } catch { /* sin conexión: se reintenta en el próximo evento */ }
}
