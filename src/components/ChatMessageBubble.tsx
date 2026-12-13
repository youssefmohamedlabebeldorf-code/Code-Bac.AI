import React, { useState } from 'react';
import { Check, Copy, Download, FileText, X } from 'lucide-react';
import type { ChatMessageType, Language, UserRole } from '../types.ts';

export interface GenericChatMessage {
  id: number;
  sender_id: number;
  sender_name: string;
  sender_username?: string;
  sender_role: UserRole;
  message_type: ChatMessageType;
  body: string;
  attachment_name: string;
  attachment_data: string;
  created_at: string;
}

interface ChatMessageBubbleProps {
  message: GenericChatMessage;
  isOwn: boolean;
  lang: Language;
  showSenderName?: boolean;
}

function formatTimeLabel(raw: string, lang: Language): string {
  try {
    const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return raw;
  }
}

export const ChatMessageBubble: React.FC<ChatMessageBubbleProps> = ({
  message,
  isOwn,
  lang,
  showSenderName = true,
}) => {
  const [copied, setCopied] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const roleLabel =
    message.sender_role === 'super_admin'
      ? lang === 'ar'
        ? 'الإدارة'
        : 'Admin'
      : message.sender_role === 'supervisor'
        ? lang === 'ar'
          ? 'مشرف'
          : 'Supervisor'
        : lang === 'ar'
          ? 'طالب'
          : 'Student';

  const roleBadgeClass =
    message.sender_role === 'super_admin'
      ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
      : message.sender_role === 'supervisor'
        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
        : 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300';

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(message.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const isSafeImage =
    message.message_type === 'image' &&
    message.attachment_data.startsWith('data:image/') &&
    !message.attachment_data.startsWith('data:image/svg');

  const isSafeFile =
    message.attachment_data.startsWith('data:') &&
    !message.attachment_data.startsWith('data:text/html') &&
    !message.attachment_data.startsWith('data:image/svg');

  return (
    <>
      <div className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
        <div
          className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 shadow-xs space-y-1.5 ${
            isOwn
              ? 'bg-blue-600 text-white rounded-ee-xs'
              : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-es-xs'
          }`}
        >
          {showSenderName && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className={`font-bold ${isOwn ? 'text-blue-50' : 'text-slate-800 dark:text-slate-100'}`}>
                {message.sender_name}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                  isOwn ? 'bg-white/20 text-white' : roleBadgeClass
                }`}
              >
                {roleLabel}
              </span>
            </div>
          )}

          {isSafeImage && (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="block overflow-hidden rounded-xl border border-black/10 dark:border-white/10 cursor-zoom-in"
            >
              <img
                src={message.attachment_data}
                alt={message.attachment_name || 'attachment'}
                className="max-h-64 w-auto object-contain bg-black/5"
              />
            </button>
          )}

          {!isSafeImage && message.attachment_data && isSafeFile && (
            <a
              href={message.attachment_data}
              download={message.attachment_name || 'attachment'}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                isOwn
                  ? 'bg-blue-700/60 border-blue-400/40 text-white hover:bg-blue-700'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-[180px]" dir="ltr">
                {message.attachment_name || (lang === 'ar' ? 'ملف مرفق' : 'Attachment')}
              </span>
              <Download className="w-3.5 h-3.5 shrink-0 opacity-80" />
            </a>
          )}

          {message.message_type === 'code' && message.body ? (
            <div className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 overflow-hidden">
              <div className="flex items-center justify-between px-3 py-1.5 bg-slate-900 border-b border-slate-800 text-[10px] text-slate-400">
                <span className="font-mono">CODE</span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? (lang === 'ar' ? 'تم النسخ' : 'Copied') : lang === 'ar' ? 'نسخ' : 'Copy'}</span>
                </button>
              </div>
              <pre
                dir="ltr"
                className="p-3 text-xs font-mono overflow-x-auto leading-relaxed whitespace-pre-wrap break-words"
              >
                {message.body}
              </pre>
            </div>
          ) : (
            message.body && (
              <p dir="auto" className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                {message.body}
              </p>
            )
          )}

          <div
            className={`text-[10px] tabular-nums text-end ${
              isOwn ? 'text-blue-100/80' : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {formatTimeLabel(message.created_at, lang)}
          </div>
        </div>
      </div>

      {lightboxOpen && isSafeImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            className="absolute top-4 end-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={message.attachment_data}
            alt={message.attachment_name || 'preview'}
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
};
