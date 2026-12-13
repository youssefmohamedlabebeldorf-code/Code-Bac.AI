import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SupervisorPermissions } from '../src/types.ts';

function resolveDbPath(): string {
  if (process.env.DB_PATH?.trim()) {
    return path.resolve(process.env.DB_PATH.trim());
  }
  if (process.env.DATA_DIR?.trim()) {
    return path.resolve(process.env.DATA_DIR.trim(), 'codepack.db');
  }
  return path.resolve(process.cwd(), 'codepack.db');
}

export const DB_PATH = resolveDbPath();
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
export const db = new DatabaseSync(DB_PATH);

export function flushDatabaseWal(mode: 'PASSIVE' | 'TRUNCATE' = 'PASSIVE'): void {
  try {
    db.exec(`PRAGMA wal_checkpoint(${mode});`);
  } catch {
    // ignore checkpoint errors if DB is read-only or busy
  }
}

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('student', 'supervisor', 'super_admin')),
    is_primary INTEGER NOT NULL DEFAULT 0,
    is_blocked INTEGER NOT NULL DEFAULT 0,
    password_hash TEXT NOT NULL,
    password_cipher TEXT NOT NULL DEFAULT '',
    permission_tier TEXT NOT NULL DEFAULT 'limited',
    permissions_json TEXT NOT NULL DEFAULT '{}',
    birth_date TEXT,
    phone TEXT,
    guardian_phone TEXT,
    education_system TEXT,
    academic_year TEXT,
    last_active_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS supervisor_passcodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    label TEXT NOT NULL,
    permission_tier TEXT NOT NULL CHECK(permission_tier IN ('full', 'limited')),
    permissions_json TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    usage_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,
    description_ar TEXT NOT NULL,
    description_en TEXT NOT NULL,
    image_url TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track_id INTEGER,
    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,
    description_ar TEXT NOT NULL,
    description_en TEXT NOT NULL,
    instructor_name TEXT NOT NULL DEFAULT 'Code Pack Team',
    level TEXT NOT NULL DEFAULT 'beginner',
    language_tag TEXT NOT NULL DEFAULT 'javascript',
    is_free INTEGER NOT NULL DEFAULT 1,
    price REAL NOT NULL DEFAULT 0,
    pricing_mode TEXT NOT NULL DEFAULT 'free',
    discount_price REAL NOT NULL DEFAULT 0,
    promo_expires_at TEXT,
    after_expiry_mode TEXT NOT NULL DEFAULT 'paid',
    after_expiry_price REAL NOT NULL DEFAULT 0,
    has_certificate INTEGER NOT NULL DEFAULT 1,
    require_exam_pass INTEGER NOT NULL DEFAULT 0,
    min_exam_score_pct INTEGER NOT NULL DEFAULT 60,
    certificate_text_ar TEXT NOT NULL DEFAULT '',
    certificate_text_en TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    is_published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    order_index INTEGER NOT NULL DEFAULT 1,
    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,
    content_ar TEXT NOT NULL,
    content_en TEXT NOT NULL,
    video_url TEXT NOT NULL DEFAULT '',
    duration_minutes INTEGER NOT NULL DEFAULT 15,
    code_language TEXT NOT NULL DEFAULT 'javascript',
    starter_code TEXT NOT NULL DEFAULT '',
    solution_code TEXT NOT NULL DEFAULT '',
    is_free_preview INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS enrollments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    granted_by TEXT NOT NULL DEFAULT 'free_course',
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'revoked')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, course_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS lesson_progress (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    lesson_id INTEGER NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0,
    last_code TEXT,
    code_runs INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, lesson_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    method TEXT NOT NULL CHECK(method IN ('vodafone_cash', 'instapay')),
    sender_account TEXT NOT NULL DEFAULT '',
    screenshot_data TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    admin_note TEXT NOT NULL DEFAULT '',
    reviewed_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS password_reset_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('student', 'supervisor')),
    identifier TEXT NOT NULL,
    contact_phone TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'resolved', 'dismissed')),
    resolved_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS password_reset_otps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    code_cipher TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS supervisor_activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER NOT NULL,
    actor_username TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action_type TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id INTEGER,
    summary_ar TEXT NOT NULL,
    summary_en TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS certificates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    certificate_code TEXT UNIQUE NOT NULL,
    user_id INTEGER,
    course_id INTEGER,
    student_name TEXT NOT NULL,
    course_title_ar TEXT NOT NULL,
    course_title_en TEXT NOT NULL,
    instructor_name TEXT NOT NULL DEFAULT '',
    completion_date TEXT NOT NULL,
    issued_by TEXT NOT NULL DEFAULT 'system',
    heading_ar TEXT NOT NULL DEFAULT '',
    heading_en TEXT NOT NULL DEFAULT '',
    custom_text_ar TEXT NOT NULL DEFAULT '',
    custom_text_en TEXT NOT NULL DEFAULT '',
    exam_score_pct INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS lesson_exam_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL,
    order_index INTEGER NOT NULL DEFAULT 1,
    question_type TEXT NOT NULL CHECK(question_type IN ('mcq', 'essay')),
    prompt_ar TEXT NOT NULL,
    prompt_en TEXT NOT NULL DEFAULT '',
    options_json TEXT NOT NULL DEFAULT '[]',
    correct_option_index INTEGER NOT NULL DEFAULT 0,
    model_answer TEXT NOT NULL DEFAULT '',
    points INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS lesson_exam_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    answers_json TEXT NOT NULL DEFAULT '{}',
    mcq_score INTEGER NOT NULL DEFAULT 0,
    mcq_total INTEGER NOT NULL DEFAULT 0,
    essay_score INTEGER,
    essay_total INTEGER NOT NULL DEFAULT 0,
    admin_feedback TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted', 'graded')),
    submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
    graded_at TEXT,
    UNIQUE(lesson_id, user_id),
    FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// Ensure new columns exist on already-created SQLite files
const courseCols = db.prepare('PRAGMA table_info(courses)').all() as { name: string }[];
const colNames = new Set(courseCols.map((c) => c.name));
if (!colNames.has('pricing_mode')) {
  db.exec("ALTER TABLE courses ADD COLUMN pricing_mode TEXT NOT NULL DEFAULT 'free'");
  db.exec("UPDATE courses SET pricing_mode = CASE WHEN is_free = 1 THEN 'free' ELSE 'paid' END");
}
if (!colNames.has('discount_price')) {
  db.exec('ALTER TABLE courses ADD COLUMN discount_price REAL NOT NULL DEFAULT 0');
}
if (!colNames.has('promo_expires_at')) {
  db.exec('ALTER TABLE courses ADD COLUMN promo_expires_at TEXT');
}
if (!colNames.has('after_expiry_mode')) {
  db.exec("ALTER TABLE courses ADD COLUMN after_expiry_mode TEXT NOT NULL DEFAULT 'paid'");
}
if (!colNames.has('after_expiry_price')) {
  db.exec('ALTER TABLE courses ADD COLUMN after_expiry_price REAL NOT NULL DEFAULT 0');
}
if (!colNames.has('course_scope')) {
  db.exec("ALTER TABLE courses ADD COLUMN course_scope TEXT NOT NULL DEFAULT 'track'");
  db.exec("UPDATE courses SET course_scope = 'general' WHERE track_id IS NULL");
}
if (!colNames.has('target_year')) {
  db.exec("ALTER TABLE courses ADD COLUMN target_year TEXT NOT NULL DEFAULT 'all'");
}
if (!colNames.has('has_certificate')) {
  db.exec('ALTER TABLE courses ADD COLUMN has_certificate INTEGER NOT NULL DEFAULT 1');
}
if (!colNames.has('require_exam_pass')) {
  db.exec('ALTER TABLE courses ADD COLUMN require_exam_pass INTEGER NOT NULL DEFAULT 0');
}
if (!colNames.has('min_exam_score_pct')) {
  db.exec('ALTER TABLE courses ADD COLUMN min_exam_score_pct INTEGER NOT NULL DEFAULT 60');
}
if (!colNames.has('certificate_text_ar')) {
  db.exec("ALTER TABLE courses ADD COLUMN certificate_text_ar TEXT NOT NULL DEFAULT ''");
}
if (!colNames.has('certificate_text_en')) {
  db.exec("ALTER TABLE courses ADD COLUMN certificate_text_en TEXT NOT NULL DEFAULT ''");
}

const certCols = db.prepare('PRAGMA table_info(certificates)').all() as { name: string }[];
const certColNames = new Set(certCols.map((c) => c.name));
if (!certColNames.has('heading_ar')) {
  db.exec("ALTER TABLE certificates ADD COLUMN heading_ar TEXT NOT NULL DEFAULT ''");
}
if (!certColNames.has('heading_en')) {
  db.exec("ALTER TABLE certificates ADD COLUMN heading_en TEXT NOT NULL DEFAULT ''");
}
if (!certColNames.has('custom_text_ar')) {
  db.exec("ALTER TABLE certificates ADD COLUMN custom_text_ar TEXT NOT NULL DEFAULT ''");
}
if (!certColNames.has('custom_text_en')) {
  db.exec("ALTER TABLE certificates ADD COLUMN custom_text_en TEXT NOT NULL DEFAULT ''");
}
if (!certColNames.has('exam_score_pct')) {
  db.exec('ALTER TABLE certificates ADD COLUMN exam_score_pct INTEGER');
}

const lessonCols = db.prepare('PRAGMA table_info(lessons)').all() as { name: string }[];
const lessonColNames = new Set(lessonCols.map((c) => c.name));
if (!lessonColNames.has('require_previous')) {
  db.exec('ALTER TABLE lessons ADD COLUMN require_previous INTEGER NOT NULL DEFAULT 0');
}
if (!lessonColNames.has('unlock_after_days')) {
  db.exec('ALTER TABLE lessons ADD COLUMN unlock_after_days INTEGER NOT NULL DEFAULT 0');
}
if (!lessonColNames.has('attachment_name')) {
  db.exec("ALTER TABLE lessons ADD COLUMN attachment_name TEXT NOT NULL DEFAULT ''");
}
if (!lessonColNames.has('attachment_data')) {
  db.exec("ALTER TABLE lessons ADD COLUMN attachment_data TEXT NOT NULL DEFAULT ''");
}

const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
const userColNames = new Set(userCols.map((c) => c.name));
if (!userColNames.has('deleted_at')) {
  db.exec('ALTER TABLE users ADD COLUMN deleted_at TEXT');
}
if (!userColNames.has('purge_at')) {
  db.exec('ALTER TABLE users ADD COLUMN purge_at TEXT');
}
if (!userColNames.has('approval_status')) {
  db.exec("ALTER TABLE users ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'");
}
if (!userColNames.has('deletion_note')) {
  db.exec("ALTER TABLE users ADD COLUMN deletion_note TEXT NOT NULL DEFAULT ''");
}

db.exec(`
  CREATE TABLE IF NOT EXISTS admin_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL DEFAULT 'new_student',
    user_id INTEGER,
    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,
    body_ar TEXT NOT NULL DEFAULT '',
    body_en TEXT NOT NULL DEFAULT '',
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS supervisor_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    assigned_to INTEGER NOT NULL,
    assigned_by INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low', 'medium', 'high')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'completed')),
    due_date TEXT,
    supervisor_note TEXT NOT NULL DEFAULT '',
    completed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS staff_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    recipient_id INTEGER,
    message_type TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text', 'image', 'file', 'code')),
    body TEXT NOT NULL DEFAULT '',
    attachment_name TEXT NOT NULL DEFAULT '',
    attachment_data TEXT NOT NULL DEFAULT '',
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS support_threads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER UNIQUE NOT NULL,
    assigned_supervisor_id INTEGER,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved')),
    last_message_preview TEXT NOT NULL DEFAULT '',
    last_message_at TEXT NOT NULL DEFAULT (datetime('now')),
    unread_for_staff INTEGER NOT NULL DEFAULT 0,
    unread_for_student INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_supervisor_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS support_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    sender_role TEXT NOT NULL,
    message_type TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text', 'image', 'file', 'code')),
    body TEXT NOT NULL DEFAULT '',
    attachment_name TEXT NOT NULL DEFAULT '',
    attachment_data TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (thread_id) REFERENCES support_threads(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS site_visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    visitor_id TEXT NOT NULL,
    user_id INTEGER,
    country_code TEXT NOT NULL DEFAULT 'LOCAL',
    country_name_ar TEXT NOT NULL DEFAULT 'شبكة محلية',
    country_name_en TEXT NOT NULL DEFAULT 'Local / Preview',
    path TEXT NOT NULL DEFAULT '/',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS student_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    sender_id INTEGER,
    sender_name TEXT NOT NULL DEFAULT '',
    batch_id TEXT NOT NULL DEFAULT '',
    target_scope TEXT NOT NULL DEFAULT 'student',
    target_label_ar TEXT NOT NULL DEFAULT '',
    target_label_en TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_student_notifications_user ON student_notifications(user_id, is_read, id DESC);
  CREATE INDEX IF NOT EXISTS idx_student_notifications_batch ON student_notifications(batch_id);
`);

export function purgeExpiredDeletedAccounts(): number {
  const nowIso = new Date().toISOString();
  const expired = db
    .prepare(
      "SELECT id FROM users WHERE deleted_at IS NOT NULL AND purge_at IS NOT NULL AND purge_at <= ? AND is_primary = 0"
    )
    .all(nowIso) as { id: number }[];
  for (const row of expired) {
    db.prepare('DELETE FROM users WHERE id = ?').run(row.id);
  }
  return expired.length;
}

export function resolveCoursePricing(course: any): any {
  let mode: string = course.pricing_mode || (course.is_free ? 'free' : 'paid');
  let price = Number(course.price) || 0;
  let discountPrice = Number(course.discount_price) || 0;
  let promoExpiresAt: string | null = course.promo_expires_at || null;
  const afterMode: string = course.after_expiry_mode || 'paid';
  const afterPrice = Number(course.after_expiry_price) || price;

  if (promoExpiresAt) {
    const expTime = new Date(promoExpiresAt).getTime();
    if (!Number.isNaN(expTime) && expTime <= Date.now()) {
      // Scheduled promotion expired: transition automatically!
      mode = afterMode === 'free' ? 'free' : 'paid';
      price = mode === 'free' ? 0 : afterPrice;
      discountPrice = 0;
      promoExpiresAt = null;
      db.prepare(
        `UPDATE courses SET pricing_mode = ?, is_free = ?, price = ?, discount_price = 0, promo_expires_at = NULL WHERE id = ?`
      ).run(mode, mode === 'free' ? 1 : 0, price, course.id);
    }
  }

  let effectivePrice = price;
  let isFree = false;
  if (mode === 'free' || mode === 'gift') {
    effectivePrice = 0;
    isFree = true;
  } else if (mode === 'discount') {
    effectivePrice = Math.max(0, discountPrice);
    isFree = effectivePrice === 0;
  } else {
    effectivePrice = Math.max(0, price);
    isFree = effectivePrice === 0;
  }

  const resolvedScope = course.course_scope === 'general' || !course.track_id ? 'general' : 'track';
  const resolvedYear = ['1', '2', '3'].includes(String(course.target_year)) ? String(course.target_year) : 'all';
  const hasCertificate = course.has_certificate === undefined ? true : Boolean(course.has_certificate);
  const requireExamPass = Boolean(course.require_exam_pass);
  const minExamScorePct = Math.min(100, Math.max(0, Number(course.min_exam_score_pct ?? 60) || 0));

  return {
    ...course,
    course_scope: resolvedScope,
    target_year: resolvedScope === 'general' ? 'all' : resolvedYear,
    pricing_mode: mode,
    price,
    discount_price: discountPrice,
    promo_expires_at: promoExpiresAt,
    after_expiry_mode: afterMode,
    after_expiry_price: afterPrice,
    effective_price: effectivePrice,
    is_free: isFree,
    is_published: Boolean(course.is_published),
    has_certificate: hasCertificate,
    require_exam_pass: requireExamPass,
    min_exam_score_pct: minExamScorePct,
    certificate_text_ar: typeof course.certificate_text_ar === 'string' ? course.certificate_text_ar : '',
    certificate_text_en: typeof course.certificate_text_en === 'string' ? course.certificate_text_en : '',
  };
}

export const FULL_PERMISSIONS: SupervisorPermissions = {
  manage_courses: true,
  manage_students: true,
  view_passwords: true,
  manage_payments: true,
  manage_supervisors: true,
  manage_settings: true,
};

export const LIMITED_DEFAULT_PERMISSIONS: SupervisorPermissions = {
  manage_courses: true,
  manage_students: false,
  view_passwords: false,
  manage_payments: true,
  manage_supervisors: false,
  manage_settings: false,
};

export function getVaultKey(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  const row = db.prepare("SELECT value FROM settings WHERE key = 'vault_seed'").get() as { value: string } | undefined;
  let seed = row?.value;
  if (!seed) {
    seed = crypto.randomBytes(32).toString('hex');
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('vault_seed', ?)").run(seed);
    const saved = db.prepare("SELECT value FROM settings WHERE key = 'vault_seed'").get() as { value: string };
    seed = saved.value;
  }
  return crypto.createHash('sha256').update(seed).digest();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function encryptPasswordVault(plain: string): string {
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptPasswordVault(payload: string): string | null {
  try {
    if (!payload) return null;
    const parts = payload.split(':');
    if (parts.length !== 3) return null;
    const [ivHex, tagHex, encHex] = parts;
    const key = getVaultKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

export function parsePermissions(jsonStr: string | null | undefined, role: string): SupervisorPermissions {
  if (role === 'super_admin') {
    return { ...FULL_PERMISSIONS };
  }
  if (role !== 'supervisor') {
    return {
      manage_courses: false,
      manage_students: false,
      view_passwords: false,
      manage_payments: false,
      manage_supervisors: false,
      manage_settings: false,
    };
  }
  try {
    const parsed = JSON.parse(jsonStr || '{}');
    return {
      manage_courses: Boolean(parsed.manage_courses),
      manage_students: Boolean(parsed.manage_students),
      view_passwords: Boolean(parsed.view_passwords),
      manage_payments: Boolean(parsed.manage_payments),
      manage_supervisors: Boolean(parsed.manage_supervisors),
      manage_settings: Boolean(parsed.manage_settings),
    };
  } catch {
    return { ...LIMITED_DEFAULT_PERMISSIONS };
  }
}
