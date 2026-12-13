import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  Save,
  Upload,
  Trash2,
  Palette,
  CheckCircle2,
  Globe,
  UserCog,
  Database,
  Download,
  RotateCcw,
  ShieldCheck,
  History,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import type { UserProfile } from '../../types.ts';
import { BrandLogo } from '../BrandLogo.tsx';

interface BackupStats {
  students: number;
  staff: number;
  tracks: number;
  courses: number;
  lessons: number;
  enrollments: number;
  payments: number;
  certificates: number;
  messages: number;
  visits: number;
}

interface SnapshotSummary {
  filename: string;
  created_at: string;
  reason: string;
  size_bytes: number;
  stats: BackupStats;
}

function optimizeLogoImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Invalid image file'));
        return;
      }
      if ((file.type === 'image/gif' || file.size <= 350_000) && rawUrl.startsWith('data:image/')) {
        resolve(rawUrl);
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        const maxDim = 512;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const targetW = Math.max(1, Math.round((img.width || maxDim) * scale));
        const targetH = Math.max(1, Math.round((img.height || maxDim) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressed = canvas.toDataURL('image/png');
        resolve(compressed.length <= 2_400_000 ? compressed : canvas.toDataURL('image/webp', 0.9));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const SettingsManager: React.FC = () => {
  const { lang, user, setAuthSession, notify, platformSettings, refreshPlatformSettings } = useApp();

  // Own Account Details & Username
  const [myFullName, setMyFullName] = useState(user?.full_name || '');
  const [myUsername, setMyUsername] = useState(user?.username || '');
  const [myEmail, setMyEmail] = useState(user?.email || '');
  const [myPhone, setMyPhone] = useState(user?.phone || '');
  const [profileVerifyPassword, setProfileVerifyPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Own Password Change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Platform Identity & Payment/Support Settings
  const [platformNameAr, setPlatformNameAr] = useState(platformSettings.platform_name_ar);
  const [platformNameEn, setPlatformNameEn] = useState(platformSettings.platform_name_en);
  const [platformLogo, setPlatformLogo] = useState(platformSettings.platform_logo);

  const [vodafoneNumber, setVodafoneNumber] = useState(platformSettings.vodafone_cash_number);
  const [instapayAddress, setInstapayAddress] = useState(platformSettings.instapay_address);
  const [instapayName, setInstapayName] = useState(platformSettings.instapay_name);
  const [whatsappSupport, setWhatsappSupport] = useState(platformSettings.whatsapp_support);
  const [telegramSupport, setTelegramSupport] = useState(platformSettings.telegram_support);
  const [requireStudentApproval, setRequireStudentApproval] = useState(Boolean(platformSettings.require_student_approval));
  const [saving, setSaving] = useState(false);

  // Backup & Data Preservation (Primary Super Admin Only)
  const isPrimaryAdmin = user?.role === 'super_admin' && Boolean(user?.is_primary);
  const [backupStats, setBackupStats] = useState<BackupStats | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    label: string;
    filename?: string;
    backup?: unknown;
  } | null>(null);

  const loadBackupStatus = async () => {
    if (!isPrimaryAdmin) return;
    try {
      const data = await apiFetch<{ stats: BackupStats; snapshots: SnapshotSummary[] }>('/api/admin/backup/status');
      setBackupStats(data.stats);
      setSnapshots(data.snapshots || []);
    } catch {
      // ignore initial load error
    }
  };

  useEffect(() => {
    if (isPrimaryAdmin) {
      loadBackupStatus();
    }
  }, [isPrimaryAdmin]);

  useEffect(() => {
    if (user) {
      setMyFullName(user.full_name || '');
      setMyUsername(user.username || '');
      setMyEmail(user.email || '');
      setMyPhone(user.phone || '');
    }
  }, [user?.id, user?.full_name, user?.username, user?.email, user?.phone]);

  useEffect(() => {
    setPlatformNameAr(platformSettings.platform_name_ar);
    setPlatformNameEn(platformSettings.platform_name_en);
    setPlatformLogo(platformSettings.platform_logo);
    setVodafoneNumber(platformSettings.vodafone_cash_number);
    setInstapayAddress(platformSettings.instapay_address);
    setInstapayName(platformSettings.instapay_name);
    setWhatsappSupport(platformSettings.whatsapp_support);
    setTelegramSupport(platformSettings.telegram_support);
    setRequireStudentApproval(Boolean(platformSettings.require_student_approval));
  }, [platformSettings]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(file.type)) {
      notify(lang === 'ar' ? 'يرجى اختيار صورة PNG أو JPG أو WebP أو GIF' : 'Please select PNG, JPG, WebP, or GIF image', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      notify(lang === 'ar' ? 'الحد الأقصى لحجم الملف 10 ميجابايت' : 'Max source file size is 10MB', 'error');
      return;
    }
    try {
      const optimized = await optimizeLogoImage(file);
      setPlatformLogo(optimized);
      notify(lang === 'ar' ? 'تم تجهيز الشعار — اضغط حفظ لتطبيقه على المنصة' : 'Logo ready — click Save to apply everywhere', 'info');
    } catch (err: any) {
      notify(err.message || 'Could not process image', 'error');
    }
  };

  const identityChanged =
    myUsername.trim().toLowerCase() !== (user?.username || '').toLowerCase() ||
    myEmail.trim().toLowerCase() !== (user?.email || '').toLowerCase();

  const handleSaveMyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (identityChanged && !profileVerifyPassword) {
      notify(
        lang === 'ar'
          ? 'يرجى إدخال كلمة المرور الحالية لتأكيد تغيير اسم المستخدم أو البريد الإلكتروني'
          : 'Please enter your current password to confirm username or email changes',
        'error'
      );
      return;
    }
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/my-profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: myFullName,
          username: myUsername,
          email: myEmail,
          phone: myPhone,
          current_password: profileVerifyPassword || undefined,
        }),
      });
      setAuthSession(res.user);
      setProfileVerifyPassword('');
      notify(
        lang === 'ar' ? 'تم تحديث بياناتك الشخصية واسم المستخدم بنجاح' : 'Your account details & username have been updated',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangeMyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 4) {
      notify(lang === 'ar' ? 'كلمة المرور يجب أن تكون 4 أحرف على الأقل' : 'Password must be at least 4 characters', 'error');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      notify(lang === 'ar' ? 'كلمتا المرور غير متطابقتين' : 'New passwords do not match', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      notify(lang === 'ar' ? 'تم تغيير كلمة المرور الخاصة بك بنجاح' : 'Your password has been updated', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          platform_name_ar: platformNameAr.trim() || 'كود باك',
          platform_name_en: platformNameEn.trim() || 'Code Pack',
          platform_logo: platformLogo,
          vodafone_cash_number: vodafoneNumber,
          instapay_address: instapayAddress,
          instapay_name: instapayName,
          whatsapp_support: whatsappSupport,
          telegram_support: telegramSupport,
          require_student_approval: requireStudentApproval,
        }),
      });
      await refreshPlatformSettings();
      notify(
        lang === 'ar'
          ? 'تم حفظ اسم المنصة والشعار والإعدادات وتحديثها في كل الصفحات والشهادات وتبويب المتصفح'
          : 'Platform name, logo & settings updated everywhere including certificates and favicon',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const canManageSettings = user?.role === 'super_admin' || user?.permissions.manage_settings;
  const previewName = lang === 'ar' ? platformNameAr.trim() || 'كود باك' : platformNameEn.trim() || 'Code Pack';

  const triggerJsonDownload = (data: unknown, fileName: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCreateSnapshot = async () => {
    setBackupBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; stats: BackupStats; snapshots: SnapshotSummary[] }>(
        '/api/admin/backup/snapshot',
        { method: 'POST' }
      );
      setBackupStats(res.stats);
      setSnapshots(res.snapshots || []);
      notify(lang === 'ar' ? 'تم إنشاء نقطة حفظ جديدة لبيانات الموقع' : 'Data snapshot created', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDownloadBackup = async (filename?: string) => {
    setBackupBusy(true);
    try {
      const url = filename
        ? `/api/admin/backup/export?filename=${encodeURIComponent(filename)}`
        : '/api/admin/backup/export';
      const data = await apiFetch<Record<string, unknown>>(url);
      const outName = filename || `platform-backup-${new Date().toISOString().slice(0, 10)}.json`;
      triggerJsonDownload(data, outName);
      notify(lang === 'ar' ? 'تم تنزيل النسخة الاحتياطية بنجاح' : 'Backup file downloaded', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handlePickRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) {
      notify(lang === 'ar' ? 'الحد الأقصى لحجم ملف النسخة الاحتياطية 30 ميجابايت' : 'Max backup file size is 30MB', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (!parsed || parsed.format !== 'codepack-backup-v1' || !parsed.tables) {
          notify(lang === 'ar' ? 'صيغة ملف النسخة الاحتياطية غير صالحة' : 'Invalid backup file format', 'error');
          return;
        }
        setPendingRestore({ label: file.name, backup: parsed });
      } catch {
        notify(lang === 'ar' ? 'تعذر قراءة ملف النسخة الاحتياطية' : 'Could not parse backup JSON file', 'error');
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setBackupBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; restored_tables: number; stats: BackupStats; snapshots: SnapshotSummary[] }>(
        '/api/admin/backup/restore',
        {
          method: 'POST',
          body: JSON.stringify(
            pendingRestore.filename
              ? { filename: pendingRestore.filename }
              : { backup: pendingRestore.backup }
          ),
        }
      );
      setBackupStats(res.stats);
      setSnapshots(res.snapshots || []);
      setPendingRestore(null);
      await refreshPlatformSettings();
      notify(
        lang === 'ar'
          ? 'تمت استعادة جميع البيانات بنجاح مع حفظ نسخة احتياطية أوتوماتيكية للحالة السابقة'
          : 'Backup restored cleanly with an automatic safety snapshot saved',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const formatReason = (reason: string) => {
    if (lang !== 'ar') return reason;
    if (reason === 'startup') return 'حفظ تلقائي عند تشغيل/تعديل الموقع';
    if (reason === 'periodic') return 'حفظ دوري تلقائي';
    if (reason === 'pre-restore') return 'حفظ أمان قبل الاستعادة';
    if (reason === 'manual') return 'نقطة حفظ يدوية';
    return reason;
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Platform Identity (Name & Logo) + Payment + Support Settings */}
      {canManageSettings && (
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6 h-fit"
        >
          {/* Branding Section */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Palette className="w-5 h-5 text-blue-600" />
                  <span>{lang === 'ar' ? 'تغيير اسم المنصة والشعار' : 'Platform Name & Logo Customization'}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {lang === 'ar'
                    ? 'يتم تطبيق الاسم والشعار فوراً في الشريط العلوي، أيقونة المتصفح، التذييل، صفحات الدخول، وجميع الشهادات.'
                    : 'Updates propagate across the navbar, browser tab icon, footer, auth pages, and all issued certificates.'}
                </p>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{saving ? '...' : (lang === 'ar' ? 'حفظ وتطبيق الاسم والشعار' : 'Save Branding')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'اسم المنصة (بالعربية)' : 'Platform Name (Arabic)'}
                </label>
                <input
                  required
                  value={platformNameAr}
                  onChange={(e) => setPlatformNameAr(e.target.value)}
                  placeholder="كود باك"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'اسم المنصة (بالإنجليزية)' : 'Platform Name (English)'}
                </label>
                <input
                  required
                  dir="ltr"
                  value={platformNameEn}
                  onChange={(e) => setPlatformNameEn(e.target.value)}
                  placeholder="Code Pack"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-semibold"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <BrandLogo size={48} logoOverride={platformLogo} />
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {lang === 'ar' ? 'شعار المنصة الحالي' : 'Platform Logo'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {platformNameAr || 'كود باك'} · {platformNameEn || 'Code Pack'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'رفع صورة الشعار' : 'Upload Logo Image'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  {platformLogo && (
                    <button
                      type="button"
                      onClick={() => setPlatformLogo('')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'استعادة الافتراضي' : 'Reset'}</span>
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'أو أدخل رابط الشعار مباشرة (اختياري)' : 'Or paste Logo Image URL (optional)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={platformLogo.startsWith('data:image/') ? '' : platformLogo}
                  onChange={(e) => setPlatformLogo(e.target.value)}
                  placeholder={
                    platformLogo.startsWith('data:image/')
                      ? lang === 'ar'
                        ? 'تم اختيار صورة شعار مخصصة (اضغط حفظ لتطبيقها)'
                        : 'Custom uploaded logo active (click Save to apply)'
                      : 'https://example.com/logo.png'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                />
              </div>

              {/* Live Multi-Context Preview */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-400">
                    {lang === 'ar' ? 'معاينة الشريط العلوي' : 'Navbar Preview'}
                  </div>
                  <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                    <BrandLogo size={24} logoOverride={platformLogo} />
                    <span className="truncate">{previewName}</span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-400">
                    {lang === 'ar' ? 'معاينة تبويب المتصفح' : 'Browser Tab Preview'}
                  </div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-md">
                    {platformLogo ? (
                      <BrandLogo size={16} logoOverride={platformLogo} />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    )}
                    <span className="truncate">{previewName}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Payment & Support Section */}
          <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'إعدادات الدفع والدعم الفني (واتساب وتلجرام)' : 'Payment & Technical Support Settings'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'رقم فودافون كاش' : 'Vodafone Cash Number'}
                </label>
                <input
                  dir="ltr"
                  value={vodafoneNumber}
                  onChange={(e) => setVodafoneNumber(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'عنوان إنستاباي (InstaPay)' : 'InstaPay Address'}
                </label>
                <input
                  dir="ltr"
                  value={instapayAddress}
                  onChange={(e) => setInstapayAddress(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'اسم الحساب على إنستاباي' : 'InstaPay Display Name'}
              </label>
              <input
                value={instapayName}
                onChange={(e) => setInstapayName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'رقم دعم الواتساب (بالكود الدولي)' : 'WhatsApp Support Number'}
                </label>
                <input
                  dir="ltr"
                  value={whatsappSupport}
                  onChange={(e) => setWhatsappSupport(e.target.value)}
                  placeholder="201012345678"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'رابط دعم التلجرام' : 'Telegram Support Link'}
                </label>
                <input
                  dir="ltr"
                  value={telegramSupport}
                  onChange={(e) => setTelegramSupport(e.target.value)}
                  placeholder="https://t.me/codepack_support"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>

            {/* Student Registration Entry Mode */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'نظام دخول الطلاب الجدد بعد التسجيل' : 'New Student Registration Access'}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {lang === 'ar'
                    ? 'يصلك إشعار فوري في لوحة الإدارة في الحالتين عند تسجيل أي طالب جديد.'
                    : 'Admin receives an instant notification on every student registration in both modes.'}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRequireStudentApproval(false)}
                  className={`p-3.5 rounded-xl border text-start transition-colors cursor-pointer ${
                    !requireStudentApproval
                      ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    {lang === 'ar' ? 'دخول مباشر فور التسجيل (الافتراضي)' : 'Immediate Entry (Default)'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {lang === 'ar'
                      ? 'يدخل الطالب مباشرة بمجرد التسجيل مع إرسال إشعار لك.'
                      : 'Students enter immediately after signing up and notify Admin.'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setRequireStudentApproval(true)}
                  className={`p-3.5 rounded-xl border text-start transition-colors cursor-pointer ${
                    requireStudentApproval
                      ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    {lang === 'ar' ? 'يتطلب موافقة الإدارة أولاً' : 'Require Admin Approval'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {lang === 'ar'
                      ? 'ينتظر الطالب موافقتك من الإشعارات أو تبويب الطلاب قبل الدخول.'
                      : 'Students await admin approval before they can sign in.'}
                  </div>
                </button>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? '...' : (lang === 'ar' ? 'حفظ جميع الإعدادات وتطبيقها' : 'Save & Apply Everywhere')}</span>
          </button>
        </form>
      )}

      {/* Own Account Column: Personal Details + Username + Password */}
      <div className={`${canManageSettings ? 'lg:col-span-5' : 'lg:col-span-12 max-w-2xl'} space-y-6`}>
        {/* Edit Personal Details & Username */}
        <form
          onSubmit={handleSaveMyProfile}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <UserCog className="w-5 h-5 text-blue-600" />
            <span>{lang === 'ar' ? 'تعديل بياناتي واسم المستخدم' : 'Edit My Profile & Username'}</span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={myFullName}
              onChange={(e) => setMyFullName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-medium"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {lang === 'ar' ? 'اسم المستخدم (لتسجيل الدخول)' : 'Username (Sign-In ID)'}
            </label>
            <input
              type="text"
              required
              minLength={3}
              dir="ltr"
              value={myUsername}
              onChange={(e) => setMyUsername(e.target.value)}
              placeholder="admin"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {lang === 'ar' ? 'البريد الإلكتروني (Gmail)' : 'Email / Gmail'}
            </label>
            <input
              type="email"
              required
              dir="ltr"
              value={myEmail}
              onChange={(e) => setMyEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {lang === 'ar' ? 'رقم الهاتف (اختياري)' : 'Phone Number (Optional)'}
            </label>
            <input
              type="tel"
              dir="ltr"
              value={myPhone}
              onChange={(e) => setMyPhone(e.target.value)}
              placeholder="01012345678"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {lang === 'ar'
                ? identityChanged
                  ? 'كلمة المرور الحالية (مطلوبة لتأكيد تغيير اسم المستخدم أو البريد)'
                  : 'كلمة المرور الحالية (مطلوبة عند تعديل اسم المستخدم أو البريد)'
                : identityChanged
                  ? 'Current Password (required to confirm username/email change)'
                  : 'Current Password (required if changing username/email)'}
            </label>
            <input
              type="password"
              required={identityChanged}
              dir="ltr"
              value={profileVerifyPassword}
              onChange={(e) => setProfileVerifyPassword(e.target.value)}
              placeholder="••••••••"
              className={`w-full px-3.5 py-2.5 rounded-xl border bg-slate-50 dark:bg-slate-950 text-sm ${
                identityChanged
                  ? 'border-blue-500 dark:border-blue-500'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            />
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{savingProfile ? '...' : (lang === 'ar' ? 'حفظ بياناتي واسم المستخدم' : 'Save Profile & Username')}</span>
          </button>
        </form>

        {/* Change Own Admin / Supervisor Password */}
        <form
          onSubmit={handleChangeMyPassword}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <KeyRound className="w-5 h-5 text-blue-600" />
            <span>{lang === 'ar' ? 'تغيير كلمة مرور حسابي' : 'Change My Password'}</span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {lang === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}
            </label>
            <input
              type="password"
              required
              dir="ltr"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New Password'}
            </label>
            <input
              type="password"
              required
              minLength={4}
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              {lang === 'ar' ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
            </label>
            <input
              type="password"
              required
              minLength={4}
              dir="ltr"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={savingPassword}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-60 text-xs font-semibold cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>{savingPassword ? '...' : (lang === 'ar' ? 'تحديث كلمة المرور' : 'Update Password')}</span>
          </button>
        </form>
      </div>
      </div>

      {/* Data Preservation & Full Backup Manager (Primary Super Admin Only) */}
      {isPrimaryAdmin && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Database className="w-5 h-5 text-emerald-600" />
                <span>{lang === 'ar' ? 'حفظ البيانات والنسخ الاحتياطي' : 'Data Preservation & Full Backups'}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'يتم حفظ كل بيانات المنصة والطلاب والدورات والإعدادات تلقائياً مع إنشاء نقطة استعادة عند كل تعديل أو تشغيل للموقع، ويمكنك تنزيل أو استعادة نسخة كاملة في أي وقت.'
                  : 'All students, courses, chats, and settings are preserved automatically with snapshots on every site edit or restart. You can also export or restore a full backup anytime.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={backupBusy}
                onClick={handleCreateSnapshot}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>{lang === 'ar' ? 'إنشاء نقطة حفظ الآن' : 'Create Snapshot'}</span>
              </button>

              <button
                type="button"
                disabled={backupBusy}
                onClick={() => handleDownloadBackup()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>{lang === 'ar' ? 'تنزيل نسخة كاملة (.json)' : 'Download Full Backup'}</span>
              </button>

              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70 text-xs font-semibold cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{lang === 'ar' ? 'استعادة من ملف' : 'Restore from File'}</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={handlePickRestoreFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {backupStats && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { label: lang === 'ar' ? 'الطلاب' : 'Students', val: backupStats.students },
                { label: lang === 'ar' ? 'الكورسات والدروس' : 'Courses & Lessons', val: `${backupStats.courses} / ${backupStats.lessons}` },
                { label: lang === 'ar' ? 'الاشتراكات النشطة' : 'Active Enrollments', val: backupStats.enrollments },
                { label: lang === 'ar' ? 'الرسائل والشهادات' : 'Messages & Certs', val: `${backupStats.messages} / ${backupStats.certificates}` },
                { label: lang === 'ar' ? 'المدفوعات والزيارات' : 'Payments & Visits', val: `${backupStats.payments} / ${backupStats.visits}` },
              ].map((item) => (
                <div
                  key={item.label}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60"
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{item.val}</div>
                </div>
              ))}
            </div>
          )}

          {pendingRestore && (
            <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
                <div className="font-bold">
                  {lang === 'ar' ? 'تأكيد استعادة النسخة الاحتياطية' : 'Confirm Backup Restore'}
                </div>
                <div>
                  {lang === 'ar'
                    ? `سيتم استبدال البيانات الحالية بمحتوى (${pendingRestore.label}) مع حفظ نقطة أمان تلقائية للبيانات الحالية أولاً.`
                    : `Current data will be replaced with (${pendingRestore.label}). A safety snapshot of current data will be saved first.`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={handleConfirmRestore}
                  className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {backupBusy ? '...' : (lang === 'ar' ? 'تأكيد الاستعادة' : 'Confirm Restore')}
                </button>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => setPendingRestore(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
              <History className="w-4 h-4 text-blue-600" />
              <span>{lang === 'ar' ? 'نقاط الحفظ التلقائية واليدوية المحفوظة' : 'Saved Automatic & Manual Snapshots'}</span>
            </div>

            {snapshots.length === 0 ? (
              <div className="text-xs text-slate-500 p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center">
                {lang === 'ar' ? 'لا توجد نقاط حفظ مسجلة بعد.' : 'No snapshots recorded yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {snapshots.slice(0, 6).map((snap) => (
                  <div
                    key={snap.filename}
                    className="p-3 bg-slate-50/50 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                        <span>{formatReason(snap.reason)}</span>
                        <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                          {new Date(snap.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {lang === 'ar'
                          ? `${snap.stats.students} طالب · ${snap.stats.courses} دورة · ${snap.stats.enrollments} اشتراك · ${(snap.size_bytes / 1024).toFixed(1)} KB`
                          : `${snap.stats.students} students · ${snap.stats.courses} courses · ${snap.stats.enrollments} enrollments · ${(snap.size_bytes / 1024).toFixed(1)} KB`}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={() => handleDownloadBackup(snap.filename)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900 text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'تنزيل' : 'Download'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={() => setPendingRestore({ label: formatReason(snap.reason), filename: snap.filename })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/50 text-xs font-medium cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'استعادة' : 'Restore'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
