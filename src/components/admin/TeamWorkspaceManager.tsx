import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Code2,
  Image as ImageIcon,
  Mail,
  MessageCircle,
  MessageSquare,
  Paperclip,
  Phone,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import { prepareChatAttachment, type PreparedChatAttachment } from '../../lib/chatMedia.ts';
import { subscribeWsEvent } from '../../lib/ws.ts';
import type {
  ChatMessageType,
  StaffChatMessage,
  StaffDirectoryMember,
  SupervisorTask,
  TaskPriority,
  TaskStatus,
} from '../../types.ts';
import { ChatMessageBubble } from '../ChatMessageBubble.tsx';

interface TeamWorkspaceManagerProps {
  onStatsChange?: () => void;
  initialPeerId?: number | null;
  onConsumedInitialPeer?: () => void;
}

function buildStaffWhatsAppLink(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) return `https://wa.me/2${digits}`;
  return `https://wa.me/${digits}`;
}

function getPreviewSnippet(msg: StaffChatMessage): string {
  if (msg.body?.trim()) return msg.body.trim().slice(0, 70);
  if (msg.message_type === 'image') return '📷 صورة مرفقة';
  if (msg.message_type === 'code') return '💻 كود برمجي';
  if (msg.attachment_name) return `📎 ${msg.attachment_name.slice(0, 45)}`;
  return 'رسالة';
}

export const TeamWorkspaceManager: React.FC<TeamWorkspaceManagerProps> = ({
  onStatsChange,
  initialPeerId,
  onConsumedInitialPeer,
}) => {
  const { lang, user, notify } = useApp();
  const isManager = Boolean(user?.role === 'super_admin' || user?.permissions.manage_supervisors);

  const [subTab, setSubTab] = useState<'chat' | 'tasks'>('chat');
  const [staffList, setStaffList] = useState<StaffDirectoryMember[]>([]);
  const [groupLastMsg, setGroupLastMsg] = useState<{ preview: string; created_at: string } | null>(null);
  const [peerSearch, setPeerSearch] = useState('');

  // Staff Chat State
  const [activePeer, setActivePeer] = useState<'group' | number>('group');
  const [chatMessages, setChatMessages] = useState<StaffChatMessage[]>([]);
  const [unreadByPeer, setUnreadByPeer] = useState<Record<number, number>>({});
  const [loadingChat, setLoadingChat] = useState(true);
  const [chatText, setChatText] = useState('');
  const [isCodeMode, setIsCodeMode] = useState(false);
  const [pendingAttach, setPendingAttach] = useState<PreparedChatAttachment | null>(null);
  const [sendingChat, setSendingChat] = useState(false);
  const [confirmClearPeer, setConfirmClearPeer] = useState(false);
  const [confirmClearAllStaff, setConfirmClearAllStaff] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activePeerRef = useRef<'group' | number>('group');
  activePeerRef.current = activePeer;

  // Supervisor Tasks State
  const [tasks, setTasks] = useState<SupervisorTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [taskAssigneeFilter, setTaskAssigneeFilter] = useState<string>('all');
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | TaskStatus>('all');
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Create Task Form
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [tAssignee, setTAssignee] = useState<string>('');
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [tPriority, setTPriority] = useState<TaskPriority>('medium');
  const [tDueDate, setTDueDate] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  const loadDirectoryAndUnread = async () => {
    try {
      const [dirRes, unreadRes] = await Promise.all([
        apiFetch<{
          staff: StaffDirectoryMember[];
          group_last_message?: { preview: string; created_at: string } | null;
        }>('/api/staff/directory'),
        apiFetch<{ total: number; byPeer: Record<number, number> }>('/api/staff/chat/unread'),
      ]);
      const list = (dirRes.staff || []).filter((s) => !s.is_blocked);
      setStaffList(list);
      setGroupLastMsg(dirRes.group_last_message || null);
      setUnreadByPeer(unreadRes.byPeer || {});
      if (!tAssignee && list.length > 0) {
        const firstOther = list.find((s) => s.id !== user?.id) || list[0];
        if (firstOther) setTAssignee(String(firstOther.id));
      }
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const loadChatMessages = async (peer: 'group' | number) => {
    setLoadingChat(true);
    try {
      const q = peer === 'group' ? 'group' : String(peer);
      const res = await apiFetch<{ messages: StaffChatMessage[] }>(
        `/api/staff/chat/messages?peer_id=${encodeURIComponent(q)}`
      );
      setChatMessages(res.messages || []);
      if (typeof peer === 'number') {
        setUnreadByPeer((prev) => {
          const copy = { ...prev };
          delete copy[peer];
          return copy;
        });
        onStatsChange?.();
      }
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoadingChat(false);
    }
  };

  const loadTasks = async () => {
    setLoadingTasks(true);
    try {
      const res = await apiFetch<{ tasks: SupervisorTask[] }>('/api/staff/tasks');
      const list = res.tasks || [];
      setTasks(list);
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const t of list) {
          if (next[t.id] === undefined) next[t.id] = t.supervisor_note || '';
        }
        return next;
      });
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoadingTasks(false);
    }
  };

  useEffect(() => {
    loadDirectoryAndUnread();
    loadTasks();
  }, []);

  useEffect(() => {
    if (initialPeerId && initialPeerId !== user?.id) {
      setSubTab('chat');
      setActivePeer(initialPeerId);
      onConsumedInitialPeer?.();
    }
  }, [initialPeerId, user?.id]);

  useEffect(() => {
    setConfirmClearPeer(false);
    loadChatMessages(activePeer);
  }, [activePeer]);

  useEffect(() => {
    if (!user) return;
    return subscribeWsEvent((ev) => {
      if (ev.type === 'ws:reconnected') {
        loadDirectoryAndUnread();
        loadChatMessages(activePeerRef.current);
        loadTasks();
        return;
      }

      if (ev.type === 'staff:message' && ev.message) {
        const msg: StaffChatMessage = ev.message;
        const peer = activePeerRef.current;
        const isGroupMsg = msg.recipient_id === null;
        const snippet = getPreviewSnippet(msg);
        if (isGroupMsg) {
          setGroupLastMsg({
            preview: `${msg.sender_name}: ${snippet}`,
            created_at: msg.created_at,
          });
        } else {
          const otherId = msg.sender_id === user.id ? msg.recipient_id : msg.sender_id;
          if (otherId) {
            setStaffList((prev) =>
              prev.map((m) =>
                m.id === otherId
                  ? { ...m, last_message_preview: snippet, last_message_at: msg.created_at }
                  : m
              )
            );
          }
        }

        const matchesCurrentPeer =
          (peer === 'group' && isGroupMsg) ||
          (typeof peer === 'number' &&
            !isGroupMsg &&
            ((msg.sender_id === peer && msg.recipient_id === user.id) ||
              (msg.sender_id === user.id && msg.recipient_id === peer)));

        if (matchesCurrentPeer) {
          setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (!isGroupMsg && msg.sender_id !== user.id) {
            apiFetch(`/api/staff/chat/messages?peer_id=${msg.sender_id}`).catch(() => {});
          }
        } else if (!isGroupMsg && msg.recipient_id === user.id && msg.sender_id !== user.id) {
          setUnreadByPeer((prev) => ({
            ...prev,
            [msg.sender_id]: (prev[msg.sender_id] || 0) + 1,
          }));
          onStatsChange?.();
        }
      }

      if (ev.type === 'staff:chat_cleared') {
        const peer = activePeerRef.current;
        if (ev.peerId === 'all') {
          setChatMessages([]);
          setUnreadByPeer({});
          setGroupLastMsg(null);
          setStaffList((prev) =>
            prev.map((m) => ({ ...m, last_message_preview: null, last_message_at: null }))
          );
          onStatsChange?.();
        } else {
          if (ev.peerId === 'group') {
            setGroupLastMsg(null);
          } else {
            setStaffList((prev) =>
              prev.map((m) =>
                String(m.id) === ev.peerId
                  ? { ...m, last_message_preview: null, last_message_at: null }
                  : m
              )
            );
          }
          if (
            (ev.peerId === 'group' && peer === 'group') ||
            (typeof peer === 'number' && String(peer) === ev.peerId)
          ) {
            setChatMessages([]);
          }
        }
      }

      if (ev.type === 'task:updated' && ev.task) {
        const incoming: SupervisorTask = ev.task;
        if (!isManager && incoming.assigned_to !== user.id) return;
        setTasks((prev) => {
          const exists = prev.some((t) => t.id === incoming.id);
          return exists ? prev.map((t) => (t.id === incoming.id ? incoming : t)) : [incoming, ...prev];
        });
        setNoteDrafts((prev) => ({ ...prev, [incoming.id]: incoming.supervisor_note || '' }));
        loadDirectoryAndUnread();
        onStatsChange?.();
      }

      if (ev.type === 'task:deleted' && ev.taskId) {
        setTasks((prev) => prev.filter((t) => t.id !== ev.taskId));
        loadDirectoryAndUnread();
        onStatsChange?.();
      }
    });
  }, [user?.id, isManager]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length, activePeer]);

  const otherStaff = useMemo(() => {
    const base = staffList.filter((s) => s.id !== user?.id);
    const q = peerSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((s) =>
      `${s.full_name} ${s.username} ${s.phone || ''}`.toLowerCase().includes(q)
    );
  }, [staffList, user?.id, peerSearch]);

  const activePeerObj = useMemo(
    () => (typeof activePeer === 'number' ? staffList.find((s) => s.id === activePeer) || null : null),
    [activePeer, staffList]
  );

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (taskAssigneeFilter !== 'all' && String(t.assigned_to) !== taskAssigneeFilter) return false;
      if (taskStatusFilter !== 'all' && t.status !== taskStatusFilter) return false;
      return true;
    });
  }, [tasks, taskAssigneeFilter, taskStatusFilter]);

  const totalUnreadDm = Object.values(unreadByPeer).reduce((acc, n) => acc + n, 0);
  const openTasksCount = tasks.filter((t) => t.status !== 'completed').length;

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

  const handleSendChat = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (sendingChat) return;
    const cleanBody = chatText.trim();
    if (!cleanBody && !pendingAttach) return;

    const msgType: ChatMessageType = isCodeMode
      ? 'code'
      : pendingAttach
        ? pendingAttach.msgType
        : 'text';

    setSendingChat(true);
    try {
      const res = await apiFetch<{ message: StaffChatMessage }>('/api/staff/chat/messages', {
        method: 'POST',
        body: JSON.stringify({
          recipient_id: activePeer === 'group' ? null : activePeer,
          message_type: msgType,
          body: cleanBody,
          attachment_name: pendingAttach?.attachmentName || '',
          attachment_data: pendingAttach?.attachmentData || '',
        }),
      });
      if (res.message) {
        setChatMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
        const snippet = getPreviewSnippet(res.message);
        if (activePeer === 'group') {
          setGroupLastMsg({
            preview: `${res.message.sender_name}: ${snippet}`,
            created_at: res.message.created_at,
          });
        } else {
          setStaffList((prev) =>
            prev.map((m) =>
              m.id === activePeer
                ? { ...m, last_message_preview: snippet, last_message_at: res.message.created_at }
                : m
            )
          );
        }
      }
      setChatText('');
      setPendingAttach(null);
      setIsCodeMode(false);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSendingChat(false);
    }
  };

  const handleClearCurrentStaffChat = async () => {
    try {
      const q = activePeer === 'group' ? 'group' : String(activePeer);
      await apiFetch(`/api/admin/staff/chat/messages?peer_id=${encodeURIComponent(q)}`, {
        method: 'DELETE',
      });
      setChatMessages([]);
      if (activePeer === 'group') {
        setGroupLastMsg(null);
      } else {
        setStaffList((prev) =>
          prev.map((m) =>
            m.id === activePeer ? { ...m, last_message_preview: null, last_message_at: null } : m
          )
        );
      }
      setConfirmClearPeer(false);
      notify(lang === 'ar' ? 'تم حذف سجل هذه المحادثة' : 'Chat log cleared', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleClearAllStaffChats = async () => {
    try {
      await apiFetch('/api/admin/staff/chat/messages?peer_id=all', { method: 'DELETE' });
      setChatMessages([]);
      setUnreadByPeer({});
      setGroupLastMsg(null);
      setStaffList((prev) =>
        prev.map((m) => ({ ...m, last_message_preview: null, last_message_at: null }))
      );
      setConfirmClearAllStaff(false);
      onStatsChange?.();
      notify(lang === 'ar' ? 'تم حذف جميع سجلات الدردشة الداخلية للفريق' : 'All staff chat logs cleared', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tAssignee || !tTitle.trim()) return;
    setCreatingTask(true);
    try {
      const res = await apiFetch<{ task: SupervisorTask }>('/api/admin/tasks', {
        method: 'POST',
        body: JSON.stringify({
          assigned_to: Number(tAssignee),
          title: tTitle.trim(),
          description: tDesc.trim(),
          priority: tPriority,
          due_date: tDueDate || null,
        }),
      });
      if (res.task) {
        setTasks((prev) =>
          prev.some((t) => t.id === res.task.id) ? prev : [res.task, ...prev]
        );
      }
      setTTitle('');
      setTDesc('');
      setTPriority('medium');
      setTDueDate('');
      setNewTaskOpen(false);
      onStatsChange?.();
      notify(lang === 'ar' ? 'تم إرسال المهمة للمشرف بنجاح' : 'Task assigned successfully', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setCreatingTask(false);
    }
  };

  const handleUpdateTask = async (taskId: number, status?: TaskStatus, saveNote = false) => {
    try {
      const payload: Record<string, any> = {};
      if (status) payload.status = status;
      if (saveNote) payload.supervisor_note = noteDrafts[taskId] ?? '';
      const res = await apiFetch<{ task: SupervisorTask }>(`/api/staff/tasks/${taskId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (res.task) {
        setTasks((prev) => prev.map((t) => (t.id === res.task.id ? res.task : t)));
      }
      onStatsChange?.();
      notify(lang === 'ar' ? 'تم تحديث المهمة' : 'Task updated', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteTask = async (taskId: number) => {
    try {
      await apiFetch(`/api/admin/tasks/${taskId}`, { method: 'DELETE' });
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      setConfirmDeleteId(null);
      onStatsChange?.();
      notify(lang === 'ar' ? 'تم حذف المهمة' : 'Task deleted', 'info');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation between Internal Staff Chat & Supervisor Tasks */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('chat')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              subTab === 'chat'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>{lang === 'ar' ? 'دردشة الإدارة والمشرفين' : 'Internal Staff Chat'}</span>
            {totalUnreadDm > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] tabular-nums">
                {totalUnreadDm}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tasks')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              subTab === 'tasks'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>{lang === 'ar' ? 'مهام المشرفين' : 'Supervisor Tasks'}</span>
            {openTasksCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] tabular-nums">
                {openTasksCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {subTab === 'chat' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Rooms & Staff Members List */}
          <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-[580px] overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" />
                <span>{lang === 'ar' ? 'غرف ومحادثات الفريق' : 'Staff Channels & DMs'}</span>
              </h3>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={peerSearch}
                  onChange={(e) => setPeerSearch(e.target.value)}
                  placeholder={lang === 'ar' ? 'ابحث باسم المشرف...' : 'Search supervisor by name...'}
                  className="w-full ps-8 pe-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              <button
                type="button"
                onClick={() => setActivePeer('group')}
                className={`w-full text-start p-3.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  activePeer === 'group'
                    ? 'bg-blue-50/80 dark:bg-blue-950/35 border-s-4 border-blue-600'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    {lang === 'ar' ? 'غرفة الإدارة والمشرفين' : 'General Staff Room'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {groupLastMsg?.preview || (lang === 'ar' ? 'محادثة جماعية لكل الفريق' : 'Group chat for all staff')}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-[10px] font-bold shrink-0">
                  {lang === 'ar' ? 'جماعية' : 'Group'}
                </span>
              </button>

              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950/50 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'محادثات فردية واتصال مباشر (كل مشرف لوحده)' : 'Direct 1-on-1 Chats & Contact'}
              </div>

              {(otherStaff || []).length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? 'لا يوجد مشرفون مطابقون للبحث.' : 'No matching staff members.'}
                </div>
              ) : (
                (otherStaff || []).map((member) => {
                  const unread = unreadByPeer[member.id] || 0;
                  const selected = activePeer === member.id;
                  const openTaskCnt = member.open_tasks_count || 0;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => setActivePeer(member.id)}
                      className={`w-full text-start p-3.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-50/80 dark:bg-blue-950/35 border-s-4 border-blue-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{member.full_name}</span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                            {member.role === 'super_admin'
                              ? lang === 'ar'
                                ? 'الإدارة'
                                : 'Admin'
                              : lang === 'ar'
                                ? 'مشرف'
                                : 'Supervisor'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {member.last_message_preview || `@${member.username}${member.phone ? ` · ${member.phone}` : ''}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isManager && openTaskCnt > 0 && (
                          <span
                            title={lang === 'ar' ? `${openTaskCnt} مهام مفتوحة` : `${openTaskCnt} open tasks`}
                            className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold tabular-nums"
                          >
                            {openTaskCnt}
                          </span>
                        )}
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums">
                            {unread}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {isManager && (
              <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70">
                {confirmClearAllStaff ? (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleClearAllStaffChats}
                      className="flex-1 py-1.5 px-3 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                    >
                      {lang === 'ar' ? 'تأكيد حذف كل دردشات الفريق' : 'Confirm Clear All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAllStaff(false)}
                      className="px-3 py-1.5 text-xs text-slate-500 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAllStaff(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'حذف كل سجلات دردشات الفريق' : 'Delete All Team Chats'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Active Chat Stream */}
          <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-[580px] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {activePeer === 'group'
                    ? lang === 'ar'
                      ? 'غرفة الإدارة والمشرفين (الجماعية)'
                      : 'General Staff Room'
                    : lang === 'ar'
                      ? `محادثة فردية خاصة مع: ${activePeerObj?.full_name || ''}`
                      : `Private 1-on-1 Chat: ${activePeerObj?.full_name || ''}`}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                  {activePeer === 'group'
                    ? lang === 'ar'
                      ? 'تواصل فوري بين الإدارة وجميع المشرفين'
                      : 'Real-time team communication'
                    : `@${activePeerObj?.username || ''}${activePeerObj?.phone ? ` · ${activePeerObj.phone}` : ''}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activePeerObj && (
                  <>
                    {activePeerObj.phone && (
                      <>
                        <a
                          href={`tel:${activePeerObj.phone.trim()}`}
                          title={lang === 'ar' ? `اتصال مباشر: ${activePeerObj.phone}` : `Call ${activePeerObj.phone}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-xs font-semibold"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'اتصال' : 'Call'}</span>
                        </a>
                        {buildStaffWhatsAppLink(activePeerObj.phone) && (
                          <a
                            href={buildStaffWhatsAppLink(activePeerObj.phone)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-semibold"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                          </a>
                        )}
                      </>
                    )}
                    {activePeerObj.email && (
                      <a
                        href={`mailto:${activePeerObj.email}`}
                        title={activePeerObj.email}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'بريد' : 'Email'}</span>
                      </a>
                    )}
                    {isManager && (
                      <button
                        type="button"
                        onClick={() => {
                          setTAssignee(String(activePeerObj.id));
                          setNewTaskOpen(true);
                          setSubTab('tasks');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'إسناد مهمة' : 'Assign Task'}</span>
                      </button>
                    )}
                  </>
                )}

                {isManager && chatMessages.length > 0 && (
                  confirmClearPeer ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleClearCurrentStaffChat}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        {lang === 'ar' ? 'تأكيد الحذف' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearPeer(false)}
                        className="px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
                      >
                        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearPeer(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'حذف سجل المحادثة' : 'Clear Chat'}</span>
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
              {loadingChat ? (
                <div className="space-y-3">
                  <div className="h-12 w-2/3 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
                  <div className="h-12 w-1/2 ms-auto rounded-2xl bg-blue-100 dark:bg-blue-950/40 animate-pulse" />
                </div>
              ) : (chatMessages || []).length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-700" />
                  <p>
                    {lang === 'ar'
                      ? 'ابدأ المحادثة الآن — يمكنك إرسال نص أو صور أو ملفات أو أكواد.'
                      : 'Start chatting — send text, images, files, or code snippets.'}
                  </p>
                </div>
              ) : (
                (chatMessages || []).map((msg) => (
                  <ChatMessageBubble
                    key={msg.id}
                    message={msg}
                    isOwn={msg.sender_id === user?.id}
                    lang={lang}
                    showSenderName
                  />
                ))
              )}
              <div ref={chatEndRef} />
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
              onSubmit={handleSendChat}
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
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !isCodeMode) {
                      e.preventDefault();
                      handleSendChat();
                    }
                  }}
                  placeholder={
                    isCodeMode
                      ? '// Code snippet...'
                      : lang === 'ar'
                        ? 'اكتب رسالتك للفريق...'
                        : 'Write a message to team...'
                  }
                  className={`flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                    isCodeMode ? 'font-mono' : ''
                  }`}
                />
                <button
                  type="submit"
                  disabled={sendingChat || (!chatText.trim() && !pendingAttach)}
                  className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Tasks Toolbar */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-blue-600" />
                <span>
                  {isManager
                    ? lang === 'ar'
                      ? 'إرسال ومتابعة مهام المشرفين'
                      : 'Assign & Track Supervisor Tasks'
                    : lang === 'ar'
                      ? 'المهام المرسلة لي من الإدارة'
                      : 'My Assigned Tasks'}
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'تحديثات المهام وملاحظات الإنجاز تصل فوراً بين الإدارة والمشرفين.'
                  : 'Task status and completion notes sync in real time.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isManager && (
                <select
                  value={taskAssigneeFilter}
                  onChange={(e) => setTaskAssigneeFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                >
                  <option value="all">{lang === 'ar' ? 'كل المشرفين' : 'All staff'}</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={taskStatusFilter}
                onChange={(e) => setTaskStatusFilter(e.target.value as 'all' | TaskStatus)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              >
                <option value="all">{lang === 'ar' ? 'كل الحالات' : 'All statuses'}</option>
                <option value="pending">{lang === 'ar' ? 'قيد الانتظار' : 'Pending'}</option>
                <option value="in_progress">{lang === 'ar' ? 'جاري التنفيذ' : 'In Progress'}</option>
                <option value="completed">{lang === 'ar' ? 'مكتملة' : 'Completed'}</option>
              </select>

              {isManager && (
                <button
                  type="button"
                  onClick={() => setNewTaskOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'إرسال مهمة لمشرف' : 'Assign Task'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Create Task Form */}
          {isManager && newTaskOpen && (
            <form
              onSubmit={handleCreateTask}
              className="rounded-2xl border border-blue-200 dark:border-blue-900 bg-white dark:bg-slate-900 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'تفاصيل المهمة الجديدة' : 'New Task Details'}
                </h4>
                <button
                  type="button"
                  onClick={() => setNewTaskOpen(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                >
                  {lang === 'ar' ? 'إغلاق' : 'Close'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'المشرف المستلم' : 'Supervisor'}
                  </label>
                  <select
                    required
                    value={tAssignee}
                    onChange={(e) => setTAssignee(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm"
                  >
                    {staffList.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.full_name} (@{s.username})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2 lg:col-span-1">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'عنوان المهمة' : 'Task Title'}
                  </label>
                  <input
                    type="text"
                    required
                    value={tTitle}
                    onChange={(e) => setTTitle(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: مراجعة طلبات الدفع اليوم' : 'e.g. Review payments'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'الأولوية' : 'Priority'}
                  </label>
                  <select
                    value={tPriority}
                    onChange={(e) => setTPriority(e.target.value as TaskPriority)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm"
                  >
                    <option value="low">{lang === 'ar' ? 'منخفضة' : 'Low'}</option>
                    <option value="medium">{lang === 'ar' ? 'متوسطة' : 'Medium'}</option>
                    <option value="high">{lang === 'ar' ? 'عاجلة' : 'High'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'الموعد النهائي (اختياري)' : 'Due Date'}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={tDueDate}
                    onChange={(e) => setTDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'شرح / تعليمات المهمة' : 'Description / Instructions'}
                </label>
                <textarea
                  rows={2}
                  value={tDesc}
                  onChange={(e) => setTDesc(e.target.value)}
                  placeholder={lang === 'ar' ? 'اكتب تفاصيل المهمة المطلوبة...' : 'Task details...'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={creatingTask}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {creatingTask ? '...' : lang === 'ar' ? 'إرسال المهمة الآن' : 'Send Task'}
                </button>
              </div>
            </form>
          )}

          {/* Tasks List */}
          {loadingTasks ? (
            <div className="h-44 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
          ) : (filteredTasks || []).length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? 'لا توجد مهام حالياً.' : 'No tasks found.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(filteredTasks || []).map((task) => {
                const priorityClass =
                  task.priority === 'high'
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                    : task.priority === 'low'
                      ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300';

                const priorityLabel =
                  task.priority === 'high'
                    ? lang === 'ar'
                      ? 'عاجلة'
                      : 'High'
                    : task.priority === 'low'
                      ? lang === 'ar'
                        ? 'منخفضة'
                        : 'Low'
                      : lang === 'ar'
                        ? 'متوسطة'
                        : 'Medium';

                return (
                  <div
                    key={task.id}
                    className={`rounded-2xl border p-5 space-y-3.5 bg-white dark:bg-slate-900 ${
                      task.status === 'completed'
                        ? 'border-emerald-200 dark:border-emerald-900/70'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${priorityClass}`}>
                            {priorityLabel}
                          </span>
                          <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                            {lang === 'ar'
                              ? `إلى: ${task.assignee_name}`
                              : `To: ${task.assignee_name}`}
                          </span>
                          {task.due_date && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 tabular-nums" dir="ltr">
                              <Calendar className="w-3 h-3" />
                              {task.due_date}
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          {task.title}
                        </h4>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {((isManager && task.assigned_to !== user?.id) ||
                          (!isManager && task.assigned_by !== user?.id)) && (
                          <button
                            type="button"
                            onClick={() => {
                              const targetId = isManager ? task.assigned_to : task.assigned_by;
                              setActivePeer(targetId);
                              setSubTab('chat');
                            }}
                            title={
                              lang === 'ar'
                                ? `مراسلة ${isManager ? task.assignee_name : task.assigner_name}`
                                : `Chat with ${isManager ? task.assignee_name : task.assigner_name}`
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-[11px] font-semibold cursor-pointer"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>{lang === 'ar' ? 'مراسلة' : 'Chat'}</span>
                          </button>
                        )}
                        {isManager && (
                          confirmDeleteId === task.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteTask(task.id)}
                                className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                {lang === 'ar' ? 'تأكيد' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[10px] text-slate-500 cursor-pointer"
                              >
                                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(task.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                              title={lang === 'ar' ? 'حذف المهمة' : 'Delete task'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {task.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {task.description}
                      </p>
                    )}

                    {/* Status Switcher */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {(
                        [
                          { id: 'pending', labelAr: 'قيد الانتظار', labelEn: 'Pending', icon: <Clock className="w-3 h-3" /> },
                          { id: 'in_progress', labelAr: 'جاري التنفيذ', labelEn: 'In Progress', icon: <ClipboardList className="w-3 h-3" /> },
                          { id: 'completed', labelAr: 'مكتملة', labelEn: 'Completed', icon: <CheckCircle2 className="w-3 h-3" /> },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => handleUpdateTask(task.id, st.id, false)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                            task.status === st.id
                              ? st.id === 'completed'
                                ? 'bg-emerald-600 text-white'
                                : st.id === 'in_progress'
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-800 dark:bg-white text-white dark:text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {st.icon}
                          <span>{lang === 'ar' ? st.labelAr : st.labelEn}</span>
                        </button>
                      ))}
                    </div>

                    {/* Supervisor Note */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                      <input
                        type="text"
                        value={noteDrafts[task.id] ?? ''}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))
                        }
                        placeholder={
                          lang === 'ar' ? 'أضف ملاحظة أو تحديث حول التنفيذ...' : 'Add progress note...'
                        }
                        className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdateTask(task.id, undefined, true)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer shrink-0"
                      >
                        {lang === 'ar' ? 'حفظ الملاحظة' : 'Save Note'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
