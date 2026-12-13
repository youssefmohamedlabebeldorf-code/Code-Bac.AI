import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Gift,
  Headset,
  Lock,
  Play,
  Search,
  Settings,
  ArrowLeft,
  ArrowRight,
  Compass,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch } from '../lib/api.ts';
import { subscribeWsEvent } from '../lib/ws.ts';
import type { Course, StudentNotification, Track } from '../types.ts';

export const StudentHomePage: React.FC = () => {
  const { lang, user, authLoading, platformSettings, navigate, notify } = useApp();
  const labels = t(lang);
  const ArrowIcon = lang === 'ar' ? ArrowLeft : ArrowRight;
  const brandName = lang === 'ar' ? platformSettings.platform_name_ar : platformSettings.platform_name_en;

  const [tracks, setTracks] = useState<Track[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [notifications, setNotifications] = useState<StudentNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState<'both' | 'enrolled' | 'available' | 'open'>('both');
  const [searchQuery, setSearchQuery] = useState('');

  const loadNotifications = useCallback(async () => {
    if (!user || user.role !== 'student') return;
    try {
      const res = await apiFetch<{ notifications: StudentNotification[] }>('/api/student/notifications');
      setNotifications(res.notifications || []);
    } catch {
      // ignore
    }
  }, [user?.id, user?.role]);

  const loadCatalog = async () => {
    try {
      const data = await apiFetch<{ tracks: Track[]; courses: Course[] }>('/api/catalog');
      setTracks(data.tracks || []);
      setCourses(data.courses || []);
    } catch (err: any) {
      notify(err.message || 'Failed to load courses', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/login');
      return;
    }
    if (user) {
      loadCatalog();
      loadNotifications();
    }
  }, [user?.id, authLoading, loadNotifications]);

  useEffect(() => {
    if (!user || user.role !== 'student') return;
    const onSync = () => loadNotifications();
    window.addEventListener('student-notifications-sync', onSync);
    const unsub = subscribeWsEvent((ev) => {
      if (
        ev.type === 'student:notification' ||
        ev.type === 'student:notifications_updated' ||
        ev.type === 'ws:reconnected'
      ) {
        loadNotifications();
      }
    });
    return () => {
      window.removeEventListener('student-notifications-sync', onSync);
      unsub();
    };
  }, [user?.id, user?.role, loadNotifications]);

  const handleMarkRead = async (id: number) => {
    try {
      await apiFetch(`/api/student/notifications/${id}/read`, { method: 'POST' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      window.dispatchEvent(new Event('student-notifications-sync'));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/student/notifications/mark-all-read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      window.dispatchEvent(new Event('student-notifications-sync'));
    } catch {
      // ignore
    }
  };

  const handleEnrollFree = async (course: Course) => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await apiFetch(`/api/courses/${course.id}/enroll-free`, { method: 'POST' });
      notify(lang === 'ar' ? 'تم اشتراكك في الدورة بنجاح!' : 'Enrolled in course successfully!', 'success');
      navigate(`/course/${course.id}`);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const trackNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const tr of tracks) {
      map.set(tr.id, lang === 'ar' ? tr.title_ar : tr.title_en);
    }
    return map;
  }, [tracks, lang]);

  const matchesSearch = (c: Course) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const hay = `${c.title_ar} ${c.title_en} ${c.description_ar} ${c.description_en} ${c.language_tag} ${c.instructor_name}`.toLowerCase();
    return hay.includes(q);
  };

  const isOpenNoYearCourse = (c: Course) =>
    c.course_scope === 'general' || c.track_id === null || !c.target_year || c.target_year === 'all';

  const safeCourses = courses || [];
  const safeNotifications = notifications || [];

  const enrolledAll = safeCourses.filter((c) => c.is_enrolled);
  const yearAvailableAll = safeCourses.filter((c) => !c.is_enrolled && !isOpenNoYearCourse(c));
  const openCoursesAll = safeCourses.filter((c) => isOpenNoYearCourse(c));
  const openAvailableAll = safeCourses.filter((c) => !c.is_enrolled && isOpenNoYearCourse(c));

  const enrolledCourses = enrolledAll.filter(matchesSearch);
  const yearAvailableCourses = yearAvailableAll.filter(matchesSearch);
  const openCourses = openCoursesAll.filter(matchesSearch);
  const unreadNotifications = safeNotifications.filter((n) => !n.is_read);

  if (authLoading || !user) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-6">
        <div className="h-32 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const renderEnrolledCard = (course: Course) => {
    const title = lang === 'ar' ? course.title_ar : course.title_en;
    const total = course.lessons_count || 0;
    const comp = course.completed_lessons || 0;
    const pct = total > 0 ? Math.round((comp / total) * 100) : 0;
    const trackName = course.track_id ? trackNameMap.get(course.track_id) : null;

    return (
      <div
        key={course.id}
        className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-blue-500/60 transition-colors"
      >
        <div>
          <div className="relative aspect-[16/9] bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 overflow-hidden flex items-center justify-center">
            <BookOpen className="w-8 h-8 text-slate-400/50 absolute" aria-hidden="true" />
            <img
              src={course.image_url || '/src/assets/images/track_web_dev_1797097248923.jpg'}
              alt={title}
              referrerPolicy="no-referrer"
              className="relative z-10 w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
          <div className="p-5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="uppercase font-mono font-semibold text-blue-600 dark:text-blue-400">
                {course.language_tag}
              </span>
              {trackName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{trackName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {comp}/{total} {labels.lessons}
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
              {title}
            </h3>
          </div>
        </div>

        <div className="px-5 pb-5 pt-2 space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1.5 tabular-nums">
              <span>{lang === 'ar' ? 'نسبة الإنجاز' : 'Progress'}</span>
              <span className="font-bold text-slate-900 dark:text-white">{pct}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-blue-600 transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate(`/course/${course.id}`)}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{labels.continueLearning}</span>
          </button>
        </div>
      </div>
    );
  };

  const renderAvailableCard = (course: Course) => {
    const title = lang === 'ar' ? course.title_ar : course.title_en;
    const desc = lang === 'ar' ? course.description_ar : course.description_en;
    const effPrice = course.effective_price ?? course.price;
    const isGiftCourse = course.pricing_mode === 'gift';
    const isDiscountCourse = course.pricing_mode === 'discount' && course.price > effPrice;
    const trackName = course.track_id ? trackNameMap.get(course.track_id) : null;

    return (
      <div
        key={course.id}
        className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
      >
        <div>
          <div className="relative aspect-[16/9] bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 overflow-hidden flex items-center justify-center">
            <BookOpen className="w-8 h-8 text-slate-400/50 absolute" aria-hidden="true" />
            <img
              src={course.image_url || '/src/assets/images/track_web_dev_1797097248923.jpg'}
              alt={title}
              referrerPolicy="no-referrer"
              className="relative z-10 w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
          <div className="p-5 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="uppercase font-mono font-semibold text-blue-600 dark:text-blue-400">
                {course.language_tag}
              </span>
              {trackName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{trackName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {course.lessons_count || 0} {labels.lessons}
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
              {title}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
              {desc}
            </p>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="tabular-nums">
            {isGiftCourse ? (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                <Gift className="w-3.5 h-3.5" />
                {labels.gift}
              </span>
            ) : course.is_free ? (
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">{labels.free}</span>
            ) : isDiscountCourse ? (
              <div className="flex items-baseline gap-1.5">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {effPrice} {labels.egp}
                </span>
                <span className="text-[11px] line-through text-slate-400">
                  {course.price} {labels.egp}
                </span>
              </div>
            ) : (
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {effPrice} {labels.egp}
              </span>
            )}
          </div>

          {course.pending_payment ? (
            <button
              type="button"
              onClick={() => navigate(`/course/${course.id}`)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{labels.pendingApproval}</span>
            </button>
          ) : course.is_free ? (
            <button
              type="button"
              onClick={() => handleEnrollFree(course)}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {isGiftCourse ? labels.claimGift : labels.enrollFree}
            </button>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => navigate(`/course/${course.id}`)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {lang === 'ar' ? 'معاينة' : 'Preview'}
              </button>
              <button
                type="button"
                onClick={() => navigate(`/checkout/${course.id}`)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{labels.buyCourse}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Clean Welcome & Student Quick Actions Header */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            {brandName} ·{' '}
            {user.education_system === 'baccalaureate' ? labels.baccalaureate : labels.thanawiya}
            {user.academic_year
              ? ` · ${lang === 'ar' ? `الصف ${user.academic_year}` : `Year ${user.academic_year}`}`
              : ''}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white [text-wrap:balance]">
            {lang === 'ar' ? `أهلاً بك، ${user.full_name}` : `Welcome back, ${user.full_name}`}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            {lang === 'ar'
              ? 'تابع دوراتك المشترك بها، واستكشف الدورات الجديدة التي لم تشترك فيها بعد، أو انتقل إلى الإعدادات والدعم بضغطة واحدة.'
              : 'Continue your enrolled courses, discover new courses you have not joined yet, or open Settings and Support in one click.'}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/courses')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Compass className="w-4 h-4" />
            <span>{lang === 'ar' ? 'تصفح كل الدورات' : 'All Courses'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/playground')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Code2 className="w-4 h-4" />
            <span>{labels.navPlayground}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/my-learning?tab=support')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Headset className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>{lang === 'ar' ? 'الدعم الفني' : 'Support'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
            <span>{lang === 'ar' ? 'الإعدادات' : 'Settings'}</span>
          </button>
        </div>
      </section>

      {/* Unread Admin Notifications Alert */}
      {unreadNotifications.length > 0 && (
        <section className="rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm sm:text-base font-bold text-blue-950 dark:text-blue-100 flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>
                {lang === 'ar'
                  ? `لديك ${unreadNotifications.length} إشعار جديد من الإدارة`
                  : `You have ${unreadNotifications.length} new notification(s)`}
              </span>
            </h2>
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark All Read'}</span>
            </button>
          </div>
          <div className="space-y-2.5">
            {unreadNotifications.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-blue-200/70 dark:border-blue-900/60 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{item.title}</div>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {item.body}
                  </p>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    {lang === 'ar' ? 'المرسل:' : 'From:'} {item.sender_name || brandName} ·{' '}
                    {item.created_at?.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleMarkRead(item.id)}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-xs font-semibold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تمت القراءة' : 'Mark Read'}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Clean Switcher & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveView('both')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'both'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lang === 'ar' ? 'عرض الكل' : 'Show All'}
          </button>
          <button
            type="button"
            onClick={() => setActiveView('enrolled')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              activeView === 'enrolled'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              {lang === 'ar' ? `دورات مشترك فيها (${enrolledAll.length})` : `Enrolled (${enrolledAll.length})`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('available')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              activeView === 'available'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-600" />
            <span>
              {lang === 'ar'
                ? `دورات سنتي غير المشترك بها (${yearAvailableAll.length})`
                : `My Year (${yearAvailableAll.length})`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('open')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              activeView === 'open'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>
              {lang === 'ar'
                ? `دورات مفتوحة بدون سنين (${openCoursesAll.length})`
                : `Open Courses (${openCoursesAll.length})`}
            </span>
          </button>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={lang === 'ar' ? 'ابحث في الدورات...' : 'Search courses...'}
            className="w-full ps-10 pe-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Section 1: Enrolled Courses */}
      {(activeView === 'both' || activeView === 'enrolled') && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'الدورات المشترك فيها' : 'Courses You Are Enrolled In'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {lang === 'ar'
                  ? 'أكمل التعلم من آخر درس وصلت إليه.'
                  : 'Resume directly from where you left off.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/my-learning')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{lang === 'ar' ? 'الشهادات وسجل الدفع' : 'Certificates & Payments'}</span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
              ))}
            </div>
          ) : enrolledCourses.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {enrolledAll.length === 0
                  ? lang === 'ar'
                    ? 'لم تشترك في أي دورة حتى الآن. اختر دورة من القسم بالأسفل للبدء!'
                    : 'You are not enrolled in any courses yet. Pick a course below to start!'
                  : lang === 'ar'
                    ? 'لا توجد دورات مشترك فيها مطابقة للبحث.'
                    : 'No enrolled courses match your search.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {enrolledCourses.map(renderEnrolledCard)}
            </div>
          )}
        </section>
      )}

      {/* Section 2: Unsubscribed Courses For Student's Academic Year Only */}
      {(activeView === 'both' || activeView === 'available') && (
        <section className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? `دورات سنتك الدراسية غير المشترك بها (${user.academic_year ? `الصف ${user.academic_year}` : ''})`
                  : `Your Academic Year Courses Not Joined Yet`}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {lang === 'ar'
                  ? 'تظهر لك هنا الدورات المخصصة لسنتك الدراسية فقط لتبدأ بها بسهولة.'
                  : 'Showing only courses tailored to your school year.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/courses?scope=track&membership=unsubscribed')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{lang === 'ar' ? 'عرض كل دورات سنتي' : 'View My Year Courses'}</span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
              ))}
            </div>
          ) : yearAvailableCourses.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {yearAvailableAll.length === 0
                  ? lang === 'ar'
                    ? 'أنت مشترك بالفعل في جميع دورات سنتك الدراسية المتاحة حالياً.'
                    : 'You are enrolled in all courses for your academic year.'
                  : lang === 'ar'
                    ? 'لا توجد دورات مطابقة للبحث في سنتك الدراسية.'
                    : 'No year courses match your search.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {yearAvailableCourses.map(renderAvailableCard)}
            </div>
          )}
        </section>
      )}

      {/* Section 3: Separate Place for Open Courses Without Specific School Years */}
      {(activeView === 'both' || activeView === 'open') && (
        <section className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? 'دورات مفتوحة للجميع (بدون سنة دراسية)'
                  : 'Open Courses (Not Tied to Any School Year)'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {lang === 'ar'
                  ? `دورات عامة مفتوحة بدون قيود سنين دراسية (${openAvailableAll.length} غير مشترك بها).`
                  : `General courses without school-year restrictions (${openAvailableAll.length} not joined yet).`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/courses?scope=other')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{lang === 'ar' ? 'فتح قسم الدورات المفتوحة' : 'Open Courses Section'}</span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
              ))}
            </div>
          ) : openCourses.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'لا توجد دورات مفتوحة (بدون سنة دراسية) مضافة حالياً.'
                  : 'No open non-year courses added yet.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {openCourses.map((c) => (c.is_enrolled ? renderEnrolledCard(c) : renderAvailableCard(c)))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
