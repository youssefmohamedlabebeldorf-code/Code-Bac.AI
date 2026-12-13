export type Language = 'ar' | 'en';
export type Theme = 'light' | 'dark';
export type UserRole = 'student' | 'supervisor' | 'super_admin';
export type EducationSystem = 'thanawiya' | 'baccalaureate';
export type AcademicYear = '1' | '2' | '3';
export type PermissionTier = 'full' | 'limited';
export type CodeLanguage = 'javascript' | 'html' | 'css' | 'python' | 'cpp';
export type PaymentMethod = 'vodafone_cash' | 'instapay';
export type PaymentStatus = 'pending' | 'approved' | 'rejected';

export interface SupervisorPermissions {
  manage_courses: boolean;
  manage_students: boolean;
  view_passwords: boolean;
  manage_payments: boolean;
  manage_supervisors: boolean;
  manage_settings: boolean;
}

export interface UserProfile {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_primary: boolean;
  is_blocked: boolean;
  permissions: SupervisorPermissions;
  birth_date?: string | null;
  phone?: string | null;
  guardian_phone?: string | null;
  education_system?: EducationSystem | null;
  academic_year?: AcademicYear | null;
  last_active_at?: string | null;
  deleted_at?: string | null;
  purge_at?: string | null;
  deletion_note?: string | null;
  approval_status?: 'approved' | 'pending' | 'rejected';
  created_at: string;
}

export interface AdminStudentRecord extends UserProfile {
  plain_password?: string | null;
  enrolled_course_ids: number[];
  completed_lessons_count: number;
  total_code_runs: number;
  courses_progress: {
    course_id: number;
    course_title_ar: string;
    course_title_en: string;
    completed_lessons: number;
    total_lessons: number;
    code_runs: number;
  }[];
}

export interface SupervisorRecord extends UserProfile {
  permission_tier: PermissionTier;
  plain_password?: string | null;
}

export interface SupervisorPasscode {
  id: number;
  code: string;
  label: string;
  permission_tier: PermissionTier;
  permissions: SupervisorPermissions;
  is_active: boolean;
  usage_count: number;
  created_at: string;
}

export interface Track {
  id: number;
  title_ar: string;
  title_en: string;
  description_ar: string;
  description_en: string;
  image_url: string;
  sort_order: number;
  created_at: string;
}

export type CoursePricingMode = 'free' | 'paid' | 'gift' | 'discount';
export type CourseScope = 'track' | 'general';
export type TargetYear = 'all' | '1' | '2' | '3';

export interface Course {
  id: number;
  track_id: number | null;
  course_scope?: CourseScope;
  target_year?: TargetYear;
  title_ar: string;
  title_en: string;
  description_ar: string;
  description_en: string;
  instructor_name: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  language_tag: 'javascript' | 'python' | 'html' | 'css' | 'cpp';
  is_free: boolean;
  price: number;
  pricing_mode: CoursePricingMode;
  discount_price: number;
  promo_expires_at: string | null;
  after_expiry_mode: 'paid' | 'free';
  after_expiry_price: number;
  effective_price?: number;
  image_url: string;
  is_published: boolean;
  has_certificate?: boolean;
  require_exam_pass?: boolean;
  min_exam_score_pct?: number;
  certificate_text_ar?: string;
  certificate_text_en?: string;
  certificate_status?: {
    has_certificate: boolean;
    require_exam_pass: boolean;
    min_exam_score_pct: number;
    total_exam_points: number;
    earned_exam_points: number;
    score_pct: number;
    has_pending_essay: boolean;
    lessons_completed: boolean;
    eligible: boolean;
    already_claimed: boolean;
    reason: 'disabled' | 'incomplete_lessons' | 'low_exam_score' | 'pending_grading' | 'eligible' | 'claimed';
  };
  lessons_count?: number;
  enrollments_count?: number;
  is_enrolled?: boolean;
  enrollment_type?: string | null;
  pending_payment?: boolean;
  completed_lessons?: number;
  created_at: string;
}

export interface IncomeSummary {
  dailyIncome: number;
  dailyCount: number;
  monthlyIncome: number;
  monthlyCount: number;
  totalIncome: number;
  totalCount: number;
  dailyBreakdown: { day: string; total: number; count: number }[];
  monthlyBreakdown: { month: string; total: number; count: number }[];
}

export type ExamQuestionType = 'mcq' | 'essay';

export interface LessonExamQuestion {
  id?: number;
  lesson_id?: number;
  order_index: number;
  question_type: ExamQuestionType;
  prompt_ar: string;
  prompt_en: string;
  options: string[];
  correct_option_index?: number;
  model_answer?: string;
  points: number;
}

export interface LessonExamSubmission {
  id: number;
  lesson_id: number;
  user_id: number;
  student_name?: string;
  student_email?: string;
  answers: Record<string, number | string>;
  mcq_score: number;
  mcq_total: number;
  essay_score: number | null;
  essay_total: number;
  admin_feedback: string;
  status: 'submitted' | 'graded';
  submitted_at: string;
  graded_at?: string | null;
}

export interface Lesson {
  id: number;
  course_id: number;
  order_index: number;
  title_ar: string;
  title_en: string;
  content_ar: string;
  content_en: string;
  video_url: string;
  attachment_name?: string;
  attachment_data?: string;
  duration_minutes: number;
  code_language: CodeLanguage;
  starter_code: string;
  solution_code: string;
  is_free_preview: boolean;
  require_previous?: boolean;
  unlock_after_days?: number;
  lock_reason?: 'paid' | 'previous_lesson' | 'scheduled_day' | null;
  unlock_in_days?: number;
  completed?: boolean;
  last_code?: string | null;
  code_runs?: number;
  exam_questions?: LessonExamQuestion[];
  exam_submission?: LessonExamSubmission | null;
  created_at: string;
}

export interface PaymentRequest {
  id: number;
  user_id: number;
  course_id: number;
  student_name?: string;
  student_email?: string;
  student_phone?: string;
  course_title_ar?: string;
  course_title_en?: string;
  amount: number;
  method: PaymentMethod;
  sender_account: string;
  screenshot_data: string;
  status: PaymentStatus;
  admin_note: string;
  reviewed_by?: number | null;
  created_at: string;
  reviewed_at?: string | null;
}

export interface PlatformSettings {
  platform_name_ar: string;
  platform_name_en: string;
  platform_logo: string;
  vodafone_cash_number: string;
  instapay_address: string;
  instapay_name: string;
  whatsapp_support: string;
  telegram_support: string;
  require_student_approval?: boolean;
  default_support_assignee_id?: string;
}

export interface AdminNotification {
  id: number;
  type: string;
  user_id: number | null;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  is_read: boolean;
  approval_status?: 'approved' | 'pending' | 'rejected' | null;
  created_at: string;
}

export interface CertificateRecord {
  id: number;
  certificate_code: string;
  user_id: number | null;
  course_id: number | null;
  student_name: string;
  course_title_ar: string;
  course_title_en: string;
  instructor_name: string;
  completion_date: string;
  issued_by: string;
  heading_ar?: string;
  heading_en?: string;
  custom_text_ar?: string;
  custom_text_en?: string;
  exam_score_pct?: number | null;
  created_at: string;
}

export interface PasswordResetRequest {
  id: number;
  user_id: number;
  role: 'student' | 'supervisor';
  identifier: string;
  contact_phone: string;
  note: string;
  status: 'pending' | 'resolved' | 'dismissed';
  full_name?: string;
  email?: string;
  username?: string;
  phone?: string;
  created_at: string;
  resolved_at?: string | null;
}

export interface SupervisorOtpNotice {
  id: number;
  user_id: number;
  full_name: string;
  username: string;
  email: string;
  code: string | null;
  expires_at: string;
  created_at: string;
}

export interface SupervisorActivityLog {
  id: number;
  actor_id: number;
  actor_username: string;
  actor_name: string;
  actor_role: UserRole;
  action_type: string;
  target_type: string;
  target_id: number | null;
  summary_ar: string;
  summary_en: string;
  created_at: string;
}

export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'pending' | 'in_progress' | 'completed';
export type ChatMessageType = 'text' | 'image' | 'file' | 'code';

export interface SupervisorTask {
  id: number;
  assigned_to: number;
  assigned_by: number;
  assignee_name?: string;
  assignee_username?: string;
  assigner_name?: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  due_date: string | null;
  supervisor_note: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffChatMessage {
  id: number;
  sender_id: number;
  recipient_id: number | null;
  sender_name: string;
  sender_username: string;
  sender_role: UserRole;
  message_type: ChatMessageType;
  body: string;
  attachment_name: string;
  attachment_data: string;
  is_read: boolean;
  created_at: string;
}

export interface StaffDirectoryMember {
  id: number;
  full_name: string;
  username: string;
  role: UserRole;
  is_primary: boolean;
  is_blocked: boolean;
  phone?: string | null;
  email?: string | null;
  last_message_preview?: string | null;
  last_message_at?: string | null;
  open_tasks_count?: number;
}

export interface SupportThread {
  id: number;
  student_id: number;
  student_name: string;
  student_phone: string | null;
  student_email: string;
  education_system?: EducationSystem | null;
  academic_year?: AcademicYear | null;
  assigned_supervisor_id: number | null;
  assigned_supervisor_name: string | null;
  assigned_supervisor_username: string | null;
  status: 'open' | 'resolved';
  last_message_preview: string;
  last_message_at: string;
  unread_for_staff: number;
  unread_for_student: number;
  created_at: string;
}

export interface SupportMessage {
  id: number;
  thread_id: number;
  sender_id: number;
  sender_name: string;
  sender_username: string;
  sender_role: UserRole;
  message_type: ChatMessageType;
  body: string;
  attachment_name: string;
  attachment_data: string;
  created_at: string;
}

export interface StudentNotification {
  id: number;
  user_id: number;
  sender_id: number | null;
  sender_name: string;
  batch_id: string;
  target_scope: 'student' | 'all' | 'year' | 'course';
  target_label_ar: string;
  target_label_en: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface SentStudentNotificationBatch {
  batch_id: string;
  sender_name: string;
  target_scope: 'student' | 'all' | 'year' | 'course';
  target_label_ar: string;
  target_label_en: string;
  title: string;
  body: string;
  recipient_count: number;
  read_count: number;
  created_at: string;
}

