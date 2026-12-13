import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  BookOpen,
  Users,
  CreditCard,
  Shield,
  Settings,
  Award,
  Palette,
  Bell,
  CheckCheck,
  UserCheck,
  UserX,
  Headset,
  MessageSquare,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch } from '../lib/api.ts';
import { subscribeWsEvent } from '../lib/ws.ts';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { CoursesManager } from '../components/admin/CoursesManager.tsx';
import { StudentsManager } from '../components/admin/StudentsManager.tsx';
import { PaymentsManager } from '../components/admin/PaymentsManager.tsx';
import { SupervisorsManager } from '../components/admin/SupervisorsManager.tsx';
import { SettingsManager } from '../components/admin/SettingsManager.tsx';
import { CertificatesManager } from '../components/admin/CertificatesManager.tsx';
import { SupportDeskManager } from '../components/admin/SupportDeskManager.tsx';
import { TeamWorkspaceManager } from '../components/admin/TeamWorkspaceManager.tsx';
import { AnalyticsCharts } from '../components/admin/AnalyticsCharts.tsx';
import type { AdminNotification } from '../types.ts';

type AdminTab =
  | 'overview'
  | 'courses'
  | 'students'
  | 'payments'
  | 'certificates'
  | 'support'
  | 'team'
  | 'supervisors'
  | 'settings';

interface OverviewStats {
  studentsCount: number;
  supervisorsCount: number;
  coursesCount: number;
  lessonsCount: number;
  pendingPayments: number;
  activeEnrollments: number;
  pendingResetRequests?: number;
  unreadNotifications?: number;
  pendingStudentsCount?: number;
  unreadSupportCount?: number;
  unreadStaffChatCount?: number;
  pendingTasksCount?: number;
  totalVisits?: number;
  uniqueVisitors?: number;
  todayVisits?: number;
  dailyIncome?: number;
  monthlyIncome?: number;
  totalIncome?: number;
}

export const AdminDashboard: React.FC = () => {
  const { lang, user, authLoading, platformSettings, route, navigate, notify } = useApp();
  const labels = t(lang);
  const brandName = lang === 'ar' ? platformSettings.platform_name_ar : platformSettings.platform_name_en;

  const [tab, setTab] = useState<AdminTab>(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    if (
      q === 'overview' ||
      q === 'courses' ||
      q === 'students' ||
      q === 'payments' ||
      q === 'certificates' ||
      q === 'support' ||
      q === 'team' ||
      q === 'supervisors' ||
      q === 'settings'
    ) {
      return q;
    }
    return 'overview';
  });
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [targetChatStudentId, setTargetChatStudentId] = useState<number | null>(null);
  const [targetChatStaffId, setTargetChatStaffId] = useState<number | null>(null);
  const prevUnreadRef = useRef<number | null>(null);

  const isStaff = user?.role === 'super_admin' || user?.role === 'supervisor';

  useEffect(() => {
    if (!authLoading && !isStaff) {
      navigate('/admin-login');
    }
  }, [authLoading, isStaff]);

  const loadOverviewAndNotifications = async (showToastOnIncrease = false) => {
    try {
      const ov = await apiFetch<OverviewStats>('/api/admin/overview');
      const nextUnread = ov.unreadNotifications || 0;
      if (
        showToastOnIncrease &&
        prevUnreadRef.current !== null &&
        nextUnread > prevUnreadRef.current
      ) {
        notify(
          lang === 'ar'
            ? `إشعار جديد: سجّل طالب جديد على المنصة (${nextUnread})`
            : `New notification: a new student registered (${nextUnread})`,
          'info'
        );
      }
      prevUnreadRef.current = nextUnread;
      setStats(ov);
    } catch {
      // ignore transient error
    }
    try {
      const res = await apiFetch<{ notifications: AdminNotification[] }>('/api/admin/notifications');
      setNotifications(res.notifications || []);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    const queryPart = route.includes('?') ? route.split('?')[1] : window.location.search;
    const q = new URLSearchParams(queryPart).get('tab');
    if (
      q === 'overview' ||
      q === 'courses' ||
      q === 'students' ||
      q === 'payments' ||
      q === 'certificates' ||
      q === 'support' ||
      q === 'team' ||
      q === 'supervisors' ||
      q === 'settings'
    ) {
      setTab(q);
    }
  }, [route]);

  useEffect(() => {
    if (!isStaff) return;
    loadOverviewAndNotifications(false);
  }, [isStaff, tab]);

  useEffect(() => {
    if (!isStaff) return;
    const unsubscribe = subscribeWsEvent((ev) => {
      if (
        ev.type === 'ws:reconnected' ||
        ev.type === 'admin:notification' ||
        ev.type === 'support:message' ||
        ev.type === 'support:thread_updated' ||
        ev.type === 'support:thread_deleted' ||
        ev.type === 'support:threads_cleared' ||
        ev.type === 'staff:message' ||
        ev.type === 'staff:chat_cleared' ||
        ev.type === 'task:updated' ||
        ev.type === 'task:deleted'
      ) {
        loadOverviewAndNotifications(ev.type === 'admin:notification');
      }
    });
    const timer = setInterval(() => {
      loadOverviewAndNotifications(true);
    }, 20000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [isStaff, lang]);

  const handleMarkRead = async (id?: number) => {
    try {
      await apiFetch('/api/admin/notifications/mark-read', {
        method: 'POST',
        body: JSON.stringify(id ? { id } : {}),
      });
      await loadOverviewAndNotifications(false);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleStudentApproval = async (studentId: number, action: 'approve' | 'reject') => {
    try {
      await apiFetch(`/api/admin/students/${studentId}/${action}`, { method: 'POST' });
      notify(
        action === 'approve'
          ? lang === 'ar'
            ? 'تمت الموافقة على الطالب وتفعيل دخوله'
            : 'Student approved'
          : lang === 'ar'
          ? 'تم رفض طلب تسجيل الطالب'
          : 'Student rejected',
        'success'
      );
      await loadOverviewAndNotifications(false);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  if (authLoading || !isStaff || !user) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16">
        <div className="h-48 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  const perms = user.permissions;
  const isSuper = user.role === 'super_admin';
  const unreadCount = stats?.unreadNotifications ?? (notifications || []).filter((n) => !n.is_read).length;

  const navItems: { id: AdminTab; label: string; icon: React.ReactNode; visible: boolean }[] = [
    { id: 'overview', label: labels.tabOverview, icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
    { id: 'courses', label: labels.tabCourses, icon: <BookOpen className="w-4 h-4" />, visible: isSuper || perms.manage_courses },
    { id: 'students', label: labels.tabStudents, icon: <Users className="w-4 h-4" />, visible: isSuper || perms.manage_students },
    { id: 'payments', label: labels.tabPayments, icon: <CreditCard className="w-4 h-4" />, visible: isSuper || perms.manage_payments },
    { id: 'certificates', label: lang === 'ar' ? 'الشهادات' : 'Certificates', icon: <Award className="w-4 h-4" />, visible: isSuper || perms.manage_courses || perms.manage_students },
    { id: 'support', label: lang === 'ar' ? 'دعم الطلاب' : 'Support Desk', icon: <Headset className="w-4 h-4" />, visible: true },
    { id: 'team', label: lang === 'ar' ? 'المهام والدردشة' : 'Tasks & Staff Chat', icon: <MessageSquare className="w-4 h-4" />, visible: true },
    { id: 'supervisors', label: labels.tabSupervisors, icon: <Shield className="w-4 h-4" />, visible: isSuper || perms.manage_supervisors },
    { id: 'settings', label: labels.tabSettings, icon: <Settings className="w-4 h-4" />, visible: true },
  ];

  const renderNotificationsPanel = () => (
    <div className="rounded-2xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-blue-600" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'إشعارات الطلاب الجدد والتنبيهات' : 'New Student Notifications'}
          </h3>
          {unreadCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white text-[11px] font-bold tabular-nums">
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => handleMarkRead()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}</span>
            </button>
          )}
          {notifOpen && (
            <button
              type="button"
              onClick={() => setNotifOpen(false)}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 cursor-pointer"
            >
              {lang === 'ar' ? 'إغلاق' : 'Close'}
            </button>
          )}
        </div>
      </div>

      {notifications.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {lang === 'ar' ? 'لا توجد إشعارات حالياً.' : 'No notifications yet.'}
        </p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
          {(notifications || []).slice(0, 15).map((n) => (
            <div
              key={n.id}
              className={`py-3 px-2 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                !n.is_read ? 'bg-blue-50/60 dark:bg-blue-950/25' : ''
              }`}
            >
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  {!n.is_read && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />}
                  <span>{lang === 'ar' ? n.title_ar : n.title_en}</span>
                  {n.approval_status === 'pending' && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                      {lang === 'ar' ? 'بانتظار الموافقة' : 'Pending'}
                    </span>
                  )}
                </div>
                <div className="text-slate-600 dark:text-slate-400 tabular-nums">
                  {lang === 'ar' ? n.body_ar : n.body_en}
                </div>
                <div className="text-[11px] text-slate-400 tabular-nums">{n.created_at}</div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {n.user_id && n.approval_status === 'pending' && (isSuper || perms.manage_students) && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleStudentApproval(n.user_id!, 'approve')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'قبول الدخول' : 'Approve'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStudentApproval(n.user_id!, 'reject')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'رفض' : 'Reject'}</span>
                    </button>
                  </>
                )}
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(n.id)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    {lang === 'ar' ? 'تمت القراءة' : 'Mark Read'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 mb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3.5">
          <BrandLogo size={42} />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                {brandName} · {labels.adminDashboard}
              </h1>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Bell className={`w-3.5 h-3.5 ${unreadCount > 0 ? 'text-blue-600' : ''}`} />
                <span>{lang === 'ar' ? 'الإشعارات' : 'Alerts'}</span>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded bg-rose-600 text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
              {(isSuper || perms.manage_settings) && tab !== 'settings' && (
                <button
                  type="button"
                  onClick={() => setTab('settings')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تغيير الاسم والشعار' : 'Edit Name & Logo'}</span>
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {user.full_name} · {user.is_primary ? labels.protectedPrimary : isSuper ? labels.fullPermissions : labels.limitedPermissions}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          {navItems
            .filter((n) => n.visible)
            .map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === item.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.id === 'payments' && stats && stats.pendingPayments > 0 && (
                  <span className="ms-1 px-1.5 py-0.5 text-[10px] rounded bg-amber-500 text-white tabular-nums">
                    {stats.pendingPayments}
                  </span>
                )}
                {item.id === 'students' && stats && (stats.pendingStudentsCount || 0) > 0 && (
                  <span className="ms-1 px-1.5 py-0.5 text-[10px] rounded bg-rose-600 text-white tabular-nums">
                    {stats.pendingStudentsCount}
                  </span>
                )}
                {item.id === 'support' && stats && (stats.unreadSupportCount || 0) > 0 && (
                  <span className="ms-1 px-1.5 py-0.5 text-[10px] rounded bg-rose-600 text-white tabular-nums">
                    {stats.unreadSupportCount}
                  </span>
                )}
                {item.id === 'team' && stats && ((stats.pendingTasksCount || 0) + (stats.unreadStaffChatCount || 0)) > 0 && (
                  <span className="ms-1 px-1.5 py-0.5 text-[10px] rounded bg-blue-600 text-white tabular-nums">
                    {(stats.pendingTasksCount || 0) + (stats.unreadStaffChatCount || 0)}
                  </span>
                )}
              </button>
            ))}
        </div>
      </div>

      {notifOpen && <div className="mb-6">{renderNotificationsPanel()}</div>}

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'الطلاب المسجلون' : 'Registered Students'}</div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">{stats?.studentsCount ?? 0}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'زيارات الموقع' : 'Site Visits'}</div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-blue-600 dark:text-blue-400 tabular-nums">{stats?.totalVisits ?? 0}</div>
              <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                {lang === 'ar' ? `زوار: ${stats?.uniqueVisitors ?? 0} · اليوم: ${stats?.todayVisits ?? 0}` : `Visitors: ${stats?.uniqueVisitors ?? 0} · Today: ${stats?.todayVisits ?? 0}`}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'الدورات والدروس' : 'Courses / Lessons'}</div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                {stats?.coursesCount ?? 0} / {stats?.lessonsCount ?? 0}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'طلبات دفع معلّقة' : 'Pending Payments'}</div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">{stats?.pendingPayments ?? 0}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'الاشتراكات المفعّلة' : 'Active Enrollments'}</div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{stats?.activeEnrollments ?? 0}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'الإدارة والمشرفون' : 'Admins & Supervisors'}</div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">{stats?.supervisorsCount ?? 1}</div>
            </div>
          </div>

          {(isSuper || perms.manage_payments) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    {lang === 'ar' ? 'الدخل اليومي (اليوم)' : 'Daily Income (Today)'}
                  </div>
                  <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {(stats?.dailyIncome ?? 0).toLocaleString()} {labels.egp}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer shrink-0"
                >
                  {lang === 'ar' ? 'تفاصيل الدخل' : 'Details'}
                </button>
              </div>
              <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 p-5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-blue-700 dark:text-blue-300">
                    {lang === 'ar' ? 'الدخل الشهري (هذا الشهر)' : 'Monthly Income (This Month)'}
                  </div>
                  <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {(stats?.monthlyIncome ?? 0).toLocaleString()} {labels.egp}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-xs font-semibold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer shrink-0"
                >
                  {lang === 'ar' ? 'إدارة الدخل' : 'Manage'}
                </button>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? 'إجمالي الدخل المسجل' : 'Total Recorded Income'}
                </div>
                <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {(stats?.totalIncome ?? 0).toLocaleString()} {labels.egp}
                </div>
              </div>
            </div>
          )}

          {!notifOpen && (unreadCount > 0 || (stats?.pendingStudentsCount || 0) > 0) && renderNotificationsPanel()}

          {(stats?.pendingResetRequests || 0) > 0 && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200 tabular-nums">
                {lang === 'ar'
                  ? `يوجد ${stats?.pendingResetRequests} طلب استعادة كلمة مرور بانتظار المراجعة في تبويب الطلاب أو المشرفين.`
                  : `${stats?.pendingResetRequests} pending password reset request(s) awaiting review in Students or Supervisors.`}
              </div>
              <div className="flex items-center gap-2">
                {(isSuper || perms.manage_students) && (
                  <button
                    type="button"
                    onClick={() => setTab('students')}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    {labels.tabStudents}
                  </button>
                )}
                {(isSuper || perms.manage_supervisors) && (
                  <button
                    type="button"
                    onClick={() => setTab('supervisors')}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-semibold cursor-pointer"
                  >
                    {labels.tabSupervisors}
                  </button>
                )}
              </div>
            </div>
          )}

          <AnalyticsCharts onStatsRefresh={() => loadOverviewAndNotifications(false)} />
        </div>
      )}

      {tab === 'courses' && (isSuper || perms.manage_courses) && <CoursesManager />}
      {tab === 'students' && (isSuper || perms.manage_students) && (
        <StudentsManager
          onOpenStudentChat={(stuId) => {
            setTargetChatStudentId(stuId);
            setTab('support');
          }}
        />
      )}
      {tab === 'payments' && (isSuper || perms.manage_payments) && <PaymentsManager />}
      {tab === 'certificates' && (isSuper || perms.manage_courses || perms.manage_students) && <CertificatesManager />}
      {tab === 'support' && (
        <SupportDeskManager
          onStatsChange={() => loadOverviewAndNotifications(false)}
          initialStudentId={targetChatStudentId}
          onConsumedInitialStudent={() => setTargetChatStudentId(null)}
          onOpenStaffChat={(staffId) => {
            setTargetChatStaffId(staffId);
            setTab('team');
          }}
        />
      )}
      {tab === 'team' && (
        <TeamWorkspaceManager
          onStatsChange={() => loadOverviewAndNotifications(false)}
          initialPeerId={targetChatStaffId}
          onConsumedInitialPeer={() => setTargetChatStaffId(null)}
        />
      )}
      {tab === 'supervisors' && (isSuper || perms.manage_supervisors) && (
        <SupervisorsManager
          onOpenStaffChat={(staffId) => {
            setTargetChatStaffId(staffId);
            setTab('team');
          }}
        />
      )}
      {tab === 'settings' && <SettingsManager />}
    </div>
  );
};
