import express, { Request, Response, NextFunction } from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import dotenv from 'dotenv';
import {
  db,
  hashPassword,
  verifyPassword,
  encryptPasswordVault,
  decryptPasswordVault,
  parsePermissions,
  FULL_PERMISSIONS,
  resolveCoursePricing,
  purgeExpiredDeletedAccounts,
  flushDatabaseWal,
} from './server/db.ts';
import { seedDatabase } from './server/seed.ts';
import {
  createAutoSnapshot,
  exportFullBackup,
  getDatabaseStats,
  listSnapshots,
  readSnapshotPayload,
  restoreFullBackup,
} from './server/backup.ts';
import type { SupervisorPermissions, UserProfile } from './src/types.ts';

dotenv.config();
seedDatabase();
purgeExpiredDeletedAccounts();
try {
  flushDatabaseWal('PASSIVE');
  createAutoSnapshot('startup');
} catch {
  // ignore non-fatal startup snapshot errors
}
setInterval(() => {
  try {
    purgeExpiredDeletedAccounts();
    createAutoSnapshot('periodic');
  } catch {
    // ignore background cleanup error
  }
}, 30 * 60 * 1000).unref();

const app = express();
app.set('trust proxy', 1);
const defaultJsonParser = express.json({ limit: '6mb' });
const backupRestoreJsonParser = express.json({ limit: '35mb' });
app.use((req, res, next) => {
  if (req.path === '/api/admin/backup/restore') {
    return backupRestoreJsonParser(req, res, next);
  }
  return defaultJsonParser(req, res, next);
});

interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  authSource?: 'bearer' | 'cookie';
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

function formatUserRow(row: any): UserProfile {
  return {
    id: Number(row.id),
    username: row.username,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    is_primary: Boolean(row.is_primary),
    is_blocked: Boolean(row.is_blocked),
    permissions: parsePermissions(row.permissions_json, row.role),
    birth_date: row.birth_date || null,
    phone: row.phone || null,
    guardian_phone: row.guardian_phone || null,
    education_system: row.education_system || null,
    academic_year: row.academic_year || null,
    last_active_at: row.last_active_at || null,
    deleted_at: row.deleted_at || null,
    purge_at: row.purge_at || null,
    deletion_note: row.deletion_note || '',
    approval_status: row.approval_status || 'approved',
    created_at: row.created_at,
  };
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string' && xfProto.split(',')[0].trim() === 'https') return true;
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = 60 * 60 * 24 * 14; // 14 days
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `cp_session=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `cp_session=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`
    );
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `cp_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader('Set-Cookie', `cp_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  }
}

function createSessionForUser(userId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  db.prepare("UPDATE users SET last_active_at = datetime('now') WHERE id = ?").run(userId);
  return token;
}

interface AuthedWebSocket extends WebSocket {
  userId?: number;
  userRole?: string;
}

const userSockets = new Map<number, Set<AuthedWebSocket>>();

function registerSocket(userId: number, ws: AuthedWebSocket): void {
  let set = userSockets.get(userId);
  if (!set) {
    set = new Set();
    userSockets.set(userId, set);
  }
  set.add(ws);
}

function unregisterSocket(ws: AuthedWebSocket): void {
  if (!ws.userId) return;
  const set = userSockets.get(ws.userId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) {
    userSockets.delete(ws.userId);
  }
}

function sendWsToUser(userId: number, payload: unknown): void {
  const set = userSockets.get(userId);
  if (!set || set.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const sock of set) {
    if (sock.readyState === WebSocket.OPEN) {
      try {
        sock.send(serialized);
      } catch {
        // ignore closed socket
      }
    }
  }
}

function sendWsToSuperAdmins(payload: unknown): void {
  const rows = db
    .prepare("SELECT id FROM users WHERE role = 'super_admin' AND is_blocked = 0 AND deleted_at IS NULL")
    .all() as { id: number }[];
  for (const r of rows) {
    sendWsToUser(Number(r.id), payload);
  }
}

function sendWsToAllStaff(payload: unknown): void {
  const rows = db
    .prepare("SELECT id FROM users WHERE role IN ('super_admin', 'supervisor') AND is_blocked = 0 AND deleted_at IS NULL")
    .all() as { id: number }[];
  for (const r of rows) {
    sendWsToUser(Number(r.id), payload);
  }
}

function getUserBySessionToken(token: string): UserProfile | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`
    )
    .get(token, new Date().toISOString()) as any;
  if (row && !row.is_blocked && !row.deleted_at && row.approval_status !== 'pending' && row.approval_status !== 'rejected') {
    return formatUserRow(row);
  }
  return null;
}

function attachUser(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = '';
  let source: 'bearer' | 'cookie' | undefined;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
    source = 'bearer';
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.cp_session) {
      token = cookies.cp_session;
      source = 'cookie';
    }
  }

  if (!token) {
    return next();
  }

  const user = getUserBySessionToken(token);
  if (user) {
    req.user = user;
    req.authSource = source;
  }
  next();
}

function verifyMutationCsrf(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.authSource === 'cookie') {
    const xrw = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    let originHostMatches = false;
    if (origin && host) {
      try {
        originHostMatches = new URL(origin).host === host;
      } catch {
        originHostMatches = false;
      }
    }
    if (!xrw && !originHostMatches) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }
  }
  next();
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

function requireStaff(permission?: keyof SupervisorPermissions) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.user.role === 'super_admin') {
      return next();
    }
    if (req.user.role !== 'supervisor') {
      res.status(403).json({ error: 'Admin or supervisor access required' });
      return;
    }
    if (permission && !req.user.permissions[permission]) {
      res.status(403).json({ error: `Missing permission: ${permission}` });
      return;
    }
    next();
  };
}

function isValidHttpOrEmpty(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidImageInput(val: string): boolean {
  if (!val) return false;
  if (val.startsWith('data:image/')) {
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length <= 4_500_000;
  }
  return false;
}

function isValidLogoInput(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('data:image/')) {
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length <= 2_800_000;
  }
  if (trimmed.startsWith('/src/assets/')) return true;
  return isValidHttpOrEmpty(trimmed);
}

function isValidAttachmentInput(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('data:')) {
    return (
      /^data:(application\/pdf|text\/plain|application\/zip|application\/x-zip-compressed|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|image\/png|image\/jpeg|image\/jpg|image\/webp);base64,[A-Za-z0-9+/=]+$/.test(
        trimmed
      ) && trimmed.length <= 4_800_000
    );
  }
  return isValidHttpOrEmpty(trimmed);
}

function isValidChatAttachment(val: string, msgType: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (!trimmed.startsWith('data:')) return false;
  if (msgType === 'image') {
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length <= 4_500_000;
  }
  return (
    /^data:(application\/pdf|text\/plain|application\/zip|application\/x-zip-compressed|application\/x-rar-compressed|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application\/json|text\/css|text\/javascript|text\/x-python|image\/png|image\/jpeg|image\/jpg|image\/webp|image\/gif);base64,[A-Za-z0-9+/=]+$/.test(
      trimmed
    ) && trimmed.length <= 4_800_000
  );
}

function saveLessonExamQuestions(lessonId: number, questions: unknown): void {
  if (!Array.isArray(questions)) return;
  db.prepare('DELETE FROM lesson_exam_questions WHERE lesson_id = ?').run(lessonId);
  const insert = db.prepare(
    `INSERT INTO lesson_exam_questions (
      lesson_id, order_index, question_type, prompt_ar, prompt_en,
      options_json, correct_option_index, model_answer, points
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  questions.slice(0, 40).forEach((q: any, idx: number) => {
    const promptAr = String(q?.prompt_ar || q?.prompt_en || '').trim();
    if (!promptAr) return;
    const promptEn = String(q?.prompt_en || promptAr).trim();
    const qType = q?.question_type === 'essay' ? 'essay' : 'mcq';
    const rawOpts = Array.isArray(q?.options) ? q.options.map((o: any) => String(o || '').trim()).filter(Boolean) : [];
    const options = qType === 'mcq' ? (rawOpts.length >= 2 ? rawOpts.slice(0, 6) : ['A', 'B']) : [];
    const correctIdx =
      qType === 'mcq'
        ? Math.min(options.length - 1, Math.max(0, Number(q?.correct_option_index) || 0))
        : 0;
    const modelAnswer = String(q?.model_answer || '').trim();
    const points = Math.max(1, Math.min(100, Number(q?.points) || 1));
    insert.run(lessonId, idx + 1, qType, promptAr, promptEn, JSON.stringify(options), correctIdx, modelAnswer, points);
  });
}

function getPublicSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    platform_name_ar: map.get('platform_name_ar') || 'كود باك',
    platform_name_en: map.get('platform_name_en') || 'Code Pack',
    platform_logo: map.get('platform_logo') || '',
    vodafone_cash_number: map.get('vodafone_cash_number') || '01012345678',
    instapay_address: map.get('instapay_address') || 'codepack@instapay',
    instapay_name: map.get('instapay_name') || 'Code Pack Academy',
    whatsapp_support: map.get('whatsapp_support') || '201012345678',
    telegram_support: map.get('telegram_support') || 'https://t.me/codepack_support',
    require_student_approval: map.get('require_student_approval') === 'true',
    default_support_assignee_id: map.get('default_support_assignee_id') || '',
  };
}

function normalizePhoneDigits(val: unknown): string {
  let digits = String(val || '').replace(/\D+/g, '');
  if (digits.startsWith('0020') && digits.length >= 13) {
    digits = '0' + digits.slice(4);
  } else if (digits.startsWith('20') && digits.length === 12) {
    digits = '0' + digits.slice(2);
  }
  return digits;
}

function findUserByPhone(digits: string, role?: string): any | null {
  if (!digits || digits.length < 7) return null;
  const rows = role
    ? (db.prepare("SELECT * FROM users WHERE role = ? AND phone IS NOT NULL AND phone != ''").all(role) as any[])
    : (db.prepare("SELECT * FROM users WHERE phone IS NOT NULL AND phone != ''").all() as any[]);
  return rows.find((u) => normalizePhoneDigits(u.phone) === digits) || null;
}

const forgotAttempts = new Map<string, { count: number; resetAt: number }>();
function checkForgotRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const entry = forgotAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    forgotAttempts.set(ip, { count: 1, resetAt: now + 10 * 60_000 });
    return next();
  }
  if (entry.count >= 15) {
    res.status(429).json({ error: 'Too many recovery attempts. Please wait a few minutes and try again.' });
    return;
  }
  entry.count += 1;
  next();
}

const availabilityAttempts = new Map<string, { count: number; resetAt: number }>();
function checkAvailabilityRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const entry = availabilityAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    availabilityAttempts.set(ip, { count: 1, resetAt: now + 10 * 60_000 });
    return next();
  }
  if (entry.count >= 60) {
    res.status(429).json({ error: 'Too many availability checks. Please wait a moment.' });
    return;
  }
  entry.count += 1;
  next();
}

function logStaffActivity(
  actor: { id: number; username: string; full_name: string; role: string },
  actionType: string,
  targetType: string,
  targetId: number | null,
  summaryAr: string,
  summaryEn: string
): void {
  try {
    db.prepare(
      `INSERT INTO supervisor_activity_logs (
        actor_id, actor_username, actor_name, actor_role, action_type, target_type, target_id, summary_ar, summary_en
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      actor.id,
      actor.username,
      actor.full_name,
      actor.role,
      actionType,
      targetType,
      targetId,
      summaryAr,
      summaryEn
    );
  } catch {
    // non-fatal audit log failure
  }
}

async function sendSupervisorOtpEmail(toEmail: string, fullName: string, code: string): Promise<'email' | 'console'> {
  const brandName = getPublicSettings().platform_name_en || 'Code Pack';
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim() || `${brandName} <onboarding@resend.dev>`;
  if (apiKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          subject: `${brandName} - Supervisor Password Reset Verification Code`,
          text: `Hello ${fullName},\n\nYour ${brandName} verification code is: ${code}\nIt expires in 10 minutes.\n\nIf you did not request this, please notify administration.`,
        }),
      });
      if (resp.ok) {
        return 'email';
      }
    } catch {
      // fall back to console/admin inbox notice
    }
  }
  console.info(`[${brandName} OTP -> ${toEmail}] Supervisor "${fullName}" Verification Code: ${code}`);
  return 'console';
}

app.use('/api', attachUser, verifyMutationCsrf);

// ========================
// AUTH ROUTES
// ========================

app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    res.json({ user: null });
    return;
  }
  res.json({ user: req.user });
});

app.post('/api/auth/check-availability', checkAvailabilityRateLimit, (req: Request, res: Response) => {
  purgeExpiredDeletedAccounts();
  const { phone, email } = req.body || {};
  const phoneDigits = normalizePhoneDigits(phone);
  const rawEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

  let phone_status: 'available' | 'taken' | 'deleted_hold' | 'unchecked' = 'unchecked';
  let phone_purge_at: string | null = null;
  if (phoneDigits.length >= 8) {
    const existingPhone = findUserByPhone(phoneDigits);
    if (existingPhone) {
      phone_status = existingPhone.deleted_at ? 'deleted_hold' : 'taken';
      phone_purge_at = existingPhone.purge_at || null;
    } else {
      phone_status = 'available';
    }
  }

  let email_status: 'available' | 'taken' | 'deleted_hold' | 'unchecked' = 'unchecked';
  let email_purge_at: string | null = null;
  if (rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    const existingEmail = db
      .prepare('SELECT id, deleted_at, purge_at FROM users WHERE LOWER(email) = ?')
      .get(rawEmail) as any;
    if (existingEmail) {
      email_status = existingEmail.deleted_at ? 'deleted_hold' : 'taken';
      email_purge_at = existingEmail.purge_at || null;
    } else {
      email_status = 'available';
    }
  }

  res.json({ phone_status, phone_purge_at, email_status, email_purge_at });
});

app.post('/api/auth/register', (req: AuthenticatedRequest, res: Response) => {
  purgeExpiredDeletedAccounts();
  const {
    full_name,
    email,
    password,
    birth_date,
    phone,
    guardian_phone,
    education_system,
    academic_year,
  } = req.body || {};

  if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
    res.status(400).json({ error: 'Full name is required' });
    return;
  }

  const cleanPhone = String(phone || '').trim();
  const phoneDigits = normalizePhoneDigits(cleanPhone);
  if (phoneDigits.length < 8) {
    res.status(400).json({ error: 'A valid student phone number (at least 8 digits) is required' });
    return;
  }

  const rawEmail = typeof email === 'string' ? email.trim() : '';
  if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    res.status(400).json({ error: 'Email format is invalid' });
    return;
  }

  if (!password || typeof password !== 'string' || password.length < 4) {
    res.status(400).json({ error: 'Password must be at least 4 characters' });
    return;
  }

  const cleanBirthDate =
    birth_date && /^\d{4}-\d{2}-\d{2}$/.test(String(birth_date)) ? String(birth_date) : '2009-01-01';
  const cleanGuardianPhone = String(guardian_phone || '').trim();
  const cleanEduSys = ['thanawiya', 'baccalaureate'].includes(education_system) ? education_system : 'thanawiya';
  const cleanAcadYear = ['1', '2', '3'].includes(String(academic_year)) ? String(academic_year) : '1';

  const existingPhone = findUserByPhone(phoneDigits);
  if (existingPhone) {
    if (existingPhone.deleted_at) {
      const daysLeft = existingPhone.purge_at
        ? Math.max(1, Math.ceil((new Date(existingPhone.purge_at).getTime() - Date.now()) / 86400_000))
        : 15;
      res.status(409).json({
        code: 'DELETED_HOLD',
        field: 'phone',
        purge_at: existingPhone.purge_at,
        error: `رقم الهاتف مرتبط بحساب محذوف ولا يمكن إعادة التسجيل به قبل مرور 15 يوماً (متبقي ${daysLeft} يوم). تواصل مع الدعم الفني لاستعادته.`,
      });
      return;
    }
    res.status(409).json({
      code: 'ALREADY_EXISTS',
      field: 'phone',
      error: 'رقم الهاتف مسجل بالفعل على المنصة — يمكنك تسجيل الدخول أو استعادة كلمة المرور.',
    });
    return;
  }

  let normalizedEmail = rawEmail.toLowerCase();
  if (normalizedEmail) {
    const existing = db
      .prepare('SELECT id, deleted_at, purge_at FROM users WHERE LOWER(email) = ?')
      .get(normalizedEmail) as any;
    if (existing) {
      if (existing.deleted_at) {
        const daysLeft = existing.purge_at
          ? Math.max(1, Math.ceil((new Date(existing.purge_at).getTime() - Date.now()) / 86400_000))
          : 15;
        res.status(409).json({
          code: 'DELETED_HOLD',
          field: 'email',
          purge_at: existing.purge_at,
          error: `البريد الإلكتروني (Gmail) مرتبط بحساب محذوف ولا يمكن استخدامه لإنشاء حساب جديد قبل مرور 15 يوماً (متبقي ${daysLeft} يوم).`,
        });
        return;
      }
      res.status(409).json({
        code: 'ALREADY_EXISTS',
        field: 'email',
        error: 'البريد الإلكتروني (Gmail) مسجل بالفعل على المنصة.',
      });
      return;
    }
  } else {
    normalizedEmail = `student_${phoneDigits}@phone.local`;
    if (db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(normalizedEmail)) {
      normalizedEmail = `student_${phoneDigits}_${crypto.randomBytes(2).toString('hex')}@phone.local`;
    }
  }

  const baseUsername = rawEmail
    ? normalizedEmail.split('@')[0].replace(/[^a-z0-9_]/gi, '_') || 'student'
    : `stu_${phoneDigits}`;
  const username = `${baseUsername}_${crypto.randomBytes(2).toString('hex')}`;

  const requireApproval = getPublicSettings().require_student_approval;
  const approvalStatus = requireApproval ? 'pending' : 'approved';

  const result = db
    .prepare(
      `INSERT INTO users (
        username, email, full_name, role, is_primary, is_blocked,
        password_hash, password_cipher, permission_tier, permissions_json,
        birth_date, phone, guardian_phone, education_system, academic_year,
        approval_status, last_active_at
      ) VALUES (?, ?, ?, 'student', 0, 0, ?, ?, 'limited', '{}', ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .run(
      username,
      normalizedEmail,
      full_name.trim(),
      hashPassword(password),
      encryptPasswordVault(password),
      cleanBirthDate,
      cleanPhone,
      cleanGuardianPhone,
      cleanEduSys,
      cleanAcadYear,
      approvalStatus
    );

  const userId = Number(result.lastInsertRowid);
  const eduLabelAr = cleanEduSys === 'baccalaureate' ? 'البكالوريا' : 'الثانوية العامة';
  const eduLabelEn = cleanEduSys === 'baccalaureate' ? 'Baccalaureate' : 'General Secondary';
  const notifTitleAr = requireApproval
    ? `طالب جديد بانتظار الموافقة: ${full_name.trim()}`
    : `تسجيل طالب جديد: ${full_name.trim()}`;
  const notifTitleEn = requireApproval
    ? `New student awaiting approval: ${full_name.trim()}`
    : `New student registered: ${full_name.trim()}`;
  const notifBodyAr = `الهاتف: ${cleanPhone} · ${eduLabelAr} — الصف ${cleanAcadYear}${rawEmail ? ` · ${normalizedEmail}` : ''}`;
  const notifBodyEn = `Phone: ${cleanPhone} · ${eduLabelEn} — Year ${cleanAcadYear}${rawEmail ? ` · ${normalizedEmail}` : ''}`;

  db.prepare(
    `INSERT INTO admin_notifications (type, user_id, title_ar, title_en, body_ar, body_en, is_read)
     VALUES ('new_student', ?, ?, ?, ?, ?, 0)`
  ).run(userId, notifTitleAr, notifTitleEn, notifBodyAr, notifBodyEn);

  if (requireApproval) {
    res.status(201).json({
      pending_approval: true,
      message: 'تم إنشاء حسابك بنجاح، وهو الآن بانتظار موافقة الإدارة قبل تسجيل الدخول.',
    });
    return;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  const token = createSessionForUser(userId);
  setSessionCookie(req, res, token);

  res.status(201).json({ user: formatUserRow(userRow), token });
});

app.post('/api/auth/login', (req: AuthenticatedRequest, res: Response) => {
  purgeExpiredDeletedAccounts();
  const { identifier, email, phone, password } = req.body || {};
  const rawId = String(identifier || email || phone || '').trim();
  const loginId = rawId.toLowerCase();

  if (!loginId || !password) {
    res.status(400).json({ error: 'Phone/email and password are required' });
    return;
  }

  let row = db
    .prepare("SELECT * FROM users WHERE (LOWER(email) = ? OR LOWER(username) = ?) AND role = 'student'")
    .get(loginId, loginId) as any;

  if (!row) {
    const digits = normalizePhoneDigits(rawId);
    if (digits.length >= 7) {
      row = findUserByPhone(digits, 'student');
    }
  }

  if (!row || !verifyPassword(String(password), row.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  if (row.deleted_at) {
    res.status(403).json({
      code: 'ACCOUNT_DELETED',
      purge_at: row.purge_at,
      deletion_note: row.deletion_note || '',
      error: 'هذا الحساب محذوف حالياً. يرجى التواصل مع الدعم الفني لاستعادته قبل انتهاء مهلة الـ 15 يوماً.',
    });
    return;
  }

  if (row.approval_status === 'pending') {
    res.status(403).json({
      code: 'PENDING_APPROVAL',
      error: 'حسابك قيد المراجعة وبانتظار موافقة الإدارة قبل تسجيل الدخول.',
    });
    return;
  }

  if (row.approval_status === 'rejected') {
    res.status(403).json({
      code: 'ACCOUNT_REJECTED',
      error: 'تم رفض طلب تفعيل هذا الحساب من قبل الإدارة.',
    });
    return;
  }

  if (row.is_blocked) {
    res.status(403).json({ error: 'This account has been blocked by administration' });
    return;
  }

  const token = createSessionForUser(Number(row.id));
  setSessionCookie(req, res, token);
  res.json({ user: formatUserRow(row), token });
});

app.post('/api/auth/admin-login', (req: AuthenticatedRequest, res: Response) => {
  const { username, password } = req.body || {};
  const rawId = String(username || '').trim();
  const loginId = rawId.toLowerCase();

  if (!loginId || !password) {
    res.status(400).json({ error: 'Username, email, or phone and password are required' });
    return;
  }

  let row = db
    .prepare(
      "SELECT * FROM users WHERE (LOWER(username) = ? OR LOWER(email) = ?) AND role IN ('super_admin', 'supervisor')"
    )
    .get(loginId, loginId) as any;

  if (!row) {
    const digits = normalizePhoneDigits(rawId);
    if (digits.length >= 8) {
      const foundByPhone = findUserByPhone(digits);
      if (foundByPhone && (foundByPhone.role === 'super_admin' || foundByPhone.role === 'supervisor')) {
        row = foundByPhone;
      }
    }
  }

  if (!row || !verifyPassword(String(password), row.password_hash)) {
    res.status(401).json({ error: 'Invalid admin or supervisor credentials' });
    return;
  }

  if (row.is_blocked) {
    res.status(403).json({ error: 'This supervisor account is blocked' });
    return;
  }

  const token = createSessionForUser(Number(row.id));
  setSessionCookie(req, res, token);
  logStaffActivity(
    { id: Number(row.id), username: row.username, full_name: row.full_name, role: row.role },
    'login',
    'auth',
    Number(row.id),
    'تسجيل دخول إلى لوحة الإدارة',
    'Signed in to Admin Portal'
  );
  res.json({ user: formatUserRow(row), token });
});

app.post('/api/auth/supervisor-register', (req: AuthenticatedRequest, res: Response) => {
  const { full_name, username, email, phone, password, passcode } = req.body || {};

  if (!full_name || !username || !email || !password || !passcode) {
    res.status(400).json({ error: 'All fields including supervisor registration passcode are required' });
    return;
  }

  const cleanUsername = String(username).trim().toLowerCase();
  const cleanEmail = String(email).trim().toLowerCase();
  const cleanPhone = String(phone || '').trim().slice(0, 30);
  const phoneDigits = normalizePhoneDigits(cleanPhone);

  if (!/^[a-z0-9_.-]{3,32}$/i.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3-32 alphanumeric/underscore characters' });
    return;
  }
  if (cleanPhone && phoneDigits.length < 8) {
    res.status(400).json({ error: 'رقم الهاتف يجب أن لا يقل عن 8 أرقام' });
    return;
  }
  if (phoneDigits.length >= 8 && findUserByPhone(phoneDigits)) {
    res.status(409).json({ error: 'رقم الهاتف مستخدم بالفعل في حساب آخر' });
    return;
  }
  if (String(password).length < 4) {
    res.status(400).json({ error: 'Password must be at least 4 characters' });
    return;
  }

  const codeRow = db
    .prepare('SELECT * FROM supervisor_passcodes WHERE code = ? AND is_active = 1')
    .get(String(passcode).trim()) as any;

  if (!codeRow) {
    res.status(403).json({ error: 'Invalid or inactive supervisor registration passcode' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .get(cleanUsername, cleanEmail);
  if (existing) {
    res.status(409).json({ error: 'Username or email is already taken' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO users (
        username, email, phone, full_name, role, is_primary, is_blocked,
        password_hash, password_cipher, permission_tier, permissions_json, last_active_at
      ) VALUES (?, ?, ?, ?, 'supervisor', 0, 0, ?, ?, ?, ?, datetime('now'))`
    )
    .run(
      cleanUsername,
      cleanEmail,
      cleanPhone,
      String(full_name).trim(),
      hashPassword(String(password)),
      encryptPasswordVault(String(password)),
      codeRow.permission_tier,
      codeRow.permissions_json
    );

  db.prepare('UPDATE supervisor_passcodes SET usage_count = usage_count + 1 WHERE id = ?').run(codeRow.id);

  const userId = Number(result.lastInsertRowid);
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
  const token = createSessionForUser(userId);
  setSessionCookie(req, res, token);
  logStaffActivity(
    { id: userId, username: cleanUsername, full_name: String(full_name).trim(), role: 'supervisor' },
    'register',
    'supervisor',
    userId,
    `تسجيل حساب مشرف جديد باستخدام كود (${codeRow.code})`,
    `Registered new supervisor account using passcode (${codeRow.code})`
  );

  res.status(201).json({ user: formatUserRow(userRow), token });
});

app.post('/api/auth/logout', (req: AuthenticatedRequest, res: Response) => {
  const authHeader = req.headers.authorization;
  const cookies = parseCookies(req.headers.cookie);
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : cookies.cp_session;
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password || String(new_password).length < 4) {
    res.status(400).json({ error: 'Current password and new password (min 4 chars) are required' });
    return;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as any;
  if (!userRow || !verifyPassword(String(current_password), userRow.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ?, password_cipher = ? WHERE id = ?').run(
    hashPassword(String(new_password)),
    encryptPasswordVault(String(new_password)),
    req.user!.id
  );

  res.json({ ok: true });
});

app.put('/api/auth/my-profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  purgeExpiredDeletedAccounts();
  const userId = req.user!.id;
  const current = db.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(userId) as any;
  if (!current) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  const { full_name, username, email, phone, current_password } = req.body || {};

  const cleanName = typeof full_name === 'string' ? full_name.trim() : String(current.full_name || '');
  if (!cleanName || cleanName.length < 2 || cleanName.length > 80) {
    res.status(400).json({ error: 'الاسم الكامل يجب أن يكون من حرفين على الأقل' });
    return;
  }

  const requestedUsername =
    typeof username === 'string' && username.trim()
      ? username.trim().toLowerCase()
      : String(current.username || '').toLowerCase();
  const usernameChanged = requestedUsername !== String(current.username || '').toLowerCase();

  if (usernameChanged) {
    if (!/^[a-z0-9_.-]{3,32}$/i.test(requestedUsername)) {
      res.status(400).json({ error: 'اسم المستخدم يجب أن يكون 3-32 حرفاً إنجليزياً أو أرقاماً أو (. _ -)' });
      return;
    }
    const existingUsername = db
      .prepare('SELECT id FROM users WHERE LOWER(username) = ? AND id != ?')
      .get(requestedUsername, userId);
    if (existingUsername) {
      res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل في حساب آخر' });
      return;
    }
  }

  const rawEmail = typeof email === 'string' ? email.trim().toLowerCase() : String(current.email || '').toLowerCase();
  const emailChanged = Boolean(rawEmail) && rawEmail !== String(current.email || '').toLowerCase();
  let finalEmail = String(current.email || '');

  if (rawEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      res.status(400).json({ error: 'صيغة البريد الإلكتروني غير صحيحة' });
      return;
    }
    if (emailChanged) {
      const existingEmail = db
        .prepare('SELECT id, deleted_at FROM users WHERE LOWER(email) = ? AND id != ?')
        .get(rawEmail, userId) as any;
      if (existingEmail) {
        res.status(409).json({
          error: existingEmail.deleted_at
            ? 'البريد الإلكتروني مرتبط بحساب محذوف قيد الاحتفاظ (15 يوماً)'
            : 'البريد الإلكتروني مستخدم بالفعل في حساب آخر',
        });
        return;
      }
      finalEmail = rawEmail;
    }
  } else if (req.user!.role !== 'student') {
    res.status(400).json({ error: 'البريد الإلكتروني مطلوب لحساب الإدارة والمشرفين' });
    return;
  }

  if (usernameChanged || emailChanged) {
    if (!current_password || !verifyPassword(String(current_password), current.password_hash)) {
      res.status(400).json({
        error: 'يرجى إدخال كلمة المرور الحالية لتأكيد تغيير اسم المستخدم أو البريد الإلكتروني',
      });
      return;
    }
  }

  const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 30) : String(current.phone || '');
  const phoneDigits = normalizePhoneDigits(cleanPhone);
  if (req.user!.role === 'student' && phoneDigits.length < 8) {
    res.status(400).json({ error: 'رقم الهاتف يجب أن لا يقل عن 8 أرقام' });
    return;
  }
  if (phoneDigits.length >= 8) {
    const existingPhone = findUserByPhone(phoneDigits);
    if (existingPhone && Number(existingPhone.id) !== userId) {
      res.status(409).json({
        error: existingPhone.deleted_at
          ? 'رقم الهاتف مرتبط بحساب محذوف قيد الاحتفاظ (15 يوماً)'
          : 'رقم الهاتف مستخدم بالفعل في حساب آخر',
      });
      return;
    }
  }

  db.prepare('UPDATE users SET full_name = ?, username = ?, email = ?, phone = ? WHERE id = ?').run(
    cleanName,
    requestedUsername,
    finalEmail,
    cleanPhone,
    userId
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
  if (req.user!.role === 'super_admin' || req.user!.role === 'supervisor') {
    logStaffActivity(
      { id: userId, username: updated.username, full_name: updated.full_name, role: updated.role },
      'update_own_profile',
      'user',
      userId,
      `تحديث البيانات الشخصية واسم المستخدم (@${updated.username})`,
      `Updated own profile & username (@${updated.username})`
    );
  }

  res.json({ user: formatUserRow(updated) });
});

app.post('/api/auth/forgot-password/student/verify', checkForgotRateLimit, (req: Request, res: Response) => {
  const { identifier, email, birth_date, phone } = req.body || {};
  const rawId = String(identifier || email || phone || '').trim();
  const cleanId = rawId.toLowerCase();
  const cleanBirth = String(birth_date || '').trim();
  const cleanPhone = normalizePhoneDigits(phone || rawId);

  if (!cleanId || !cleanBirth || cleanPhone.length < 7) {
    res.status(400).json({ error: 'Phone/email, birth date, and registered phone number are required' });
    return;
  }

  let row = db
    .prepare("SELECT * FROM users WHERE LOWER(email) = ? AND role = 'student'")
    .get(cleanId) as any;

  if (!row) {
    const idDigits = normalizePhoneDigits(rawId);
    if (idDigits.length >= 7) {
      row = findUserByPhone(idDigits, 'student');
    }
  }

  const phoneMatch =
    row &&
    ((normalizePhoneDigits(row.phone) && normalizePhoneDigits(row.phone) === cleanPhone) ||
      (normalizePhoneDigits(row.guardian_phone) && normalizePhoneDigits(row.guardian_phone) === cleanPhone));

  if (row && row.deleted_at) {
    res.status(403).json({
      code: 'ACCOUNT_DELETED',
      error: 'هذا الحساب محذوف حالياً — يرجى التواصل مع الدعم الفني لاستعادته.',
    });
    return;
  }

  if (!row || row.is_blocked || String(row.birth_date || '').trim() !== cleanBirth || !phoneMatch) {
    res.status(400).json({ error: 'Verification details do not match our records' });
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

  db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(row.id);
  db.prepare(
    'INSERT INTO password_reset_tokens (token_hash, user_id, role, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, row.id, 'student', expiresAt);

  res.json({ reset_token: rawToken, full_name: row.full_name });
});

app.post('/api/auth/forgot-password/supervisor/verify', checkForgotRateLimit, (req: Request, res: Response) => {
  const { username, passcode } = req.body || {};
  const cleanId = String(username || '').trim().toLowerCase();
  const cleanPasscode = String(passcode || '').trim();

  if (!cleanId || !cleanPasscode) {
    res.status(400).json({ error: 'Username/email and an active supervisor passcode are required' });
    return;
  }

  const row = db
    .prepare(
      "SELECT * FROM users WHERE (LOWER(username) = ? OR LOWER(email) = ?) AND role IN ('supervisor', 'super_admin') AND is_primary = 0"
    )
    .get(cleanId, cleanId) as any;

  const codeRow = db
    .prepare('SELECT id FROM supervisor_passcodes WHERE code = ? AND is_active = 1')
    .get(cleanPasscode) as any;

  if (!row || row.is_blocked || !codeRow) {
    res.status(400).json({ error: 'Verification details do not match our records' });
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

  db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(row.id);
  db.prepare(
    'INSERT INTO password_reset_tokens (token_hash, user_id, role, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, row.id, 'supervisor', expiresAt);

  res.json({ reset_token: rawToken, full_name: row.full_name });
});

app.post('/api/auth/forgot-password/supervisor/send-code', checkForgotRateLimit, async (req: Request, res: Response) => {
  const { email } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'Valid Gmail / email address is required' });
    return;
  }

  const row = db
    .prepare("SELECT * FROM users WHERE LOWER(email) = ? AND role IN ('supervisor', 'super_admin') AND is_primary = 0")
    .get(cleanEmail) as any;

  let delivery: 'email' | 'console' = process.env.RESEND_API_KEY?.trim() ? 'email' : 'console';

  if (row && !row.is_blocked) {
    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

    db.prepare('DELETE FROM password_reset_otps WHERE user_id = ?').run(row.id);
    db.prepare(
      'INSERT INTO password_reset_otps (user_id, email, code_hash, code_cipher, attempts, expires_at) VALUES (?, ?, ?, ?, 0, ?)'
    ).run(row.id, row.email, codeHash, encryptPasswordVault(code), expiresAt);

    delivery = await sendSupervisorOtpEmail(row.email, row.full_name, code);
  }

  res.json({ ok: true, delivery });
});

app.post('/api/auth/forgot-password/supervisor/verify-code', checkForgotRateLimit, (req: Request, res: Response) => {
  const { email, code } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanCode = String(code || '').trim();

  if (!cleanEmail || !cleanCode) {
    res.status(400).json({ error: 'Email and 6-digit verification code are required' });
    return;
  }

  const row = db
    .prepare("SELECT * FROM users WHERE LOWER(email) = ? AND role IN ('supervisor', 'super_admin') AND is_primary = 0")
    .get(cleanEmail) as any;

  if (!row || row.is_blocked) {
    res.status(400).json({ error: 'Invalid or expired verification code' });
    return;
  }

  const otpRow = db
    .prepare('SELECT * FROM password_reset_otps WHERE user_id = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1')
    .get(row.id) as any;

  if (!otpRow || new Date(otpRow.expires_at).getTime() <= Date.now() || otpRow.attempts >= 5) {
    res.status(400).json({ error: 'Invalid or expired verification code' });
    return;
  }

  const candidateHash = crypto.createHash('sha256').update(cleanCode).digest('hex');
  const hashA = Buffer.from(candidateHash, 'hex');
  const hashB = Buffer.from(String(otpRow.code_hash), 'hex');
  if (hashA.length !== hashB.length || !crypto.timingSafeEqual(hashA, hashB)) {
    db.prepare('UPDATE password_reset_otps SET attempts = attempts + 1 WHERE id = ?').run(otpRow.id);
    res.status(400).json({ error: 'Invalid or expired verification code' });
    return;
  }

  db.prepare("UPDATE password_reset_otps SET used_at = datetime('now') WHERE id = ?").run(otpRow.id);

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

  db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(row.id);
  db.prepare(
    'INSERT INTO password_reset_tokens (token_hash, user_id, role, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, row.id, 'supervisor', expiresAt);

  res.json({ reset_token: rawToken, full_name: row.full_name });
});

app.post('/api/auth/forgot-password/reset', checkForgotRateLimit, (req: Request, res: Response) => {
  const { reset_token, new_password } = req.body || {};
  if (!reset_token || typeof reset_token !== 'string' || !new_password || String(new_password).length < 4) {
    res.status(400).json({ error: 'Valid reset token and new password (min 4 characters) are required' });
    return;
  }

  const tokenHash = crypto.createHash('sha256').update(reset_token).digest('hex');
  const tokenRow = db
    .prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL')
    .get(tokenHash) as any;

  if (!tokenRow || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    res.status(400).json({ error: 'Reset token is invalid or has expired' });
    return;
  }

  const userRow = db
    .prepare('SELECT id, is_primary, is_blocked, deleted_at FROM users WHERE id = ?')
    .get(tokenRow.user_id) as any;
  if (!userRow || userRow.is_primary || userRow.is_blocked || userRow.deleted_at) {
    res.status(403).json({ error: 'Account is not eligible for self-service password reset' });
    return;
  }

  db.prepare("UPDATE password_reset_tokens SET used_at = datetime('now') WHERE token_hash = ?").run(tokenHash);
  db.prepare('UPDATE users SET password_hash = ?, password_cipher = ? WHERE id = ?').run(
    hashPassword(String(new_password)),
    encryptPasswordVault(String(new_password)),
    userRow.id
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userRow.id);
  db.prepare(
    "UPDATE password_reset_requests SET status = 'resolved', resolved_at = datetime('now') WHERE user_id = ? AND status = 'pending'"
  ).run(userRow.id);

  res.json({ ok: true });
});

app.post('/api/auth/forgot-password/request', checkForgotRateLimit, (req: Request, res: Response) => {
  const { role, identifier, contact_phone, note } = req.body || {};
  const targetRole = role === 'supervisor' ? 'supervisor' : 'student';
  const cleanId = String(identifier || '').trim().toLowerCase();

  if (!cleanId) {
    res.status(400).json({ error: 'Email or username is required' });
    return;
  }

  let userRow =
    targetRole === 'supervisor'
      ? (db
          .prepare(
            "SELECT id, role, is_primary, is_blocked, deleted_at FROM users WHERE (LOWER(username) = ? OR LOWER(email) = ?) AND role IN ('supervisor', 'super_admin') AND is_primary = 0"
          )
          .get(cleanId, cleanId) as any)
      : (db
          .prepare(
            "SELECT id, role, is_primary, is_blocked, deleted_at FROM users WHERE (LOWER(email) = ? OR LOWER(username) = ?) AND role = 'student'"
          )
          .get(cleanId, cleanId) as any);

  if (!userRow && targetRole === 'student') {
    const idDigits = normalizePhoneDigits(cleanId);
    if (idDigits.length >= 7) {
      userRow = findUserByPhone(idDigits, 'student');
    }
  }

  if (userRow && !userRow.is_blocked && !userRow.is_primary && !userRow.deleted_at) {
    const existingPending = db
      .prepare("SELECT id FROM password_reset_requests WHERE user_id = ? AND status = 'pending'")
      .get(userRow.id) as any;

    if (existingPending) {
      db.prepare(
        "UPDATE password_reset_requests SET contact_phone = ?, note = ?, created_at = datetime('now') WHERE id = ?"
      ).run(String(contact_phone || '').trim().slice(0, 40), String(note || '').trim().slice(0, 300), existingPending.id);
    } else {
      db.prepare(
        `INSERT INTO password_reset_requests (user_id, role, identifier, contact_phone, note, status)
         VALUES (?, ?, ?, ?, ?, 'pending')`
      ).run(
        userRow.id,
        targetRole,
        cleanId.slice(0, 120),
        String(contact_phone || '').trim().slice(0, 40),
        String(note || '').trim().slice(0, 300)
      );
    }
  }

  // Always respond identically to avoid account enumeration
  res.json({ ok: true });
});

// ========================
// PUBLIC & STUDENT CATALOG / PLAYER ROUTES
// ========================

function isCourseAllowedForStudentYear(course: any, user?: UserProfile | null): boolean {
  if (!user || user.role !== 'student' || !user.academic_year) return true;
  if (course.course_scope === 'general' || course.track_id === null) return true;
  const yr = String(course.target_year || 'all');
  if (!['1', '2', '3'].includes(yr)) return true;
  return yr === String(user.academic_year);
}

function computeCourseCertificateStatus(
  course: any,
  userId: number | null,
  totalLessons: number,
  completedLessons: number,
  isStaff: boolean
) {
  const hasCertificate = course.has_certificate !== false;
  const requireExamPass = Boolean(course.require_exam_pass);
  const minExamScorePct = Math.min(100, Math.max(0, Number(course.min_exam_score_pct ?? 60) || 0));
  const lessonsCompleted = totalLessons > 0 && completedLessons >= totalLessons;

  let totalExamPoints = 0;
  let earnedExamPoints = 0;
  let hasPendingEssay = false;
  let alreadyClaimed = false;

  if (requireExamPass || userId) {
    const qRow = db
      .prepare(
        `SELECT COALESCE(SUM(q.points), 0) as total_pts
         FROM lesson_exam_questions q
         JOIN lessons l ON l.id = q.lesson_id
         WHERE l.course_id = ?`
      )
      .get(course.id) as { total_pts: number } | undefined;
    totalExamPoints = Number(qRow?.total_pts || 0);
  }

  if (userId) {
    const subs = db
      .prepare(
        `SELECT s.mcq_score, s.essay_score, s.essay_total, s.status
         FROM lesson_exam_submissions s
         JOIN lessons l ON l.id = s.lesson_id
         WHERE l.course_id = ? AND s.user_id = ?`
      )
      .all(course.id, userId) as any[];

    for (const s of subs) {
      earnedExamPoints += Number(s.mcq_score || 0) + Number(s.essay_score || 0);
      if (Number(s.essay_total || 0) > 0 && s.status !== 'graded') {
        hasPendingEssay = true;
      }
    }

    const existingCert = db
      .prepare('SELECT id FROM certificates WHERE user_id = ? AND course_id = ?')
      .get(userId, course.id);
    alreadyClaimed = Boolean(existingCert);
  }

  const scorePct = totalExamPoints > 0 ? Math.min(100, Math.round((earnedExamPoints / totalExamPoints) * 100)) : 100;

  let eligible = false;
  let reason: 'disabled' | 'incomplete_lessons' | 'low_exam_score' | 'pending_grading' | 'eligible' | 'claimed' =
    'eligible';

  if (alreadyClaimed) {
    eligible = true;
    reason = 'claimed';
  } else if (!hasCertificate) {
    eligible = false;
    reason = 'disabled';
  } else if (!isStaff && !lessonsCompleted) {
    eligible = false;
    reason = 'incomplete_lessons';
  } else if (!isStaff && requireExamPass && totalExamPoints > 0 && scorePct < minExamScorePct) {
    eligible = false;
    reason = hasPendingEssay ? 'pending_grading' : 'low_exam_score';
  } else {
    eligible = true;
    reason = 'eligible';
  }

  return {
    has_certificate: hasCertificate,
    require_exam_pass: requireExamPass,
    min_exam_score_pct: minExamScorePct,
    total_exam_points: totalExamPoints,
    earned_exam_points: earnedExamPoints,
    score_pct: scorePct,
    has_pending_essay: hasPendingEssay,
    lessons_completed: lessonsCompleted,
    eligible,
    already_claimed: alreadyClaimed,
    reason,
  };
}

app.get('/api/catalog', (req: AuthenticatedRequest, res: Response) => {
  const tracks = db.prepare('SELECT * FROM tracks ORDER BY sort_order ASC, id ASC').all();
  const rawCourses = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) as lessons_count
       FROM courses c
       WHERE c.is_published = 1
       ORDER BY c.id ASC`
    )
    .all() as any[];

  let enrolledMap = new Map<number, string>();
  let pendingIds = new Set<number>();
  const completedMap = new Map<number, number>();

  if (req.user) {
    const enrolls = db
      .prepare("SELECT course_id, granted_by FROM enrollments WHERE user_id = ? AND status = 'active'")
      .all(req.user.id) as { course_id: number; granted_by: string }[];
    for (const e of enrolls) enrolledMap.set(e.course_id, e.granted_by);

    const pendings = db
      .prepare("SELECT course_id FROM payments WHERE user_id = ? AND status = 'pending'")
      .all(req.user.id) as { course_id: number }[];
    for (const p of pendings) pendingIds.add(p.course_id);

    const prog = db
      .prepare('SELECT course_id, COUNT(*) as c FROM lesson_progress WHERE user_id = ? AND completed = 1 GROUP BY course_id')
      .all(req.user.id) as { course_id: number; c: number }[];
    for (const row of prog) completedMap.set(row.course_id, row.c);
  }

  const isStaff = req.user?.role === 'super_admin' || req.user?.role === 'supervisor';

  const courses = rawCourses
    .map((raw) => {
      const c = resolveCoursePricing(raw);
      const completedLessons = completedMap.get(c.id) || 0;
      const totalLessons = Number(c.lessons_count || 0);
      const isEnrolled = isStaff || enrolledMap.has(c.id);
      const certStatus =
        req.user && isEnrolled
          ? computeCourseCertificateStatus(c, req.user.id, totalLessons, completedLessons, isStaff)
          : undefined;
      return {
        ...c,
        is_enrolled: isEnrolled,
        enrollment_type: enrolledMap.get(c.id) || null,
        pending_payment: pendingIds.has(c.id),
        completed_lessons: completedLessons,
        ...(certStatus ? { certificate_status: certStatus } : {}),
      };
    })
    .filter((c) => isStaff || isCourseAllowedForStudentYear(c, req.user) || enrolledMap.has(c.id));

  res.json({ tracks, courses });
});

app.get('/api/courses/:id', (req: AuthenticatedRequest, res: Response) => {
  const courseId = Number(req.params.id);
  const rawCourse = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) as lessons_count
       FROM courses c WHERE c.id = ?`
    )
    .get(courseId) as any;

  if (!rawCourse) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }

  const course = resolveCoursePricing(rawCourse);

  const isStaff = req.user?.role === 'super_admin' || req.user?.role === 'supervisor';
  let isEnrolled = isStaff;
  let enrollmentType: string | null = null;
  let enrolledAtMs: number | null = null;
  let pendingPayment = false;

  if (req.user && !isEnrolled) {
    const enr = db
      .prepare("SELECT id, granted_by, created_at FROM enrollments WHERE user_id = ? AND course_id = ? AND status = 'active'")
      .get(req.user.id, courseId) as any;
    if (enr) {
      isEnrolled = true;
      enrollmentType = enr.granted_by;
      enrolledAtMs = enr.created_at ? new Date(enr.created_at).getTime() : Date.now();
    }
    const pay = db
      .prepare("SELECT id FROM payments WHERE user_id = ? AND course_id = ? AND status = 'pending'")
      .get(req.user.id, courseId);
    if (pay) pendingPayment = true;
  }

  if (!isStaff && !isEnrolled && req.user && !isCourseAllowedForStudentYear(course, req.user)) {
    res.status(403).json({ error: 'This course belongs to another academic year' });
    return;
  }

  const rawLessons = db
    .prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY order_index ASC, id ASC')
    .all(courseId) as any[];

  const progressMap = new Map<number, { completed: boolean; last_code: string | null; code_runs: number }>();
  if (req.user) {
    const rows = db
      .prepare('SELECT lesson_id, completed, last_code, code_runs FROM lesson_progress WHERE user_id = ? AND course_id = ?')
      .all(req.user.id, courseId) as any[];
    for (const r of rows) {
      progressMap.set(r.lesson_id, {
        completed: Boolean(r.completed),
        last_code: r.last_code,
        code_runs: r.code_runs || 0,
      });
    }
  }

  const canAccessPaid = Boolean(course.is_free) || isEnrolled;

  const lessons = rawLessons.map((l, idx) => {
    const baseAccess = Boolean(req.user) && (canAccessPaid || Boolean(l.is_free_preview));
    let lockReason: 'paid' | 'previous_lesson' | 'scheduled_day' | null = null;
    let unlockInDays = 0;

    if (!baseAccess) {
      lockReason = 'paid';
    } else if (!isStaff) {
      const reqPrev = Boolean(l.require_previous);
      const afterDays = Number(l.unlock_after_days) || 0;

      if (afterDays > 0) {
        if (!enrolledAtMs) {
          lockReason = 'scheduled_day';
          unlockInDays = afterDays;
        } else {
          const daysElapsed = Math.floor((Date.now() - enrolledAtMs) / 86400_000);
          if (daysElapsed < afterDays) {
            lockReason = 'scheduled_day';
            unlockInDays = afterDays - daysElapsed;
          }
        }
      }

      if (!lockReason && reqPrev && idx > 0) {
        const prevLesson = rawLessons[idx - 1];
        const prevProg = progressMap.get(prevLesson.id);
        if (!prevProg?.completed) {
          lockReason = 'previous_lesson';
        }
      }
    }

    const unlocked = lockReason === null;
    const prog = progressMap.get(l.id);

    let examQuestions: any[] = [];
    let examSubmission: any = null;

    if (unlocked) {
      const qRows = db
        .prepare('SELECT * FROM lesson_exam_questions WHERE lesson_id = ? ORDER BY order_index ASC, id ASC')
        .all(l.id) as any[];

      if (req.user) {
        const subRow = db
          .prepare('SELECT * FROM lesson_exam_submissions WHERE lesson_id = ? AND user_id = ?')
          .get(l.id, req.user.id) as any;
        if (subRow) {
          let parsedAns: Record<string, any> = {};
          try {
            parsedAns = JSON.parse(subRow.answers_json || '{}');
          } catch {
            parsedAns = {};
          }
          examSubmission = {
            id: subRow.id,
            lesson_id: subRow.lesson_id,
            user_id: subRow.user_id,
            answers: parsedAns,
            mcq_score: subRow.mcq_score,
            mcq_total: subRow.mcq_total,
            essay_score: subRow.essay_score,
            essay_total: subRow.essay_total,
            admin_feedback: subRow.admin_feedback || '',
            status: subRow.status,
            submitted_at: subRow.submitted_at,
            graded_at: subRow.graded_at,
          };
        }
      }

      const revealAnswerKey = isStaff || Boolean(examSubmission);
      examQuestions = qRows.map((q) => {
        let opts: string[] = [];
        try {
          opts = JSON.parse(q.options_json || '[]');
        } catch {
          opts = [];
        }
        return {
          id: q.id,
          lesson_id: q.lesson_id,
          order_index: q.order_index,
          question_type: q.question_type,
          prompt_ar: q.prompt_ar,
          prompt_en: q.prompt_en,
          options: opts,
          points: q.points,
          ...(revealAnswerKey
            ? {
                correct_option_index: q.correct_option_index,
                model_answer: q.model_answer || '',
              }
            : {}),
        };
      });
    }

    return {
      id: l.id,
      course_id: l.course_id,
      order_index: l.order_index,
      title_ar: l.title_ar,
      title_en: l.title_en,
      content_ar: unlocked ? l.content_ar : '',
      content_en: unlocked ? l.content_en : '',
      video_url: unlocked ? l.video_url : '',
      attachment_name: unlocked ? l.attachment_name || '' : '',
      attachment_data: unlocked ? l.attachment_data || '' : '',
      duration_minutes: l.duration_minutes,
      code_language: l.code_language,
      starter_code: unlocked ? l.starter_code : '',
      solution_code: unlocked && isStaff ? l.solution_code : '',
      is_free_preview: Boolean(l.is_free_preview),
      require_previous: Boolean(l.require_previous),
      unlock_after_days: Number(l.unlock_after_days) || 0,
      is_locked: !unlocked,
      lock_reason: lockReason,
      unlock_in_days: unlockInDays,
      completed: prog?.completed || false,
      last_code: prog?.last_code || null,
      code_runs: prog?.code_runs || 0,
      exam_questions: examQuestions,
      exam_submission: examSubmission,
      created_at: l.created_at,
    };
  });

  const completedCount = lessons.filter((l) => l.completed).length;
  const certStatus = computeCourseCertificateStatus(
    course,
    req.user ? req.user.id : null,
    lessons.length,
    completedCount,
    isStaff
  );

  res.json({
    course: {
      ...course,
      is_enrolled: isEnrolled,
      enrollment_type: enrollmentType,
      pending_payment: pendingPayment,
      certificate_status: certStatus,
    },
    lessons,
  });
});

app.post('/api/lessons/:id/exam/submit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const lessonId = Number(req.params.id);
  const { answers } = req.body || {};

  const lesson = db.prepare('SELECT id, course_id, is_free_preview FROM lessons WHERE id = ?').get(lessonId) as any;
  if (!lesson) {
    res.status(404).json({ error: 'Lesson not found' });
    return;
  }

  const rawCourse = db.prepare('SELECT * FROM courses WHERE id = ?').get(lesson.course_id) as any;
  const course = rawCourse ? resolveCoursePricing(rawCourse) : null;
  const isStaff = req.user!.role === 'super_admin' || req.user!.role === 'supervisor';
  const enrolled = db
    .prepare("SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? AND status = 'active'")
    .get(req.user!.id, lesson.course_id);

  if (!isStaff && !course?.is_free && !enrolled && !lesson.is_free_preview) {
    res.status(403).json({ error: 'You are not enrolled in this course' });
    return;
  }

  const qRows = db
    .prepare('SELECT * FROM lesson_exam_questions WHERE lesson_id = ? ORDER BY order_index ASC, id ASC')
    .all(lessonId) as any[];

  if (qRows.length === 0) {
    res.status(400).json({ error: 'This lesson has no exam questions' });
    return;
  }

  const ansMap: Record<string, number | string> = {};
  let mcqScore = 0;
  let mcqTotal = 0;
  let essayTotal = 0;
  let hasEssay = false;

  for (const q of qRows) {
    const rawAns = answers?.[String(q.id)];
    const pts = Number(q.points) || 1;
    if (q.question_type === 'mcq') {
      mcqTotal += pts;
      const chosen = typeof rawAns === 'number' || typeof rawAns === 'string' ? Number(rawAns) : -1;
      ansMap[String(q.id)] = chosen;
      if (!Number.isNaN(chosen) && chosen === Number(q.correct_option_index)) {
        mcqScore += pts;
      }
    } else {
      hasEssay = true;
      essayTotal += pts;
      ansMap[String(q.id)] = String(rawAns || '').trim().slice(0, 5000);
    }
  }

  const status = hasEssay ? 'submitted' : 'graded';
  db.prepare(
    `INSERT INTO lesson_exam_submissions (
      lesson_id, user_id, answers_json, mcq_score, mcq_total, essay_score, essay_total,
      admin_feedback, status, submitted_at, graded_at
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, '', ?, datetime('now'), CASE WHEN ? = 'graded' THEN datetime('now') ELSE NULL END)
    ON CONFLICT(lesson_id, user_id) DO UPDATE SET
      answers_json = excluded.answers_json,
      mcq_score = excluded.mcq_score,
      mcq_total = excluded.mcq_total,
      essay_score = NULL,
      essay_total = excluded.essay_total,
      admin_feedback = '',
      status = excluded.status,
      submitted_at = datetime('now'),
      graded_at = CASE WHEN excluded.status = 'graded' THEN datetime('now') ELSE NULL END`
  ).run(lessonId, req.user!.id, JSON.stringify(ansMap), mcqScore, mcqTotal, essayTotal, status, status);

  const subRow = db
    .prepare('SELECT * FROM lesson_exam_submissions WHERE lesson_id = ? AND user_id = ?')
    .get(lessonId, req.user!.id) as any;

  const examQuestions = qRows.map((q) => {
    let opts: string[] = [];
    try {
      opts = JSON.parse(q.options_json || '[]');
    } catch {
      opts = [];
    }
    return {
      id: q.id,
      lesson_id: q.lesson_id,
      order_index: q.order_index,
      question_type: q.question_type,
      prompt_ar: q.prompt_ar,
      prompt_en: q.prompt_en,
      options: opts,
      correct_option_index: q.correct_option_index,
      model_answer: q.model_answer || '',
      points: q.points,
    };
  });

  res.json({
    submission: {
      id: subRow.id,
      lesson_id: subRow.lesson_id,
      user_id: subRow.user_id,
      answers: ansMap,
      mcq_score: subRow.mcq_score,
      mcq_total: subRow.mcq_total,
      essay_score: subRow.essay_score,
      essay_total: subRow.essay_total,
      admin_feedback: subRow.admin_feedback || '',
      status: subRow.status,
      submitted_at: subRow.submitted_at,
      graded_at: subRow.graded_at,
    },
    exam_questions: examQuestions,
  });
});

app.post('/api/courses/:id/enroll-free', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const courseId = Number(req.params.id);
  const rawCourse = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId) as any;
  if (!rawCourse) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }
  const course = resolveCoursePricing(rawCourse);
  if (!isCourseAllowedForStudentYear(course, req.user)) {
    res.status(403).json({ error: 'هذه الدورة مخصصة لصف دراسي آخر ولا تتبع سنتك الدراسية' });
    return;
  }
  if (!course.is_free) {
    res.status(403).json({ error: 'This course requires payment or admin approval' });
    return;
  }

  const grantTag = course.pricing_mode === 'gift' ? 'gift' : 'free_course';
  db.prepare(
    `INSERT INTO enrollments (user_id, course_id, granted_by, status)
     VALUES (?, ?, ?, 'active')
     ON CONFLICT(user_id, course_id) DO UPDATE SET status = 'active', granted_by = excluded.granted_by`
  ).run(req.user!.id, courseId, grantTag);

  res.json({ ok: true });
});

app.post('/api/lessons/:id/progress', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const lessonId = Number(req.params.id);
  const { completed, last_code, ran_code } = req.body || {};

  const lesson = db.prepare('SELECT id, course_id, is_free_preview FROM lessons WHERE id = ?').get(lessonId) as any;
  if (!lesson) {
    res.status(404).json({ error: 'Lesson not found' });
    return;
  }

  const rawCourse = db.prepare('SELECT * FROM courses WHERE id = ?').get(lesson.course_id) as any;
  const course = rawCourse ? resolveCoursePricing(rawCourse) : null;
  const isStaff = req.user!.role === 'super_admin' || req.user!.role === 'supervisor';
  const enrolled = db
    .prepare("SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? AND status = 'active'")
    .get(req.user!.id, lesson.course_id);

  if (!isStaff && !course?.is_free && !enrolled && !lesson.is_free_preview) {
    res.status(403).json({ error: 'You are not enrolled in this course' });
    return;
  }

  const existing = db
    .prepare('SELECT id, completed, last_code, code_runs FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
    .get(req.user!.id, lessonId) as any;

  const nextCompleted = typeof completed === 'boolean' ? (completed ? 1 : 0) : existing?.completed || 0;
  const nextCode = typeof last_code === 'string' ? last_code.slice(0, 50000) : existing?.last_code || null;
  const nextRuns = (existing?.code_runs || 0) + (ran_code ? 1 : 0);

  db.prepare(
    `INSERT INTO lesson_progress (user_id, course_id, lesson_id, completed, last_code, code_runs, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, lesson_id) DO UPDATE SET
       completed = excluded.completed,
       last_code = excluded.last_code,
       code_runs = excluded.code_runs,
       updated_at = datetime('now')`
  ).run(req.user!.id, lesson.course_id, lessonId, nextCompleted, nextCode, nextRuns);

  db.prepare("UPDATE users SET last_active_at = datetime('now') WHERE id = ?").run(req.user!.id);

  res.json({ ok: true, completed: Boolean(nextCompleted), code_runs: nextRuns });
});

app.get('/api/payment-settings', (_req: Request, res: Response) => {
  res.json(getPublicSettings());
});

app.get('/api/public/settings', (_req: Request, res: Response) => {
  res.json(getPublicSettings());
});

const ipCountryCache = new Map<string, { code: string; expiresAt: number }>();

function getCountryLabels(codeRaw: string): { code: string; ar: string; en: string } {
  const code = codeRaw.trim().toUpperCase();
  if (!code || code === 'XX' || code === 'ZZ' || code === 'LOCAL') {
    return { code: 'LOCAL', ar: 'معاينة محلية / شبكة داخلية', en: 'Local / Preview' };
  }
  try {
    const arDisplay = new Intl.DisplayNames(['ar'], { type: 'region' });
    const enDisplay = new Intl.DisplayNames(['en'], { type: 'region' });
    const ar = arDisplay.of(code) || code;
    const en = enDisplay.of(code) || code;
    return { code, ar, en };
  } catch {
    return { code, ar: code, en: code };
  }
}

function isPrivateIp(ip: string): boolean {
  if (!ip) return true;
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('fe80:') || ip.startsWith('fc00:') || ip.startsWith('fd')) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  return false;
}

async function resolveVisitCountry(req: Request): Promise<{ code: string; ar: string; en: string }> {
  const headerCandidates = [
    req.headers['cf-ipcountry'],
    req.headers['x-appengine-country'],
    req.headers['x-vercel-ip-country'],
    req.headers['cloudfront-viewer-country'],
    req.headers['x-country-code'],
  ];
  for (const h of headerCandidates) {
    const val = Array.isArray(h) ? h[0] : h;
    if (typeof val === 'string' && /^[A-Za-z]{2}$/.test(val.trim())) {
      const upper = val.trim().toUpperCase();
      if (upper !== 'XX' && upper !== 'ZZ' && upper !== 'T1') {
        return getCountryLabels(upper);
      }
    }
  }

  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : Array.isArray(forwarded) ? forwarded[0] : '') ||
    req.socket?.remoteAddress ||
    '';
  const cleanIp = rawIp.replace(/^::ffff:/, '').trim();

  if (!cleanIp || isPrivateIp(cleanIp)) {
    return getCountryLabels('LOCAL');
  }

  const cached = ipCountryCache.get(cleanIp);
  if (cached && cached.expiresAt > Date.now()) {
    return getCountryLabels(cached.code);
  }

  try {
    const geoRes = await fetch(`https://ipwho.is/${encodeURIComponent(cleanIp)}?fields=success,country_code`, {
      signal: AbortSignal.timeout(1500),
    });
    if (geoRes.ok) {
      const geoData = (await geoRes.json()) as { success?: boolean; country_code?: string };
      if (geoData.success && geoData.country_code && /^[A-Za-z]{2}$/.test(geoData.country_code)) {
        const code = geoData.country_code.toUpperCase();
        ipCountryCache.set(cleanIp, { code, expiresAt: Date.now() + 6 * 3600_000 });
        return getCountryLabels(code);
      }
    }
  } catch {
    // fallback safely when offline or blocked
  }

  return getCountryLabels('LOCAL');
}

app.post('/api/public/visit', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawVisitor = String(req.body?.visitor_id || '').trim().slice(0, 80);
    const visitorId = rawVisitor || crypto.randomUUID();
    const rawPath = String(req.body?.path || '/').split('?')[0].trim().slice(0, 140) || '/';

    const recentSame = db
      .prepare(
        `SELECT id FROM site_visits
         WHERE visitor_id = ? AND path = ? AND created_at > datetime('now', '-20 minutes')
         LIMIT 1`
      )
      .get(visitorId, rawPath) as { id: number } | undefined;

    if (!recentSame) {
      const country = await resolveVisitCountry(req);
      db.prepare(
        `INSERT INTO site_visits (visitor_id, user_id, country_code, country_name_ar, country_name_en, path)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(visitorId, req.user?.id ?? null, country.code, country.ar, country.en, rawPath);
    }

    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

// ========================
// CERTIFICATES ROUTES
// ========================

function generateCertificateCode(): string {
  const year = new Date().getFullYear();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CERT-${year}-${rand}`;
}

app.get('/api/student/certificates', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM certificates WHERE user_id = ? ORDER BY id DESC')
    .all(req.user!.id);
  res.json({ certificates: rows });
});

app.post('/api/courses/:id/certificate', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const courseId = Number(req.params.id);
  const rawCourse = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId) as any;
  if (!rawCourse) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }
  const course = resolveCoursePricing(rawCourse);

  const existing = db
    .prepare('SELECT * FROM certificates WHERE user_id = ? AND course_id = ?')
    .get(req.user!.id, courseId) as any;
  if (existing) {
    res.json({ certificate: existing });
    return;
  }

  const isStaff = req.user!.role === 'super_admin' || req.user!.role === 'supervisor';
  const totalLessons = (db.prepare('SELECT COUNT(*) as c FROM lessons WHERE course_id = ?').get(courseId) as any).c;
  const completedLessons = (
    db
      .prepare('SELECT COUNT(*) as c FROM lesson_progress WHERE user_id = ? AND course_id = ? AND completed = 1')
      .get(req.user!.id, courseId) as any
  ).c;

  const certStatus = computeCourseCertificateStatus(
    course,
    req.user!.id,
    totalLessons,
    completedLessons,
    isStaff
  );

  if (!isStaff && !certStatus.has_certificate) {
    res.status(403).json({
      error: 'هذه الدورة غير مفعّل لها إصدار شهادة تلقائية.',
    });
    return;
  }

  if (!isStaff && (totalLessons === 0 || completedLessons < totalLessons)) {
    res.status(403).json({
      error: 'Complete 100% of course lessons first to earn your official certificate.',
    });
    return;
  }

  if (!isStaff && certStatus.require_exam_pass && certStatus.total_exam_points > 0 && certStatus.score_pct < certStatus.min_exam_score_pct) {
    if (certStatus.has_pending_essay) {
      res.status(403).json({
        error: 'يوجد سؤال مقالي بانتظار تصحيح المعلم قبل إصدار الشهادة.',
      });
      return;
    }
    res.status(403).json({
      error: `يتطلب استخراج الشهادة تحقيق ${certStatus.min_exam_score_pct}% على الأقل في اختبارات الدورة (درجتك الحالية: ${certStatus.score_pct}%).`,
    });
    return;
  }

  const code = generateCertificateCode();
  const completionDate = new Date().toISOString().slice(0, 10);
  const result = db
    .prepare(
      `INSERT INTO certificates (
        certificate_code, user_id, course_id, student_name, course_title_ar, course_title_en,
        instructor_name, completion_date, issued_by, custom_text_ar, custom_text_en, exam_score_pct
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'auto_completion', ?, ?, ?)`
    )
    .run(
      code,
      req.user!.id,
      courseId,
      req.user!.full_name,
      course.title_ar,
      course.title_en,
      course.instructor_name || getPublicSettings().platform_name_en,
      completionDate,
      course.certificate_text_ar || '',
      course.certificate_text_en || '',
      certStatus.total_exam_points > 0 ? certStatus.score_pct : null
    );

  const created = db.prepare('SELECT * FROM certificates WHERE id = ?').get(Number(result.lastInsertRowid));
  res.status(201).json({ certificate: created });
});

app.get('/api/student/payments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT p.*, c.title_ar as course_title_ar, c.title_en as course_title_en
       FROM payments p
       JOIN courses c ON c.id = p.course_id
       WHERE p.user_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(req.user!.id);
  res.json({ payments: rows });
});

app.post('/api/payments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const { course_id, method, sender_account, screenshot_data } = req.body || {};
  const courseId = Number(course_id);

  if (!['vodafone_cash', 'instapay'].includes(method)) {
    res.status(400).json({ error: 'Payment method must be vodafone_cash or instapay' });
    return;
  }

  const rawCourse = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId) as any;
  if (!rawCourse) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }
  const course = resolveCoursePricing(rawCourse);

  if (!isCourseAllowedForStudentYear(course, req.user)) {
    res.status(403).json({ error: 'This course belongs to another academic year' });
    return;
  }

  const cleanSender = typeof sender_account === 'string' ? sender_account.trim().slice(0, 120) : '';
  const cleanScreenshot = typeof screenshot_data === 'string' ? screenshot_data.trim() : '';

  // Proof screenshot is required (can be sent alone or along with sender phone/account)
  if (!cleanScreenshot) {
    res.status(400).json({ error: 'Please upload a payment proof screenshot (with or without sender account)' });
    return;
  }

  if (!isValidImageInput(cleanScreenshot)) {
    res.status(400).json({ error: 'Screenshot must be a valid PNG, JPG, or WebP image under 3MB' });
    return;
  }

  const alreadyActive = db
    .prepare("SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? AND status = 'active'")
    .get(req.user!.id, courseId);
  if (alreadyActive) {
    res.status(400).json({ error: 'You already have active access to this course' });
    return;
  }

  const alreadyPending = db
    .prepare("SELECT id FROM payments WHERE user_id = ? AND course_id = ? AND status = 'pending'")
    .get(req.user!.id, courseId);
  if (alreadyPending) {
    res.status(409).json({ error: 'You already have a pending payment request under review for this course' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO payments (user_id, course_id, amount, method, sender_account, screenshot_data, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`
    )
    .run(req.user!.id, courseId, course.effective_price || 0, method, cleanSender, cleanScreenshot);

  res.status(201).json({ id: Number(result.lastInsertRowid), status: 'pending' });
});

app.put('/api/student/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  purgeExpiredDeletedAccounts();
  const userId = req.user!.id;
  const current = db.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(userId) as any;
  if (!current) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  const {
    full_name,
    username,
    email,
    phone,
    guardian_phone,
    birth_date,
    education_system,
    academic_year,
  } = req.body || {};

  const cleanName = typeof full_name === 'string' ? full_name.trim() : current.full_name;
  if (!cleanName || cleanName.length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters' });
    return;
  }

  let finalUsername = String(current.username || '').toLowerCase();
  if (typeof username === 'string' && username.trim()) {
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,32}$/i.test(cleanUsername)) {
      res.status(400).json({ error: 'اسم المستخدم يجب أن يكون 3-32 حرفاً إنجليزياً أو أرقاماً أو (. _ -)' });
      return;
    }
    const existingU = db
      .prepare('SELECT id FROM users WHERE LOWER(username) = ? AND id != ?')
      .get(cleanUsername, userId);
    if (existingU) {
      res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل في حساب آخر' });
      return;
    }
    finalUsername = cleanUsername;
  }

  const cleanPhone = typeof phone === 'string' ? phone.trim() : String(current.phone || '');
  const phoneDigits = normalizePhoneDigits(cleanPhone);
  if (req.user!.role === 'student' && phoneDigits.length < 8) {
    res.status(400).json({ error: 'A valid phone number (at least 8 digits) is required' });
    return;
  }

  if (phoneDigits.length >= 8) {
    const existingPhone = findUserByPhone(phoneDigits);
    if (existingPhone && Number(existingPhone.id) !== userId) {
      res.status(409).json({
        error: existingPhone.deleted_at
          ? 'رقم الهاتف مرتبط بحساب محذوف قيد الاحتفاظ (15 يوماً)'
          : 'رقم الهاتف مستخدم بالفعل في حساب آخر',
      });
      return;
    }
  }

  const rawEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  let finalEmail = String(current.email || '');
  if (rawEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      res.status(400).json({ error: 'Invalid email format' });
      return;
    }
    const existingEmail = db
      .prepare('SELECT id, deleted_at FROM users WHERE LOWER(email) = ? AND id != ?')
      .get(rawEmail, userId) as any;
    if (existingEmail) {
      res.status(409).json({
        error: existingEmail.deleted_at
          ? 'البريد الإلكتروني مرتبط بحساب محذوف قيد الاحتفاظ (15 يوماً)'
          : 'البريد الإلكتروني مستخدم بالفعل في حساب آخر',
      });
      return;
    }
    finalEmail = rawEmail;
  } else if (req.user!.role === 'student' && !String(current.email || '').endsWith('@phone.local')) {
    finalEmail = `student_${phoneDigits}_${userId}@phone.local`;
  }

  const cleanGuardian =
    typeof guardian_phone === 'string' ? guardian_phone.trim().slice(0, 30) : String(current.guardian_phone || '');
  const cleanBirth =
    birth_date && /^\d{4}-\d{2}-\d{2}$/.test(String(birth_date))
      ? String(birth_date)
      : String(current.birth_date || '2009-01-01');
  const cleanEduSys = ['thanawiya', 'baccalaureate'].includes(education_system)
    ? education_system
    : current.education_system || 'thanawiya';
  const cleanAcadYear = ['1', '2', '3'].includes(String(academic_year))
    ? String(academic_year)
    : current.academic_year || '1';

  db.prepare(
    `UPDATE users
     SET full_name = ?, username = ?, email = ?, phone = ?, guardian_phone = ?, birth_date = ?, education_system = ?, academic_year = ?
     WHERE id = ?`
  ).run(cleanName, finalUsername, finalEmail, cleanPhone, cleanGuardian, cleanBirth, cleanEduSys, cleanAcadYear, userId);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  res.json({ user: formatUserRow(updated) });
});

app.post('/api/student/account/delete', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'student') {
    res.status(403).json({ error: 'Only student accounts can self-delete here' });
    return;
  }
  const { password } = req.body || {};
  if (!password) {
    res.status(400).json({ error: 'Please confirm your password to delete your account' });
    return;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(req.user!.id) as any;
  if (!userRow || !verifyPassword(String(password), userRow.password_hash)) {
    res.status(400).json({ error: 'كلمة المرور غير صحيحة / Incorrect password' });
    return;
  }

  const deletedAt = new Date().toISOString();
  const purgeAt = new Date(Date.now() + 15 * 86400_000).toISOString();

  db.prepare("UPDATE users SET deleted_at = ?, purge_at = ?, deletion_note = '' WHERE id = ?").run(
    deletedAt,
    purgeAt,
    req.user!.id
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user!.id);
  clearSessionCookie(req, res);

  res.json({ ok: true, deleted_at: deletedAt, purge_at: purgeAt });
});

// ========================
// ADMIN & SUPERVISOR ROUTES
// ========================

app.get('/api/admin/overview', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  purgeExpiredDeletedAccounts();
  const studentsCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student' AND deleted_at IS NULL").get() as any).c;
  const supervisorsCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role IN ('supervisor', 'super_admin')").get() as any).c;
  const coursesCount = (db.prepare('SELECT COUNT(*) as c FROM courses').get() as any).c;
  const lessonsCount = (db.prepare('SELECT COUNT(*) as c FROM lessons').get() as any).c;
  const pendingPayments = (db.prepare("SELECT COUNT(*) as c FROM payments WHERE status = 'pending'").get() as any).c;
  const activeEnrollments = (db.prepare("SELECT COUNT(*) as c FROM enrollments WHERE status = 'active'").get() as any).c;

  let pendingResetRequests = 0;
  if (req.user!.role === 'super_admin') {
    pendingResetRequests = (db.prepare("SELECT COUNT(*) as c FROM password_reset_requests WHERE status = 'pending'").get() as any).c;
  } else {
    if (req.user!.permissions.manage_students) {
      pendingResetRequests += (db.prepare("SELECT COUNT(*) as c FROM password_reset_requests WHERE status = 'pending' AND role = 'student'").get() as any).c;
    }
    if (req.user!.permissions.manage_supervisors) {
      pendingResetRequests += (db.prepare("SELECT COUNT(*) as c FROM password_reset_requests WHERE status = 'pending' AND role = 'supervisor'").get() as any).c;
    }
  }

  const unreadNotifications = (db.prepare('SELECT COUNT(*) as c FROM admin_notifications WHERE is_read = 0').get() as any).c;
  const pendingStudentsCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student' AND deleted_at IS NULL AND approval_status = 'pending'")
      .get() as any
  ).c;

  let unreadSupportCount = 0;
  if (req.user!.role === 'super_admin') {
    unreadSupportCount = (
      db.prepare('SELECT COALESCE(SUM(unread_for_staff), 0) as c FROM support_threads').get() as any
    ).c;
  } else {
    const canSeeUnassigned =
      req.user!.permissions.manage_students ||
      req.user!.permissions.manage_payments ||
      req.user!.permissions.manage_courses;
    unreadSupportCount = (
      db
        .prepare(
          `SELECT COALESCE(SUM(unread_for_staff), 0) as c
           FROM support_threads
           WHERE assigned_supervisor_id = ?
              OR (assigned_supervisor_id IS NULL AND ? = 1)`
        )
        .get(req.user!.id, canSeeUnassigned ? 1 : 0) as any
    ).c;
  }

  const unreadStaffChatCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM staff_messages WHERE is_read = 0 AND recipient_id = ?')
      .get(req.user!.id) as any
  ).c;

  const pendingTasksCount =
    req.user!.role === 'super_admin' || req.user!.permissions.manage_supervisors
      ? (db.prepare("SELECT COUNT(*) as c FROM supervisor_tasks WHERE status != 'completed'").get() as any).c
      : (
          db
            .prepare("SELECT COUNT(*) as c FROM supervisor_tasks WHERE assigned_to = ? AND status != 'completed'")
            .get(req.user!.id) as any
        ).c;

  const totalVisits = (db.prepare('SELECT COUNT(*) as c FROM site_visits').get() as any).c;
  const uniqueVisitors = (db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM site_visits').get() as any).c;
  const todayVisits = (
    db.prepare("SELECT COUNT(*) as c FROM site_visits WHERE date(created_at) = date('now')").get() as any
  ).c;

  const canSeeIncome = req.user!.role === 'super_admin' || req.user!.permissions.manage_payments;
  const income = canSeeIncome
    ? getIncomeSummary()
    : { dailyIncome: 0, dailyCount: 0, monthlyIncome: 0, monthlyCount: 0, totalIncome: 0, dailyBreakdown: [], monthlyBreakdown: [] };

  res.json({
    studentsCount,
    supervisorsCount,
    coursesCount,
    lessonsCount,
    pendingPayments,
    activeEnrollments,
    pendingResetRequests,
    unreadNotifications,
    pendingStudentsCount,
    unreadSupportCount,
    unreadStaffChatCount,
    pendingTasksCount,
    totalVisits,
    uniqueVisitors,
    todayVisits,
    dailyIncome: income.dailyIncome,
    monthlyIncome: income.monthlyIncome,
    totalIncome: income.totalIncome,
  });
});

function getIncomeSummary() {
  const dailyRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count
       FROM payments
       WHERE status = 'approved'
         AND date(COALESCE(reviewed_at, created_at)) = date('now')`
    )
    .get() as { total: number; count: number };

  const monthlyRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count
       FROM payments
       WHERE status = 'approved'
         AND strftime('%Y-%m', COALESCE(reviewed_at, created_at)) = strftime('%Y-%m', 'now')`
    )
    .get() as { total: number; count: number };

  const totalRow = db
    .prepare("SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count FROM payments WHERE status = 'approved'")
    .get() as { total: number; count: number };

  const dailyBreakdown = db
    .prepare(
      `SELECT date(COALESCE(reviewed_at, created_at)) as day,
              COALESCE(SUM(amount), 0) as total,
              COUNT(*) as count
       FROM payments
       WHERE status = 'approved'
       GROUP BY date(COALESCE(reviewed_at, created_at))
       ORDER BY day DESC
       LIMIT 14`
    )
    .all() as { day: string; total: number; count: number }[];

  const monthlyBreakdown = db
    .prepare(
      `SELECT strftime('%Y-%m', COALESCE(reviewed_at, created_at)) as month,
              COALESCE(SUM(amount), 0) as total,
              COUNT(*) as count
       FROM payments
       WHERE status = 'approved'
       GROUP BY strftime('%Y-%m', COALESCE(reviewed_at, created_at))
       ORDER BY month DESC
       LIMIT 12`
    )
    .all() as { month: string; total: number; count: number }[];

  return {
    dailyIncome: Number(dailyRow?.total || 0),
    dailyCount: Number(dailyRow?.count || 0),
    monthlyIncome: Number(monthlyRow?.total || 0),
    monthlyCount: Number(monthlyRow?.count || 0),
    totalIncome: Number(totalRow?.total || 0),
    totalCount: Number(totalRow?.count || 0),
    dailyBreakdown: dailyBreakdown.map((r) => ({ day: r.day, total: Number(r.total), count: Number(r.count) })),
    monthlyBreakdown: monthlyBreakdown.map((r) => ({ month: r.month, total: Number(r.total), count: Number(r.count) })),
  };
}

app.get('/api/admin/notifications', requireStaff(), (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT n.*, u.approval_status
       FROM admin_notifications n
       LEFT JOIN users u ON u.id = n.user_id
       ORDER BY n.id DESC LIMIT 50`
    )
    .all() as any[];

  res.json({
    notifications: rows.map((r) => ({
      ...r,
      is_read: Boolean(r.is_read),
      approval_status: r.approval_status || null,
    })),
  });
});

app.post('/api/admin/notifications/mark-read', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.body || {};
  if (id) {
    db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE id = ?').run(Number(id));
  } else {
    db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE is_read = 0').run();
  }
  res.json({ ok: true });
});

app.post('/api/admin/students/:id/approve', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student'").get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  db.prepare("UPDATE users SET approval_status = 'approved' WHERE id = ?").run(id);
  db.prepare("UPDATE admin_notifications SET is_read = 1 WHERE user_id = ? AND type = 'new_student'").run(id);
  logStaffActivity(
    req.user!,
    'approve_student',
    'student',
    id,
    `الموافقة على دخول الطالب: ${target.full_name}`,
    `Approved student account: ${target.full_name}`
  );
  res.json({ ok: true });
});

app.post('/api/admin/students/:id/reject', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student'").get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  db.prepare("UPDATE users SET approval_status = 'rejected' WHERE id = ?").run(id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare("UPDATE admin_notifications SET is_read = 1 WHERE user_id = ? AND type = 'new_student'").run(id);
  logStaffActivity(
    req.user!,
    'reject_student',
    'student',
    id,
    `رفض طلب تسجيل الطالب: ${target.full_name}`,
    `Rejected student account: ${target.full_name}`
  );
  res.json({ ok: true });
});

app.get('/api/admin/reset-requests', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const reqRole = req.query.role === 'supervisor' ? 'supervisor' : req.query.role === 'student' ? 'student' : null;
  const isSuper = req.user!.role === 'super_admin';

  if (reqRole === 'student' && !isSuper && !req.user!.permissions.manage_students) {
    res.status(403).json({ error: 'Missing permission: manage_students' });
    return;
  }
  if (reqRole === 'supervisor' && !isSuper && !req.user!.permissions.manage_supervisors) {
    res.status(403).json({ error: 'Missing permission: manage_supervisors' });
    return;
  }

  let rows: any[] = [];
  if (reqRole) {
    rows = db
      .prepare(
        `SELECT r.*, u.full_name, u.email, u.username, u.phone
         FROM password_reset_requests r
         JOIN users u ON u.id = r.user_id
         WHERE r.role = ? AND r.status = 'pending'
         ORDER BY r.id DESC`
      )
      .all(reqRole) as any[];
  } else {
    rows = db
      .prepare(
        `SELECT r.*, u.full_name, u.email, u.username, u.phone
         FROM password_reset_requests r
         JOIN users u ON u.id = r.user_id
         WHERE r.status = 'pending'
         ORDER BY r.id DESC`
      )
      .all() as any[];
    rows = rows.filter(
      (r) =>
        isSuper ||
        (r.role === 'student' && req.user!.permissions.manage_students) ||
        (r.role === 'supervisor' && req.user!.permissions.manage_supervisors)
    );
  }

  res.json({ requests: rows });
});

app.post('/api/admin/reset-requests/:id/resolve', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const { new_password } = req.body || {};
  if (!new_password || String(new_password).length < 4) {
    res.status(400).json({ error: 'New password must be at least 4 characters' });
    return;
  }

  const reqRow = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(id) as any;
  if (!reqRow) {
    res.status(404).json({ error: 'Reset request not found' });
    return;
  }

  const isSuper = req.user!.role === 'super_admin';
  if (reqRow.role === 'student' && !isSuper && !req.user!.permissions.manage_students) {
    res.status(403).json({ error: 'Missing permission: manage_students' });
    return;
  }
  if (reqRow.role === 'supervisor' && !isSuper && !req.user!.permissions.manage_supervisors) {
    res.status(403).json({ error: 'Missing permission: manage_supervisors' });
    return;
  }

  const target = db.prepare('SELECT id, is_primary FROM users WHERE id = ?').get(reqRow.user_id) as any;
  if (!target || target.is_primary) {
    res.status(403).json({ error: 'Target account cannot be modified through reset requests' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ?, password_cipher = ? WHERE id = ?').run(
    hashPassword(String(new_password)),
    encryptPasswordVault(String(new_password)),
    target.id
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  db.prepare(
    "UPDATE password_reset_requests SET status = 'resolved', resolved_by = ?, resolved_at = datetime('now') WHERE id = ?"
  ).run(req.user!.id, id);
  logStaffActivity(
    req.user!,
    'reset_password_request',
    reqRow.role,
    target.id,
    `تعيين كلمة مرور جديدة عبر طلب استعادة (${reqRow.identifier})`,
    `Resolved password reset request for ${reqRow.identifier}`
  );

  res.json({ ok: true });
});

app.post('/api/admin/reset-requests/:id/dismiss', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const reqRow = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(id) as any;
  if (!reqRow) {
    res.status(404).json({ error: 'Reset request not found' });
    return;
  }

  const isSuper = req.user!.role === 'super_admin';
  if (reqRow.role === 'student' && !isSuper && !req.user!.permissions.manage_students) {
    res.status(403).json({ error: 'Missing permission: manage_students' });
    return;
  }
  if (reqRow.role === 'supervisor' && !isSuper && !req.user!.permissions.manage_supervisors) {
    res.status(403).json({ error: 'Missing permission: manage_supervisors' });
    return;
  }

  db.prepare(
    "UPDATE password_reset_requests SET status = 'dismissed', resolved_by = ?, resolved_at = datetime('now') WHERE id = ?"
  ).run(req.user!.id, id);
  logStaffActivity(
    req.user!,
    'dismiss_reset_request',
    reqRow.role,
    reqRow.user_id,
    `تجاهل طلب استعادة كلمة مرور (${reqRow.identifier})`,
    `Dismissed password reset request for ${reqRow.identifier}`
  );
  res.json({ ok: true });
});

app.get('/api/admin/supervisor-otps', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  if (!req.user!.is_primary) {
    res.json({ otps: [] });
    return;
  }
  const rows = db
    .prepare(
      `SELECT o.id, o.user_id, o.email, o.code_cipher, o.expires_at, o.created_at, u.full_name, u.username
       FROM password_reset_otps o
       JOIN users u ON u.id = o.user_id
       WHERE o.used_at IS NULL AND o.attempts < 5
       ORDER BY o.id DESC`
    )
    .all() as any[];

  const active = rows
    .filter((r) => new Date(r.expires_at).getTime() > Date.now())
    .map((r) => ({
      id: r.id,
      user_id: r.user_id,
      full_name: r.full_name,
      username: r.username,
      email: r.email,
      code: decryptPasswordVault(r.code_cipher),
      expires_at: r.expires_at,
      created_at: r.created_at,
    }));

  res.json({ otps: active });
});

app.get('/api/admin/activity-logs', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const actorId = req.query.actor_id ? Number(req.query.actor_id) : null;
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));

  const rows = actorId
    ? db
        .prepare('SELECT * FROM supervisor_activity_logs WHERE actor_id = ? ORDER BY id DESC LIMIT ?')
        .all(actorId, limit)
    : db.prepare('SELECT * FROM supervisor_activity_logs ORDER BY id DESC LIMIT ?').all(limit);

  res.json({ logs: rows });
});

app.delete('/api/admin/activity-logs', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const actorId = req.query.actor_id && req.query.actor_id !== 'all' ? Number(req.query.actor_id) : null;
  if (actorId && !Number.isNaN(actorId)) {
    db.prepare('DELETE FROM supervisor_activity_logs WHERE actor_id = ?').run(actorId);
  } else {
    db.exec('DELETE FROM supervisor_activity_logs');
  }
  res.json({ ok: true });
});

app.delete('/api/admin/visits', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'super_admin' && !req.user!.permissions.manage_settings) {
    res.status(403).json({ error: 'Only administrators or authorized staff can reset site visits' });
    return;
  }
  db.exec('DELETE FROM site_visits');
  logStaffActivity(
    req.user!,
    'clear_site_visits',
    'analytics',
    null,
    'تصفير وحذف سجل زيارات الموقع',
    'Cleared website visits log'
  );
  res.json({ ok: true });
});

app.get('/api/admin/analytics', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const rawDays = Number(req.query.days);
  const days = [7, 14, 30].includes(rawDays) ? rawDays : 14;

  const enrollRows = db
    .prepare(
      `SELECT e.user_id, e.course_id, date(e.created_at) as d,
              (SELECT COUNT(*) FROM lessons l WHERE l.course_id = e.course_id) as course_lessons
       FROM enrollments e
       WHERE e.status = 'active'`
    )
    .all() as { user_id: number; course_id: number; d: string; course_lessons: number }[];

  const completionRows = db
    .prepare(
      `SELECT date(lp.updated_at) as d, COUNT(*) as c
       FROM lesson_progress lp
       WHERE lp.completed = 1
       GROUP BY date(lp.updated_at)`
    )
    .all() as { d: string; c: number }[];

  const completionByDay = new Map(completionRows.map((r) => [r.d, r.c]));

  // Build continuous daily date buckets ending today
  const today = new Date();
  const dateKeys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(today.getTime() - i * 86400_000);
    dateKeys.push(dt.toISOString().slice(0, 10));
  }

  const startKey = dateKeys[0];
  let cumulativeEnrollments = enrollRows.filter((e) => e.d < startKey).length;
  let cumulativeExpectedLessons = enrollRows
    .filter((e) => e.d < startKey)
    .reduce((sum, e) => sum + (e.course_lessons || 0), 0);

  let cumulativeCompletedLessons = (
    db
      .prepare('SELECT COUNT(*) as c FROM lesson_progress WHERE completed = 1 AND date(updated_at) < ?')
      .get(startKey) as { c: number }
  ).c;

  const series = dateKeys.map((dateStr) => {
    const dayEnrolls = enrollRows.filter((e) => e.d === dateStr);
    const newEnrollments = dayEnrolls.length;
    cumulativeEnrollments += newEnrollments;
    cumulativeExpectedLessons += dayEnrolls.reduce((sum, e) => sum + (e.course_lessons || 0), 0);

    const dayCompleted = completionByDay.get(dateStr) || 0;
    cumulativeCompletedLessons += dayCompleted;

    const completionRate =
      cumulativeExpectedLessons > 0
        ? Math.min(100, Math.round((cumulativeCompletedLessons / cumulativeExpectedLessons) * 100))
        : 0;

    return {
      date: dateStr,
      label: dateStr.slice(5),
      newEnrollments,
      totalEnrollments: cumulativeEnrollments,
      completedLessons: dayCompleted,
      completionRate,
    };
  });

  const courses = db
    .prepare(
      `SELECT c.id, c.title_ar, c.title_en,
              (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) as total_lessons,
              (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'active') as enrollments_count,
              (SELECT COUNT(*) FROM lesson_progress lp WHERE lp.course_id = c.id AND lp.completed = 1) as completed_count
       FROM courses c
       ORDER BY c.id ASC`
    )
    .all() as any[];

  const courseBreakdown = courses.map((c) => {
    const totalPossible = (c.enrollments_count || 0) * (c.total_lessons || 0);
    const rate = totalPossible > 0 ? Math.min(100, Math.round(((c.completed_count || 0) / totalPossible) * 100)) : 0;
    return {
      id: c.id,
      title_ar: c.title_ar,
      title_en: c.title_en,
      enrollments: c.enrollments_count || 0,
      completionRate: rate,
    };
  });

  const totalVisits = (db.prepare('SELECT COUNT(*) as c FROM site_visits').get() as any).c;
  const uniqueVisitors = (db.prepare('SELECT COUNT(DISTINCT visitor_id) as c FROM site_visits').get() as any).c;
  const todayVisits = (
    db.prepare("SELECT COUNT(*) as c FROM site_visits WHERE date(created_at) = date('now')").get() as any
  ).c;

  const visitsByCountry = db
    .prepare(
      `SELECT country_code,
              MAX(country_name_ar) as country_name_ar,
              MAX(country_name_en) as country_name_en,
              COUNT(*) as visits,
              COUNT(DISTINCT visitor_id) as unique_visitors
       FROM site_visits
       GROUP BY country_code
       ORDER BY visits DESC
       LIMIT 20`
    )
    .all() as any[];

  const recentVisits = db
    .prepare(
      `SELECT id, country_code, country_name_ar, country_name_en, path, created_at
       FROM site_visits
       ORDER BY id DESC
       LIMIT 15`
    )
    .all();

  const canSeeIncome = req.user!.role === 'super_admin' || req.user!.permissions.manage_payments;
  res.json({
    series,
    courseBreakdown,
    visitStats: { totalVisits, uniqueVisitors, todayVisits },
    visitsByCountry: visitsByCountry.map((r) => ({
      country_code: r.country_code,
      country_name_ar: r.country_name_ar,
      country_name_en: r.country_name_en,
      visits: Number(r.visits),
      uniqueVisitors: Number(r.unique_visitors),
    })),
    recentVisits,
    incomeSummary: canSeeIncome ? getIncomeSummary() : null,
  });
});

// --- Tracks ---
app.post('/api/admin/tracks', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const { title_ar, title_en, description_ar, description_en, image_url, sort_order } = req.body || {};
  if (!title_ar || !title_en) {
    res.status(400).json({ error: 'Arabic and English titles are required' });
    return;
  }
  const img = typeof image_url === 'string' && image_url.trim()
    ? image_url.trim()
    : '/src/assets/images/track_web_dev_1797097248923.jpg';

  const result = db
    .prepare(
      `INSERT INTO tracks (title_ar, title_en, description_ar, description_en, image_url, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      String(title_ar).trim(),
      String(title_en).trim(),
      String(description_ar || '').trim(),
      String(description_en || '').trim(),
      img,
      Number(sort_order) || 0
    );

  const newId = Number(result.lastInsertRowid);
  logStaffActivity(req.user!, 'create_track', 'track', newId, `إضافة مسار: ${String(title_ar).trim()}`, `Created track: ${String(title_en).trim()}`);
  res.status(201).json({ id: newId });
});

app.put('/api/admin/tracks/:id', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const { title_ar, title_en, description_ar, description_en, image_url, sort_order } = req.body || {};
  db.prepare(
    `UPDATE tracks SET title_ar = ?, title_en = ?, description_ar = ?, description_en = ?, image_url = ?, sort_order = ? WHERE id = ?`
  ).run(
    String(title_ar || '').trim(),
    String(title_en || '').trim(),
    String(description_ar || '').trim(),
    String(description_en || '').trim(),
    String(image_url || '/src/assets/images/track_web_dev_1797097248923.jpg').trim(),
    Number(sort_order) || 0,
    id
  );
  logStaffActivity(req.user!, 'update_track', 'track', id, `تعديل مسار: ${String(title_ar || '').trim()}`, `Updated track #${id}`);
  res.json({ ok: true });
});

app.delete('/api/admin/tracks/:id', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM tracks WHERE id = ?').run(id);
  logStaffActivity(req.user!, 'delete_track', 'track', id, `حذف مسار رقم #${id}`, `Deleted track #${id}`);
  res.json({ ok: true });
});

// --- Courses ---
app.get('/api/admin/courses', requireStaff(), (_req: AuthenticatedRequest, res: Response) => {
  const courses = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) as lessons_count,
              (SELECT COUNT(*) FROM enrollments e JOIN users u ON u.id = e.user_id
               WHERE e.course_id = c.id AND e.status = 'active' AND u.deleted_at IS NULL) as enrollments_count
       FROM courses c ORDER BY c.id DESC`
    )
    .all() as any[];
  res.json({
    courses: courses.map((c) => ({
      ...resolveCoursePricing(c),
      enrollments_count: Number(c.enrollments_count || 0),
    })),
  });
});

app.get('/api/admin/courses/:id/subscribers', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const courseId = Number(req.params.id);
  const course = db.prepare('SELECT id, title_ar, title_en FROM courses WHERE id = ?').get(courseId) as any;
  if (!course) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }
  const subscribers = db
    .prepare(
      `SELECT u.id, u.full_name, u.phone, u.email, u.education_system, u.academic_year,
              e.granted_by, e.created_at as enrolled_at
       FROM enrollments e
       JOIN users u ON u.id = e.user_id
       WHERE e.course_id = ? AND e.status = 'active' AND u.deleted_at IS NULL
       ORDER BY e.created_at DESC`
    )
    .all(courseId);
  res.json({ course, subscribers });
});

app.post('/api/admin/courses', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const {
    track_id,
    course_scope,
    target_year,
    title_ar,
    title_en,
    description_ar,
    description_en,
    instructor_name,
    level,
    language_tag,
    is_free,
    price,
    pricing_mode,
    discount_price,
    promo_days,
    promo_expires_at,
    after_expiry_mode,
    after_expiry_price,
    has_certificate,
    require_exam_pass,
    min_exam_score_pct,
    certificate_text_ar,
    certificate_text_en,
    image_url,
    is_published,
  } = req.body || {};

  if (!title_ar || !title_en) {
    res.status(400).json({ error: 'Course title in Arabic and English is required' });
    return;
  }

  const isGeneralScope = course_scope === 'general' || (!track_id && course_scope !== 'track');
  const resolvedScope = isGeneralScope ? 'general' : 'track';
  const resolvedTrackId = isGeneralScope ? null : (track_id ? Number(track_id) : null);
  const resolvedTargetYear = isGeneralScope
    ? 'all'
    : ['1', '2', '3'].includes(String(target_year))
      ? String(target_year)
      : 'all';

  const validMode = ['free', 'paid', 'gift', 'discount'].includes(pricing_mode)
    ? pricing_mode
    : is_free
      ? 'free'
      : 'paid';
  const freeFlag = validMode === 'free' || validMode === 'gift' ? 1 : 0;
  const numPrice = validMode === 'free' ? 0 : Math.max(0, Number(price) || 0);
  const numDiscount = validMode === 'discount' ? Math.max(0, Number(discount_price) || 0) : 0;

  let expiresAt: string | null = null;
  if (promo_days && Number(promo_days) > 0) {
    expiresAt = new Date(Date.now() + Number(promo_days) * 86400_000).toISOString();
  } else if (typeof promo_expires_at === 'string' && promo_expires_at.trim()) {
    expiresAt = promo_expires_at.trim();
  }

  const afterMode = after_expiry_mode === 'free' ? 'free' : 'paid';
  const afterPrice = afterMode === 'free' ? 0 : Math.max(0, Number(after_expiry_price) || numPrice);

  const hasCertFlag = has_certificate === false || has_certificate === 0 ? 0 : 1;
  const reqExamFlag = hasCertFlag && Boolean(require_exam_pass) ? 1 : 0;
  const minScoreVal = Math.min(100, Math.max(0, Number(min_exam_score_pct ?? 60) || 0));
  const certTextAr = typeof certificate_text_ar === 'string' ? certificate_text_ar.trim().slice(0, 600) : '';
  const certTextEn = typeof certificate_text_en === 'string' ? certificate_text_en.trim().slice(0, 600) : '';

  const img = typeof image_url === 'string' && image_url.trim()
    ? image_url.trim()
    : '/src/assets/images/track_web_dev_1797097248923.jpg';

  const result = db
    .prepare(
      `INSERT INTO courses (
        track_id, course_scope, target_year, title_ar, title_en, description_ar, description_en,
        instructor_name, level, language_tag, is_free, price,
        pricing_mode, discount_price, promo_expires_at, after_expiry_mode, after_expiry_price,
        has_certificate, require_exam_pass, min_exam_score_pct, certificate_text_ar, certificate_text_en,
        image_url, is_published
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      resolvedTrackId,
      resolvedScope,
      resolvedTargetYear,
      String(title_ar).trim(),
      String(title_en).trim(),
      String(description_ar || '').trim(),
      String(description_en || '').trim(),
      String(instructor_name || `${getPublicSettings().platform_name_en} Team`).trim(),
      ['beginner', 'intermediate', 'advanced'].includes(level) ? level : 'beginner',
      ['javascript', 'python', 'html', 'css', 'cpp'].includes(language_tag) ? language_tag : 'javascript',
      freeFlag,
      numPrice,
      validMode,
      numDiscount,
      expiresAt,
      afterMode,
      afterPrice,
      hasCertFlag,
      reqExamFlag,
      minScoreVal,
      certTextAr,
      certTextEn,
      img,
      is_published === false ? 0 : 1
    );

  const newId = Number(result.lastInsertRowid);
  logStaffActivity(req.user!, 'create_course', 'course', newId, `إضافة دورة: ${String(title_ar).trim()}`, `Created course: ${String(title_en).trim()}`);
  res.status(201).json({ id: newId });
});

app.put('/api/admin/courses/:id', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const {
    track_id,
    course_scope,
    target_year,
    title_ar,
    title_en,
    description_ar,
    description_en,
    instructor_name,
    level,
    language_tag,
    is_free,
    price,
    pricing_mode,
    discount_price,
    promo_days,
    promo_expires_at,
    after_expiry_mode,
    after_expiry_price,
    has_certificate,
    require_exam_pass,
    min_exam_score_pct,
    certificate_text_ar,
    certificate_text_en,
    image_url,
    is_published,
  } = req.body || {};

  const isGeneralScope = course_scope === 'general' || (!track_id && course_scope !== 'track');
  const resolvedScope = isGeneralScope ? 'general' : 'track';
  const resolvedTrackId = isGeneralScope ? null : (track_id ? Number(track_id) : null);
  const resolvedTargetYear = isGeneralScope
    ? 'all'
    : ['1', '2', '3'].includes(String(target_year))
      ? String(target_year)
      : 'all';

  const validMode = ['free', 'paid', 'gift', 'discount'].includes(pricing_mode)
    ? pricing_mode
    : is_free
      ? 'free'
      : 'paid';
  const freeFlag = validMode === 'free' || validMode === 'gift' ? 1 : 0;
  const numPrice = validMode === 'free' ? 0 : Math.max(0, Number(price) || 0);
  const numDiscount = validMode === 'discount' ? Math.max(0, Number(discount_price) || 0) : 0;

  let expiresAt: string | null = null;
  if (promo_days && Number(promo_days) > 0) {
    expiresAt = new Date(Date.now() + Number(promo_days) * 86400_000).toISOString();
  } else if (typeof promo_expires_at === 'string' && promo_expires_at.trim()) {
    expiresAt = promo_expires_at.trim();
  }

  const afterMode = after_expiry_mode === 'free' ? 'free' : 'paid';
  const afterPrice = afterMode === 'free' ? 0 : Math.max(0, Number(after_expiry_price) || numPrice);

  const hasCertFlag = has_certificate === false || has_certificate === 0 ? 0 : 1;
  const reqExamFlag = hasCertFlag && Boolean(require_exam_pass) ? 1 : 0;
  const minScoreVal = Math.min(100, Math.max(0, Number(min_exam_score_pct ?? 60) || 0));
  const certTextAr = typeof certificate_text_ar === 'string' ? certificate_text_ar.trim().slice(0, 600) : '';
  const certTextEn = typeof certificate_text_en === 'string' ? certificate_text_en.trim().slice(0, 600) : '';

  db.prepare(
    `UPDATE courses SET
      track_id = ?, course_scope = ?, target_year = ?, title_ar = ?, title_en = ?, description_ar = ?, description_en = ?,
      instructor_name = ?, level = ?, language_tag = ?, is_free = ?, price = ?,
      pricing_mode = ?, discount_price = ?, promo_expires_at = ?, after_expiry_mode = ?, after_expiry_price = ?,
      has_certificate = ?, require_exam_pass = ?, min_exam_score_pct = ?, certificate_text_ar = ?, certificate_text_en = ?,
      image_url = ?, is_published = ?
     WHERE id = ?`
  ).run(
    resolvedTrackId,
    resolvedScope,
    resolvedTargetYear,
    String(title_ar || '').trim(),
    String(title_en || '').trim(),
    String(description_ar || '').trim(),
    String(description_en || '').trim(),
    String(instructor_name || `${getPublicSettings().platform_name_en} Team`).trim(),
    ['beginner', 'intermediate', 'advanced'].includes(level) ? level : 'beginner',
    ['javascript', 'python', 'html', 'css', 'cpp'].includes(language_tag) ? language_tag : 'javascript',
    freeFlag,
    numPrice,
    validMode,
    numDiscount,
    expiresAt,
    afterMode,
    afterPrice,
    hasCertFlag,
    reqExamFlag,
    minScoreVal,
    certTextAr,
    certTextEn,
    String(image_url || '/src/assets/images/track_web_dev_1797097248923.jpg').trim(),
    is_published === false ? 0 : 1,
    id
  );

  logStaffActivity(req.user!, 'update_course', 'course', id, `تعديل دورة: ${String(title_ar || '').trim()}`, `Updated course: ${String(title_en || '').trim()}`);
  res.json({ ok: true });
});

app.delete('/api/admin/courses/:id', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM courses WHERE id = ?').run(id);
  logStaffActivity(req.user!, 'delete_course', 'course', id, `حذف دورة رقم #${id}`, `Deleted course #${id}`);
  res.json({ ok: true });
});

// --- Lessons ---
app.get('/api/admin/courses/:id/lessons', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const courseId = Number(req.params.id);
  const lessons = db
    .prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY order_index ASC, id ASC')
    .all(courseId) as any[];

  res.json({
    lessons: lessons.map((l) => {
      const qRows = db
        .prepare('SELECT * FROM lesson_exam_questions WHERE lesson_id = ? ORDER BY order_index ASC, id ASC')
        .all(l.id) as any[];
      return {
        ...l,
        attachment_name: l.attachment_name || '',
        attachment_data: l.attachment_data || '',
        is_free_preview: Boolean(l.is_free_preview),
        require_previous: Boolean(l.require_previous),
        unlock_after_days: Number(l.unlock_after_days) || 0,
        exam_questions: qRows.map((q) => {
          let opts: string[] = [];
          try {
            opts = JSON.parse(q.options_json || '[]');
          } catch {
            opts = [];
          }
          return {
            id: q.id,
            lesson_id: q.lesson_id,
            order_index: q.order_index,
            question_type: q.question_type,
            prompt_ar: q.prompt_ar,
            prompt_en: q.prompt_en,
            options: opts,
            correct_option_index: q.correct_option_index,
            model_answer: q.model_answer || '',
            points: q.points,
          };
        }),
      };
    }),
  });
});

app.post('/api/admin/lessons', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const {
    course_id,
    order_index,
    title_ar,
    title_en,
    content_ar,
    content_en,
    video_url,
    attachment_name,
    attachment_data,
    duration_minutes,
    code_language,
    starter_code,
    solution_code,
    is_free_preview,
    require_previous,
    unlock_after_days,
    exam_questions,
  } = req.body || {};

  if (!course_id || !title_ar || !title_en) {
    res.status(400).json({ error: 'course_id, title_ar, and title_en are required' });
    return;
  }

  const vUrl = String(video_url || '').trim();
  if (!isValidHttpOrEmpty(vUrl)) {
    res.status(400).json({ error: 'Video URL must start with http:// or https://' });
    return;
  }

  const cleanAttachData = String(attachment_data || '').trim();
  const cleanAttachName = String(attachment_name || '').trim().slice(0, 140);
  if (!isValidAttachmentInput(cleanAttachData)) {
    res.status(400).json({ error: 'Invalid downloadable attachment (allowed: PDF, TXT, ZIP, DOC/DOCX, PNG/JPG/WebP under 4.5MB or HTTP URL)' });
    return;
  }

  const maxOrder = (
    db.prepare('SELECT COALESCE(MAX(order_index), 0) as m FROM lessons WHERE course_id = ?').get(Number(course_id)) as any
  ).m;

  const result = db
    .prepare(
      `INSERT INTO lessons (
        course_id, order_index, title_ar, title_en, content_ar, content_en,
        video_url, attachment_name, attachment_data, duration_minutes, code_language,
        starter_code, solution_code, is_free_preview, require_previous, unlock_after_days
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      Number(course_id),
      Number(order_index) || maxOrder + 1,
      String(title_ar).trim(),
      String(title_en).trim(),
      String(content_ar || '').trim(),
      String(content_en || '').trim(),
      vUrl,
      cleanAttachName,
      cleanAttachData,
      Math.max(1, Number(duration_minutes) || 15),
      ['javascript', 'html', 'css', 'python', 'cpp'].includes(code_language) ? code_language : 'javascript',
      String(starter_code || ''),
      String(solution_code || ''),
      is_free_preview ? 1 : 0,
      require_previous ? 1 : 0,
      Math.max(0, Number(unlock_after_days) || 0)
    );

  const newId = Number(result.lastInsertRowid);
  saveLessonExamQuestions(newId, exam_questions);
  logStaffActivity(req.user!, 'create_lesson', 'lesson', newId, `إضافة درس: ${String(title_ar).trim()}`, `Added lesson: ${String(title_en).trim()}`);
  res.status(201).json({ id: newId });
});

app.put('/api/admin/lessons/:id', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const {
    order_index,
    title_ar,
    title_en,
    content_ar,
    content_en,
    video_url,
    attachment_name,
    attachment_data,
    duration_minutes,
    code_language,
    starter_code,
    solution_code,
    is_free_preview,
    require_previous,
    unlock_after_days,
    exam_questions,
  } = req.body || {};

  const vUrl = String(video_url || '').trim();
  if (!isValidHttpOrEmpty(vUrl)) {
    res.status(400).json({ error: 'Video URL must start with http:// or https://' });
    return;
  }

  const cleanAttachData = String(attachment_data || '').trim();
  const cleanAttachName = String(attachment_name || '').trim().slice(0, 140);
  if (!isValidAttachmentInput(cleanAttachData)) {
    res.status(400).json({ error: 'Invalid downloadable attachment (allowed: PDF, TXT, ZIP, DOC/DOCX, PNG/JPG/WebP under 4.5MB or HTTP URL)' });
    return;
  }

  db.prepare(
    `UPDATE lessons SET
      order_index = ?, title_ar = ?, title_en = ?, content_ar = ?, content_en = ?,
      video_url = ?, attachment_name = ?, attachment_data = ?, duration_minutes = ?,
      code_language = ?, starter_code = ?, solution_code = ?,
      is_free_preview = ?, require_previous = ?, unlock_after_days = ?
     WHERE id = ?`
  ).run(
    Number(order_index) || 1,
    String(title_ar || '').trim(),
    String(title_en || '').trim(),
    String(content_ar || '').trim(),
    String(content_en || '').trim(),
    vUrl,
    cleanAttachName,
    cleanAttachData,
    Math.max(1, Number(duration_minutes) || 15),
    ['javascript', 'html', 'css', 'python', 'cpp'].includes(code_language) ? code_language : 'javascript',
    String(starter_code || ''),
    String(solution_code || ''),
    is_free_preview ? 1 : 0,
    require_previous ? 1 : 0,
    Math.max(0, Number(unlock_after_days) || 0),
    id
  );

  if (Array.isArray(exam_questions)) {
    saveLessonExamQuestions(id, exam_questions);
  }
  logStaffActivity(req.user!, 'update_lesson', 'lesson', id, `تعديل درس: ${String(title_ar || '').trim()}`, `Updated lesson: ${String(title_en || '').trim()}`);
  res.json({ ok: true });
});

app.get('/api/admin/lessons/:id/exam-submissions', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const lessonId = Number(req.params.id);
  const qRows = db
    .prepare('SELECT * FROM lesson_exam_questions WHERE lesson_id = ? ORDER BY order_index ASC, id ASC')
    .all(lessonId) as any[];
  const subRows = db
    .prepare(
      `SELECT s.*, u.full_name as student_name, u.email as student_email
       FROM lesson_exam_submissions s
       JOIN users u ON u.id = s.user_id
       WHERE s.lesson_id = ?
       ORDER BY s.submitted_at DESC`
    )
    .all(lessonId) as any[];

  res.json({
    questions: qRows.map((q) => {
      let opts: string[] = [];
      try {
        opts = JSON.parse(q.options_json || '[]');
      } catch {
        opts = [];
      }
      return {
        id: q.id,
        lesson_id: q.lesson_id,
        order_index: q.order_index,
        question_type: q.question_type,
        prompt_ar: q.prompt_ar,
        prompt_en: q.prompt_en,
        options: opts,
        correct_option_index: q.correct_option_index,
        model_answer: q.model_answer || '',
        points: q.points,
      };
    }),
    submissions: subRows.map((s) => {
      let parsed: Record<string, any> = {};
      try {
        parsed = JSON.parse(s.answers_json || '{}');
      } catch {
        parsed = {};
      }
      return {
        id: s.id,
        lesson_id: s.lesson_id,
        user_id: s.user_id,
        student_name: s.student_name,
        student_email: s.student_email,
        answers: parsed,
        mcq_score: s.mcq_score,
        mcq_total: s.mcq_total,
        essay_score: s.essay_score,
        essay_total: s.essay_total,
        admin_feedback: s.admin_feedback || '',
        status: s.status,
        submitted_at: s.submitted_at,
        graded_at: s.graded_at,
      };
    }),
  });
});

app.post('/api/admin/exam-submissions/:id/grade', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const { essay_score, admin_feedback } = req.body || {};
  const sub = db.prepare('SELECT * FROM lesson_exam_submissions WHERE id = ?').get(id) as any;
  if (!sub) {
    res.status(404).json({ error: 'Submission not found' });
    return;
  }

  const maxEssay = Number(sub.essay_total) || 0;
  const score = Math.min(maxEssay, Math.max(0, Number(essay_score) || 0));
  const feedback = String(admin_feedback || '').trim().slice(0, 1000);

  db.prepare(
    `UPDATE lesson_exam_submissions
     SET essay_score = ?, admin_feedback = ?, status = 'graded', graded_at = datetime('now')
     WHERE id = ?`
  ).run(score, feedback, id);

  logStaffActivity(
    req.user!,
    'grade_exam',
    'exam_submission',
    id,
    `تصحيح امتحان مقالي للطالب #${sub.user_id} (درجة ${score}/${maxEssay})`,
    `Graded essay exam submission #${id} (${score}/${maxEssay})`
  );
  res.json({ ok: true });
});

app.post('/api/admin/lessons/:id/move', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const { direction } = req.body || {};
  const target = db.prepare('SELECT id, course_id, order_index FROM lessons WHERE id = ?').get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Lesson not found' });
    return;
  }
  const all = db
    .prepare('SELECT id, order_index FROM lessons WHERE course_id = ? ORDER BY order_index ASC, id ASC')
    .all(target.course_id) as { id: number; order_index: number }[];
  const idx = all.findIndex((l) => l.id === id);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx < 0 || swapIdx < 0 || swapIdx >= all.length) {
    res.json({ ok: true });
    return;
  }
  const temp = all[idx];
  all[idx] = all[swapIdx];
  all[swapIdx] = temp;
  const upd = db.prepare('UPDATE lessons SET order_index = ? WHERE id = ?');
  all.forEach((l, i) => upd.run(i + 1, l.id));
  logStaffActivity(req.user!, 'reorder_lesson', 'lesson', id, `تغيير ترتيب درس رقم #${id}`, `Reordered lesson #${id}`);
  res.json({ ok: true });
});

app.delete('/api/admin/lessons/:id', requireStaff('manage_courses'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM lessons WHERE id = ?').run(id);
  logStaffActivity(req.user!, 'delete_lesson', 'lesson', id, `حذف درس رقم #${id}`, `Deleted lesson #${id}`);
  res.json({ ok: true });
});

// --- Students Management & Performance Monitoring ---
app.get('/api/admin/students', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  purgeExpiredDeletedAccounts();
  const canViewPasswords = req.user!.role === 'super_admin' || req.user!.permissions.view_passwords;
  const students = db.prepare("SELECT * FROM users WHERE role = 'student' ORDER BY id DESC").all() as any[];
  const allCourses = db.prepare('SELECT id, title_ar, title_en FROM courses').all() as any[];
  const lessonCounts = db
    .prepare('SELECT course_id, COUNT(*) as total FROM lessons GROUP BY course_id')
    .all() as { course_id: number; total: number }[];
  const lessonCountMap = new Map(lessonCounts.map((r) => [r.course_id, r.total]));

  const buildRecord = (s: any) => {
    const enrolls = db
      .prepare("SELECT course_id FROM enrollments WHERE user_id = ? AND status = 'active'")
      .all(s.id) as { course_id: number }[];
    const enrolledIds = enrolls.map((e) => e.course_id);

    const progressRows = db
      .prepare('SELECT course_id, SUM(completed) as comp, SUM(code_runs) as runs FROM lesson_progress WHERE user_id = ? GROUP BY course_id')
      .all(s.id) as { course_id: number; comp: number; runs: number }[];

    const progMap = new Map(progressRows.map((p) => [p.course_id, p]));
    let completedLessonsCount = 0;
    let totalCodeRuns = 0;
    for (const p of progressRows) {
      completedLessonsCount += p.comp || 0;
      totalCodeRuns += p.runs || 0;
    }

    const coursesProgress = allCourses
      .filter((c) => enrolledIds.includes(c.id) || progMap.has(c.id))
      .map((c) => {
        const p = progMap.get(c.id);
        return {
          course_id: c.id,
          course_title_ar: c.title_ar,
          course_title_en: c.title_en,
          completed_lessons: p?.comp || 0,
          total_lessons: lessonCountMap.get(c.id) || 0,
          code_runs: p?.runs || 0,
        };
      });

    return {
      ...formatUserRow(s),
      plain_password: canViewPasswords ? decryptPasswordVault(s.password_cipher) : null,
      enrolled_course_ids: enrolledIds,
      completed_lessons_count: completedLessonsCount,
      total_code_runs: totalCodeRuns,
      courses_progress: coursesProgress,
    };
  };

  const activeRecords = students
    .filter((s) => !s.deleted_at && (s.approval_status === 'approved' || !s.approval_status))
    .map(buildRecord);
  const pendingRecords = students
    .filter((s) => !s.deleted_at && (s.approval_status === 'pending' || s.approval_status === 'rejected'))
    .map(buildRecord);
  const deletedRecords = students.filter((s) => Boolean(s.deleted_at)).map(buildRecord);

  res.json({ students: activeRecords, pendingStudents: pendingRecords, deletedStudents: deletedRecords, canViewPasswords });
});

app.post('/api/admin/students', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const {
    full_name,
    email,
    password,
    birth_date,
    phone,
    guardian_phone,
    education_system,
    academic_year,
  } = req.body || {};

  if (!full_name || (!email && normalizePhoneDigits(phone).length < 7) || !password) {
    res.status(400).json({ error: 'Name, phone or email, and password are required' });
    return;
  }

  const cleanPhone = String(phone || '').trim();
  const phoneDigits = normalizePhoneDigits(cleanPhone);
  if (phoneDigits.length >= 7 && findUserByPhone(phoneDigits, 'student')) {
    res.status(409).json({ error: 'Phone number already exists' });
    return;
  }

  const rawEmail = String(email || '').trim().toLowerCase();
  let normalizedEmail = rawEmail || `student_${phoneDigits}@phone.local`;
  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(normalizedEmail);
  if (existing) {
    if (rawEmail) {
      res.status(409).json({ error: 'Email already exists' });
      return;
    }
    normalizedEmail = `student_${phoneDigits}_${crypto.randomBytes(2).toString('hex')}@phone.local`;
  }

  const baseUsername = rawEmail
    ? normalizedEmail.split('@')[0].replace(/[^a-z0-9_]/gi, '_') || 'student'
    : `stu_${phoneDigits}`;
  const username = `${baseUsername}_${crypto.randomBytes(2).toString('hex')}`;

  const result = db
    .prepare(
      `INSERT INTO users (
        username, email, full_name, role, is_primary, is_blocked,
        password_hash, password_cipher, permission_tier, permissions_json,
        birth_date, phone, guardian_phone, education_system, academic_year
      ) VALUES (?, ?, ?, 'student', 0, 0, ?, ?, 'limited', '{}', ?, ?, ?, ?, ?)`
    )
    .run(
      username,
      normalizedEmail,
      String(full_name).trim(),
      hashPassword(String(password)),
      encryptPasswordVault(String(password)),
      birth_date || '2009-01-01',
      cleanPhone,
      String(guardian_phone || '').trim(),
      ['thanawiya', 'baccalaureate'].includes(education_system) ? education_system : 'thanawiya',
      ['1', '2', '3'].includes(String(academic_year)) ? String(academic_year) : '1'
    );

  const newId = Number(result.lastInsertRowid);
  logStaffActivity(req.user!, 'create_student', 'student', newId, `إضافة طالب: ${String(full_name).trim()}`, `Added student: ${String(full_name).trim()}`);
  res.status(201).json({ id: newId });
});

app.post('/api/admin/students/:id/password', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const canChange = req.user!.role === 'super_admin' || req.user!.permissions.view_passwords || req.user!.permissions.manage_students;
  if (!canChange) {
    res.status(403).json({ error: 'Not permitted to change student password' });
    return;
  }
  const id = Number(req.params.id);
  const { new_password } = req.body || {};
  if (!new_password || String(new_password).length < 4) {
    res.status(400).json({ error: 'New password must be at least 4 characters' });
    return;
  }

  const target = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student'").get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ?, password_cipher = ? WHERE id = ?').run(
    hashPassword(String(new_password)),
    encryptPasswordVault(String(new_password)),
    id
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  logStaffActivity(req.user!, 'reset_student_password', 'student', id, `تغيير كلمة مرور الطالب: ${target.full_name}`, `Changed password for student: ${target.full_name}`);
  res.json({ ok: true });
});

app.post('/api/admin/students/:id/toggle-block', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare("SELECT id, full_name, is_blocked FROM users WHERE id = ? AND role = 'student'").get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  const nextBlocked = target.is_blocked ? 0 : 1;
  db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(nextBlocked, id);
  if (nextBlocked === 1) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }
  logStaffActivity(
    req.user!,
    nextBlocked ? 'block_student' : 'unblock_student',
    'student',
    id,
    nextBlocked ? `حظر الطالب: ${target.full_name}` : `فك حظر الطالب: ${target.full_name}`,
    nextBlocked ? `Blocked student: ${target.full_name}` : `Unblocked student: ${target.full_name}`
  );
  res.json({ ok: true, is_blocked: Boolean(nextBlocked) });
});

app.delete('/api/admin/students/:id', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student'").get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  const rawNote = typeof req.body?.deletion_note === 'string' ? req.body.deletion_note.trim().slice(0, 1000) : '';
  const deletedAt = new Date().toISOString();
  const purgeAt = new Date(Date.now() + 15 * 86400_000).toISOString();
  db.prepare('UPDATE users SET deleted_at = ?, purge_at = ?, deletion_note = ? WHERE id = ?').run(
    deletedAt,
    purgeAt,
    rawNote,
    id
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  logStaffActivity(
    req.user!,
    'soft_delete_student',
    'student',
    id,
    `حذف الطالب (مهلة استعادة 15 يوماً): ${target.full_name}${rawNote ? ` — ملاحظة: ${rawNote}` : ''}`,
    `Soft-deleted student (15-day retention): ${target.full_name}`
  );
  res.json({ ok: true, deleted_at: deletedAt, purge_at: purgeAt, deletion_note: rawNote });
});

app.put('/api/admin/students/:id/deletion-note', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student'").get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  const cleanNote = typeof req.body?.deletion_note === 'string' ? req.body.deletion_note.trim().slice(0, 1000) : '';
  db.prepare('UPDATE users SET deletion_note = ? WHERE id = ?').run(cleanNote, id);
  logStaffActivity(
    req.user!,
    'update_student_deletion_note',
    'student',
    id,
    `تحديث ملاحظة الحذف للطالب: ${target.full_name}`,
    `Updated deletion note for student: ${target.full_name}`
  );
  res.json({ ok: true, deletion_note: cleanNote });
});

app.post('/api/admin/students/:id/restore', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  purgeExpiredDeletedAccounts();
  const id = Number(req.params.id);
  const target = db
    .prepare("SELECT id, full_name, deleted_at FROM users WHERE id = ? AND role = 'student'")
    .get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Student account not found or 15-day retention period has expired' });
    return;
  }
  db.prepare("UPDATE users SET deleted_at = NULL, purge_at = NULL, deletion_note = '' WHERE id = ?").run(id);
  logStaffActivity(req.user!, 'restore_student', 'student', id, `استعادة حساب الطالب: ${target.full_name}`, `Restored student account: ${target.full_name}`);
  res.json({ ok: true });
});

app.delete('/api/admin/students/:id/permanent', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student'").get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  logStaffActivity(req.user!, 'permanent_delete_student', 'student', id, `حذف نهائي لحساب الطالب: ${target.full_name}`, `Permanently deleted student: ${target.full_name}`);
  res.json({ ok: true });
});

// Grant paid course to student as Gift or Free / Revoke course from student
app.post('/api/admin/enrollments/grant', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const { user_id, course_id, grant_type } = req.body || {};
  const grantedBy = grant_type === 'gift' ? 'gift' : 'admin_grant';
  db.prepare(
    `INSERT INTO enrollments (user_id, course_id, granted_by, status)
     VALUES (?, ?, ?, 'active')
     ON CONFLICT(user_id, course_id) DO UPDATE SET status = 'active', granted_by = excluded.granted_by`
  ).run(Number(user_id), Number(course_id), grantedBy);
  logStaffActivity(req.user!, 'grant_course', 'enrollment', Number(user_id), `منح/إهداء الدورة #${course_id} للطالب #${user_id}`, `Granted course #${course_id} to student #${user_id}`);
  res.json({ ok: true });
});

app.post('/api/admin/enrollments/revoke', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const { user_id, course_id } = req.body || {};
  db.prepare("UPDATE enrollments SET status = 'revoked' WHERE user_id = ? AND course_id = ?").run(
    Number(user_id),
    Number(course_id)
  );
  logStaffActivity(req.user!, 'revoke_course', 'enrollment', Number(user_id), `سحب الدورة #${course_id} من الطالب #${user_id}`, `Revoked course #${course_id} from student #${user_id}`);
  res.json({ ok: true });
});

// --- Payments Review & Income Tracking ---
app.get('/api/admin/payments', requireStaff('manage_payments'), (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT p.*, u.full_name as student_name, u.email as student_email, u.phone as student_phone,
              c.title_ar as course_title_ar, c.title_en as course_title_en
       FROM payments p
       JOIN users u ON u.id = p.user_id
       JOIN courses c ON c.id = p.course_id
       ORDER BY CASE WHEN p.status = 'pending' THEN 0 ELSE 1 END, p.created_at DESC`
    )
    .all();
  res.json({
    payments: rows,
    incomeSummary: getIncomeSummary(),
  });
});

app.delete('/api/admin/payments/income-log', requireStaff('manage_payments'), (req: AuthenticatedRequest, res: Response) => {
  const includePending = req.query.include_pending === '1';
  const result = includePending
    ? db.prepare('DELETE FROM payments').run()
    : db.prepare("DELETE FROM payments WHERE status IN ('approved', 'rejected')").run();
  logStaffActivity(
    req.user!,
    'clear_income_log',
    'payment',
    null,
    includePending ? 'حذف سجل الدخل وجميع طلبات الدفع' : 'حذف سجل الدخل والمدفوعات السابقة',
    includePending ? 'Cleared entire income & payment log' : 'Cleared completed income & payment log'
  );
  res.json({ ok: true, deleted_count: Number(result.changes || 0), incomeSummary: getIncomeSummary() });
});

app.post('/api/admin/payments/:id/review', requireStaff('manage_payments'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const { status, admin_note } = req.body || {};
  if (!['approved', 'rejected'].includes(status)) {
    res.status(400).json({ error: 'Status must be approved or rejected' });
    return;
  }

  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as any;
  if (!payment) {
    res.status(404).json({ error: 'Payment request not found' });
    return;
  }

  db.prepare(
    `UPDATE payments SET status = ?, admin_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?`
  ).run(status, String(admin_note || '').trim(), req.user!.id, id);

  if (status === 'approved') {
    db.prepare(
      `INSERT INTO enrollments (user_id, course_id, granted_by, status)
       VALUES (?, ?, 'payment', 'active')
       ON CONFLICT(user_id, course_id) DO UPDATE SET status = 'active', granted_by = 'payment'`
    ).run(payment.user_id, payment.course_id);
  }

  logStaffActivity(
    req.user!,
    status === 'approved' ? 'approve_payment' : 'reject_payment',
    'payment',
    id,
    status === 'approved' ? `قبول وتفعيل طلب الدفع #${id}` : `رفض طلب الدفع #${id}`,
    status === 'approved' ? `Approved payment #${id}` : `Rejected payment #${id}`
  );
  res.json({ ok: true });
});

// --- Supervisors & Registration Passcodes ---
app.get('/api/admin/supervisors', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const isPrimaryCaller = req.user!.is_primary;
  const rows = db
    .prepare("SELECT * FROM users WHERE role IN ('super_admin', 'supervisor') ORDER BY is_primary DESC, id ASC")
    .all() as any[];

  res.json({
    supervisors: rows.map((r) => ({
      ...formatUserRow(r),
      permission_tier: r.permission_tier === 'full' ? 'full' : 'limited',
      plain_password: isPrimaryCaller && !r.is_primary ? decryptPasswordVault(r.password_cipher) : null,
    })),
  });
});

app.post('/api/admin/supervisors', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const { full_name, username, email, phone, password, role, permission_tier, permissions } = req.body || {};
  if (!full_name || !username || !email || !password) {
    res.status(400).json({ error: 'Full name, username, email, and password are required' });
    return;
  }

  const targetRole = role === 'super_admin' ? 'super_admin' : 'supervisor';
  if (targetRole === 'super_admin' && req.user!.role !== 'super_admin') {
    res.status(403).json({ error: 'Only a Super Admin can create another Super Admin account' });
    return;
  }

  const cleanUsername = String(username).trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,32}$/i.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3-32 alphanumeric/underscore characters' });
    return;
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const cleanPhone = String(phone || '').trim().slice(0, 30);
  const phoneDigits = normalizePhoneDigits(cleanPhone);
  if (cleanPhone && phoneDigits.length < 8) {
    res.status(400).json({ error: 'رقم الهاتف يجب أن لا يقل عن 8 أرقام' });
    return;
  }
  if (phoneDigits.length >= 8 && findUserByPhone(phoneDigits)) {
    res.status(409).json({ error: 'رقم الهاتف مستخدم بالفعل في حساب آخر' });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .get(cleanUsername, cleanEmail);
  if (existing) {
    res.status(409).json({ error: 'Username or email already exists' });
    return;
  }

  const tier = targetRole === 'super_admin' || permission_tier === 'full' ? 'full' : 'limited';
  const perms: SupervisorPermissions =
    tier === 'full'
      ? { ...FULL_PERMISSIONS }
      : {
          manage_courses: Boolean(permissions?.manage_courses),
          manage_students: Boolean(permissions?.manage_students),
          view_passwords: Boolean(permissions?.view_passwords),
          manage_payments: Boolean(permissions?.manage_payments),
          manage_supervisors: Boolean(permissions?.manage_supervisors),
          manage_settings: Boolean(permissions?.manage_settings),
        };

  const result = db
    .prepare(
      `INSERT INTO users (
        username, email, phone, full_name, role, is_primary, is_blocked,
        password_hash, password_cipher, permission_tier, permissions_json
      ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
    )
    .run(
      cleanUsername,
      cleanEmail,
      cleanPhone,
      String(full_name).trim(),
      targetRole,
      hashPassword(String(password)),
      encryptPasswordVault(String(password)),
      tier,
      JSON.stringify(perms)
    );

  const newSupId = Number(result.lastInsertRowid);
  logStaffActivity(
    req.user!,
    'create_supervisor',
    targetRole,
    newSupId,
    targetRole === 'super_admin'
      ? `إضافة مشرف عام (صلاحيات كاملة مثلك): ${String(full_name).trim()} (@${cleanUsername})`
      : `إضافة مشرف جديد: ${String(full_name).trim()} (@${cleanUsername})`,
    targetRole === 'super_admin'
      ? `Created Co-Super Admin: ${String(full_name).trim()} (@${cleanUsername})`
      : `Created supervisor: ${String(full_name).trim()} (@${cleanUsername})`
  );
  res.status(201).json({ id: newSupId });
});

app.put('/api/admin/supervisors/:id', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare("SELECT * FROM users WHERE id = ? AND role IN ('super_admin', 'supervisor')").get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Supervisor not found' });
    return;
  }

  // Primary super-admin cannot be modified, blocked, or downgraded by anyone else
  if (target.is_primary) {
    res.status(403).json({ error: 'Primary super-admin account is permanently protected' });
    return;
  }

  if (target.role === 'super_admin' && !req.user!.is_primary) {
    res.status(403).json({ error: 'Only the primary super-admin can modify or demote another Super Admin' });
    return;
  }

  if (!req.user!.is_primary && target.id === req.user!.id) {
    res.status(403).json({ error: 'You cannot alter your own permissions or lock state here' });
    return;
  }

  const { full_name, username, email, phone, role, permission_tier, permissions, is_blocked, new_password } = req.body || {};

  if (typeof role === 'string') {
    const nextRole = role === 'super_admin' ? 'super_admin' : 'supervisor';
    if (nextRole === 'super_admin' && req.user!.role !== 'super_admin') {
      res.status(403).json({ error: 'Only a Super Admin can promote an account to Super Admin' });
      return;
    }
    if (nextRole === 'super_admin') {
      db.prepare("UPDATE users SET role = 'super_admin', permission_tier = 'full', permissions_json = ? WHERE id = ?").run(
        JSON.stringify(FULL_PERMISSIONS),
        id
      );
    } else {
      db.prepare("UPDATE users SET role = 'supervisor' WHERE id = ?").run(id);
    }
  }

  if (typeof full_name === 'string' && full_name.trim().length >= 2) {
    db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(full_name.trim(), id);
  }

  if (typeof username === 'string' && username.trim()) {
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,32}$/i.test(cleanUsername)) {
      res.status(400).json({ error: 'Username must be 3-32 alphanumeric/underscore characters' });
      return;
    }
    const conflictU = db.prepare('SELECT id FROM users WHERE LOWER(username) = ? AND id != ?').get(cleanUsername, id);
    if (conflictU) {
      res.status(409).json({ error: 'Username is already in use by another account' });
      return;
    }
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(cleanUsername, id);
  }

  if (typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    const cleanEmail = email.trim().toLowerCase();
    const conflict = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').get(cleanEmail, id);
    if (conflict) {
      res.status(409).json({ error: 'Email is already in use by another account' });
      return;
    }
    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(cleanEmail, id);
  }

  if (typeof phone === 'string') {
    const cleanPhone = phone.trim().slice(0, 30);
    const phoneDigits = normalizePhoneDigits(cleanPhone);
    if (cleanPhone && phoneDigits.length < 8) {
      res.status(400).json({ error: 'رقم الهاتف يجب أن لا يقل عن 8 أرقام' });
      return;
    }
    if (phoneDigits.length >= 8) {
      const existingPhone = findUserByPhone(phoneDigits);
      if (existingPhone && Number(existingPhone.id) !== id) {
        res.status(409).json({ error: 'رقم الهاتف مستخدم بالفعل في حساب آخر' });
        return;
      }
    }
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(cleanPhone, id);
  }

  const effectiveRole = typeof role === 'string' ? (role === 'super_admin' ? 'super_admin' : 'supervisor') : target.role;
  if (effectiveRole !== 'super_admin' && typeof permission_tier === 'string') {
    const tier = permission_tier === 'full' ? 'full' : 'limited';
    const perms =
      tier === 'full'
        ? FULL_PERMISSIONS
        : {
            manage_courses: Boolean(permissions?.manage_courses),
            manage_students: Boolean(permissions?.manage_students),
            view_passwords: Boolean(permissions?.view_passwords),
            manage_payments: Boolean(permissions?.manage_payments),
            manage_supervisors: Boolean(permissions?.manage_supervisors),
            manage_settings: Boolean(permissions?.manage_settings),
          };
    db.prepare('UPDATE users SET permission_tier = ?, permissions_json = ? WHERE id = ?').run(
      tier,
      JSON.stringify(perms),
      id
    );
  }

  if (typeof is_blocked === 'boolean') {
    db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(is_blocked ? 1 : 0, id);
    if (is_blocked) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
  }

  if (new_password && String(new_password).length >= 4) {
    db.prepare('UPDATE users SET password_hash = ?, password_cipher = ? WHERE id = ?').run(
      hashPassword(String(new_password)),
      encryptPasswordVault(String(new_password)),
      id
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }

  logStaffActivity(
    req.user!,
    'update_supervisor',
    effectiveRole,
    id,
    `تحديث دور/بيانات/صلاحيات: ${target.full_name}`,
    `Updated role/permissions/details for: ${target.full_name}`
  );
  res.json({ ok: true });
});

app.delete('/api/admin/supervisors/:id', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT id, full_name, role, is_primary FROM users WHERE id = ?').get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Supervisor not found' });
    return;
  }
  if (target.is_primary) {
    res.status(403).json({ error: 'Primary super-admin account cannot be deleted' });
    return;
  }
  if (target.role === 'super_admin' && !req.user!.is_primary) {
    res.status(403).json({ error: 'Only the primary super-admin can delete a Co-Super Admin account' });
    return;
  }
  if (target.id === req.user!.id) {
    res.status(400).json({ error: 'You cannot delete your own active account' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  logStaffActivity(req.user!, 'delete_supervisor', target.role, id, `حذف المشرف: ${target.full_name}`, `Deleted supervisor: ${target.full_name}`);
  res.json({ ok: true });
});

// Supervisor Passcodes
app.get('/api/admin/passcodes', requireStaff('manage_supervisors'), (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM supervisor_passcodes ORDER BY id DESC').all() as any[];
  res.json({
    passcodes: rows.map((r) => ({
      ...r,
      permissions: parsePermissions(r.permissions_json, 'supervisor'),
      is_active: Boolean(r.is_active),
    })),
  });
});

app.post('/api/admin/passcodes', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const { code, label, permission_tier, permissions } = req.body || {};
  if (!code || String(code).trim().length < 4) {
    res.status(400).json({ error: 'Passcode must be at least 4 characters' });
    return;
  }
  const cleanCode = String(code).trim();
  const exists = db.prepare('SELECT id FROM supervisor_passcodes WHERE code = ?').get(cleanCode);
  if (exists) {
    res.status(409).json({ error: 'Passcode already exists' });
    return;
  }

  const tier = permission_tier === 'full' ? 'full' : 'limited';
  const perms =
    tier === 'full'
      ? FULL_PERMISSIONS
      : {
          manage_courses: Boolean(permissions?.manage_courses),
          manage_students: Boolean(permissions?.manage_students),
          view_passwords: Boolean(permissions?.view_passwords),
          manage_payments: Boolean(permissions?.manage_payments),
          manage_supervisors: Boolean(permissions?.manage_supervisors),
          manage_settings: Boolean(permissions?.manage_settings),
        };

  const result = db
    .prepare(
      `INSERT INTO supervisor_passcodes (code, label, permission_tier, permissions_json, is_active)
       VALUES (?, ?, ?, ?, 1)`
    )
    .run(cleanCode, String(label || 'Supervisor Invite').trim(), tier, JSON.stringify(perms));

  const codeId = Number(result.lastInsertRowid);
  logStaffActivity(req.user!, 'create_passcode', 'passcode', codeId, `إنشاء كود مشرف: ${cleanCode}`, `Created supervisor passcode: ${cleanCode}`);
  res.status(201).json({ id: codeId });
});

app.put('/api/admin/passcodes/:id', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const { code, label, permission_tier, permissions } = req.body || {};
  if (!code || String(code).trim().length < 4) {
    res.status(400).json({ error: 'Passcode must be at least 4 characters' });
    return;
  }
  const cleanCode = String(code).trim();
  const conflict = db.prepare('SELECT id FROM supervisor_passcodes WHERE code = ? AND id != ?').get(cleanCode, id);
  if (conflict) {
    res.status(409).json({ error: 'Passcode already exists' });
    return;
  }

  if (typeof permission_tier === 'string') {
    const tier = permission_tier === 'full' ? 'full' : 'limited';
    const perms =
      tier === 'full'
        ? FULL_PERMISSIONS
        : {
            manage_courses: Boolean(permissions?.manage_courses),
            manage_students: Boolean(permissions?.manage_students),
            view_passwords: Boolean(permissions?.view_passwords),
            manage_payments: Boolean(permissions?.manage_payments),
            manage_supervisors: Boolean(permissions?.manage_supervisors),
            manage_settings: Boolean(permissions?.manage_settings),
          };
    db.prepare(
      'UPDATE supervisor_passcodes SET code = ?, label = ?, permission_tier = ?, permissions_json = ? WHERE id = ?'
    ).run(cleanCode, String(label || 'Supervisor Invite').trim(), tier, JSON.stringify(perms), id);
  } else {
    db.prepare('UPDATE supervisor_passcodes SET code = ?, label = ? WHERE id = ?').run(
      cleanCode,
      String(label || 'Supervisor Invite').trim(),
      id
    );
  }
  logStaffActivity(req.user!, 'update_passcode', 'passcode', id, `تعديل كود مشرف: ${cleanCode}`, `Updated supervisor passcode: ${cleanCode}`);
  res.json({ ok: true });
});

app.put('/api/admin/passcodes/:id/toggle', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT is_active FROM supervisor_passcodes WHERE id = ?').get(id) as any;
  if (!row) {
    res.status(404).json({ error: 'Passcode not found' });
    return;
  }
  db.prepare('UPDATE supervisor_passcodes SET is_active = ? WHERE id = ?').run(row.is_active ? 0 : 1, id);
  logStaffActivity(req.user!, 'toggle_passcode', 'passcode', id, `تغيير حالة كود مشرف #${id}`, `Toggled supervisor passcode #${id}`);
  res.json({ ok: true });
});

app.delete('/api/admin/passcodes/:id', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM supervisor_passcodes WHERE id = ?').run(id);
  logStaffActivity(req.user!, 'delete_passcode', 'passcode', id, `حذف كود مشرف #${id}`, `Deleted supervisor passcode #${id}`);
  res.json({ ok: true });
});

// Platform Settings (Branding, Payment & Support)
app.put('/api/admin/settings', requireStaff('manage_settings'), (req: AuthenticatedRequest, res: Response) => {
  const {
    platform_name_ar,
    platform_name_en,
    platform_logo,
    vodafone_cash_number,
    instapay_address,
    instapay_name,
    whatsapp_support,
    telegram_support,
    require_student_approval,
    default_support_assignee_id,
  } = req.body || {};

  if (typeof platform_logo === 'string' && !isValidLogoInput(platform_logo)) {
    res.status(400).json({ error: 'Logo must be a PNG, JPG, WebP, or GIF image under 2MB, or a valid HTTP(S) URL' });
    return;
  }

  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  if (typeof platform_name_ar === 'string' && platform_name_ar.trim()) {
    upsert.run('platform_name_ar', platform_name_ar.trim().slice(0, 80));
  }
  if (typeof platform_name_en === 'string' && platform_name_en.trim()) {
    upsert.run('platform_name_en', platform_name_en.trim().slice(0, 80));
  }
  if (typeof platform_logo === 'string') {
    upsert.run('platform_logo', platform_logo.trim());
  }
  if (typeof vodafone_cash_number === 'string') upsert.run('vodafone_cash_number', vodafone_cash_number.trim());
  if (typeof instapay_address === 'string') upsert.run('instapay_address', instapay_address.trim());
  if (typeof instapay_name === 'string') upsert.run('instapay_name', instapay_name.trim());
  if (typeof whatsapp_support === 'string') upsert.run('whatsapp_support', whatsapp_support.trim());
  if (typeof telegram_support === 'string') upsert.run('telegram_support', telegram_support.trim());
  if (typeof require_student_approval === 'boolean') {
    upsert.run('require_student_approval', require_student_approval ? 'true' : 'false');
  }
  if (default_support_assignee_id !== undefined) {
    const rawId = String(default_support_assignee_id || '').trim();
    if (!rawId) {
      upsert.run('default_support_assignee_id', '');
    } else {
      const targetStaff = db
        .prepare("SELECT id FROM users WHERE id = ? AND role IN ('super_admin', 'supervisor') AND is_blocked = 0 AND deleted_at IS NULL")
        .get(Number(rawId)) as any;
      upsert.run('default_support_assignee_id', targetStaff ? String(targetStaff.id) : '');
    }
  }

  logStaffActivity(
    req.user!,
    'update_settings',
    'settings',
    null,
    'تعديل هوية المنصة (الاسم/الشعار) وإعدادات الدفع والدعم',
    'Updated platform branding, payment, and support settings'
  );
  res.json({ ok: true, settings: getPublicSettings() });
});

// Admin Certificate Generator Management
app.get('/api/admin/certificates', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const canView =
    req.user!.role === 'super_admin' ||
    req.user!.permissions.manage_courses ||
    req.user!.permissions.manage_students;
  if (!canView) {
    res.status(403).json({ error: 'Missing permission to manage certificates' });
    return;
  }
  const rows = db.prepare('SELECT * FROM certificates ORDER BY id DESC').all();
  res.json({ certificates: rows });
});

app.post('/api/admin/certificates', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const canIssue =
    req.user!.role === 'super_admin' ||
    req.user!.permissions.manage_courses ||
    req.user!.permissions.manage_students;
  if (!canIssue) {
    res.status(403).json({ error: 'Missing permission to issue certificates' });
    return;
  }

  const {
    user_id,
    course_id,
    student_name,
    course_title_ar,
    course_title_en,
    instructor_name,
    completion_date,
    heading_ar,
    heading_en,
    custom_text_ar,
    custom_text_en,
    exam_score_pct,
  } = req.body || {};

  let resolvedUserId: number | null = user_id ? Number(user_id) : null;
  let resolvedCourseId: number | null = course_id ? Number(course_id) : null;
  let finalStudentName = String(student_name || '').trim();
  let finalTitleAr = String(course_title_ar || '').trim();
  let finalTitleEn = String(course_title_en || '').trim();
  let finalInstructor = String(instructor_name || '').trim();
  let finalCustomTextAr = typeof custom_text_ar === 'string' ? custom_text_ar.trim().slice(0, 600) : '';
  let finalCustomTextEn = typeof custom_text_en === 'string' ? custom_text_en.trim().slice(0, 600) : '';
  const finalHeadingAr = typeof heading_ar === 'string' ? heading_ar.trim().slice(0, 140) : '';
  const finalHeadingEn = typeof heading_en === 'string' ? heading_en.trim().slice(0, 140) : '';
  const finalScorePct =
    exam_score_pct !== undefined && exam_score_pct !== null && exam_score_pct !== ''
      ? Math.min(100, Math.max(0, Math.round(Number(exam_score_pct) || 0)))
      : null;

  if (resolvedUserId) {
    const stu = db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(resolvedUserId) as any;
    if (!stu) {
      res.status(404).json({ error: 'Student not found' });
      return;
    }
    if (!finalStudentName) finalStudentName = stu.full_name;
  }

  if (resolvedCourseId) {
    const crs = db
      .prepare('SELECT id, title_ar, title_en, instructor_name, certificate_text_ar, certificate_text_en FROM courses WHERE id = ?')
      .get(resolvedCourseId) as any;
    if (!crs) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }
    if (!finalTitleAr) finalTitleAr = crs.title_ar;
    if (!finalTitleEn) finalTitleEn = crs.title_en;
    if (!finalInstructor) finalInstructor = crs.instructor_name;
    if (!finalCustomTextAr && crs.certificate_text_ar) finalCustomTextAr = crs.certificate_text_ar;
    if (!finalCustomTextEn && crs.certificate_text_en) finalCustomTextEn = crs.certificate_text_en;
  }

  if (!finalStudentName || (!finalTitleAr && !finalTitleEn)) {
    res.status(400).json({ error: 'Student name and course title are required' });
    return;
  }

  if (!finalTitleAr) finalTitleAr = finalTitleEn;
  if (!finalTitleEn) finalTitleEn = finalTitleAr;
  if (!finalInstructor) finalInstructor = getPublicSettings().platform_name_en;

  const finalDate =
    typeof completion_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(completion_date)
      ? completion_date
      : new Date().toISOString().slice(0, 10);

  const code = generateCertificateCode();
  const result = db
    .prepare(
      `INSERT INTO certificates (
        certificate_code, user_id, course_id, student_name, course_title_ar, course_title_en,
        instructor_name, completion_date, issued_by, heading_ar, heading_en, custom_text_ar, custom_text_en, exam_score_pct
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      code,
      resolvedUserId,
      resolvedCourseId,
      finalStudentName.slice(0, 120),
      finalTitleAr.slice(0, 180),
      finalTitleEn.slice(0, 180),
      finalInstructor.slice(0, 120),
      finalDate,
      req.user!.username,
      finalHeadingAr,
      finalHeadingEn,
      finalCustomTextAr,
      finalCustomTextEn,
      finalScorePct
    );

  const certId = Number(result.lastInsertRowid);
  const created = db.prepare('SELECT * FROM certificates WHERE id = ?').get(certId);
  logStaffActivity(
    req.user!,
    'issue_certificate',
    'certificate',
    certId,
    `إصدار شهادة (${code}) للطالب: ${finalStudentName}`,
    `Issued certificate (${code}) for ${finalStudentName}`
  );
  res.status(201).json({ certificate: created });
});

app.put('/api/admin/certificates/:id', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const canEdit =
    req.user!.role === 'super_admin' ||
    req.user!.permissions.manage_courses ||
    req.user!.permissions.manage_students;
  if (!canEdit) {
    res.status(403).json({ error: 'Missing permission to edit certificates' });
    return;
  }

  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM certificates WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Certificate not found' });
    return;
  }

  const {
    student_name,
    course_title_ar,
    course_title_en,
    instructor_name,
    completion_date,
    heading_ar,
    heading_en,
    custom_text_ar,
    custom_text_en,
    exam_score_pct,
  } = req.body || {};

  const finalStudentName = typeof student_name === 'string' && student_name.trim() ? student_name.trim().slice(0, 120) : existing.student_name;
  const finalTitleAr = typeof course_title_ar === 'string' && course_title_ar.trim() ? course_title_ar.trim().slice(0, 180) : existing.course_title_ar;
  const finalTitleEn = typeof course_title_en === 'string' && course_title_en.trim() ? course_title_en.trim().slice(0, 180) : existing.course_title_en;
  const finalInstructor = typeof instructor_name === 'string' ? instructor_name.trim().slice(0, 120) : existing.instructor_name;
  const finalDate =
    typeof completion_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(completion_date)
      ? completion_date
      : existing.completion_date;
  const finalHeadingAr = typeof heading_ar === 'string' ? heading_ar.trim().slice(0, 140) : existing.heading_ar || '';
  const finalHeadingEn = typeof heading_en === 'string' ? heading_en.trim().slice(0, 140) : existing.heading_en || '';
  const finalCustomTextAr = typeof custom_text_ar === 'string' ? custom_text_ar.trim().slice(0, 600) : existing.custom_text_ar || '';
  const finalCustomTextEn = typeof custom_text_en === 'string' ? custom_text_en.trim().slice(0, 600) : existing.custom_text_en || '';
  const finalScorePct =
    exam_score_pct === null || exam_score_pct === ''
      ? null
      : exam_score_pct !== undefined
        ? Math.min(100, Math.max(0, Math.round(Number(exam_score_pct) || 0)))
        : existing.exam_score_pct ?? null;

  db.prepare(
    `UPDATE certificates SET
      student_name = ?, course_title_ar = ?, course_title_en = ?, instructor_name = ?,
      completion_date = ?, heading_ar = ?, heading_en = ?, custom_text_ar = ?, custom_text_en = ?,
      exam_score_pct = ?
     WHERE id = ?`
  ).run(
    finalStudentName,
    finalTitleAr,
    finalTitleEn,
    finalInstructor,
    finalDate,
    finalHeadingAr,
    finalHeadingEn,
    finalCustomTextAr,
    finalCustomTextEn,
    finalScorePct,
    id
  );

  const updated = db.prepare('SELECT * FROM certificates WHERE id = ?').get(id);
  logStaffActivity(
    req.user!,
    'update_certificate',
    'certificate',
    id,
    `تعديل نص وبيانات الشهادة (${existing.certificate_code}) للطالب: ${finalStudentName}`,
    `Updated certificate (${existing.certificate_code}) for ${finalStudentName}`
  );
  res.json({ certificate: updated });
});

app.delete('/api/admin/certificates/:id', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const canDelete =
    req.user!.role === 'super_admin' ||
    req.user!.permissions.manage_courses ||
    req.user!.permissions.manage_students;
  if (!canDelete) {
    res.status(403).json({ error: 'Missing permission to delete certificates' });
    return;
  }
  const id = Number(req.params.id);
  const target = db.prepare('SELECT id, certificate_code, student_name FROM certificates WHERE id = ?').get(id) as any;
  if (!target) {
    res.status(404).json({ error: 'Certificate not found' });
    return;
  }
  db.prepare('DELETE FROM certificates WHERE id = ?').run(id);
  logStaffActivity(
    req.user!,
    'delete_certificate',
    'certificate',
    id,
    `حذف الشهادة (${target.certificate_code}) للطالب: ${target.student_name}`,
    `Deleted certificate (${target.certificate_code}) for ${target.student_name}`
  );
  res.json({ ok: true });
});

// ========================
// SUPERVISOR TASKS, STAFF CHAT & STUDENT SUPPORT CHAT
// ========================

function formatTaskRow(r: any) {
  return {
    id: Number(r.id),
    assigned_to: Number(r.assigned_to),
    assigned_by: Number(r.assigned_by),
    assignee_name: r.assignee_name || '',
    assignee_username: r.assignee_username || '',
    assigner_name: r.assigner_name || '',
    title: r.title,
    description: r.description || '',
    priority: r.priority || 'medium',
    status: r.status || 'pending',
    due_date: r.due_date || null,
    supervisor_note: r.supervisor_note || '',
    completed_at: r.completed_at || null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function getTaskWithUsers(taskId: number) {
  const r = db
    .prepare(
      `SELECT t.*, a.full_name as assignee_name, a.username as assignee_username, b.full_name as assigner_name
       FROM supervisor_tasks t
       JOIN users a ON a.id = t.assigned_to
       JOIN users b ON b.id = t.assigned_by
       WHERE t.id = ?`
    )
    .get(taskId) as any;
  return r ? formatTaskRow(r) : null;
}

function formatSupportThreadRow(r: any) {
  return {
    id: Number(r.id),
    student_id: Number(r.student_id),
    student_name: r.student_name,
    student_phone: r.student_phone || null,
    student_email: r.student_email,
    education_system: r.education_system || null,
    academic_year: r.academic_year || null,
    assigned_supervisor_id: r.assigned_supervisor_id ? Number(r.assigned_supervisor_id) : null,
    assigned_supervisor_name: r.assigned_supervisor_name || null,
    assigned_supervisor_username: r.assigned_supervisor_username || null,
    status: r.status === 'resolved' ? 'resolved' : 'open',
    last_message_preview: r.last_message_preview || '',
    last_message_at: r.last_message_at,
    unread_for_staff: Number(r.unread_for_staff) || 0,
    unread_for_student: Number(r.unread_for_student) || 0,
    created_at: r.created_at,
  };
}

function getSupportThreadById(threadId: number) {
  const row = db
    .prepare(
      `SELECT st.*,
              s.full_name as student_name, s.phone as student_phone, s.email as student_email,
              s.education_system, s.academic_year,
              sup.full_name as assigned_supervisor_name, sup.username as assigned_supervisor_username
       FROM support_threads st
       JOIN users s ON s.id = st.student_id
       LEFT JOIN users sup ON sup.id = st.assigned_supervisor_id
       WHERE st.id = ?`
    )
    .get(threadId) as any;
  return row ? formatSupportThreadRow(row) : null;
}

function canStaffAccessSupportThread(user: UserProfile, thread: any): boolean {
  if (user.role === 'super_admin') return true;
  if (user.role !== 'supervisor') return false;
  if (thread.assigned_supervisor_id != null) {
    return Number(thread.assigned_supervisor_id) === user.id;
  }
  return Boolean(
    user.permissions.manage_students ||
      user.permissions.manage_payments ||
      user.permissions.manage_courses ||
      user.permissions.manage_supervisors
  );
}

function broadcastSupportEvent(thread: any, eventPayload: unknown): void {
  sendWsToUser(Number(thread.student_id), eventPayload);
  sendWsToSuperAdmins(eventPayload);
  if (thread.assigned_supervisor_id) {
    sendWsToUser(Number(thread.assigned_supervisor_id), eventPayload);
  } else {
    const eligibleStaff = db
      .prepare("SELECT id, permissions_json FROM users WHERE role = 'supervisor' AND is_blocked = 0 AND deleted_at IS NULL")
      .all() as { id: number; permissions_json: string }[];
    for (const s of eligibleStaff) {
      const p = parsePermissions(s.permissions_json, 'supervisor');
      if (p.manage_students || p.manage_payments || p.manage_courses || p.manage_supervisors) {
        sendWsToUser(Number(s.id), eventPayload);
      }
    }
  }
}

function getMessagePreview(msgType: string, body: string, attachmentName: string): string {
  if (body.trim()) return body.trim().slice(0, 100);
  if (msgType === 'image') return '📷 صورة مرفقة';
  if (msgType === 'code') return '💻 كود برمجي';
  if (attachmentName) return `📎 ${attachmentName.slice(0, 60)}`;
  return 'رسالة';
}

// Staff Directory (used for staff chat + support routing + direct contact)
app.get('/api/staff/directory', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const meId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT id, full_name, username, role, is_primary, is_blocked, phone, email
       FROM users
       WHERE role IN ('super_admin', 'supervisor') AND deleted_at IS NULL
       ORDER BY is_primary DESC, role ASC, id ASC`
    )
    .all() as any[];

  const taskCountsRows = db
    .prepare(
      `SELECT assigned_to, COUNT(*) as c
       FROM supervisor_tasks
       WHERE status != 'completed'
       GROUP BY assigned_to`
    )
    .all() as { assigned_to: number; c: number }[];
  const openTasksMap = new Map<number, number>();
  for (const tc of taskCountsRows) {
    openTasksMap.set(Number(tc.assigned_to), Number(tc.c));
  }

  const dmRows = db
    .prepare(
      `SELECT sender_id, recipient_id, message_type, body, attachment_name, created_at
       FROM staff_messages
       WHERE recipient_id IS NOT NULL AND (sender_id = ? OR recipient_id = ?)
       ORDER BY id DESC`
    )
    .all(meId, meId) as any[];
  const latestDmByPeer = new Map<number, { preview: string; created_at: string }>();
  for (const m of dmRows) {
    const sid = Number(m.sender_id);
    const rid = Number(m.recipient_id);
    const peerId = sid === meId ? rid : sid;
    if (!latestDmByPeer.has(peerId)) {
      latestDmByPeer.set(peerId, {
        preview: getMessagePreview(m.message_type || 'text', m.body || '', m.attachment_name || ''),
        created_at: m.created_at,
      });
    }
  }

  const groupLast = db
    .prepare(
      `SELECT m.message_type, m.body, m.attachment_name, m.created_at, u.full_name as sender_name
       FROM staff_messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.recipient_id IS NULL
       ORDER BY m.id DESC LIMIT 1`
    )
    .get() as any;

  res.json({
    staff: rows.map((r) => {
      const id = Number(r.id);
      const lastDm = latestDmByPeer.get(id);
      return {
        id,
        full_name: r.full_name,
        username: r.username,
        role: r.role,
        is_primary: Boolean(r.is_primary),
        is_blocked: Boolean(r.is_blocked),
        phone: r.phone || null,
        email: r.email || null,
        last_message_preview: lastDm?.preview || null,
        last_message_at: lastDm?.created_at || null,
        open_tasks_count: openTasksMap.get(id) || 0,
      };
    }),
    group_last_message: groupLast
      ? {
          preview: `${groupLast.sender_name}: ${getMessagePreview(
            groupLast.message_type || 'text',
            groupLast.body || '',
            groupLast.attachment_name || ''
          )}`,
          created_at: groupLast.created_at,
        }
      : null,
  });
});

// Supervisor Tasks
app.get('/api/staff/tasks', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const canViewAll = req.user!.role === 'super_admin' || req.user!.permissions.manage_supervisors;
  const filterAssignee = req.query.assigned_to ? Number(req.query.assigned_to) : null;

  let rows: any[] = [];
  if (canViewAll) {
    rows = filterAssignee
      ? (db
          .prepare(
            `SELECT t.*, a.full_name as assignee_name, a.username as assignee_username, b.full_name as assigner_name
             FROM supervisor_tasks t
             JOIN users a ON a.id = t.assigned_to
             JOIN users b ON b.id = t.assigned_by
             WHERE t.assigned_to = ?
             ORDER BY CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END, t.id DESC`
          )
          .all(filterAssignee) as any[])
      : (db
          .prepare(
            `SELECT t.*, a.full_name as assignee_name, a.username as assignee_username, b.full_name as assigner_name
             FROM supervisor_tasks t
             JOIN users a ON a.id = t.assigned_to
             JOIN users b ON b.id = t.assigned_by
             ORDER BY CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END, t.id DESC`
          )
          .all() as any[]);
  } else {
    rows = db
      .prepare(
        `SELECT t.*, a.full_name as assignee_name, a.username as assignee_username, b.full_name as assigner_name
         FROM supervisor_tasks t
         JOIN users a ON a.id = t.assigned_to
         JOIN users b ON b.id = t.assigned_by
         WHERE t.assigned_to = ?
         ORDER BY CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END, t.id DESC`
      )
      .all(req.user!.id) as any[];
  }

  res.json({ tasks: rows.map(formatTaskRow) });
});

app.post('/api/admin/tasks', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const { assigned_to, title, description, priority, due_date } = req.body || {};
  const assigneeId = Number(assigned_to);
  const cleanTitle = String(title || '').trim().slice(0, 160);
  if (!assigneeId || !cleanTitle) {
    res.status(400).json({ error: 'Assignee supervisor and task title are required' });
    return;
  }

  const target = db
    .prepare("SELECT id, full_name, username FROM users WHERE id = ? AND role IN ('supervisor', 'super_admin') AND deleted_at IS NULL")
    .get(assigneeId) as any;
  if (!target) {
    res.status(404).json({ error: 'Target supervisor not found' });
    return;
  }

  const cleanDesc = String(description || '').trim().slice(0, 2000);
  const cleanPriority = ['low', 'medium', 'high'].includes(priority) ? priority : 'medium';
  const cleanDue = typeof due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(due_date.trim()) ? due_date.trim() : null;

  const result = db
    .prepare(
      `INSERT INTO supervisor_tasks (assigned_to, assigned_by, title, description, priority, due_date)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(assigneeId, req.user!.id, cleanTitle, cleanDesc, cleanPriority, cleanDue);

  const taskId = Number(result.lastInsertRowid);
  const task = getTaskWithUsers(taskId);
  logStaffActivity(
    req.user!,
    'assign_task',
    'task',
    taskId,
    `إسناد مهمة إلى ${target.full_name}: ${cleanTitle}`,
    `Assigned task to ${target.full_name}: ${cleanTitle}`
  );
  if (task) {
    sendWsToUser(assigneeId, { type: 'task:updated', task });
    sendWsToSuperAdmins({ type: 'task:updated', task });
  }
  res.status(201).json({ task });
});

app.put('/api/staff/tasks/:id', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM supervisor_tasks WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  const isManager = req.user!.role === 'super_admin' || req.user!.permissions.manage_supervisors;
  if (!isManager && Number(existing.assigned_to) !== req.user!.id) {
    res.status(403).json({ error: 'You can only update your own assigned tasks' });
    return;
  }

  const { status, supervisor_note, title, description, priority, due_date, assigned_to } = req.body || {};

  let nextStatus = existing.status;
  if (typeof status === 'string' && ['pending', 'in_progress', 'completed'].includes(status)) {
    nextStatus = status;
  }
  const nextNote =
    typeof supervisor_note === 'string' ? supervisor_note.trim().slice(0, 1500) : existing.supervisor_note;
  const completedAt =
    nextStatus === 'completed'
      ? existing.completed_at || new Date().toISOString()
      : null;

  let nextTitle = existing.title;
  let nextDesc = existing.description;
  let nextPriority = existing.priority;
  let nextDue = existing.due_date;
  let nextAssignee = Number(existing.assigned_to);

  if (isManager) {
    if (typeof title === 'string' && title.trim()) nextTitle = title.trim().slice(0, 160);
    if (typeof description === 'string') nextDesc = description.trim().slice(0, 2000);
    if (['low', 'medium', 'high'].includes(priority)) nextPriority = priority;
    if (due_date === null || due_date === '') nextDue = null;
    else if (typeof due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(due_date.trim())) nextDue = due_date.trim();
    if (assigned_to) {
      const target = db
        .prepare("SELECT id FROM users WHERE id = ? AND role IN ('supervisor', 'super_admin') AND deleted_at IS NULL")
        .get(Number(assigned_to)) as any;
      if (target) nextAssignee = Number(target.id);
    }
  }

  db.prepare(
    `UPDATE supervisor_tasks
     SET assigned_to = ?, title = ?, description = ?, priority = ?, status = ?, due_date = ?,
         supervisor_note = ?, completed_at = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(nextAssignee, nextTitle, nextDesc, nextPriority, nextStatus, nextDue, nextNote, completedAt, id);

  const task = getTaskWithUsers(id);
  logStaffActivity(
    req.user!,
    nextStatus === 'completed' ? 'complete_task' : 'update_task',
    'task',
    id,
    nextStatus === 'completed'
      ? `إنجاز المهمة: ${nextTitle}${nextNote ? ` — ملاحظة: ${nextNote}` : ''}`
      : `تحديث حالة المهمة (${nextStatus}): ${nextTitle}`,
    nextStatus === 'completed' ? `Completed task: ${nextTitle}` : `Updated task (${nextStatus}): ${nextTitle}`
  );
  if (task) {
    sendWsToUser(nextAssignee, { type: 'task:updated', task });
    sendWsToSuperAdmins({ type: 'task:updated', task });
  }
  res.json({ task });
});

app.delete('/api/admin/tasks/:id', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, assigned_to, title FROM supervisor_tasks WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  db.prepare('DELETE FROM supervisor_tasks WHERE id = ?').run(id);
  logStaffActivity(req.user!, 'delete_task', 'task', id, `حذف المهمة: ${existing.title}`, `Deleted task: ${existing.title}`);
  sendWsToUser(Number(existing.assigned_to), { type: 'task:deleted', taskId: id });
  sendWsToSuperAdmins({ type: 'task:deleted', taskId: id });
  res.json({ ok: true });
});

// Staff Internal Chat (Admin <-> Supervisors Group & Direct Messages)
app.get('/api/staff/chat/unread', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT sender_id, COUNT(*) as c
       FROM staff_messages
       WHERE recipient_id = ? AND is_read = 0
       GROUP BY sender_id`
    )
    .all(req.user!.id) as { sender_id: number; c: number }[];
  const byPeer: Record<number, number> = {};
  let total = 0;
  for (const r of rows) {
    byPeer[Number(r.sender_id)] = Number(r.c);
    total += Number(r.c);
  }
  res.json({ total, byPeer });
});

app.get('/api/staff/chat/messages', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const peerRaw = String(req.query.peer_id || 'group').trim();
  let rows: any[] = [];

  if (!peerRaw || peerRaw === 'group') {
    rows = db
      .prepare(
        `SELECT m.*, u.full_name as sender_name, u.username as sender_username, u.role as sender_role
         FROM staff_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.recipient_id IS NULL
         ORDER BY m.id DESC LIMIT 200`
      )
      .all() as any[];
    rows.reverse();
  } else {
    const peerId = Number(peerRaw);
    if (!peerId) {
      res.status(400).json({ error: 'Invalid chat peer' });
      return;
    }
    rows = db
      .prepare(
        `SELECT m.*, u.full_name as sender_name, u.username as sender_username, u.role as sender_role
         FROM staff_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE (m.sender_id = ? AND m.recipient_id = ?)
            OR (m.sender_id = ? AND m.recipient_id = ?)
         ORDER BY m.id DESC LIMIT 200`
      )
      .all(req.user!.id, peerId, peerId, req.user!.id) as any[];
    rows.reverse();
    db.prepare('UPDATE staff_messages SET is_read = 1 WHERE sender_id = ? AND recipient_id = ? AND is_read = 0').run(
      peerId,
      req.user!.id
    );
  }

  res.json({
    messages: rows.map((m) => ({
      ...m,
      id: Number(m.id),
      sender_id: Number(m.sender_id),
      recipient_id: m.recipient_id ? Number(m.recipient_id) : null,
      is_read: Boolean(m.is_read),
    })),
  });
});

app.post('/api/staff/chat/messages', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const { recipient_id, message_type, body, attachment_name, attachment_data } = req.body || {};
  const msgType = ['text', 'image', 'file', 'code'].includes(message_type) ? message_type : 'text';
  const cleanBody = String(body || '').trim().slice(0, 4000);
  const cleanAttachName = String(attachment_name || '').trim().slice(0, 140);
  const cleanAttachData = String(attachment_data || '').trim();

  if (!cleanBody && !cleanAttachData) {
    res.status(400).json({ error: 'Message text or attachment is required' });
    return;
  }
  if (cleanAttachData && !isValidChatAttachment(cleanAttachData, msgType)) {
    res.status(400).json({ error: 'Unsupported or oversized attachment (max 4.5MB)' });
    return;
  }

  let recipientId: number | null = null;
  let recipientName = 'غرفة الإدارة والمشرفين';
  if (recipient_id !== null && recipient_id !== undefined && recipient_id !== '' && recipient_id !== 'group') {
    const rid = Number(recipient_id);
    const target = db
      .prepare("SELECT id, full_name FROM users WHERE id = ? AND role IN ('super_admin', 'supervisor') AND deleted_at IS NULL")
      .get(rid) as any;
    if (!target) {
      res.status(404).json({ error: 'Target staff member not found' });
      return;
    }
    recipientId = Number(target.id);
    recipientName = target.full_name;
  }

  const result = db
    .prepare(
      `INSERT INTO staff_messages (sender_id, recipient_id, message_type, body, attachment_name, attachment_data, is_read)
       VALUES (?, ?, ?, ?, ?, ?, 0)`
    )
    .run(req.user!.id, recipientId, msgType, cleanBody, cleanAttachName, cleanAttachData);

  const msgId = Number(result.lastInsertRowid);
  const row = db
    .prepare(
      `SELECT m.*, u.full_name as sender_name, u.username as sender_username, u.role as sender_role
       FROM staff_messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.id = ?`
    )
    .get(msgId) as any;

  const formatted = {
    ...row,
    id: Number(row.id),
    sender_id: Number(row.sender_id),
    recipient_id: row.recipient_id ? Number(row.recipient_id) : null,
    is_read: Boolean(row.is_read),
  };

  logStaffActivity(
    req.user!,
    'staff_message',
    'staff_chat',
    msgId,
    `رسالة داخلية إلى (${recipientName}): ${getMessagePreview(msgType, cleanBody, cleanAttachName)}`,
    `Sent staff chat message to ${recipientId ? recipientName : 'Staff Room'}`
  );

  if (recipientId) {
    sendWsToUser(req.user!.id, { type: 'staff:message', message: formatted });
    sendWsToUser(recipientId, { type: 'staff:message', message: formatted });
    sendWsToSuperAdmins({ type: 'staff:audit', message: formatted });
  } else {
    sendWsToAllStaff({ type: 'staff:message', message: formatted });
  }

  res.status(201).json({ message: formatted });
});

app.delete('/api/admin/staff/chat/messages', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const peerRaw = String(req.query.peer_id || 'group').trim();
  let deleted = 0;

  if (peerRaw === 'all') {
    const resDel = db.prepare('DELETE FROM staff_messages').run();
    deleted = Number(resDel.changes || 0);
    logStaffActivity(
      req.user!,
      'clear_staff_chat',
      'staff_chat',
      null,
      `حذف جميع سجلات الدردشة الداخلية للفريق (${deleted} رسالة)`,
      `Cleared all internal staff chat logs (${deleted} messages)`
    );
    sendWsToAllStaff({ type: 'staff:chat_cleared', peerId: 'all' });
  } else if (peerRaw === 'group' || !peerRaw) {
    const resDel = db.prepare('DELETE FROM staff_messages WHERE recipient_id IS NULL').run();
    deleted = Number(resDel.changes || 0);
    logStaffActivity(
      req.user!,
      'clear_staff_chat',
      'staff_chat',
      null,
      `حذف سجل غرفة الدردشة الجماعية للفريق (${deleted} رسالة)`,
      `Cleared group staff chat room (${deleted} messages)`
    );
    sendWsToAllStaff({ type: 'staff:chat_cleared', peerId: 'group' });
  } else {
    const peerId = Number(peerRaw);
    if (!Number.isFinite(peerId) || peerId <= 0) {
      res.status(400).json({ error: 'Invalid chat peer' });
      return;
    }
    const resDel = db
      .prepare(
        `DELETE FROM staff_messages
         WHERE (sender_id = ? AND recipient_id = ?)
            OR (sender_id = ? AND recipient_id = ?)`
      )
      .run(req.user!.id, peerId, peerId, req.user!.id);
    deleted = Number(resDel.changes || 0);
    logStaffActivity(
      req.user!,
      'clear_staff_chat',
      'staff_chat',
      peerId,
      `حذف سجل المحادثة الفردية مع العضو #${peerId} (${deleted} رسالة)`,
      `Cleared 1-on-1 staff chat with member #${peerId}`
    );
    sendWsToUser(req.user!.id, { type: 'staff:chat_cleared', peerId: String(peerId) });
    sendWsToUser(peerId, { type: 'staff:chat_cleared', peerId: String(req.user!.id) });
  }

  res.json({ ok: true, deleted });
});

// Student Support Chat Routes (Student Side)
app.get('/api/student/support', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'student') {
    res.status(403).json({ error: 'Student account required' });
    return;
  }
  const peek = req.query.peek === '1' || req.query.peek === 'true';
  const row = db.prepare('SELECT id FROM support_threads WHERE student_id = ?').get(req.user!.id) as { id: number } | undefined;
  if (!row) {
    res.json({ thread: null, messages: [] });
    return;
  }

  if (!peek) {
    db.prepare('UPDATE support_threads SET unread_for_student = 0 WHERE id = ?').run(row.id);
  }
  const thread = getSupportThreadById(row.id);
  const messages = db
    .prepare(
      `SELECT m.*, u.full_name as sender_name, u.username as sender_username
       FROM support_messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.thread_id = ?
       ORDER BY m.id ASC LIMIT 300`
    )
    .all(row.id) as any[];

  res.json({
    thread,
    messages: messages.map((m) => ({
      ...m,
      id: Number(m.id),
      thread_id: Number(m.thread_id),
      sender_id: Number(m.sender_id),
    })),
  });
});

app.post('/api/student/support/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'student') {
    res.status(403).json({ error: 'Only students can send messages to student support here' });
    return;
  }
  const { message_type, body, attachment_name, attachment_data } = req.body || {};
  const msgType = ['text', 'image', 'file', 'code'].includes(message_type) ? message_type : 'text';
  const cleanBody = String(body || '').trim().slice(0, 4000);
  const cleanAttachName = String(attachment_name || '').trim().slice(0, 140);
  const cleanAttachData = String(attachment_data || '').trim();

  if (!cleanBody && !cleanAttachData) {
    res.status(400).json({ error: 'Message text or attachment is required' });
    return;
  }
  if (cleanAttachData && !isValidChatAttachment(cleanAttachData, msgType)) {
    res.status(400).json({ error: 'Unsupported or oversized attachment (max 4.5MB)' });
    return;
  }

  let existingThread = db.prepare('SELECT id FROM support_threads WHERE student_id = ?').get(req.user!.id) as
    | { id: number }
    | undefined;
  let threadId: number;

  if (!existingThread) {
    const defaultSupStr = getPublicSettings().default_support_assignee_id;
    let defaultSupId: number | null = null;
    if (defaultSupStr) {
      const supRow = db
        .prepare("SELECT id FROM users WHERE id = ? AND role IN ('super_admin', 'supervisor') AND is_blocked = 0 AND deleted_at IS NULL")
        .get(Number(defaultSupStr)) as any;
      if (supRow) defaultSupId = Number(supRow.id);
    }
    const created = db
      .prepare('INSERT INTO support_threads (student_id, assigned_supervisor_id, status) VALUES (?, ?, ?)')
      .run(req.user!.id, defaultSupId, 'open');
    threadId = Number(created.lastInsertRowid);
  } else {
    threadId = existingThread.id;
  }

  const preview = getMessagePreview(msgType, cleanBody, cleanAttachName);
  const msgRes = db
    .prepare(
      `INSERT INTO support_messages (thread_id, sender_id, sender_role, message_type, body, attachment_name, attachment_data)
       VALUES (?, ?, 'student', ?, ?, ?, ?)`
    )
    .run(threadId, req.user!.id, msgType, cleanBody, cleanAttachName, cleanAttachData);

  db.prepare(
    `UPDATE support_threads
     SET status = 'open',
         last_message_preview = ?,
         last_message_at = datetime('now'),
         unread_for_staff = unread_for_staff + 1,
         unread_for_student = 0
     WHERE id = ?`
  ).run(preview, threadId);

  const msgId = Number(msgRes.lastInsertRowid);
  const messageRow = db
    .prepare(
      `SELECT m.*, u.full_name as sender_name, u.username as sender_username
       FROM support_messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.id = ?`
    )
    .get(msgId) as any;

  const formattedMsg = {
    ...messageRow,
    id: Number(messageRow.id),
    thread_id: Number(messageRow.thread_id),
    sender_id: Number(messageRow.sender_id),
  };
  const thread = getSupportThreadById(threadId);

  db.prepare(
    `INSERT INTO admin_notifications (type, user_id, title_ar, title_en, body_ar, body_en, is_read)
     VALUES ('support_message', ?, ?, ?, ?, ?, 0)`
  ).run(
    req.user!.id,
    `رسالة دعم جديدة من الطالب: ${req.user!.full_name}`,
    `New support message from: ${req.user!.full_name}`,
    preview,
    preview
  );

  logStaffActivity(
    req.user!,
    'student_support_message',
    'support_thread',
    threadId,
    `أرسل الطالب ${req.user!.full_name} في الدعم: ${preview}`,
    `Student ${req.user!.full_name} sent support message: ${preview}`
  );

  if (thread) {
    broadcastSupportEvent(thread, { type: 'support:message', thread, message: formattedMsg });
  }
  sendWsToSuperAdmins({ type: 'admin:notification' });

  res.status(201).json({ thread, message: formattedMsg });
});

// Admin & Supervisor Support Desk Routes
app.get('/api/staff/students-directory', requireStaff(), (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT id, full_name, phone, email, education_system, academic_year
       FROM users
       WHERE role = 'student' AND deleted_at IS NULL AND approval_status = 'approved'
       ORDER BY full_name ASC, id ASC`
    )
    .all() as any[];

  res.json({
    students: rows.map((s) => ({
      id: Number(s.id),
      full_name: s.full_name,
      phone: s.phone || null,
      email: s.email,
      education_system: s.education_system || null,
      academic_year: s.academic_year || null,
    })),
  });
});

app.post('/api/staff/support/start', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const studentId = Number(req.body?.student_id);
  if (!Number.isFinite(studentId) || studentId <= 0) {
    res.status(400).json({ error: 'Valid student_id is required' });
    return;
  }

  const stu = db
    .prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student' AND deleted_at IS NULL")
    .get(studentId) as { id: number; full_name: string } | undefined;
  if (!stu) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const existingRow = db
    .prepare('SELECT id FROM support_threads WHERE student_id = ?')
    .get(studentId) as { id: number } | undefined;

  if (existingRow) {
    const existingThread = getSupportThreadById(Number(existingRow.id));
    if (!existingThread || !canStaffAccessSupportThread(req.user!, existingThread)) {
      res.status(403).json({ error: 'This student support conversation is assigned to another staff member' });
      return;
    }
    res.json({ thread: existingThread });
    return;
  }

  let defaultSupId: number | null = null;
  if (req.user!.role === 'supervisor') {
    defaultSupId = req.user!.id;
  } else {
    const defaultSupStr = getPublicSettings().default_support_assignee_id;
    if (defaultSupStr) {
      const supRow = db
        .prepare("SELECT id FROM users WHERE id = ? AND role IN ('super_admin', 'supervisor') AND is_blocked = 0 AND deleted_at IS NULL")
        .get(Number(defaultSupStr)) as any;
      if (supRow) defaultSupId = Number(supRow.id);
    }
  }

  const created = db
    .prepare('INSERT INTO support_threads (student_id, assigned_supervisor_id, status) VALUES (?, ?, ?)')
    .run(studentId, defaultSupId, 'open');

  const thread = getSupportThreadById(Number(created.lastInsertRowid));
  if (thread) {
    broadcastSupportEvent(thread, { type: 'support:thread_updated', thread });
  }
  res.status(201).json({ thread });
});

app.get('/api/staff/support/threads', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT st.*,
              s.full_name as student_name, s.phone as student_phone, s.email as student_email,
              s.education_system, s.academic_year,
              sup.full_name as assigned_supervisor_name, sup.username as assigned_supervisor_username
       FROM support_threads st
       JOIN users s ON s.id = st.student_id
       LEFT JOIN users sup ON sup.id = st.assigned_supervisor_id
       ORDER BY CASE WHEN st.unread_for_staff > 0 THEN 0 ELSE 1 END, st.last_message_at DESC, st.id DESC`
    )
    .all() as any[];

  const accessible = rows.map(formatSupportThreadRow).filter((t) => canStaffAccessSupportThread(req.user!, t));

  res.json({
    threads: accessible,
    default_support_assignee_id: getPublicSettings().default_support_assignee_id || '',
  });
});

app.get('/api/staff/support/threads/:id/messages', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  const thread = getSupportThreadById(threadId);
  if (!thread) {
    res.status(404).json({ error: 'Support thread not found' });
    return;
  }
  if (!canStaffAccessSupportThread(req.user!, thread)) {
    res.status(403).json({ error: 'This student support conversation is assigned to another staff member' });
    return;
  }

  db.prepare('UPDATE support_threads SET unread_for_staff = 0 WHERE id = ?').run(threadId);
  const updatedThread = getSupportThreadById(threadId);
  const messages = db
    .prepare(
      `SELECT m.*, u.full_name as sender_name, u.username as sender_username
       FROM support_messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.thread_id = ?
       ORDER BY m.id ASC LIMIT 400`
    )
    .all(threadId) as any[];

  res.json({
    thread: updatedThread,
    messages: messages.map((m) => ({
      ...m,
      id: Number(m.id),
      thread_id: Number(m.thread_id),
      sender_id: Number(m.sender_id),
    })),
  });
});

app.post('/api/staff/support/threads/:id/messages', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  const thread = getSupportThreadById(threadId);
  if (!thread) {
    res.status(404).json({ error: 'Support thread not found' });
    return;
  }
  if (!canStaffAccessSupportThread(req.user!, thread)) {
    res.status(403).json({ error: 'You are not assigned to reply to this student support thread' });
    return;
  }

  const { message_type, body, attachment_name, attachment_data } = req.body || {};
  const msgType = ['text', 'image', 'file', 'code'].includes(message_type) ? message_type : 'text';
  const cleanBody = String(body || '').trim().slice(0, 4000);
  const cleanAttachName = String(attachment_name || '').trim().slice(0, 140);
  const cleanAttachData = String(attachment_data || '').trim();

  if (!cleanBody && !cleanAttachData) {
    res.status(400).json({ error: 'Message text or attachment is required' });
    return;
  }
  if (cleanAttachData && !isValidChatAttachment(cleanAttachData, msgType)) {
    res.status(400).json({ error: 'Unsupported or oversized attachment (max 4.5MB)' });
    return;
  }

  const preview = getMessagePreview(msgType, cleanBody, cleanAttachName);
  const msgRes = db
    .prepare(
      `INSERT INTO support_messages (thread_id, sender_id, sender_role, message_type, body, attachment_name, attachment_data)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(threadId, req.user!.id, req.user!.role, msgType, cleanBody, cleanAttachName, cleanAttachData);

  db.prepare(
    `UPDATE support_threads
     SET last_message_preview = ?,
         last_message_at = datetime('now'),
         unread_for_staff = 0,
         unread_for_student = unread_for_student + 1
     WHERE id = ?`
  ).run(preview, threadId);

  const msgId = Number(msgRes.lastInsertRowid);
  const messageRow = db
    .prepare(
      `SELECT m.*, u.full_name as sender_name, u.username as sender_username
       FROM support_messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.id = ?`
    )
    .get(msgId) as any;

  const formattedMsg = {
    ...messageRow,
    id: Number(messageRow.id),
    thread_id: Number(messageRow.thread_id),
    sender_id: Number(messageRow.sender_id),
  };
  const updatedThread = getSupportThreadById(threadId);

  logStaffActivity(
    req.user!,
    'support_reply',
    'support_thread',
    threadId,
    `رد ${req.user!.full_name} على الطالب ${thread.student_name}: ${preview}`,
    `${req.user!.full_name} replied to ${thread.student_name}: ${preview}`
  );

  if (updatedThread) {
    broadcastSupportEvent(updatedThread, { type: 'support:message', thread: updatedThread, message: formattedMsg });
  }

  res.status(201).json({ thread: updatedThread, message: formattedMsg });
});

app.put('/api/admin/support/threads/:id/assign', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  const thread = getSupportThreadById(threadId);
  if (!thread) {
    res.status(404).json({ error: 'Support thread not found' });
    return;
  }

  const rawAssignee = req.body?.assigned_supervisor_id;
  let assigneeId: number | null = null;
  let assigneeName = 'الإدارة وأي مشرف متاح';
  if (rawAssignee !== null && rawAssignee !== undefined && rawAssignee !== '') {
    const sup = db
      .prepare("SELECT id, full_name FROM users WHERE id = ? AND role IN ('super_admin', 'supervisor') AND deleted_at IS NULL")
      .get(Number(rawAssignee)) as any;
    if (!sup) {
      res.status(404).json({ error: 'Selected supervisor or admin not found' });
      return;
    }
    assigneeId = Number(sup.id);
    assigneeName = sup.full_name;
  }

  db.prepare('UPDATE support_threads SET assigned_supervisor_id = ? WHERE id = ?').run(assigneeId, threadId);
  const updatedThread = getSupportThreadById(threadId);

  logStaffActivity(
    req.user!,
    'assign_support_thread',
    'support_thread',
    threadId,
    `تحديد المسؤول عن الرد على الطالب (${thread.student_name}): ${assigneeName}`,
    `Assigned support thread #${threadId} (${thread.student_name}) to ${assigneeId ? assigneeName : 'All authorized staff'}`
  );

  if (updatedThread) {
    sendWsToAllStaff({ type: 'support:thread_updated', thread: updatedThread });
    sendWsToUser(Number(updatedThread.student_id), { type: 'support:thread_updated', thread: updatedThread });
  }

  res.json({ thread: updatedThread });
});

app.put('/api/staff/support/threads/:id/status', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  const thread = getSupportThreadById(threadId);
  if (!thread) {
    res.status(404).json({ error: 'Support thread not found' });
    return;
  }
  if (!canStaffAccessSupportThread(req.user!, thread)) {
    res.status(403).json({ error: 'Missing access to this support thread' });
    return;
  }
  const nextStatus = req.body?.status === 'resolved' ? 'resolved' : 'open';
  db.prepare('UPDATE support_threads SET status = ? WHERE id = ?').run(nextStatus, threadId);
  const updatedThread = getSupportThreadById(threadId);
  logStaffActivity(
    req.user!,
    nextStatus === 'resolved' ? 'resolve_support_thread' : 'reopen_support_thread',
    'support_thread',
    threadId,
    nextStatus === 'resolved'
      ? `إغلاق محادثة دعم الطالب: ${thread.student_name}`
      : `إعادة فتح محادثة دعم الطالب: ${thread.student_name}`,
    nextStatus === 'resolved'
      ? `Resolved support thread for ${thread.student_name}`
      : `Reopened support thread for ${thread.student_name}`
  );
  if (updatedThread) {
    broadcastSupportEvent(updatedThread, { type: 'support:thread_updated', thread: updatedThread });
  }
  res.json({ thread: updatedThread });
});

app.put('/api/admin/support/default-assignee', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'super_admin' && !req.user!.permissions.manage_supervisors && !req.user!.permissions.manage_settings) {
    res.status(403).json({ error: 'Only Admin or authorized manager can change default support responder' });
    return;
  }
  const rawAssignee = req.body?.assigned_supervisor_id;
  const applyToUnassigned = Boolean(req.body?.apply_to_unassigned);
  let savedId = '';
  let assigneeName = 'الإدارة وأي مشرف متاح';

  if (rawAssignee !== null && rawAssignee !== undefined && rawAssignee !== '') {
    const sup = db
      .prepare("SELECT id, full_name FROM users WHERE id = ? AND role IN ('super_admin', 'supervisor') AND is_blocked = 0 AND deleted_at IS NULL")
      .get(Number(rawAssignee)) as any;
    if (!sup) {
      res.status(404).json({ error: 'Selected supervisor not found' });
      return;
    }
    savedId = String(sup.id);
    assigneeName = sup.full_name;
  }

  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run('default_support_assignee_id', savedId);

  if (applyToUnassigned && savedId) {
    db.prepare('UPDATE support_threads SET assigned_supervisor_id = ? WHERE assigned_supervisor_id IS NULL').run(
      Number(savedId)
    );
  }

  logStaffActivity(
    req.user!,
    'set_default_support_responder',
    'settings',
    null,
    `تحديد المسؤول التلقائي عن الرد على دردشات الدعم: ${assigneeName}`,
    `Set default support responder to: ${savedId ? assigneeName : 'All authorized staff'}`
  );
  sendWsToAllStaff({ type: 'support:default_updated', default_support_assignee_id: savedId });
  res.json({ ok: true, default_support_assignee_id: savedId });
});

app.get('/api/admin/support/audit', requireStaff(), (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'super_admin' && !req.user!.permissions.manage_supervisors) {
    res.status(403).json({ error: 'Only Admin or supervisor managers can view full chat & task audit logs' });
    return;
  }
  const logs = db
    .prepare(
      `SELECT * FROM supervisor_activity_logs
       WHERE action_type IN (
         'student_support_message', 'support_reply', 'assign_support_thread',
         'resolve_support_thread', 'reopen_support_thread', 'set_default_support_responder',
         'staff_message', 'assign_task', 'update_task', 'complete_task', 'delete_task'
       )
       ORDER BY id DESC LIMIT 150`
    )
    .all();
  res.json({ logs });
});

app.delete('/api/admin/support/threads/:id', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  const thread = getSupportThreadById(threadId);
  if (!thread) {
    res.status(404).json({ error: 'Support thread not found' });
    return;
  }
  db.prepare('DELETE FROM support_threads WHERE id = ?').run(threadId);
  logStaffActivity(
    req.user!,
    'delete_support_thread',
    'support_thread',
    threadId,
    `حذف سجل دردشة الطالب: ${thread.student_name}`,
    `Deleted support chat thread for student: ${thread.student_name}`
  );
  sendWsToAllStaff({
    type: 'support:thread_deleted',
    threadId,
    studentId: Number(thread.student_id),
  });
  sendWsToUser(Number(thread.student_id), {
    type: 'support:thread_deleted',
    threadId,
    studentId: Number(thread.student_id),
  });
  res.json({ ok: true });
});

app.delete('/api/admin/support/threads', requireStaff('manage_supervisors'), (req: AuthenticatedRequest, res: Response) => {
  const affected = db.prepare('SELECT student_id FROM support_threads').all() as { student_id: number }[];
  const result = db.prepare('DELETE FROM support_threads').run();
  logStaffActivity(
    req.user!,
    'clear_all_support_threads',
    'support_thread',
    null,
    `حذف جميع سجلات دردشات دعم الطلاب (${Number(result.changes || 0)} محادثة)`,
    `Cleared all student support chat threads (${Number(result.changes || 0)})`
  );
  sendWsToAllStaff({ type: 'support:threads_cleared' });
  for (const row of affected) {
    sendWsToUser(Number(row.student_id), { type: 'support:threads_cleared' });
  }
  res.json({ ok: true, deleted: Number(result.changes || 0) });
});

app.delete('/api/admin/support/audit', requireStaff('manage_supervisors'), (_req: AuthenticatedRequest, res: Response) => {
  const result = db
    .prepare(
      `DELETE FROM supervisor_activity_logs
       WHERE action_type IN (
         'student_support_message', 'support_reply', 'assign_support_thread',
         'resolve_support_thread', 'reopen_support_thread', 'set_default_support_responder',
         'staff_message', 'assign_task', 'update_task', 'complete_task', 'delete_task',
         'delete_support_thread', 'clear_all_support_threads', 'clear_staff_chat'
       )`
    )
    .run();
  res.json({ ok: true, deleted: Number(result.changes || 0) });
});

// ========================
// STUDENT NOTIFICATIONS MESSAGING (ADMIN -> STUDENTS)
// ========================

app.get('/api/student/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'student') {
    res.status(403).json({ error: 'Student account required' });
    return;
  }
  const rows = db
    .prepare('SELECT * FROM student_notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50')
    .all(req.user!.id) as any[];
  const unreadCount = Number(
    (
      db
        .prepare('SELECT COUNT(*) as c FROM student_notifications WHERE user_id = ? AND is_read = 0')
        .get(req.user!.id) as { c: number } | undefined
    )?.c || 0
  );
  res.json({
    notifications: rows.map((r) => ({
      ...r,
      id: Number(r.id),
      user_id: Number(r.user_id),
      sender_id: r.sender_id !== null ? Number(r.sender_id) : null,
      is_read: Boolean(r.is_read),
    })),
    unreadCount,
  });
});

app.post('/api/student/notifications/mark-all-read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'student') {
    res.status(403).json({ error: 'Student account required' });
    return;
  }
  db.prepare('UPDATE student_notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(req.user!.id);
  res.json({ ok: true, unreadCount: 0 });
});

app.post('/api/student/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role !== 'student') {
    res.status(403).json({ error: 'Student account required' });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid notification ID' });
    return;
  }
  db.prepare('UPDATE student_notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  const unreadCount = Number(
    (
      db
        .prepare('SELECT COUNT(*) as c FROM student_notifications WHERE user_id = ? AND is_read = 0')
        .get(req.user!.id) as { c: number } | undefined
    )?.c || 0
  );
  res.json({ ok: true, unreadCount });
});

app.get('/api/admin/student-notifications', requireStaff('manage_students'), (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT
         batch_id,
         MAX(sender_name) as sender_name,
         MAX(target_scope) as target_scope,
         MAX(target_label_ar) as target_label_ar,
         MAX(target_label_en) as target_label_en,
         MAX(title) as title,
         MAX(body) as body,
         COUNT(*) as recipient_count,
         SUM(CASE WHEN is_read = 1 THEN 1 ELSE 0 END) as read_count,
         MAX(created_at) as created_at
       FROM student_notifications
       WHERE batch_id != ''
       GROUP BY batch_id
       ORDER BY MAX(id) DESC
       LIMIT 60`
    )
    .all() as any[];

  res.json({
    batches: rows.map((r) => ({
      ...r,
      recipient_count: Number(r.recipient_count || 0),
      read_count: Number(r.read_count || 0),
    })),
  });
});

app.post('/api/admin/student-notifications', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const { target_type, student_id, academic_year, course_id, title, body } = req.body || {};
  const scope = ['student', 'all', 'year', 'course'].includes(target_type) ? target_type : 'student';
  const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 140) : '';
  const cleanBody = typeof body === 'string' ? body.trim().slice(0, 2000) : '';

  if (!cleanTitle || !cleanBody) {
    res.status(400).json({ error: 'Notification title and message body are required' });
    return;
  }

  let recipientIds: number[] = [];
  let targetLabelAr = '';
  let targetLabelEn = '';

  if (scope === 'student') {
    const sid = Number(student_id);
    if (!Number.isFinite(sid) || sid <= 0) {
      res.status(400).json({ error: 'Please select a valid student' });
      return;
    }
    const stu = db
      .prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'student' AND deleted_at IS NULL")
      .get(sid) as { id: number; full_name: string } | undefined;
    if (!stu) {
      res.status(404).json({ error: 'Student not found' });
      return;
    }
    recipientIds = [Number(stu.id)];
    targetLabelAr = `الطالب: ${stu.full_name}`;
    targetLabelEn = `Student: ${stu.full_name}`;
  } else if (scope === 'year') {
    const yr = String(academic_year || '');
    if (!['1', '2', '3'].includes(yr)) {
      res.status(400).json({ error: 'Please select a valid academic year (1, 2, or 3)' });
      return;
    }
    const rows = db
      .prepare(
        "SELECT id FROM users WHERE role = 'student' AND deleted_at IS NULL AND approval_status = 'approved' AND academic_year = ?"
      )
      .all(yr) as { id: number }[];
    recipientIds = rows.map((r) => Number(r.id));
    targetLabelAr = `طلاب الصف ${yr}`;
    targetLabelEn = `Year ${yr} Students`;
  } else if (scope === 'course') {
    const cid = Number(course_id);
    if (!Number.isFinite(cid) || cid <= 0) {
      res.status(400).json({ error: 'Please select a valid course' });
      return;
    }
    const crs = db.prepare('SELECT id, title_ar, title_en FROM courses WHERE id = ?').get(cid) as
      | { id: number; title_ar: string; title_en: string }
      | undefined;
    if (!crs) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }
    const rows = db
      .prepare(
        `SELECT DISTINCT u.id
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         WHERE e.course_id = ? AND e.status = 'active' AND u.role = 'student' AND u.deleted_at IS NULL AND u.approval_status = 'approved'`
      )
      .all(cid) as { id: number }[];
    recipientIds = rows.map((r) => Number(r.id));
    targetLabelAr = `مشتركو: ${crs.title_ar}`;
    targetLabelEn = `Subscribers: ${crs.title_en}`;
  } else {
    const rows = db
      .prepare(
        "SELECT id FROM users WHERE role = 'student' AND deleted_at IS NULL AND approval_status = 'approved'"
      )
      .all() as { id: number }[];
    recipientIds = rows.map((r) => Number(r.id));
    targetLabelAr = 'جميع الطلاب';
    targetLabelEn = 'All Students';
  }

  if (recipientIds.length === 0) {
    res.status(400).json({ error: 'لا يوجد طلاب مطابقون لإرسال الإشعار إليهم حالياً' });
    return;
  }

  const batchId = crypto.randomUUID();
  const senderName = req.user!.full_name || 'الإدارة';
  const createdAt = new Date().toISOString();
  const insertedNotifications: Array<{ uid: number; notification: any }> = [];

  const insertStmt = db.prepare(
    `INSERT INTO student_notifications (
       user_id, sender_id, sender_name, batch_id, target_scope, target_label_ar, target_label_en, title, body, is_read, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  );

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const uid of recipientIds) {
      const result = insertStmt.run(
        uid,
        req.user!.id,
        senderName,
        batchId,
        scope,
        targetLabelAr,
        targetLabelEn,
        cleanTitle,
        cleanBody,
        createdAt
      );
      insertedNotifications.push({
        uid,
        notification: {
          id: Number(result.lastInsertRowid),
          user_id: uid,
          sender_id: req.user!.id,
          sender_name: senderName,
          batch_id: batchId,
          target_scope: scope,
          target_label_ar: targetLabelAr,
          target_label_en: targetLabelEn,
          title: cleanTitle,
          body: cleanBody,
          is_read: false,
          created_at: createdAt,
        },
      });
    }
    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    throw err;
  }

  logStaffActivity(
    req.user!,
    'send_student_notification',
    scope,
    scope === 'student' ? recipientIds[0] : scope === 'course' ? Number(course_id) : null,
    `إرسال إشعار (${cleanTitle}) إلى ${targetLabelAr} (${recipientIds.length} طالب)`,
    `Sent notification (${cleanTitle}) to ${targetLabelEn} (${recipientIds.length} students)`
  );

  for (const item of insertedNotifications) {
    sendWsToUser(item.uid, { type: 'student:notification', notification: item.notification });
  }

  res.status(201).json({ ok: true, batch_id: batchId, sent_count: recipientIds.length });
});

app.delete('/api/admin/student-notifications/:batchId', requireStaff('manage_students'), (req: AuthenticatedRequest, res: Response) => {
  const batchId = String(req.params.batchId || '').trim();
  if (!batchId) {
    res.status(400).json({ error: 'Invalid batch ID' });
    return;
  }
  const affectedRows = db
    .prepare('SELECT DISTINCT user_id FROM student_notifications WHERE batch_id = ?')
    .all(batchId) as { user_id: number }[];
  const result = db.prepare('DELETE FROM student_notifications WHERE batch_id = ?').run(batchId);
  if (Number(result.changes || 0) > 0) {
    logStaffActivity(
      req.user!,
      'delete_student_notification',
      'notification',
      null,
      'حذف رسالة إشعار مرسلة للطلاب',
      'Deleted sent student notification batch'
    );
    for (const row of affectedRows) {
      sendWsToUser(Number(row.user_id), { type: 'student:notifications_updated' });
    }
  }
  res.json({ ok: true, deleted: Number(result.changes || 0) });
});

// ========================
// DATA PRESERVATION: BACKUP, AUTO-SNAPSHOTS & RESTORE (Primary Super Admin Only)
// ========================

function requirePrimarySuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'super_admin' || !req.user.is_primary) {
    res.status(403).json({ error: 'Only the primary administrator can manage full backups and restores' });
    return;
  }
  next();
}

app.get('/api/admin/backup/status', requireAuth, requirePrimarySuperAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    stats: getDatabaseStats(),
    snapshots: listSnapshots(),
  });
});

app.post('/api/admin/backup/snapshot', requireAuth, requirePrimarySuperAdmin, (req: AuthenticatedRequest, res: Response) => {
  const snapshot = createAutoSnapshot('manual', true);
  logStaffActivity(
    req.user!,
    'create_backup_snapshot',
    'system',
    null,
    'إنشاء نقطة حفظ يدوية لبيانات المنصة',
    'Created manual platform data snapshot'
  );
  res.json({
    ok: true,
    snapshot,
    stats: getDatabaseStats(),
    snapshots: listSnapshots(),
  });
});

app.get('/api/admin/backup/export', requireAuth, requirePrimarySuperAdmin, (req: AuthenticatedRequest, res: Response) => {
  const filename = typeof req.query.filename === 'string' ? req.query.filename.trim() : '';
  if (filename) {
    const payload = readSnapshotPayload(filename);
    if (!payload) {
      res.status(404).json({ error: 'Snapshot not found' });
      return;
    }
    res.json(payload);
    return;
  }
  const payload = exportFullBackup('manual');
  res.json(payload);
});

app.post('/api/admin/backup/restore', requireAuth, requirePrimarySuperAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { filename, backup } = req.body || {};
    let payload: unknown = backup;
    if (typeof filename === 'string' && filename.trim()) {
      const snap = readSnapshotPayload(filename.trim());
      if (!snap) {
        res.status(404).json({ error: 'Requested snapshot file not found' });
        return;
      }
      payload = snap;
    }
    const result = restoreFullBackup(payload);
    logStaffActivity(
      req.user!,
      'restore_backup',
      'system',
      null,
      `استعادة نسخة احتياطية كاملة (${result.restored_tables} جدول)`,
      `Restored full platform backup (${result.restored_tables} tables)`
    );
    res.json({
      ok: true,
      restored_tables: result.restored_tables,
      stats: result.stats,
      snapshots: listSnapshots(),
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to restore backup' });
  }
});

// ========================
// VITE / STATIC + WEBSOCKET SERVER
// ========================

async function startServer() {
  const PORT = 3000;
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws: AuthedWebSocket, req) => {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.cp_session) {
      const user = getUserBySessionToken(cookies.cp_session);
      if (user) {
        ws.userId = user.id;
        ws.userRole = user.role;
        registerSocket(user.id, ws);
        ws.send(JSON.stringify({ type: 'ws:ready', userId: user.id }));
      }
    }

    const authTimeout = setTimeout(() => {
      if (!ws.userId && ws.readyState === WebSocket.OPEN) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 6000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'auth' && typeof msg.token === 'string') {
          const user = getUserBySessionToken(msg.token);
          if (user) {
            if (ws.userId && ws.userId !== user.id) {
              unregisterSocket(ws);
            }
            ws.userId = user.id;
            ws.userRole = user.role;
            registerSocket(user.id, ws);
            ws.send(JSON.stringify({ type: 'ws:ready', userId: user.id }));
          }
        } else if (msg?.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong' }));
        }
      } catch {
        // ignore invalid json frames
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      unregisterSocket(ws);
    });
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'));

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.on('upgrade', (request, socket, head) => {
    const pathname = (request.url || '').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Running on http://localhost:${PORT}`);
  });

  const gracefulFlush = () => {
    flushDatabaseWal('TRUNCATE');
    process.exit(0);
  };
  process.once('SIGTERM', gracefulFlush);
  process.once('SIGINT', gracefulFlush);
}

startServer();
