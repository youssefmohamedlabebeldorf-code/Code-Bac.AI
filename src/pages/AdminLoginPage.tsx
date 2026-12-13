import React, { useState } from 'react';
import { KeyRound, Eye, EyeOff, Mail } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch } from '../lib/api.ts';
import type { UserProfile } from '../types.ts';
import { BrandLogo } from '../components/BrandLogo.tsx';

export const AdminLoginPage: React.FC = () => {
  const { lang, platformSettings, setAuthSession, navigate, notify } = useApp();
  const labels = t(lang);
  const brandName = lang === 'ar' ? platformSettings.platform_name_ar : platformSettings.platform_name_en;

  const [tab, setTab] = useState<'login' | 'register' | 'forgot'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Supervisor Registration via Admin-generated Passcode
  const [supName, setSupName] = useState('');
  const [supUsername, setSupUsername] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supPassword, setSupPassword] = useState('');
  const [supPasscode, setSupPasscode] = useState('');

  // Forgot Password for Supervisors (Gmail 6-digit OTP default + Passcode + Admin request)
  const [forgotMethod, setForgotMethod] = useState<'gmail_otp' | 'verify' | 'request'>('gmail_otp');
  const [gmailEmail, setGmailEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpDelivery, setOtpDelivery] = useState<'email' | 'console'>('console');
  const [otpCode, setOtpCode] = useState('');

  const [forgotId, setForgotId] = useState('');
  const [forgotPasscode, setForgotPasscode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetFullName, setResetFullName] = useState('');
  const [newForgotPass, setNewForgotPass] = useState('');
  const [confirmForgotPass, setConfirmForgotPass] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqNote, setReqNote] = useState('');
  const [reqSent, setReqSent] = useState(false);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleAdminSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ user: UserProfile; token: string }>('/api/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setAuthSession(data.user, data.token);
      notify(lang === 'ar' ? `تم دخول ${data.user.full_name}` : `Signed in as ${data.user.full_name}`, 'success');
      navigate('/admin');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSupervisorRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ user: UserProfile; token: string }>('/api/auth/supervisor-register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: supName,
          username: supUsername,
          email: supEmail,
          phone: supPhone,
          password: supPassword,
          passcode: supPasscode,
        }),
      });
      setAuthSession(data.user, data.token);
      notify(lang === 'ar' ? 'تم تسجيل حساب المشرف بنجاح!' : 'Supervisor account registered!', 'success');
      navigate('/admin');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSendGmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ ok: boolean; delivery: 'email' | 'console' }>(
        '/api/auth/forgot-password/supervisor/send-code',
        {
          method: 'POST',
          body: JSON.stringify({ email: gmailEmail }),
        }
      );
      setOtpDelivery(data.delivery);
      setOtpSent(true);
      notify(
        data.delivery === 'email'
          ? lang === 'ar'
            ? 'تم إرسال كود التحقق (6 أرقام) إلى بريدك على Gmail.'
            : 'A 6-digit verification code has been sent to your Gmail.'
          : lang === 'ar'
            ? 'تم إصدار كود التحقق! راجع صندوق Gmail أو اطلبه من المشرف العام.'
            : 'Verification code generated! Check Gmail or contact the Primary Admin.',
        'success'
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyGmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ reset_token: string; full_name: string }>(
        '/api/auth/forgot-password/supervisor/verify-code',
        {
          method: 'POST',
          body: JSON.stringify({ email: gmailEmail, code: otpCode }),
        }
      );
      setResetToken(data.reset_token);
      setResetFullName(data.full_name);
      notify(lang === 'ar' ? 'تم التحقق من الكود! أدخل كلمة المرور الجديدة.' : 'Code verified! Enter your new password.', 'success');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSupervisorVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch<{ reset_token: string; full_name: string }>(
        '/api/auth/forgot-password/supervisor/verify',
        {
          method: 'POST',
          body: JSON.stringify({ username: forgotId, passcode: forgotPasscode }),
        }
      );
      setResetToken(data.reset_token);
      setResetFullName(data.full_name);
      notify(lang === 'ar' ? 'تم التحقق! أدخل كلمة المرور الجديدة.' : 'Verified! Enter your new password.', 'success');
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
      notify(lang === 'ar' ? 'تم تحديث كلمة المرور بنجاح!' : 'Password updated successfully!', 'success');
      setUsername(gmailEmail || forgotId);
      setPassword('');
      setResetToken('');
      setOtpSent(false);
      setOtpCode('');
      setNewForgotPass('');
      setConfirmForgotPass('');
      setTab('login');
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
          role: 'supervisor',
          identifier: forgotId,
          contact_phone: reqPhone,
          note: reqNote,
        }),
      });
      setReqSent(true);
      notify(lang === 'ar' ? 'تم إرسال طلب الاستعادة للمشرف العام.' : 'Reset request sent to primary admin.', 'success');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-12">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-5">
          <BrandLogo size={32} />
          <div>
            <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">{brandName}</div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{labels.adminLoginTitle}</h1>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 mb-6 bg-slate-100 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError('');
            }}
            className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'login'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {labels.adminSignInTab}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError('');
            }}
            className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'register'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {labels.supervisorRegTab}
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {tab === 'login' ? (
          <form onSubmit={handleAdminSignIn} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'ar' ? 'اسم المستخدم أو البريد أو رقم الهاتف' : 'Username, Email, or Phone'}
              </label>
              <input
                type="text"
                required
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={lang === 'ar' ? 'اسم المستخدم أو البريد أو الهاتف' : 'Username, email, or phone'}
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
                    if (username.includes('@')) setGmailEmail(username);
                    setForgotId(username);
                    setResetToken('');
                    setOtpSent(false);
                    setOtpCode('');
                    setReqSent(false);
                    setForgotMethod('gmail_otp');
                    setTab('forgot');
                  }}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {lang === 'ar' ? 'نسيت كلمة مرور المشرف؟' : 'Forgot supervisor password?'}
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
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
        ) : tab === 'forgot' ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'استعادة كلمة مرور المشرف' : 'Supervisor Password Recovery'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {lang === 'ar'
                    ? 'استقبل كود تحقق على حساب Gmail المسجل، أو استخدم كود المشرف أو طلب الإدارة.'
                    : 'Receive a verification code via registered Gmail, passcode, or primary admin request.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setTab('login');
                }}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? 'العودة للدخول' : 'Back to Login'}
              </button>
            </div>

            {!resetToken && (
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setForgotMethod('gmail_otp');
                    setError('');
                  }}
                  className={`py-2 px-2 rounded-xl border text-[11px] sm:text-xs font-semibold cursor-pointer ${
                    forgotMethod === 'gmail_otp'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'ar' ? 'كود على Gmail' : 'Gmail Code'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForgotMethod('verify');
                    setError('');
                  }}
                  className={`py-2 px-2 rounded-xl border text-[11px] sm:text-xs font-semibold cursor-pointer ${
                    forgotMethod === 'verify'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'ar' ? 'كود المشرف' : 'Passcode'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForgotMethod('request');
                    setError('');
                  }}
                  className={`py-2 px-2 rounded-xl border text-[11px] sm:text-xs font-semibold cursor-pointer ${
                    forgotMethod === 'request'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'ar' ? 'طلب الإدارة' : 'Ask Admin'}
                </button>
              </div>
            )}

            {resetToken ? (
              <form onSubmit={handleCompleteReset} className="space-y-4">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300">
                  {lang === 'ar'
                    ? `تم التحقق من حساب المشرف (${resetFullName}). أدخل كلمة المرور الجديدة:`
                    : `Supervisor verified (${resetFullName}). Set a new password:`}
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
                  {loading ? '...' : (lang === 'ar' ? 'حفظ كلمة المرور' : 'Save Password')}
                </button>
              </form>
            ) : forgotMethod === 'gmail_otp' ? (
              !otpSent ? (
                <form onSubmit={handleSendGmailOtp} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      {lang === 'ar' ? 'بريد Gmail المسجل للمشرف' : 'Registered Supervisor Gmail'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute start-3.5 top-3" />
                      <input
                        type="email"
                        required
                        dir="ltr"
                        value={gmailEmail}
                        onChange={(e) => setGmailEmail(e.target.value)}
                        placeholder="supervisor@gmail.com"
                        className="w-full ps-10 pe-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                  >
                    {loading ? '...' : (lang === 'ar' ? 'إرسال كود التحقق إلى Gmail' : 'Send Code to Gmail')}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyGmailOtp} className="space-y-4">
                  <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                    {otpDelivery === 'email'
                      ? lang === 'ar'
                        ? `تم إرسال كود مكون من 6 أرقام إلى ${gmailEmail}. أدخل الكود خلال 10 دقائق.`
                        : `A 6-digit code was sent to ${gmailEmail}. Enter it within 10 minutes.`
                      : lang === 'ar'
                        ? `تم إنشاء كود التحقق للحساب (${gmailEmail}). في حال عدم تفعيل خادم البريد يمكنك مراجعة الكود من لوحة المشرف العام أو السجل.`
                        : `Verification code generated for ${gmailEmail}. Check Gmail or ask the Primary Admin for the active code.`}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      {lang === 'ar' ? 'كود التحقق (6 أرقام)' : '6-Digit Verification Code'}
                    </label>
                    <input
                      type="text"
                      required
                      dir="ltr"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D+/g, ''))}
                      placeholder="123456"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center text-lg font-mono tracking-widest tabular-nums"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={loading || otpCode.length < 6}
                      className="flex-1 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                    >
                      {loading ? '...' : (lang === 'ar' ? 'تحقق من الكود' : 'Verify Code')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtpCode('');
                        setError('');
                      }}
                      className="px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      {lang === 'ar' ? 'إعادة إرسال' : 'Resend'}
                    </button>
                  </div>
                </form>
              )
            ) : forgotMethod === 'verify' ? (
              <form onSubmit={handleSupervisorVerify} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {labels.usernameOrEmail}
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={forgotId}
                    onChange={(e) => setForgotId(e.target.value)}
                    placeholder="moderator_username"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {labels.supervisorPasscode}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute start-3.5 top-3" />
                    <input
                      type="text"
                      required
                      dir="ltr"
                      value={forgotPasscode}
                      onChange={(e) => setForgotPasscode(e.target.value)}
                      placeholder="••••••••"
                      className="w-full ps-10 pe-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                    />
                  </div>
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
                  {lang === 'ar' ? 'تم إرسال الطلب للمشرف العام' : 'Request Sent to Primary Admin'}
                </div>
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  {lang === 'ar'
                    ? 'يمكن للمشرف العام مراجعة طلبك وتعيين كلمة مرور جديدة لك من لوحة المشرفين.'
                    : 'The primary super-admin can review your request and set a new password from the Supervisors panel.'}
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmitResetRequest} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {labels.usernameOrEmail}
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={forgotId}
                    onChange={(e) => setForgotId(e.target.value)}
                    placeholder="moderator_username"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'رقم الهاتف للتواصل (اختياري)' : 'Contact Phone (Optional)'}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={reqPhone}
                    onChange={(e) => setReqPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {lang === 'ar' ? 'ملاحظة للمشرف العام' : 'Note to Primary Admin'}
                  </label>
                  <textarea
                    rows={2}
                    value={reqNote}
                    onChange={(e) => setReqNote(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {loading ? '...' : (lang === 'ar' ? 'إرسال الطلب للمشرف العام' : 'Send Request to Primary Admin')}
                </button>
              </form>
            )}
          </div>
        ) : (
          <form onSubmit={handleSupervisorRegister} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {labels.fullName}
              </label>
              <input
                type="text"
                required
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {labels.username}
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={supUsername}
                  onChange={(e) => setSupUsername(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {lang === 'ar' ? 'حساب Gmail (لاستعادة كلمة المرور)' : 'Gmail (for password recovery)'}
                </label>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'ar' ? 'رقم الهاتف (مصر 01xxxxxxxxx)' : 'Phone Number'}
              </label>
              <input
                type="tel"
                required
                dir="ltr"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="01012345678"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {labels.password}
              </label>
              <input
                type="password"
                required
                minLength={4}
                dir="ltr"
                value={supPassword}
                onChange={(e) => setSupPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {labels.supervisorPasscode}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute start-3.5 top-3" />
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={supPasscode}
                  onChange={(e) => setSupPasscode(e.target.value)}
                  placeholder="••••••••"
                  className="w-full ps-10 pe-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {loading ? '...' : labels.supervisorRegTab}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
