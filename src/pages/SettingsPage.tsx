import React, { useEffect } from 'react';
import { Globe, LogIn, Settings } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { MyLearningPage } from './MyLearningPage.tsx';

export const SettingsPage: React.FC = () => {
  const { lang, toggleLang, user, authLoading, navigate } = useApp();
  const labels = t(lang);
  const isStaff = user?.role === 'super_admin' || user?.role === 'supervisor';

  useEffect(() => {
    if (!authLoading && isStaff) {
      navigate('/admin?tab=settings');
    }
  }, [authLoading, isStaff]);

  if (authLoading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <div className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (user && !isStaff) {
    return <MyLearningPage initialSection="account" />;
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'إعدادات المنصة' : 'Platform Settings'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'تحكم في مظهر المنصة واللغة أو سجّل الدخول لتعديل بيانات حسابك.'
                : 'Customize display theme and language, or sign in to edit your account.'}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4 py-2">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'المظهر (الوضع الليلي / الشمسي)' : 'Display Theme'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'اختر بين الإضاءة النهارية أو الليلية المريحة للعين.' : 'Switch between Light and Dark mode.'}
              </div>
            </div>
            <ThemeToggle showLabel />
          </div>

          <div className="flex items-center justify-between gap-4 py-2 border-t border-slate-100 dark:border-slate-800 pt-4">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'لغة الواجهة' : 'Interface Language'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'التبديل بين العربية والإنجليزية.' : 'Switch between Arabic and English.'}
              </div>
            </div>
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Globe className="w-4 h-4" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
          </div>
        </div>

        {!user && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-600 dark:text-slate-400">
              {lang === 'ar'
                ? 'سجّل دخولك لتعديل البيانات الشخصية وكلمة المرور وإعدادات الحساب.'
                : 'Sign in to manage personal details, password, and account settings.'}
            </span>
            <button
              type="button"
              onClick={() => navigate('/login?next=/settings')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{labels.signIn}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
