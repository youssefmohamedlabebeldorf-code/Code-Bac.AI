import { getAuthToken } from './api.ts';

export type WsEvent =
  | { type: 'ws:ready'; userId: number }
  | { type: 'ws:reconnected' }
  | { type: 'support:message'; thread: any; message: any }
  | { type: 'support:thread_updated'; thread: any }
  | { type: 'support:thread_deleted'; threadId: number; studentId: number }
  | { type: 'support:threads_cleared' }
  | { type: 'support:default_updated'; default_support_assignee_id: string }
  | { type: 'staff:message'; message: any }
  | { type: 'staff:audit'; message: any }
  | { type: 'staff:chat_cleared'; peerId: string }
  | { type: 'task:updated'; task: any }
  | { type: 'task:deleted'; taskId: number }
  | { type: 'admin:notification' }
  | { type: 'student:notification'; notification: any }
  | { type: 'student:notifications_updated' };

type Listener = (event: WsEvent) => void;

const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
let shouldStayConnected = false;
let hasConnectedOnce = false;

function notifyListeners(event: WsEvent) {
  listeners.forEach((fn) => {
    try {
      fn(event);
    } catch {
      // keep other subscribers safe
    }
  });
}

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function scheduleReconnect() {
  if (!shouldStayConnected || reconnectTimer) return;
  // If connection repeatedly fails (e.g. proxy environment or static host), stop retrying after 3 attempts
  if (reconnectAttempts >= 3) {
    return;
  }
  const delay = Math.min(1000 * Math.pow(1.6, reconnectAttempts), 10000);
  reconnectAttempts += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (shouldStayConnected) {
      openSocket();
    }
  }, delay);
}

function openSocket() {
  if (typeof window === 'undefined') return;
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    const ws = new WebSocket(getWsUrl());
    socket = ws;

    ws.onopen = () => {
      const wasReconnect = hasConnectedOnce;
      hasConnectedOnce = true;
      reconnectAttempts = 0;
      const token = getAuthToken();
      if (token && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'auth', token }));
      }
      if (wasReconnect) {
        notifyListeners({ type: 'ws:reconnected' });
      }
    };

    ws.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as WsEvent;
        if (parsed && typeof parsed.type === 'string') {
          notifyListeners(parsed);
        }
      } catch {
        // ignore malformed frame
      }
    };

    ws.onclose = () => {
      if (socket === ws) socket = null;
      if (shouldStayConnected) {
        scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  } catch {
    scheduleReconnect();
  }
}

export function connectWs() {
  shouldStayConnected = true;
  openSocket();
}

export function disconnectWs() {
  shouldStayConnected = false;
  hasConnectedOnce = false;
  reconnectAttempts = 0;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (socket) {
    try {
      socket.close();
    } catch {
      // ignore
    }
    socket = null;
  }
}

export function reconnectWsAuth() {
  if (!shouldStayConnected) return;
  const token = getAuthToken();
  if (socket && socket.readyState === WebSocket.OPEN && token) {
    socket.send(JSON.stringify({ type: 'auth', token }));
    return;
  }
  if (socket) {
    try {
      socket.close();
    } catch {
      // ignore
    }
    socket = null;
  }
  openSocket();
}

export function subscribeWsEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
