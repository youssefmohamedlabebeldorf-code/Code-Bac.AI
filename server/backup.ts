import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH, flushDatabaseWal } from './db.ts';

export const BACKUP_TABLES = [
  'settings',
  'users',
  'supervisor_passcodes',
  'tracks',
  'courses',
  'lessons',
  'lesson_exam_questions',
  'enrollments',
  'lesson_progress',
  'lesson_exam_submissions',
  'payments',
  'password_reset_requests',
  'certificates',
  'admin_notifications',
  'student_notifications',
  'supervisor_tasks',
  'staff_messages',
  'support_threads',
  'support_messages',
  'site_visits',
  'supervisor_activity_logs',
] as const;

export type BackupTableName = (typeof BACKUP_TABLES)[number];

export interface BackupStats {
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

export interface FullBackupPayload {
  format: 'codepack-backup-v1';
  exported_at: string;
  reason?: string;
  stats: BackupStats;
  tables: Record<string, Record<string, unknown>[]>;
}

export interface SnapshotSummary {
  filename: string;
  created_at: string;
  reason: string;
  size_bytes: number;
  stats: BackupStats;
}

export function getBackupDir(): string {
  const dir = path.resolve(path.dirname(DB_PATH), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSafeTableColumns(table: BackupTableName): string[] {
  const cols = db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[];
  return cols.map((c) => c.name);
}

export function getDatabaseStats(): BackupStats {
  const count = (sql: string) => {
    try {
      return Number((db.prepare(sql).get() as { c: number } | undefined)?.c || 0);
    } catch {
      return 0;
    }
  };
  const staffMsgCount = count('SELECT COUNT(*) as c FROM staff_messages');
  const supportMsgCount = count('SELECT COUNT(*) as c FROM support_messages');
  return {
    students: count("SELECT COUNT(*) as c FROM users WHERE role = 'student' AND deleted_at IS NULL"),
    staff: count("SELECT COUNT(*) as c FROM users WHERE role IN ('super_admin', 'supervisor')"),
    tracks: count('SELECT COUNT(*) as c FROM tracks'),
    courses: count('SELECT COUNT(*) as c FROM courses'),
    lessons: count('SELECT COUNT(*) as c FROM lessons'),
    enrollments: count("SELECT COUNT(*) as c FROM enrollments WHERE status = 'active'"),
    payments: count('SELECT COUNT(*) as c FROM payments'),
    certificates: count('SELECT COUNT(*) as c FROM certificates'),
    messages: staffMsgCount + supportMsgCount,
    visits: count('SELECT COUNT(*) as c FROM site_visits'),
  };
}

export function exportFullBackup(reason = 'manual'): FullBackupPayload {
  flushDatabaseWal('PASSIVE');
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const table of BACKUP_TABLES) {
    tables[table] = db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[];
  }
  return {
    format: 'codepack-backup-v1',
    exported_at: new Date().toISOString(),
    reason,
    stats: getDatabaseStats(),
    tables,
  };
}

function cleanupOldSnapshots(maxKeep = 12): void {
  const dir = getBackupDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^snapshot-[a-zA-Z0-9_-]+\.json$/.test(f))
    .map((name) => {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      return { name, full, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const stale of files.slice(maxKeep)) {
    try {
      fs.unlinkSync(stale.full);
    } catch {
      // ignore cleanup error
    }
  }
}

export function createAutoSnapshot(
  reason: 'startup' | 'manual' | 'pre-restore' | 'periodic' = 'startup',
  force = false
): SnapshotSummary | null {
  const dir = getBackupDir();
  const currentStats = getDatabaseStats();

  if (!force) {
    const existing = listSnapshots();
    const latest = existing[0];
    if (latest) {
      const ageMs = Date.now() - new Date(latest.created_at).getTime();
      const sameFingerprint = JSON.stringify(latest.stats) === JSON.stringify(currentStats);
      if (ageMs < 3 * 60 * 1000 && sameFingerprint) {
        return latest;
      }
    }
  }

  const payload = exportFullBackup(reason);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `snapshot-${stamp}-${safeReason}.json`;
  const targetPath = path.join(dir, filename);
  const tempPath = `${targetPath}.tmp`;

  fs.writeFileSync(tempPath, JSON.stringify(payload), 'utf8');
  fs.renameSync(tempPath, targetPath);
  const stat = fs.statSync(targetPath);

  cleanupOldSnapshots(12);

  return {
    filename,
    created_at: payload.exported_at,
    reason,
    size_bytes: stat.size,
    stats: payload.stats,
  };
}

export function listSnapshots(): SnapshotSummary[] {
  const dir = getBackupDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^snapshot-[a-zA-Z0-9_-]+\.json$/.test(f));

  const out: SnapshotSummary[] = [];
  for (const filename of files) {
    try {
      const fullPath = path.join(dir, filename);
      const stat = fs.statSync(fullPath);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Partial<FullBackupPayload>;
      if (parsed.format !== 'codepack-backup-v1' || !parsed.stats) continue;
      out.push({
        filename,
        created_at: parsed.exported_at || stat.mtime.toISOString(),
        reason: parsed.reason || 'auto',
        size_bytes: stat.size,
        stats: parsed.stats,
      });
    } catch {
      // skip corrupt snapshot
    }
  }

  return out.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export function readSnapshotPayload(filename: string): FullBackupPayload | null {
  if (!/^snapshot-[a-zA-Z0-9_-]+\.json$/.test(filename)) {
    return null;
  }
  const dir = getBackupDir();
  const resolved = path.resolve(dir, filename);
  if (!resolved.startsWith(dir + path.sep) || !fs.existsSync(resolved)) {
    return null;
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8')) as FullBackupPayload;
  if (!parsed || parsed.format !== 'codepack-backup-v1' || typeof parsed.tables !== 'object') {
    return null;
  }
  return parsed;
}

export function restoreFullBackup(rawPayload: unknown): { restored_tables: number; stats: BackupStats } {
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('ملف النسخة الاحتياطية غير صالح');
  }
  const payload = rawPayload as Partial<FullBackupPayload>;
  if (payload.format !== 'codepack-backup-v1' || !payload.tables || typeof payload.tables !== 'object') {
    throw new Error('صيغة النسخة الاحتياطية غير مدعومة (يجب أن تكون codepack-backup-v1)');
  }

  const usersArr = payload.tables.users;
  if (!Array.isArray(usersArr) || usersArr.length === 0) {
    throw new Error('النسخة الاحتياطية لا تحتوي على حسابات مستخدمين صالحة');
  }

  // Always preserve current database state in a pre-restore snapshot before mutating
  createAutoSnapshot('pre-restore', true);

  let restoredTables = 0;
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    // Clear tables in reverse dependency order
    for (let i = BACKUP_TABLES.length - 1; i >= 0; i--) {
      const table = BACKUP_TABLES[i];
      if (Array.isArray(payload.tables[table])) {
        db.prepare(`DELETE FROM "${table}"`).run();
      }
    }

    // Re-insert rows in topological order using strictly whitelisted table & column names
    for (const table of BACKUP_TABLES) {
      const rows = payload.tables[table];
      if (!Array.isArray(rows)) continue;
      const validCols = getSafeTableColumns(table);
      const validSet = new Set(validCols);

      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const rowKeys = Object.keys(row).filter((k) => validSet.has(k));
        if (rowKeys.length === 0) continue;

        const colsSql = rowKeys.map((k) => `"${k}"`).join(', ');
        const placeholdersSql = rowKeys.map(() => '?').join(', ');
        const values = rowKeys.map((k) => {
          const val = (row as Record<string, unknown>)[k];
          if (val === undefined) return null;
          if (typeof val === 'boolean') return val ? 1 : 0;
          return val as any;
        });

        db.prepare(`INSERT INTO "${table}" (${colsSql}) VALUES (${placeholdersSql})`).run(...values);
      }
      restoredTables++;
    }

    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('seed_initialized', '1')").run();
    // Prune any orphaned sessions whose users no longer exist after restore
    db.exec('DELETE FROM sessions WHERE user_id NOT IN (SELECT id FROM users)');

    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }

  flushDatabaseWal('TRUNCATE');

  return {
    restored_tables: restoredTables,
    stats: getDatabaseStats(),
  };
}
