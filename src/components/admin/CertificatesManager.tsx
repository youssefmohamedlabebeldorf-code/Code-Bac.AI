import React, { useEffect, useState } from 'react';
import { Award, Plus, Trash2, Eye, Search, Edit3, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import type { AdminStudentRecord, CertificateRecord, Course } from '../../types.ts';
import { BrandLogo } from '../BrandLogo.tsx';
import { CertificateModal } from '../CertificateModal.tsx';

export const CertificatesManager: React.FC = () => {
  const { lang, platformSettings, notify } = useApp();
  const brandName = lang === 'ar' ? platformSettings.platform_name_ar : platformSettings.platform_name_en;

  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [students, setStudents] = useState<AdminStudentRecord[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [search, setSearch] = useState('');

  const [mode, setMode] = useState<'catalog' | 'custom'>('catalog');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [studentName, setStudentName] = useState('');
  const [courseTitleAr, setCourseTitleAr] = useState('');
  const [courseTitleEn, setCourseTitleEn] = useState('');
  const [instructorName, setInstructorName] = useState('');
  const [completionDate, setCompletionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [headingAr, setHeadingAr] = useState('');
  const [headingEn, setHeadingEn] = useState('');
  const [customTextAr, setCustomTextAr] = useState('');
  const [customTextEn, setCustomTextEn] = useState('');
  const [examScorePct, setExamScorePct] = useState('');
  const [issuing, setIssuing] = useState(false);

  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [editingCert, setEditingCert] = useState<CertificateRecord | null>(null);
  const [editStudentName, setEditStudentName] = useState('');
  const [editTitleAr, setEditTitleAr] = useState('');
  const [editTitleEn, setEditTitleEn] = useState('');
  const [editInstructor, setEditInstructor] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editHeadingAr, setEditHeadingAr] = useState('');
  const [editHeadingEn, setEditHeadingEn] = useState('');
  const [editTextAr, setEditTextAr] = useState('');
  const [editTextEn, setEditTextEn] = useState('');
  const [editScorePct, setEditScorePct] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = async () => {
    try {
      const [certRes, catRes] = await Promise.all([
        apiFetch<{ certificates: CertificateRecord[] }>('/api/admin/certificates'),
        apiFetch<{ courses: Course[] }>('/api/catalog'),
      ]);
      setCertificates(certRes.certificates);
      setCourses(catRes.courses);
      try {
        const stuRes = await apiFetch<{ students: AdminStudentRecord[] }>('/api/admin/students');
        setStudents(stuRes.students);
      } catch {
        // supervisor might only have manage_courses without manage_students
      }
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSelectStudent = (idStr: string) => {
    setSelectedStudentId(idStr);
    const found = students.find((s) => String(s.id) === idStr);
    if (found) setStudentName(found.full_name);
  };

  const handleSelectCourse = (idStr: string) => {
    setSelectedCourseId(idStr);
    const found = courses.find((c) => String(c.id) === idStr);
    if (found) {
      setCourseTitleAr(found.title_ar);
      setCourseTitleEn(found.title_en);
      setInstructorName(found.instructor_name || brandName);
      if (found.certificate_text_ar) setCustomTextAr(found.certificate_text_ar);
      if (found.certificate_text_en) setCustomTextEn(found.certificate_text_en);
    }
  };

  const handleIssueCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssuing(true);
    try {
      const payload =
        mode === 'catalog'
          ? {
              user_id: selectedStudentId ? Number(selectedStudentId) : null,
              course_id: selectedCourseId ? Number(selectedCourseId) : null,
              student_name: studentName,
              course_title_ar: courseTitleAr,
              course_title_en: courseTitleEn,
              instructor_name: instructorName || brandName,
              completion_date: completionDate,
              heading_ar: headingAr,
              heading_en: headingEn,
              custom_text_ar: customTextAr,
              custom_text_en: customTextEn,
              exam_score_pct: examScorePct.trim() ? Number(examScorePct) : null,
            }
          : {
              student_name: studentName,
              course_title_ar: courseTitleAr,
              course_title_en: courseTitleEn || courseTitleAr,
              instructor_name: instructorName || brandName,
              completion_date: completionDate,
              heading_ar: headingAr,
              heading_en: headingEn,
              custom_text_ar: customTextAr,
              custom_text_en: customTextEn,
              exam_score_pct: examScorePct.trim() ? Number(examScorePct) : null,
            };

      const res = await apiFetch<{ certificate: CertificateRecord }>('/api/admin/certificates', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify(lang === 'ar' ? 'تم إصدار الشهادة بنجاح!' : 'Certificate issued successfully!', 'success');
      setPreviewCert(res.certificate);
      await loadData();
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setIssuing(false);
    }
  };

  const openEditCertificate = (cert: CertificateRecord) => {
    setEditingCert(cert);
    setEditStudentName(cert.student_name);
    setEditTitleAr(cert.course_title_ar);
    setEditTitleEn(cert.course_title_en);
    setEditInstructor(cert.instructor_name);
    setEditDate(cert.completion_date);
    setEditHeadingAr(cert.heading_ar || '');
    setEditHeadingEn(cert.heading_en || '');
    setEditTextAr(cert.custom_text_ar || '');
    setEditTextEn(cert.custom_text_en || '');
    setEditScorePct(typeof cert.exam_score_pct === 'number' ? String(cert.exam_score_pct) : '');
  };

  const handleSaveEditedCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCert) return;
    setSavingEdit(true);
    try {
      const res = await apiFetch<{ certificate: CertificateRecord }>(`/api/admin/certificates/${editingCert.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          student_name: editStudentName,
          course_title_ar: editTitleAr,
          course_title_en: editTitleEn,
          instructor_name: editInstructor,
          completion_date: editDate,
          heading_ar: editHeadingAr,
          heading_en: editHeadingEn,
          custom_text_ar: editTextAr,
          custom_text_en: editTextEn,
          exam_score_pct: editScorePct.trim() ? Number(editScorePct) : null,
        }),
      });
      setCertificates((prev) => prev.map((c) => (c.id === editingCert.id ? res.certificate : c)));
      setEditingCert(null);
      setPreviewCert(res.certificate);
      notify(lang === 'ar' ? 'تم تحديث كلام وبيانات الشهادة' : 'Certificate updated successfully', 'success');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteCertificate = async (cert: CertificateRecord) => {
    try {
      await apiFetch(`/api/admin/certificates/${cert.id}`, { method: 'DELETE' });
      notify(lang === 'ar' ? 'تم حذف الشهادة' : 'Certificate deleted', 'success');
      loadData();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const filteredCerts = certificates.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.student_name.toLowerCase().includes(q) ||
      c.certificate_code.toLowerCase().includes(q) ||
      c.course_title_ar.toLowerCase().includes(q) ||
      c.course_title_en.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-8">
      {/* Certificate Generator Form */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-600" />
              <span>{lang === 'ar' ? 'مولد الشهادات الرسمية' : 'Official Certificate Generator'}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'ar'
                ? 'حدّد الكلام الذي يُكتب داخل كل شهادة بحرية، مع تضمين اسم المنصة وشعارها الحاليين وتصدير PNG / PDF.'
                : 'Customize the wording written on every certificate, embedding your platform branding with PNG & PDF export.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <BrandLogo size={24} />
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{brandName}</span>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode('catalog')}
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
              mode === 'catalog'
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            {lang === 'ar' ? 'من طلاب ودورات المنصة' : 'Pick Registered Student & Course'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('custom');
              setSelectedStudentId('');
              setSelectedCourseId('');
            }}
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
              mode === 'custom'
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            {lang === 'ar' ? 'إصدار شهادة مخصصة مباشرة' : 'Custom Recipient & Course'}
          </button>
        </div>

        <form onSubmit={handleIssueCertificate} className="space-y-4">
          {mode === 'catalog' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'اختر الطالب (اختياري أو اكتب الاسم أدناه)' : 'Select Student (or type name below)'}
                </label>
                <select
                  value={selectedStudentId}
                  onChange={(e) => handleSelectStudent(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                >
                  <option value="">{lang === 'ar' ? '-- اختر طالب --' : '-- Choose Student --'}</option>
                  {(students || []).map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.full_name} ({s.email})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  {lang === 'ar' ? 'اختر الدورة التدريبية' : 'Select Course'}
                </label>
                <select
                  value={selectedCourseId}
                  onChange={(e) => handleSelectCourse(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                >
                  <option value="">{lang === 'ar' ? '-- اختر دورة --' : '-- Choose Course --'}</option>
                  {(courses || []).map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {lang === 'ar' ? c.title_ar : c.title_en}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'اسم الطالب على الشهادة *' : 'Recipient Name *'}
              </label>
              <input
                required
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: أحمد محمد علي' : 'e.g. Ahmed Mohamed'}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'اسم الدورة (بالعربية) *' : 'Course Title (Arabic) *'}
              </label>
              <input
                required
                value={courseTitleAr}
                onChange={(e) => setCourseTitleAr(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: أساسيات بايثون' : 'Arabic course title'}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'اسم الدورة (بالإنجليزية)' : 'Course Title (English)'}
              </label>
              <input
                dir="ltr"
                value={courseTitleEn}
                onChange={(e) => setCourseTitleEn(e.target.value)}
                placeholder="e.g. Python Foundations"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'اسم المعتمد / المحاضر' : 'Instructor / Signatory'}
              </label>
              <input
                value={instructorName}
                onChange={(e) => setInstructorName(e.target.value)}
                placeholder={brandName}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'تاريخ الإتمام' : 'Completion Date'}
              </label>
              <input
                type="date"
                dir="ltr"
                value={completionDate}
                onChange={(e) => setCompletionDate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                {lang === 'ar' ? 'درجة الاختبار % (اختياري)' : 'Exam Score % (Optional)'}
              </label>
              <input
                type="number"
                min="0"
                max="100"
                dir="ltr"
                value={examScorePct}
                onChange={(e) => setExamScorePct(e.target.value)}
                placeholder="95"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
          </div>

          {/* Custom Certificate Wording Section */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {lang === 'ar' ? 'تخصيص الكلام المكتوب في هذه الشهادة (اختياري)' : 'Custom Certificate Wording (Optional)'}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  {lang === 'ar' ? 'عنوان الشهادة الرئيسي بالعربية (افتراضي: شهادة إتمام دورة تدريبية)' : 'Arabic Heading (Optional)'}
                </label>
                <input
                  value={headingAr}
                  onChange={(e) => setHeadingAr(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: شهادة تفوق وتميّز برمجي' : 'Arabic Certificate Title'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  {lang === 'ar' ? 'عنوان الشهادة بالإنجليزية (افتراضي: Certificate of Completion)' : 'English Heading (Optional)'}
                </label>
                <input
                  dir="ltr"
                  value={headingEn}
                  onChange={(e) => setHeadingEn(e.target.value)}
                  placeholder="Certificate of Excellence"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  {lang === 'ar' ? 'الكلام المكتوب داخل الشهادة (بالعربية)' : 'Custom Body Text (Arabic)'}
                </label>
                <textarea
                  rows={2}
                  value={customTextAr}
                  onChange={(e) => setCustomTextAr(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'مثال: تقديراً لاجتيازه جميع الاختبارات والمشاريع العملية بتفوق في الدورة التدريبية:'
                      : 'Arabic text shown above course title'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  {lang === 'ar' ? 'الكلام المكتوب داخل الشهادة (بالإنجليزية)' : 'Custom Body Text (English)'}
                </label>
                <textarea
                  rows={2}
                  dir="ltr"
                  value={customTextEn}
                  onChange={(e) => setCustomTextEn(e.target.value)}
                  placeholder="For passing all required assessments and completing the practical projects of:"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={issuing}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{issuing ? '...' : (lang === 'ar' ? 'توليد وإصدار الشهادة' : 'Generate & Issue Certificate')}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Issued Certificates Registry */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
            {lang === 'ar' ? `سجل الشهادات المصدرة (${certificates.length})` : `Issued Certificates (${certificates.length})`}
          </h3>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'ar' ? 'بحث بالاسم أو رقم الشهادة...' : 'Search by name or code...'}
              className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
          {filteredCerts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {lang === 'ar' ? 'لا توجد شهادات مصدرة حتى الآن.' : 'No certificates issued yet.'}
            </div>
          ) : (
            <table className="w-full text-xs text-start">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                <tr>
                  <th className="p-3 font-semibold text-start">{lang === 'ar' ? 'رقم الشهادة' : 'Code'}</th>
                  <th className="p-3 font-semibold text-start">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                  <th className="p-3 font-semibold text-start">{lang === 'ar' ? 'الدورة والنص' : 'Course & Wording'}</th>
                  <th className="p-3 font-semibold text-start">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                  <th className="p-3 font-semibold text-end">{lang === 'ar' ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(filteredCerts || []).map((cert) => {
                  const snippet = lang === 'ar' ? cert.custom_text_ar : cert.custom_text_en;
                  return (
                    <tr key={cert.id}>
                      <td className="p-3 font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums" dir="ltr">
                        {cert.certificate_code}
                      </td>
                      <td className="p-3 font-semibold text-slate-900 dark:text-white">{cert.student_name}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-300 space-y-0.5">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {lang === 'ar' ? cert.course_title_ar : cert.course_title_en}
                        </div>
                        {(snippet || typeof cert.exam_score_pct === 'number') && (
                          <div className="text-[11px] text-slate-500 truncate max-w-xs">
                            {typeof cert.exam_score_pct === 'number' ? `${cert.exam_score_pct}%` : ''}
                            {typeof cert.exam_score_pct === 'number' && snippet ? ' · ' : ''}
                            {snippet || ''}
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-mono tabular-nums text-slate-500" dir="ltr">{cert.completion_date}</td>
                      <td className="p-3 text-end">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditCertificate(cert)}
                            title={lang === 'ar' ? 'تعديل الكلام والبيانات' : 'Edit Wording & Details'}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-blue-600 font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'تعديل الكلام' : 'Edit'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewCert(cert)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'عرض / تحميل' : 'View / Download'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCertificate(cert)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Edit Certificate Wording Modal */}
      {editingCert && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'تعديل الكلام وبيانات الشهادة' : 'Edit Certificate Wording & Details'}
                </h3>
                <div className="text-xs font-mono text-blue-600 dark:text-blue-400" dir="ltr">
                  {editingCert.certificate_code}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingCert(null)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedCertificate} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {lang === 'ar' ? 'اسم الطالب' : 'Student Name'}
                  </label>
                  <input
                    required
                    value={editStudentName}
                    onChange={(e) => setEditStudentName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {lang === 'ar' ? 'المعتمد / المحاضر' : 'Signatory'}
                  </label>
                  <input
                    value={editInstructor}
                    onChange={(e) => setEditInstructor(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {lang === 'ar' ? 'اسم الدورة (عربي)' : 'Course Title (Arabic)'}
                  </label>
                  <input
                    required
                    value={editTitleAr}
                    onChange={(e) => setEditTitleAr(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {lang === 'ar' ? 'اسم الدورة (إنجليزي)' : 'Course Title (English)'}
                  </label>
                  <input
                    dir="ltr"
                    value={editTitleEn}
                    onChange={(e) => setEditTitleEn(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {lang === 'ar' ? 'تاريخ الإتمام' : 'Completion Date'}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {lang === 'ar' ? 'درجة الاختبار % (اختياري)' : 'Exam Score % (Optional)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    dir="ltr"
                    value={editScorePct}
                    onChange={(e) => setEditScorePct(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {lang === 'ar' ? 'عنوان الشهادة (عربي)' : 'Custom Heading (Arabic)'}
                  </label>
                  <input
                    value={editHeadingAr}
                    onChange={(e) => setEditHeadingAr(e.target.value)}
                    placeholder={lang === 'ar' ? 'شهادة إتمام دورة تدريبية' : 'Arabic Heading'}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {lang === 'ar' ? 'عنوان الشهادة (إنجليزي)' : 'Custom Heading (English)'}
                  </label>
                  <input
                    dir="ltr"
                    value={editHeadingEn}
                    onChange={(e) => setEditHeadingEn(e.target.value)}
                    placeholder="Certificate of Completion"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {lang === 'ar' ? 'الكلام المكتوب في الشهادة (بالعربية)' : 'Custom Body Text (Arabic)'}
                </label>
                <textarea
                  rows={2}
                  value={editTextAr}
                  onChange={(e) => setEditTextAr(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {lang === 'ar' ? 'الكلام المكتوب في الشهادة (بالإنجليزية)' : 'Custom Body Text (English)'}
                </label>
                <textarea
                  rows={2}
                  dir="ltr"
                  value={editTextEn}
                  onChange={(e) => setEditTextEn(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCert(null)}
                  className="px-4 py-2 text-xs text-slate-500 cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {savingEdit ? '...' : (lang === 'ar' ? 'حفظ التعديلات ومعاينة' : 'Save & Preview')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {previewCert && (
        <CertificateModal certificate={previewCert} onClose={() => setPreviewCert(null)} />
      )}
    </div>
  );
};
