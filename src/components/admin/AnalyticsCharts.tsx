import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Globe2, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/api.ts';

interface TrendPoint {
  date: string;
  label: string;
  newEnrollments: number;
  totalEnrollments: number;
  completedLessons: number;
  completionRate: number;
}

interface CourseMetric {
  id: number;
  title_ar: string;
  title_en: string;
  enrollments: number;
  completionRate: number;
}

interface CountryVisitMetric {
  country_code: string;
  country_name_ar: string;
  country_name_en: string;
  visits: number;
  uniqueVisitors: number;
}

interface RecentVisitItem {
  id: number;
  country_code: string;
  country_name_ar: string;
  country_name_en: string;
  path: string;
  created_at: string;
}

interface AnalyticsChartsProps {
  onStatsRefresh?: () => void;
}

export const AnalyticsCharts: React.FC<AnalyticsChartsProps> = ({ onStatsRefresh }) => {
  const { lang, theme, user, notify } = useApp();
  const [days, setDays] = useState<7 | 14 | 30>(14);
  const [series, setSeries] = useState<TrendPoint[]>([]);
  const [courseBreakdown, setCourseBreakdown] = useState<CourseMetric[]>([]);
  const [visitStats, setVisitStats] = useState<{ totalVisits: number; uniqueVisitors: number; todayVisits: number }>({
    totalVisits: 0,
    uniqueVisitors: 0,
    todayVisits: 0,
  });
  const [visitsByCountry, setVisitsByCountry] = useState<CountryVisitMetric[]>([]);
  const [recentVisits, setRecentVisits] = useState<RecentVisitItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmClearVisits, setConfirmClearVisits] = useState(false);
  const [clearingVisits, setClearingVisits] = useState(false);

  const canResetVisits = user?.role === 'super_admin' || Boolean(user?.permissions.manage_settings);

  const loadAnalytics = () => {
    setLoading(true);
    apiFetch<{
      series: TrendPoint[];
      courseBreakdown: CourseMetric[];
      visitStats?: { totalVisits: number; uniqueVisitors: number; todayVisits: number };
      visitsByCountry?: CountryVisitMetric[];
      recentVisits?: RecentVisitItem[];
    }>(`/api/admin/analytics?days=${days}`)
      .then((res) => {
        setSeries(res?.series || []);
        setCourseBreakdown(res?.courseBreakdown || []);
        if (res?.visitStats) setVisitStats(res.visitStats);
        setVisitsByCountry(res?.visitsByCountry || []);
        setRecentVisits(res?.recentVisits || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAnalytics();
  }, [days]);

  const handleClearVisits = async () => {
    setClearingVisits(true);
    try {
      await apiFetch('/api/admin/visits', { method: 'DELETE' });
      setVisitStats({ totalVisits: 0, uniqueVisitors: 0, todayVisits: 0 });
      setVisitsByCountry([]);
      setRecentVisits([]);
      setConfirmClearVisits(false);
      onStatsRefresh?.();
      notify(lang === 'ar' ? 'تم حذف سجل الزيارات وتصفير العداد ليبدأ من جديد' : 'Visits log cleared and reset to zero', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setClearingVisits(false);
    }
  };

  const isDark = theme === 'dark';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const axisColor = isDark ? '#94a3b8' : '#64748b';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#e2e8f0';

  const courseChartData = (courseBreakdown || []).map((c) => {
    const rawTitle = (lang === 'ar' ? c.title_ar : c.title_en) || '';
    const shortName = rawTitle.length > 18 ? `${rawTitle.slice(0, 18)}…` : rawTitle;
    return {
      name: shortName,
      fullTitle: rawTitle,
      enrollments: c.enrollments || 0,
      completionRate: c.completionRate || 0,
    };
  });

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Enrollment Trends & Completion Rate Over Time */}
      <div className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar'
                ? 'اتجاهات التسجيل ونسب الإتمام عبر الزمن'
                : 'Enrollment Trends & Completion Rate Over Time'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lang === 'ar'
                ? 'مقارنة تراكم الاشتراكات النشطة مع معدل إتمام الدروس (%)'
                : 'Cumulative active course enrollments paired with overall lesson completion rate (%)'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            {([7, 14, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                  days === d
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {d}{lang === 'ar' ? 'ي' : 'D'}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : (
          <div dir="ltr" className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="enrollFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  allowDecimals={false}
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[0, 100]}
                  unit="%"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="totalEnrollments"
                  name={lang === 'ar' ? 'إجمالي الاشتراكات' : 'Total Enrollments'}
                  stroke="#2563eb"
                  strokeWidth={2}
                  fill="url(#enrollFill)"
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="completionRate"
                  name={lang === 'ar' ? 'نسبة الإتمام (%)' : 'Completion Rate (%)'}
                  stroke="#059669"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#059669' }}
                  activeDot={{ r: 5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Per-Course Completion & Enrollment Breakdown */}
      <div className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'الأداء حسب كل دورة' : 'Completion & Enrollments by Course'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'ar'
              ? 'مقارنة عدد المشتركين بنسبة الإتمام الفعلية لكل دورة'
              : 'Enrollment count and average lesson completion percentage per course'}
          </p>
        </div>

        {loading ? (
          <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : (
          <div dir="ltr" className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={courseChartData} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: axisColor, fontSize: 10 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  allowDecimals={false}
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[0, 100]}
                  unit="%"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  yAxisId="left"
                  dataKey="enrollments"
                  name={lang === 'ar' ? 'المشتركون' : 'Enrollments'}
                  fill="#3b82f6"
                  radius={[6, 6, 0, 0]}
                  barSize={22}
                />
                <Bar
                  yAxisId="right"
                  dataKey="completionRate"
                  name={lang === 'ar' ? 'الإتمام (%)' : 'Completion (%)'}
                  fill="#10b981"
                  radius={[6, 6, 0, 0]}
                  barSize={22}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Website Visits & Country Origins */}
      <div className="xl:col-span-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Globe2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'زيارات الموقع وتوزيع الدول' : 'Website Visits & Visitor Countries'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {lang === 'ar'
                  ? 'عدد الزيارات والزوار الفريدين والدولة التي جاءت منها كل زيارة.'
                  : 'Total visits, unique visitors, and origin country distribution.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <div>
              <span className="text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'إجمالي الزيارات: ' : 'Total Visits: '}</span>
              <span className="font-bold text-slate-900 dark:text-white">{visitStats.totalVisits}</span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'الزوار الفريدون: ' : 'Unique Visitors: '}</span>
              <span className="font-bold text-blue-600 dark:text-blue-400">{visitStats.uniqueVisitors}</span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'زيارات اليوم: ' : 'Today: '}</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">{visitStats.todayVisits}</span>
            </div>
            {canResetVisits && visitStats.totalVisits > 0 && !confirmClearVisits && (
              <button
                type="button"
                onClick={() => setConfirmClearVisits(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'حذف سجل الزيارات' : 'Clear Visits Log'}</span>
              </button>
            )}
          </div>
        </div>

        {confirmClearVisits && (
          <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-rose-900 dark:text-rose-200">
              {lang === 'ar'
                ? 'هل تريد تصفير سجل الزيارات بالكامل؟ سيبدأ العد من جديد بدءاً من الزيارة القادمة.'
                : 'Reset all recorded visits to zero? Counting will restart from the next visit.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={clearingVisits}
                onClick={handleClearVisits}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-60"
              >
                {clearingVisits ? '...' : (lang === 'ar' ? 'تأكيد الحذف والبدء من جديد' : 'Confirm Reset')}
              </button>
              <button
                type="button"
                disabled={clearingVisits}
                onClick={() => setConfirmClearVisits(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="h-36 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : visitsByCountry.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
            {lang === 'ar' ? 'لم تُسجّل زيارات بعد.' : 'No visits recorded yet.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-3">
              {(visitsByCountry || []).map((row) => {
                const pct =
                  visitStats.totalVisits > 0
                    ? Math.max(1, Math.round((row.visits / visitStats.totalVisits) * 100))
                    : 0;
                const countryLabel = lang === 'ar' ? row.country_name_ar : row.country_name_en;
                return (
                  <div key={row.country_code} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                        <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                          {row.country_code}
                        </span>
                        <span>{countryLabel}</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400 tabular-nums">
                        <span className="font-bold text-slate-900 dark:text-white">{row.visits}</span>{' '}
                        {lang === 'ar' ? 'زيارة' : 'visits'} · {row.uniqueVisitors}{' '}
                        {lang === 'ar' ? 'زائر' : 'visitors'} ({pct}%)
                      </div>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-s border-slate-100 dark:border-slate-800 pt-4 lg:pt-0 lg:ps-5">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-3">
                {lang === 'ar' ? 'أحدث الزيارات المسجلة' : 'Latest Visits'}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-52 overflow-y-auto">
                {(recentVisits || []).map((v) => (
                  <div key={v.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {lang === 'ar' ? v.country_name_ar : v.country_name_en}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                        {v.path}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0" dir="ltr">
                      {v.created_at}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
