import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Lock,
  Gift,
  Clock,
  CheckCircle2,
  Search,
  BookOpen,
  UserCheck,
  Sparkles,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch } from '../lib/api.ts';
import type { Course, Track } from '../types.ts';

function formatCountdown(expiresAt: string | null, lang: 'ar' | 'en') {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return null;
  const days = Math.floor(diff / 86400_000);
  const hours = Math.floor((diff % 86400_000) / 3600_000);
  return lang === 'ar' ? `${days} يوم و ${hours} ساعة` : `${days}d ${hours}h`;
}

export const CoursesPage: React.FC = () => {
  const { lang, user, authLoading, route, navigate, notify } = useApp();
  const labels = t(lang);
  const ArrowIcon = lang === 'ar' ? ArrowLeft : ArrowRight;
  const isStaff = user?.role === 'super_admin' || user?.role === 'supervisor';

  const [tracks, setTracks] = useState<Track[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);

  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const [membershipFilter, setMembershipFilter] = useState<'all' | 'enrolled' | 'unsubscribed'>(() => {
    const m = initialParams.get('membership');
    if (m === 'enrolled' || m === 'unsubscribed') return m;
    return 'all';
  });
  const [scopeView, setScopeView] = useState<'all' | 'track' | 'other'>(() => {
    const s = initialParams.get('scope');
    if (s === 'other' || s === 'track') return s;
    return 'all';
  });
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(() => {
    const tr = Number(initialParams.get('track'));
    return !Number.isNaN(tr) && tr > 0 ? tr : null;
  });
  const [selectedYear, setSelectedYear] = useState<'all' | '1' | '2' | '3'>('all');
  const [filterType, setFilterType] = useState<'all' | 'free' | 'paid' | 'gift'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const queryPart = route.includes('?') ? route.split('?')[1] : window.location.search;
    const params = new URLSearchParams(queryPart);
    const m = params.get('membership');
    if (m === 'enrolled' || m === 'unsubscribed') {
      setMembershipFilter(m);
    } else if (!m) {
      setMembershipFilter('all');
    }
    const s = params.get('scope');
    if (s === 'other' || s === 'track') {
      setScopeView(s);
    }
    const tr = Number(params.get('track'));
    if (!Number.isNaN(tr) && tr > 0) {
      setSelectedTrackId(tr);
    }
  }, [route]);

  const loadCatalog = async () => {
    try {
      const data = await apiFetch<{ tracks: Track[]; courses: Course[] }>('/api/catalog');
      setTracks(data.tracks);
      setCourses(data.courses);
    } catch (err: any) {
      notify(err.message || 'Failed to load courses', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, [user?.id]);

  const handleEnrollFree = async (course: Course) => {
    if (!user) {
      navigate('/login?next=/courses');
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

  const matchesSearchAndPrice = (c: Course) => {
    if (membershipFilter === 'enrolled' && !c.is_enrolled) return false;
    if (membershipFilter === 'unsubscribed' && c.is_enrolled) return false;
    if (filterType === 'free' && !(c.is_free && c.pricing_mode !== 'gift')) return false;
    if (filterType === 'paid' && c.is_free) return false;
    if (filterType === 'gift' && c.pricing_mode !== 'gift' && c.pricing_mode !== 'discount') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = `${c.title_ar} ${c.title_en} ${c.description_ar} ${c.description_en} ${c.language_tag} ${c.instructor_name}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const safeCourses = courses || [];
  const enrolledTotal = safeCourses.filter((c) => c.is_enrolled).length;
  const unsubscribedTotal = safeCourses.filter((c) => !c.is_enrolled).length;

  const isOpenNoYearCourse = (c: Course) =>
    c.course_scope === 'general' || c.track_id === null || !c.target_year || c.target_year === 'all';

  const trackCoursesAll = safeCourses.filter((c) => !isOpenNoYearCourse(c));
  const trackCourses = trackCoursesAll.filter((c) => {
    if (selectedTrackId && c.track_id !== selectedTrackId) return false;
    if (isStaff && selectedYear !== 'all' && c.target_year && c.target_year !== 'all' && c.target_year !== selectedYear) {
      return false;
    }
    return matchesSearchAndPrice(c);
  });

  const otherCoursesAll = safeCourses.filter((c) => isOpenNoYearCourse(c));
  const otherCourses = otherCoursesAll.filter(matchesSearchAndPrice);

  const totalLessons = courses.reduce((sum, c) => sum + (c.lessons_count || 0), 0);

  const formatTargetYear = (year?: string) => {
    if (!year || year === 'all') return null;
    if (lang === 'ar') {
      return year === '1' ? 'الصف الأول' : year === '2' ? 'الصف الثاني' : 'الصف الثالث';
    }
    return `Year ${year}`;
  };

  const renderCourseCard = (course: Course) => {
    const title = lang === 'ar' ? course.title_ar : course.title_en;
    const desc = lang === 'ar' ? course.description_ar : course.description_en;
    const countdown = formatCountdown(course.promo_expires_at, lang);
    const effPrice = course.effective_price ?? course.price;
    const isGiftCourse = course.pricing_mode === 'gift';
    const isDiscountCourse = course.pricing_mode === 'discount' && course.price > effPrice;
    const isGeneralCourse = course.course_scope === 'general' || !course.track_id;
    const yearLabel = !isGeneralCourse ? formatTargetYear(course.target_year) : null;

    return (
      <div
        key={course.id}
        className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden transition-colors hover:border-slate-300 dark:hover:border-slate-700"
      >
        <div>
          <div className="relative aspect-[16/10] bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 overflow-hidden flex items-center justify-center">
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
          <div className="p-6 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="uppercase font-mono font-semibold text-blue-600 dark:text-blue-400">
                {course.language_tag}
              </span>
              {yearLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-700 dark:text-slate-300 font-medium">{yearLabel}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {course.lessons_count || 0} {labels.lessons}
              </span>
              <span aria-hidden="true">·</span>
              <span>{course.instructor_name}</span>
            </div>

            <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">{title}</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">{desc}</p>

            {countdown && (
              <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {labels.expiresIn}: {countdown}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="tabular-nums">
            {course.is_enrolled ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                {course.enrollment_type === 'gift' ? (lang === 'ar' ? 'هدية مفعّلة' : 'Gifted') : labels.enrolled}
              </span>
            ) : isGiftCourse ? (
              <span className="inline-flex items-center gap-1 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                <Gift className="w-4 h-4" />
                {labels.gift}
              </span>
            ) : course.is_free ? (
              <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">{labels.free}</span>
            ) : isDiscountCourse ? (
              <div className="flex items-baseline gap-2">
                <span className="text-base font-bold text-slate-900 dark:text-white">
                  {effPrice} {labels.egp}
                </span>
                <span className="text-xs line-through text-slate-400">
                  {course.price} {labels.egp}
                </span>
              </div>
            ) : (
              <span className="text-base font-bold text-slate-900 dark:text-white">
                {effPrice} {labels.egp}
              </span>
            )}
          </div>

          {course.is_enrolled ? (
            <button
              type="button"
              onClick={() => navigate(`/course/${course.id}`)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{labels.continueLearning}</span>
            </button>
          ) : course.pending_payment ? (
            <button
              type="button"
              onClick={() => navigate(`/course/${course.id}`)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{labels.pendingApproval}</span>
            </button>
          ) : course.is_free ? (
            <button
              type="button"
              onClick={() => handleEnrollFree(course)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{isGiftCourse ? labels.claimGift : labels.enrollFree}</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(`/course/${course.id}`)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? 'معاينة' : 'Preview'}
              </button>
              <button
                type="button"
                onClick={() => navigate(`/checkout/${course.id}`)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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

  if (authLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-6">
        <div className="h-24 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-72 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  /* Registered-Students Gate when not signed in */
  if (!user) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-12 text-center space-y-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <UserCheck className="w-7 h-7" />
          </div>

          <div className="space-y-3 max-w-xl mx-auto">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white [text-wrap:balance]">
              {lang === 'ar'
                ? 'صفحة الدورات مخصصة للطلبة المسجلين'
                : 'Courses Library Is Exclusively For Registered Students'}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
              {lang === 'ar'
                ? 'سجّل دخولك أو أنشئ حساب طالب جديد في ثوانٍ لتصفح جميع الدورات المرتبطة بالمسارات والسنوات الدراسية والدورات المستقلة والاشتراك بها.'
                : 'Sign in or create your student account in seconds to browse all track courses, academic year modules, and standalone courses.'}
            </p>
          </div>

          <div className="grid grid-cols-3 max-w-lg mx-auto border border-slate-200 dark:border-slate-800 rounded-2xl divide-x rtl:divide-x-reverse divide-slate-200 dark:divide-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="p-4">
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">{tracks.length}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'مسارات' : 'Tracks'}</div>
            </div>
            <div className="p-4">
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">{courses.length}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'دورة' : 'Courses'}</div>
            </div>
            <div className="p-4">
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">{totalLessons}+</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'درس عملي' : 'Lessons'}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/login?next=/courses')}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{labels.signIn}</span>
              <ArrowIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/register?next=/courses')}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{labels.register}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      {/* Dedicated Student Courses Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            {isStaff
              ? lang === 'ar'
                ? 'معاينة الدورات — حساب الإدارة'
                : 'Courses Library — Admin Preview'
              : lang === 'ar'
              ? `أهلاً بك يا ${user.full_name} · ${
                  user.education_system === 'baccalaureate' ? labels.baccalaureate : labels.thanawiya
                }${user.academic_year ? ` · الصف ${user.academic_year}` : ''}`
              : `Welcome, ${user.full_name} · ${
                  user.education_system === 'baccalaureate' ? labels.baccalaureate : labels.thanawiya
                }${user.academic_year ? ` · Year ${user.academic_year}` : ''}`}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            {labels.coursesHeading}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{labels.coursesSubheading}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!isStaff && user.academic_year && (
            <button
              type="button"
              onClick={() => {
                setScopeView('track');
                setSelectedYear(user.academic_year as '1' | '2' | '3');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-950/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'دورات سنتي الدراسية' : 'My School Year Courses'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(isStaff ? '/admin' : '/my-learning')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{isStaff ? labels.navAdmin : labels.navMyLearning}</span>
          </button>
        </div>
      </div>

      {/* Interactive Filter & Search Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        {/* Enrolled vs Unsubscribed Courses Tabs */}
        {!isStaff && (
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
            {(
              [
                ['all', lang === 'ar' ? `جميع الدورات (${courses.length})` : `All Courses (${courses.length})`],
                ['enrolled', lang === 'ar' ? `الدورات المشترك فيها (${enrolledTotal})` : `Enrolled (${enrolledTotal})`],
                ['unsubscribed', lang === 'ar' ? `دورات غير مشترك فيها (${unsubscribedTotal})` : `Not Enrolled (${unsubscribedTotal})`],
              ] as const
            ).map(([mKey, mLabel]) => (
              <button
                key={mKey}
                type="button"
                onClick={() => setMembershipFilter(mKey)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  membershipFilter === mKey
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {mLabel}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Scope Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
            {(
              [
                ['all', lang === 'ar' ? `الكل (${courses.length})` : `All (${courses.length})`],
                [
                  'track',
                  !isStaff && user?.academic_year
                    ? lang === 'ar'
                      ? `دورات سنتي (${trackCoursesAll.length})`
                      : `My Year (${trackCoursesAll.length})`
                    : lang === 'ar'
                      ? `ضمن المسار والسنة (${trackCoursesAll.length})`
                      : `Tracks & Years (${trackCoursesAll.length})`,
                ],
                [
                  'other',
                  lang === 'ar'
                    ? `دورات مفتوحة بدون سنين (${otherCoursesAll.length})`
                    : `Open Courses (${otherCoursesAll.length})`,
                ],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setScopeView(key)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  scopeView === key
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'ar' ? 'ابحث باسم الدورة أو اللغة...' : 'Search by course or language...'}
              className="w-full ps-10 pe-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          {scopeView !== 'other' && (
            <div className="flex flex-wrap items-center gap-3">
              {/* Track Filter */}
              <select
                value={selectedTrackId ?? ''}
                onChange={(e) => setSelectedTrackId(e.target.value ? Number(e.target.value) : null)}
                aria-label={labels.tracksHeading}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">{lang === 'ar' ? 'كل المسارات' : 'All Tracks'}</option>
                {tracks.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {lang === 'ar' ? tr.title_ar : tr.title_en}
                  </option>
                ))}
              </select>

              {/* Academic Year Filter (Staff only; students are locked to their academic year) */}
              {isStaff ? (
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
                  {(
                    [
                      ['all', lang === 'ar' ? 'كل السنوات' : 'All Years'],
                      ['1', lang === 'ar' ? 'الصف 1' : 'Year 1'],
                      ['2', lang === 'ar' ? 'الصف 2' : 'Year 2'],
                      ['3', lang === 'ar' ? 'الصف 3' : 'Year 3'],
                    ] as const
                  ).map(([yearKey, yearLabel]) => (
                    <button
                      key={yearKey}
                      type="button"
                      onClick={() => setSelectedYear(yearKey)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedYear === yearKey
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {yearLabel}
                    </button>
                  ))}
                </div>
              ) : (
                user?.academic_year && (
                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                    {lang === 'ar' ? `مخصص لسنتك: الصف ${user.academic_year}` : `Showing your year: Year ${user.academic_year}`}
                  </span>
                )
              )}
            </div>
          )}

          {/* Pricing Filter */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
            {(
              [
                ['all', labels.filterAll],
                ['free', labels.filterFree],
                ['paid', labels.filterPaid],
                ['gift', labels.filterGift],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterType(key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterType === key
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Section 1: Track & Academic Year Courses */}
      {scopeView !== 'other' && (
        <section className="space-y-5">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {!isStaff && user?.academic_year
                  ? lang === 'ar'
                    ? `دورات سنتي الدراسية (الصف ${user.academic_year})`
                    : `My School Year Courses (Year ${user.academic_year})`
                  : lang === 'ar'
                    ? 'دورات المسارات والسنوات الدراسية'
                    : 'Track & Academic Year Courses'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                {!isStaff && user?.academic_year
                  ? lang === 'ar'
                    ? 'تظهر لك هنا الدورات المخصصة لصفك الدراسي فقط.'
                    : 'Only courses assigned to your academic year are shown here.'
                  : lang === 'ar'
                    ? 'مناهج برمجية مرتبة حسب المسار التعليمي والصف الدراسي.'
                    : 'Structured programming courses organized by track and academic year.'}
              </p>
            </div>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {trackCourses.length} {lang === 'ar' ? 'دورة' : 'courses'}
            </span>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-80 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 animate-pulse" />
              ))}
            </div>
          ) : trackCourses.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-slate-500 dark:text-slate-400 space-y-3">
              <p className="text-sm">
                {lang === 'ar' ? 'لا توجد دورات ضمن سنتك مطابقة للتصفية الحالية.' : 'No year courses match the current filter.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedTrackId(null);
                  setSelectedYear('all');
                  setFilterType('all');
                  setSearchQuery('');
                }}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {lang === 'ar' ? 'إعادة ضبط الفلاتر' : 'Reset Filters'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {trackCourses.map((course) => renderCourseCard(course))}
            </div>
          )}
        </section>
      )}

      {/* Section 2: Open Courses Without Specific School Years */}
      {scopeView !== 'track' && (
        <section id="other-courses" className="space-y-5 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? 'دورات مفتوحة (بدون سنة دراسية محددة)'
                  : 'Open Courses (Not Tied to a School Year)'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                {lang === 'ar'
                  ? 'كورسات ومهارات برمجية عامة ليست مقيدة بصف دراسي معين، ومفتوحة لجميع الطلبة للدخول والاشتراك.'
                  : 'General courses without school-year restrictions, open for all students to browse and join.'}
              </p>
            </div>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {otherCourses.length} {lang === 'ar' ? 'دورة' : 'courses'}
            </span>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2].map((n) => (
                <div key={n} className="h-80 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 animate-pulse" />
              ))}
            </div>
          ) : otherCourses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-slate-500 dark:text-slate-400 space-y-2">
              <p className="text-sm">
                {otherCoursesAll.length === 0
                  ? lang === 'ar'
                    ? 'لا توجد دورات مستقلة (خارج المسار والسنة) مضافة حالياً.'
                    : 'No standalone courses outside tracks & years added yet.'
                  : lang === 'ar'
                  ? 'لا توجد دورات أخرى مطابقة لتصفية البحث أو السعر.'
                  : 'No other courses match the current search or price filter.'}
              </p>
              {otherCoursesAll.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterType('all');
                    setSearchQuery('');
                  }}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {lang === 'ar' ? 'عرض جميع الدورات الأخرى' : 'Show All Other Courses'}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {otherCourses.map((course) => renderCourseCard(course))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
