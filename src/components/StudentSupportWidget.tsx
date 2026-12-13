import React, { useEffect, useState } from 'react';
import { Headset, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { subscribeWsEvent } from '../lib/ws.ts';
import type { SupportThread } from '../types.ts';
import { StudentSupportChat } from './StudentSupportChat.tsx';

export const StudentSupportWidget: React.FC = () => {
  const { lang, user, route, notify } = useApp();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  const isVisibleForUser =
    Boolean(user) && user?.role === 'student' && !route.startsWith('/admin');

  const fetchUnread = async () => {
    try {
      const res = await apiFetch<{ thread: SupportThread | null }>('/api/student/support?peek=1');
      setUnread(res.thread?.unread_for_student || 0);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    if (!isVisibleForUser) return;
    fetchUnread();
  }, [isVisibleForUser, user?.id]);

  useEffect(() => {
    if (!isVisibleForUser || !user) return;
    return subscribeWsEvent((ev) => {
      if (ev.type === 'ws:reconnected') {
        if (!open) fetchUnread();
        return;
      }
      if (ev.type === 'support:message' && ev.thread?.student_id === user.id) {
        if (open) {
          setUnread(0);
        } else if (ev.message?.sender_role !== 'student') {
          setUnread(ev.thread.unread_for_student ?? 1);
          const sender = ev.message?.sender_name || (lang === 'ar' ? 'الإدارة' : 'Support');
          notify(
            lang === 'ar' ? `رسالة مباشرة جديدة من ${sender}` : `New direct message from ${sender}`,
            'info'
          );
        }
      }
      if (ev.type === 'support:thread_updated' && ev.thread?.student_id === user.id && !open) {
        setUnread(ev.thread.unread_for_student || 0);
      }
    });
  }, [isVisibleForUser, user?.id, open, lang, notify]);

  if (!isVisibleForUser) return null;

  return (
    <div className="fixed bottom-5 start-5 z-40">
      {open ? (
        <div className="w-[min(92vw,400px)] h-[min(78vh,540px)] rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden bg-white dark:bg-slate-900 flex flex-col">
          <div className="flex items-center justify-between px-3.5 py-2 bg-blue-600 text-white text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <Headset className="w-4 h-4" />
              <span>{lang === 'ar' ? 'تواصل مع الدعم الفني' : 'Support Chat'}</span>
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              aria-label={lang === 'ar' ? 'إغلاق الدردشة' : 'Close chat'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <StudentSupportChat compact onUnreadChange={setUnread} />
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setUnread(0);
          }}
          className="relative inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/25 text-xs sm:text-sm font-bold transition-transform hover:scale-[1.02] cursor-pointer"
        >
          <Headset className="w-4 h-4 sm:w-5 sm:h-5" />
          <span>{lang === 'ar' ? 'تواصل مع الدعم' : 'Support Chat'}</span>
          {unread > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold tabular-nums">
              {unread}
            </span>
          )}
        </button>
      )}
    </div>
  );
};
