"use client";

import { getSupabase } from "./supabase";
import { branchFilter, branchProfileFilter, branchStamp } from "./branch";
import { fetchHolidayRanges } from "./db-holidays";
import type { Role } from "./types";

/* ============ Kiểu dữ liệu khớp bảng Supabase ============ */

export interface BranchRow {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
}

export interface CourseRow {
  id: string;
  name: string;
  level: string | null;
  total_sessions: number;
  description: string | null;
  created_at: string;
}

/** total_sessions = 0 → khóa tuỳ chỉnh số buổi (gia sư, theo nhu cầu HV): không giới hạn buổi. */
export function courseSessionsLabel(total: number | null | undefined): string {
  return total && total > 0 ? `${total} buổi` : "Số buổi tuỳ chỉnh";
}

export interface RoomRow {
  id: string;
  name: string;
  capacity: number | null;
}

/** Trạng thái học của học viên (cột `profiles.study_status`, migration 0030). */
export type StudyStatus = "studying" | "reserved" | "left";

export const STUDY_STATUS_LABELS: Record<StudyStatus, string> = {
  studying: "Đang học",
  reserved: "Bảo lưu",
  left: "Đã nghỉ",
};

export interface ProfileRow {
  id: string;
  user_id: string | null; // null = chưa có tài khoản đăng nhập
  name: string;
  email: string;
  role: Role;
  avatar: string | null;
  phone: string | null;
  student_code: string | null;
  address: string | null;
  note: string | null;
  /* --- 0030: hồ sơ học viên đầy đủ --- */
  dob: string | null; // ngày sinh
  enrolled_at: string | null; // ngày nhập học
  study_status: StudyStatus; // đang học / bảo lưu / đã nghỉ
  owner_id: string | null; // nhân viên phụ trách
  /* --- 0039: học viên đã nghỉ / bảo lưu --- */
  left_at: string | null; // ngày nghỉ / bắt đầu bảo lưu
  left_reason: string | null; // lý do nghỉ (danh mục ở db-alumni.ts)
  left_note: string | null;
  return_at: string | null; // bảo lưu đến ngày / ngày hẹn quay lại
  invite_code: string | null; // mã kích hoạt tài khoản (null = chưa cấp hoặc đã dùng)
  branch_id: string | null; // chi nhánh của hồ sơ (0026)
  created_at: string;
}

export interface ScheduleRow {
  id: string;
  weekday: number; // 0 = Chủ nhật
  start_time: string;
  end_time: string;
  room_id: string | null;
  teacher_id: string | null; // GV đứng buổi này trong tuần (null = theo GV chính của lớp)
  teacher?: Pick<ProfileRow, "id" | "name"> | null;
}

/** Một giáo viên của lớp: 'main' = GV chính (đồng bộ với classes.teacher_id). */
export interface ClassTeacherRow {
  teacher_id: string;
  role: "main" | "assistant";
  teacher: Pick<ProfileRow, "id" | "name"> | null;
}

export interface ClassRow {
  id: string;
  name: string;
  status: "planned" | "active" | "completed" | "cancelled";
  start_date: string | null;
  /** Ngày khóa hiện tại bắt đầu (lớp đã lên khóa mới, 0062); null = từ đầu lớp. */
  course_started_on: string | null;
  notes: string | null;
  course: Pick<CourseRow, "id" | "name" | "level" | "total_sessions"> | null;
  textbook: { id: string; name: string; level: string | null } | null;
  teacher: Pick<ProfileRow, "id" | "name"> | null;
  class_teachers: ClassTeacherRow[];
  class_schedules: ScheduleRow[];
  class_students: { count: number }[];
}

export interface ClassStudentRow {
  student_id: string;
  status: string;
  joined_at: string;
  student: Pick<ProfileRow, "id" | "name" | "email" | "phone" | "avatar">;
}

export const WEEKDAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export const LEVELS = ["HSK1", "HSK2", "HSK3", "HSK4", "HSK5", "HSK6", "KIDS", "GIAO_TIEP", "OTHER"];
export const LEVEL_LABELS: Record<string, string> = {
  HSK1: "HSK 1", HSK2: "HSK 2", HSK3: "HSK 3", HSK4: "HSK 4", HSK5: "HSK 5", HSK6: "HSK 6",
  YCT1: "YCT 1", YCT2: "YCT 2", YCT3: "YCT 3", YCT4: "YCT 4",
  KIDS: "Thiếu nhi", GIAO_TIEP: "Giao tiếp", OTHER: "Khác",
};
export const CLASS_STATUS_LABELS: Record<ClassRow["status"], string> = {
  planned: "Sắp mở",
  active: "Đang học",
  completed: "Đã kết thúc",
  cancelled: "Đã hủy",
};

export function formatSchedules(schedules: ScheduleRow[]): string {
  if (!schedules?.length) return "Chưa xếp lịch";
  return schedules
    .slice()
    .sort((a, b) => a.weekday - b.weekday)
    .map(
      (s) =>
        `${WEEKDAY_LABELS[s.weekday]} ${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)}` +
        (s.teacher ? ` (${s.teacher.name})` : ""),
    )
    .join(" · ");
}

/** Danh sách GV của lớp, GV chính đứng đầu. */
export function classTeachers(c: Pick<ClassRow, "teacher" | "class_teachers">): {
  id: string;
  name: string;
  isMain: boolean;
}[] {
  const rows = (c.class_teachers ?? [])
    .filter((t) => t.teacher)
    .map((t) => ({ id: t.teacher!.id, name: t.teacher!.name, isMain: t.role === "main" }));
  if (c.teacher && !rows.some((t) => t.id === c.teacher!.id)) {
    rows.unshift({ id: c.teacher.id, name: c.teacher.name, isMain: true });
  }
  return rows.sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.name.localeCompare(b.name));
}

/* ============ Dashboard ============ */

/** Số học viên đang chờ xếp buổi bù — dùng cho thẻ dashboard và badge menu. */
export async function fetchPendingMakeupCount(): Promise<number> {
  const { count, error } = await branchFilter(
    getSupabase()
      .from("makeup_credits")
      .select("id, student:profiles!makeup_credits_student_id_fkey!inner ( id )", { count: "exact", head: true })
      .eq("status", "pending"),
    "student.branch_id",
  );
  if (error) throw error;
  return count ?? 0;
}

export async function fetchDashboardStats() {
  const supabase = getSupabase();
  const byBranch = await branchProfileFilter();
  const [students, teachers, activeClasses, pendingMakeups] = await Promise.all([
    branchFilter(supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "student")),
    byBranch(supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "teacher")),
    branchFilter(supabase.from("classes").select("id", { count: "exact", head: true }).eq("status", "active")),
    fetchPendingMakeupCount(),
  ]);
  return {
    students: students.count ?? 0,
    teachers: teachers.count ?? 0,
    activeClasses: activeClasses.count ?? 0,
    pendingMakeups,
  };
}

/* ============ Khóa học ============ */

export async function fetchCourses(): Promise<CourseRow[]> {
  const { data, error } = await getSupabase()
    .from("courses").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function createCourse(input: Partial<CourseRow>) {
  const { error } = await getSupabase().from("courses").insert(input);
  if (error) throw error;
}

export async function updateCourse(id: string, input: Partial<CourseRow>) {
  const { error } = await getSupabase().from("courses").update(input).eq("id", id);
  if (error) throw error;
}

export async function deleteCourse(id: string) {
  const { error } = await getSupabase().from("courses").delete().eq("id", id);
  if (error) throw error;
}

/* ============ Phòng học & cơ sở ============ */

export async function fetchRooms(): Promise<RoomRow[]> {
  const { data, error } = await branchFilter(getSupabase().from("rooms").select("*")).order("name");
  if (error) throw error;
  return data;
}

export async function createRoom(input: { name: string; capacity?: number | null }) {
  const { error } = await getSupabase().from("rooms").insert({ ...input, ...branchStamp() });
  if (error) throw error;
}

export async function deleteRoom(id: string) {
  const { error } = await getSupabase().from("rooms").delete().eq("id", id);
  if (error) throw error;
}

export async function fetchBranches(): Promise<BranchRow[]> {
  const { data, error } = await getSupabase().from("branches").select("*").order("name");
  if (error) throw error;
  return data;
}

/* ============ Người dùng ============ */

export async function fetchProfilesByRole(role: Role): Promise<ProfileRow[]> {
  const byBranch = await branchProfileFilter();
  const { data, error } = await byBranch(getSupabase().from("profiles").select("*").eq("role", role))
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

/** Hồ sơ một vai trò ở MỌI chi nhánh (chọn tài khoản trùng để gộp). */
export async function fetchProfilesByRoleAllBranches(role: Role): Promise<ProfileRow[]> {
  const { data, error } = await getSupabase()
    .from("profiles").select("*").eq("role", role).order("name");
  if (error) throw error;
  return data;
}

/** Chỉ admin có quyền (RLS chặn các role khác). */
export async function updateProfileRole(userId: string, role: Role) {
  const { error } = await getSupabase().from("profiles").update({ role }).eq("id", userId);
  if (error) throw error;
}

/* ============ Lớp học ============ */

const CLASS_SELECT = `
  id, name, status, start_date, course_started_on, notes,
  course:courses ( id, name, level, total_sessions ),
  textbook:textbooks ( id, name, level ),
  teacher:profiles!classes_teacher_id_fkey ( id, name ),
  class_teachers ( teacher_id, role, teacher:profiles!class_teachers_teacher_id_fkey ( id, name ) ),
  class_schedules ( id, weekday, start_time, end_time, room_id, teacher_id, teacher:profiles!class_schedules_teacher_id_fkey ( id, name ) ),
  class_students ( count )
`;

export async function fetchClasses(): Promise<ClassRow[]> {
  const { data, error } = await branchFilter(
    getSupabase().from("classes").select(CLASS_SELECT),
  ).order("created_at", { ascending: false });
  if (error) throw error;
  return data as unknown as ClassRow[];
}

export async function fetchClass(id: string): Promise<ClassRow | null> {
  const { data, error } = await getSupabase()
    .from("classes").select(CLASS_SELECT).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as unknown as ClassRow | null;
}

export interface CreateClassInput {
  name: string;
  course_id: string | null;
  textbook_id: string | null;
  teacher_id: string | null;
  status: ClassRow["status"];
  start_date: string | null;
  schedules: ScheduleInput[];
}

/** Đổi giáo trình của lớp (null = bỏ gán). */
export async function updateClassTextbook(id: string, textbookId: string | null) {
  const { error } = await getSupabase()
    .from("classes").update({ textbook_id: textbookId }).eq("id", id);
  if (error) throw error;
}

/** Một khóa lớp đã học xong (ghi khi lên khóa mới, 0062). */
export interface ClassCourseHistoryRow {
  id: string;
  course_id: string | null;
  course_name: string | null;
  started_on: string | null;
  ended_on: string;
  sessions: number;
}

export async function fetchClassCourseHistory(classId: string): Promise<ClassCourseHistoryRow[]> {
  const { data, error } = await getSupabase()
    .from("class_course_history")
    .select("id, course_id, course_name, started_on, ended_on, sessions")
    .eq("class_id", classId)
    .order("ended_on");
  if (error) throw error;
  return data as ClassCourseHistoryRow[];
}

/**
 * Lớp lên khóa mới từ ngày `from`: khóa cũ vào lịch sử, buổi từ ngày đó đánh
 * lại số 1, 2, 3..., học viên đang học được ghi danh khóa mới. Trả về số buổi
 * đã đánh lại số.
 */
export async function advanceClassCourse(classId: string, courseId: string, from: string): Promise<number> {
  const { data, error } = await getSupabase().rpc("advance_class_course", {
    p_class_id: classId,
    p_course_id: courseId,
    p_from: from,
  });
  if (error) throw error;
  return (data ?? 0) as number;
}

/** Đổi khóa học của lớp (null = bỏ gán). */
export async function updateClassCourse(id: string, courseId: string | null) {
  const { error } = await getSupabase()
    .from("classes").update({ course_id: courseId }).eq("id", id);
  if (error) throw error;
}

export async function createClass(input: CreateClassInput) {
  const supabase = getSupabase();
  const { schedules, ...classData } = input;
  const { data: cls, error } = await supabase
    .from("classes").insert({ ...classData, ...branchStamp() }).select("id").single();
  if (error) throw error;
  if (schedules.length) {
    const { error: schedErr } = await supabase
      .from("class_schedules")
      .insert(schedules.map((s) => ({ ...s, class_id: cls.id })));
    if (schedErr) throw schedErr;
  }
  return cls.id as string;
}

export async function updateClassStatus(id: string, status: ClassRow["status"]) {
  const { error } = await getSupabase().from("classes").update({ status }).eq("id", id);
  if (error) throw error;
}

export async function deleteClass(id: string) {
  const { error } = await getSupabase().from("classes").delete().eq("id", id);
  if (error) throw error;
}

/* ============ Học viên trong lớp ============ */

export async function fetchClassStudents(classId: string): Promise<ClassStudentRow[]> {
  const { data, error } = await getSupabase()
    .from("class_students")
    .select("student_id, status, joined_at, student:profiles!class_students_student_id_fkey ( id, name, email, phone, avatar )")
    .eq("class_id", classId)
    .order("joined_at");
  if (error) throw error;
  return data as unknown as ClassStudentRow[];
}

export async function addStudentToClass(classId: string, studentId: string) {
  const { error } = await getSupabase()
    .from("class_students").insert({ class_id: classId, student_id: studentId });
  if (error) throw error;
}

export async function removeStudentFromClass(classId: string, studentId: string) {
  const { error } = await getSupabase()
    .from("class_students").delete()
    .eq("class_id", classId).eq("student_id", studentId);
  if (error) throw error;
}

/** Học viên trong các lớp một giáo viên phụ trách (kèm tên lớp). */
export interface TeacherStudentRow {
  student_id: string;
  status: string;
  student: Pick<ProfileRow, "id" | "name" | "email" | "phone" | "avatar" | "student_code">;
  class: { id: string; name: string } | null;
}

export async function fetchTeacherStudents(teacherId: string): Promise<TeacherStudentRow[]> {
  const { data, error } = await getSupabase()
    .from("class_students")
    .select(`
      student_id, status,
      student:profiles!class_students_student_id_fkey ( id, name, email, phone, avatar, student_code ),
      class:classes!inner ( id, name, teacher_id )
    `)
    .eq("class.teacher_id", teacherId)
    .eq("status", "active");
  if (error) throw error;
  return data as unknown as TeacherStudentRow[];
}

/** Học viên kèm số lớp đang tham gia (để lọc "chưa xếp lớp"). */
export interface StudentWithClasses extends ProfileRow {
  class_students: { count: number }[];
}

export async function fetchStudentsWithClassCount(): Promise<StudentWithClasses[]> {
  const { data, error } = await branchFilter(
    getSupabase()
      .from("profiles")
      .select("*, class_students!class_students_student_id_fkey ( count )")
      .eq("role", "student"),
  ).order("created_at", { ascending: false });
  if (error) throw error;
  return data as unknown as StudentWithClasses[];
}

/* ============ Đội ngũ & mã kích hoạt ============ */

// Bỏ các ký tự dễ nhầm (0/O, 1/I/L) để đọc mã qua điện thoại không sai
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateInviteCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export type TeamRole = "teacher" | "staff" | "accountant";

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  teacher: "Giáo viên",
  staff: "Nhân viên hành chính",
  accountant: "Kế toán",
};

/** Tạo hồ sơ giáo viên/nhân viên — mã GVKAT/NVKAT do trigger DB tự cấp. */
export async function createTeamProfile(input: {
  name: string;
  email?: string;
  phone?: string;
  role: TeamRole;
}): Promise<ProfileRow> {
  const { data, error } = await getSupabase()
    .from("profiles")
    .insert({
      name: input.name.trim(),
      email: input.email?.trim().toLowerCase() ?? "",
      phone: input.phone?.trim() || null,
      role: input.role,
      ...branchStamp(),
    })
    .select("*")
    .single();
  if (error) throw error;
  return data as ProfileRow;
}

/** Tạo hồ sơ học viên — mã HVKAT do trigger DB tự cấp. */
export async function createStudentProfile(input: {
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  note?: string;
  dob?: string | null;
  enrolled_at?: string | null;
  study_status?: StudyStatus;
  owner_id?: string | null;
  branch_id?: string | null;
}): Promise<ProfileRow> {
  const { data, error } = await getSupabase()
    .from("profiles")
    .insert({
      name: input.name.trim(),
      email: input.email?.trim().toLowerCase() ?? "",
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || null,
      note: input.note?.trim() || null,
      dob: input.dob || null,
      enrolled_at: input.enrolled_at || null,
      study_status: input.study_status ?? "studying",
      owner_id: input.owner_id || null,
      role: "student",
      ...branchStamp(),
      // Chọn tay ở form thì ưu tiên hơn chi nhánh đang xem
      ...(input.branch_id ? { branch_id: input.branch_id } : {}),
    })
    .select("*")
    .single();
  if (error) throw error;
  return data as ProfileRow;
}

/**
 * Cấp tài khoản đăng nhập cho hồ sơ (mã thành viên + mật khẩu mặc định)
 * qua API server /api/provision-account (chỉ staff/admin gọi được).
 */
export async function provisionAccount(profileId: string): Promise<{ code: string; already?: boolean }> {
  const res = await fetch("/api/provision-account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Không cấp được tài khoản, thử lại sau.");
  return body as { code: string; already?: boolean };
}

/** Cấp (hoặc cấp lại) mã kích hoạt cho hồ sơ chưa liên kết tài khoản. */
export async function issueInviteCode(profileId: string): Promise<string> {
  const supabase = getSupabase();
  for (let attempt = 0; ; attempt++) {
    const code = generateInviteCode();
    const { error } = await supabase
      .from("profiles").update({ invite_code: code }).eq("id", profileId);
    if (!error) return code;
    if (error.code === "23505" && attempt < 3) continue;
    throw error;
  }
}

export async function revokeInviteCode(profileId: string) {
  const { error } = await getSupabase()
    .from("profiles").update({ invite_code: null }).eq("id", profileId);
  if (error) throw error;
}

/** Nhập mã kích hoạt → nối tài khoản đang đăng nhập vào hồ sơ được cấp. */
export async function claimInvite(code: string): Promise<ProfileRow> {
  const { data, error } = await getSupabase().rpc("claim_invite", { code });
  if (error) throw error;
  return data as ProfileRow;
}

/* ============ Chi tiết & quản lý thành viên ============ */

export async function fetchProfile(id: string): Promise<ProfileRow | null> {
  const { data, error } = await getSupabase()
    .from("profiles").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as ProfileRow | null;
}

/** Các lớp học viên đang tham gia. */
export interface StudentClassRow {
  class_id: string;
  status: string;
  joined_at: string;
  class: {
    id: string;
    name: string;
    status: string;
    course: Pick<CourseRow, "name" | "level"> | null;
  } | null;
}

export async function fetchStudentClasses(studentId: string): Promise<StudentClassRow[]> {
  const { data, error } = await getSupabase()
    .from("class_students")
    .select("class_id, status, joined_at, class:classes ( id, name, status, course:courses ( name, level ) )")
    .eq("student_id", studentId)
    .order("joined_at", { ascending: false });
  if (error) throw error;
  return data as unknown as StudentClassRow[];
}

/** Tổng hợp điểm danh của một học viên. */
export async function fetchStudentAttendanceSummary(
  studentId: string,
): Promise<{ total: number; byStatus: Record<AttendanceStatus, number> }> {
  const { data, error } = await getSupabase()
    .from("attendance").select("status").eq("student_id", studentId);
  if (error) throw error;
  const byStatus: Record<AttendanceStatus, number> = {
    present: 0, absent_excused: 0, absent_unexcused: 0, makeup: 0,
  };
  for (const r of data as { status: AttendanceStatus }[]) byStatus[r.status]++;
  return { total: data.length, byStatus };
}

/** Đặt lại mật khẩu của thành viên về mặc định (API server, chỉ staff/admin). */
export async function resetMemberPassword(profileId: string): Promise<{ code: string }> {
  const res = await fetch("/api/member-admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reset-password", profileId }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Không đặt lại được mật khẩu.");
  return body as { code: string };
}

/** Xóa thành viên (hồ sơ + tài khoản đăng nhập). */
export async function deleteMember(profileId: string): Promise<void> {
  const res = await fetch("/api/member-admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "delete", profileId }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Không xóa được thành viên.");
}

/* ============ Cập nhật lớp: giáo viên & lịch tuần ============ */

/** Ngày hôm nay (giờ địa phương) dạng YYYY-MM-DD, lệch offsetDays ngày. */
export function todayISO(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Đổi GV phụ trách; tùy chọn gán luôn cho các buổi sắp tới chưa hoàn thành. */
export async function updateClassTeacher(
  classId: string,
  teacherId: string | null,
  updateUpcomingSessions: boolean,
) {
  const supabase = getSupabase();
  const { error } = await supabase.from("classes").update({ teacher_id: teacherId }).eq("id", classId);
  if (error) throw error;
  if (updateUpcomingSessions) await applyScheduleTeachers(classId);
}

export interface ApplyTeachersResult {
  updated: number;
  conflicts: string[]; // buổi không gán được vì GV đã bận giờ đó
}

/**
 * Gán GV cho các buổi sắp tới theo lịch tuần: buổi nào trong tuần có GV riêng
 * thì dùng GV đó, còn lại dùng GV chính của lớp.
 * Buổi trùng giờ GV (23P01) được bỏ qua và trả về trong `conflicts`.
 */
export async function applyScheduleTeachers(classId: string): Promise<ApplyTeachersResult> {
  const supabase = getSupabase();
  const [clsRes, schedRes, sessRes] = await Promise.all([
    supabase.from("classes").select("teacher_id").eq("id", classId).single(),
    supabase.from("class_schedules").select("weekday, start_time, teacher_id").eq("class_id", classId),
    supabase
      .from("sessions").select("id, date, start_time, teacher_id")
      .eq("class_id", classId).eq("status", "scheduled").gte("date", todayISO()),
  ]);
  if (clsRes.error) throw clsRes.error;
  if (schedRes.error) throw schedRes.error;
  if (sessRes.error) throw sessRes.error;

  const mainTeacher = clsRes.data.teacher_id as string | null;
  const byWeekday = new Map<string, string | null>();
  for (const s of schedRes.data ?? []) {
    byWeekday.set(`${s.weekday}|${s.start_time.slice(0, 5)}`, s.teacher_id ?? null);
    if (!byWeekday.has(`${s.weekday}`)) byWeekday.set(`${s.weekday}`, s.teacher_id ?? null);
  }

  let updated = 0;
  const conflicts: string[] = [];
  for (const sess of sessRes.data ?? []) {
    const weekday = new Date(sess.date + "T00:00:00").getDay();
    const key = `${weekday}|${sess.start_time.slice(0, 5)}`;
    const target = (byWeekday.has(key) ? byWeekday.get(key) : byWeekday.get(`${weekday}`)) ?? mainTeacher;
    if ((sess.teacher_id ?? null) === (target ?? null)) continue;
    const { error } = await supabase.from("sessions").update({ teacher_id: target }).eq("id", sess.id);
    if (!error) updated++;
    else if (error.code === "23P01") {
      conflicts.push(
        `${new Date(sess.date + "T00:00:00").toLocaleDateString("vi-VN")} ${sess.start_time.slice(0, 5)}`,
      );
    } else throw error;
  }
  return { updated, conflicts };
}

export interface ScheduleInput {
  weekday: number;
  start_time: string;
  end_time: string;
  room_id: string | null;
  /** GV dạy buổi này trong tuần; null = dùng GV chính của lớp. */
  teacher_id?: string | null;
}

/* ============ Nhiều giáo viên trong một lớp ============ */

/** Thêm GV vào lớp (không đổi GV chính). */
export async function addClassTeacher(classId: string, teacherId: string) {
  const { error } = await getSupabase()
    .from("class_teachers")
    .upsert({ class_id: classId, teacher_id: teacherId, role: "assistant" }, { onConflict: "class_id,teacher_id" });
  if (error) throw error;
}

/** Bỏ GV khỏi lớp. Nếu là GV chính thì gỡ luôn classes.teacher_id. */
export async function removeClassTeacher(classId: string, teacherId: string) {
  const supabase = getSupabase();
  const { data: cls, error: clsErr } = await supabase
    .from("classes").select("teacher_id").eq("id", classId).single();
  if (clsErr) throw clsErr;
  if (cls.teacher_id === teacherId) {
    const { error } = await supabase.from("classes").update({ teacher_id: null }).eq("id", classId);
    if (error) throw error;
  }
  const { error } = await supabase
    .from("class_teachers").delete().eq("class_id", classId).eq("teacher_id", teacherId);
  if (error) throw error;
  // Gỡ GV này khỏi các buổi trong lịch tuần đang gán cho họ
  const { error: schedErr } = await supabase
    .from("class_schedules").update({ teacher_id: null })
    .eq("class_id", classId).eq("teacher_id", teacherId);
  if (schedErr) throw schedErr;
}

/** Thay toàn bộ lịch tuần của lớp (sessions đã sinh không bị ảnh hưởng). */
export async function replaceClassSchedules(classId: string, schedules: ScheduleInput[]) {
  const supabase = getSupabase();
  const { error: delErr } = await supabase.from("class_schedules").delete().eq("class_id", classId);
  if (delErr) throw delErr;
  if (schedules.length) {
    const { error } = await supabase
      .from("class_schedules")
      .insert(schedules.map((s) => ({ ...s, class_id: classId })));
    if (error) throw error;
  }
}

/* ============ Buổi học (sessions) ============ */

export interface SessionRow {
  id: string;
  class_id: string | null; // null = buổi học bù độc lập, không gắn lớp
  session_no: number | null;
  date: string;
  start_time: string;
  end_time: string;
  status: "scheduled" | "completed" | "cancelled";
  type: "regular" | "makeup";
  note: string | null;
  /** Chuẩn bị trước buổi dạy (migration 0022) */
  slide_url: string | null;
  prep_note: string | null;
  /** Slide HTML chọn sẵn cho buổi (0069) — vào lớp mở đầu tiên */
  html_slide_id: string | null;
  room: Pick<RoomRow, "id" | "name"> | null;
  teacher: Pick<ProfileRow, "id" | "name"> | null;
  class: {
    id: string;
    name: string;
    course: Pick<CourseRow, "id" | "name" | "level" | "total_sessions"> | null;
    textbook: { id: string; name: string } | null;
  } | null;
}

export const SESSION_STATUS_LABELS: Record<SessionRow["status"], string> = {
  scheduled: "Sắp diễn ra",
  completed: "Đã hoàn thành",
  cancelled: "Đã hủy",
};

const SESSION_SELECT = `
  id, class_id, session_no, date, start_time, end_time, status, type, note, slide_url, prep_note, html_slide_id,
  room:rooms ( id, name ),
  teacher:profiles!sessions_teacher_id_fkey ( id, name ),
  class:classes ( id, name, course:courses ( id, name, level, total_sessions ), textbook:textbooks ( id, name ) )
`;

export async function fetchClassSessions(classId: string): Promise<SessionRow[]> {
  const { data, error } = await getSupabase()
    .from("sessions").select(SESSION_SELECT)
    .eq("class_id", classId)
    .order("date").order("start_time");
  if (error) throw error;
  return data as unknown as SessionRow[];
}

export async function fetchSession(id: string): Promise<SessionRow | null> {
  const { data, error } = await getSupabase()
    .from("sessions").select(SESSION_SELECT).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as unknown as SessionRow | null;
}

/** Các buổi GV dạy trong khoảng ngày [from, to] (bỏ buổi đã hủy). */
export async function fetchTeacherSessions(
  teacherId: string,
  from: string,
  to: string,
): Promise<SessionRow[]> {
  const { data, error } = await getSupabase()
    .from("sessions").select(SESSION_SELECT)
    .eq("teacher_id", teacherId)
    .neq("status", "cancelled")
    .gte("date", from).lte("date", to)
    .order("date").order("start_time");
  if (error) throw error;
  return data as unknown as SessionRow[];
}

export async function fetchTeacherClasses(teacherId: string): Promise<ClassRow[]> {
  const supabase = getSupabase();
  // Lớp GV phụ trách chính + lớp GV được thêm vào (class_teachers)
  const { data: links, error: linkErr } = await supabase
    .from("class_teachers").select("class_id").eq("teacher_id", teacherId);
  if (linkErr) throw linkErr;
  const ids = Array.from(new Set((links ?? []).map((l) => l.class_id as string)));
  const filter = ids.length
    ? `teacher_id.eq.${teacherId},id.in.(${ids.join(",")})`
    : `teacher_id.eq.${teacherId}`;
  const { data, error } = await supabase
    .from("classes").select(CLASS_SELECT).or(filter).order("name");
  if (error) throw error;
  return data as unknown as ClassRow[];
}

/** Sửa thông tin lớp (tên, ghi chú) — chỉ hành chính. */
export async function updateClassInfo(
  id: string,
  patch: { name?: string; notes?: string | null },
) {
  const { error } = await getSupabase().from("classes").update(patch).eq("id", id);
  if (error) throw error;
}

export interface UpdateSessionInput {
  date?: string;
  start_time?: string;
  end_time?: string;
  room_id?: string | null;
  teacher_id?: string | null;
  session_no?: number | null;
  note?: string | null;
  status?: SessionRow["status"];
}

/**
 * Sửa một buổi học (hành chính). Đổi ngày/giờ/hủy buổi sẽ kích hoạt trigger
 * `on_session_schedule_change` → tự báo cho HV của lớp + HV được xếp học bù.
 * Trùng phòng/GV nổ lỗi 23P01.
 */
export async function updateSession(id: string, patch: UpdateSessionInput) {
  const { error } = await getSupabase().from("sessions").update(patch).eq("id", id);
  if (error) throw error;
}

export async function updateSessionStatus(id: string, status: SessionRow["status"]) {
  const { error } = await getSupabase().from("sessions").update({ status }).eq("id", id);
  if (error) throw error;
}

export interface GenerateSessionsResult {
  created: number;
  skipped: number;
  conflicts: string[]; // mô tả các buổi bị trùng phòng/GV, không tạo được
  /** Số buổi theo lịch tuần rơi vào ngày nghỉ của trung tâm → đã né, sinh bù ra sau. */
  holidaySkipped: number;
}

/**
 * Sinh buổi học cho N tuần tới từ lịch tuần của lớp.
 * Buổi đã tồn tại (cùng ngày + giờ) thì bỏ qua; buổi trùng phòng/GV
 * (exclusion constraint 23P01) được gom lại trả về trong `conflicts`.
 * Ngày nghỉ của trung tâm (center_holidays, 0077) được né: mỗi ngày nghỉ
 * nới khoảng quét thêm 1 ngày nên buổi bị né được cộng ra sau kỳ nghỉ.
 */
export async function generateSessions(
  classId: string,
  weeks: number,
  /** Tạo tối đa bấy nhiêu buổi (vd chỉ sinh đủ số buổi còn thiếu của khóa). */
  limit?: number,
  /** true = sinh nối tiếp SAU buổi cuối đã có của khóa (nút "Sinh đủ N buổi còn thiếu"),
   *  không lấp chỗ trống trước đó (buổi đã xoá vì nghỉ lễ…). */
  afterLast = false,
): Promise<GenerateSessionsResult> {
  const supabase = getSupabase();
  const [clsRes, schedRes, existingRes] = await Promise.all([
    supabase
      .from("classes")
      .select("id, teacher_id, branch_id, start_date, course_started_on, course:courses ( name, total_sessions )")
      .eq("id", classId)
      .single(),
    supabase.from("class_schedules").select("weekday, start_time, end_time, room_id, teacher_id").eq("class_id", classId),
    supabase.from("sessions").select("date, start_time, session_no, status").eq("class_id", classId),
  ]);
  if (clsRes.error) throw clsRes.error;
  if (schedRes.error) throw schedRes.error;
  if (existingRes.error) throw existingRes.error;

  const schedules = schedRes.data ?? [];
  if (!schedules.length) {
    throw new Error("Lớp chưa có lịch tuần — nhập lịch trước khi sinh buổi học.");
  }

  const existingAll = existingRes.data ?? [];
  const existingKeys = new Set(existingAll.map((s) => `${s.date}|${s.start_time.slice(0, 5)}`));
  // Số buổi đánh tiếp theo KHÓA HIỆN TẠI (lớp đã lên khóa mới thì đếm lại từ 1)
  const courseFrom = (clsRes.data as { course_started_on: string | null }).course_started_on;
  const existing = existingAll.filter((s) => !courseFrom || s.date >= courseFrom);
  let nextNo = Math.max(existing.length, ...existing.map((s) => s.session_no ?? 0), 0) + 1;

  // Khóa đã đủ buổi thì không sinh thêm — phải lên khóa mới (DB cũng chặn, 0062)
  const course = (clsRes.data as unknown as { course: { name: string; total_sessions: number | null } | null }).course;
  if (course?.total_sessions) {
    const left = course.total_sessions - existing.filter((s) => s.status !== "cancelled").length;
    if (left <= 0) {
      throw new Error(
        `Khóa "${course.name}" đã đủ ${course.total_sessions} buổi. Bấm "Lên khóa mới" để sinh buổi cho khóa tiếp theo.`,
      );
    }
    limit = limit === undefined ? left : Math.min(limit, left);
  }

  // Duyệt từng ngày trong N tuần tới (từ hôm nay, lớp chưa khai giảng thì từ ngày khai giảng)
  const candidates: {
    date: string; start_time: string; end_time: string; room_id: string | null; teacher_id: string | null;
  }[] = [];
  const startDate = clsRes.data.start_date as string | null;
  const daysFromToday = (iso: string) =>
    Math.round((new Date(iso + "T00:00:00").getTime() - new Date(todayISO() + "T00:00:00").getTime()) / 86400000);
  let offset = startDate ? Math.max(0, daysFromToday(startDate)) : 0;
  if (afterLast) {
    const lastLive = existing
      .filter((s) => s.status !== "cancelled")
      .reduce<string | null>((m, s) => (!m || s.date > m ? s.date : m), null);
    if (lastLive) offset = Math.max(offset, daysFromToday(lastLive) + 1);
  }
  const holidays = await fetchHolidayRanges(
    (clsRes.data as { branch_id: string | null }).branch_id,
    todayISO(offset),
  );
  const isHoliday = (iso: string) => holidays.some((h) => iso >= h.start_date && iso <= h.end_date);
  let holidaySkipped = 0;
  const cursor = new Date();
  cursor.setDate(cursor.getDate() + offset);
  // Ngày nghỉ không tính vào N tuần → nới thêm, tối đa 1 năm để tránh lặp vô hạn
  let end = offset + weeks * 7;
  const hardEnd = end + 366;
  for (let i = offset; i < end; i++) {
    if (isHoliday(todayISO(i))) {
      holidaySkipped += schedules.filter((s) => s.weekday === cursor.getDay()).length;
      if (end < hardEnd) end++;
      cursor.setDate(cursor.getDate() + 1);
      continue;
    }
    for (const s of schedules) {
      if (s.weekday === cursor.getDay()) {
        candidates.push({
          date: todayISO(i),
          start_time: s.start_time,
          end_time: s.end_time,
          room_id: s.room_id,
          teacher_id: s.teacher_id ?? clsRes.data.teacher_id,
        });
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  candidates.sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));

  let created = 0;
  let skipped = 0;
  const conflicts: string[] = [];
  for (const c of candidates) {
    if (limit !== undefined && created >= limit) break;
    if (existingKeys.has(`${c.date}|${c.start_time.slice(0, 5)}`)) {
      skipped++;
      continue;
    }
    const { error } = await supabase.from("sessions").insert({
      class_id: classId,
      session_no: nextNo,
      ...c,
    });
    if (!error) {
      created++;
      nextNo++;
    } else if (error.code === "23505") {
      skipped++;
    } else if (error.code === "23P01") {
      conflicts.push(
        `${new Date(c.date + "T00:00:00").toLocaleDateString("vi-VN")} ${c.start_time.slice(0, 5)}–${c.end_time.slice(0, 5)}`,
      );
    } else {
      throw error;
    }
  }
  return { created, skipped, conflicts, holidaySkipped };
}

/** Một buổi sẽ được dời khi áp lịch tuần mới (migration 0055). */
export interface RescheduleRow {
  session_id: string;
  session_no: number | null;
  old_date: string;
  old_start: string;
  old_end: string;
  new_date: string;
  new_start: string;
  new_end: string;
  conflict: string | null; // trùng giờ GV/phòng với lớp khác
}

/**
 * Xếp lại các buổi chưa học (từ ngày `from`) theo lịch tuần hiện tại, giữ thứ tự buổi.
 * `apply = false` chỉ xem trước; `true` đổi thật + gửi 1 thông báo tổng hợp cho HV/PH.
 */
export async function rescheduleClassSessions(
  classId: string,
  from: string,
  apply: boolean,
): Promise<RescheduleRow[]> {
  const { data, error } = await getSupabase().rpc("reschedule_class_sessions", {
    p_class_id: classId,
    p_from: from,
    p_apply: apply,
  });
  if (error) throw error;
  return (data ?? []) as RescheduleRow[];
}

/**
 * Đổi ngày bắt đầu của lớp và xếp lại các buổi đã sinh từ ngày đó (migration 0057).
 * `apply = false` chỉ xem trước. Lớp đã có buổi đã học: `includeHeld = false` thì
 * DB báo lỗi; `true` thì dời cả buổi đã học, điểm danh/chấm công đi theo buổi (0072).
 */
export async function changeClassStartDate(
  classId: string,
  start: string,
  apply: boolean,
  includeHeld = false,
): Promise<RescheduleRow[]> {
  const { data, error } = await getSupabase().rpc("change_class_start_date", {
    p_class_id: classId,
    p_start: start,
    p_apply: apply,
    p_include_held: includeHeld,
  });
  if (error) throw error;
  return (data ?? []) as RescheduleRow[];
}

/** Xoá các buổi chưa học (chưa chấm công, chưa điểm danh); trả về số buổi đã xoá. */
export async function deleteUnheldSessions(ids: string[]): Promise<number> {
  const { data, error } = await getSupabase().rpc("delete_unheld_sessions", { p_session_ids: ids });
  if (error) throw error;
  return (data ?? 0) as number;
}

/** Tổng hợp buổi học theo lớp (view class_progress, migration 0055). */
export interface ClassProgressRow {
  class_id: string;
  first_date: string | null;
  last_date: string | null;
  done: number;
  past_pending: number;
  upcoming: number;
}

export async function fetchClassProgress(): Promise<Map<string, ClassProgressRow>> {
  const { data, error } = await getSupabase().from("class_progress").select("*");
  if (error) throw error;
  return new Map(((data ?? []) as ClassProgressRow[]).map((r) => [r.class_id, r]));
}

/* ============ Điểm danh ============ */

export type AttendanceStatus = "present" | "absent_excused" | "absent_unexcused" | "makeup";

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: "Có mặt",
  absent_excused: "Vắng có phép",
  absent_unexcused: "Vắng không phép",
  makeup: "Học bù",
};

export interface AttendanceRow {
  id: string;
  session_id: string;
  student_id: string;
  status: AttendanceStatus;
  note: string | null;
}

export async function fetchSessionAttendance(sessionId: string): Promise<AttendanceRow[]> {
  const { data, error } = await getSupabase()
    .from("attendance")
    .select("id, session_id, student_id, status, note")
    .eq("session_id", sessionId);
  if (error) throw error;
  return data as AttendanceRow[];
}

/** Lưu điểm danh cả buổi (upsert theo cặp buổi + học viên). */
export async function saveAttendance(
  sessionId: string,
  records: { student_id: string; status: AttendanceStatus; note?: string | null }[],
  markedBy: string,
) {
  if (!records.length) return;
  // Gộp trùng HV (dòng sau thắng) — upsert có 2 dòng cùng (buổi, HV) sẽ lỗi
  // "ON CONFLICT DO UPDATE command cannot affect row a second time".
  const unique = [...new Map(records.map((r) => [r.student_id, r])).values()];
  const { error } = await getSupabase()
    .from("attendance")
    .upsert(
      unique.map((r) => ({
        session_id: sessionId,
        student_id: r.student_id,
        status: r.status,
        note: r.note ?? null,
        marked_by: markedBy,
        marked_at: new Date().toISOString(),
      })),
      { onConflict: "session_id,student_id" },
    );
  if (error) throw error;
}

/* ============ Nhận xét sau buổi học ============ */

export interface SessionCommentRow {
  id: string;
  session_id: string;
  student_id: string;
  teacher_id: string;
  content: string;
  rating: number | null;
  /** Người viết (admin, GV lớp hoặc GV dạy thay) — hiện trong ô nhận xét. */
  author: { id: string; name: string } | null;
}

export async function fetchSessionComments(sessionId: string): Promise<SessionCommentRow[]> {
  const { data, error } = await getSupabase()
    .from("session_comments")
    .select("id, session_id, student_id, teacher_id, content, rating, author:profiles!session_comments_teacher_id_fkey ( id, name )")
    .eq("session_id", sessionId);
  if (error) throw error;
  return data as unknown as SessionCommentRow[];
}

export async function upsertSessionComment(input: {
  session_id: string;
  student_id: string;
  teacher_id: string;
  content: string;
  rating: number | null;
}) {
  const { error } = await getSupabase()
    .from("session_comments")
    .upsert(input, { onConflict: "session_id,student_id" });
  if (error) throw error;
}

/* ============ Học bù ============ */

export interface MakeupCreditRow {
  id: string;
  status: "pending" | "scheduled" | "attended" | "expired" | "cancelled" | "waived";
  note: string | null;
  created_at: string;
  student: Pick<ProfileRow, "id" | "name" | "phone" | "avatar" | "student_code">;
  missed_session: {
    id: string; date: string; start_time: string; end_time: string;
    class: { id: string; name: string } | null;
  } | null;
  makeup_session: {
    id: string; date: string; start_time: string; end_time: string;
    class: { id: string; name: string } | null;
  } | null;
  /** Ca bù học viên tự chọn khi đăng ký (0029) — mới là nguyện vọng. */
  preferred_session: {
    id: string; date: string; start_time: string; end_time: string;
    class: { id: string; name: string } | null;
  } | null;
}

export const MAKEUP_STATUS_LABELS: Record<MakeupCreditRow["status"], string> = {
  pending: "Chờ xếp bù",
  scheduled: "Đã xếp bù",
  attended: "Đã học bù",
  expired: "Hết hạn",
  cancelled: "Đã hủy",
  waived: "Không cần bù",
};

const MAKEUP_SELECT = `
  id, status, note, created_at,
  student:profiles!makeup_credits_student_id_fkey!inner ( id, name, phone, avatar, student_code ),
  missed_session:sessions!makeup_credits_missed_session_id_fkey ( id, date, start_time, end_time, class:classes ( id, name ) ),
  makeup_session:sessions!makeup_credits_makeup_session_id_fkey ( id, date, start_time, end_time, class:classes ( id, name ) ),
  preferred_session:sessions!makeup_credits_preferred_session_id_fkey ( id, date, start_time, end_time, class:classes ( id, name ) )
`;

export async function fetchMakeupCredits(statuses: MakeupCreditRow["status"][]): Promise<MakeupCreditRow[]> {
  const { data, error } = await branchFilter(
    getSupabase().from("makeup_credits").select(MAKEUP_SELECT).in("status", statuses),
    "student.branch_id",
  ).order("created_at", { ascending: false });
  if (error) throw error;
  return data as unknown as MakeupCreditRow[];
}

/** Học viên được xếp học bù vào buổi này (để GV điểm danh 'makeup'). */
export async function fetchMakeupForSession(sessionId: string): Promise<MakeupCreditRow[]> {
  const { data, error } = await getSupabase()
    .from("makeup_credits").select(MAKEUP_SELECT)
    .eq("makeup_session_id", sessionId)
    .in("status", ["scheduled", "attended"]);
  if (error) throw error;
  return data as unknown as MakeupCreditRow[];
}

/**
 * Tạo buổi học bù ĐỘC LẬP (không gắn lớp — migration 0015): hành chính
 * chọn ngày giờ, phòng, GV; điểm danh 'makeup' xong là buổi khép lại.
 * GV đứng buổi được tính công như buổi thường. Trả về id buổi mới.
 */
/**
 * Buổi phát sinh ngoài lịch cố định.
 *
 * - Có `class_id`: lớp học tăng buổi trong tuần → coi như buổi thường của lớp
 *   (`type: 'regular'`), danh sách điểm danh tự lấy học viên đang học của lớp.
 * - Không có `class_id`: buổi bù riêng, học viên xếp vào từ hàng chờ học bù.
 */
export async function createStandaloneMakeupSession(input: {
  date: string;
  start_time: string;
  end_time: string;
  room_id: string | null;
  teacher_id: string;
  class_id?: string | null;
  note?: string | null;
}): Promise<string> {
  const classId = input.class_id || null;
  const { data, error } = await getSupabase()
    .from("sessions")
    .insert({
      class_id: classId,
      type: classId ? "regular" : "makeup",
      status: "scheduled",
      date: input.date,
      start_time: input.start_time,
      end_time: input.end_time,
      room_id: input.room_id,
      teacher_id: input.teacher_id,
      note: input.note?.trim() || null,
      ...branchStamp(),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

/** Tên hiển thị của buổi: lớp, hoặc "Học bù riêng" với buổi độc lập. */
export function sessionClassLabel(s: { class: { name: string } | null; type?: string }): string {
  return s.class?.name ?? (s.type === "makeup" ? "Học bù riêng" : "?");
}

export async function scheduleMakeup(creditId: string, sessionId: string) {
  const { error } = await getSupabase()
    .from("makeup_credits")
    .update({ makeup_session_id: sessionId, status: "scheduled" })
    .eq("id", creditId);
  if (error) throw error;
}

/** Xếp nhiều lượt bù vào cùng một buổi một lần (cả lớp cùng nghỉ). */
export async function scheduleMakeupMany(creditIds: string[], sessionId: string) {
  if (!creditIds.length) return;
  const { error } = await getSupabase()
    .from("makeup_credits")
    .update({ makeup_session_id: sessionId, status: "scheduled" })
    .in("id", creditIds)
    .eq("status", "pending");
  if (error) throw error;
}

/** Đóng tay quyền học bù (GV quên điểm danh nhưng buổi đã học xong). */
export async function markMakeupAttended(creditId: string) {
  const { error } = await getSupabase()
    .from("makeup_credits")
    .update({ status: "attended" })
    .eq("id", creditId);
  if (error) throw error;
}

/**
 * "Không cần bù" (0071): rời hàng chờ, buổi vắng có phép vẫn trừ vào gói
 * học phí như buổi đã học. Lý do (tùy chọn) ghi vào note.
 */
export async function waiveMakeup(creditId: string, reason: string) {
  const { error } = await getSupabase()
    .from("makeup_credits")
    .update({ status: "waived", note: reason.trim() || null, waived_at: new Date().toISOString() })
    .eq("id", creditId)
    .eq("status", "pending");
  if (error) throw error;
}

/** Bỏ xếp bù, trả về trạng thái chờ. */
export async function resetMakeup(creditId: string) {
  const { error } = await getSupabase()
    .from("makeup_credits")
    .update({ makeup_session_id: null, status: "pending" })
    .eq("id", creditId);
  if (error) throw error;
}

/** Mọi buổi học trong khoảng ngày (cho thời khóa biểu tổng). */
export async function fetchSessionsInRange(from: string, to: string): Promise<SessionRow[]> {
  const { data, error } = await branchFilter(
    getSupabase().from("sessions").select(SESSION_SELECT).gte("date", from).lte("date", to),
  )
    .order("date").order("start_time")
    .limit(500);
  if (error) throw error;
  return data as unknown as SessionRow[];
}

/** Các buổi sắp tới (mọi lớp) để chọn xếp học bù. */
export async function fetchUpcomingSessions(): Promise<SessionRow[]> {
  const { data, error } = await branchFilter(
    getSupabase()
      .from("sessions").select(SESSION_SELECT)
      .eq("status", "scheduled")
      .gte("date", todayISO()),
  )
    .order("date").order("start_time")
    .limit(300);
  if (error) throw error;
  return data as unknown as SessionRow[];
}

/* ============ Thống kê chuyên cần ============ */

export interface AttendanceStats {
  total: number;
  byStatus: Record<AttendanceStatus, number>;
  byClass: {
    classId: string;
    className: string;
    total: number;
    attended: number; // present + makeup
  }[];
}

/** Gom điểm danh sinceDays ngày gần nhất, tính tỷ lệ chuyên cần theo lớp. */
export async function fetchAttendanceStats(sinceDays = 30): Promise<AttendanceStats> {
  const { data, error } = await branchFilter(
    getSupabase()
      .from("attendance")
      .select("status, session:sessions!inner ( date, class:classes ( id, name ) )")
      .gte("session.date", todayISO(-sinceDays)),
    "session.branch_id",
  );
  if (error) throw error;

  const rows = data as unknown as {
    status: AttendanceStatus;
    session: { date: string; class: { id: string; name: string } | null };
  }[];

  const byStatus: Record<AttendanceStatus, number> = {
    present: 0, absent_excused: 0, absent_unexcused: 0, makeup: 0,
  };
  const classMap = new Map<string, { className: string; total: number; attended: number }>();
  for (const r of rows) {
    byStatus[r.status]++;
    const cls = r.session.class;
    if (!cls) continue;
    const entry = classMap.get(cls.id) ?? { className: cls.name, total: 0, attended: 0 };
    entry.total++;
    if (r.status === "present" || r.status === "makeup") entry.attended++;
    classMap.set(cls.id, entry);
  }
  return {
    total: rows.length,
    byStatus,
    byClass: [...classMap.entries()]
      .map(([classId, v]) => ({ classId, ...v }))
      .sort((a, b) => b.total - a.total),
  };
}

/** Lỗi Supabase/Postgres → thông báo tiếng Việt gọn. */
export function dbErrorMessage(err: unknown): string {
  const e = err as { code?: string; message?: string };
  if (e?.code === "23505") return "Dữ liệu bị trùng (đã tồn tại bản ghi tương tự).";
  if (e?.code === "23P01") return "Trùng lịch: phòng học hoặc giáo viên đã có buổi khác cùng giờ.";
  if (e?.code === "42501" || e?.message?.includes("row-level security"))
    return "Bạn không có quyền thực hiện thao tác này.";
  return e?.message ?? "Có lỗi xảy ra, vui lòng thử lại.";
}
