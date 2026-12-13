import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Compass,
  Globe,
  Headset,
  Home,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Settings,
  Shield,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch } from '../lib/api.ts';
import { subscribeWsEvent } from '../lib/ws.ts';
import type { StudentNotification } from '../types.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';

export const Navbar: React.FC = () => {
  const { lang, toggleLang, user, logout, platformSettings, route, navigate, notify } = useApp();
  const labels = t(lang);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<StudentNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const brandName = lang === 'ar' ? platformSettings.platform_name_ar : platformSettings.platform_name_en;

  const isStaff = user?.role === 'super_admin' || user?.role === 'supervisor';
  const isStudent = Boolean(user && user.role === 'student');
  const cleanPath = route.split('?')[0].replace(/\/+$/, '') || '/';

  const loadStudentNotifications = useCallback(async () => {
    if (!isStudent) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      const res = await apiFetch<{ notifications: StudentNotification[]; unreadCount: number }>(
        '/api/student/notifications'
      );
      setNotifications(res.notifications || []);
      setUnreadCount(Number(res.unreadCount || 0));
    } catch {
      // ignore transient error
    }
  }, [isStudent]);

  useEffect(() => {
    loadStudentNotifications();
  }, [loadStudentNotifications, user?.id]);

  useEffect(() => {
    if (!isStudent) return;
    const syncHandler = () => {
      loadStudentNotifications();
    };
    window.addEventListener('student-notifications-sync', syncHandler);
    const unsub = subscribeWsEvent((ev) => {
      if (ev.type === 'student:notification' && ev.notification) {
        const incoming = ev.notification as StudentNotification;
        setNotifications((prev) => [incoming, ...prev.filter((n) => n.id !== incoming.id)].slice(0, 50));
        setUnreadCount((c) => c + 1);
        notify(
          lang === 'ar' ? `إشعار جديد: ${incoming.title}` : `New notification: ${incoming.title}`,
          'info'
        );
      } else if (ev.type === 'student:notifications_updated' || ev.type === 'ws:reconnected') {
        loadStudentNotifications();
      }
    });
    return () => {
      window.removeEventListener('student-notifications-sync', syncHandler);
      unsub();
    };
  }, [isStudent, loadStudentNotifications, notify, lang]);

  const handleMarkNotificationRead = async (id: number) => {
    try {
      const res = await apiFetch<{ unreadCount: number }>(`/api/student/notifications/${id}/read`, {
        method: 'POST',
      });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      setUnreadCount(Number(res.unreadCount || 0));
      window.dispatchEvent(new Event('student-notifications-sync'));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/student/notifications/mark-all-read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
      window.dispatchEvent(new Event('student-notifications-sync'));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!sidebarOpen && !notifOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen, notifOpen]);

  const handleNav = (path: string, hash?: string) => {
    setSidebarOpen(false);
    if (hash && cleanPath === '/') {
      const el = document.getElementById(hash);
      el?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    navigate(path);
    if (hash) {
      setTimeout(() => {
        document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
    }
  };

  const isRouteMatch = (target: string) => {
    if (target === '/dashboard') return cleanPath === '/dashboard' || (user?.role === 'student' && cleanPath === '/');
    return cleanPath === target;
  };

  const userInitial = (user?.full_name || 'U').trim().charAt(0).toUpperCase();

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm transition-colors duration-300">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Side Drawer Button (التلت شرط) + Brand Title */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={lang === 'ar' ? 'فتح القائمة الجانبية' : 'Open navigation menu'}
              title={lang === 'ar' ? 'القائمة' : 'Menu'}
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-blue-500/50 transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => handleNav(user ? (isStaff ? '/admin' : '/dashboard') : '/')}
              className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BrandLogo size={28} />
              <span>{brandName || labels.brand}</span>
            </button>
          </div>

          {/* Zone 2: 4-5 Concise Single-Line Top Links */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {user && !isStaff ? (
              <>
                <button
                  type="button"
                  onClick={() => handleNav('/dashboard')}
                  className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isRouteMatch('/dashboard') ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                  }`}
                >
                  {lang === 'ar' ? 'الرئيسية' : 'Home'}
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('/my-learning')}
                  className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cleanPath === '/my-learning' ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                  }`}
                >
                  {lang === 'ar' ? 'دوراتي' : 'My Courses'}
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('/courses')}
                  className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cleanPath === '/courses' ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                  }`}
                >
                  {labels.navCourses}
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('/playground')}
                  className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cleanPath === '/playground' ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                  }`}
                >
                  {labels.navPlayground}
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('/settings')}
                  className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cleanPath === '/settings' ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                  }`}
                >
                  {lang === 'ar' ? 'الإعدادات' : 'Settings'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleNav('/', 'tracks')}
                  className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {labels.navTracks}
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('/courses')}
                  className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cleanPath === '/courses' ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                  }`}
                >
                  {labels.navCourses}
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('/playground')}
                  className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cleanPath === '/playground' ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                  }`}
                >
                  {labels.navPlayground}
                </button>
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => handleNav('/admin')}
                    className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      cleanPath === '/admin' ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                    }`}
                  >
                    {labels.navAdmin}
                  </button>
                )}
              </>
            )}
          </nav>

          {/* Zone 3: Language, Theme & Primary User Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLang}
              aria-label="Toggle language"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            <ThemeToggle />

            {isStudent && (
              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label={lang === 'ar' ? 'إشعارات الإدارة' : 'Notifications'}
                title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
                className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors shrink-0 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1.5 -end-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums leading-none">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleNav(isStaff ? '/admin' : '/dashboard')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 max-w-[140px] sm:max-w-[170px] cursor-pointer"
                >
                  {isStaff ? (
                    <Shield className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  ) : (
                    <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  )}
                  <span className="truncate">{user.full_name}</span>
                </button>
                <button
                  type="button"
                  onClick={logout}
                  aria-label={labels.signOut}
                  title={labels.signOut}
                  className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleNav('/login')}
                className="inline-flex items-center px-3.5 sm:px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {labels.signIn}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Modern EdTech Slide-Over Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] transition-opacity"
            onClick={() => setSidebarOpen(false)}
          />

          {/* Sidebar Panel */}
          <aside className="relative z-10 w-[300px] max-w-[85vw] h-full bg-white dark:bg-slate-950 border-e border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col justify-between overflow-y-auto">
            <div className="p-4 space-y-5">
              {/* Drawer Brand Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => handleNav(user ? (isStaff ? '/admin' : '/dashboard') : '/')}
                  className="inline-flex items-center gap-2.5 text-base font-bold text-slate-900 dark:text-white cursor-pointer"
                >
                  <BrandLogo size={28} />
                  <span>{brandName || labels.brand}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label={lang === 'ar' ? 'إغلاق القائمة' : 'Close menu'}
                  className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* User Summary Card */}
              {user ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3.5 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
                    {userInitial}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {user.full_name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {isStaff
                        ? user.role === 'super_admin'
                          ? lang === 'ar'
                            ? 'حساب الإدارة'
                            : 'Administrator'
                          : lang === 'ar'
                            ? 'حساب مشرف'
                            : 'Supervisor'
                        : `${
                            user.education_system === 'baccalaureate' ? labels.baccalaureate : labels.thanawiya
                          }${user.academic_year ? ` · ${lang === 'ar' ? `الصف ${user.academic_year}` : `Year ${user.academic_year}`}` : ''}`}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 leading-relaxed">
                    {lang === 'ar'
                      ? 'سجّل دخولك للوصول إلى جميع الدورات ومتابعة تقدمك.'
                      : 'Sign in to access all courses and track your learning progress.'}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleNav('/login')}
                      className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>{labels.signIn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNav('/register')}
                      className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs font-semibold cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{labels.register}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Section 1: Learning & Courses Navigation */}
              <div className="space-y-1">
                <div className="px-3 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  {lang === 'ar' ? 'التعلم والدورات' : 'Learning & Courses'}
                </div>

                <button
                  type="button"
                  onClick={() => handleNav(user ? (isStaff ? '/admin' : '/dashboard') : '/')}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    isRouteMatch('/dashboard') || (cleanPath === '/' && !user)
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                  }`}
                >
                  <Home className="w-4 h-4 shrink-0" />
                  <span>{user && !isStaff ? (lang === 'ar' ? 'صفحتي الرئيسية' : 'Student Home') : lang === 'ar' ? 'الرئيسية' : 'Home'}</span>
                </button>

                {user && !isStaff && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNav('/courses?scope=track')}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                        route === '/courses?scope=track'
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                      }`}
                    >
                      <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>{lang === 'ar' ? 'دورات سنتي الدراسية' : 'My Year Courses'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('/courses?scope=other')}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                        route === '/courses?scope=other'
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                      }`}
                    >
                      <Compass className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>{lang === 'ar' ? 'دورات مفتوحة (بدون سنين)' : 'Open Courses (No Year)'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('/courses?membership=enrolled')}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                        route === '/courses?membership=enrolled'
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{lang === 'ar' ? 'الدورات المشترك فيها' : 'Enrolled Courses'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('/courses?membership=unsubscribed')}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                        route === '/courses?membership=unsubscribed'
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                      }`}
                    >
                      <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>{lang === 'ar' ? 'دورات غير مشترك فيها' : 'Available Courses'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('/my-learning')}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                        cleanPath === '/my-learning'
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                      }`}
                    >
                      <BookOpen className="w-4 h-4 shrink-0" />
                      <span>{lang === 'ar' ? 'تقدمي وشهاداتي' : 'Progress & Certificates'}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => handleNav('/courses')}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    route === '/courses'
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                  }`}
                >
                  <Compass className="w-4 h-4 shrink-0" />
                  <span>{lang === 'ar' ? 'كل الدورات والمسارات' : 'All Courses & Tracks'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleNav('/playground')}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    cleanPath === '/playground'
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                  }`}
                >
                  <Code2 className="w-4 h-4 shrink-0" />
                  <span>{labels.navPlayground}</span>
                </button>
              </div>

              {/* Section 2: Account, Support & Settings */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
                <div className="px-3 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  {lang === 'ar' ? 'الحساب والإعدادات' : 'Account & Settings'}
                </div>

                {user && !isStaff && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSidebarOpen(false);
                        setNotifOpen(true);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-3">
                        <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span>{lang === 'ar' ? 'الإشعارات والرسائل' : 'Notifications'}</span>
                      </span>
                      {unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-bold tabular-nums">
                          {unreadCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('/my-learning?tab=support')}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                    >
                      <Headset className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>{lang === 'ar' ? 'تواصل مع الدعم الفني' : 'Support Chat'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('/settings')}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                        cleanPath === '/settings'
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                      }`}
                    >
                      <Settings className="w-4 h-4 shrink-0" />
                      <span>{lang === 'ar' ? 'إعدادات الحساب والبيانات' : 'Account Settings'}</span>
                    </button>
                  </>
                )}

                {isStaff && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNav('/admin')}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                    >
                      <LayoutDashboard className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>{labels.navAdmin}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNav('/admin?tab=settings')}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                    >
                      <Settings className="w-4 h-4 shrink-0" />
                      <span>{lang === 'ar' ? 'إعدادات المنصة والحساب' : 'Platform Settings'}</span>
                    </button>
                  </>
                )}

                {!user && (
                  <button
                    type="button"
                    onClick={() => handleNav('/settings')}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                      cleanPath === '/settings'
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                    }`}
                  >
                    <Settings className="w-4 h-4 shrink-0" />
                    <span>{lang === 'ar' ? 'الإعدادات' : 'Settings'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Bottom Preferences & Sign Out */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {lang === 'ar' ? 'المظهر' : 'Theme'}
                </span>
                <ThemeToggle showLabel />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {lang === 'ar' ? 'اللغة' : 'Language'}
                </span>
                <button
                  type="button"
                  onClick={toggleLang}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
                </button>
              </div>

              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    logout();
                  }}
                  className="w-full py-2.5 px-3 rounded-xl border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{labels.signOut}</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Student Notifications Inbox Modal */}
      {notifOpen && isStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            onClick={() => setNotifOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg max-h-[82vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'صندوق إشعارات الإدارة' : 'Notifications Inbox'}
                </h3>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[11px] font-bold tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark All Read'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Bell className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'لا توجد إشعارات مرسلة إليك حالياً.' : 'No notifications received yet.'}
                  </p>
                </div>
              ) : (
                notifications.map((item) => (
                  <div
                    key={item.id}
                    className={`p-4 space-y-2 transition-colors ${
                      item.is_read
                        ? 'bg-white dark:bg-slate-900'
                        : 'bg-blue-50/60 dark:bg-blue-950/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        {!item.is_read && (
                          <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" aria-hidden="true" />
                        )}
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                          {item.title}
                        </h4>
                      </div>
                      {!item.is_read && (
                        <button
                          type="button"
                          onClick={() => handleMarkNotificationRead(item.id)}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-[11px] font-semibold text-blue-700 dark:text-blue-300 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>{lang === 'ar' ? 'تمت القراءة' : 'Mark Read'}</span>
                        </button>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {item.body}
                    </p>
                    <div className="text-[11px] text-slate-400 tabular-nums flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {lang === 'ar' ? 'من:' : 'From:'} {item.sender_name || brandName}
                      </span>
                      <span>{item.created_at?.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
