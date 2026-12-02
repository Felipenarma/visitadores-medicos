import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';

import AdminLogin from './pages/AdminLogin';
import RepLogin, { InstallRequired } from './pages/RepLogin';
import { isInstalledApp } from './utils/device';
import AdminDashboard from './pages/admin/Dashboard';
import Reps from './pages/admin/Reps';
import Doctors from './pages/admin/Doctors';
import BusinessLines from './pages/admin/BusinessLines';
import CardexUpload from './pages/admin/CardexUpload';
import SalesUpload from './pages/admin/SalesUpload';
import AdminCalendar from './pages/admin/AdminCalendar';
import Tracking from './pages/admin/Tracking';
import RepDashboard from './pages/rep/RepDashboard';
import RepCalendar from './pages/rep/RepCalendar';
import RepDoctors from './pages/rep/RepDoctors';
import MyCommissions from './pages/rep/MyCommissions';
import AIAgent from './pages/AIAgent';
import KnowledgeBase from './pages/KnowledgeBase';
import Images from './pages/admin/Images';
import SalesRanking from './pages/admin/SalesRanking';
import NewDoctors from './pages/admin/NewDoctors';
import RepCommissions from './pages/admin/RepCommissions';
import RepDetail from './pages/admin/RepDetail';
import SalesFiles from './pages/admin/SalesFiles';
import Mike from './pages/admin/Mike';
import LocationMap from './pages/admin/LocationMap';
import LiveTracking from './pages/admin/LiveTracking';
import Backups from './pages/admin/Backups';
import DoctorCommissions from './pages/admin/DoctorCommissions';

function PrivateRoute({ children, role }: { children: React.ReactNode; role?: 'admin' | 'rep' }) {
  const { user } = useAuth();
  if (!user) return <Navigate to={role === 'admin' ? '/admin-login' : '/visitador'} replace />;
  if (role && user.role !== role) return <Navigate to={user.role === 'admin' ? '/admin/dashboard' : '/rep/dashboard'} replace />;
  // Visitadores: solo dentro de la app instalada (si abren el link en el navegador, no ven datos)
  if (user.role === 'rep' && !isInstalledApp()) return <InstallRequired />;
  return <>{children}</>;
}

function AppRoutes() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route path="/admin-login" element={user?.role === 'admin' ? <Navigate to="/admin/dashboard" replace /> : <AdminLogin />} />
      <Route path="/visitador" element={user?.role === 'rep' ? <Navigate to="/rep/dashboard" replace /> : <RepLogin />} />
      <Route path="/login" element={<Navigate to="/visitador" replace />} />

      {/* Admin Routes */}
      <Route path="/admin/*" element={
        <PrivateRoute role="admin">
          <Layout>
            <Routes>
              <Route path="dashboard" element={<AdminDashboard />} />
              <Route path="reps" element={<Reps />} />
              <Route path="reps/:id" element={<RepDetail />} />
              <Route path="doctors" element={<Doctors />} />
              <Route path="business-lines" element={<BusinessLines />} />
              <Route path="calendar" element={<AdminCalendar />} />
              <Route path="tracking" element={<Tracking />} />
              <Route path="cardex" element={<CardexUpload />} />
              <Route path="sales" element={<SalesUpload />} />
              <Route path="agent" element={<AIAgent />} />
              <Route path="knowledge" element={<KnowledgeBase />} />
              <Route path="images" element={<Images />} />
              <Route path="sales-ranking" element={<SalesRanking />} />
              <Route path="new-doctors" element={<NewDoctors />} />
              <Route path="commissions" element={<RepCommissions />} />
              <Route path="sales-files" element={<SalesFiles />} />
              <Route path="mike" element={<Mike />} />
              <Route path="locations" element={<LocationMap />} />
              <Route path="live-tracking" element={<LiveTracking />} />
              <Route path="backups" element={<Backups />} />
              <Route path="doctor-commissions" element={<DoctorCommissions />} />
            </Routes>
          </Layout>
        </PrivateRoute>
      } />

      {/* Rep Routes */}
      <Route path="/rep/*" element={
        <PrivateRoute role="rep">
          <Layout>
            <Routes>
              <Route path="dashboard" element={<RepDashboard />} />
              <Route path="calendar" element={<RepCalendar />} />
              <Route path="doctors" element={<RepDoctors />} />
              <Route path="agent" element={<AIAgent />} />
              <Route path="commissions" element={<MyCommissions />} />
            </Routes>
          </Layout>
        </PrivateRoute>
      } />

      <Route path="/" element={
        user ? <Navigate to={user.role === 'admin' ? '/admin/dashboard' : '/rep/dashboard'} replace /> : <Navigate to="/visitador" replace />
      } />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
