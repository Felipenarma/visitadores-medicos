import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Stethoscope, LogIn, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { repsApi } from '../api';

export default function RepLogin() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [reps, setReps] = useState<any[]>([]);
  const [repId, setRepId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice] = useState<string | null>(() => {
    try {
      const v = localStorage.getItem('vm_access_blocked');
      if (v) localStorage.removeItem('vm_access_blocked');
      if (v === 'password') return 'Tu clave fue cambiada por el administrador. Ingresa con tu nueva clave.';
      if (v === 'relogin') return 'Ahora el ingreso requiere tu clave personal. Si no la tienes, pídela al administrador.';
      if (v) return 'Tu acceso a la plataforma fue deshabilitado por el administrador. Si crees que es un error, contáctalo.';
      return null;
    } catch { return null; }
  });

  useEffect(() => {
    repsApi.getAll()
      .then(data => {
        // Filter out placeholder reps
        const active = data.filter((r: any) => r.is_active && r.access_enabled !== false);
        setReps(active);
      })
      .catch(() => setReps([]))
      .finally(() => setLoading(false));
  }, []);

  const handleRepSelect = (id: string) => {
    setRepId(id);
    const selected = reps.find(r => r.id === parseInt(id));
    if (selected) {
      setName(selected.name);
      setEmail(selected.email);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!repId) {
      setError('Selecciona tu perfil');
      return;
    }
    if (!password) {
      setError('Ingresa tu clave');
      return;
    }

    setSubmitting(true);
    try {
      const res = await repsApi.login(parseInt(repId), password);
      login({
        name: res.name || name,
        email: res.email || email,
        role: 'rep',
        rep_id: res.rep_id,
        auth_v: 2,
        pw_at: res.password_updated_at,
      });
      navigate('/rep/dashboard');
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'No se pudo ingresar. Revisa tu conexión e intenta de nuevo.');
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-8">
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <Stethoscope size={32} className="text-white" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Visitador Medico</h1>
          <p className="text-gray-500 mt-1 text-sm">Ingresa a tu panel de gestion</p>
        </div>

        {notice && (
          <div className="mb-4 bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-800">
            {notice}
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="label">Selecciona tu perfil</label>
            {loading ? (
              <div className="flex items-center justify-center py-4">
                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
              </div>
            ) : (
              <select
                value={repId}
                onChange={e => handleRepSelect(e.target.value)}
                className="input"
              >
                <option value="">-- Selecciona tu nombre --</option>
                {reps.map(r => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            )}
          </div>

          {repId && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <p className="text-sm font-medium text-blue-800">{name}</p>
              <p className="text-xs text-blue-600 mt-1">{email}</p>
            </div>
          )}

          <div>
            <label className="label">Clave</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="input pr-10"
                placeholder="Tu clave de acceso"
                autoComplete="current-password"
              />
              <button type="button" onClick={() => setShowPassword(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600" tabIndex={-1}>
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!repId || submitting}
            className="w-full flex items-center justify-center gap-2 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <LogIn size={18} />
            Ingresar
          </button>
        </form>

        <div className="mt-6 text-center">
          <Link to="/admin-login" className="text-sm text-gray-500 hover:underline">
            Acceso administrador
          </Link>
        </div>
      </div>
    </div>
  );
}
