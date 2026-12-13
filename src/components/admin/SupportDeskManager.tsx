import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Code2,
  Headset,
  Image as ImageIcon,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Trash2,
  UserCheck,
  UserPlus,
  MessageSquare,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import { prepareChatAttachment, type PreparedChatAttachment } from '../../lib/chatMedia.ts';
import { subscribeWsEvent } from '../../lib/ws.ts';
import type {
  ChatMessageType,
  StaffDirectoryMember,
  SupervisorActivityLog,
  SupportMessage,
  SupportThread,
} from '../../types.ts';
import { ChatMessageBubble } from '../ChatMessageBubble.tsx';

interface StudentDirEntry {
  id: number;
  full_name: string;
  phone: string | null;
  email: string;
  education_system?: string | null;
  academic_year?: string | null;
}

interface SupportDeskManagerProps {
  onStatsChange?: () => void;
  initialStudentId?: number | null;
  onConsumedInitialStudent?: () => void;
  onOpenStaffChat?: (staffId: number) => void;
}

export const SupportDeskManager: React.FC<SupportDeskManagerProps> = ({
  onStatsChange,
  initialStudentId,
  onConsumedInitialStudent,
  onOpenStaffChat,
}) => {
  const { lang, user, notify, refreshPlatformSettings } = useApp();
  const isSuper = user?.role === 'super_admin';
  const perms = user?.permissions;
  const canManageRouting = Boolean(isSuper || perms?.manage_supervisors);
  const canAudit = Boolean(isSuper || perms?.manage_supervisors);

  const [subTab, setSubTab] = useState<'conversations' | 'audit'>('conversations');
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [staffList, setStaffList] = useState<StaffDirectoryMember[]>([]);
  const [studentsDir, setStudentsDir] = useState<StudentDirEntry[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [startingChat, setStartingChat] = useState(false);
  const [defaultAssigneeId, setDefaultAssigneeId] = useState<string>('');
  const [applyToUnassigned, setApplyToUnassigned] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);

  const [selectedThreadId, setSelectedThreadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unread' | 'open' | 'resolved'>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');

  const [auditLogs, setAuditLogs] = useState<SupervisorActivityLog[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [loadingAudit, setLoadingAudit] = useState(false);

  const [text, setText] = useState('');
  const [isCodeMode, setIsCodeMode] = useState(false);
  const [pendingAttach, setPendingAttach] = useState<PreparedChatAttachment | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmDeleteThreadId, setConfirmDeleteThreadId] = useState<number | null>(null);
  const [confirmClearAllThreads, setConfirmClearAllThreads] = useState(false);
  const [confirmClearAudit, setConfirmClearAudit] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedThreadIdRef = useRef<number | null>(null);
  selectedThreadIdRef.current = selectedThreadId;

  const loadThreadsAndDirectory = async (keepSelection = true) => {
    try {
      const [threadsRes, dirRes, stuDirRes] = await Promise.all([
        apiFetch<{ threads: SupportThread[]; default_support_assignee_id: string }>(
          '/api/staff/support/threads'
        ),
        apiFetch<{ staff: StaffDirectoryMember[] }>('/api/staff/directory'),
        apiFetch<{ students: StudentDirEntry[] }>('/api/staff/students-directory'),
      ]);
      const list = threadsRes.threads || [];
      setThreads(list);
      setDefaultAssigneeId(threadsRes.default_support_assignee_id || '');
      setStaffList((dirRes.staff || []).filter((s) => !s.is_blocked));
      setStudentsDir(stuDirRes.students || []);
      if (!keepSelection || !selectedThreadIdRef.current) {
        if (list.length > 0 && !initialStudentId) setSelectedThreadId(list[0].id);
      } else if (
        selectedThreadIdRef.current &&
        !list.some((t) => t.id === selectedThreadIdRef.current)
      ) {
        setSelectedThreadId(list[0]?.id ?? null);
      }
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoadingThreads(false);
    }
  };

  const handleStartChatWithStudent = async (studentId: number) => {
    setStartingChat(true);
    try {
      const res = await apiFetch<{ thread: SupportThread }>('/api/staff/support/start', {
        method: 'POST',
        body: JSON.stringify({ student_id: studentId }),
      });
      if (res.thread) {
        setThreads((prev) => [res.thread, ...prev.filter((t) => t.id !== res.thread.id)]);
        setSelectedThreadId(res.thread.id);
        setSubTab('conversations');
        setPickerOpen(false);
        setPickerSearch('');
        onStatsChange?.();
      }
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setStartingChat(false);
    }
  };

  const loadThreadMessages = async (threadId: number) => {
    setLoadingMessages(true);
    try {
      const res = await apiFetch<{ thread: SupportThread; messages: SupportMessage[] }>(
        `/api/staff/support/threads/${threadId}/messages`
      );
      setMessages(res.messages || []);
      if (res.thread) {
        setThreads((prev) => prev.map((t) => (t.id === res.thread.id ? res.thread : t)));
      }
      onStatsChange?.();
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoadingMessages(false);
    }
  };

  const loadAudit = async () => {
    if (!canAudit) return;
    setLoadingAudit(true);
    try {
      const res = await apiFetch<{ logs: SupervisorActivityLog[] }>('/api/admin/support/audit');
      setAuditLogs(res.logs || []);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoadingAudit(false);
    }
  };

  useEffect(() => {
    loadThreadsAndDirectory(false);
  }, []);

  useEffect(() => {
    if (initialStudentId) {
      handleStartChatWithStudent(initialStudentId);
      onConsumedInitialStudent?.();
    }
  }, [initialStudentId]);

  useEffect(() => {
    if (selectedThreadId) {
      loadThreadMessages(selectedThreadId);
    } else {
      setMessages([]);
    }
  }, [selectedThreadId]);

  useEffect(() => {
    if (subTab === 'audit' && canAudit) {
      loadAudit();
    }
  }, [subTab, canAudit]);

  useEffect(() => {
    return subscribeWsEvent((ev) => {
      if (ev.type === 'ws:reconnected') {
        loadThreadsAndDirectory(true);
        if (selectedThreadIdRef.current) {
          loadThreadMessages(selectedThreadIdRef.current);
        }
        return;
      }

      if (ev.type === 'support:default_updated') {
        setDefaultAssigneeId(ev.default_support_assignee_id || '');
        return;
      }

      if (ev.type === 'support:thread_updated' && ev.thread) {
        const updated: SupportThread = ev.thread;
        setThreads((prev) => {
          const exists = prev.some((t) => t.id === updated.id);
          return exists ? prev.map((t) => (t.id === updated.id ? updated : t)) : [updated, ...prev];
        });
        return;
      }

      if (ev.type === 'support:thread_deleted' && ev.threadId) {
        setThreads((prev) => {
          const next = prev.filter((t) => t.id !== ev.threadId);
          if (selectedThreadIdRef.current === ev.threadId) {
            setSelectedThreadId(next[0]?.id ?? null);
            setMessages([]);
          }
          return next;
        });
        onStatsChange?.();
        return;
      }

      if (ev.type === 'support:threads_cleared') {
        setThreads([]);
        setSelectedThreadId(null);
        setMessages([]);
        onStatsChange?.();
        return;
      }

      if (ev.type === 'support:message' && ev.thread && ev.message) {
        const incomingThread: SupportThread = ev.thread;
        const incomingMsg: SupportMessage = ev.message;
        const isCurrentlyOpen = selectedThreadIdRef.current === incomingThread.id;

        setThreads((prev) => {
          const without = prev.filter((t) => t.id !== incomingThread.id);
          const patched = isCurrentlyOpen
            ? { ...incomingThread, unread_for_staff: 0 }
            : incomingThread;
          return [patched, ...without];
        });

        if (isCurrentlyOpen) {
          setMessages((prev) =>
            prev.some((m) => m.id === incomingMsg.id) ? prev : [...prev, incomingMsg]
          );
          if (incomingMsg.sender_role === 'student') {
            apiFetch(`/api/staff/support/threads/${incomingThread.id}/messages`).catch(() => {});
          }
        }
        onStatsChange?.();
      }
    });
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedThreadId]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) || null,
    [threads, selectedThreadId]
  );

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((th) => {
      if (statusFilter === 'unread' && th.unread_for_staff <= 0) return false;
      if (statusFilter === 'open' && th.status !== 'open') return false;
      if (statusFilter === 'resolved' && th.status !== 'resolved') return false;
      if (assigneeFilter === 'unassigned' && th.assigned_supervisor_id !== null) return false;
      if (
        assigneeFilter !== 'all' &&
        assigneeFilter !== 'unassigned' &&
        String(th.assigned_supervisor_id || '') !== assigneeFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${th.student_name} ${th.student_phone || ''} ${th.student_email} ${th.last_message_preview}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [threads, searchQuery, statusFilter, assigneeFilter]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((l) =>
      `${l.actor_name} ${l.actor_username} ${l.summary_ar} ${l.summary_en}`.toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const filteredPickerStudents = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return studentsDir.slice(0, 40);
    return studentsDir
      .filter((s) =>
        `${s.full_name} ${s.phone || ''} ${s.email}`.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [studentsDir, pickerSearch]);

  const handleSaveDefaultAssignee = async () => {
    setSavingDefault(true);
    try {
      await apiFetch('/api/admin/support/default-assignee', {
        method: 'PUT',
        body: JSON.stringify({
          assigned_supervisor_id: defaultAssigneeId || null,
          apply_to_unassigned: applyToUnassigned,
        }),
      });
      setApplyToUnassigned(false);
      await Promise.all([loadThreadsAndDirectory(true), refreshPlatformSettings()]);
      notify(
        lang === 'ar'
          ? 'تم حفظ المسؤول التلقائي عن الرد على دردشات الطلاب'
          : 'Default support responder updated',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSavingDefault(false);
    }
  };

  const handleAssignThread = async (threadId: number, supervisorIdRaw: string) => {
    try {
      const res = await apiFetch<{ thread: SupportThread }>(
        `/api/admin/support/threads/${threadId}/assign`,
        {
          method: 'PUT',
          body: JSON.stringify({
            assigned_supervisor_id: supervisorIdRaw ? Number(supervisorIdRaw) : null,
          }),
        }
      );
      if (res.thread) {
        setThreads((prev) => prev.map((t) => (t.id === res.thread.id ? res.thread : t)));
      }
      notify(
        lang === 'ar' ? 'تم تحديث المشرف المسؤول عن هذه المحادثة' : 'Thread responder updated',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleToggleStatus = async (thread: SupportThread) => {
    const nextStatus = thread.status === 'resolved' ? 'open' : 'resolved';
    try {
      const res = await apiFetch<{ thread: SupportThread }>(
        `/api/staff/support/threads/${thread.id}/status`,
        {
          method: 'PUT',
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      if (res.thread) {
        setThreads((prev) => prev.map((t) => (t.id === res.thread.id ? res.thread : t)));
      }
      notify(
        nextStatus === 'resolved'
          ? lang === 'ar'
            ? 'تم وضع علامة تم الحل على المحادثة'
            : 'Marked as resolved'
          : lang === 'ar'
            ? 'تمت إعادة فتح المحادثة'
            : 'Conversation reopened',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteThread = async (threadId: number) => {
    try {
      await apiFetch(`/api/admin/support/threads/${threadId}`, { method: 'DELETE' });
      setConfirmDeleteThreadId(null);
      setThreads((prev) => {
        const next = prev.filter((t) => t.id !== threadId);
        if (selectedThreadId === threadId) {
          setSelectedThreadId(next[0]?.id ?? null);
          setMessages([]);
        }
        return next;
      });
      onStatsChange?.();
      notify(lang === 'ar' ? 'تم حذف سجل المحادثة بنجاح' : 'Support chat deleted', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleClearAllThreads = async () => {
    try {
      await apiFetch('/api/admin/support/threads', { method: 'DELETE' });
      setConfirmClearAllThreads(false);
      setThreads([]);
      setSelectedThreadId(null);
      setMessages([]);
      onStatsChange?.();
      notify(lang === 'ar' ? 'تم حذف جميع سجلات دردشات الطلاب' : 'All student chats cleared', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleClearAuditLogs = async () => {
    try {
      await apiFetch('/api/admin/support/audit', { method: 'DELETE' });
      setConfirmClearAudit(false);
      setAuditLogs([]);
      notify(lang === 'ar' ? 'تم حذف سجل مراقبة الدردشات' : 'Chat audit log cleared', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const prepared = await prepareChatAttachment(file);
      setPendingAttach(prepared);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    try {
      const prepared = await prepareChatAttachment(file);
      setPendingAttach(prepared);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleSendReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeThread || sending) return;
    const cleanBody = text.trim();
    if (!cleanBody && !pendingAttach) return;

    const msgType: ChatMessageType = isCodeMode
      ? 'code'
      : pendingAttach
        ? pendingAttach.msgType
        : 'text';

    setSending(true);
    try {
      const res = await apiFetch<{ thread: SupportThread; message: SupportMessage }>(
        `/api/staff/support/threads/${activeThread.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            message_type: msgType,
            body: cleanBody,
            attachment_name: pendingAttach?.attachmentName || '',
            attachment_data: pendingAttach?.attachmentData || '',
          }),
        }
      );
      if (res.thread) {
        setThreads((prev) => [res.thread, ...prev.filter((t) => t.id !== res.thread.id)]);
      }
      if (res.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
      setText('');
      setPendingAttach(null);
      setIsCodeMode(false);
      onStatsChange?.();
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Default Support Responder Configuration (Admin / Manage Supervisors) */}
      {canManageRouting && (
        <div className="rounded-2xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <Settings2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {lang === 'ar'
                    ? 'تحديد المشرف المسؤول تلقائياً عن الرد على دردشات الطلاب'
                    : 'Default Auto-Responder for Student Support Chats'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'عند بدء أي طالب لمحادثة جديدة يتم توجيهها تلقائياً للحساب المختار هنا، ويمكنك تغيير المسؤول لكل طالب على حدة.'
                    : 'New student support conversations route automatically to the selected account, and you can override per student below.'}
                </p>
              </div>
            </div>

            {canAudit && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSubTab('conversations')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    subTab === 'conversations'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Headset className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'المحادثات' : 'Conversations'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('audit')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    subTab === 'audit'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'سجل ما فعله الطالب والمشرف' : 'Full Activity Audit'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col md:flex-row md:items-center gap-3 pt-1">
            <select
              value={defaultAssigneeId}
              onChange={(e) => setDefaultAssigneeId(e.target.value)}
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm font-medium"
            >
              <option value="">
                {lang === 'ar'
                  ? 'الإدارة وأي مشرف لديه صلاحية الدعم (افتراضي عام)'
                  : 'Admin & Any Authorized Staff'}
              </option>
              {staffList.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.full_name} (@{s.username}) —{' '}
                  {s.role === 'super_admin'
                    ? lang === 'ar'
                      ? 'الإدارة'
                      : 'Admin'
                    : lang === 'ar'
                      ? 'مشرف'
                      : 'Supervisor'}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applyToUnassigned}
                onChange={(e) => setApplyToUnassigned(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>
                {lang === 'ar'
                  ? 'تطبيق على المحادثات غير المعيّنة حالياً'
                  : 'Apply to unassigned threads'}
              </span>
            </label>

            <button
              type="button"
              disabled={savingDefault}
              onClick={handleSaveDefaultAssignee}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              {savingDefault ? '...' : lang === 'ar' ? 'حفظ المسؤول التلقائي' : 'Save Default'}
            </button>
          </div>
        </div>
      )}

      {subTab === 'audit' && canAudit ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-600" />
                <span>
                  {lang === 'ar'
                    ? 'سجل مراقبة الدردشات والمهام (ما فعله الطالب والمشرف)'
                    : 'Chat & Task Activity Audit Log'}
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'يعرض كافة رسائل الطلاب وردود المشرفين وتغييرات التوجيه والمحادثات الداخلية وتحديثات المهام.'
                  : 'Tracks all student messages, supervisor replies, routing assignments, internal messages, and task updates.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder={lang === 'ar' ? 'بحث بالاسم أو الحدث...' : 'Search logs...'}
                  className="ps-8 pe-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={loadAudit}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {lang === 'ar' ? 'تحديث' : 'Refresh'}
              </button>
              {canManageRouting && auditLogs.length > 0 && (
                confirmClearAudit ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleClearAuditLogs}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      {lang === 'ar' ? 'تأكيد حذف السجل' : 'Confirm Clear'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAudit(false)}
                      className="px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAudit(true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'حذف السجل' : 'Clear Log'}</span>
                  </button>
                )
              )}
            </div>
          </div>

          {loadingAudit ? (
            <div className="h-40 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ) : filteredAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              {lang === 'ar' ? 'لا توجد أنشطة مسجلة بعد.' : 'No recorded activities yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {filteredAuditLogs.map((log) => (
                <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">{log.actor_name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        {log.actor_role === 'student'
                          ? lang === 'ar'
                            ? 'طالب'
                            : 'Student'
                          : log.actor_role === 'super_admin'
                            ? lang === 'ar'
                              ? 'الإدارة'
                              : 'Admin'
                            : lang === 'ar'
                              ? 'مشرف'
                              : 'Supervisor'}
                      </span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300">
                      {lang === 'ar' ? log.summary_ar : log.summary_en}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums shrink-0" dir="ltr">
                    {log.created_at}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Threads list */}
          <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-[620px] overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Headset className="w-4 h-4 text-blue-600" />
                  <span>{lang === 'ar' ? 'دردشات دعم الطلاب' : 'Student Support Threads'}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setPickerOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'مراسلة طالب بالاسم' : 'Chat Student'}</span>
                </button>
              </div>

              {pickerOpen && (
                <div className="p-2.5 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-blue-900 dark:text-blue-200">
                      {lang === 'ar' ? 'اختر طالباً لمحادثته منفرداً:' : 'Pick a student to chat 1-on-1:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickerOpen(false)}
                      className="text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder={lang === 'ar' ? 'اكتب اسم الطالب أو رقمه...' : 'Search student name or phone...'}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs"
                  />
                  <div className="max-h-44 overflow-y-auto divide-y divide-blue-100 dark:divide-blue-900/50 rounded-lg border border-blue-100 dark:border-blue-900 bg-white dark:bg-slate-900">
                    {filteredPickerStudents.length === 0 ? (
                      <div className="p-3 text-center text-[11px] text-slate-500">
                        {lang === 'ar' ? 'لا يوجد طلاب مطابقون' : 'No matching students'}
                      </div>
                    ) : (
                      filteredPickerStudents.map((stu) => (
                        <button
                          key={stu.id}
                          type="button"
                          disabled={startingChat}
                          onClick={() => handleStartChatWithStudent(stu.id)}
                          className="w-full text-start px-3 py-2 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white truncate">{stu.full_name}</div>
                            <div className="text-[10px] text-slate-500 tabular-nums" dir="ltr">
                              {stu.phone || stu.email}
                            </div>
                          </div>
                          <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                            {stu.academic_year
                              ? lang === 'ar'
                                ? `الصف ${stu.academic_year}`
                                : `Yr ${stu.academic_year}`
                              : lang === 'ar'
                                ? 'فتح محادثة'
                                : 'Chat'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={lang === 'ar' ? 'بحث باسم الطالب أو الهاتف...' : 'Search student...'}
                  className="w-full ps-8 pe-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(['all', 'unread', 'open', 'resolved'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      statusFilter === st
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {st === 'all'
                      ? lang === 'ar'
                        ? 'الكل'
                        : 'All'
                      : st === 'unread'
                        ? lang === 'ar'
                          ? 'غير مقروء'
                          : 'Unread'
                        : st === 'open'
                          ? lang === 'ar'
                            ? 'مفتوحة'
                            : 'Open'
                          : lang === 'ar'
                            ? 'تم الحل'
                            : 'Resolved'}
                  </button>
                ))}
              </div>

              {canManageRouting && (
                <select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                >
                  <option value="all">{lang === 'ar' ? 'كل المسؤولين' : 'All assignees'}</option>
                  <option value="unassigned">{lang === 'ar' ? 'غير معيّنة (عام)' : 'Unassigned'}</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {loadingThreads ? (
                <div className="p-4 space-y-3">
                  <div className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  <div className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                </div>
              ) : (filteredThreads || []).length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? 'لا توجد محادثات مطابقة حالياً.' : 'No matching support threads.'}
                </div>
              ) : (
                (filteredThreads || []).map((th) => {
                  const selected = th.id === selectedThreadId;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => setSelectedThreadId(th.id)}
                      className={`w-full text-start p-3.5 transition-colors cursor-pointer space-y-1.5 ${
                        selected
                          ? 'bg-blue-50/80 dark:bg-blue-950/35 border-s-4 border-blue-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                          {th.student_name}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {th.unread_for_staff > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                              {th.unread_for_staff}
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              th.status === 'resolved'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            }`}
                          >
                            {th.status === 'resolved'
                              ? lang === 'ar'
                                ? 'محلولة'
                                : 'Resolved'
                              : lang === 'ar'
                                ? 'مفتوحة'
                                : 'Open'}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {th.last_message_preview || '—'}
                      </p>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span className="inline-flex items-center gap-1 truncate">
                          <UserCheck className="w-3 h-3 text-blue-500 shrink-0" />
                          <span>
                            {th.assigned_supervisor_name ||
                              (lang === 'ar' ? 'الإدارة / أي مشرف' : 'General Support')}
                          </span>
                        </span>
                        {th.student_phone && (
                          <span className="tabular-nums" dir="ltr">
                            {th.student_phone}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {canManageRouting && threads.length > 0 && (
              <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70">
                {confirmClearAllThreads ? (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleClearAllThreads}
                      className="flex-1 py-1.5 px-3 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                    >
                      {lang === 'ar' ? 'تأكيد حذف كل دردشات الطلاب' : 'Confirm Clear All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAllThreads(false)}
                      className="px-3 py-1.5 text-xs text-slate-500 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAllThreads(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'حذف كل سجلات دردشات الطلاب' : 'Delete All Student Chats'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Active conversation panel */}
          <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-[620px] overflow-hidden">
            {!activeThread ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500 dark:text-slate-400 space-y-2">
                <Headset className="w-10 h-10 text-slate-300 dark:text-slate-700" />
                <p className="text-sm font-semibold">
                  {lang === 'ar' ? 'اختر محادثة طالب للرد والمتابعة' : 'Select a student conversation to reply'}
                </p>
              </div>
            ) : (
              <>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                        {activeThread.student_name}
                      </h3>
                      {activeThread.student_phone && (
                        <span className="text-xs text-slate-500 tabular-nums" dir="ltr">
                          {activeThread.student_phone}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {activeThread.assigned_supervisor_name
                        ? lang === 'ar'
                          ? `المسؤول عن الرد: ${activeThread.assigned_supervisor_name}`
                          : `Assigned to: ${activeThread.assigned_supervisor_name}`
                        : lang === 'ar'
                          ? 'المسؤول عن الرد: الإدارة وأي مشرف متاح'
                          : 'Assigned to: Admin & any available staff'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canManageRouting && (
                      <select
                        value={activeThread.assigned_supervisor_id ? String(activeThread.assigned_supervisor_id) : ''}
                        onChange={(e) => handleAssignThread(activeThread.id, e.target.value)}
                        title={lang === 'ar' ? 'تحديد من يرد على هذا الطالب' : 'Assign responder'}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                      >
                        <option value="">
                          {lang === 'ar' ? 'توجيه: الإدارة / أي مشرف' : 'Route: All Staff'}
                        </option>
                        {staffList.map((s) => (
                          <option key={s.id} value={String(s.id)}>
                            {lang === 'ar' ? `يرد عليه: ${s.full_name}` : `Assign: ${s.full_name}`}
                          </option>
                        ))}
                      </select>
                    )}

                    {onOpenStaffChat &&
                      activeThread.assigned_supervisor_id &&
                      activeThread.assigned_supervisor_id !== user?.id && (
                        <button
                          type="button"
                          onClick={() => onOpenStaffChat(activeThread.assigned_supervisor_id!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-xs font-semibold cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'مراسلة المشرف' : 'Chat Supervisor'}</span>
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={() => handleToggleStatus(activeThread)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                        activeThread.status === 'resolved'
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      {activeThread.status === 'resolved' ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'إعادة فتح' : 'Reopen'}</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'إنهاء / تم الحل' : 'Resolve'}</span>
                        </>
                      )}
                    </button>

                    {canManageRouting && (
                      confirmDeleteThreadId === activeThread.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteThread(activeThread.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            {lang === 'ar' ? 'تأكيد الحذف' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteThreadId(null)}
                            className="px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
                          >
                            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteThreadId(activeThread.id)}
                          title={lang === 'ar' ? 'حذف سجل هذه المحادثة' : 'Delete this chat log'}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'حذف المحادثة' : 'Delete'}</span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
                  {loadingMessages ? (
                    <div className="space-y-3">
                      <div className="h-12 w-2/3 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
                      <div className="h-12 w-1/2 ms-auto rounded-2xl bg-blue-100 dark:bg-blue-950/40 animate-pulse" />
                    </div>
                  ) : (
                    (messages || []).map((msg) => (
                      <ChatMessageBubble
                        key={msg.id}
                        message={msg}
                        isOwn={msg.sender_id === user?.id}
                        lang={lang}
                        showSenderName
                      />
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {pendingAttach && (
                  <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {pendingAttach.msgType === 'image' ? (
                        <img
                          src={pendingAttach.attachmentData}
                          alt={pendingAttach.attachmentName}
                          className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <Paperclip className="w-4 h-4 text-blue-600 shrink-0" />
                      )}
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate" dir="ltr">
                        {pendingAttach.attachmentName}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingAttach(null)}
                      className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <form
                  onSubmit={handleSendReply}
                  className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={handleFilePick}
                    />
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.txt,.zip,.rar,.doc,.docx,.json,.css,.js,.py"
                      className="hidden"
                      onChange={handleFilePick}
                    />
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title={lang === 'ar' ? 'إرسال صورة' : 'Send image'}
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title={lang === 'ar' ? 'إرفاق ملف' : 'Attach file'}
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCodeMode((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        isCodeMode
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'كود' : 'Code'}</span>
                    </button>
                  </div>

                  <div className="flex items-end gap-2">
                    <textarea
                      rows={isCodeMode ? 3 : 1}
                      dir={isCodeMode ? 'ltr' : 'auto'}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      onPaste={handlePaste}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !isCodeMode) {
                          e.preventDefault();
                          handleSendReply();
                        }
                      }}
                      placeholder={
                        isCodeMode
                          ? '// Code reply...'
                          : lang === 'ar'
                            ? `اكتب ردك على ${activeThread.student_name}...`
                            : `Reply to ${activeThread.student_name}...`
                      }
                      className={`flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                        isCodeMode ? 'font-mono' : ''
                      }`}
                    />
                    <button
                      type="submit"
                      disabled={sending || (!text.trim() && !pendingAttach)}
                      className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white cursor-pointer shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
