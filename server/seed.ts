import {
  db,
  hashPassword,
  encryptPasswordVault,
  FULL_PERMISSIONS,
  LIMITED_DEFAULT_PERMISSIONS,
} from './db.ts';

export function seedDatabase(): void {
  // Default payment & platform settings (only fills missing keys)
  const defaultSettings: [string, string][] = [
    ['vodafone_cash_number', '01012345678'],
    ['instapay_address', 'codepack@instapay'],
    ['instapay_name', 'Code Pack Academy'],
    ['whatsapp_support', '201012345678'],
    ['telegram_support', 'https://t.me/codepack_support'],
  ];
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of defaultSettings) {
    insertSetting.run(k, v);
  }

  // Always ensure at least one primary super_admin exists (checks role/is_primary so renaming admin username never creates a duplicate)
  const existingAdmin = db
    .prepare("SELECT id FROM users WHERE is_primary = 1 OR role = 'super_admin' LIMIT 1")
    .get();
  if (!existingAdmin) {
    db.prepare(`
      INSERT INTO users (
        username, email, full_name, role, is_primary, is_blocked,
        password_hash, password_cipher, permission_tier, permissions_json
      ) VALUES (?, ?, ?, 'super_admin', 1, 0, ?, ?, 'full', ?)
    `).run(
      'admin',
      'admin@codepack.edu',
      'المشرف العام الأساسي (Primary Admin)',
      hashPassword('admin123'),
      encryptPasswordVault('admin123'),
      JSON.stringify(FULL_PERMISSIONS)
    );
  }

  // Check if initial demo content has already been seeded once; if users/tracks already existed previously, mark initialized and never re-seed deleted demo items
  const seedFlag = db.prepare("SELECT value FROM settings WHERE key = 'seed_initialized'").get() as { value: string } | undefined;
  if (seedFlag?.value === '1') {
    return;
  }

  const totalUsersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const tracksCountExisting = (db.prepare('SELECT COUNT(*) as c FROM tracks').get() as { c: number }).c;
  if (totalUsersCount > 1 || tracksCountExisting > 0) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('seed_initialized', '1')").run();
    return;
  }

  // Pre-seeded Demo Student so evaluators/visitors can sign in immediately or register fresh
  const existingStudent = db.prepare("SELECT id FROM users WHERE email = 'student@codepack.edu'").get();
  if (!existingStudent) {
    db.prepare(`
      INSERT INTO users (
        username, email, full_name, role, is_primary, is_blocked,
        password_hash, password_cipher, permission_tier, permissions_json,
        birth_date, phone, guardian_phone, education_system, academic_year
      ) VALUES (?, ?, ?, 'student', 0, 0, ?, ?, 'limited', '{}', ?, ?, ?, ?, ?)
    `).run(
      'youssef_tariq',
      'student@codepack.edu',
      'يوسف طارق محمود',
      hashPassword('student123'),
      encryptPasswordVault('student123'),
      '2009-05-14',
      '01098765432',
      '01122334455',
      'thanawiya',
      '2'
    );
  }

  // Default Supervisor Registration Passcodes
  const passcodeCount = (db.prepare('SELECT COUNT(*) as c FROM supervisor_passcodes').get() as { c: number }).c;
  if (passcodeCount === 0) {
    db.prepare(`
      INSERT INTO supervisor_passcodes (code, label, permission_tier, permissions_json, is_active)
      VALUES (?, ?, ?, ?, 1)
    `).run(
      'CODEPACK-FULL-2026',
      'مشرف صلاحيات كاملة',
      'full',
      JSON.stringify(FULL_PERMISSIONS)
    );
    db.prepare(`
      INSERT INTO supervisor_passcodes (code, label, permission_tier, permissions_json, is_active)
      VALUES (?, ?, ?, ?, 1)
    `).run(
      'CODEPACK-MOD-2026',
      'مشرف محتوى ومدفوعات',
      'limited',
      JSON.stringify(LIMITED_DEFAULT_PERMISSIONS)
    );
  }

  // Tracks & Courses & Lessons
  const tracksCount = (db.prepare('SELECT COUNT(*) as c FROM tracks').get() as { c: number }).c;
  if (tracksCount === 0) {
    const t1 = db.prepare(`
      INSERT INTO tracks (title_ar, title_en, description_ar, description_en, image_url, sort_order)
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(
      'مسار تطوير الويب الحديث',
      'Modern Web Engineering',
      'ابدأ رحلتك في بناء مواقع وتطبيقات ويب احترافية باستخدام HTML5 و CSS3 و JavaScript من الصفر وحتى بناء مشاريع حقيقية.',
      'Start your journey building modern web applications with HTML5, CSS3, and JavaScript from fundamentals to interactive interfaces.',
      '/src/assets/images/track_web_dev_1797097248923.jpg'
    ).lastInsertRowid as number;

    const t2 = db.prepare(`
      INSERT INTO tracks (title_ar, title_en, description_ar, description_en, image_url, sort_order)
      VALUES (?, ?, ?, ?, ?, 2)
    `).run(
      'مسار بايثون والمنطق البرمجي',
      'Python & Computational Logic',
      'تعلم أساسيات البرمجة بلغة بايثون بأسلوب مبسط يناسب طلاب الثانوي العام والبكالوريا مع تطبيقات عملية ومسائل ذكية.',
      'Master Python programming fundamentals tailored for high school and baccalaureate students with real problem-solving exercises.',
      '/src/assets/images/track_python_ai_1797097249303.jpg'
    ).lastInsertRowid as number;

    const t3 = db.prepare(`
      INSERT INTO tracks (title_ar, title_en, description_ar, description_en, image_url, sort_order)
      VALUES (?, ?, ?, ?, ?, 3)
    `).run(
      'مسار الخوارزميات وهياكل البيانات',
      'Algorithms & Data Structures',
      'احترف التفكير المنطقي وحل المشكلات المعقدة، وفهم التعقيد الزمني وهياكل البيانات الأساسية للمسابقات البرمجية.',
      'Develop strong analytical problem-solving skills, time complexity analysis, and core data structures for coding interviews and contests.',
      '/src/assets/images/track_algorithms_cs_1797097250349.jpg'
    ).lastInsertRowid as number;

    // Course 1: Free HTML & CSS
    const c1 = db.prepare(`
      INSERT INTO courses (track_id, title_ar, title_en, description_ar, description_en, instructor_name, level, language_tag, is_free, price, image_url)
      VALUES (?, ?, ?, ?, ?, ?, 'beginner', 'html', 1, 0, ?)
    `).run(
      t1,
      'أساسيات تصميم صفحات الويب HTML & CSS',
      'Interactive HTML & CSS Foundations',
      'دورة مجانية متدرجة لبناء هيكل صفحات الويب وتنسيقها بأسلوب احترافي مع تجربة مباشرة داخل المحرر.',
      'A free step-by-step course to structure and style responsive web pages with live interactive preview.',
      'م. عمر الشريف',
      '/src/assets/images/track_web_dev_1797097248923.jpg'
    ).lastInsertRowid as number;

    const c1Lessons = [
      {
        order: 1,
        title_ar: 'الدرس الأول: هيكل صفحة HTML والعناصر الأساسية',
        title_en: 'Lesson 1: HTML Document Structure & Core Tags',
        content_ar: 'في هذا الدرس نتعرف على الوسوم الأساسية لبناء أي صفحة ويب: العناوين <h1>، الفقرات <p>، والأزرار <button>. جرب تعديل النص في المحرر واضغط تشغيل.',
        content_en: 'Learn the core HTML building blocks: headings <h1>, paragraphs <p>, and buttons <button>. Edit the code on the left and click Run to see live changes.',
        duration: 12,
        lang: 'html',
        starter: `<div style="font-family: sans-serif; padding: 24px; background: #f8fafc; border-radius: 12px;">
  <h1 style="color: #1e293b; margin-bottom: 8px;">Welcome to Code Pack</h1>
  <p style="color: #475569; line-height: 1.6;">
    Edit this HTML code and run it to preview your first web component!
  </p>
  <button style="margin-top: 12px; padding: 10px 18px; background: #2563eb; color: white; border: none; border-radius: 8px; cursor: pointer;">
    Start Coding
  </button>
</div>`,
        solution: `<div style="font-family: sans-serif; padding: 24px;"><h1>Code Pack Ready</h1></div>`,
      },
      {
        order: 2,
        title_ar: 'الدرس الثاني: تنسيق الألوان والخطوط بـ CSS',
        title_en: 'Lesson 2: Styling Typography & Colors with CSS',
        content_ar: 'نتعلم كيف نستخدم خصائص CSS مثل color و background و border-radius و box-shadow لتحويل العناصر البسيطة إلى بطاقات أنيقة.',
        content_en: 'Discover how CSS rules like color, background, padding, and flexbox transform plain HTML into clean modern UI cards.',
        duration: 18,
        lang: 'html',
        starter: `<style>
  .card {
    max-width: 340px;
    padding: 20px;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    background: #ffffff;
    font-family: sans-serif;
  }
  .title { font-size: 18px; font-weight: 700; color: #0f172a; }
  .meta { font-size: 13px; color: #64748b; margin-top: 6px; }
</style>

<div class="card">
  <div class="title">CSS Card Component</div>
  <div class="meta">Styled cleanly with CSS Flexbox & borders</div>
</div>`,
        solution: `<div class="card">Done</div>`,
      },
      {
        order: 3,
        title_ar: 'الدرس الثالث: التخطيط المرن Flexbox وبناء شبكة الكورسات',
        title_en: 'Lesson 3: Flexbox Layout & Responsive Grids',
        content_ar: 'تطبيق عملي على display: flex و gap لترتيب البطاقات أفقياً وتوزيع المساحات بشكل متناسق.',
        content_en: 'Hands-on practice with display: flex, justify-content, and gap to align cards horizontally.',
        duration: 22,
        lang: 'html',
        starter: `<style>
  .row {
    display: flex;
    gap: 12px;
    font-family: sans-serif;
  }
  .box {
    flex: 1;
    padding: 16px;
    background: #eff6ff;
    border: 1px solid #bfdbfe;
    border-radius: 10px;
    text-align: center;
    color: #1e40af;
    font-weight: 600;
  }
</style>
<div class="row">
  <div class="box">Track 01</div>
  <div class="box">Track 02</div>
  <div class="box">Track 03</div>
</div>`,
        solution: `<div class="row"></div>`,
      },
    ];

    for (const l of c1Lessons) {
      db.prepare(`
        INSERT INTO lessons (course_id, order_index, title_ar, title_en, content_ar, content_en, video_url, duration_minutes, code_language, starter_code, solution_code, is_free_preview)
        VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 1)
      `).run(c1, l.order, l.title_ar, l.title_en, l.content_ar, l.content_en, l.duration, l.lang, l.starter, l.solution);
    }

    // Course 2: Paid JavaScript
    const c2 = db.prepare(`
      INSERT INTO courses (track_id, title_ar, title_en, description_ar, description_en, instructor_name, level, language_tag, is_free, price, image_url)
      VALUES (?, ?, ?, ?, ?, ?, 'intermediate', 'javascript', 0, 350, ?)
    `).run(
      t1,
      'احتراف لغة جافاسكريبت وبناء التطبيقات التفاعلية',
      'JavaScript Core & Interactive Logic',
      'دورة شاملة في جافاسكريبت تغطي المتغيرات، الدوال، المصفوفات، ومعالجة البيانات مع تمارين برمجية متدرجة.',
      'Comprehensive JavaScript course covering variables, functions, arrays, and interactive problem solving.',
      'م. سارة منصور',
      '/src/assets/images/track_web_dev_1797097248923.jpg'
    ).lastInsertRowid as number;

    const c2Lessons = [
      {
        order: 1,
        title_ar: 'الدرس الأول: المتغيرات وأنواع البيانات في JavaScript',
        title_en: 'Lesson 1: Variables, Types & Console Output',
        content_ar: 'نبدأ بفهم الفرق بين let و const وكيفية طباعة النتائج وحساب المجموع في جافاسكريبت.',
        content_en: 'Understand let vs const, primitive types, template literals, and logging output.',
        duration: 16,
        preview: 1,
        starter: `const studentName = "Ahmed";
let completedLessons = 3;
const totalLessons = 10;

const progress = (completedLessons / totalLessons) * 100;
console.log("Student:", studentName);
console.log("Progress:", progress + "%");`,
      },
      {
        order: 2,
        title_ar: 'الدرس الثاني: الشروط والحلقات التكرارية',
        title_en: 'Lesson 2: Conditionals & Loops in Practice',
        content_ar: 'كيف تتخذ القرارات البرمجية باستخدام if/else وتكرر العمليات بكفاءة باستخدام حلقات for.',
        content_en: 'Write decision branches with if/else and iterate cleanly over ranges using for loops.',
        duration: 20,
        preview: 0,
        starter: `const scores = [88, 95, 72, 91, 64];
let passed = 0;

for (let i = 0; i < scores.length; i++) {
  if (scores[i] >= 75) {
    passed++;
  }
}

console.log("Passed students:", passed, "out of", scores.length);`,
      },
      {
        order: 3,
        title_ar: 'الدرس الثالث: الدوال ومعالجة المصفوفات (map & filter)',
        title_en: 'Lesson 3: Functions & Array Transformations',
        content_ar: 'تعلم كتابة دوال نظيفة واستخدام filter و reduce لتحليل درجات الطلاب.',
        content_en: 'Build reusable functions and leverage filter & reduce to compute real metrics.',
        duration: 24,
        preview: 0,
        starter: `const courses = [
  { title: "HTML Basics", price: 0 },
  { title: "JS Mastery", price: 350 },
  { title: "Algorithms", price: 450 }
];

const paidCourses = courses.filter(c => c.price > 0);
const totalRevenue = paidCourses.reduce((sum, c) => sum + c.price, 0);

console.log("Paid count:", paidCourses.length);
console.log("Total price:", totalRevenue, "EGP");`,
      },
    ];

    for (const l of c2Lessons) {
      db.prepare(`
        INSERT INTO lessons (course_id, order_index, title_ar, title_en, content_ar, content_en, video_url, duration_minutes, code_language, starter_code, solution_code, is_free_preview)
        VALUES (?, ?, ?, ?, ?, ?, '', ?, 'javascript', ?, ?, ?)
      `).run(c2, l.order, l.title_ar, l.title_en, l.content_ar, l.content_en, l.duration, l.starter, l.starter, l.preview);
    }

    // Course 3: Free Python
    const c3 = db.prepare(`
      INSERT INTO courses (track_id, title_ar, title_en, description_ar, description_en, instructor_name, level, language_tag, is_free, price, image_url)
      VALUES (?, ?, ?, ?, ?, ?, 'beginner', 'python', 1, 0, ?)
    `).run(
      t2,
      'مقدمة البرمجة بلغة بايثون لطلاب الثانوي والبكالوريا',
      'Python Fundamentals for High School & Baccalaureate',
      'دورة مجانية تأسيسية في لغة بايثون تشرح المفاهيم الأساسية خطوة بخطوة مع محرر بايثون تفاعلي.',
      'Free foundational Python course explaining syntax, loops, and functions step by step.',
      'د. كريم عادل',
      '/src/assets/images/track_python_ai_1797097249303.jpg'
    ).lastInsertRowid as number;

    const c3Lessons = [
      {
        order: 1,
        title_ar: 'الدرس الأول: الطباعة والمتغيرات في بايثون',
        title_en: 'Lesson 1: Print Statements & Variables in Python',
        content_ar: 'تعرف على بساطة كتابة الكود في بايثون واستخدام المتغيرات النصية والرقمية.',
        content_en: 'Explore clean Python syntax, string/numeric variables, and formatted output.',
        duration: 14,
        starter: `name = "Code Pack"
year = 2026
score = 98.5

print("Platform:", name)
print("Academic Year:", year)
print("Target Score:", score)`,
      },
      {
        order: 2,
        title_ar: 'الدرس الثاني: الحلقات والقوائم في بايثون',
        title_en: 'Lesson 2: Loops & Lists in Python',
        content_ar: 'استخدام حلقة for مع range لحساب المجاميع والتعامل مع القوائم.',
        content_en: 'Use for loops with range() and lists to automate repetitive calculations.',
        duration: 19,
        starter: `total = 0
for i in range(1, 6):
    total = total + i
    print("Step", i, "-> sum =", total)

print("Final Total:", total)`,
      },
    ];

    for (const l of c3Lessons) {
      db.prepare(`
        INSERT INTO lessons (course_id, order_index, title_ar, title_en, content_ar, content_en, video_url, duration_minutes, code_language, starter_code, solution_code, is_free_preview)
        VALUES (?, ?, ?, ?, ?, ?, '', ?, 'python', ?, ?, 1)
      `).run(c3, l.order, l.title_ar, l.title_en, l.content_ar, l.content_en, l.duration, l.starter, l.starter);
    }

    // Course 4: Paid Algorithms
    const c4 = db.prepare(`
      INSERT INTO courses (track_id, title_ar, title_en, description_ar, description_en, instructor_name, level, language_tag, is_free, price, image_url)
      VALUES (?, ?, ?, ?, ?, ?, 'advanced', 'javascript', 0, 450, ?)
    `).run(
      t3,
      'الخوارزميات وهياكل البيانات وحل المشكلات',
      'Algorithms, Big-O & Data Structures',
      'تعمق في خوارزميات البحث والترتيب، الأشجار، والمكدسات مع تطبيقات عملية ومراقبة للأداء.',
      'Deep dive into searching, sorting, stacks, and complexity analysis with practical challenges.',
      'م. طارق حسان',
      '/src/assets/images/track_algorithms_cs_1797097250349.jpg'
    ).lastInsertRowid as number;

    db.prepare(`
      INSERT INTO lessons (course_id, order_index, title_ar, title_en, content_ar, content_en, video_url, duration_minutes, code_language, starter_code, solution_code, is_free_preview)
      VALUES (?, 1, ?, ?, ?, ?, '', 25, 'javascript', ?, ?, 1)
    `).run(
      c4,
      'الدرس الأول: البحث الثنائي (Binary Search)',
      'Lesson 1: Binary Search & O(log n) Complexity',
      'اكتشف كيف يبحث Binary Search في مليون عنصر خلال 20 خطوة فقط مقارنة بالبحث الخطي.',
      'See how Binary Search locates elements in sorted arrays in logarithmic time.',
      `function binarySearch(arr, target) {
  let left = 0;
  let right = arr.length - 1;
  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (arr[mid] === target) return mid;
    if (arr[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}

const nums = [4, 9, 15, 23, 42, 56, 78, 91];
console.log("Index of 42:", binarySearch(nums, 42));`,
      ''
    );

    db.prepare(`
      INSERT INTO lessons (course_id, order_index, title_ar, title_en, content_ar, content_en, video_url, duration_minutes, code_language, starter_code, solution_code, is_free_preview)
      VALUES (?, 2, ?, ?, ?, ?, '', 28, 'javascript', ?, ?, 0)
    `).run(
      c4,
      'الدرس الثاني: المكدس (Stack) والتحقق من الأقواس',
      'Lesson 2: Stack Data Structure & Balanced Brackets',
      'تطبيق عملي لبنية المكدس LIFO للتحقق من توازن الأقواس في التعبيرات البرمجية.',
      'Implement a Stack (LIFO) to validate balanced brackets in code expressions.',
      `function isBalanced(str) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (const ch of str) {
    if ('([{'.includes(ch)) stack.push(ch);
    else if (pairs[ch]) {
      if (stack.pop() !== pairs[ch]) return false;
    }
  }
  return stack.length === 0;
}

console.log("({[]}) ->", isBalanced("({[]})"));
console.log("([)] ->", isBalanced("([)]"));`,
      ''
    );
  }

  // Seed realistic initial enrollments & progress history across the last 14 days if none exist yet
  const enrollCount = (db.prepare('SELECT COUNT(*) as c FROM enrollments').get() as { c: number }).c;
  if (enrollCount === 0) {
    const extraStudents = [
      {
        username: 'mariam_adel',
        email: 'mariam@codepack.edu',
        full_name: 'مريم عادل حسن',
        birth_date: '2008-11-22',
        phone: '01022334411',
        guardian_phone: '01233445566',
        education_system: 'baccalaureate',
        academic_year: '3',
      },
      {
        username: 'omar_khaled',
        email: 'omar@codepack.edu',
        full_name: 'عمر خالد إبراهيم',
        birth_date: '2009-02-09',
        phone: '01144556677',
        guardian_phone: '01099887766',
        education_system: 'thanawiya',
        academic_year: '2',
      },
      {
        username: 'salma_mostafa',
        email: 'salma@codepack.edu',
        full_name: 'سلمى مصطفى سمير',
        birth_date: '2010-08-03',
        phone: '01555667788',
        guardian_phone: '01011229988',
        education_system: 'baccalaureate',
        academic_year: '1',
      },
    ];

    for (const st of extraStudents) {
      db.prepare(`
        INSERT OR IGNORE INTO users (
          username, email, full_name, role, is_primary, is_blocked,
          password_hash, password_cipher, permission_tier, permissions_json,
          birth_date, phone, guardian_phone, education_system, academic_year, last_active_at
        ) VALUES (?, ?, ?, 'student', 0, 0, ?, ?, 'limited', '{}', ?, ?, ?, ?, ?, datetime('now', '-1 day'))
      `).run(
        st.username,
        st.email,
        st.full_name,
        hashPassword('student123'),
        encryptPasswordVault('student123'),
        st.birth_date,
        st.phone,
        st.guardian_phone,
        st.education_system,
        st.academic_year
      );
    }

    const students = db.prepare("SELECT id FROM users WHERE role = 'student' ORDER BY id ASC").all() as { id: number }[];
    const courses = db.prepare('SELECT id FROM courses ORDER BY id ASC').all() as { id: number }[];
    const daysAgoIso = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();

    if (students.length > 0 && courses.length >= 4) {
      const enrollPlan: [number, number, string, number][] = [
        [students[0].id, courses[0].id, 'free_course', 12],
        [students[0].id, courses[2].id, 'free_course', 9],
        [students[0].id, courses[1].id, 'payment', 5],
        ...(students[1]
          ? ([
              [students[1].id, courses[0].id, 'free_course', 11],
              [students[1].id, courses[1].id, 'payment', 7],
              [students[1].id, courses[3].id, 'gift', 3],
            ] as [number, number, string, number][])
          : []),
        ...(students[2]
          ? ([
              [students[2].id, courses[0].id, 'free_course', 8],
              [students[2].id, courses[2].id, 'free_course', 4],
              [students[2].id, courses[1].id, 'payment', 2],
            ] as [number, number, string, number][])
          : []),
        ...(students[3]
          ? ([
              [students[3].id, courses[2].id, 'free_course', 6],
              [students[3].id, courses[0].id, 'free_course', 1],
              [students[3].id, courses[3].id, 'payment', 0],
            ] as [number, number, string, number][])
          : []),
      ];

      const insEnroll = db.prepare(
        `INSERT OR IGNORE INTO enrollments (user_id, course_id, granted_by, status, created_at)
         VALUES (?, ?, ?, 'active', ?)`
      );
      for (const [uid, cid, by, d] of enrollPlan) {
        insEnroll.run(uid, cid, by, daysAgoIso(d));
      }

      const lessonsByCourse = new Map<number, number[]>();
      for (const c of courses) {
        const rows = db.prepare('SELECT id FROM lessons WHERE course_id = ? ORDER BY order_index ASC').all(c.id) as { id: number }[];
        lessonsByCourse.set(c.id, rows.map((r) => r.id));
      }

      const insProg = db.prepare(
        `INSERT OR IGNORE INTO lesson_progress (user_id, course_id, lesson_id, completed, code_runs, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)`
      );

      // Spread lesson completions across days so trends & completion rate rise naturally
      const progressEvents: [number, number, number, number][] = [];
      for (let i = 0; i < enrollPlan.length; i++) {
        const [uid, cid, , enrollDay] = enrollPlan[i];
        const lIds = lessonsByCourse.get(cid) || [];
        if (lIds[0]) progressEvents.push([uid, cid, lIds[0], Math.max(0, enrollDay - 1)]);
        if (lIds[1] && i % 2 === 0) progressEvents.push([uid, cid, lIds[1], Math.max(0, enrollDay - 2)]);
        if (lIds[2] && i % 3 === 0) progressEvents.push([uid, cid, lIds[2], Math.max(0, enrollDay - 3)]);
      }
      for (const [uid, cid, lid, d] of progressEvents) {
        insProg.run(uid, cid, lid, 3, daysAgoIso(d));
      }
    }
  }

  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('seed_initialized', '1')").run();
}
