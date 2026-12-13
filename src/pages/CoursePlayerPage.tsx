import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Lock,
  PlayCircle,
  ArrowLeft,
  ArrowRight,
  Clock,
  Award,
  FileDown,
  CheckSquare,
  Send,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { t } from '../lib/i18n.ts';
import { apiFetch } from '../lib/api.ts';
import type { CertificateRecord, Course, Lesson, LessonExamQuestion, LessonExamSubmission } from '../types.ts';
import { CodePlayground } from '../components/CodePlayground.tsx';
import { CertificateModal } from '../components/CertificateModal.tsx';

interface CoursePlayerPageProps {
  courseId: number;
}

interface LessonWithLock extends Lesson {
  is_locked?: boolean;
}

function getYoutubeEmbed(url: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${v}?rel=0`;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0] === 'embed' && parts[1]) return `https://www.youtube.com/embed/${parts[1]}?rel=0`;
      if (parts[0] === 'shorts' && parts[1]) return `https://www.youtube.com/embed/${parts[1]}?rel=0`;
      if (parts[0] === 'live' && parts[1]) return `https://www.youtube.com/embed/${parts[1]}?rel=0`;
    }
    if (host.includes('youtu.be')) {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      if (id) return `https://www.youtube.com/embed/${id}?rel=0`;
    }
    if (host.includes('vimeo.com')) {
      const id = parsed.pathname.split('/').filter(Boolean).pop();
      if (id) return `https://player.vimeo.com/video/${id}`;
    }
  } catch {
    return null;
  }
  return null;
}

function isSafeAttachmentUrl(val?: string): boolean {
  if (!val) return false;
  return val.startsWith('data:') || val.startsWith('http://') || val.startsWith('https://');
}

export const CoursePlayerPage: React.FC<CoursePlayerPageProps> = ({ courseId }) => {
  const { lang, user, authLoading, navigate, notify } = useApp();
  const labels = t(lang);
  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  const [course, setCourse] = useState<Course | null>(null);
  const [lessons, setLessons] = useState<LessonWithLock[]>([]);
  const [activeLessonId, setActiveLessonId] = useState<number | null>(null);
  const [activeCert, setActiveCert] = useState<CertificateRecord | null>(null);
  const [loading, setLoading] = useState(true);

  // Exam state per active lesson
  const [examAnswers, setExamAnswers] = useState<Record<string, number | string>>({});
  const [submittingExam, setSubmittingExam] = useState(false);
  const [retakingExam, setRetakingExam] = useState(false);

  const loadCourse = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ course: Course; lessons: LessonWithLock[] }>(`/api/courses/${courseId}`);
      setCourse(data.course);
      setLessons(data.lessons);
      if (data.lessons.length > 0 && !activeLessonId) {
        const firstUnlocked = data.lessons.find((l) => !l.is_locked) || data.lessons[0];
        setActiveLessonId(firstUnlocked.id);
      }
    } catch (err: any) {
      notify(err.message || 'Failed to load course', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCourse();
  }, [courseId, user?.id]);

  const activeLesson = lessons.find((l) => l.id === activeLessonId) || lessons[0] || null;

  useEffect(() => {
    setRetakingExam(false);
    setExamAnswers(activeLesson?.exam_submission?.answers || {});
  }, [activeLesson?.id]);

  const completedCount = lessons.filter((l) => l.completed).length;
  const progressPct = lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0;

  const handleToggleComplete = async (lesson: LessonWithLock) => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      const next = !lesson.completed;
      await apiFetch(`/api/lessons/${lesson.id}/progress`, {
        method: 'POST',
        body: JSON.stringify({ completed: next }),
      });
      setLessons((prev) => prev.map((l) => (l.id === lesson.id ? { ...l, completed: next } : l)));
      await loadCourse();
      notify(
        next
          ? lang === 'ar'
            ? 'تم تسجيل إتمام الدرس'
            : 'Lesson marked as complete'
          : lang === 'ar'
            ? 'تم إلغاء تحديد الإتمام'
            : 'Completion removed',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleCodeRun = async (lesson: LessonWithLock, code: string) => {
    if (!user || lesson.is_locked) return;
    try {
      await apiFetch(`/api/lessons/${lesson.id}/progress`, {
        method: 'POST',
        body: JSON.stringify({ last_code: code, ran_code: true }),
      });
    } catch {
      // ignore silent background save error
    }
  };

  const handleSubmitExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLesson) return;
    if (!user) {
      navigate('/login');
      return;
    }
    setSubmittingExam(true);
    try {
      const res = await apiFetch<{ submission: LessonExamSubmission; exam_questions: LessonExamQuestion[] }>(
        `/api/lessons/${activeLesson.id}/exam/submit`,
        {
          method: 'POST',
          body: JSON.stringify({ answers: examAnswers }),
        }
      );
      setLessons((prev) =>
        prev.map((l) =>
          l.id === activeLesson.id
            ? { ...l, exam_submission: res.submission, exam_questions: res.exam_questions }
            : l
        )
      );
      setRetakingExam(false);
      await loadCourse();
      notify(
        lang === 'ar' ? 'تم تسليم الامتحان وحفظ النتيجة بنجاح' : 'Exam submitted successfully',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSubmittingExam(false);
    }
  };

  const handleClaimCertificate = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      const res = await apiFetch<{ certificate: CertificateRecord }>(`/api/courses/${courseId}/certificate`, {
        method: 'POST',
      });
      setActiveCert(res.certificate);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  if (authLoading || loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="h-96 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {lang === 'ar'
              ? 'الدخول إلى الدورات متاح للطلبة المسجلين فقط'
              : 'Sign In Required to Enter Courses'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {lang === 'ar'
              ? 'سجّل دخولك أو أنشئ حساب طالب جديد للوصول إلى الدروس ومحتوى الدورة.'
              : 'Please sign in or create a student account to access course lessons and exercises.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate(`/login?next=/course/${courseId}`)}
              className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
            >
              {labels.signIn}
            </button>
            <button
              type="button"
              onClick={() => navigate(`/register?next=/course/${courseId}`)}
              className="px-6 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {labels.register}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-slate-600 dark:text-slate-400">
          {lang === 'ar' ? 'لم يتم العثور على الدورة.' : 'Course not found.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/courses')}
          className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold"
        >
          {labels.backToCourses}
        </button>
      </div>
    );
  }

  const courseTitle = lang === 'ar' ? course.title_ar : course.title_en;
  const lessonTitle = activeLesson ? (lang === 'ar' ? activeLesson.title_ar : activeLesson.title_en) : '';
  const lessonContent = activeLesson ? (lang === 'ar' ? activeLesson.content_ar : activeLesson.content_en) : '';
  const embedUrl = activeLesson?.video_url ? getYoutubeEmbed(activeLesson.video_url) : null;
  const examQuestions = activeLesson?.exam_questions || [];
  const submission = activeLesson?.exam_submission || null;
  const showResultView = Boolean(submission) && !retakingExam;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Course Breadcrumb & Progress Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => navigate('/courses')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <BackIcon className="w-3.5 h-3.5" />
            <span>{labels.backToCourses}</span>
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">{courseTitle}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-4 shrink-0">
          {user && lessons.length > 0 && progressPct === 100 && (course.has_certificate !== false || course.certificate_status?.already_claimed) && (
            course.certificate_status && !course.certificate_status.eligible && !course.certificate_status.already_claimed ? (
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                {course.certificate_status.reason === 'pending_grading'
                  ? lang === 'ar'
                    ? 'بانتظار تصحيح الأسئلة المقالية لاستخراج الشهادة'
                    : 'Awaiting essay grading for certificate'
                  : lang === 'ar'
                    ? `يلزم ${course.certificate_status.min_exam_score_pct}% في الاختبارات للشهادة (درجتك ${course.certificate_status.score_pct}%)`
                    : `Requires ${course.certificate_status.min_exam_score_pct}% exam score (yours: ${course.certificate_status.score_pct}%)`}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleClaimCertificate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Award className="w-4 h-4" />
                <span>
                  {course.certificate_status?.already_claimed
                    ? lang === 'ar' ? 'عرض الشهادة' : 'View Certificate'
                    : lang === 'ar' ? 'استخراج الشهادة' : 'Claim Certificate'}
                </span>
              </button>
            )
          )}
          {!course.is_free && !course.is_enrolled && (
            <button
              type="button"
              onClick={() => navigate(user ? `/checkout/${course.id}` : '/login')}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {course.pending_payment ? labels.pendingApproval : `${labels.buyCourse} (${course.effective_price ?? course.price} ${labels.egp})`}
            </button>
          )}
          <div className="min-w-[150px]">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1 tabular-nums">
              <span>{lang === 'ar' ? 'نسبة الإنجاز' : 'Progress'}</span>
              <span className="font-semibold text-slate-900 dark:text-white">{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-blue-600 transition-all duration-300" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Curriculum Sidebar */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-2">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-900 dark:text-white flex items-center justify-between">
              <span>{lang === 'ar' ? 'محتوى الدورة التدريجي' : 'Course Curriculum'}</span>
              <span className="text-xs font-normal text-slate-500 tabular-nums">
                {completedCount}/{lessons.length}
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
              {lessons.map((lesson, idx) => {
                const isSelected = activeLesson?.id === lesson.id;
                const lTitle = lang === 'ar' ? lesson.title_ar : lesson.title_en;
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => setActiveLessonId(lesson.id)}
                    className={`w-full text-start p-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="mt-0.5 shrink-0">
                      {lesson.is_locked ? (
                        <Lock className="w-4 h-4 text-slate-400" />
                      ) : lesson.completed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className={`text-xs font-semibold leading-snug ${isSelected ? 'text-blue-700 dark:text-blue-300' : 'text-slate-900 dark:text-slate-100'}`}>
                        {`${String(idx + 1).padStart(2, '0')}. ${lTitle}`}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {lesson.duration_minutes}m
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="uppercase font-mono">{lesson.code_language}</span>
                        {lesson.is_free_preview && !course.is_free && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                              {lang === 'ar' ? 'معاينة مجانية' : 'Free Preview'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Lesson Content + Video + Attachment + Exam + Interactive Code Editor */}
        <main className="lg:col-span-8 xl:col-span-9 space-y-6">
          {!activeLesson ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center text-slate-500">
              {lang === 'ar' ? 'لم تُضف دروس لهذه الدورة بعد.' : 'No lessons added to this course yet.'}
            </div>
          ) : activeLesson.is_locked ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
              <Lock className="w-10 h-10 mx-auto text-slate-400" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">{lessonTitle}</h2>
              {activeLesson.lock_reason === 'previous_lesson' ? (
                <>
                  <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                    {lang === 'ar'
                      ? 'يرجى إتمام الدرس السابق أولاً لفتح هذا الدرس تدريجياً.'
                      : 'Complete the previous lesson first to unlock this lesson sequentially.'}
                  </p>
                  {(() => {
                    const idx = lessons.findIndex((l) => l.id === activeLesson.id);
                    const prev = idx > 0 ? lessons[idx - 1] : null;
                    return prev ? (
                      <button
                        type="button"
                        onClick={() => setActiveLessonId(prev.id)}
                        className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                      >
                        {lang === 'ar' ? 'الانتقال إلى الدرس السابق' : 'Go to Previous Lesson'}
                      </button>
                    ) : null;
                  })()}
                </>
              ) : activeLesson.lock_reason === 'scheduled_day' ? (
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto tabular-nums">
                  {lang === 'ar'
                    ? `سيُفتح هذا الدرس تلقائياً خلال ${activeLesson.unlock_in_days || 1} يوم من تاريخ اشتراكك في الدورة.`
                    : `This lesson unlocks automatically in ${activeLesson.unlock_in_days || 1} day(s) after enrollment.`}
                </p>
              ) : (
                <>
                  <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">{labels.lockedLesson}</p>
                  <button
                    type="button"
                    onClick={() => navigate(user ? `/checkout/${course.id}` : '/login')}
                    className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                  >
                    {course.pending_payment ? labels.pendingApproval : `${labels.buyCourse} (${course.effective_price ?? course.price} ${labels.egp})`}
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              {/* Video Area (supports YouTube/Vimeo embed, direct video URL, or structured interactive lesson banner) */}
              {activeLesson.video_url ? (
                <div className="aspect-video rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
                  {embedUrl ? (
                    <iframe
                      title={lessonTitle}
                      src={embedUrl}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="w-full h-full border-0"
                    />
                  ) : (
                    <video src={activeLesson.video_url} controls className="w-full h-full" />
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-white p-6 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0">
                      <PlayCircle className="w-6 h-6 text-blue-400" />
                    </div>
                    <div>
                      <div className="text-xs text-blue-300 font-medium">
                        {lang === 'ar' ? 'درس تفاعلي تطبيقي' : 'Interactive Hands-On Lesson'}
                      </div>
                      <h2 className="text-lg font-bold">{lessonTitle}</h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleComplete(activeLesson)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeLesson.completed
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{activeLesson.completed ? labels.completed : labels.markComplete}</span>
                  </button>
                </div>
              )}

              {/* Lesson Notes + Downloadable File Attachment */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{labels.lessonNotes}</h3>
                  {activeLesson.video_url && (
                    <button
                      type="button"
                      onClick={() => handleToggleComplete(activeLesson)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        activeLesson.completed
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{activeLesson.completed ? labels.completed : labels.markComplete}</span>
                    </button>
                  )}
                </div>
                {lessonContent && (
                  <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {lessonContent}
                  </p>
                )}

                {isSafeAttachmentUrl(activeLesson.attachment_data) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200">
                      <FileDown className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="font-semibold">
                        {activeLesson.attachment_name || (lang === 'ar' ? 'ملف الدرس المرفق' : 'Lesson Attachment')}
                      </span>
                    </div>
                    <a
                      href={activeLesson.attachment_data}
                      download={activeLesson.attachment_data?.startsWith('data:') ? activeLesson.attachment_name || 'lesson-file' : undefined}
                      target={activeLesson.attachment_data?.startsWith('http') ? '_blank' : undefined}
                      rel={activeLesson.attachment_data?.startsWith('http') ? 'noopener noreferrer' : undefined}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تنزيل الملف' : 'Download File'}</span>
                    </a>
                  </div>
                )}
              </div>

              {/* Interactive Lesson Exam (MCQ & Essay) */}
              {examQuestions.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <CheckSquare className="w-5 h-5 text-blue-600" />
                      <div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          {lang === 'ar' ? 'امتحان الدرس (اختياري ومقالي)' : 'Lesson Exam (MCQ & Essay)'}
                        </h3>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {examQuestions.length} {lang === 'ar' ? 'أسئلة' : 'questions'} ·{' '}
                          {examQuestions.reduce((sum, q) => sum + (q.points || 1), 0)} {lang === 'ar' ? 'درجة إجمالية' : 'total pts'}
                        </p>
                      </div>
                    </div>

                    {showResultView && (
                      <button
                        type="button"
                        onClick={() => setRetakingExam(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'إعادة حل الامتحان' : 'Retake Exam'}</span>
                      </button>
                    )}
                  </div>

                  {showResultView && submission ? (
                    <div className="space-y-4">
                      {/* Score Summary */}
                      <div className="p-4 rounded-xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {lang === 'ar' ? 'تم تسليم إجاباتك' : 'Your Submission'}
                          </div>
                          {submission.admin_feedback && (
                            <p className="text-xs text-slate-700 dark:text-slate-300">
                              {lang === 'ar' ? 'ملاحظة المعلم:' : 'Teacher Feedback:'} {submission.admin_feedback}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-bold tabular-nums">
                          {submission.mcq_total > 0 && (
                            <span className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300">
                              {lang === 'ar' ? 'درجة الاختياري:' : 'MCQ Score:'} {submission.mcq_score} / {submission.mcq_total}
                            </span>
                          )}
                          {submission.essay_total > 0 && (
                            <span className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300">
                              {submission.status === 'graded'
                                ? `${lang === 'ar' ? 'درجة المقالي:' : 'Essay Score:'} ${submission.essay_score ?? 0} / ${submission.essay_total}`
                                : lang === 'ar'
                                  ? 'المقالي بانتظار تصحيح المعلم'
                                  : 'Essay pending teacher grading'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Per-Question Review */}
                      <div className="space-y-3">
                        {examQuestions.map((q, qIdx) => {
                          const qKey = String(q.id || q.order_index);
                          const chosen = submission.answers[qKey];
                          const prompt = lang === 'ar' ? q.prompt_ar : (q.prompt_en || q.prompt_ar);
                          return (
                            <div key={qKey} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                              <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                                <span>{qIdx + 1}. {prompt}</span>
                                <span className="text-xs text-slate-500 tabular-nums">{q.points} {lang === 'ar' ? 'د' : 'pts'}</span>
                              </div>
                              {q.question_type === 'mcq' ? (
                                <div className="space-y-1.5">
                                  {q.options.map((opt, optIdx) => {
                                    const isChosen = Number(chosen) === optIdx;
                                    const isCorrect = q.correct_option_index === optIdx;
                                    return (
                                      <div
                                        key={optIdx}
                                        className={`px-3 py-2 rounded-lg text-xs border ${
                                          isCorrect
                                            ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-semibold'
                                            : isChosen
                                              ? 'border-rose-300 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                        }`}
                                      >
                                        {opt} {isChosen ? (lang === 'ar' ? ' (اختيارك)' : ' (Your choice)') : ''}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <div className="space-y-2 text-xs">
                                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                                    {String(chosen || (lang === 'ar' ? 'لم تتم الإجابة' : 'No answer'))}
                                  </div>
                                  {q.model_answer && (
                                    <div className="p-3 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300">
                                      <span className="font-bold">{lang === 'ar' ? 'الإجابة النموذجية: ' : 'Model Answer: '}</span>
                                      {q.model_answer}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitExam} className="space-y-4">
                      {examQuestions.map((q, qIdx) => {
                        const qKey = String(q.id || q.order_index);
                        const prompt = lang === 'ar' ? q.prompt_ar : (q.prompt_en || q.prompt_ar);
                        return (
                          <div key={qKey} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                              <span>{qIdx + 1}. {prompt}</span>
                              <span className="text-xs text-slate-500 tabular-nums shrink-0">
                                {q.question_type === 'mcq' ? (lang === 'ar' ? 'اختياري' : 'MCQ') : (lang === 'ar' ? 'مقالي' : 'Essay')} · {q.points} {lang === 'ar' ? 'د' : 'pts'}
                              </span>
                            </div>

                            {q.question_type === 'mcq' ? (
                              <div className="space-y-1.5">
                                {q.options.map((opt, optIdx) => (
                                  <label
                                    key={optIdx}
                                    className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs sm:text-sm text-slate-800 dark:text-slate-200 cursor-pointer"
                                  >
                                    <input
                                      type="radio"
                                      name={`exam_q_${qKey}`}
                                      checked={Number(examAnswers[qKey]) === optIdx}
                                      onChange={() => setExamAnswers((prev) => ({ ...prev, [qKey]: optIdx }))}
                                    />
                                    <span>{opt}</span>
                                  </label>
                                ))}
                              </div>
                            ) : (
                              <textarea
                                rows={3}
                                value={String(examAnswers[qKey] ?? '')}
                                onChange={(e) => setExamAnswers((prev) => ({ ...prev, [qKey]: e.target.value }))}
                                placeholder={lang === 'ar' ? 'اكتب إجابتك المقالية هنا...' : 'Write your essay answer here...'}
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            )}
                          </div>
                        );
                      })}

                      <div className="flex items-center gap-3">
                        <button
                          type="submit"
                          disabled={submittingExam}
                          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                        >
                          <Send className="w-4 h-4" />
                          <span>{submittingExam ? '...' : (lang === 'ar' ? 'تسليم إجابات الامتحان' : 'Submit Exam')}</span>
                        </button>
                        {retakingExam && (
                          <button
                            type="button"
                            onClick={() => setRetakingExam(false)}
                            className="px-3 py-2 text-xs text-slate-500 cursor-pointer"
                          >
                            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                          </button>
                        )}
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Strictly LTR Interactive Code Playground */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{labels.codePlayground}</h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'المحرر يعمل دائماً من اليسار لليمين (LTR)' : 'Editor is strictly LTR for clean coding'}
                  </span>
                </div>
                <CodePlayground
                  initialCode={activeLesson.last_code ?? activeLesson.starter_code}
                  language={activeLesson.code_language}
                  onCodeRun={(code) => handleCodeRun(activeLesson, code)}
                  heightClass="h-96"
                />
              </div>
            </>
          )}
        </main>
      </div>
      {activeCert && <CertificateModal certificate={activeCert} onClose={() => setActiveCert(null)} />}
    </div>
  );
};
