import React, { useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Edit3,
  BookOpen,
  Clock,
  Gift,
  ArrowUp,
  ArrowDown,
  FileDown,
  FileText,
  Upload,
  X,
  CheckSquare,
  Youtube,
  Users,
  Search,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import type {
  CodeLanguage,
  Course,
  CoursePricingMode,
  CourseScope,
  Lesson,
  LessonExamQuestion,
  LessonExamSubmission,
  TargetYear,
  Track,
} from '../../types.ts';

export const CoursesManager: React.FC = () => {
  const { lang, platformSettings, notify } = useApp();

  const [tracks, setTracks] = useState<Track[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);

  // Track modal/form
  const [trackFormOpen, setTrackFormOpen] = useState(false);
  const [editingTrackId, setEditingTrackId] = useState<number | null>(null);
  const [tTitleAr, setTTitleAr] = useState('');
  const [tTitleEn, setTTitleEn] = useState('');
  const [tDescAr, setTDescAr] = useState('');
  const [tDescEn, setTDescEn] = useState('');
  const [tImg, setTImg] = useState('/src/assets/images/track_web_dev_1797097248923.jpg');

  // Course modal/form
  const [courseFormOpen, setCourseFormOpen] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState<number | null>(null);
  const [cScope, setCScope] = useState<CourseScope>('track');
  const [cTargetYear, setCTargetYear] = useState<TargetYear>('all');
  const [cTrackId, setCTrackId] = useState<string>('');
  const [cTitleAr, setCTitleAr] = useState('');
  const [cTitleEn, setCTitleEn] = useState('');
  const [cDescAr, setCDescAr] = useState('');
  const [cDescEn, setCDescEn] = useState('');
  const [cInstructor, setCInstructor] = useState(`${platformSettings.platform_name_en} Team`);
  const [cLevel, setCLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('beginner');
  const [cLangTag, setCLangTag] = useState<'javascript' | 'python' | 'html' | 'css' | 'cpp'>('javascript');
  const [cPricingMode, setCPricingMode] = useState<CoursePricingMode>('free');
  const [cPrice, setCPrice] = useState('350');
  const [cDiscountPrice, setCDiscountPrice] = useState('199');
  const [cPromoDays, setCPromoDays] = useState('');
  const [cAfterMode, setCAfterMode] = useState<'paid' | 'free'>('paid');
  const [cAfterPrice, setCAfterPrice] = useState('350');
  const [cHasCertificate, setCHasCertificate] = useState(true);
  const [cRequireExamPass, setCRequireExamPass] = useState(false);
  const [cMinExamScorePct, setCMinExamScorePct] = useState('60');
  const [cCertTextAr, setCCertTextAr] = useState('');
  const [cCertTextEn, setCCertTextEn] = useState('');
  const [cImg, setCImg] = useState('/src/assets/images/track_web_dev_1797097248923.jpg');

  // Gradual Lessons Drawer
  const [activeCourse, setActiveCourse] = useState<Course | null>(null);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [editingLessonId, setEditingLessonId] = useState<number | null>(null);
  const [lOrder, setLOrder] = useState('1');
  const [lTitleAr, setLTitleAr] = useState('');
  const [lTitleEn, setLTitleEn] = useState('');
  const [lContentAr, setLContentAr] = useState('');
  const [lContentEn, setLContentEn] = useState('');
  const [lVideoUrl, setLVideoUrl] = useState('');
  const [lAttachName, setLAttachName] = useState('');
  const [lAttachData, setLAttachData] = useState('');
  const [lDuration, setLDuration] = useState('15');
  const [lCodeLang, setLCodeLang] = useState<CodeLanguage>('javascript');
  const [lStarter, setLStarter] = useState('console.log("Hello!");');
  const [lPreview, setLPreview] = useState(false);
  const [lReqPrev, setLReqPrev] = useState(false);
  const [lUnlockDays, setLUnlockDays] = useState('0');
  const [lExamQuestions, setLExamQuestions] = useState<LessonExamQuestion[]>([]);

  // Exam submissions & essay grading modal
  const [gradingLesson, setGradingLesson] = useState<Lesson | null>(null);
  const [gradingQuestions, setGradingQuestions] = useState<LessonExamQuestion[]>([]);
  const [gradingSubs, setGradingSubs] = useState<LessonExamSubmission[]>([]);
  const [gradeInputs, setGradeInputs] = useState<Record<number, { score: string; feedback: string }>>({});

  // Course search & per-course subscribers modal
  const [courseSearch, setCourseSearch] = useState('');
  const [subscribersModal, setSubscribersModal] = useState<{
    course: { id: number; title_ar: string; title_en: string };
    subscribers: {
      id: number;
      full_name: string;
      phone: string | null;
      email: string;
      education_system: string | null;
      academic_year: string | null;
      granted_by: string;
      enrolled_at: string;
    }[];
  } | null>(null);
  const [subscribersLoading, setSubscribersLoading] = useState(false);

  const handleOpenSubscribers = async (course: Course) => {
    setSubscribersLoading(true);
    setSubscribersModal({
      course: { id: course.id, title_ar: course.title_ar, title_en: course.title_en },
      subscribers: [],
    });
    try {
      const data = await apiFetch<{
        course: { id: number; title_ar: string; title_en: string };
        subscribers: {
          id: number;
          full_name: string;
          phone: string | null;
          email: string;
          education_system: string | null;
          academic_year: string | null;
          granted_by: string;
          enrolled_at: string;
        }[];
      }>(`/api/admin/courses/${course.id}/subscribers`);
      setSubscribersModal(data);
    } catch (err: any) {
      notify(err.message, 'error');
      setSubscribersModal(null);
    } finally {
      setSubscribersLoading(false);
    }
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [cat, adm] = await Promise.all([
        apiFetch<{ tracks: Track[] }>('/api/catalog'),
        apiFetch<{ courses: Course[] }>('/api/admin/courses'),
      ]);
      setTracks(cat.tracks);
      setCourses(adm.courses);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const resetLessonForm = (nextOrder: number) => {
    setEditingLessonId(null);
    setLOrder(String(nextOrder));
    setLTitleAr('');
    setLTitleEn('');
    setLContentAr('');
    setLContentEn('');
    setLVideoUrl('');
    setLAttachName('');
    setLAttachData('');
    setLPreview(false);
    setLReqPrev(false);
    setLUnlockDays('0');
    setLExamQuestions([]);
  };

  const loadLessons = async (course: Course) => {
    setActiveCourse(course);
    try {
      const data = await apiFetch<{ lessons: Lesson[] }>(`/api/admin/courses/${course.id}/lessons`);
      setLessons(data.lessons);
      resetLessonForm(data.lessons.length + 1);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleSaveTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title_ar: tTitleAr,
        title_en: tTitleEn,
        description_ar: tDescAr,
        description_en: tDescEn,
        image_url: tImg,
      };
      if (editingTrackId) {
        await apiFetch(`/api/admin/tracks/${editingTrackId}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/tracks', { method: 'POST', body: JSON.stringify(payload) });
      }
      setTrackFormOpen(false);
      setEditingTrackId(null);
      notify(lang === 'ar' ? 'تم حفظ المسار بنجاح' : 'Track saved', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteTrack = async (id: number) => {
    try {
      await apiFetch(`/api/admin/tracks/${id}`, { method: 'DELETE' });
      notify(lang === 'ar' ? 'تم حذف المسار' : 'Track deleted', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const openCourseForm = (course?: Course) => {
    if (course) {
      setEditingCourseId(course.id);
      const scope: CourseScope = course.course_scope === 'general' || !course.track_id ? 'general' : 'track';
      setCScope(scope);
      setCTargetYear(course.target_year || 'all');
      setCTrackId(course.track_id ? String(course.track_id) : '');
      setCTitleAr(course.title_ar);
      setCTitleEn(course.title_en);
      setCDescAr(course.description_ar);
      setCDescEn(course.description_en);
      setCInstructor(course.instructor_name);
      setCLevel(course.level);
      setCLangTag(course.language_tag);
      setCPricingMode(course.pricing_mode || (course.is_free ? 'free' : 'paid'));
      setCPrice(String(course.price || 350));
      setCDiscountPrice(String(course.discount_price || 199));
      setCPromoDays('');
      setCAfterMode(course.after_expiry_mode || 'paid');
      setCAfterPrice(String(course.after_expiry_price || course.price || 350));
      setCHasCertificate(course.has_certificate !== false);
      setCRequireExamPass(Boolean(course.require_exam_pass));
      setCMinExamScorePct(String(course.min_exam_score_pct ?? 60));
      setCCertTextAr(course.certificate_text_ar || '');
      setCCertTextEn(course.certificate_text_en || '');
      setCImg(course.image_url);
    } else {
      setEditingCourseId(null);
      setCScope('track');
      setCTargetYear('all');
      setCTrackId(tracks[0]?.id ? String(tracks[0].id) : '');
      setCTitleAr('');
      setCTitleEn('');
      setCDescAr('');
      setCDescEn('');
      setCInstructor(`${platformSettings.platform_name_en} Team`);
      setCLevel('beginner');
      setCLangTag('javascript');
      setCPricingMode('free');
      setCPrice('350');
      setCDiscountPrice('199');
      setCPromoDays('');
      setCAfterMode('paid');
      setCAfterPrice('350');
      setCHasCertificate(true);
      setCRequireExamPass(false);
      setCMinExamScorePct('60');
      setCCertTextAr('');
      setCCertTextEn('');
      setCImg('/src/assets/images/track_web_dev_1797097248923.jpg');
    }
    setCourseFormOpen(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        course_scope: cScope,
        target_year: cScope === 'general' ? 'all' : cTargetYear,
        track_id: cScope === 'general' ? null : (cTrackId ? Number(cTrackId) : null),
        title_ar: cTitleAr,
        title_en: cTitleEn,
        description_ar: cDescAr,
        description_en: cDescEn,
        instructor_name: cInstructor,
        level: cLevel,
        language_tag: cLangTag,
        pricing_mode: cPricingMode,
        is_free: cPricingMode === 'free' || cPricingMode === 'gift',
        price: Number(cPrice) || 0,
        discount_price: Number(cDiscountPrice) || 0,
        promo_days: cPromoDays ? Number(cPromoDays) : undefined,
        after_expiry_mode: cAfterMode,
        after_expiry_price: Number(cAfterPrice) || Number(cPrice) || 0,
        has_certificate: cHasCertificate,
        require_exam_pass: cHasCertificate && cRequireExamPass,
        min_exam_score_pct: Math.min(100, Math.max(0, Number(cMinExamScorePct) || 60)),
        certificate_text_ar: cCertTextAr,
        certificate_text_en: cCertTextEn,
        image_url: cImg,
      };
      if (editingCourseId) {
        await apiFetch(`/api/admin/courses/${editingCourseId}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/courses', { method: 'POST', body: JSON.stringify(payload) });
      }
      setCourseFormOpen(false);
      notify(lang === 'ar' ? 'تم حفظ الدورة بنجاح' : 'Course saved', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteCourse = async (id: number) => {
    try {
      await apiFetch(`/api/admin/courses/${id}`, { method: 'DELETE' });
      if (activeCourse?.id === id) setActiveCourse(null);
      notify(lang === 'ar' ? 'تم حذف الدورة' : 'Course deleted', 'success');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleAttachmentFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3_500_000) {
      notify(
        lang === 'ar'
          ? 'حجم الملف كبير جداً (الحد الأقصى 3.5 ميجابايت)'
          : 'File is too large (max 3.5 MB)',
        'error'
      );
      return;
    }
    const allowedMimes = new Set([
      'application/pdf',
      'text/plain',
      'application/zip',
      'application/x-zip-compressed',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp',
    ]);
    if (!allowedMimes.has(file.type)) {
      notify(
        lang === 'ar'
          ? 'نوع الملف غير مدعوم. المسموح: PDF, TXT, ZIP, DOC/DOCX, PNG/JPG/WebP'
          : 'Unsupported file type. Allowed: PDF, TXT, ZIP, DOC/DOCX, PNG/JPG/WebP',
        'error'
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLAttachName(file.name);
        setLAttachData(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const addExamQuestion = (qType: 'mcq' | 'essay') => {
    setLExamQuestions((prev) => [
      ...prev,
      {
        order_index: prev.length + 1,
        question_type: qType,
        prompt_ar: '',
        prompt_en: '',
        options: qType === 'mcq' ? ['', '', '', ''] : [],
        correct_option_index: 0,
        model_answer: '',
        points: qType === 'mcq' ? 1 : 5,
      },
    ]);
  };

  const updateExamQuestion = (idx: number, patch: Partial<LessonExamQuestion>) => {
    setLExamQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const removeExamQuestion = (idx: number) => {
    setLExamQuestions((prev) =>
      prev.filter((_, i) => i !== idx).map((q, i) => ({ ...q, order_index: i + 1 }))
    );
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCourse) return;
    try {
      const cleanedQuestions = lExamQuestions
        .filter((q) => q.prompt_ar.trim() || q.prompt_en.trim())
        .map((q, idx) => ({
          order_index: idx + 1,
          question_type: q.question_type,
          prompt_ar: q.prompt_ar.trim() || q.prompt_en.trim(),
          prompt_en: q.prompt_en.trim() || q.prompt_ar.trim(),
          options: q.question_type === 'mcq' ? q.options.map((o) => o.trim()).filter(Boolean) : [],
          correct_option_index: q.correct_option_index || 0,
          model_answer: (q.model_answer || '').trim(),
          points: Math.max(1, Number(q.points) || 1),
        }));

      const payload = {
        course_id: activeCourse.id,
        order_index: Number(lOrder) || 1,
        title_ar: lTitleAr,
        title_en: lTitleEn,
        content_ar: lContentAr,
        content_en: lContentEn,
        video_url: lVideoUrl,
        attachment_name: lAttachName,
        attachment_data: lAttachData,
        duration_minutes: Number(lDuration) || 15,
        code_language: lCodeLang,
        starter_code: lStarter,
        is_free_preview: lPreview,
        require_previous: lReqPrev,
        unlock_after_days: Math.max(0, Number(lUnlockDays) || 0),
        exam_questions: cleanedQuestions,
      };
      if (editingLessonId) {
        await apiFetch(`/api/admin/lessons/${editingLessonId}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/lessons', { method: 'POST', body: JSON.stringify(payload) });
      }
      notify(lang === 'ar' ? 'تم حفظ الدرس والاختبار والمرفق بنجاح' : 'Lesson saved', 'success');
      loadLessons(activeCourse);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleMoveLesson = async (id: number, direction: 'up' | 'down') => {
    if (!activeCourse) return;
    try {
      await apiFetch(`/api/admin/lessons/${id}/move`, {
        method: 'POST',
        body: JSON.stringify({ direction }),
      });
      loadLessons(activeCourse);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteLesson = async (id: number) => {
    if (!activeCourse) return;
    try {
      await apiFetch(`/api/admin/lessons/${id}`, { method: 'DELETE' });
      notify(lang === 'ar' ? 'تم حذف الدرس' : 'Lesson deleted', 'success');
      loadLessons(activeCourse);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const openExamSubmissions = async (lesson: Lesson) => {
    try {
      const data = await apiFetch<{ questions: LessonExamQuestion[]; submissions: LessonExamSubmission[] }>(
        `/api/admin/lessons/${lesson.id}/exam-submissions`
      );
      setGradingLesson(lesson);
      setGradingQuestions(data.questions);
      setGradingSubs(data.submissions);
      const map: Record<number, { score: string; feedback: string }> = {};
      for (const s of data.submissions) {
        map[s.id] = {
          score: s.essay_score !== null && s.essay_score !== undefined ? String(s.essay_score) : '0',
          feedback: s.admin_feedback || '',
        };
      }
      setGradeInputs(map);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleSaveEssayGrade = async (subId: number) => {
    const entry = gradeInputs[subId] || { score: '0', feedback: '' };
    try {
      await apiFetch(`/api/admin/exam-submissions/${subId}/grade`, {
        method: 'POST',
        body: JSON.stringify({
          essay_score: Number(entry.score) || 0,
          admin_feedback: entry.feedback,
        }),
      });
      notify(lang === 'ar' ? 'تم حفظ التصحيح والدرجة' : 'Grade & feedback saved', 'success');
      if (gradingLesson) {
        openExamSubmissions(gradingLesson);
      }
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-8">
      {/* Tracks Bar */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'المسارات التعليمية' : 'Learning Tracks'}
          </h2>
          <button
            type="button"
            onClick={() => {
              setEditingTrackId(null);
              setTTitleAr('');
              setTTitleEn('');
              setTDescAr('');
              setTDescEn('');
              setTrackFormOpen((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'ar' ? 'إضافة مسار' : 'Add Track'}</span>
          </button>
        </div>

        {trackFormOpen && (
          <form onSubmit={handleSaveTrack} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                value={tTitleAr}
                onChange={(e) => setTTitleAr(e.target.value)}
                placeholder={lang === 'ar' ? 'عنوان المسار بالعربية' : 'Arabic Title'}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                required
                dir="ltr"
                value={tTitleEn}
                onChange={(e) => setTTitleEn(e.target.value)}
                placeholder="English Title"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                value={tDescAr}
                onChange={(e) => setTDescAr(e.target.value)}
                placeholder={lang === 'ar' ? 'الوصف بالعربية' : 'Arabic Description'}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                dir="ltr"
                value={tDescEn}
                onChange={(e) => setTDescEn(e.target.value)}
                placeholder="English Description"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={tImg}
                onChange={(e) => setTImg(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="/src/assets/images/track_web_dev_1797097248923.jpg">Web Engineering Artwork</option>
                <option value="/src/assets/images/track_python_ai_1797097249303.jpg">Python Logic Artwork</option>
                <option value="/src/assets/images/track_algorithms_cs_1797097250349.jpg">Algorithms Artwork</option>
              </select>
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
                {lang === 'ar' ? 'حفظ' : 'Save'}
              </button>
              <button type="button" onClick={() => setTrackFormOpen(false)} className="px-3 py-2 text-xs text-slate-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(tracks || []).map((tr) => (
            <div key={tr.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                  {lang === 'ar' ? tr.title_ar : tr.title_en}
                </div>
                <div className="text-xs text-slate-500 mt-0.5 truncate">
                  {lang === 'ar' ? tr.description_ar : tr.description_en}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditingTrackId(tr.id);
                    setTTitleAr(tr.title_ar);
                    setTTitleEn(tr.title_en);
                    setTDescAr(tr.description_ar);
                    setTDescEn(tr.description_en);
                    setTImg(tr.image_url);
                    setTrackFormOpen(true);
                  }}
                  className="p-1.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteTrack(tr.id)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Courses Management */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'الدورات التدريبية والتسعير والعروض' : 'Courses, Pricing & Time-Limited Offers'}
          </h2>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-2.5" />
              <input
                type="text"
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
                placeholder={lang === 'ar' ? 'ابحث باسم الدورة...' : 'Filter course...'}
                className="ps-8 pe-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              type="button"
              onClick={() => openCourseForm()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إضافة دورة جديدة' : 'Add Course'}</span>
            </button>
          </div>
        </div>

        {courseFormOpen && (
          <form onSubmit={handleSaveCourse} className="p-5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingCourseId
                ? lang === 'ar' ? 'تعديل الدورة والتسعير' : 'Edit Course & Pricing'
                : lang === 'ar' ? 'إنشاء دورة جديدة' : 'Create New Course'}
            </h3>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'تصنيف ومكان ظهور الدورة' : 'Course Placement'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCScope('track');
                    if (!cTrackId && tracks[0]?.id) setCTrackId(String(tracks[0].id));
                  }}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    cScope === 'track'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'ar' ? 'ضمن المسارات والسنوات الدراسية' : 'Inside Tracks & School Years'}
                </button>
                <button
                  type="button"
                  onClick={() => setCScope('general')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    cScope === 'general'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'ar' ? 'دورات أخرى (خارج المسار والسنة)' : 'Other Courses (Outside Track & Year)'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                required
                value={cTitleAr}
                onChange={(e) => setCTitleAr(e.target.value)}
                placeholder={lang === 'ar' ? 'اسم الدورة بالعربية' : 'Arabic Title'}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                required
                dir="ltr"
                value={cTitleEn}
                onChange={(e) => setCTitleEn(e.target.value)}
                placeholder="English Title"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              {cScope === 'track' ? (
                <div className="flex gap-2">
                  <select
                    value={cTrackId}
                    onChange={(e) => setCTrackId(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="">{lang === 'ar' ? 'اختر المسار...' : 'Select Track...'}</option>
                    {(tracks || []).map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {lang === 'ar' ? tr.title_ar : tr.title_en}
                      </option>
                    ))}
                  </select>
                  <select
                    value={cTargetYear}
                    onChange={(e) => setCTargetYear(e.target.value as TargetYear)}
                    className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    <option value="all">{lang === 'ar' ? 'كل السنوات' : 'All Years'}</option>
                    <option value="1">{lang === 'ar' ? 'الصف 1' : 'Year 1'}</option>
                    <option value="2">{lang === 'ar' ? 'الصف 2' : 'Year 2'}</option>
                    <option value="3">{lang === 'ar' ? 'الصف 3' : 'Year 3'}</option>
                  </select>
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg border border-dashed border-blue-300 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/30 text-xs text-blue-700 dark:text-blue-300 flex items-center font-semibold">
                  {lang === 'ar' ? 'تظهر في قسم: دورات أخرى خارج المسار والسنة' : 'Shown under: Other Courses'}
                </div>
              )}
              <input
                value={cDescAr}
                onChange={(e) => setCDescAr(e.target.value)}
                placeholder={lang === 'ar' ? 'وصف الدورة بالعربية' : 'Arabic Description'}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                dir="ltr"
                value={cDescEn}
                onChange={(e) => setCDescEn(e.target.value)}
                placeholder="English Description"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                value={cInstructor}
                onChange={(e) => setCInstructor(e.target.value)}
                placeholder={lang === 'ar' ? 'اسم المحاضر' : 'Instructor Name'}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <select
                value={cLangTag}
                onChange={(e) => setCLangTag(e.target.value as any)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="javascript">JavaScript</option>
                <option value="python">Python</option>
                <option value="html">HTML</option>
                <option value="css">CSS</option>
                <option value="cpp">C++</option>
              </select>
              <select
                value={cLevel}
                onChange={(e) => setCLevel(e.target.value as any)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="beginner">{lang === 'ar' ? 'مبتدئ' : 'Beginner'}</option>
                <option value="intermediate">{lang === 'ar' ? 'متوسط' : 'Intermediate'}</option>
                <option value="advanced">{lang === 'ar' ? 'متقدم' : 'Advanced'}</option>
              </select>
              <select
                value={cImg}
                onChange={(e) => setCImg(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="/src/assets/images/track_web_dev_1797097248923.jpg">Web Artwork</option>
                <option value="/src/assets/images/track_python_ai_1797097249303.jpg">Python Artwork</option>
                <option value="/src/assets/images/track_algorithms_cs_1797097250349.jpg">Algorithms Artwork</option>
              </select>
            </div>

            {/* Pricing / Gift / Discount / Scheduled Transition Controls */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'نظام السعر / الهدية / الخصم والجدولة التلقائية' : 'Pricing Mode, Gift, Discount & Scheduled Auto-Switch'}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['free', lang === 'ar' ? 'مجاني بالكامل' : 'Free'],
                    ['paid', lang === 'ar' ? 'مدفوع' : 'Paid'],
                    ['gift', lang === 'ar' ? 'هدية مجانية للجميع' : 'Free Gift'],
                    ['discount', lang === 'ar' ? 'خصم / عرض خاص' : 'Discount'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setCPricingMode(mode)}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                      cPricingMode === mode
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {cPricingMode !== 'free' && (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {lang === 'ar' ? 'السعر الأساسي (ج.م)' : 'Base Price (EGP)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      dir="ltr"
                      value={cPrice}
                      onChange={(e) => setCPrice(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                    />
                  </div>
                )}

                {cPricingMode === 'discount' && (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {lang === 'ar' ? 'السعر بعد الخصم (ج.م)' : 'Discounted Price (EGP)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      dir="ltr"
                      value={cDiscountPrice}
                      onChange={(e) => setCDiscountPrice(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                    />
                  </div>
                )}

                {(cPricingMode === 'gift' || cPricingMode === 'discount') && (
                  <>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {lang === 'ar' ? 'مدة العرض بالأيام (اختياري)' : 'Duration in Days (Optional)'}
                      </label>
                      <input
                        type="number"
                        min="1"
                        dir="ltr"
                        placeholder={lang === 'ar' ? 'مثال: 5 أيام' : 'e.g. 5'}
                        value={cPromoDays}
                        onChange={(e) => setCPromoDays(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {lang === 'ar' ? 'بعد انتهاء الأيام يتحول إلى' : 'After Expiry Switch To'}
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={cAfterMode}
                          onChange={(e) => setCAfterMode(e.target.value as 'paid' | 'free')}
                          className="px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                        >
                          <option value="paid">{lang === 'ar' ? 'مدفوع بسعر:' : 'Paid at:'}</option>
                          <option value="free">{lang === 'ar' ? 'مجاني' : 'Free'}</option>
                        </select>
                        {cAfterMode === 'paid' && (
                          <input
                            type="number"
                            min="0"
                            dir="ltr"
                            value={cAfterPrice}
                            onChange={(e) => setCAfterPrice(e.target.value)}
                            className="w-24 px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs tabular-nums"
                          />
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Per-Course Certificate Eligibility, Minimum Exam Score & Default Wording */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'إعدادات الشهادة ودرجة اجتياز الاختبار' : 'Course Certificate & Exam Passing Threshold'}
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cHasCertificate}
                    onChange={(e) => setCHasCertificate(e.target.checked)}
                  />
                  <span>{lang === 'ar' ? 'تحتوي هذه الدورة على شهادة إتمام' : 'This course awards a certificate'}</span>
                </label>

                {cHasCertificate && (
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cRequireExamPass}
                      onChange={(e) => setCRequireExamPass(e.target.checked)}
                    />
                    <span>{lang === 'ar' ? 'يشترط تجاوز الاختبارات بدرجة محددة' : 'Require passing course exams'}</span>
                  </label>
                )}
              </div>

              {cHasCertificate && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  {cRequireExamPass && (
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {lang === 'ar' ? 'أقل درجة نجاح مطلوبة (%)' : 'Minimum Exam Score (%)'}
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        dir="ltr"
                        value={cMinExamScorePct}
                        onChange={(e) => setCMinExamScorePct(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                      />
                    </div>
                  )}
                  <div className={cRequireExamPass ? '' : 'md:col-span-1'}>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {lang === 'ar' ? 'كلام الشهادة الافتراضي (عربي)' : 'Default Certificate Text (Arabic)'}
                    </label>
                    <input
                      value={cCertTextAr}
                      onChange={(e) => setCCertTextAr(e.target.value)}
                      placeholder={lang === 'ar' ? 'اختياري: نص مخصص يظهر في شهادة هذه الدورة' : 'Optional Arabic text'}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                    />
                  </div>
                  <div className={cRequireExamPass ? '' : 'md:col-span-2'}>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {lang === 'ar' ? 'كلام الشهادة الافتراضي (إنجليزي)' : 'Default Certificate Text (English)'}
                    </label>
                    <input
                      dir="ltr"
                      value={cCertTextEn}
                      onChange={(e) => setCCertTextEn(e.target.value)}
                      placeholder="Optional custom wording printed on certificates for this course"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
                {lang === 'ar' ? 'حفظ الدورة' : 'Save Course'}
              </button>
              <button type="button" onClick={() => setCourseFormOpen(false)} className="px-4 py-2 text-xs text-slate-500 cursor-pointer">
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {courses
              .filter((c) => {
                const q = courseSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  c.title_ar.toLowerCase().includes(q) ||
                  c.title_en.toLowerCase().includes(q) ||
                  c.language_tag.toLowerCase().includes(q)
                );
              })
              .map((c) => (
              <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <div className="space-y-1 min-w-0">
                  <div className="font-bold text-sm text-slate-900 dark:text-white">
                    {lang === 'ar' ? c.title_ar : c.title_en}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span className="font-mono uppercase text-blue-600 dark:text-blue-400">{c.language_tag}</span>
                    <span>·</span>
                    <span className={c.course_scope === 'general' || !c.track_id ? 'text-indigo-600 dark:text-indigo-400 font-semibold' : ''}>
                      {c.course_scope === 'general' || !c.track_id
                        ? lang === 'ar' ? 'دورات أخرى (خارج المسار والسنة)' : 'Other / Standalone'
                        : c.target_year && c.target_year !== 'all'
                          ? `${lang === 'ar' ? `الصف ${c.target_year}` : `Year ${c.target_year}`}`
                          : lang === 'ar' ? 'ضمن مسار' : 'Track Course'}
                    </span>
                    <span>·</span>
                    <span>{c.lessons_count || 0} {lang === 'ar' ? 'دروس' : 'lessons'}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400">
                      <Users className="w-3.5 h-3.5" />
                      {c.enrollments_count ?? 0} {lang === 'ar' ? 'مشترك' : 'subscribers'}
                    </span>
                    <span>·</span>
                    {c.pricing_mode === 'gift' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                        <Gift className="w-3.5 h-3.5" />
                        {lang === 'ar' ? 'هدية مجانية' : 'Gift'}
                      </span>
                    ) : c.pricing_mode === 'discount' ? (
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        {c.discount_price} / {c.price} {lang === 'ar' ? 'ج.م' : 'EGP'}
                      </span>
                    ) : c.is_free ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{lang === 'ar' ? 'مجاني' : 'Free'}</span>
                    ) : (
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{c.price} {lang === 'ar' ? 'ج.م' : 'EGP'}</span>
                    )}
                    {c.promo_expires_at && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          <Clock className="w-3 h-3" />
                          {new Date(c.promo_expires_at).toLocaleDateString()}
                        </span>
                      </>
                    )}
                    <span>·</span>
                    {c.has_certificate === false ? (
                      <span className="text-slate-400">{lang === 'ar' ? 'بدون شهادة' : 'No certificate'}</span>
                    ) : c.require_exam_pass ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        {lang === 'ar'
                          ? `شهادة · نجاح ≥ ${c.min_exam_score_pct ?? 60}%`
                          : `Certificate · Pass ≥ ${c.min_exam_score_pct ?? 60}%`}
                      </span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400">
                        {lang === 'ar' ? 'بشهادة إتمام' : 'Includes certificate'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenSubscribers(c)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-950/70 cursor-pointer tabular-nums"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? `المشتركون (${c.enrollments_count ?? 0})` : `Subscribers (${c.enrollments_count ?? 0})`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => loadLessons(c)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'الدروس والامتحانات' : 'Lessons & Exams'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCourseForm(c)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCourse(c.id)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Gradual Lessons Builder for Active Course */}
      {activeCourse && (
        <section className="rounded-2xl border border-blue-200 dark:border-blue-900 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                {lang === 'ar' ? 'إضافة الدروس (فيديو يوتيوب، شرح، ملف للتنزيل، امتحان اختياري ومقالي)' : 'Lesson Builder (YouTube, Notes, File Download, MCQ & Essay Exam)'}
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? activeCourse.title_ar : activeCourse.title_en}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveCourse(null)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              {lang === 'ar' ? 'إغلاق' : 'Close'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Existing Lessons List */}
            <div className="lg:col-span-5 space-y-2 max-h-[760px] overflow-y-auto">
              {(lessons || []).length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  {lang === 'ar' ? 'لا توجد دروس بعد — أضف الدرس الأول.' : 'No lessons yet — add lesson 1.'}
                </div>
              ) : (
                (lessons || []).map((l, idx) => (
                  <div key={l.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {String(l.order_index).padStart(2, '0')}. {lang === 'ar' ? l.title_ar : l.title_en}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums mt-0.5">
                        <span>{l.code_language.toUpperCase()} · {l.duration_minutes}m</span>
                        {l.video_url && (
                          <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                            · <Youtube className="w-3 h-3" /> {lang === 'ar' ? 'فيديو' : 'Video'}
                          </span>
                        )}
                        {l.attachment_data && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                            · <FileDown className="w-3 h-3" /> {lang === 'ar' ? 'ملف' : 'File'}
                          </span>
                        )}
                        {(l.exam_questions?.length || 0) > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400 font-semibold">
                            · <CheckSquare className="w-3 h-3" /> {l.exam_questions!.length} {lang === 'ar' ? 'سؤال' : 'Q'}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openExamSubmissions(l)}
                        title={lang === 'ar' ? 'تصحيح وإجابات الامتحان' : 'Exam Submissions & Grading'}
                        className="p-1.5 text-slate-400 hover:text-emerald-600 cursor-pointer"
                      >
                        <FileText className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveLesson(l.id, 'up')}
                        title={lang === 'ar' ? 'تحريك لأعلى' : 'Move Up'}
                        className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-default"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === lessons.length - 1}
                        onClick={() => handleMoveLesson(l.id, 'down')}
                        title={lang === 'ar' ? 'تحريك لأسفل' : 'Move Down'}
                        className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-default"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLessonId(l.id);
                          setLOrder(String(l.order_index));
                          setLTitleAr(l.title_ar);
                          setLTitleEn(l.title_en);
                          setLContentAr(l.content_ar);
                          setLContentEn(l.content_en);
                          setLVideoUrl(l.video_url);
                          setLAttachName(l.attachment_name || '');
                          setLAttachData(l.attachment_data || '');
                          setLDuration(String(l.duration_minutes));
                          setLCodeLang(l.code_language);
                          setLStarter(l.starter_code);
                          setLPreview(l.is_free_preview);
                          setLReqPrev(Boolean(l.require_previous));
                          setLUnlockDays(String(l.unlock_after_days || 0));
                          setLExamQuestions(
                            (l.exam_questions || []).map((q) => ({
                              ...q,
                              options: q.question_type === 'mcq' && q.options.length > 0 ? [...q.options] : q.question_type === 'mcq' ? ['', ''] : [],
                            }))
                          );
                        }}
                        className="p-1.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteLesson(l.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Add / Edit Lesson Form */}
            <form onSubmit={handleSaveLesson} className="lg:col-span-7 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3.5">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {editingLessonId
                  ? lang === 'ar' ? 'تعديل الدرس ومحتواه والامتحان' : 'Edit Lesson, File & Exam'
                  : lang === 'ar' ? 'إضافة درس جديد بالتسلسل' : 'Add Sequential Lesson'}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="number"
                  min="1"
                  dir="ltr"
                  value={lOrder}
                  onChange={(e) => setLOrder(e.target.value)}
                  placeholder="Order"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums"
                />
                <input
                  type="number"
                  min="1"
                  dir="ltr"
                  value={lDuration}
                  onChange={(e) => setLDuration(e.target.value)}
                  placeholder="Minutes"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums"
                />
                <select
                  value={lCodeLang}
                  onChange={(e) => setLCodeLang(e.target.value as CodeLanguage)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="javascript">JavaScript</option>
                  <option value="python">Python</option>
                  <option value="html">HTML</option>
                  <option value="css">CSS</option>
                  <option value="cpp">C++</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  required
                  value={lTitleAr}
                  onChange={(e) => setLTitleAr(e.target.value)}
                  placeholder={lang === 'ar' ? 'عنوان الدرس بالعربية' : 'Arabic Title'}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
                <input
                  required
                  dir="ltr"
                  value={lTitleEn}
                  onChange={(e) => setLTitleEn(e.target.value)}
                  placeholder="English Title"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>

              {/* YouTube / Video URL */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  {lang === 'ar' ? 'رابط فيديو يوتيوب (يعمل مباشرة داخل المنصة) أو رابط MP4' : 'YouTube Video URL (plays directly inside platform) or MP4 URL'}
                </label>
                <input
                  dir="ltr"
                  value={lVideoUrl}
                  onChange={(e) => setLVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>

              {/* Explanation / Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <textarea
                  rows={3}
                  value={lContentAr}
                  onChange={(e) => setLContentAr(e.target.value)}
                  placeholder={lang === 'ar' ? 'شرح الدرس التفصيلي بالعربية' : 'Arabic Lesson Explanation'}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
                <textarea
                  rows={3}
                  dir="ltr"
                  value={lContentEn}
                  onChange={(e) => setLContentEn(e.target.value)}
                  placeholder="English Lesson Explanation"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>

              {/* Downloadable File Attachment */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <FileDown className="w-4 h-4 text-emerald-600" />
                    <span>{lang === 'ar' ? 'ملف قابل للتنزيل للطلاب (PDF, ملخص، كود ZIP، صور...)' : 'Downloadable Lesson File (PDF, Notes, ZIP, Images)'}</span>
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'رفع ملف من الجهاز' : 'Upload File'}</span>
                    <input
                      type="file"
                      accept=".pdf,.txt,.zip,.doc,.docx,.png,.jpg,.jpeg,.webp"
                      onChange={handleAttachmentFileChange}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={lAttachName}
                    onChange={(e) => setLAttachName(e.target.value)}
                    placeholder={lang === 'ar' ? 'اسم الملف الظاهر للطالب (مثال: ملخص الدرس.pdf)' : 'Display filename (e.g. Lesson_Notes.pdf)'}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                  <div className="flex gap-1.5">
                    <input
                      dir="ltr"
                      value={lAttachData.startsWith('data:') ? (lang === 'ar' ? 'تم إرفاق الملف بنجاح' : 'File attached locally') : lAttachData}
                      readOnly={lAttachData.startsWith('data:')}
                      onChange={(e) => setLAttachData(e.target.value)}
                      placeholder={lang === 'ar' ? 'أو ضع رابط تحميل مباشر (https://...)' : 'Or paste direct download URL'}
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                    />
                    {lAttachData && (
                      <button
                        type="button"
                        onClick={() => {
                          setLAttachData('');
                          setLAttachName('');
                        }}
                        className="px-2 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 cursor-pointer"
                        title={lang === 'ar' ? 'إزالة الملف' : 'Clear file'}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Exam Builder (MCQ & Essay) */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <CheckSquare className="w-4 h-4 text-blue-600" />
                    <span>{lang === 'ar' ? `امتحان الدرس (${lExamQuestions.length} سؤال)` : `Lesson Exam (${lExamQuestions.length} Questions)`}</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => addExamQuestion('mcq')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[11px] font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'سؤال اختياري (MCQ)' : '+ MCQ'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => addExamQuestion('essay')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[11px] font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'سؤال مقالي' : '+ Essay'}</span>
                    </button>
                  </div>
                </div>

                {lExamQuestions.map((q, qIdx) => (
                  <div key={qIdx} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        #{qIdx + 1} · {q.question_type === 'mcq' ? (lang === 'ar' ? 'سؤال اختيار من متعدد' : 'Multiple Choice') : (lang === 'ar' ? 'سؤال مقالي' : 'Essay Question')}
                      </span>
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] text-slate-500">{lang === 'ar' ? 'الدرجة:' : 'Pts:'}</label>
                        <input
                          type="number"
                          min="1"
                          dir="ltr"
                          value={q.points}
                          onChange={(e) => updateExamQuestion(qIdx, { points: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-16 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => removeExamQuestion(qIdx)}
                          className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={q.prompt_ar}
                        onChange={(e) => updateExamQuestion(qIdx, { prompt_ar: e.target.value })}
                        placeholder={lang === 'ar' ? 'نص السؤال بالعربية' : 'Question Prompt (Arabic)'}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        dir="ltr"
                        value={q.prompt_en}
                        onChange={(e) => updateExamQuestion(qIdx, { prompt_en: e.target.value })}
                        placeholder="Question Prompt (English - optional)"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>

                    {q.question_type === 'mcq' ? (
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-slate-500">
                          {lang === 'ar' ? 'الاختيارات (حدد الاختيار الصحيح):' : 'Options (select correct answer):'}
                        </div>
                        {q.options.map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`mcq_correct_${qIdx}`}
                              checked={(q.correct_option_index || 0) === optIdx}
                              onChange={() => updateExamQuestion(qIdx, { correct_option_index: optIdx })}
                            />
                            <input
                              value={opt}
                              onChange={(e) => {
                                const nextOpts = [...q.options];
                                nextOpts[optIdx] = e.target.value;
                                updateExamQuestion(qIdx, { options: nextOpts });
                              }}
                              placeholder={`${lang === 'ar' ? 'خيار' : 'Option'} ${optIdx + 1}`}
                              className="flex-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                            />
                            {q.options.length > 2 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextOpts = q.options.filter((_, idx) => idx !== optIdx);
                                  const curCorrect = q.correct_option_index || 0;
                                  updateExamQuestion(qIdx, {
                                    options: nextOpts,
                                    correct_option_index: curCorrect >= nextOpts.length ? 0 : curCorrect,
                                  });
                                }}
                                className="text-slate-400 hover:text-rose-500 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                        {q.options.length < 6 && (
                          <button
                            type="button"
                            onClick={() => updateExamQuestion(qIdx, { options: [...q.options, ''] })}
                            className="text-[11px] text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                          >
                            + {lang === 'ar' ? 'إضافة اختيار آخر' : 'Add Option'}
                          </button>
                        )}
                      </div>
                    ) : (
                      <textarea
                        rows={2}
                        value={q.model_answer || ''}
                        onChange={(e) => updateExamQuestion(qIdx, { model_answer: e.target.value })}
                        placeholder={lang === 'ar' ? 'الإجابة النموذجية (اختياري - تظهر للطالب بعد التسليم)' : 'Model Answer (optional - shown after submission)'}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    )}
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {lang === 'ar' ? 'الكود الافتراضي في المحرر (LTR)' : 'Starter Code in Playground (LTR)'}
                </label>
                <textarea
                  rows={3}
                  dir="ltr"
                  value={lStarter}
                  onChange={(e) => setLStarter(e.target.value)}
                  className="code-editor w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 font-mono text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lPreview}
                    onChange={(e) => setLPreview(e.target.checked)}
                    className="rounded"
                  />
                  <span>{lang === 'ar' ? 'إتاحة هذا الدرس كمعاينة مجانية' : 'Allow as Free Preview lesson'}</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lReqPrev}
                    onChange={(e) => setLReqPrev(e.target.checked)}
                    className="rounded"
                  />
                  <span>{lang === 'ar' ? 'يُفتح تدريجياً بعد إتمام الدرس السابق' : 'Require completing previous lesson first'}</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs text-slate-600 dark:text-slate-400">
                  {lang === 'ar' ? 'الفتح التلقائي بعد (أيام من الاشتراك):' : 'Drip unlock after enrollment (days):'}
                </label>
                <input
                  type="number"
                  min="0"
                  dir="ltr"
                  value={lUnlockDays}
                  onChange={(e) => setLUnlockDays(e.target.value)}
                  className="w-24 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                />
                <span className="text-[11px] text-slate-500">
                  {lang === 'ar' ? '(0 = متاح فوراً)' : '(0 = immediate)'}
                </span>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer">
                  {editingLessonId ? (lang === 'ar' ? 'تحديث الدرس' : 'Update Lesson') : (lang === 'ar' ? 'إضافة الدرس' : 'Add Lesson')}
                </button>
                {editingLessonId && (
                  <button
                    type="button"
                    onClick={() => resetLessonForm(lessons.length + 1)}
                    className="px-3 py-2 text-xs text-slate-500 cursor-pointer"
                  >
                    {lang === 'ar' ? 'جديد' : 'New'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </section>
      )}

      {/* Exam Submissions & Essay Grading Modal */}
      {gradingLesson && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? `إجابات امتحان: ${gradingLesson.title_ar}` : `Exam Submissions: ${gradingLesson.title_en}`}
                </h3>
                <p className="text-xs text-slate-500">
                  {lang === 'ar'
                    ? 'تصحيح تلقائي للأسئلة الاختيارية ومراجعة وتقييم الأسئلة المقالية.'
                    : 'Auto-graded MCQs and manual review/scoring for essay responses.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGradingLesson(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                {lang === 'ar' ? 'إغلاق' : 'Close'}
              </button>
            </div>

            {gradingSubs.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">
                {lang === 'ar' ? 'لم يقم أي طالب بتسليم الامتحان بعد.' : 'No student submissions yet.'}
              </p>
            ) : (
              <div className="space-y-4">
                {gradingSubs.map((sub) => {
                  const gradeState = gradeInputs[sub.id] || { score: '0', feedback: '' };
                  return (
                    <div key={sub.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-slate-900 dark:text-white">{sub.student_name}</div>
                          <div className="text-xs text-slate-500 tabular-nums">{sub.student_email}</div>
                        </div>
                        <div className="flex items-center gap-3 text-xs tabular-nums">
                          {sub.mcq_total > 0 && (
                            <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold">
                              MCQ: {sub.mcq_score} / {sub.mcq_total}
                            </span>
                          )}
                          {sub.essay_total > 0 && (
                            <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-semibold">
                              {lang === 'ar' ? 'المقالي:' : 'Essay:'} {sub.essay_score ?? 0} / {sub.essay_total}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-2">
                        {gradingQuestions.map((q, qIdx) => {
                          const qKey = String(q.id || q.order_index);
                          const ans = sub.answers[qKey];
                          if (q.question_type === 'mcq') {
                            const chosenIdx = Number(ans);
                            const isCorrect = chosenIdx === q.correct_option_index;
                            return (
                              <div key={qKey} className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950">
                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                  {qIdx + 1}. {lang === 'ar' ? q.prompt_ar : q.prompt_en}
                                </div>
                                <div className={isCorrect ? 'text-emerald-600 mt-1' : 'text-rose-600 mt-1'}>
                                  {lang === 'ar' ? 'إجابة الطالب:' : 'Answer:'}{' '}
                                  {q.options[chosenIdx] ?? (lang === 'ar' ? 'لم يجب' : 'No answer')}
                                  {!isCorrect && q.correct_option_index !== undefined && (
                                    <span className="text-slate-500 ms-2">
                                      ({lang === 'ar' ? 'الصحيح:' : 'Correct:'} {q.options[q.correct_option_index]})
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          }
                          return (
                            <div key={qKey} className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 space-y-1">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                {qIdx + 1}. {lang === 'ar' ? q.prompt_ar : q.prompt_en} ({q.points} {lang === 'ar' ? 'درجة' : 'pts'})
                              </div>
                              <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                                {String(ans || (lang === 'ar' ? 'لا توجد إجابة' : 'No answer provided'))}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {sub.essay_total > 0 && (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                            {lang === 'ar' ? `درجة المقالي (من ${sub.essay_total}):` : `Essay Score (/${sub.essay_total}):`}
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={sub.essay_total}
                            dir="ltr"
                            value={gradeState.score}
                            onChange={(e) =>
                              setGradeInputs((prev) => ({
                                ...prev,
                                [sub.id]: { ...gradeState, score: e.target.value },
                              }))
                            }
                            className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs tabular-nums"
                          />
                          <input
                            value={gradeState.feedback}
                            onChange={(e) =>
                              setGradeInputs((prev) => ({
                                ...prev,
                                [sub.id]: { ...gradeState, feedback: e.target.value },
                              }))
                            }
                            placeholder={lang === 'ar' ? 'ملاحظات المدرس للطالب (اختياري)' : 'Teacher feedback (optional)'}
                            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEssayGrade(sub.id)}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            {lang === 'ar' ? 'حفظ التصحيح' : 'Save Grade'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Course Subscribers Modal */}
      {subscribersModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  {lang === 'ar' ? 'قائمة المشتركين في الدورة' : 'Course Subscribers'}
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                  {lang === 'ar' ? subscribersModal.course.title_ar : subscribersModal.course.title_en}
                </h3>
                <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {lang === 'ar'
                    ? `إجمالي المشتركين النشطين: ${subscribersModal.subscribers.length} طالب`
                    : `Total active subscribers: ${subscribersModal.subscribers.length}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubscribersModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {subscribersLoading ? (
              <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ) : (subscribersModal.subscribers || []).length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">
                {lang === 'ar' ? 'لا يوجد طلاب مشتركين في هذه الدورة حتى الآن.' : 'No active subscribers in this course yet.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {(subscribersModal.subscribers || []).map((st, idx) => (
                  <div key={st.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {idx + 1}. {st.full_name}
                      </div>
                      <div className="text-slate-500 font-mono" dir="ltr">
                        {st.phone || (st.email?.endsWith('@phone.local') ? '-' : st.email)}
                        {st.academic_year ? ` · Year ${st.academic_year}` : ''}
                      </div>
                    </div>
                    <div className="text-end space-y-0.5 shrink-0 tabular-nums">
                      <span className="inline-block px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold">
                        {st.granted_by === 'payment'
                          ? lang === 'ar' ? 'دفع مؤكد' : 'Paid'
                          : st.granted_by === 'gift' || st.granted_by === 'admin_grant'
                            ? lang === 'ar' ? 'تفعيل / هدية إدارة' : 'Admin Granted'
                            : lang === 'ar' ? 'اشتراك مجاني' : 'Free'}
                      </span>
                      <div className="text-[11px] text-slate-400" dir="ltr">
                        {st.enrolled_at?.slice(0, 10)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
