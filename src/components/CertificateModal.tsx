import React, { useState } from 'react';
import { Award, Download, Printer, X, Globe } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import type { CertificateRecord } from '../types.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface CertificateModalProps {
  certificate: CertificateRecord;
  onClose: () => void;
}

function loadImageAsync(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const paragraphs = text
    .split(/\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(current);
    }
    if (lines.length >= maxLines) break;
  }

  return lines.slice(0, maxLines);
}

export const CertificateModal: React.FC<CertificateModalProps> = ({ certificate, onClose }) => {
  const { lang, platformSettings, notify } = useApp();
  const [certLang, setCertLang] = useState<'ar' | 'en'>(lang);
  const [downloading, setDownloading] = useState(false);

  const brandName =
    certLang === 'ar'
      ? platformSettings.platform_name_ar || 'كود باك'
      : platformSettings.platform_name_en || 'Code Pack';

  const courseTitle =
    certLang === 'ar'
      ? certificate.course_title_ar || certificate.course_title_en
      : certificate.course_title_en || certificate.course_title_ar;

  const headingText =
    certLang === 'ar'
      ? certificate.heading_ar?.trim() || 'شهادة إتمام دورة تدريبية'
      : certificate.heading_en?.trim() || 'Certificate of Completion';

  const bodyWording =
    certLang === 'ar'
      ? certificate.custom_text_ar?.trim() ||
        'قد أتمّ بنجاح جميع الدروس والتطبيقات العملية للدورة التدريبية:'
      : certificate.custom_text_en?.trim() ||
        'Has successfully completed all lessons and practical requirements of:';

  const scoreBadgeText =
    typeof certificate.exam_score_pct === 'number'
      ? certLang === 'ar'
        ? `نسبة اجتياز الاختبارات: ${certificate.exam_score_pct}%`
        : `Exam Score Achieved: ${certificate.exam_score_pct}%`
      : '';

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      const width = 1600;
      const height = 1120;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported');

      // Background parchment/ivory tone
      ctx.fillStyle = '#fcfbf7';
      ctx.fillRect(0, 0, width, height);

      // Outer navy border
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 14;
      ctx.strokeRect(38, 38, width - 76, height - 76);

      // Inner gold border
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 3;
      ctx.strokeRect(60, 60, width - 120, height - 120);

      // Subtle inner hairline
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(72, 72, width - 144, height - 144);

      // Corner ornaments
      const corners = [
        [60, 60],
        [width - 60, 60],
        [60, height - 60],
        [width - 60, height - 60],
      ];
      ctx.fillStyle = '#b45309';
      for (const [cx, cy] of corners) {
        ctx.beginPath();
        ctx.arc(cx, cy, 8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw dynamic Platform Logo at top center
      const logoImg = await loadImageAsync(platformSettings.platform_logo);
      const logoSize = 82;
      const logoX = width / 2 - logoSize / 2;
      const logoY = 108;

      if (logoImg) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(logoX, logoY, logoSize, logoSize, 18);
        ctx.clip();
        ctx.drawImage(logoImg, logoX, logoY, logoSize, logoSize);
        ctx.restore();
      } else {
        ctx.fillStyle = '#2563eb';
        ctx.beginPath();
        ctx.roundRect(logoX, logoY, logoSize, logoSize, 18);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 34px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('</>', width / 2, logoY + logoSize / 2 + 2);
      }

      // Platform Name
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#1e3a8a';
      ctx.font = certLang === 'ar' ? 'bold 34px "Cairo", sans-serif' : 'bold 32px "Outfit", sans-serif';
      ctx.fillText(brandName, width / 2, 234);

      // Certificate Heading (Custom or Default)
      ctx.fillStyle = '#0f172a';
      ctx.font = certLang === 'ar' ? '800 50px "Cairo", sans-serif' : '800 46px "Outfit", sans-serif';
      const headingLabel = certLang === 'en' && !certificate.heading_en?.trim() ? headingText.toUpperCase() : headingText;
      ctx.fillText(headingLabel, width / 2, 316, width - 260);

      // Gold divider line
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(width / 2 - 170, 344);
      ctx.lineTo(width / 2 + 170, 344);
      ctx.stroke();

      // Lead-in copy
      ctx.fillStyle = '#475569';
      ctx.font = certLang === 'ar' ? '600 26px "Cairo", sans-serif' : '500 24px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        certLang === 'ar' ? 'تشهد إدارة المنصة بأن الطالب / المتدرب:' : 'This is proudly presented to:',
        width / 2,
        410
      );

      // Student Name
      ctx.fillStyle = '#0f172a';
      ctx.font = certLang === 'ar' ? '800 58px "Cairo", sans-serif' : '800 54px "Outfit", sans-serif';
      ctx.fillText(certificate.student_name, width / 2, 496, width - 240);

      // Underline under student name
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(width / 2 - 330, 520);
      ctx.lineTo(width / 2 + 330, 520);
      ctx.stroke();

      // Custom / Standard Certificate Body Wording (with clean multi-line wrapping)
      ctx.fillStyle = '#475569';
      ctx.font = certLang === 'ar' ? '600 26px "Cairo", sans-serif' : '500 24px "Plus Jakarta Sans", sans-serif';
      const wrappedBody = wrapCanvasText(ctx, bodyWording, 1220, 3);
      let cursorY = 582;
      for (const line of wrappedBody) {
        ctx.fillText(line, width / 2, cursorY);
        cursorY += 38;
      }

      // Course Title
      const titleY = Math.max(665, cursorY + 26);
      ctx.fillStyle = '#1d4ed8';
      ctx.font = certLang === 'ar' ? '700 40px "Cairo", sans-serif' : '700 36px "Outfit", sans-serif';
      ctx.fillText(courseTitle, width / 2, titleY, width - 260);

      // Optional Exam Score Line
      if (scoreBadgeText) {
        ctx.fillStyle = '#b45309';
        ctx.font = certLang === 'ar' ? '700 22px "Cairo", sans-serif' : '600 21px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(scoreBadgeText, width / 2, titleY + 42);
      }

      // Bottom Footer Metadata Columns (Date | Seal | Instructor/Admin Signature)
      ctx.fillStyle = '#334155';
      ctx.font = certLang === 'ar' ? '600 24px "Cairo", sans-serif' : '600 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        certLang === 'ar' ? `تاريخ الإصدار: ${certificate.completion_date}` : `Date Issued: ${certificate.completion_date}`,
        330,
        895
      );

      ctx.fillText(
        certLang === 'ar'
          ? `اعتماد: ${certificate.instructor_name || brandName}`
          : `Authorized By: ${certificate.instructor_name || brandName}`,
        width - 330,
        895
      );

      // Signature lines
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(190, 920);
      ctx.lineTo(470, 920);
      ctx.moveTo(width - 470, 920);
      ctx.lineTo(width - 190, 920);
      ctx.stroke();

      // Verification Seal in center bottom
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.arc(width / 2, 890, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(width / 2, 890, 36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px "JetBrains Mono", monospace';
      ctx.fillText('VERIFIED', width / 2, 896);

      // Certificate ID
      ctx.fillStyle = '#64748b';
      ctx.font = '600 22px "JetBrains Mono", monospace';
      ctx.fillText(`Certificate ID: ${certificate.certificate_code} · ${brandName}`, width / 2, 1002);

      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `${certificate.certificate_code}-${certificate.student_name.replace(/\s+/g, '_')}.png`;
      link.href = url;
      link.click();
    } catch (err: any) {
      notify(err.message || 'Failed to generate PNG', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4 overflow-y-auto print:bg-white print:p-0">
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-5 print:border-0 print:shadow-none print:max-w-none">
        {/* Modal Toolbar (hidden when printing) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800 print:hidden">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-600" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'معاينة وتحميل الشهادة الرسمية' : 'Official Certificate Preview & Export'}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCertLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{certLang === 'ar' ? 'Switch to English' : 'التبديل للعربية'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloading ? '...' : (lang === 'ar' ? 'تحميل كصورة PNG' : 'Download PNG')}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'طباعة / PDF' : 'Print / PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Certificate Preview Card synced with Current Platform Name & Logo */}
        <div
          dir={certLang === 'ar' ? 'rtl' : 'ltr'}
          className="relative bg-[#fcfbf7] text-slate-900 p-4 sm:p-8 rounded-xl border-[6px] border-slate-900 shadow-inner"
        >
          <div className="border-2 border-amber-700/70 rounded-lg p-6 sm:p-10 text-center space-y-6">
            {/* Dynamic Platform Brand & Logo */}
            <div className="flex flex-col items-center gap-2.5">
              <BrandLogo size={54} />
              <div className="text-lg sm:text-xl font-extrabold text-blue-900 tracking-tight">{brandName}</div>
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900">{headingText}</h2>
              <div className="w-32 h-1 bg-amber-600 mx-auto rounded-full" />
            </div>

            <div className="space-y-3 py-2">
              <p className="text-sm sm:text-base text-slate-600 font-medium">
                {certLang === 'ar' ? 'تشهد إدارة المنصة بأن الطالب / المتدرب:' : 'This certificate is proudly awarded to:'}
              </p>
              <div className="text-2xl sm:text-4xl font-extrabold text-slate-900 pb-2 border-b border-slate-300 max-w-md mx-auto">
                {certificate.student_name}
              </div>
              <p className="text-sm sm:text-base text-slate-600 font-medium pt-2 max-w-2xl mx-auto whitespace-pre-line leading-relaxed">
                {bodyWording}
              </p>
              <div className="text-xl sm:text-2xl font-bold text-blue-700">{courseTitle}</div>
              {scoreBadgeText && (
                <div className="text-xs sm:text-sm font-bold text-amber-700 tabular-nums">{scoreBadgeText}</div>
              )}
            </div>

            <div className="pt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center text-xs sm:text-sm text-slate-700">
              <div className="space-y-1">
                <div className="font-semibold tabular-nums">{certificate.completion_date}</div>
                <div className="border-t border-slate-300 pt-1 text-slate-500">
                  {certLang === 'ar' ? 'تاريخ الإصدار' : 'Completion Date'}
                </div>
              </div>

              <div className="flex justify-center">
                <div className="w-16 h-16 rounded-full bg-amber-700 text-white border-4 border-amber-200 flex items-center justify-center font-mono text-[10px] font-bold tracking-wider">
                  VERIFIED
                </div>
              </div>

              <div className="space-y-1">
                <div className="font-semibold">{certificate.instructor_name || brandName}</div>
                <div className="border-t border-slate-300 pt-1 text-slate-500">
                  {certLang === 'ar' ? `اعتماد منصة ${brandName}` : `Authorized · ${brandName}`}
                </div>
              </div>
            </div>

            <div className="pt-3 text-[11px] font-mono text-slate-500 tabular-nums" dir="ltr">
              Certificate Code: {certificate.certificate_code} · {brandName}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
