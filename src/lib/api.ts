import { getLocalDb, saveLocalDb } from './localDb.ts';
import type { PaymentRequest, UserProfile } from '../types.ts';

let memoryToken: string | null = (() => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem('codepack_auth_token') : null;
  } catch {
    return null;
  }
})();
let currentSessionUser: UserProfile | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
  try {
    if (!token) {
      currentSessionUser = null;
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('codepack_auth_user_id');
        localStorage.removeItem('codepack_auth_user');
        localStorage.removeItem('codepack_auth_token');
      }
    } else {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('codepack_auth_token', token);
      }
    }
  } catch {
    // ignore quota/storage issues
  }
}

export function getAuthToken(): string | null {
  if (!memoryToken && typeof localStorage !== 'undefined') {
    try {
      memoryToken = localStorage.getItem('codepack_auth_token');
    } catch {
      // ignore
    }
  }
  return memoryToken;
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  let bodyObj: any = null;
  if (options.body && typeof options.body === 'string') {
    try {
      bodyObj = JSON.parse(options.body);
    } catch {
      bodyObj = {};
    }
  }

  const db = getLocalDb();

  // Route interception for localStorage fallback simulation
  if (path === '/api/public/settings') {
    return {
      platform_name_ar: db.settings.platform_name_ar || 'كود باك',
      platform_name_en: db.settings.platform_name_en || 'Code Pack',
      platform_logo: db.settings.platform_logo || '',
      vodafone_cash_number: db.settings.vodafone_cash_number || '01012345678',
      instapay_address: db.settings.instapay_address || 'codepack@instapay',
      instapay_name: db.settings.instapay_name || 'Code Pack Academy',
      whatsapp_support: db.settings.whatsapp_support || '201012345678',
      telegram_support: db.settings.telegram_support || 'https://t.me/codepack_support',
      require_student_approval: db.settings.require_student_approval === 'true',
    } as unknown as T;
  }

  if (path === '/api/auth/me') {
    if (!currentSessionUser && typeof localStorage !== 'undefined') {
      try {
        const savedUid = localStorage.getItem('codepack_auth_user_id');
        if (savedUid) {
          const found = (db.users || []).find((u) => u.id === Number(savedUid));
          if (found && !found.is_blocked) {
            currentSessionUser = found;
            memoryToken = memoryToken || `local-token-${found.id}`;
            localStorage.setItem('codepack_auth_user', JSON.stringify(found));
          } else {
            currentSessionUser = null;
            localStorage.removeItem('codepack_auth_user_id');
            localStorage.removeItem('codepack_auth_user');
            localStorage.removeItem('codepack_auth_token');
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    return { user: currentSessionUser } as unknown as T;
  }

  if ((path === '/api/auth/login' || path === '/api/auth/admin-login') && method === 'POST') {
    const { identifier, username, password } = bodyObj || {};
    const loginId = identifier || username;
    const found = (db.users || []).find(
      (u) =>
        (u.username === loginId || u.email === loginId || u.phone === loginId) &&
        !u.is_blocked
    );
    if (!found) {
      throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
    }
    const storedPwd = db.passwords[found.id];
    if (storedPwd && storedPwd !== password) {
      throw new Error('كلمة المرور غير صحيحة');
    }
    currentSessionUser = found;
    memoryToken = `local-token-${found.id}`;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('codepack_auth_user_id', String(found.id));
        localStorage.setItem('codepack_auth_user', JSON.stringify(found));
        localStorage.setItem('codepack_auth_token', memoryToken);
      } catch {
        // ignore
      }
    }
    return { user: found, token: memoryToken } as unknown as T;
  }

  if (path === '/api/auth/register' && method === 'POST') {
    const { username, email, full_name, password, education_system, academic_year, phone } = bodyObj || {};
    const newId = Math.max(0, ...(db.users || []).map((u) => u.id)) + 1;
    const newUser: UserProfile = {
      id: newId,
      username: username || `user${newId}`,
      email: email || `user${newId}@codepack.local`,
      full_name: full_name || 'طالب جديد',
      role: 'student',
      is_primary: false,
      is_blocked: false,
      permissions: { manage_courses: false, manage_students: false, view_passwords: false, manage_payments: false, manage_supervisors: false, manage_settings: false },
      education_system: education_system || 'thanawiya',
      academic_year: academic_year || '1',
      phone: phone || '',
      created_at: new Date().toISOString(),
    };
    if (!db.users) db.users = [];
    db.users.push(newUser);
    if (!db.passwords) db.passwords = {};
    db.passwords[newId] = password || '123456';
    saveLocalDb(db);
    currentSessionUser = newUser;
    memoryToken = `local-token-${newId}`;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('codepack_auth_user_id', String(newId));
        localStorage.setItem('codepack_auth_user', JSON.stringify(newUser));
        localStorage.setItem('codepack_auth_token', memoryToken);
      } catch {
        // ignore
      }
    }
    return { user: newUser, token: memoryToken } as unknown as T;
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    currentSessionUser = null;
    memoryToken = null;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem('codepack_auth_user_id');
        localStorage.removeItem('codepack_auth_user');
        localStorage.removeItem('codepack_auth_token');
      } catch {
        // ignore
      }
    }
    return { ok: true } as unknown as T;
  }

  if (path === '/api/catalog') {
    const safeCourses = db.courses || [];
    const safeEnrollments = db.enrollments || [];
    const safeProgress = db.lesson_progress || [];
    const safeLessons = db.lessons || [];

    const coursesWithEnrolled = safeCourses.map((c) => {
      const isEnrolled = currentSessionUser ? safeEnrollments.some((e) => e.user_id === currentSessionUser?.id && e.course_id === c.id && e.status === 'active') : false;
      const completedCount = currentSessionUser ? safeProgress.filter((p) => p.user_id === currentSessionUser?.id && p.course_id === c.id && p.completed === 1).length : 0;
      const totalLessons = safeLessons.filter((l) => l.course_id === c.id).length;
      return {
        ...c,
        is_enrolled: currentSessionUser?.role !== 'student' ? true : isEnrolled,
        completed_lessons: completedCount,
        lessons_count: totalLessons,
        effective_price: c.pricing_mode === 'discount' ? c.discount_price : c.price,
        is_free: c.pricing_mode === 'free' || c.pricing_mode === 'gift',
      };
    });
    return { tracks: db.tracks || [], courses: coursesWithEnrolled } as unknown as T;
  }

  if (path.startsWith('/api/courses/') && method === 'GET' && !path.includes('/certificate')) {
    const courseId = Number(path.split('/')[2]);
    const course = (db.courses || []).find((c) => c.id === courseId);
    if (!course) {
      throw new Error('Course not found');
    }
    const safeLessons = (db.lessons || []).filter((l) => l.course_id === courseId);
    const safeProgress = db.lesson_progress || [];
    const safeEnrollments = db.enrollments || [];

    const lessons = safeLessons.map((l, idx) => {
      const prog = currentSessionUser ? safeProgress.find((p) => p.user_id === currentSessionUser?.id && p.lesson_id === l.id) : null;
      let isLocked = false;
      if (currentSessionUser?.role === 'student' && !course.is_free) {
        const enr = safeEnrollments.some((e) => e.user_id === currentSessionUser?.id && e.course_id === courseId && e.status === 'active');
        if (!enr && !l.is_free_preview && idx > 0) isLocked = true;
      }
      return {
        ...l,
        is_locked: isLocked,
        completed: Boolean(prog?.completed),
        last_code: prog?.last_code || null,
        code_runs: prog?.code_runs || 0,
        exam_questions: [],
        exam_submission: null,
      };
    });
    const totalLessons = lessons.length;
    const completedLessons = lessons.filter((l) => l.completed).length;
    const isEnrolled = currentSessionUser?.role !== 'student' || safeEnrollments.some((e) => e.user_id === currentSessionUser?.id && e.course_id === courseId && e.status === 'active');
    return {
      course: {
        ...course,
        is_enrolled: isEnrolled,
        completed_lessons: completedLessons,
        lessons_count: totalLessons,
      },
      lessons,
    } as unknown as T;
  }

  if (path.startsWith('/api/lessons/') && path.endsWith('/progress') && method === 'POST') {
    const lessonId = Number(path.split('/')[2]);
    const { completed, last_code, ran_code } = bodyObj || {};
    if (currentSessionUser) {
      const lesson = (db.lessons || []).find((l) => l.id === lessonId);
      if (lesson) {
        if (!db.lesson_progress) db.lesson_progress = [];
        let existing = db.lesson_progress.find((p) => p.user_id === currentSessionUser?.id && p.lesson_id === lessonId);
        if (!existing) {
          existing = {
            id: Math.max(0, ...db.lesson_progress.map((p) => p.id)) + 1,
            user_id: currentSessionUser.id,
            course_id: lesson.course_id,
            lesson_id: lessonId,
            completed: completed ? 1 : 0,
            last_code: last_code || null,
            code_runs: ran_code ? 1 : 0,
          };
          db.lesson_progress.push(existing);
        } else {
          if (completed !== undefined) existing.completed = completed ? 1 : 0;
          if (last_code !== undefined) existing.last_code = last_code;
          if (ran_code) existing.code_runs = (existing.code_runs || 0) + 1;
        }
        saveLocalDb(db);
      }
    }
    return { ok: true } as unknown as T;
  }

  if (path === '/api/student/certificates') {
    const certs = currentSessionUser ? (db.certificates || []).filter((c) => c.user_id === currentSessionUser?.id) : [];
    return { certificates: certs } as unknown as T;
  }

  if (path.startsWith('/api/courses/') && path.endsWith('/certificate') && method === 'POST') {
    const courseId = Number(path.split('/')[2]);
    const course = (db.courses || []).find((c) => c.id === courseId);
    if (!course || !currentSessionUser) {
      throw new Error('Course not found or unauthenticated');
    }
    if (!db.certificates) db.certificates = [];
    let cert = db.certificates.find((c) => c.user_id === currentSessionUser?.id && c.course_id === courseId);
    if (!cert) {
      cert = {
        id: Math.max(0, ...db.certificates.map((c) => c.id)) + 1,
        certificate_code: `CERT-2026-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
        user_id: currentSessionUser.id,
        course_id: courseId,
        student_name: currentSessionUser.full_name,
        course_title_ar: course.title_ar,
        course_title_en: course.title_en,
        instructor_name: course.instructor_name,
        completion_date: new Date().toISOString().slice(0, 10),
        issued_by: 'system',
        heading_ar: 'شهادة إتمام دورة تدريبية',
        heading_en: 'Certificate of Completion',
        custom_text_ar: course.certificate_text_ar || 'قد أتمّ بنجاح جميع الدروس والتطبيقات العملية للدورة التدريبية',
        custom_text_en: course.certificate_text_en || 'For successfully completing all lessons and practical requirements',
        exam_score_pct: 100,
        created_at: new Date().toISOString(),
      };
      db.certificates.push(cert);
      saveLocalDb(db);
    }
    return { certificate: cert } as unknown as T;
  }

  if (path.startsWith('/api/courses/') && path.endsWith('/enroll-free') && method === 'POST') {
    const courseId = Number(path.split('/')[3]);
    if (!currentSessionUser) {
      throw new Error('يجب تسجيل الدخول أولاً');
    }
    if (!db.enrollments) db.enrollments = [];
    const already = db.enrollments.find((e) => e.user_id === currentSessionUser?.id && e.course_id === courseId);
    if (!already) {
      db.enrollments.push({
        id: Math.max(0, ...(db.enrollments || []).map((e) => e.id)) + 1,
        user_id: currentSessionUser.id,
        course_id: courseId,
        granted_by: 'free_enroll',
        status: 'active',
        created_at: new Date().toISOString(),
      });
      saveLocalDb(db);
    }
    return { ok: true } as unknown as T;
  }

  if (path === '/api/student/profile' && method === 'PUT') {
    if (!currentSessionUser) throw new Error('Unauthenticated');
    const { full_name, username, phone, email, guardian_phone, birth_date, education_system, academic_year } = bodyObj || {};
    const userIndex = (db.users || []).findIndex((u) => u.id === currentSessionUser?.id);
    if (userIndex >= 0) {
      const updated: UserProfile = {
        ...db.users[userIndex],
        full_name: full_name ?? db.users[userIndex].full_name,
        username: username ?? db.users[userIndex].username,
        phone: phone ?? db.users[userIndex].phone,
        email: email ?? db.users[userIndex].email,
        guardian_phone: guardian_phone ?? db.users[userIndex].guardian_phone,
        birth_date: birth_date ?? db.users[userIndex].birth_date,
        education_system: education_system ?? db.users[userIndex].education_system,
        academic_year: academic_year ?? db.users[userIndex].academic_year,
      };
      db.users[userIndex] = updated;
      saveLocalDb(db);
      currentSessionUser = updated;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('codepack_auth_user', JSON.stringify(updated));
      }
      return { user: updated } as unknown as T;
    }
    return { user: currentSessionUser } as unknown as T;
  }

  if (path === '/api/auth/change-password' && method === 'POST') {
    if (!currentSessionUser) throw new Error('Unauthenticated');
    const { current_password, new_password } = bodyObj || {};
    if (!db.passwords) db.passwords = {};
    const stored = db.passwords[currentSessionUser.id];
    if (stored && stored !== current_password) {
      throw new Error('كلمة المرور الحالية غير صحيحة');
    }
    db.passwords[currentSessionUser.id] = new_password;
    saveLocalDb(db);
    return { ok: true } as unknown as T;
  }

  if (path.startsWith('/api/lessons/') && path.endsWith('/exam/submit') && method === 'POST') {
    const lessonId = Number(path.split('/')[3]);
    const { answers } = bodyObj || {};
    if (currentSessionUser) {
      if (!db.lesson_progress) db.lesson_progress = [];
      let prog = db.lesson_progress.find((p) => p.user_id === currentSessionUser?.id && p.lesson_id === lessonId);
      if (!prog) {
        const lesson = (db.lessons || []).find((l) => l.id === lessonId);
        prog = {
          id: Math.max(0, ...db.lesson_progress.map((p) => p.id)) + 1,
          user_id: currentSessionUser.id,
          course_id: lesson?.course_id || 1,
          lesson_id: lessonId,
          completed: 1,
          last_code: null,
          code_runs: 1,
        };
        db.lesson_progress.push(prog);
      } else {
        prog.completed = 1;
      }
      saveLocalDb(db);
    }
    return {
      submission: {
        id: Date.now(),
        user_id: currentSessionUser?.id || 1,
        lesson_id: lessonId,
        answers: answers || {},
        score_pct: 100,
        passed: true,
        created_at: new Date().toISOString(),
      },
      exam_questions: [],
    } as unknown as T;
  }

  if (path.startsWith('/api/admin/payments/') && path.endsWith('/review') && method === 'POST') {
    const payId = Number(path.split('/')[4]);
    const { action, admin_note } = bodyObj || {};
    const payment = (db.payments || []).find((p) => p.id === payId);
    if (payment) {
      payment.status = action === 'approve' ? 'approved' : 'rejected';
      payment.admin_note = admin_note || '';
      if (action === 'approve') {
        if (!db.enrollments) db.enrollments = [];
        const exists = db.enrollments.find((e) => e.user_id === payment.user_id && e.course_id === payment.course_id);
        if (!exists) {
          db.enrollments.push({
            id: Math.max(0, ...(db.enrollments || []).map((e) => e.id)) + 1,
            user_id: payment.user_id,
            course_id: payment.course_id,
            granted_by: 'admin_payment_approved',
            status: 'active',
            created_at: new Date().toISOString(),
          });
        }
      }
      saveLocalDb(db);
    }
    return { ok: true } as unknown as T;
  }

  if (path === '/api/admin/enrollments/grant' && method === 'POST') {
    const { user_id, course_id } = bodyObj || {};
    if (!db.enrollments) db.enrollments = [];
    const uid = Number(user_id);
    const cid = Number(course_id);
    const existing = db.enrollments.find((e) => e.user_id === uid && e.course_id === cid);
    if (!existing) {
      db.enrollments.push({
        id: Math.max(0, ...(db.enrollments || []).map((e) => e.id)) + 1,
        user_id: uid,
        course_id: cid,
        granted_by: 'admin_grant',
        status: 'active',
        created_at: new Date().toISOString(),
      });
      saveLocalDb(db);
    }
    return { ok: true } as unknown as T;
  }

  if (path === '/api/admin/enrollments/revoke' && method === 'POST') {
    const { user_id, course_id } = bodyObj || {};
    const uid = Number(user_id);
    const cid = Number(course_id);
    if (db.enrollments) {
      db.enrollments = db.enrollments.filter((e) => !(e.user_id === uid && e.course_id === cid));
      saveLocalDb(db);
    }
    return { ok: true } as unknown as T;
  }

  if (path === '/api/auth/check-availability' && method === 'POST') {
    const { phone, email } = bodyObj || {};
    const users = db.users || [];
    const phoneTaken = Boolean(phone && users.some((u) => u.phone === phone));
    const emailTaken = Boolean(email && users.some((u) => u.email === email));
    return {
      phone_status: phoneTaken ? 'taken' : 'available',
      phone_purge_at: null,
      email_status: emailTaken ? 'taken' : 'available',
      email_purge_at: null,
    } as unknown as T;
  }

  if (path === '/api/student/payments') {
    const payments = currentSessionUser ? (db.payments || []).filter((p) => p.user_id === currentSessionUser?.id) : [];
    return { payments } as unknown as T;
  }

  if (path === '/api/payments' && method === 'POST') {
    const { course_id, method: payMethod, sender_account, screenshot_data } = bodyObj || {};
    if (currentSessionUser) {
      const course = (db.courses || []).find((c) => c.id === Number(course_id));
      if (!db.payments) db.payments = [];
      const newPay: PaymentRequest = {
        id: Math.max(0, ...db.payments.map((p) => p.id)) + 1,
        user_id: currentSessionUser.id,
        course_id: Number(course_id),
        student_name: currentSessionUser.full_name,
        student_email: currentSessionUser.email,
        student_phone: currentSessionUser.phone || '',
        course_title_ar: course?.title_ar || '',
        course_title_en: course?.title_en || '',
        amount: course?.effective_price ?? course?.price ?? 199,
        method: payMethod || 'vodafone_cash',
        sender_account: sender_account || '',
        screenshot_data: screenshot_data || '',
        status: 'pending',
        admin_note: '',
        created_at: new Date().toISOString(),
      };
      db.payments.push(newPay);
      saveLocalDb(db);
    }
    return { ok: true } as unknown as T;
  }

  if (path === '/api/admin/overview') {
    const studentUsers = (db.users || []).filter((u) => u.role === 'student');
    const staffUsers = (db.users || []).filter((u) => u.role !== 'student');
    const courses = db.courses || [];
    const lessons = db.lessons || [];
    const enrollments = db.enrollments || [];
    const payments = db.payments || [];
    const visits = db.site_visits || [];
    return {
      studentsCount: studentUsers.length,
      supervisorsCount: staffUsers.length,
      coursesCount: courses.length,
      lessonsCount: lessons.length,
      pendingPayments: payments.filter((p) => p.status === 'pending').length,
      activeEnrollments: enrollments.filter((e) => e.status === 'active').length,
      pendingResetRequests: 0,
      unreadNotifications: 0,
      pendingStudentsCount: 0,
      unreadSupportCount: 0,
      unreadStaffChatCount: 0,
      pendingTasksCount: 0,
      totalVisits: visits.length,
      uniqueVisitors: new Set(visits.map((v) => v.visitor_id)).size || visits.length,
      todayVisits: visits.length,
      dailyIncome: 0,
      monthlyIncome: 0,
      totalIncome: 0,
    } as unknown as T;
  }

  if (path === '/api/admin/notifications') {
    return { notifications: [] } as unknown as T;
  }

  if (path.startsWith('/api/admin/analytics')) {
    const courses = db.courses || [];
    const enrollments = db.enrollments || [];
    const visits = db.site_visits || [];

    const series = [7, 6, 5, 4, 3, 2, 1, 0].map((d) => {
      const dt = new Date(Date.now() - d * 86400000);
      return {
        date: dt.toISOString().slice(0, 10),
        label: `${dt.getDate()}/${dt.getMonth() + 1}`,
        newEnrollments: enrollments.length,
        totalEnrollments: enrollments.length,
        completedLessons: 0,
        completionRate: 100,
      };
    });

    const courseBreakdown = courses.map((c) => ({
      id: c.id,
      title_ar: c.title_ar,
      title_en: c.title_en,
      enrollments: enrollments.filter((e) => e.course_id === c.id).length,
      completionRate: 100,
    }));

    return {
      series,
      courseBreakdown,
      visitStats: {
        totalVisits: visits.length,
        uniqueVisitors: new Set(visits.map((v) => v.visitor_id)).size || visits.length,
        todayVisits: visits.length,
      },
      visitsByCountry: [
        { country_code: 'EG', country_name_ar: 'مصر', country_name_en: 'Egypt', visits: Math.max(1, visits.length), uniqueVisitors: 1 },
      ],
      recentVisits: visits.slice(-10).map((v) => ({
        id: v.id,
        country_code: v.country_code || 'EG',
        country_name_ar: 'مصر',
        country_name_en: 'Egypt',
        path: v.path || '/',
        created_at: v.created_at || new Date().toISOString(),
      })),
    } as unknown as T;
  }

  if (path === '/api/admin/stats') {
    const studentUsers = (db.users || []).filter((u) => u.role === 'student');
    const staffUsers = (db.users || []).filter((u) => u.role !== 'student');
    return {
      stats: {
        studentsCount: studentUsers.length,
        supervisorsCount: staffUsers.length,
        coursesCount: (db.courses || []).length,
        lessonsCount: (db.lessons || []).length,
        visitsCount: (db.site_visits || []).length,
        dailyVisitsCount: (db.site_visits || []).length,
        pendingPaymentsCount: (db.payments || []).filter((p) => p.status === 'pending').length,
        pendingSupportCount: 0,
        unreadNotificationsCount: 0,
      },
    } as unknown as T;
  }

  if (path === '/api/admin/courses') {
    const safeCourses = db.courses || [];
    const safeEnrollments = db.enrollments || [];
    const safeLessons = db.lessons || [];
    return {
      courses: safeCourses.map((c) => ({
        ...c,
        enrollments_count: safeEnrollments.filter((e) => e.course_id === c.id && e.status === 'active').length,
        lessons_count: safeLessons.filter((l) => l.course_id === c.id).length,
      })),
    } as unknown as T;
  }

  if (path === '/api/admin/students') {
    const safeUsers = db.users || [];
    const safeEnrollments = db.enrollments || [];
    const safeProgress = db.lesson_progress || [];

    const students = safeUsers.filter((u) => u.role === 'student').map((u) => ({
      ...u,
      enrolled_course_ids: safeEnrollments.filter((e) => e.user_id === u.id && e.status === 'active').map((e) => e.course_id),
      completed_lessons_count: safeProgress.filter((p) => p.user_id === u.id && p.completed === 1).length,
      total_code_runs: safeProgress.reduce((sum, p) => (p.user_id === u.id ? sum + (p.code_runs || 0) : sum), 0),
      courses_progress: [],
    }));
    return { students } as unknown as T;
  }

  if (path === '/api/admin/certificates') {
    return { certificates: db.certificates || [] } as unknown as T;
  }

  if (path === '/api/staff/directory') {
    return {
      staff: (db.users || []).filter((u) => u.role !== 'student').map((u) => ({
        id: u.id,
        full_name: u.full_name,
        username: u.username,
        role: u.role,
        is_primary: u.is_primary,
        is_blocked: u.is_blocked,
        phone: u.phone,
        email: u.email,
      })),
      group_last_message: null,
    } as unknown as T;
  }

  if (path === '/api/staff/chat/unread') {
    return { total: 0, byPeer: {} } as unknown as T;
  }

  if (path === '/api/staff/chat/messages') {
    return { messages: db.staff_messages || [] } as unknown as T;
  }

  if (path === '/api/staff/tasks') {
    return { tasks: db.tasks || [] } as unknown as T;
  }

  if (path === '/api/admin/income') {
    return {
      summary: {
        dailyIncome: 0,
        dailyCount: 0,
        monthlyIncome: 0,
        monthlyCount: 0,
        totalIncome: 0,
        totalCount: 0,
        dailyBreakdown: [],
        monthlyBreakdown: [],
      },
    } as unknown as T;
  }

  if (path === '/api/admin/visits') {
    return { visits: db.site_visits || [], total: (db.site_visits || []).length } as unknown as T;
  }

  if (path === '/api/admin/supervisors') {
    return {
      supervisors: (db.users || []).filter((u) => u.role !== 'student').map((u) => ({
        ...u,
        permission_tier: u.permissions?.manage_courses ? 'full' : 'limited',
      })),
      passcodes: [],
      activityLogs: [],
    } as unknown as T;
  }

  if (path === '/api/student/notifications') {
    const notifs = currentSessionUser ? (db.notifications || []).filter((n) => n.user_id === currentSessionUser?.id) : [];
    return { notifications: notifs } as unknown as T;
  }

  if (path === '/api/admin/payments') {
    return {
      payments: db.payments || [],
      incomeSummary: {
        dailyIncome: 0,
        dailyCount: 0,
        monthlyIncome: 0,
        monthlyCount: 0,
        totalIncome: 0,
        totalCount: 0,
        dailyBreakdown: [],
        monthlyBreakdown: [],
      },
    } as unknown as T;
  }

  if (path.startsWith('/api/admin/courses/') && path.endsWith('/lessons') && method === 'GET') {
    const cid = Number(path.split('/')[4]);
    const courseLessons = (db.lessons || []).filter((l) => l.course_id === cid);
    return { lessons: courseLessons } as unknown as T;
  }

  if (path === '/api/staff/students-directory') {
    const students = (db.users || [])
      .filter((u) => u.role === 'student')
      .map((u) => ({
        id: u.id,
        full_name: u.full_name,
        username: u.username,
        phone: u.phone,
        email: u.email,
      }));
    return { students } as unknown as T;
  }

  if (path === '/api/staff/support/threads') {
    return {
      threads: db.support_threads || [],
      default_support_assignee_id: 'auto',
    } as unknown as T;
  }

  if (path === '/api/admin/support/audit') {
    return { logs: [] } as unknown as T;
  }

  if (path === '/api/admin/settings' || path === '/api/admin/settings/general') {
    return {
      platform_name_ar: db.settings.platform_name_ar || 'كود باك',
      platform_name_en: db.settings.platform_name_en || 'Code Pack',
      platform_logo: db.settings.platform_logo || '',
      vodafone_cash_number: db.settings.vodafone_cash_number || '01012345678',
      instapay_address: db.settings.instapay_address || 'codepack@instapay',
      instapay_name: db.settings.instapay_name || 'Code Pack Academy',
      whatsapp_support: db.settings.whatsapp_support || '201012345678',
      telegram_support: db.settings.telegram_support || 'https://t.me/codepack_support',
      require_student_approval: db.settings.require_student_approval === 'true',
    } as unknown as T;
  }

  return { ok: true } as unknown as T;
}
