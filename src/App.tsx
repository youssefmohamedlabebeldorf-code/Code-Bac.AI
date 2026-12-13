import React from 'react';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { Navbar } from './components/Navbar.tsx';
import { Footer } from './components/Footer.tsx';
import { StudentSupportWidget } from './components/StudentSupportWidget.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { StudentHomePage } from './pages/StudentHomePage.tsx';
import { CoursesPage } from './pages/CoursesPage.tsx';
import { StudentAuthPage } from './pages/StudentAuthPage.tsx';
import { AdminLoginPage } from './pages/AdminLoginPage.tsx';
import { CoursePlayerPage } from './pages/CoursePlayerPage.tsx';
import { MyLearningPage } from './pages/MyLearningPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { CheckoutPage } from './pages/CheckoutPage.tsx';
import { PlaygroundPage } from './pages/PlaygroundPage.tsx';
import { AdminDashboard } from './pages/AdminDashboard.tsx';

const RouterView: React.FC = () => {
  const { route, user, authLoading } = useApp();
  const pathOnly = route.split('?')[0];
  const cleanRoute = pathOnly.replace(/\/+$/, '') || '/';

  if (cleanRoute === '/login') {
    return <StudentAuthPage initialMode="login" />;
  }
  if (cleanRoute === '/register') {
    return <StudentAuthPage initialMode="register" />;
  }
  if (cleanRoute === '/dashboard') {
    return <StudentHomePage />;
  }
  if (cleanRoute === '/courses') {
    return <CoursesPage />;
  }
  if (cleanRoute === '/settings') {
    return <SettingsPage />;
  }
  if (cleanRoute === '/admin-login') {
    return <AdminLoginPage />;
  }
  if (cleanRoute === '/admin') {
    return <AdminDashboard />;
  }
  if (cleanRoute === '/my-learning') {
    return <MyLearningPage />;
  }
  if (cleanRoute === '/playground') {
    return <PlaygroundPage />;
  }
  if (cleanRoute.startsWith('/course/')) {
    const id = Number(cleanRoute.split('/')[2]);
    if (!Number.isNaN(id)) {
      return <CoursePlayerPage courseId={id} />;
    }
  }
  if (cleanRoute.startsWith('/checkout/')) {
    const id = Number(cleanRoute.split('/')[2]);
    if (!Number.isNaN(id)) {
      return <CheckoutPage courseId={id} />;
    }
  }

  if (!authLoading && user?.role === 'student') {
    return <StudentHomePage />;
  }

  return <LandingPage />;
};

export default function App() {
  return (
    <AppProvider>
      <div className="relative min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors duration-300 overflow-x-clip">
        {/* Subtle Sun-Mode & Night-Mode Atmospheric Backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-[420px] z-0 bg-[radial-gradient(ellipse_75%_60%_at_50%_-15%,rgba(251,191,36,0.14),rgba(56,189,248,0.06)_55%,transparent_100%)] dark:bg-[radial-gradient(ellipse_75%_60%_at_50%_-15%,rgba(99,102,241,0.18),rgba(14,165,233,0.08)_55%,transparent_100%)] transition-all duration-500"
        />
        <Navbar />
        <div className="relative z-10 flex-1">
          <RouterView />
        </div>
        <StudentSupportWidget />
        <Footer />
      </div>
    </AppProvider>
  );
}
