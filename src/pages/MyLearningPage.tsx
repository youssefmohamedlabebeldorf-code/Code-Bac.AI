import React, { useEffect, useState } from 'react';
import {
  Play,
  Gift,
  Clock,
  CheckCircle2,
  XCircle,
  Award,
  UserCog,
  KeyRound,
  Trash2,
  BookOpen,
  Headset,
  Globe,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import { subscribeWsEvent } from '../lib/ws.ts';
import type {
  AcademicYear,
  CertificateRecord,
  Course,
  EducationSystem,
  PaymentRequest,
  SupportThread,
  UserProfile,
} from '../types.ts';
import { CertificateModal } from '../components/CertificateModal.tsx';
import { StudentSupportChat } from '../components/StudentSupportChat.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';

interface MyLearningPageProps {
  initialSection?: 'learning' | 'support' | 'account';
}

export const MyLearningPage: React.FC<MyLearningPageProps> = ({ initialSection }) => {
  const { lang, toggleLang, user, setAuthSession, route, navigate, notify } = useApp();
  const labels = t(lang);

  const [activeSection, setActiveSection] = useState<'learning' | 'support' | 'account'>(() => {
    if (initialSection) return initialSection;
    const p = new URLSearchParams(window.location.search).get('tab');
    if (p === 'support' || p === 'account') return p;
    return 'learning';
  });
  const [unreadSupport, setUnreadSupport] = useState(0);
  const [courses, setCourses] = useState<Course[]>([]);
  const [payments, setPayments] = useState<PaymentRequest[]>([]);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [activeCert, setActiveCert] = useState<CertificateRecord | null>(null);
  const [loading, setLoading] = useState(true);

  // Student Profile Edit State
  const [profName, setProfName] = useState('');
  const [profUsername, setProfUsername] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profEmail, setProfEmail] = useState('');
  const [profGuardianPhone, setProfGuardianPhone] = useState('');
  const [profBirthDate, setProfBirthDate] = useState('2009-06-15');
  const [profEduSys, setProfEduSys] = useState<EducationSystem>('thanawiya');
  const [profAcadYear, setProfAcadYear] = useState<AcademicYear>('1');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change Password State
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  // Delete Account State (15-day retention)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const syncProfileForm = (u: UserProfile) => {
    setProfName(u.full_name || '');
    setProfUsername(u.username || '');
    setProfPhone(u.phone || '');
    setProfEmail(u.email && !u.email.endsWith('@phone.local') ? u.email : '');
    setProfGuardianPhone(u.guardian_phone || '');
    setProfBirthDate(u.birth_date || '2009-06-15');
    setProfEduSys(u.education_system || 'thanawiya');
    setProfAcadYear(u.academic_year || '1');
  };

  const loadData = async () => {
    try {
      const [cat, pay, certRes] = await Promise.all([
        apiFetch<{ courses: Course[] }>('/api/catalog'),
        apiFetch<{ payments: PaymentRequest[] }>('/api/student/payments'),
        apiFetch<{ certificates: CertificateRecord[] }>('/api/student/certificates'),
      ]);
      setCourses(cat.courses);
      setPayments(pay.payments);
      setCertificates(certRes.certificates);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }
    syncProfileForm(user);
    loadData();
  }, [user?.id]);

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
      return;
    }
    const queryPart = route.includes('?') ? route.split('?')[1] : window.location.search;
    const tabParam = new URLSearchParams(queryPart).get('tab');
    if (tabParam === 'support' || tabParam === 'account' || tabParam === 'learning') {
      setActiveSection(tabParam);
    }
  }, [route, initialSection]);

  useEffect(() => {
    if (!user || user.role !== 'student') return;
    apiFetch<{ thread: SupportThread | null }>('/api/student/support?peek=1')
      .then((res) => setUnreadSupport(res.thread?.unread_for_student || 0))
      .catch(() => {});
    return subscribeWsEvent((ev) => {
      if (ev.type === 'support:message' && ev.thread?.student_id === user.id) {
        if (activeSection === 'support') {
          setUnreadSupport(0);
        } else if (ev.message?.sender_role !== 'student') {
          setUnreadSupport(ev.thread.unread_for_student ?? 1);
        }
      }
      if (ev.type === 'support:thread_updated' && ev.thread?.student_id === user.id && activeSection !== 'support') {
        setUnreadSupport(ev.thread.unread_for_student || 0);
      }
    });
  }, [user?.id, activeSection]);

  const handleOpenCourseCertificate = async (courseId: number) => {
    try {
      const res = await apiFetch<{ certificate: CertificateRecord }>(`/api/courses/${courseId}/certificate`, {
        method: 'POST',
      });
      setActiveCert(res.certificate);
      setCertificates((prev) =>
        prev.some((c) => c.id === res.certificate.id) ? prev : [res.certificate, ...prev]
      );
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/student/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: profName,
          username: profUsername,
          phone: profPhone,
          email: profEmail,
          guardian_phone: profGuardianPhone,
          birth_date: profBirthDate,
          education_system: profEduSys,
          academic_year: profAcadYear,
        }),
      });
      setAuthSession(res.user);
      syncProfileForm(res.user);
      notify(lang === 'ar' ? 'تم تحديث بياناتك الشخصية بنجاح' : 'Profile updated successfully', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd.length < 4) {
      notify(lang === 'ar' ? 'كلمة المرور يجب أن تكون 4 أحرف على الأقل' : 'Password must be at least 4 characters', 'error');
      return;
    }
    if (newPwd !== confirmPwd) {
      notify(lang === 'ar' ? 'كلمتا المرور غير متطابقتين' : 'Passwords do not match', 'error');
      return;
    }
    setSavingPwd(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPwd, new_password: newPwd }),
      });
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      notify(lang === 'ar' ? 'تم تحديث كلمة المرور بنجاح' : 'Password updated successfully', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeletingAccount(true);
    try {
      await apiFetch('/api/student/account/delete', {
        method: 'POST',
        body: JSON.stringify({ password: deletePassword }),
      });
      setAuthToken(null);
      setAuthSession(null, null);
      notify(
        lang === 'ar'
          ? 'تم حذف حسابك. يمكنك استعادته عبر الدعم الفني خلال 15 يوماً قبل الحذف النهائي.'
          : 'Your account has been deleted. Support can restore it within 15 days before permanent deletion.',
        'info'
      );
      navigate('/');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setDeletingAccount(false);
    }
  };

  const myCourses = courses.filter((c) => c.is_enrolled);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">{labels.navMyLearning}</h1>
          {user && (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {user.full_name} ·{' '}
              {user.education_system === 'baccalaureate' ? labels.baccalaureate : labels.thanawiya}
              {user.academic_year ? ` · ${lang === 'ar' ? `السنة ${user.academic_year}` : `Year ${user.academic_year}`}` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveSection('learning')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeSection === 'learning'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'دوراتي وشهاداتي' : 'Courses & Certificates'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSection('support');
                setUnreadSupport(0);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeSection === 'support'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Headset className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>{lang === 'ar' ? 'تواصل مع الدعم' : 'Support Chat'}</span>
              {unreadSupport > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                  {unreadSupport}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('account')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeSection === 'account'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <UserCog className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'الإعدادات والحساب' : 'Settings & Account'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/courses')}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer whitespace-nowrap shrink-0"
          >
            {labels.heroCtaStart}
          </button>
        </div>
      </div>

      {activeSection === 'support' ? (
        <StudentSupportChat onUnreadChange={setUnreadSupport} />
      ) : activeSection === 'account' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Edit Student Profile Data */}
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5"
          >
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <UserCog className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'تعديل البيانات الشخصية' : 'Edit Personal Details'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'يمكنك تحديث اسمك ورقم هاتفك وبريدك (Gmail) ونظامك الدراسي.'
                    : 'Update your full name, phone number, email/Gmail, and academic details.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {labels.fullName}
                </label>
                <input
                  type="text"
                  required
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {labels.username}
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  dir="ltr"
                  value={profUsername}
                  onChange={(e) => setProfUsername(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {labels.studentPhone}
                </label>
                <input
                  type="tel"
                  required
                  dir="ltr"
                  value={profPhone}
                  onChange={(e) => setProfPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {lang === 'ar' ? 'البريد الإلكتروني / Gmail' : 'Email / Gmail'}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={profEmail}
                  onChange={(e) => setProfEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {labels.guardianPhone}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={profGuardianPhone}
                  onChange={(e) => setProfGuardianPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {labels.birthDate}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={profBirthDate}
                  onChange={(e) => setProfBirthDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {labels.educationSystem}
                </label>
                <select
                  value={profEduSys}
                  onChange={(e) => setProfEduSys(e.target.value as EducationSystem)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                >
                  <option value="thanawiya">{labels.thanawiya}</option>
                  <option value="baccalaureate">{labels.baccalaureate}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {labels.academicYear}
                </label>
                <select
                  value={profAcadYear}
                  onChange={(e) => setProfAcadYear(e.target.value as AcademicYear)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                >
                  <option value="1">{labels.year1}</option>
                  <option value="2">{labels.year2}</option>
                  <option value="3">{labels.year3}</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              {savingProfile ? '...' : lang === 'ar' ? 'حفظ التغييرات' : 'Save Changes'}
            </button>
          </form>

          <div className="lg:col-span-5 space-y-6">
            {/* Appearance & Language Settings */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
                {lang === 'ar' ? 'تفضيلات المظهر واللغة' : 'Appearance & Language'}
              </h2>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {lang === 'ar' ? 'وضع العرض (ليلي / شمسي)' : 'Display Theme'}
                </span>
                <ThemeToggle showLabel />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {lang === 'ar' ? 'لغة المنصة' : 'Interface Language'}
                </span>
                <button
                  type="button"
                  onClick={toggleLang}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
                </button>
              </div>
            </div>

            {/* Change Password Form */}
            <form
              onSubmit={handleChangePassword}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'تغيير كلمة المرور' : 'Change Password'}
                </h2>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}
                </label>
                <input
                  type="password"
                  required
                  dir="ltr"
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  dir="ltr"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  dir="ltr"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingPwd}
                className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
              >
                {savingPwd ? '...' : lang === 'ar' ? 'تحديث كلمة المرور' : 'Update Password'}
              </button>
            </form>

            {/* Delete Account (15-Day Retention Policy) */}
            {user?.role === 'student' && (
              <div className="rounded-2xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/20 p-6 space-y-3">
                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <h2 className="text-base font-bold">
                    {lang === 'ar' ? 'حذف الحساب' : 'Delete Account'}
                  </h2>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {lang === 'ar'
                    ? 'عند حذف حسابك يتم الاحتفاظ به لمدة 15 يوماً فقط يمكنك خلالها التواصل مع الدعم الفني لاستعادته. لن تتمكن من تسجيل الدخول أو إنشاء حساب جديد بنفس رقم الهاتف أو البريد خلال الـ 15 يوماً، وبعد انتهائها يُحذف الحساب نهائياً.'
                    : 'Deleted accounts are retained for 15 days. Contact Support to restore it during this window. You cannot sign in or re-register with the same phone/email for 15 days, after which the account is permanently removed.'}
                </p>

                {!deleteConfirmOpen ? (
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmOpen(true)}
                    className="px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-xs font-semibold cursor-pointer"
                  >
                    {lang === 'ar' ? 'حذف حسابي' : 'Delete My Account'}
                  </button>
                ) : (
                  <form onSubmit={handleDeleteAccount} className="space-y-3 pt-2 border-t border-rose-200/70 dark:border-rose-800/60">
                    <div>
                      <label className="block text-xs font-semibold text-rose-800 dark:text-rose-300 mb-1">
                        {lang === 'ar' ? 'أدخل كلمة المرور لتأكيد الحذف:' : 'Enter your password to confirm deletion:'}
                      </label>
                      <input
                        type="password"
                        required
                        dir="ltr"
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={deletingAccount}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        {deletingAccount ? '...' : lang === 'ar' ? 'تأكيد حذف الحساب' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirmOpen(false);
                          setDeletePassword('');
                        }}
                        className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                      >
                        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Enrolled Courses */}
          <section className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'دوراتي النشطة' : 'My Active Courses'}
            </h2>
            {loading ? (
              <div className="h-44 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
            ) : myCourses.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? 'لم تشترك في أي دورة بعد.' : 'You are not enrolled in any courses yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/courses')}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                >
                  {labels.heroCtaStart}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {myCourses.map((course) => {
                  const title = lang === 'ar' ? course.title_ar : course.title_en;
                  const total = course.lessons_count || 0;
                  const comp = course.completed_lessons || 0;
                  const pct = total > 0 ? Math.round((comp / total) * 100) : 0;
                  const hasCert = certificates.some((c) => c.course_id === course.id);
                  return (
                    <div
                      key={course.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between space-y-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span className="uppercase font-mono text-blue-600 dark:text-blue-400 font-semibold">
                            {course.language_tag}
                          </span>
                          {course.enrollment_type === 'gift' && (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                              <Gift className="w-3.5 h-3.5" />
                              {lang === 'ar' ? 'هدية من الإدارة' : 'Admin Gift'}
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white">{title}</h3>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <div className="flex items-center justify-between text-xs text-slate-500 mb-1 tabular-nums">
                            <span>{comp}/{total} {labels.lessons}</span>
                            <span className="font-semibold text-slate-900 dark:text-white">{pct}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div className="h-full bg-blue-600" style={{ width: `${pct}%` }} />
                          </div>
                        </div>

                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            onClick={() => navigate(`/course/${course.id}`)}
                            className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{labels.continueLearning}</span>
                          </button>

                          {hasCert ? (
                            <button
                              type="button"
                              onClick={() => handleOpenCourseCertificate(course.id)}
                              className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'عرض الشهادة' : 'View Certificate'}</span>
                            </button>
                          ) : pct === 100 && course.has_certificate !== false && (
                            course.certificate_status && !course.certificate_status.eligible ? (
                              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 text-center tabular-nums">
                                {course.certificate_status.reason === 'pending_grading'
                                  ? lang === 'ar'
                                    ? 'الشهادة بانتظار تصحيح الأسئلة المقالية'
                                    : 'Certificate awaiting essay grading'
                                  : lang === 'ar'
                                    ? `يلزم ${course.certificate_status.min_exam_score_pct}% في الاختبارات للشهادة (درجتك ${course.certificate_status.score_pct}%)`
                                    : `Requires ${course.certificate_status.min_exam_score_pct}% exam score (${course.certificate_status.score_pct}%)`}
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenCourseCertificate(course.id)}
                                className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Award className="w-3.5 h-3.5" />
                                <span>{lang === 'ar' ? 'استخراج / عرض الشهادة' : 'Get / View Certificate'}</span>
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Earned & Admin-Issued Certificates */}
          {certificates.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Award className="w-5 h-5 text-amber-600" />
                <span>{lang === 'ar' ? 'شهاداتي المعتمدة' : 'My Official Certificates'}</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {certificates.map((cert) => (
                  <div
                    key={cert.id}
                    className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="text-[11px] font-mono text-amber-700 dark:text-amber-400 tabular-nums" dir="ltr">
                        {cert.certificate_code}
                      </div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white">
                        {lang === 'ar' ? cert.course_title_ar : cert.course_title_en}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">{cert.completion_date}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveCert(cert)}
                      className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Award className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'معاينة وتحميل الشهادة' : 'Preview & Download'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Payment Requests History */}
          {payments.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'سجل طلبات الاشتراك والدفع' : 'Subscription & Payment Requests'}
              </h2>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-sm text-start">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="p-4 font-semibold text-start">{lang === 'ar' ? 'الدورة' : 'Course'}</th>
                      <th className="p-4 font-semibold text-start">{lang === 'ar' ? 'الطريقة' : 'Method'}</th>
                      <th className="p-4 font-semibold text-start">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                      <th className="p-4 font-semibold text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="p-4 font-medium text-slate-900 dark:text-white">
                          {lang === 'ar' ? p.course_title_ar : p.course_title_en}
                        </td>
                        <td className="p-4 text-slate-600 dark:text-slate-300">
                          {p.method === 'vodafone_cash' ? labels.vodafoneCash : labels.instapay}
                        </td>
                        <td className="p-4 tabular-nums font-medium">
                          {p.amount} {labels.egp}
                        </td>
                        <td className="p-4">
                          {p.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {lang === 'ar' ? 'مقبول ومفعّل' : 'Approved'}
                            </span>
                          ) : p.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                              <XCircle className="w-3.5 h-3.5" />
                              {lang === 'ar' ? 'مرفوض' : 'Rejected'} {p.admin_note ? `(${p.admin_note})` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                              <Clock className="w-3.5 h-3.5" />
                              {labels.pendingApproval}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {activeCert && <CertificateModal certificate={activeCert} onClose={() => setActiveCert(null)} />}
    </div>
  );
};
