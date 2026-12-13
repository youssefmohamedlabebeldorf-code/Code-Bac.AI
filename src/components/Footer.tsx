import React from 'react';
import { MessageCircle, Send, Shield } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { BrandLogo } from './BrandLogo.tsx';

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

export const Footer: React.FC = () => {
  const { lang, navigate, platformSettings } = useApp();
  const labels = t(lang);
  const brandName = lang === 'ar' ? platformSettings.platform_name_ar : platformSettings.platform_name_en;

  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
          <BrandLogo size={22} />
          <span>
            © {new Date().getFullYear()} {brandName} ·{' '}
            {lang === 'ar'
              ? `منصة ${brandName} لتعليم البرمجة. جميع الحقوق محفوظة.`
              : `${brandName} Programming Education Platform. All rights reserved.`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={buildWhatsAppUrl(platformSettings.whatsapp_support)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'دعم واتساب' : 'WhatsApp Support'}</span>
          </a>

          <a
            href={buildTelegramUrl(platformSettings.telegram_support)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-xs font-semibold hover:bg-sky-100 dark:hover:bg-sky-950/70 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'دعم تلجرام' : 'Telegram Support'}</span>
          </a>

          <button
            type="button"
            onClick={() => navigate('/admin-login')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>{labels.adminPortalLink}</span>
          </button>
        </div>
      </div>
    </footer>
  );
};
