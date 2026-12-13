import React, { useEffect, useRef, useState } from 'react';
import {
  Code2,
  Headset,
  Image as ImageIcon,
  Paperclip,
  Send,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { prepareChatAttachment, type PreparedChatAttachment } from '../lib/chatMedia.ts';
import { subscribeWsEvent } from '../lib/ws.ts';
import type { ChatMessageType, SupportMessage, SupportThread } from '../types.ts';
import { ChatMessageBubble } from './ChatMessageBubble.tsx';

interface StudentSupportChatProps {
  compact?: boolean;
  onUnreadChange?: (count: number) => void;
}

export const StudentSupportChat: React.FC<StudentSupportChatProps> = ({
  compact = false,
  onUnreadChange,
}) => {
  const { lang, user, notify } = useApp();
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const [text, setText] = useState('');
  const [isCodeMode, setIsCodeMode] = useState(false);
  const [pendingAttach, setPendingAttach] = useState<PreparedChatAttachment | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSupportChat = async () => {
    try {
      const res = await apiFetch<{ thread: SupportThread | null; messages: SupportMessage[] }>(
        '/api/student/support'
      );
      setThread(res.thread);
      setMessages(res.messages || []);
      onUnreadChange?.(0);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user || user.role !== 'student') return;
    loadSupportChat();
  }, [user?.id]);

  useEffect(() => {
    if (!user || user.role !== 'student') return;
    return subscribeWsEvent((ev) => {
      if (ev.type === 'ws:reconnected') {
        loadSupportChat();
        return;
      }
      if (ev.type === 'support:thread_updated' && ev.thread?.student_id === user.id) {
        setThread(ev.thread);
        return;
      }
      if (
        (ev.type === 'support:thread_deleted' && ev.studentId === user.id) ||
        ev.type === 'support:threads_cleared'
      ) {
        setThread(null);
        setMessages([]);
        onUnreadChange?.(0);
        return;
      }
      if (ev.type === 'support:message' && ev.thread?.student_id === user.id && ev.message) {
        setThread(ev.thread);
        setMessages((prev) => (prev.some((m) => m.id === ev.message.id) ? prev : [...prev, ev.message]));
        if (ev.message.sender_role !== 'student') {
          apiFetch('/api/student/support').catch(() => {});
        }
        onUnreadChange?.(0);
      }
    });
  }, [user?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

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

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanBody = text.trim();
    if (!cleanBody && !pendingAttach) return;
    if (sending) return;

    const msgType: ChatMessageType = isCodeMode
      ? 'code'
      : pendingAttach
        ? pendingAttach.msgType
        : 'text';

    setSending(true);
    try {
      const res = await apiFetch<{ thread: SupportThread; message: SupportMessage }>(
        '/api/student/support/messages',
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
      setThread(res.thread);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setText('');
      setPendingAttach(null);
      setIsCodeMode(false);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  const responderLabel = thread?.assigned_supervisor_name
    ? thread.assigned_supervisor_name
    : lang === 'ar'
      ? 'الإدارة وفريق الدعم'
      : 'Admin & Support Team';

  return (
    <div
      className={`flex flex-col bg-white dark:bg-slate-900 ${
        compact
          ? 'h-full'
          : 'rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm h-[580px]'
      } overflow-hidden`}
    >
      {/* Header showing student name & assigned responder */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Headset className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {user?.full_name} · {lang === 'ar' ? 'الدعم المباشر' : 'Live Support'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
              <UserCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {lang === 'ar' ? `يرد عليك: ${responderLabel}` : `Assigned responder: ${responderLabel}`}
              </span>
            </div>
          </div>
        </div>

        {thread && (
          <span
            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
              thread.status === 'resolved'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
            }`}
          >
            {thread.status === 'resolved'
              ? lang === 'ar'
                ? 'تم الحل'
                : 'Resolved'
              : lang === 'ar'
                ? 'محادثة مفتوحة'
                : 'Open'}
          </span>
        )}
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
        {loading ? (
          <div className="space-y-3">
            <div className="h-12 w-2/3 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-12 w-1/2 ms-auto rounded-2xl bg-blue-100 dark:bg-blue-950/40 animate-pulse" />
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Headset className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {lang === 'ar' ? `أهلاً بك يا ${user?.full_name || ''}` : `Welcome, ${user?.full_name || ''}`}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
              {lang === 'ar'
                ? 'تواصل معنا مباشرة هنا — يمكنك إرسال رسائل نصية، صور أو لقطات شاشة، ملفات، أو أكواد برمجية وسيصلك الرد فوراً.'
                : 'Message support directly here — send text, screenshots, files, or code snippets for fast assistance.'}
            </p>
          </div>
        ) : (
          messages.map((msg) => (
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

      {/* Pending attachment bar */}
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
            aria-label="Remove attachment"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSend}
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
            title={lang === 'ar' ? 'إرسال صورة' : 'Send image'}
            className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ImageIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title={lang === 'ar' ? 'إرفاق ملف' : 'Attach file'}
            className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Paperclip className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsCodeMode((v) => !v)}
            title={lang === 'ar' ? 'إرسال كود برمجي' : 'Send code snippet'}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
              isCodeMode
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'كود' : 'Code'}</span>
          </button>
          <span className="text-[10px] text-slate-400 ms-auto hidden sm:inline">
            {lang === 'ar' ? 'يمكنك لصق صورة مباشرة (Ctrl+V)' : 'Paste screenshots directly (Ctrl+V)'}
          </span>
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
                handleSend();
              }
            }}
            placeholder={
              isCodeMode
                ? '// Paste or write code snippet here...'
                : lang === 'ar'
                  ? 'اكتب رسالتك للدعم الفني هنا...'
                  : 'Write your message to support...'
            }
            className={`flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 ${
              isCodeMode ? 'font-mono' : ''
            }`}
          />
          <button
            type="submit"
            disabled={sending || (!text.trim() && !pendingAttach)}
            className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors cursor-pointer shrink-0"
            aria-label={lang === 'ar' ? 'إرسال' : 'Send'}
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
