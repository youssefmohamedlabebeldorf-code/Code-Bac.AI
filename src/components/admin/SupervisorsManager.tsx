import React, { useEffect, useState } from 'react';
import {
  Shield,
  Plus,
  Trash2,
  Ban,
  CheckCircle,
  Key,
  KeyRound,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Edit3,
  Mail,
  Activity,
  RefreshCw,
  MessageSquare,
  Phone,
  MessageCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { t } from '../../lib/i18n.ts';
import { apiFetch } from '../../lib/api.ts';
import type {
  PasswordResetRequest,
  PermissionTier,
  SupervisorActivityLog,
  SupervisorOtpNotice,
  SupervisorPasscode,
  SupervisorPermissions,
  SupervisorRecord,
} from '../../types.ts';

const DEFAULT_LIMITED: SupervisorPermissions = {
  manage_courses: true,
  manage_students: false,
  view_passwords: false,
  manage_payments: true,
  manage_supervisors: false,
  manage_settings: false,
};

function buildWhatsAppLink(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) return `https://wa.me/2${digits}`;
  return `https://wa.me/${digits}`;
}

interface SupervisorsManagerProps {
  onOpenStaffChat?: (staffId: number) => void;
}

export const SupervisorsManager: React.FC<SupervisorsManagerProps> = ({ onOpenStaffChat }) => {
  const { lang, user, notify } = useApp();
  const labels = t(lang);

  const [supervisors, setSupervisors] = useState<SupervisorRecord[]>([]);
  const [passcodes, setPasscodes] = useState<SupervisorPasscode[]>([]);
  const [resetRequests, setResetRequests] = useState<PasswordResetRequest[]>([]);
  const [otps, setOtps] = useState<SupervisorOtpNotice[]>([]);
  const [logs, setLogs] = useState<SupervisorActivityLog[]>([]);
  const [logActorFilter, setLogActorFilter] = useState<string>('all');
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);
  const [resetPwdMap, setResetPwdMap] = useState<Record<number, string>>({});
  const [revealedIds, setRevealedIds] = useState<Set<number>>(new Set());

  // Add supervisor
  const [addSupOpen, setAddSupOpen] = useState(false);
  const [sName, setSName] = useState('');
  const [sUsername, setSUsername] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sPassword, setSPassword] = useState('');
  const [sRole, setSRole] = useState<'supervisor' | 'super_admin'>('supervisor');
  const [sTier, setSTier] = useState<PermissionTier>('limited');
  const [sPerms, setSPerms] = useState<SupervisorPermissions>({ ...DEFAULT_LIMITED });

  // Edit supervisor modal (Role + Permissions + Username + Name + Gmail + Phone + Password)
  const [editSup, setEditSup] = useState<SupervisorRecord | null>(null);
  const [eName, setEName] = useState('');
  const [eUsername, setEUsername] = useState('');
  const [eEmail, setEEmail] = useState('');
  const [ePhone, setEPhone] = useState('');
  const [eRole, setERole] = useState<'supervisor' | 'super_admin'>('supervisor');
  const [eTier, setETier] = useState<PermissionTier>('limited');
  const [ePerms, setEPerms] = useState<SupervisorPermissions>({ ...DEFAULT_LIMITED });
  const [eNewPwd, setENewPwd] = useState('');

  // Quick Change Password modal
  const [pwdModalSup, setPwdModalSup] = useState<SupervisorRecord | null>(null);
  const [quickPwd, setQuickPwd] = useState('');

  // Passcodes
  const [newCode, setNewCode] = useState('');
  const [newCodeLabel, setNewCodeLabel] = useState('');
  const [newCodeTier, setNewCodeTier] = useState<PermissionTier>('limited');
  const [newCodePerms, setNewCodePerms] = useState<SupervisorPermissions>({ ...DEFAULT_LIMITED });
  const [editPasscode, setEditPasscode] = useState<SupervisorPasscode | null>(null);
  const [epCode, setEpCode] = useState('');
  const [epLabel, setEpLabel] = useState('');
  const [epTier, setEpTier] = useState<PermissionTier>('limited');
  const [epPerms, setEpPerms] = useState<SupervisorPermissions>({ ...DEFAULT_LIMITED });

  const loadLogs = async (actorFilter = logActorFilter) => {
    try {
      const qs = actorFilter !== 'all' ? `?actor_id=${encodeURIComponent(actorFilter)}&limit=120` : '?limit=120';
      const res = await apiFetch<{ logs: SupervisorActivityLog[] }>(`/api/admin/activity-logs${qs}`);
      setLogs(res.logs);
    } catch {
      // ignore
    }
  };

  const handleClearActivityLogs = async () => {
    setClearingLogs(true);
    try {
      const qs = logActorFilter !== 'all' ? `?actor_id=${encodeURIComponent(logActorFilter)}` : '';
      await apiFetch(`/api/admin/activity-logs${qs}`, { method: 'DELETE' });
      setLogs([]);
      setConfirmClearLogs(false);
      notify(lang === 'ar' ? 'تم حذف سجل أعمال المشرفين بنجاح' : 'Supervisor activity log cleared', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setClearingLogs(false);
    }
  };

  const loadAll = async () => {
    try {
      const [supRes, codeRes, reqRes, otpRes] = await Promise.all([
        apiFetch<{ supervisors: SupervisorRecord[] }>('/api/admin/supervisors'),
        apiFetch<{ passcodes: SupervisorPasscode[] }>('/api/admin/passcodes'),
        apiFetch<{ requests: PasswordResetRequest[] }>('/api/admin/reset-requests?role=supervisor'),
        apiFetch<{ otps: SupervisorOtpNotice[] }>('/api/admin/supervisor-otps'),
      ]);
      setSupervisors(supRes.supervisors);
      setPasscodes(codeRes.passcodes);
      setResetRequests(reqRes.requests);
      setOtps(otpRes.otps);
      await loadLogs(logActorFilter);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    loadLogs(logActorFilter);
  }, [logActorFilter]);

  const handleAddSupervisor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/supervisors', {
        method: 'POST',
        body: JSON.stringify({
          full_name: sName,
          username: sUsername,
          email: sEmail,
          phone: sPhone,
          password: sPassword,
          role: sRole,
          permission_tier: sRole === 'super_admin' ? 'full' : sTier,
          permissions: sPerms,
        }),
      });
      setAddSupOpen(false);
      setSName('');
      setSUsername('');
      setSEmail('');
      setSPhone('');
      setSPassword('');
      setSRole('supervisor');
      setSTier('limited');
      notify(
        sRole === 'super_admin'
          ? lang === 'ar'
            ? 'تمت إضافة مشرف عام بصلاحيات كاملة مثلك'
            : 'Co-Super Admin created with full authority'
          : lang === 'ar'
            ? 'تمت إضافة المشرف'
            : 'Supervisor added',
        'success'
      );
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleUpdateSupervisor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSup) return;
    try {
      await apiFetch(`/api/admin/supervisors/${editSup.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          full_name: eName.trim() || undefined,
          username: eUsername.trim() || undefined,
          email: eEmail.trim() || undefined,
          phone: ePhone.trim(),
          role: eRole,
          permission_tier: eRole === 'super_admin' ? 'full' : eTier,
          permissions: ePerms,
          new_password: eNewPwd || undefined,
        }),
      });
      setEditSup(null);
      setENewPwd('');
      notify(lang === 'ar' ? 'تم تحديث بيانات ودور وصلاحيات المشرف' : 'Supervisor role, permissions & details updated', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleToggleSuperAdminRole = async (sup: SupervisorRecord) => {
    const nextRole = sup.role === 'super_admin' ? 'supervisor' : 'super_admin';
    try {
      await apiFetch(`/api/admin/supervisors/${sup.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          role: nextRole,
          permission_tier: 'full',
        }),
      });
      notify(
        nextRole === 'super_admin'
          ? lang === 'ar'
            ? `تمت ترقية ${sup.full_name} ليصبح مشرفاً عاماً بصلاحياتك الكاملة`
            : `${sup.full_name} promoted to Co-Super Admin`
          : lang === 'ar'
            ? `تم إرجاع ${sup.full_name} إلى مشرف`
            : `${sup.full_name} changed back to supervisor`,
        'success'
      );
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleQuickPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdModalSup) return;
    if (quickPwd.trim().length < 4) {
      notify(lang === 'ar' ? 'كلمة المرور يجب أن تكون 4 أحرف على الأقل' : 'Password must be at least 4 characters', 'error');
      return;
    }
    try {
      await apiFetch(`/api/admin/supervisors/${pwdModalSup.id}`, {
        method: 'PUT',
        body: JSON.stringify({ new_password: quickPwd.trim() }),
      });
      setPwdModalSup(null);
      setQuickPwd('');
      notify(lang === 'ar' ? 'تم تغيير كلمة مرور المشرف بنجاح' : 'Supervisor password changed', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleResolveResetRequest = async (reqId: number) => {
    const pwd = (resetPwdMap[reqId] || '').trim();
    if (pwd.length < 4) {
      notify(lang === 'ar' ? 'أدخل كلمة مرور من 4 أحرف على الأقل' : 'Enter at least 4 characters', 'error');
      return;
    }
    try {
      await apiFetch(`/api/admin/reset-requests/${reqId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ new_password: pwd }),
      });
      notify(lang === 'ar' ? 'تم تعيين كلمة المرور الجديدة للمشرف' : 'Supervisor password updated', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleDismissResetRequest = async (reqId: number) => {
    try {
      await apiFetch(`/api/admin/reset-requests/${reqId}/dismiss`, { method: 'POST' });
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleUpdatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPasscode) return;
    try {
      await apiFetch(`/api/admin/passcodes/${editPasscode.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          code: epCode,
          label: epLabel,
          permission_tier: epTier,
          permissions: epPerms,
        }),
      });
      setEditPasscode(null);
      notify(lang === 'ar' ? 'تم تحديث صلاحيات وكود التسجيل' : 'Passcode permissions updated', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleToggleBlock = async (sup: SupervisorRecord) => {
    try {
      await apiFetch(`/api/admin/supervisors/${sup.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_blocked: !sup.is_blocked }),
      });
      notify(
        sup.is_blocked
          ? lang === 'ar' ? 'تم فك حظر المشرف' : 'Supervisor unblocked'
          : lang === 'ar' ? 'تم حظر المشرف' : 'Supervisor blocked',
        'success'
      );
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteSupervisor = async (sup: SupervisorRecord) => {
    try {
      await apiFetch(`/api/admin/supervisors/${sup.id}`, { method: 'DELETE' });
      notify(lang === 'ar' ? 'تم حذف المشرف' : 'Supervisor deleted', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleCreatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/passcodes', {
        method: 'POST',
        body: JSON.stringify({
          code: newCode,
          label: newCodeLabel,
          permission_tier: newCodeTier,
          permissions: newCodePerms,
        }),
      });
      setNewCode('');
      setNewCodeLabel('');
      notify(lang === 'ar' ? 'تم إنشاء كود التسجيل بنجاح' : 'Registration passcode created', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const permLabels: { key: keyof SupervisorPermissions; ar: string; en: string }[] = [
    { key: 'manage_courses', ar: 'إدارة المسارات والدورات والدروس', en: 'Manage Courses & Lessons' },
    { key: 'manage_students', ar: 'إدارة الطلاب ومنح/سحب الدورات', en: 'Manage Students & Enrollments' },
    { key: 'view_passwords', ar: 'رؤية وتغيير كلمات مرور الطلاب', en: 'View & Reset Student Passwords' },
    { key: 'manage_payments', ar: 'مراجعة وتفعيل طلبات الدفع', en: 'Approve/Reject Payments' },
    { key: 'manage_supervisors', ar: 'إدارة المشرفين والأكواد', en: 'Manage Supervisors & Passcodes' },
    { key: 'manage_settings', ar: 'تعديل إعدادات المنصة والدفع والدعم', en: 'Manage Platform Settings' },
  ];

  return (
    <div className="space-y-8">
      {/* Active Supervisor Gmail Verification Codes (Primary Super-Admin Only) */}
      {user?.is_primary && otps.length > 0 && (
        <section className="rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-blue-900 dark:text-blue-200">
            <Mail className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'ar'
                ? `أكواد تحقق Gmail النشطة للمشرفين (${(otps || []).length})`
                : `Active Supervisor Gmail Verification Codes (${(otps || []).length})`}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(otps || []).map((o) => (
              <div
                key={o.id}
                className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-blue-200/80 dark:border-blue-800/60 flex items-center justify-between gap-3"
              >
                <div className="text-xs space-y-0.5 min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white truncate">{o.full_name}</div>
                  <div className="text-slate-500 font-mono truncate" dir="ltr">{o.email}</div>
                </div>
                <code className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-mono text-sm font-bold tracking-widest tabular-nums shrink-0" dir="ltr">
                  {o.code || '------'}
                </code>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Pending Supervisor Forgot-Password Requests */}
      {(resetRequests || []).length > 0 && (
        <section className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">
              {lang === 'ar'
                ? `طلبات استعادة كلمة مرور المشرفين (${(resetRequests || []).length})`
                : `Supervisor Password Reset Requests (${(resetRequests || []).length})`}
            </h2>
          </div>
          <div className="space-y-2.5">
            {(resetRequests || []).map((reqItem) => (
              <div
                key={reqItem.id}
                className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-800/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {reqItem.full_name} <span className="font-mono text-slate-500">(@{reqItem.username})</span>
                  </div>
                  <div className="text-slate-500">
                    {reqItem.email} {reqItem.contact_phone ? `· ${reqItem.contact_phone}` : ''}
                  </div>
                  {reqItem.note && <div className="text-slate-600 dark:text-slate-300">{reqItem.note}</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    type="text"
                    dir="ltr"
                    value={resetPwdMap[reqItem.id] || ''}
                    onChange={(e) => setResetPwdMap((prev) => ({ ...prev, [reqItem.id]: e.target.value }))}
                    placeholder={lang === 'ar' ? 'كلمة المرور الجديدة...' : 'New password...'}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleResolveResetRequest(reqItem.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    {lang === 'ar' ? 'تعيين وتفعيل' : 'Set Password'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDismissResetRequest(reqItem.id)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-500 cursor-pointer"
                  >
                    {lang === 'ar' ? 'تجاهل' : 'Dismiss'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Supervisors List */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'حسابات الإدارة والمشرفين' : 'Admin & Supervisor Accounts'}
            </h2>
            <p className="text-xs text-slate-500">
              {lang === 'ar'
                ? 'الحساب الأساسي محمي بشكل دائم من الحذف أو الحظر، ويمكنك تعديل صلاحيات وباسورد وحساب Gmail أي مشرف.'
                : 'Primary super-admin is permanently protected. Edit supervisor permissions, Gmail, and passwords anytime.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAddSupOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'ar' ? 'إضافة مشرف' : 'Add Supervisor'}</span>
          </button>
        </div>

        {addSupOpen && (
          <form onSubmit={handleAddSupervisor} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                required
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                placeholder={labels.fullName}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                required
                dir="ltr"
                value={sUsername}
                onChange={(e) => setSUsername(e.target.value)}
                placeholder={labels.username}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                required
                type="email"
                dir="ltr"
                value={sEmail}
                onChange={(e) => setSEmail(e.target.value)}
                placeholder={lang === 'ar' ? 'Gmail (example@gmail.com)' : 'Gmail (name@gmail.com)'}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                type="tel"
                dir="ltr"
                value={sPhone}
                onChange={(e) => setSPhone(e.target.value)}
                placeholder={lang === 'ar' ? 'رقم الهاتف (اختياري)' : 'Phone (optional)'}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
              />
              <input
                required
                dir="ltr"
                value={sPassword}
                onChange={(e) => setSPassword(e.target.value)}
                placeholder={labels.password}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {user?.role === 'super_admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSRole('super_admin');
                      setSTier('full');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      sRole === 'super_admin'
                        ? 'border-purple-600 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'مشرف عام زيي (صلاحيات عليا كاملة)' : 'Co-Super Admin (Same as Me)'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSRole('supervisor');
                    setSTier('full');
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    sRole === 'supervisor' && sTier === 'full'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {labels.fullPermissions}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSRole('supervisor');
                    setSTier('limited');
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    sRole === 'supervisor' && sTier === 'limited'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {labels.limitedPermissions}
                </button>
              </div>

              {sRole === 'supervisor' && sTier === 'limited' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2">
                  {permLabels.map((pl) => (
                    <label key={pl.key} className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sPerms[pl.key]}
                        onChange={(e) => setSPerms((prev) => ({ ...prev, [pl.key]: e.target.checked }))}
                      />
                      <span>{lang === 'ar' ? pl.ar : pl.en}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
                {lang === 'ar' ? 'إنشاء المشرف' : 'Create Supervisor'}
              </button>
              <button type="button" onClick={() => setAddSupOpen(false)} className="px-3 py-2 text-xs text-slate-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
          {(supervisors || []).map((sup) => {
            const isRevealed = revealedIds.has(sup.id);
            const activePerms = permLabels.filter((pl) => sup.permissions?.[pl.key]);
            const isSelfNonPrimary = !user?.is_primary && sup.id === user?.id;
            const canManageTarget =
              !sup.is_primary &&
              !isSelfNonPrimary &&
              (sup.role !== 'super_admin' || Boolean(user?.is_primary));
            return (
              <div key={sup.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">{sup.full_name}</span>
                    {sup.is_primary ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400">
                        <Shield className="w-3.5 h-3.5" />
                        {labels.protectedPrimary}
                      </span>
                    ) : sup.role === 'super_admin' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-xs font-semibold text-purple-700 dark:text-purple-300">
                        <Shield className="w-3 h-3" />
                        {lang === 'ar' ? 'مشرف عام (زيك)' : 'Co-Super Admin'}
                      </span>
                    ) : (
                      <span
                        className={`text-xs font-semibold ${
                          sup.permission_tier === 'full'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {sup.permission_tier === 'full' ? labels.fullPermissions : labels.limitedPermissions}
                      </span>
                    )}
                    {sup.is_blocked && <span className="text-xs font-semibold text-rose-600">({labels.blocked})</span>}
                  </div>
                  <div className="text-xs text-slate-500 font-mono" dir="ltr">
                    @{sup.username} · {sup.email}
                    {sup.phone ? ` · ${sup.phone}` : ''}
                  </div>
                  {!sup.is_primary && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {lang === 'ar' ? 'الصلاحيات:' : 'Permissions:'}{' '}
                      </span>
                      {sup.role === 'super_admin' || sup.permission_tier === 'full'
                        ? lang === 'ar'
                          ? 'جميع الصلاحيات مفعّلة'
                          : 'All permissions enabled'
                        : activePerms.length > 0
                          ? activePerms.map((p) => (lang === 'ar' ? p.ar : p.en)).join(' · ')
                          : lang === 'ar'
                            ? 'بدون صلاحيات إدارية حالياً'
                            : 'No admin permissions enabled'}
                    </div>
                  )}
                </div>

                {(sup.id !== user?.id && !sup.is_blocked) || !sup.is_primary ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!sup.is_primary && user?.is_primary && sup.plain_password && (
                      <div className="inline-flex items-center gap-1.5 font-mono text-xs bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                        <span>{isRevealed ? sup.plain_password : '••••••'}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(sup.id)) next.delete(sup.id);
                              else next.add(sup.id);
                              return next;
                            })
                          }
                          className="cursor-pointer"
                        >
                          {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    )}
                    {sup.id !== user?.id && !sup.is_blocked && (
                      <>
                        {onOpenStaffChat && (
                          <button
                            type="button"
                            onClick={() => onOpenStaffChat(sup.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-semibold cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'دردشة خاصة' : 'Direct Chat'}</span>
                          </button>
                        )}
                        {sup.phone && (
                          <>
                            <a
                              href={`tel:${sup.phone.trim()}`}
                              title={lang === 'ar' ? `اتصال مباشر: ${sup.phone}` : `Call ${sup.phone}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-xs font-semibold"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'اتصال' : 'Call'}</span>
                            </a>
                            {buildWhatsAppLink(sup.phone) && (
                              <a
                                href={buildWhatsAppLink(sup.phone)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={lang === 'ar' ? 'تواصل عبر واتساب' : 'WhatsApp'}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-semibold"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>{lang === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                              </a>
                            )}
                          </>
                        )}
                        {sup.email && (
                          <a
                            href={`mailto:${sup.email}`}
                            title={sup.email}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'بريد' : 'Email'}</span>
                          </a>
                        )}
                      </>
                    )}
                    {!sup.is_primary && canManageTarget && (
                      <>
                        {user?.role === 'super_admin' && (sup.role === 'supervisor' || user?.is_primary) && (
                          <button
                            type="button"
                            onClick={() => handleToggleSuperAdminRole(sup)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                              sup.role === 'super_admin'
                                ? 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                : 'border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/50'
                            }`}
                          >
                            <Shield className="w-3.5 h-3.5" />
                            <span>
                              {sup.role === 'super_admin'
                                ? lang === 'ar'
                                  ? 'إرجاع لمشرف'
                                  : 'Make Supervisor'
                                : lang === 'ar'
                                  ? 'جعله مشرفاً عاماً زيي'
                                  : 'Promote Like Me'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setPwdModalSup(sup);
                            setQuickPwd('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                        >
                          <Key className="w-3.5 h-3.5 text-blue-600" />
                          <span>{lang === 'ar' ? 'تغيير الباسورد' : 'Password'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditSup(sup);
                            setEName(sup.full_name);
                            setEUsername(sup.username);
                            setEEmail(sup.email);
                            setEPhone(sup.phone || '');
                            setERole(sup.role === 'super_admin' ? 'super_admin' : 'supervisor');
                            setETier(sup.permission_tier);
                            setEPerms({ ...sup.permissions });
                            setENewPwd('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'الصلاحيات والبيانات' : 'Permissions & Details'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleBlock(sup)}
                          title={sup.is_blocked ? (lang === 'ar' ? 'فك الحظر' : 'Unblock') : (lang === 'ar' ? 'حظر' : 'Block')}
                          className={`p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer ${
                            sup.is_blocked ? 'text-emerald-600' : 'text-amber-600'
                          }`}
                        >
                          {sup.is_blocked ? <CheckCircle className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
                        </button>
                        {sup.id !== user?.id && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSupervisor(sup)}
                            title={lang === 'ar' ? 'حذف المشرف' : 'Delete Supervisor'}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Supervisor Registration Passcodes */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-blue-600" />
            <span>{lang === 'ar' ? 'باسوردات (أكواد) تسجيل المشرفين الجدد' : 'Supervisor Registration Passcodes'}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {lang === 'ar'
              ? 'أنشئ كلمات مرور/أكواد تسجيل لتوزيعها على المشرفين الجدد للتسجيل عبر بوابة الإدارة بصلاحيات محددة مسبقاً.'
              : 'Create invite passcodes so new supervisors can register via /admin-login with pre-assigned permissions.'}
          </p>
        </div>

        <form onSubmit={handleCreatePasscode} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              dir="ltr"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder={lang === 'ar' ? 'كود/باسورد التسجيل (مثال: SUP-2026)' : 'Passcode (e.g. SUP-2026)'}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
            />
            <input
              required
              value={newCodeLabel}
              onChange={(e) => setNewCodeLabel(e.target.value)}
              placeholder={lang === 'ar' ? 'وصف الكود (مثال: مشرف دعم)' : 'Label (e.g. Support Moderator)'}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
            <select
              value={newCodeTier}
              onChange={(e) => setNewCodeTier(e.target.value as PermissionTier)}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="limited">{labels.limitedPermissions}</option>
              <option value="full">{labels.fullPermissions}</option>
            </select>
          </div>

          {newCodeTier === 'limited' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {permLabels.map((pl) => (
                <label key={pl.key} className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newCodePerms[pl.key]}
                    onChange={(e) => setNewCodePerms((prev) => ({ ...prev, [pl.key]: e.target.checked }))}
                  />
                  <span>{lang === 'ar' ? pl.ar : pl.en}</span>
                </label>
              ))}
            </div>
          )}

          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer">
            {lang === 'ar' ? 'إنشاء كود تسجيل' : 'Create Passcode'}
          </button>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
          {(passcodes || []).map((pc) => (
            <div key={pc.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <code className="font-mono font-bold text-sm text-blue-600 dark:text-blue-400" dir="ltr">{pc.code}</code>
                  <span className="text-xs text-slate-500">· {pc.label}</span>
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {pc.permission_tier === 'full' ? labels.fullPermissions : labels.limitedPermissions} ·{' '}
                  {lang === 'ar' ? `استخدم ${pc.usage_count} مرة` : `Used ${pc.usage_count}x`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditPasscode(pc);
                    setEpCode(pc.code);
                    setEpLabel(pc.label);
                    setEpTier(pc.permission_tier);
                    setEpPerms({ ...pc.permissions });
                  }}
                  title={lang === 'ar' ? 'تعديل الكود والصلاحيات' : 'Edit Code & Permissions'}
                  className="p-1.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/admin/passcodes/${pc.id}/toggle`, { method: 'PUT' });
                    loadAll();
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    pc.is_active
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {pc.is_active ? (lang === 'ar' ? 'مفعّل' : 'Active') : (lang === 'ar' ? 'معطّل' : 'Disabled')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/admin/passcodes/${pc.id}`, { method: 'DELETE' });
                    loadAll();
                  }}
                  className="p-1.5 text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Supervisor Activity Audit Log */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-5 h-5 text-blue-600" />
              <span>{lang === 'ar' ? 'سجل نشاط المشرفين على المنصة' : 'Supervisor Platform Activity Log'}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'ar'
                ? 'راقب كل إجراء قام به أي مشرف (تسجيل، تعديل دورات، تفعيل دفع، تغيير كلمات مرور، إصدار شهادات).'
                : 'Audit every action taken by staff across courses, students, payments, settings, and certificates.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={logActorFilter}
              onChange={(e) => setLogActorFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
            >
              <option value="all">{lang === 'ar' ? 'كل المشرفين والإدارة' : 'All Staff Members'}</option>
              {(supervisors || []).map((sup) => (
                <option key={sup.id} value={String(sup.id)}>
                  {sup.full_name} (@{sup.username})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => loadLogs(logActorFilter)}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              title={lang === 'ar' ? 'تحديث السجل' : 'Refresh Log'}
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            {(logs || []).length > 0 && !confirmClearLogs && (
              <button
                type="button"
                onClick={() => setConfirmClearLogs(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'حذف السجل' : 'Clear Log'}</span>
              </button>
            )}
          </div>
        </div>

        {confirmClearLogs && (
          <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-rose-900 dark:text-rose-200">
              {logActorFilter !== 'all'
                ? lang === 'ar'
                  ? 'هل تريد حذف سجل أعمال المشرف المحدد فقط؟'
                  : 'Clear activity logs for the selected staff member?'
                : lang === 'ar'
                  ? 'هل تريد حذف سجل أعمال المشرفين بالكامل؟ سيبدأ السجل في تسجيل الأعمال الجديدة من الصفر.'
                  : 'Clear the entire supervisor activity log? New actions will start logging fresh.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={clearingLogs}
                onClick={handleClearActivityLogs}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-60"
              >
                {clearingLogs ? '...' : (lang === 'ar' ? 'تأكيد حذف السجل' : 'Confirm Clear')}
              </button>
              <button
                type="button"
                disabled={clearingLogs}
                onClick={() => setConfirmClearLogs(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-[380px] overflow-y-auto">
          {(logs || []).length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {lang === 'ar' ? 'لا توجد نشاطات مسجلة حتى الآن.' : 'No activity records yet.'}
            </div>
          ) : (
            <table className="w-full text-xs text-start">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="p-3 font-semibold text-start">{lang === 'ar' ? 'المشرف' : 'Actor'}</th>
                  <th className="p-3 font-semibold text-start">{lang === 'ar' ? 'الإجراء' : 'Action'}</th>
                  <th className="p-3 font-semibold text-start">{lang === 'ar' ? 'التوقيت' : 'Timestamp'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(logs || []).map((item) => (
                  <tr key={item.id}>
                    <td className="p-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-900 dark:text-white">{item.actor_name}</div>
                      <div className="text-[11px] font-mono text-slate-500" dir="ltr">@{item.actor_username}</div>
                    </td>
                    <td className="p-3 text-slate-700 dark:text-slate-300">
                      {lang === 'ar' ? item.summary_ar : item.summary_en}
                    </td>
                    <td className="p-3 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums" dir="ltr">
                      {item.created_at.replace('T', ' ').slice(0, 19)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Quick Change Supervisor Password Modal */}
      {pwdModalSup && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickPasswordChange}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? `تغيير كلمة مرور المشرف: ${pwdModalSup.full_name}` : `Change Password: ${pwdModalSup.full_name}`}
            </h3>
            <p className="text-xs text-slate-500 font-mono" dir="ltr">@{pwdModalSup.username} · {pwdModalSup.email}</p>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New Password'}
              </label>
              <input
                type="text"
                required
                minLength={4}
                dir="ltr"
                value={quickPwd}
                onChange={(e) => setQuickPwd(e.target.value)}
                placeholder="min 4 characters..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPwdModalSup(null)} className="px-4 py-2 text-xs text-slate-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer">
                {lang === 'ar' ? 'حفظ كلمة المرور' : 'Save Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Supervisor Permissions / Gmail / Password Modal */}
      {editSup && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdateSupervisor}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? `تعديل صلاحيات وبيانات: ${editSup.full_name}` : `Edit Permissions & Details: ${editSup.full_name}`}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {labels.fullName}
                </label>
                <input
                  type="text"
                  required
                  value={eName}
                  onChange={(e) => setEName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {labels.username}
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={eUsername}
                  onChange={(e) => setEUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'بريد Gmail للاستعادة' : 'Recovery Gmail'}
                </label>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={eEmail}
                  onChange={(e) => setEEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'رقم الهاتف' : 'Phone Number'}
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={ePhone}
                  onChange={(e) => setEPhone(e.target.value)}
                  placeholder="01012345678"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {lang === 'ar' ? 'الدور ومستوى الصلاحية' : 'Role & Permission Level'}
              </div>
              <div className="flex flex-wrap gap-2">
                {user?.role === 'super_admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setERole('super_admin');
                      setETier('full');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      eRole === 'super_admin'
                        ? 'border-purple-600 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'مشرف عام زيي' : 'Co-Super Admin'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setERole('supervisor');
                    setETier('full');
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    eRole === 'supervisor' && eTier === 'full'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {labels.fullPermissions}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setERole('supervisor');
                    setETier('limited');
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    eRole === 'supervisor' && eTier === 'limited'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {labels.limitedPermissions}
                </button>
              </div>
            </div>

            {eRole === 'supervisor' && eTier === 'limited' && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {permLabels.map((pl) => (
                  <label key={pl.key} className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(ePerms[pl.key])}
                      onChange={(e) => setEPerms((prev) => ({ ...prev, [pl.key]: e.target.checked }))}
                    />
                    <span>{lang === 'ar' ? pl.ar : pl.en}</span>
                  </label>
                ))}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'تغيير كلمة مرور المشرف (اتركه فارغاً للإبقاء على الحالية)' : 'Reset Password (leave empty to keep current)'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={eNewPwd}
                onChange={(e) => setENewPwd(e.target.value)}
                placeholder="New password..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditSup(null)} className="px-4 py-2 text-xs text-slate-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer">
                {lang === 'ar' ? 'حفظ التغييرات' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Passcode Permissions Modal */}
      {editPasscode && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdatePasscode}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'تعديل كود التسجيل وصلاحياته' : 'Edit Passcode & Assigned Permissions'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                dir="ltr"
                value={epCode}
                onChange={(e) => setEpCode(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
              />
              <input
                required
                value={epLabel}
                onChange={(e) => setEpLabel(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEpTier('full')}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  epTier === 'full' ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                {labels.fullPermissions}
              </button>
              <button
                type="button"
                onClick={() => setEpTier('limited')}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  epTier === 'limited' ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                {labels.limitedPermissions}
              </button>
            </div>
            {epTier === 'limited' && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {permLabels.map((pl) => (
                  <label key={pl.key} className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(epPerms[pl.key])}
                      onChange={(e) => setEpPerms((prev) => ({ ...prev, [pl.key]: e.target.checked }))}
                    />
                    <span>{lang === 'ar' ? pl.ar : pl.en}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditPasscode(null)} className="px-4 py-2 text-xs text-slate-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer">
                {lang === 'ar' ? 'حفظ التغييرات' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
