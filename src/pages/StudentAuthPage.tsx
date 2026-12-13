import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, CheckCircle2, AlertCircle, MessageCircle, Send } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch } from '../lib/api.ts';
import type { EducationSystem, AcademicYear, UserProfile } from '../types.ts';
import { BrandLogo } from '../components/BrandLogo.tsx';

type AvailabilityState = 'unchecked' | 'available' | 'taken' | 'deleted_hold';

function buildWhatsAppUrl(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  return digits ? `https://wa.me/${digits}` : 'https://wa.me/201012345678';
}

function buildTelegramUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('https://t.me/') || trimmed.startsWith('http://t.me/')) {
    return trimmed;
  }
  const handle = trimmed.replace(/^@/, '');
  return handle ? `https://t.me/${handle}` : 'https://t.me/codepack_support';
}

interface StudentAuthPageProps {
  initialMode: 'login' | 'register';
}

export const StudentAuthPage: React.FC<StudentAuthPageProps> = ({ initialMode }) => {
  const { lang, platformSettings, setAuthSession, navigate, notify } = useApp();
  const labels = t(lang);
  const brandName = lang === 'ar' ? platformSettings.platform_name_ar : platformSettings.platform_name_en;

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [deletedPurgeAt, setDeletedPurgeAt] = useState<string | null>(null);
  const [deletionNote, setDeletionNote] = useState('');
  const [approvalNotice, setApprovalNotice] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Forgot password state
  const [forgotMethod, setForgotMethod] = useState<'verify' | 'request'>('verify');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotBirthDay, setForgotBirthDay] = useState('15');
  const [forgotBirthMonth, setForgotBirthMonth] = useState('06');
  const [forgotBirthYear, setForgotBirthYear] = useState('2009');
  const [forgotPhone, setForgotPhone] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetFullName, setResetFullName] = useState('');
  const [newForgotPass, setNewForgotPass] = useState('');
  const [confirmForgotPass, setConfirmForgotPass] = useState('');
  const [reqContactPhone, setReqContactPhone] = useState('');
  const [reqNote, setReqNote] = useState('');
  const [reqSent, setReqSent] = useState(false);

  // Register state (with explicit day/month/year birthdate, phone, guardian phone, education system, academic year)
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [birthDay, setBirthDay] = useState('15');
  const [birthMonth, setBirthMonth] = useState('06');
  const [birthYear, setBirthYear] = useState('2009');
  const [phone, setPhone] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [educationSystem, setEducationSystem] = useState<EducationSystem>('thanawiya');
  const [academicYear, setAcademicYear] = useState<AcademicYear>('1');
  const [phoneStatus, setPhoneStatus] = useState<AvailabilityState>('unchecked');
  const [phonePurgeAt, setPhonePurgeAt] = useState<string | null>(null);
  const [emailStatus, setEmailStatus] = useState<AvailabilityState>('unchecked');
  const [emailPurgeAt, setEmailPurgeAt] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'register') return;
    const digits = phone.replace(/\D+/g, '');
    const trimmedEmail = email.trim();
    const hasPhone = digits.length >= 8;
    const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
    if (!hasPhone) {
      setPhoneStatus('unchecked');
      setPhonePurgeAt(null);
    }
    if (!hasEmail) {
      setEmailStatus('unchecked');
      setEmailPurgeAt(null);
    }
    if (!hasPhone && !hasEmail) return;

    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{
          phone_status: AvailabilityState;
          phone_purge_at: string | null;
          email_status: AvailabilityState;
          email_purge_at: string | null;
        }>('/api/auth/check-availability', {
          method: 'POST',
          body: JSON.stringify({ phone: hasPhone ? phone : '', email: hasEmail ? trimmedEmail : '' }),
        });
        if (hasPhone) {
          setPhoneStatus(res.phone_status);
          setPhonePurgeAt(res.phone_purge_at);
        }
        if (hasEmail) {
          setEmailStatus(res.email_status);
          setEmailPurgeAt(res.email_purge_at);
        }
      } catch {
        // ignore transient availability check error
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [phone, email, mode]);

  const getSafeNextPath = () => {
    const next = new URLSearchParams(window.location.search).get('next');
    if (next && next.startsWith('/') && !next.startsWith('//')) {
      return next;
    }
    return null;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setErrorCode(null);
    setDeletedPurgeAt(null);
    setDeletionNote('');
    setApprovalNotice('');
    setLoading(true);
    try {
      const data = await apiFetch<{ user: UserProfile; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: loginEmail, password: loginPassword }),
      });
      setAuthSession(data.user, data.token);
      notify(lang === 'ar' ? `أهلاً بك، ${data.user.full_name}` : `Welcome back, ${data.user.full_name}`, 'success');
      const nextPath = getSafeNextPath();
      if (data.user.role === 'super_admin' || data.user.role === 'supervisor') {
        navigate(nextPath || '/admin');
      } else {
        navigate(nextPath || '/dashboard');
      }
    } catch (err: any) {
      setError(err.message);
      setErrorCode(err.code || null);
      setDeletedPurgeAt(err.purge_at || null);
      setDeletionNote(err.deletion_note || '');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setErrorCode(null);
    setDeletedPurgeAt(null);
    setDeletionNote('');
    setApprovalNotice('');
    if (phoneStatus === 'taken' || phoneStatus === 'deleted_hold') {
      setError(
        phoneStatus === 'deleted_hold'
          ? lang === 'ar'
            ? 'رقم الهاتف مرتبط بحساب محذوف قيد فترة الاحتفاظ (15 يوماً). تواصل مع الدعم الفني لاستعادته أو انتظر انتهاء المهلة.'
            : 'This phone number belongs to a deleted account inside the 15-day retention window.'
          : lang === 'ar'
          ? 'رقم الهاتف مسجل بالفعل على المنصة.'
          : 'This phone number is already registered on the platform.'
      );
      if (phoneStatus === 'deleted_hold') setErrorCode('DELETED_HOLD');
      return;
    }
    if (emailStatus === 'taken' || emailStatus === 'deleted_hold') {
      setError(
        emailStatus === 'deleted_hold'
          ? lang === 'ar'
            ? 'البريد الإلكتروني (Gmail) مرتبط بحساب محذوف قيد فترة الاحتفاظ (15 يوماً).'
            : 'This email belongs to a deleted account inside the 15-day retention window.'
          : lang === 'ar'
          ? 'البريد الإلكتروني (Gmail) مسجل بالفعل على المنصة.'
          : 'This email / Gmail is already registered on the platform.'
      );
      if (emailStatus === 'deleted_hold') setErrorCode('DELETED_HOLD');
      return;
    }
    setLoading(true);
    const paddedDay = birthDay.padStart(2, '0');
    const paddedMonth = birthMonth.padStart(2, '0');
    const birthDate = `${birthYear}-${paddedMonth}-${paddedDay}`;

    try {
      const data = await apiFetch<{ pending_approval?: boolean; message?: string; user?: UserProfile; token?: string }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName,
            email,
            password,
            birth_date: birthDate,
            phone,
            guardian_phone: guardianPhone,
            education_system: educationSystem,
            academic_year: academicYear,
          }),
        }
      );
      if (data.pending_approval) {
        const msg =
          data.message ||
          (lang === 'ar'
            ? 'تم إنشاء حسابك بنجاح، وهو بانتظار موافقة الإدارة قبل تسجيل الدخول.'
            : 'Your account has been created and is awaiting admin approval before sign-in.');
        setApprovalNotice(msg);
        setLoginEmail(phone || email);
        setLoginPassword('');
        setMode('login');
        notify(msg, 'info');
        return;
      }
      if (data.user) {
        setAuthSession(data.user, data.token);
        notify(lang === 'ar' ? 'تم إنشاء حسابك بنجاح!' : 'Account created successfully!', 'success');
        navigate(getSafeNextPath() || '/dashboard');
      }
    } catch (err: any) {
      setError(err.message);
      setErrorCode(err.code || null);
      setDeletedPurgeAt(err.purge_at || null);
      setDeletionNote(err.deletion_note || '');
    } finally {
      setLoading(false);
    }
  };

  const handleStudentVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const birthDate = `${forgotBirthYear}-${forgotBirthMonth.padStart(2, '0')}-${forgotBirthDay.padStart(2, '0')}`;
    try {
      const data = await apiFetch<{ reset_token: string; full_name: string }>(
        '/api/auth/forgot-password/student/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            identifier: forgotEmail,
            birth_date: birthDate,
            phone: forgotPhone,
          }),
        }
      );
      setResetToken(data.reset_token);
      setResetFullName(data.full_name);
      notify(lang === 'ar' ? 'تم التحقق من هويتك! أدخل كلمة المرور الجديدة.' : 'Identity verified! Enter your new password.', 'success');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newForgotPass.length < 4) {
      setError(lang === 'ar' ? 'كلمة المرور يجب أن تكون 4 أحرف على الأقل' : 'Password must be at least 4 characters');
      return;
    }
    if (newForgotPass !== confirmForgotPass) {
      setError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين' : 'Passwords do not match');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/api/auth/forgot-password/reset', {
        method: 'POST',
        body: JSON.stringify({ reset_token: resetToken, new_password: newForgotPass }),
      });
      notify(lang === 'ar' ? 'تم تغيير كلمة المرور بنجاح! يمكنك الدخول الآن.' : 'Password updated! You can sign in now.', 'success');
      setLoginEmail(forgotEmail);
      setLoginPassword('');
      setResetToken('');
      setNewForgotPass('');
      setConfirmForgotPass('');
      setMode('login');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/auth/forgot-password/request', {
        method: 'POST',
        body: JSON.stringify({
          role: 'student',
          identifier: forgotEmail,
          contact_phone: reqContactPhone,
          note: reqNote,
        }),
      });
      setReqSent(true);
      notify(lang === 'ar' ? 'تم إرسال طلب الاستعادة للإدارة.' : 'Recovery request sent to administration.', 'success');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const years = Array.from({ length: 25 }, (_, i) => String(2015 - i));
  const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
  const days = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
        <div className="flex items-center gap-2.5 mb-5">
          <BrandLogo size={30} />
          <span className="text-base font-bold text-slate-900 dark:text-white">{brandName}</span>
        </div>
        <div className="flex items-center gap-1 p-1 mb-6 bg-slate-100 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
              mode === 'login'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {labels.studentLoginTitle}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
              mode === 'register'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {labels.studentRegisterTitle}
          </button>
        </div>

        {approvalNotice && (
          <div className="mb-5 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200 space-y-1.5">
            <div className="font-bold">
              {lang === 'ar' ? 'تم تسجيل الحساب — بانتظار المراجعة' : 'Registered — Pending Approval'}
            </div>
            <div>{approvalNotice}</div>
          </div>
        )}

        {error && (
          <div className="mb-5 p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300 space-y-3">
            {errorCode === 'ACCOUNT_DELETED' && deletionNote && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 space-y-1">
                <div className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                  {lang === 'ar' ? 'ملاحظة من الإدارة' : 'Note from Administration'}
                </div>
                <div className="text-sm font-semibold whitespace-pre-wrap leading-relaxed">{deletionNote}</div>
              </div>
            )}
            <div>{error}</div>
            {(errorCode === 'ACCOUNT_DELETED' ||
              errorCode === 'DELETED_HOLD' ||
              errorCode === 'PENDING_APPROVAL' ||
              errorCode === 'ACCOUNT_REJECTED') && (
              <div className="pt-2 border-t border-rose-200/70 dark:border-rose-800/60 space-y-2">
                {deletedPurgeAt && (
                  <div className="text-xs text-rose-600 dark:text-rose-300 tabular-nums">
                    {lang === 'ar'
                      ? `موعد الحذف النهائي التلقائي: ${deletedPurgeAt.slice(0, 10)}`
                      : `Permanent deletion scheduled: ${deletedPurgeAt.slice(0, 10)}`}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={buildWhatsAppUrl(platformSettings.whatsapp_support)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'تواصل واتساب مع الدعم الفني' : 'WhatsApp Support'}</span>
                  </a>
                  <a
                    href={buildTelegramUrl(platformSettings.telegram_support)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'دعم تلجرام' : 'Telegram Support'}</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'ar' ? 'رقم الهاتف أو البريد الإلكتروني' : 'Phone Number or Email'}
              </label>
              <input
                type="text"
                required
                dir="ltr"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="01012345678 / name@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                  {labels.password}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setForgotEmail(loginEmail);
                    setResetToken('');
                    setReqSent(false);
                    setMode('forgot');
                  }}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {lang === 'ar' ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  dir="ltr"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute inset-y-0 end-3 flex items-center text-slate-400 hover:text-slate-600"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {loading ? '...' : labels.loginBtn}
            </button>
          </form>
        ) : mode === 'forgot' ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'استعادة كلمة مرور الطالب' : 'Student Password Recovery'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {lang === 'ar'
                    ? 'تحقق ببياناتك المسجلة للتغيير الفوري، أو أرسل طلباً للإدارة.'
                    : 'Verify with your registered details for instant reset, or request admin assistance.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('login');
                }}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? 'العودة للدخول' : 'Back to Login'}
              </button>
            </div>

            {!resetToken && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setForgotMethod('verify');
                    setError('');
                  }}
                  className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                    forgotMethod === 'verify'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'ar' ? 'تغيير فوري بالتحقق' : 'Instant Verification'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForgotMethod('request');
                    setError('');
                  }}
                  className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                    forgotMethod === 'request'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'ar' ? 'إرسال طلب للإدارة' : 'Request Admin Reset'}
                </button>
              </div>
            )}

            {resetToken ? (
              <form onSubmit={handleCompleteReset} className="space-y-4">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300">
                  {lang === 'ar'
                    ? `تم التحقق من الحساب (${resetFullName}). أدخل كلمة المرور الجديدة:`
                    : `Account verified (${resetFullName}). Set your new password:`}
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New Password'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    dir="ltr"
                    value={newForgotPass}
                    onChange={(e) => setNewForgotPass(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    dir="ltr"
                    value={confirmForgotPass}
                    onChange={(e) => setConfirmForgotPass(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {loading ? '...' : (lang === 'ar' ? 'حفظ كلمة المرور الجديدة' : 'Save New Password')}
                </button>
              </form>
            ) : forgotMethod === 'verify' ? (
              <form onSubmit={handleStudentVerify} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'رقم الهاتف أو البريد الإلكتروني المسجل' : 'Registered Phone Number or Email'}
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="01012345678 / name@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {labels.birthDate}
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    <select
                      value={forgotBirthDay}
                      onChange={(e) => setForgotBirthDay(e.target.value)}
                      className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                    >
                      {days.map((d) => (
                        <option key={d} value={d}>{labels.day}: {d}</option>
                      ))}
                    </select>
                    <select
                      value={forgotBirthMonth}
                      onChange={(e) => setForgotBirthMonth(e.target.value)}
                      className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                    >
                      {months.map((m) => (
                        <option key={m} value={m}>{labels.month}: {m}</option>
                      ))}
                    </select>
                    <select
                      value={forgotBirthYear}
                      onChange={(e) => setForgotBirthYear(e.target.value)}
                      className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>{labels.year}: {y}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'رقم هاتف الطالب أو ولي الأمر المسجل' : 'Registered Student or Guardian Phone'}
                  </label>
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    value={forgotPhone}
                    onChange={(e) => setForgotPhone(e.target.value)}
                    placeholder="01012345678"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {loading ? '...' : (lang === 'ar' ? 'تحقق ومتابعة' : 'Verify & Continue')}
                </button>
              </form>
            ) : reqSent ? (
              <div className="p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2 text-center">
                <div className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                  {lang === 'ar' ? 'تم استلام طلب استعادة كلمة المرور' : 'Reset Request Submitted'}
                </div>
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  {lang === 'ar'
                    ? 'إذا كان الحساب مسجلاً لدينا، ستتم مراجعة طلبك من الإدارة وتحديث كلمة المرور أو التواصل معك.'
                    : 'If an eligible account exists, administration will review your request and update your password.'}
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmitResetRequest} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'رقم الهاتف أو البريد الإلكتروني' : 'Phone Number or Email'}
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="01012345678 / name@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'رقم هاتف للتواصل (واتساب/اتصال)' : 'Contact Phone Number'}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={reqContactPhone}
                    onChange={(e) => setReqContactPhone(e.target.value)}
                    placeholder="01012345678"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'ملاحظة للإدارة (اختياري)' : 'Note to Admin (Optional)'}
                  </label>
                  <textarea
                    rows={2}
                    value={reqNote}
                    onChange={(e) => setReqNote(e.target.value)}
                    placeholder={lang === 'ar' ? 'اذكر اسمك الكامل أو أي تفاصيل تساعد الإدارة...' : 'Include your full name or helpful details...'}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {loading ? '...' : (lang === 'ar' ? 'إرسال الطلب للإدارة' : 'Send Request to Admin')}
                </button>
              </form>
            )}
          </div>
        ) : (
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {labels.fullName}
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: أحمد محمد علي' : 'e.g. Ahmed Mohamed'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {labels.studentPhone}
                </label>
                <input
                  type="tel"
                  required
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01012345678"
                  className={`w-full px-3.5 py-2.5 rounded-xl border bg-slate-50 dark:bg-slate-950 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                    phoneStatus === 'taken' || phoneStatus === 'deleted_hold'
                      ? 'border-rose-400 dark:border-rose-700'
                      : phoneStatus === 'available'
                      ? 'border-emerald-400 dark:border-emerald-700'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                />
                {phoneStatus === 'available' && (
                  <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'ar' ? 'رقم الهاتف متاح للتسجيل' : 'Phone number is available'}</span>
                  </p>
                )}
                {phoneStatus === 'taken' && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 flex flex-wrap items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'ar' ? 'هذا الرقم مسجل بالفعل على المنصة.' : 'Phone is already registered.'}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginEmail(phone);
                        setMode('login');
                        setError('');
                      }}
                      className="underline font-semibold text-blue-600 dark:text-blue-400 cursor-pointer"
                    >
                      {lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
                    </button>
                  </p>
                )}
                {phoneStatus === 'deleted_hold' && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1 tabular-nums">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? `الرقم محجوز لحساب محذوف لمدة 15 يوماً${phonePurgeAt ? ` (حتى ${phonePurgeAt.slice(0, 10)})` : ''} — تواصل مع الدعم الفني.`
                        : `Held for a deleted account until ${phonePurgeAt?.slice(0, 10) || '15 days'}.`}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {labels.birthDate}
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                <select
                  value={birthDay}
                  onChange={(e) => setBirthDay(e.target.value)}
                  aria-label={labels.day}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {labels.day}: {d}
                    </option>
                  ))}
                </select>
                <select
                  value={birthMonth}
                  onChange={(e) => setBirthMonth(e.target.value)}
                  aria-label={labels.month}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {labels.month}: {m}
                    </option>
                  ))}
                </select>
                <select
                  value={birthYear}
                  onChange={(e) => setBirthYear(e.target.value)}
                  aria-label={labels.year}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {labels.year}: {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {lang === 'ar' ? 'رقم ولي الأمر (اختياري)' : 'Parent / Guardian Phone (Optional)'}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={guardianPhone}
                  onChange={(e) => setGuardianPhone(e.target.value)}
                  placeholder="01123456789"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {lang === 'ar' ? 'البريد الإلكتروني / Gmail (اختياري)' : 'Email / Gmail (Optional)'}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className={`w-full px-3.5 py-2.5 rounded-xl border bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                    emailStatus === 'taken' || emailStatus === 'deleted_hold'
                      ? 'border-rose-400 dark:border-rose-700'
                      : emailStatus === 'available'
                      ? 'border-emerald-400 dark:border-emerald-700'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                />
                {emailStatus === 'available' && (
                  <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'ar' ? 'البريد الإلكتروني متاح للتسجيل' : 'Email / Gmail is available'}</span>
                  </p>
                )}
                {emailStatus === 'taken' && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 flex flex-wrap items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'ar' ? 'هذا البريد (Gmail) مسجل بالفعل على المنصة.' : 'Email is already registered.'}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginEmail(email);
                        setMode('login');
                        setError('');
                      }}
                      className="underline font-semibold text-blue-600 dark:text-blue-400 cursor-pointer"
                    >
                      {lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
                    </button>
                  </p>
                )}
                {emailStatus === 'deleted_hold' && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1 tabular-nums">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? `البريد محجوز لحساب محذوف لمدة 15 يوماً${emailPurgeAt ? ` (حتى ${emailPurgeAt.slice(0, 10)})` : ''}.`
                        : `Email held for deleted account until ${emailPurgeAt?.slice(0, 10) || '15 days'}.`}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {labels.educationSystem}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEducationSystem('thanawiya')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      educationSystem === 'thanawiya'
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {labels.thanawiya}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEducationSystem('baccalaureate')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      educationSystem === 'baccalaureate'
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {labels.baccalaureate}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {labels.academicYear}
                </label>
                <select
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value as AcademicYear)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="1">{labels.year1}</option>
                  <option value="2">{labels.year2}</option>
                  <option value="3">{labels.year3}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {labels.password}
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={4}
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute inset-y-0 end-3 flex items-center text-slate-400 hover:text-slate-600"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {loading ? '...' : labels.registerBtn}
            </button>
          </form>
        )}

        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end text-xs text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={() => navigate('/courses')}
            className="hover:underline cursor-pointer"
          >
            {labels.backToCourses}
          </button>
        </div>
      </div>
    </div>
  );
};
