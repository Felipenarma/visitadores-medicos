import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import type { User } from '../types';
import { sessionsApi, repsApi } from '../api';
import { getGeoPosition } from '../utils/geo';

interface AuthContextType {
  user: User | null;
  login: (user: User) => void;
  logout: () => void;
  isAdmin: boolean;
  isRep: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

const SESSION_KEY = 'vm_session_id';
const HEARTBEAT_INTERVAL = 5 * 60 * 1000; // 5 minutos
const ACCESS_CHECK_INTERVAL = 2 * 60 * 1000; // revisar cada 2 min si el visitador sigue habilitado
const BLOCKED_KEY = 'vm_access_blocked';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Cargar usuario guardado al iniciar
  useEffect(() => {
    const stored = localStorage.getItem('vm_user');
    if (stored) {
      try {
        setUser(JSON.parse(stored));
      } catch {
        localStorage.removeItem('vm_user');
      }
    }
  }, []);

  // Heartbeat: cada 5 min actualizar sesión activa
  useEffect(() => {
    if (!user?.rep_id) return;
    const repId = user.rep_id;

    // Si la app (p. ej. recién instalada) abre con usuario guardado pero sin
    // sesión de seguimiento, iniciar una para que el visitador sea rastreado.
    if (!localStorage.getItem(SESSION_KEY)) {
      getGeoPosition().catch(() => null).then(geo => {
        sessionsApi.start(repId, geo?.latitude, geo?.longitude)
          .then(res => { if (res.session_id) localStorage.setItem(SESSION_KEY, String(res.session_id)); })
          .catch(() => {});
      });
    }

    const sendHeartbeat = async (sid: string) => {
      const geo = await getGeoPosition().catch(() => null);
      sessionsApi.heartbeat(parseInt(sid), geo?.latitude, geo?.longitude).catch(() => {});
    };

    heartbeatRef.current = setInterval(() => {
      const sid = localStorage.getItem(SESSION_KEY);
      if (sid) sendHeartbeat(sid);
    }, HEARTBEAT_INTERVAL);

    // También enviar heartbeat (con ubicación) al volver a la pestaña
    const handleVisibility = () => {
      if (!document.hidden) {
        const sid = localStorage.getItem(SESSION_KEY);
        if (sid) sendHeartbeat(sid);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (heartbeatRef.current) clearInterval(heartbeatRef.current);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user?.rep_id]);

  const login = (userData: User) => {
    setUser(userData);
    localStorage.setItem('vm_user', JSON.stringify(userData));
    // Iniciar sesión de tracking solo para reps
    if (userData.rep_id) {
      getGeoPosition().catch(() => null).then(geo => {
        sessionsApi.start(userData.rep_id!, geo?.latitude, geo?.longitude)
          .then(res => {
            if (res.session_id) localStorage.setItem(SESSION_KEY, String(res.session_id));
          })
          .catch(() => {});
      });
    }
  };

  const logout = () => {
    // Cerrar sesión de tracking
    const sessionId = localStorage.getItem(SESSION_KEY);
    if (sessionId) {
      sessionsApi.end(parseInt(sessionId)).catch(() => {});
      localStorage.removeItem(SESSION_KEY);
    }
    if (heartbeatRef.current) clearInterval(heartbeatRef.current);
    setUser(null);
    localStorage.removeItem('vm_user');
  };

  // Si el admin deshabilita el acceso del visitador, cerrar su sesión
  useEffect(() => {
    if (user?.role !== 'rep' || !user.rep_id) return;
    const repId = user.rep_id;
    let cancelled = false;
    const check = () => {
      repsApi.getAccess(repId)
        .then(res => {
          if (cancelled || res.access_enabled) return;
          try { localStorage.setItem(BLOCKED_KEY, '1'); } catch { /* ignore */ }
          logout();
          window.location.href = '/visitador';
        })
        .catch(() => { /* sin conexión: no cerrar la sesión */ });
    };
    check();
    const t = setInterval(check, ACCESS_CHECK_INTERVAL);
    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [user?.role, user?.rep_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const isAdmin = user?.role === 'admin';
  const isRep = user?.role === 'rep';

  return (
    <AuthContext.Provider value={{ user, login, logout, isAdmin, isRep }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
