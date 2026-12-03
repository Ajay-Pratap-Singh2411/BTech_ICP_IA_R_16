import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProtectedRoute, getHomePathForRole } from './components/ProtectedRoute';
import { useAuth } from './lib/auth';

const LoginPage = lazy(() => import('./pages/auth/LoginPage'));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage'));
const ExamsListPage = lazy(() => import('./pages/candidate/ExamsListPage'));
const ExamPage = lazy(() => import('./pages/candidate/ExamPage'));
const ConsolePage = lazy(() => import('./pages/proctor/ConsolePage'));
const SessionDrilldownPage = lazy(() => import('./pages/proctor/SessionDrilldownPage'));
const ExamsAdminPage = lazy(() => import('./pages/admin/ExamsAdminPage'));
const UsersPage = lazy(() => import('./pages/admin/UsersPage'));
const FingerprintsPage = lazy(() => import('./pages/admin/FingerprintsPage'));
const ReportPage = lazy(() => import('./pages/reports/ReportPage'));

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getHomePathForRole(user.role)} replace />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Suspense
          fallback={
            <div data-proctor="1" className="min-h-screen flex items-center justify-center bg-[#0F172A]">
              <div className="w-7 h-7 border-2 border-[#6366F1] border-t-transparent rounded-full animate-spin" />
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />

            <Route
              path="/candidate/exams"
              element={
                <ProtectedRoute allowedRoles={['CANDIDATE']}>
                  <ExamsListPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/candidate/exam/:examId"
              element={
                <ProtectedRoute allowedRoles={['CANDIDATE']}>
                  <ExamPage />
                </ProtectedRoute>
              }
            />

            <Route
              path="/proctor/console"
              element={
                <ProtectedRoute allowedRoles={['PROCTOR', 'ADMIN']}>
                  <ConsolePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/proctor/console/:examId"
              element={
                <ProtectedRoute allowedRoles={['PROCTOR', 'ADMIN']}>
                  <ConsolePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/proctor/session/:sessionId"
              element={
                <ProtectedRoute allowedRoles={['PROCTOR', 'ADMIN']}>
                  <SessionDrilldownPage />
                </ProtectedRoute>
              }
            />

            <Route
              path="/admin/exams"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <ExamsAdminPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/users"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <UsersPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/fingerprints"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <FingerprintsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/exams/:examId/report"
              element={
                <ProtectedRoute allowedRoles={['PROCTOR', 'ADMIN']}>
                  <ReportPage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
