import { useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { MotionConfig } from 'framer-motion';
import { useAuthStore } from './store/authStore';
import { AppShell } from './layout/AppShell';
import { Toaster } from './components/ui/Toaster';
import Landing from './pages/Landing';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import ForgotPassword from './pages/auth/ForgotPassword';
import ResetPassword from './pages/auth/ResetPassword';
import HomePage from './pages/Home';
import PracticePage from './pages/Practice';
import PyqExplorer from './pages/PyqExplorer';
import MockTests from './pages/MockTests';
import MockRunner from './pages/MockRunner';
import MockResult from './pages/MockResult';
import Subjects from './pages/Subjects';
import SubjectDetail from './pages/SubjectDetail';
import Planner from './pages/Planner';
import Analytics from './pages/Analytics';
import Achievements from './pages/Achievements';
import Leaderboard from './pages/Leaderboard';
import Library from './pages/Library';
import Tutor from './pages/Tutor';
import Profile from './pages/Profile';
import Admin from './pages/Admin';
import Premium from './pages/Premium';
import Devices from './pages/Devices';
import DeviceReplacement from './pages/auth/DeviceReplacement';
import NotFound from './pages/NotFound';
import Feedback from './pages/Feedback';
import Challenge from './pages/Challenge';
import Notifications from './pages/Notifications';
import Unsubscribe from './pages/Unsubscribe';
import { ClickTracker } from './components/engagement/ClickTracker';

function ScrollToTop() {
  const location = useLocation();
  useEffect(() => {
    if (!location.pathname.includes('/run')) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [location.pathname]);
  return null;
}

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-brand dark:text-primary" />
        <p className="text-sm">Loading your workspace…</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const token = useAuthStore((s) => s.token);
  const location = useLocation();
  if (!token) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <>{children}</>;
}

function AdminRoute({ children }: { children: ReactNode }) {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const loadingUser = useAuthStore((s) => s.loadingUser);
  const location = useLocation();

  if (!token) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (!user && loadingUser) return <FullScreenLoader />;
  if (!user?.isAdmin) {
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const token = useAuthStore((s) => s.token);
  if (token) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
    <BrowserRouter>
      <ScrollToTop />
      <ClickTracker />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
        <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />
        <Route path="/forgot-password" element={<PublicOnly><ForgotPassword /></PublicOnly>} />
        <Route path="/reset-password" element={<PublicOnly><ResetPassword /></PublicOnly>} />
        <Route path="/device-replacement" element={<DeviceReplacement />} />
        <Route path="/unsubscribe" element={<Unsubscribe />} />

        <Route
          path="/app"
          element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }
        >
          <Route index element={<HomePage />} />
          <Route path="practice" element={<PracticePage />} />
          <Route path="pyq" element={<PyqExplorer />} />
          <Route path="mock-tests" element={<MockTests />} />
          <Route path="mock-tests/:id/result" element={<MockResult />} />
          <Route path="subjects" element={<Subjects />} />
          <Route path="subjects/:subjectCode" element={<SubjectDetail />} />
          <Route path="planner" element={<Planner />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="achievements" element={<Achievements />} />
          <Route path="leaderboard" element={<Leaderboard />} />
          <Route path="library" element={<Library />} />
          <Route path="tutor" element={<Tutor />} />
          <Route path="profile" element={<Profile />} />
          <Route path="premium" element={<Premium />} />
          <Route path="devices" element={<Devices />} />
          <Route path="feedback" element={<Feedback />} />
          <Route path="challenge" element={<Challenge />} />
          <Route path="challenge/:id" element={<Challenge />} />
          <Route path="notifications" element={<Notifications />} />
          <Route
            path="admin"
            element={
              <AdminRoute>
                <Admin />
              </AdminRoute>
            }
          />
        </Route>

        <Route
          path="/app/mock-tests/:id/run"
          element={
            <ProtectedRoute>
              <MockRunner />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<NotFound />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
    </MotionConfig>
  );
}
