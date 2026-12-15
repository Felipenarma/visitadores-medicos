import axios from 'axios';
import type {
  BusinessLine, MedicalRep, Doctor, Visit, Sale, SalesSummaryItem,
  DashboardStats, TodayVisit, RepStats, RepDetail, AgentMessage, RepDataCompleteness, RepSalesTrendPoint, DoctorCommissionsResponse
} from '../types';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export interface RepDevice {
  id: number;
  rep_id: number;
  rep_name?: string | null;
  label?: string | null;
  user_agent?: string | null;
  status: 'pending' | 'approved' | 'revoked';
  created_at?: string | null;
  approved_at?: string | null;
  last_login_at?: string | null;
}

const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

// ── Sesión firmada: se adjunta a cada consulta; si vence o se revoca, volver al ingreso ──
const TOKEN_KEY = 'vm_token';
export function setAuthToken(token: string | null) {
  try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}
export function getAuthToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
api.interceptors.request.use(config => {
  const t = getAuthToken();
  if (t) config.headers.Authorization = `Bearer ${t}`;
  return config;
});
const LOGIN_PATHS = ['/auth/admin-login', '/reps/login', '/reps/login-options'];
api.interceptors.response.use(
  r => r,
  error => {
    const status = error?.response?.status;
    const url: string = error?.config?.url || '';
    if (status === 401 && !LOGIN_PATHS.some(p => url.includes(p))) {
      let role = '';
      try { role = JSON.parse(localStorage.getItem('vm_user') || '{}').role || ''; } catch { /* ignore */ }
      try {
        localStorage.removeItem('vm_user');
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem('vm_session_id');
        if (role === 'rep') localStorage.setItem('vm_access_blocked', error?.response?.data?.code === 'device' ? 'device' : 'expired');
      } catch { /* ignore */ }
      const target = role === 'admin' ? '/admin-login' : '/visitador';
      if (window.location.pathname !== target) window.location.href = target;
    }
    return Promise.reject(error);
  }
);
export { api };

// Business Lines
export const businessLinesApi = {
  getAll: () => api.get<BusinessLine[]>('/business-lines/').then(r => r.data),
  create: (data: Partial<BusinessLine>) => api.post<BusinessLine>('/business-lines/', data).then(r => r.data),
  update: (id: number, data: Partial<BusinessLine>) => api.put<BusinessLine>(`/business-lines/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/business-lines/${id}`).then(r => r.data),
};

// Medical Reps
export const authApi = {
  adminLogin: (password: string) => api.post<{ ok: boolean; token: string }>('/auth/admin-login', { password }).then(r => r.data),
};

export const repsApi = {
  getAll: () => api.get<MedicalRep[]>('/reps/').then(r => r.data),
  getOne: (id: number) => api.get<MedicalRep>(`/reps/${id}`).then(r => r.data),
  create: (data: Partial<MedicalRep>) => api.post<MedicalRep>('/reps/', data).then(r => r.data),
  update: (id: number, data: Partial<MedicalRep>) => api.put<MedicalRep>(`/reps/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/reps/${id}`).then(r => r.data),
  getTarget: (id: number, month?: number, year?: number) =>
    api.get(`/reps/${id}/target`, { params: { ...(month && { month }), ...(year && { year }) } }).then(r => r.data),
  setTarget: (id: number, data: { month: number; year: number; target_visits: number }) =>
    api.post(`/reps/${id}/target`, data).then(r => r.data),
  getAccess: (id: number) =>
    api.get<{ rep_id: number; access_enabled: boolean; exists: boolean; has_password?: boolean; password_updated_at?: string | null }>(`/reps/${id}/access`).then(r => r.data),
  login: (rep_id: number, password: string, device: { device_id: string; device_label: string; app_mode: string }) =>
    api.post<{ rep_id: number; name: string; email: string; password_updated_at: string | null; token: string }>('/reps/login', { rep_id, password, ...device }).then(r => r.data),
  devices: (params?: { rep_id?: number; status?: string }) =>
    api.get<RepDevice[]>('/reps/devices', { params }).then(r => r.data),
  setDeviceStatus: (id: number, status: 'approved' | 'revoked') =>
    api.put<RepDevice>(`/reps/devices/${id}`, { status }).then(r => r.data),
  deleteDevice: (id: number) => api.delete(`/reps/devices/${id}`).then(r => r.data),
  loginOptions: () => api.get<{ id: number; name: string }[]>('/reps/login-options').then(r => r.data),
  setPassword: (id: number, password: string) =>
    api.put<{ rep_id: number; has_password: boolean; password_updated_at: string }>(`/reps/${id}/password`, { password }).then(r => r.data),
  setAccess: (id: number, enabled: boolean) =>
    api.put<{ rep_id: number; access_enabled: boolean }>(`/reps/${id}/access`, { enabled }).then(r => r.data),
};

// Doctors
export const doctorsApi = {
  getAll: (params?: {
    rep_id?: number;
    business_line_id?: number;
    no_business_line?: boolean;
    specialty?: string;
    is_active?: boolean;
    has_sales?: boolean;
    search?: string;
  }) => api.get<Doctor[]>('/doctors/', { params }).then(r => r.data),
  getOne: (id: number) => api.get<Doctor>(`/doctors/${id}`).then(r => r.data),
  create: (data: Partial<Doctor>) => api.post<Doctor>('/doctors/', data).then(r => r.data),
  update: (id: number, data: Partial<Doctor>) => api.put<Doctor>(`/doctors/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/doctors/${id}`).then(r => r.data),
  assignRep: (id: number, rep_id: number) => api.put<Doctor>(`/doctors/${id}/assign-rep`, { rep_id }).then(r => r.data),
  mergeInto: (fromId: number, toId: number) => api.post(`/doctors/${fromId}/merge-into/${toId}`).then(r => r.data),
  exportExcel: (params?: {
    rep_id?: number;
    business_line_id?: number;
    no_business_line?: boolean;
    specialty?: string;
    is_active?: boolean;
    search?: string;
  }) => api.get('/doctors/export', { params, responseType: 'blob' }).then(r => r.data as Blob),
};

// Visits
export const visitsApi = {
  getAll: (params?: {
    rep_id?: number;
    doctor_id?: number;
    status?: string;
    date_from?: string;
    date_to?: string;
  }) => api.get<Visit[]>('/visits/', { params }).then(r => r.data),
  getOne: (id: number) => api.get<Visit>(`/visits/${id}`).then(r => r.data),
  create: (data: Partial<Visit>) => api.post<Visit>('/visits/', data).then(r => r.data),
  update: (id: number, data: Partial<Visit>) => api.put<Visit>(`/visits/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/visits/${id}`).then(r => r.data),
  generate: (data: { rep_id?: number; months_ahead?: number }) =>
    api.post('/visits/generate', data).then(r => r.data),
};

// Sales
export const salesApi = {
  getAll: () => api.get<Sale[]>('/sales/').then(r => r.data),
  upload: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/sales/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(r => r.data);
  },
  getSummary: () => api.get<SalesSummaryItem[]>('/sales/summary').then(r => r.data),
};

// Cardex
export const cardexApi = {
  upload: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/cardex/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(r => r.data);
  },
  downloadTemplate: () => {
    return api.get('/cardex/template', { responseType: 'blob' }).then(r => r.data);
  },
};

// Dashboard
export const dashboardApi = {
  getStats: () => api.get<DashboardStats>('/dashboard/stats').then(r => r.data),
  getTodayVisits: () => api.get<TodayVisit[]>('/dashboard/today').then(r => r.data),
  getVisitsByRep: (month?: number, year?: number) => api.get<{ rep_name: string; completed: number; total: number; rep_id: number }[]>('/dashboard/visits-by-rep', { params: { ...(month && { month }), ...(year && { year }) } }).then(r => r.data),
  getSalesByBusinessLine: () => api.get<{ name: string; value: number; color: string }[]>('/dashboard/sales-by-business-line').then(r => r.data),
  getRepStats: (rep_id: number) => api.get<RepStats>(`/dashboard/rep/${rep_id}/stats`).then(r => r.data),
  getRepDetail: (rep_id: number, month?: number, year?: number) =>
    api.get<RepDetail>(`/dashboard/rep/${rep_id}/detail`, {
      params: { ...(month && { month }), ...(year && { year }) }
    }).then(r => r.data),
  getLiveLocations: (staleMinutes = 15) => api.get<{
    reps: { rep_id: number; rep_name: string; lat: number | null; lng: number | null; last_activity: string | null; minutes_since: number | null; online: boolean; has_location?: boolean; geo_permission?: string | null }[];
    total: number;
  }>('/dashboard/live-locations', { params: { stale_minutes: staleMinutes } }).then(r => r.data),
  getLocationHistory: (repId: number, date: string) => api.get<{
    rep_id: number;
    rep_name: string | null;
    date: string;
    total_points: number;
    points: { lat: number; lng: number; recorded_at: string | null; source?: string | null }[];
  }>('/dashboard/location-history', { params: { rep_id: repId, date } }).then(r => r.data),
  getDailyTracking: (date?: string) => api.get<{
    date: string;
    meta_diaria_por_visitador?: number;
    reps: { rep_id: number; rep_name: string; total: number; completed: number; pending: number; missed: number; completion_rate: number; meta_diaria?: number; cumplimiento_meta?: number | null }[];
  }>('/dashboard/daily-tracking', { params: date ? { date } : {} }).then(r => r.data),
  getDoctorSalesHistory: (doctor_id: number, months = 6) =>
    api.get(`/dashboard/doctor/${doctor_id}/sales-history`, { params: { months } }).then(r => r.data),
  getDoctorRanking: (month: number, year: number, rep_id?: number) =>
    api.get('/dashboard/doctor-ranking', { params: { month, year, ...(rep_id ? { rep_id } : {}) } }).then(r => r.data),
  getNewDoctors: (month: number, year: number) =>
    api.get('/dashboard/new-doctors', { params: { month, year } }).then(r => r.data),
  getNewDoctorsTrend: (endMonth: number, endYear: number, months = 12) =>
    api.get<{ year: number; month: number; total: number; con_visitador: number; sin_visitador: number }[]>(
      '/dashboard/new-doctors-trend', { params: { end_month: endMonth, end_year: endYear, months } }
    ).then(r => r.data),
  getNewDoctorsRange: (startMonth: number, startYear: number, endMonth: number, endYear: number) =>
    api.get('/dashboard/new-doctors-range', {
      params: { start_month: startMonth, start_year: startYear, end_month: endMonth, end_year: endYear }
    }).then(r => r.data),
  getRepCommissions: (month: number, year: number) =>
    api.get('/dashboard/rep-commissions', { params: { month, year } }).then(r => r.data),
  getCommissionsComparison: (month?: number, year?: number) => api.get<{
    is_current_month: boolean;
    as_of_day: number;
    current_period: { start: string; end: string };
    previous_period: { start: string; end: string };
    global: {
      current: { total_amount: number; sales_count: number; doctors_with_sales: number };
      previous: { total_amount: number; sales_count: number; doctors_with_sales: number };
      pct_change_amount: number | null;
      pct_change_units: number | null;
    };
    reps: {
      rep_id: number;
      rep_name: string;
      current: { total_amount: number; sales_count: number; doctors_with_sales: number };
      previous: { total_amount: number; sales_count: number; doctors_with_sales: number };
      pct_change_amount: number | null;
      pct_change_units: number | null;
    }[];
  }>('/dashboard/commissions-comparison', { params: { ...(month ? { month } : {}), ...(year ? { year } : {}) } }).then(r => r.data),
  getRepDoctorComparison: (repId: number, month?: number, year?: number) => api.get<{
    rep_id: number;
    is_current_month: boolean;
    as_of_day: number;
    current_period: { start: string; end: string };
    previous_period: { start: string; end: string };
    doctors: {
      doctor_id: number;
      doctor_name: string;
      specialty: string | null;
      current_units: number;
      current_amount: number;
      previous_units: number;
      previous_amount: number;
      pct_change_units: number | null;
      stopped_buying: boolean;
    }[];
  }>(`/dashboard/rep/${repId}/doctor-comparison`, { params: { ...(month ? { month } : {}), ...(year ? { year } : {}) } }).then(r => r.data),
  getRepMonthlyTrend: (rep_id: number, months = 6) =>
    api.get<{ month: number; year: number; label: string; completed: number; missed: number; total: number }[]>(
      `/dashboard/rep/${rep_id}/monthly-trend`, { params: { months } }
    ).then(r => r.data),
  getRepSalesTrend: (rep_id: number, months = 6) =>
    api.get<RepSalesTrendPoint[]>(
      `/dashboard/rep/${rep_id}/sales-trend`, { params: { months } }
    ).then(r => r.data),
  getRepDataCompleteness: (rep_id: number, days = 90) =>
    api.get<RepDataCompleteness>(`/dashboard/rep/${rep_id}/data-completeness`, { params: { days } }).then(r => r.data),
  getAllRepsDataCompleteness: () =>
    api.get<{ rep_id: number; rep_name: string; total: number; complete: number; pct_complete: number }[]>(
      '/dashboard/data-completeness'
    ).then(r => r.data),
  getDoctorCommissions: (month: number, year: number) =>
    api.get<DoctorCommissionsResponse>('/dashboard/doctor-commissions', { params: { month, year } }).then(r => r.data),
  exportRecetasPorMedico: async (desde?: string, hasta?: string) => {
    const r = await api.get('/dashboard/recetas-por-medico/export', {
      params: { ...(desde ? { desde } : {}), ...(hasta ? { hasta } : {}) },
      responseType: 'blob', timeout: 300000,
    });
    const cd = String(r.headers['content-disposition'] || '');
    const m = cd.match(/filename="?([^";]+)"?/);
    return { blob: r.data as Blob, filename: m ? m[1] : 'Recetas_por_medico_segun_visitador.xlsx' };
  },
  getSalesByDoctor: (month: number, year: number, top = 20) =>
    api.get<{ doctor_name: string; rut: string; rep_name: string; units_current: number; units_prev: number; amount_current: number; amount_prev: number }[]>(
      '/dashboard/sales-by-doctor', { params: { month, year, top } }
    ).then(r => r.data),
};

// Consolidated Sales
export const consolidatedSalesApi = {
  upload: (file: File, refMonth?: number, refYear?: number, capDates?: boolean) => {
    const formData = new FormData();
    formData.append('file', file);
    if (refMonth) formData.append('ref_month', String(refMonth));
    if (refYear) formData.append('ref_year', String(refYear));
    formData.append('cap_dates', capDates ? 'true' : 'false');
    return api.post('/sales/upload-consolidado', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(r => r.data);
  },
  getLastUpload: () => api.get<{ id: number; filename: string; upload_date: string; rows_processed: number } | null>('/sales/uploads/last').then(r => r.data),
  getUploads: () => api.get<{ id: number; filename: string; upload_date: string; rows_processed: number; sales_count: number }[]>('/sales/uploads').then(r => r.data),
  deleteUpload: (id: number) => api.delete(`/sales/uploads/${id}`).then(r => r.data),
};

// AI Agent
export const agentApi = {
  chat: (data: { message: string; rep_id: number; conversation_history: AgentMessage[] }) =>
    api.post<{ response: string; conversation_history: AgentMessage[] }>('/agent/chat', data).then(r => r.data),
  getHistory: (repId: number) =>
    api.get<{ rep_id: number; messages: { role: string; content: string; created_at: string | null }[] }>(`/agent/history/${repId}`).then(r => r.data),
  clearHistory: (repId: number) =>
    api.delete<{ deleted: number }>(`/agent/history/${repId}`).then(r => r.data),
};

// Knowledge Base
export const knowledgeApi = {
  getAll: (category?: string) => api.get('/knowledge', { params: category ? { category } : {} }).then(r => r.data),
  getCategories: () => api.get('/knowledge/categories').then(r => r.data),
  create: (data: any) => api.post('/knowledge', data).then(r => r.data),
  update: (id: number, data: any) => api.put(`/knowledge/${id}`, data).then(r => r.data),
  delete: (id: number) => api.delete(`/knowledge/${id}`).then(r => r.data),
  upload: (file: File, category: string, businessLineId?: number) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', category);
    if (businessLineId) formData.append('business_line_id', String(businessLineId));
    return api.post('/knowledge/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data);
  },
  uploadMultiple: (files: File[], category: string, businessLineId?: number) => {
    const formData = new FormData();
    files.forEach(f => formData.append('files', f));
    formData.append('category', category);
    if (businessLineId) formData.append('business_line_id', String(businessLineId));
    return api.post('/knowledge/upload-multiple', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data);
  },
  reprocess: (id: number, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post(`/knowledge/${id}/reprocess`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data);
  },
  getFileUrl: (id: number) => {
    const base = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
    return `${base}/knowledge/${id}/file`;
  },
};

// Images
export const imagesApi = {
  getAll: (category?: string) => api.get('/images', { params: category ? { category } : {} }).then(r => r.data),
  upload: (file: File, name: string, description: string, category: string, businessLineId?: number) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('name', name);
    formData.append('description', description);
    formData.append('category', category);
    if (businessLineId) formData.append('business_line_id', String(businessLineId));
    return api.post('/images', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data);
  },
  delete: (id: number) => api.delete(`/images/${id}`).then(r => r.data),
  getUrl: (id: number) => `${API_URL}/images/${id}/file`,
};

// Sales extra
export const salesExtraApi = {
  recategorize: () => api.post('/sales/recategorize').then(r => r.data),
  setDoctorCategoria: (data: { doctor_id?: number | null; rut_doctor?: string; categoria: string; business_line_id?: number | null }) =>
    api.post('/sales/set-doctor-categoria', data).then(r => r.data),
};

// Sessions
export const sessionsApi = {
  start: (rep_id: number, latitude?: number, longitude?: number) =>
    api.post('/sessions/start', { rep_id, latitude, longitude }).then(r => r.data),
  heartbeat: (data: {
    session_id?: number; rep_id?: number; latitude?: number; longitude?: number;
    geo_permission?: string; source?: string; doctor_id?: number;
  }) => api.post<{ ok: boolean; session_id?: number; new_session?: boolean }>('/sessions/heartbeat', data).then(r => r.data),
  end: (session_id: number) => api.post('/sessions/end', { session_id }).then(r => r.data),
  getRepStats: (rep_id: number, days = 7) => api.get(`/sessions/rep/${rep_id}/stats`, { params: { days } }).then(r => r.data),
  getSummary: (days = 7) => api.get('/sessions/summary', { params: { days } }).then(r => r.data),
};

// Seed
export const seedApi = {
  seed: () => api.post('/seed').then(r => r.data),
};

export default api;

// Respaldos semanales
export interface BackupItem {
  id: number;
  filename: string;
  size_bytes: number;
  created_at: string | null;
  trigger: 'semanal' | 'manual';
  emailed: boolean;
  email_error: string | null;
  summary: { medicos?: number; ventas?: number; visitas?: number; visitadores?: number };
}

export const backupsApi = {
  list: () => api.get<BackupItem[]>('/backups').then(r => r.data),
  create: () => api.post<BackupItem>('/backups', null, { timeout: 300000 }).then(r => r.data),
  download: (id: number) => api.get(`/backups/${id}/download`, { responseType: 'blob', timeout: 300000 }).then(r => r.data as Blob),
};
