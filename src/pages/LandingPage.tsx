import React, { useEffect, useState } from 'react';
import { ArrowRight, ArrowLeft, Code2, BookOpen, Lock } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch } from '../lib/api.ts';
import type { Course, Track } from '../types.ts';
import { CodePlayground } from '../components/CodePlayground.tsx';

export const LandingPage: React.FC = () => {
  const { lang, user, platformSettings, navigate, notify } = useApp();
  const labels = t(lang);
  const ArrowIcon = lang === 'ar' ? ArrowLeft : ArrowRight;
  const brandName = lang === 'ar' ? platformSettings.platform_name_ar : platformSettings.platform_name_en;

  const [tracks, setTracks] = useState<Track[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadCatalog = async () => {
      try {
        const data = await apiFetch<{ tracks: Track[]; courses: Course[] }>('/api/catalog');
        setTracks(data.tracks);
        setCourses(data.courses);
      } catch (err: any) {
        notify(err.message || 'Failed to load catalog', 'error');
      } finally {
        setLoading(false);
      }
    };
    loadCatalog();
  }, [user?.id]);

  const safeCourses = courses || [];
  const trackCoursesAll = safeCourses.filter((c) => c.course_scope !== 'general' && c.track_id !== null);
  const otherCoursesAll = safeCourses.filter((c) => c.course_scope === 'general' || c.track_id === null);
  const totalLessons = safeCourses.reduce((sum, c) => sum + (c.lessons_count || 0), 0);

  return (
    <div className="min-h-screen">
      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-12 lg:pt-16 lg:pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-xs font-semibold tracking-wide text-blue-600 dark:text-blue-400">
              {lang === 'ar' ? `منصة ${brandName} التعليمية · ثانوي عام وبكالوريا` : `${brandName} Academy · High School & Baccalaureate`}
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              {labels.heroTitle}
            </h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              {labels.heroSubtitle}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/courses')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                <span>
                  {user
                    ? lang === 'ar'
                      ? 'صفحة الدورات الكاملة'
                      : 'Browse Courses Library'
                    : lang === 'ar'
                    ? 'استكشف الدورات (للطلبة)'
                    : 'Student Courses Portal'}
                </span>
                <ArrowIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/playground')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Code2 className="w-4 h-4" />
                <span>{labels.heroCtaPlayground}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-72 sm:h-96 lg:h-full min-h-[340px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900">
              <img
                src="/src/assets/images/hero_codepack_workspace_1797097249044.jpg"
                alt={`${brandName} Workspace`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column KPI Strip */}
        <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x rtl:lg:divide-x-reverse divide-slate-200 dark:divide-slate-800">
          <div className="p-6">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              {tracks.length || 3}
            </div>
            <div className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">{labels.kpiTracks}</div>
          </div>
          <div className="p-6">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              {totalLessons || 10}+
            </div>
            <div className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">{labels.kpiLessons}</div>
          </div>
          <div className="p-6">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              JS · PY · HTML · CSS · C++
            </div>
            <div className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">{labels.kpiEditor}</div>
          </div>
          <div className="p-6">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              100%
            </div>
            <div className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">{labels.kpiSystems}</div>
          </div>
        </div>
      </section>

      {/* Learning Tracks Overview */}
      <section id="tracks" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">{labels.tracksHeading}</h2>
            <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-400">{labels.tracksSubheading}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/courses?scope=other')}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
            >
              {lang === 'ar'
                ? `دورات أخرى (خارج المسار والسنة) (${otherCoursesAll.length})`
                : `Other Courses (${otherCoursesAll.length})`}
            </button>
            <button
              type="button"
              onClick={() => navigate('/courses')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{lang === 'ar' ? 'فتح صفحة الدورات' : 'Open Courses Page'}</span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {tracks.map((track, idx) => {
              const title = lang === 'ar' ? track.title_ar : track.title_en;
              const desc = lang === 'ar' ? track.description_ar : track.description_en;
              const trackCount = trackCoursesAll.filter((c) => c.track_id === track.id).length;

              return (
                <div
                  key={track.id}
                  onClick={() => navigate(`/courses?track=${track.id}`)}
                  className="group rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 overflow-hidden bg-white dark:bg-slate-900 transition-colors cursor-pointer"
                >
                  <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <img
                      src={track.image_url || '/src/assets/images/track_web_dev_1797097248923.jpg'}
                      alt={title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  </div>
                  <div className="p-6 space-y-2.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {`0${idx + 1}`} · {trackCount} {lang === 'ar' ? 'دورات' : 'courses'}
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">{title}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">{desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Locked Sample Courses Preview for Unregistered Visitors */}
      {!user && courses.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-slate-200 dark:border-slate-800 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'بعض الدورات المتاحة على المنصة' : 'Featured Courses Preview'}
              </h2>
              <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-400">
                {lang === 'ar'
                  ? 'هذه معاينة للدورات المتاحة — يرجى تسجيل الدخول أو إنشاء حساب للدخول إلى الدروس.'
                  : 'Preview available courses — sign in or register to unlock and enter lessons.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'سجّل للدخول إلى الدورات' : 'Sign In to Enter'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {courses.slice(0, 4).map((course) => {
              const title = lang === 'ar' ? course.title_ar : course.title_en;
              const desc = lang === 'ar' ? course.description_ar : course.description_en;
              return (
                <div
                  key={course.id}
                  onClick={() => navigate('/login')}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-blue-500/60 transition-colors cursor-pointer"
                >
                  <div>
                    <div className="relative aspect-[16/10] bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center">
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
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className="uppercase font-mono font-semibold text-blue-600 dark:text-blue-400">
                          {course.language_tag}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {course.lessons_count || 0} {labels.lessons}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                        {desc}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                      <Lock className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'مقفولة للزوار' : 'Locked for guests'}
                    </span>
                    <span className="text-blue-600 dark:text-blue-400">
                      {labels.signIn}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Interactive Playground Section */}
      <section id="playground" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-slate-200 dark:border-slate-800">
        <div className="mb-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">{labels.codePlayground}</h2>
          <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-slate-400">
            {lang === 'ar'
              ? 'اكتب وجرّب أكواد JavaScript و Python و HTML و CSS و C++ مباشرة في المتصفح.'
              : 'Write and execute JavaScript, Python, HTML, CSS, and C++ directly inside the browser.'}
          </p>
        </div>

        <CodePlayground
          allowLanguageSwitch
          language="javascript"
          initialCode={`// ${platformSettings.platform_name_en} Interactive Playground\nconst student = "${platformSettings.platform_name_en} Learner";\nconst scores = [92, 88, 96];\nconst avg = scores.reduce((a, b) => a + b, 0) / scores.length;\n\nconsole.log("Welcome,", student);\nconsole.log("Average Score:", avg.toFixed(1) + "%");`}
          heightClass="h-80"
        />
      </section>
    </div>
  );
};
