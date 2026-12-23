"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FilterX, Plus, School, Search, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select, Field } from "@/components/ui/select";
import { Empty } from "@/components/ui/empty";
import { LoadingRows, ErrorNote } from "@/components/ui/loading";
import {
  courseSessionsLabel,
  fetchClasses,
  fetchClassProgress,
  fetchCourses,
  fetchRooms,
  fetchProfilesByRole,
  createClass,
  dbErrorMessage,
  formatSchedules,
  WEEKDAY_LABELS,
  CLASS_STATUS_LABELS,
  LEVEL_LABELS,
} from "@/lib/db";
import { fetchTextbooks } from "@/lib/db-library";
import { useLoad } from "@/lib/use-load";
import { computeClassProgress, fmtDate } from "@/lib/class-progress";
import { Progress } from "@/components/ui/progress";

/**
 * Chuẩn hoá chuỗi để tìm kiếm: bỏ dấu tiếng Việt, gộp mọi khoảng trắng về
 * một dấu cách. Tên lớp nhập tay hay dính hai dấu cách (vd "HSK3 T3 T5  (16H-17H30)")
 * nên khớp chuỗi con nguyên xi sẽ trượt khi người dùng gõ một dấu cách.
 */
function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

/** Tách từ khoá: khớp khi lớp chứa ĐỦ các từ, không cần đúng thứ tự. */
function searchTerms(q: string): string[] {
  return normalize(q).split(" ").filter(Boolean);
}

/** Mọi GV của lớp: GV chính + GV phụ + GV đứng buổi trong tuần. */
function classTeacherIds(c: { teacher: { id: string } | null; class_teachers: { teacher_id: string }[]; class_schedules: { teacher_id: string | null }[] }): Set<string> {
  const ids = new Set<string>();
  if (c.teacher) ids.add(c.teacher.id);
  for (const t of c.class_teachers ?? []) ids.add(t.teacher_id);
  for (const s of c.class_schedules ?? []) if (s.teacher_id) ids.add(s.teacher_id);
  return ids;
}

export default function AdminClassesPage() {
  const { data: classes, loading, error, reload } = useLoad(fetchClasses);
  const rooms = useLoad(fetchRooms, []);
  const progress = useLoad(fetchClassProgress, []);
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");
  const [teacherId, setTeacherId] = useState("");   // "" = tất cả, "none" = chưa gán GV
  const [courseId, setCourseId] = useState("");
  const [status, setStatus] = useState("");
  const [weekday, setWeekday] = useState("");       // thứ trong tuần có buổi
  const [roomId, setRoomId] = useState("");

  // Danh sách lọc lấy ngay từ dữ liệu lớp (không cần query thêm)
  // Gom cả GV chính, GV phụ (class_teachers) và GV đứng buổi (class_schedules)
  const teacherOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of classes ?? []) {
      if (c.teacher) map.set(c.teacher.id, c.teacher.name);
      for (const ct of c.class_teachers ?? []) if (ct.teacher) map.set(ct.teacher.id, ct.teacher.name);
      for (const s of c.class_schedules ?? []) if (s.teacher) map.set(s.teacher.id, s.teacher.name);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [classes]);

  const courseOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of classes ?? []) if (c.course) map.set(c.course.id, c.course.name);
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [classes]);

  const activeFilters =
    (q.trim() ? 1 : 0) + [teacherId, courseId, status, weekday, roomId].filter(Boolean).length;

  const filtered = useMemo(() => {
    const terms = searchTerms(q);
    return (classes ?? []).filter((c) => {
      if (terms.length) {
        const hay = normalize(
          [c.name, c.teacher?.name, c.course?.name, ...(c.class_teachers ?? []).map((t) => t.teacher?.name)]
            .filter(Boolean)
            .join(" "),
        );
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      const teachers = classTeacherIds(c);
      if (teacherId === "none" ? teachers.size > 0 : teacherId && !teachers.has(teacherId)) return false;
      if (courseId && c.course?.id !== courseId) return false;
      if (status && c.status !== status) return false;
      if (weekday && !c.class_schedules.some((s) => String(s.weekday) === weekday)) return false;
      if (roomId && !c.class_schedules.some((s) => s.room_id === roomId)) return false;
      return true;
    });
  }, [classes, q, teacherId, courseId, status, weekday, roomId]);

  function clearFilters() {
    setQ("");
    setTeacherId("");
    setCourseId("");
    setStatus("");
    setWeekday("");
    setRoomId("");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Lớp & Lịch học</h1>
          <p className="mt-1 text-muted-foreground">
            {loading ? "Đang tải..." : `${classes?.length ?? 0} lớp trong hệ thống.`}
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" /> Tạo lớp
        </Button>
      </div>

      {error && <ErrorNote message={error} />}

      <Card>
        <CardContent className="space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full min-w-0 flex-1 sm:min-w-[240px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Tìm theo tên lớp, giáo viên, khóa học..."
                className="pl-9"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            {activeFilters > 0 && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <FilterX className="h-4 w-4" /> Xóa lọc ({activeFilters})
              </Button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">Tất cả giáo viên</option>
              {teacherOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              <option value="none">— Chưa gán giáo viên —</option>
            </Select>

            <Select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">Tất cả khóa học</option>
              {courseOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>

            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Mọi trạng thái</option>
              {(Object.keys(CLASS_STATUS_LABELS) as (keyof typeof CLASS_STATUS_LABELS)[]).map((k) => (
                <option key={k} value={k}>
                  {CLASS_STATUS_LABELS[k]}
                </option>
              ))}
            </Select>

            <Select value={weekday} onChange={(e) => setWeekday(e.target.value)}>
              <option value="">Học vào mọi thứ</option>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <option key={d} value={String(d)}>
                  Có buổi {WEEKDAY_LABELS[d]}
                </option>
              ))}
            </Select>

            <Select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">Mọi phòng học</option>
              {(rooms.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  Phòng {r.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="text-xs text-muted-foreground">
            {loading
              ? "Đang tải…"
              : `Hiện ${filtered.length}/${classes?.length ?? 0} lớp · ${filtered.reduce((n, c) => n + (c.class_students?.[0]?.count ?? 0), 0)} học viên`}
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <Card><LoadingRows rows={5} /></Card>
      ) : filtered.length === 0 ? (
        <Empty
          icon={School}
          title={activeFilters > 0 ? "Không có lớp nào khớp bộ lọc" : "Chưa có lớp học"}
          description={
            activeFilters > 0 ? "Thử bỏ bớt điều kiện lọc." : "Tạo lớp đầu tiên từ một khóa học có sẵn."
          }
        />
      ) : (
        <Card>
          <div className="hidden grid-cols-12 gap-3 border-b bg-muted/40 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground md:grid">
            <div className="md:col-span-3">Lớp</div>
            <div className="md:col-span-2">Lịch tuần</div>
            <div className="md:col-span-2">Giáo viên</div>
            <div className="md:col-span-3">Tiến độ</div>
            <div className="md:col-span-1">Sĩ số</div>
            <div className="md:col-span-1 text-right">Trạng thái</div>
          </div>
          <div className="divide-y">
            {filtered.map((c) => {
              const row = progress.data?.get(c.id);
              const p = computeClassProgress({
                total: c.course?.total_sessions,
                classStartDate: c.course_started_on ?? c.start_date,
                firstDate: row?.first_date ?? null,
                lastDate: row?.last_date ?? null,
                done: row?.done ?? 0,
                pastPending: row?.past_pending ?? 0,
                upcoming: row?.upcoming ?? 0,
                schedules: c.class_schedules,
              });
              return (
              <Link
                key={c.id}
                href={`/admin/classes/${c.id}`}
                className="grid grid-cols-1 items-center gap-2 px-4 py-3.5 transition-colors hover:bg-brand-50/40 sm:px-5 md:grid-cols-12 md:gap-3"
              >
                <div className="md:col-span-3 flex items-center gap-3">
                  <div className="zh grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">
                    {c.course?.level ? (LEVEL_LABELS[c.course.level] ?? c.course.level) : "—"}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{c.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{c.course?.name ?? "Chưa gắn khóa"}</div>
                  </div>
                </div>
                <div className="md:col-span-2 text-xs text-muted-foreground">{formatSchedules(c.class_schedules)}</div>
                <div className="md:col-span-2 text-sm">{c.teacher?.name ?? <span className="text-muted-foreground">Chưa có</span>}</div>
                <div className="md:col-span-3 min-w-0 text-xs">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">
                      {p.total ? `${p.learned}/${p.total} buổi` : `${p.learned} buổi đã học`}
                    </span>
                    {p.remaining !== null && <span className="text-muted-foreground">còn {p.remaining}</span>}
                  </div>
                  {p.total && <Progress value={p.learned} max={p.total} className="my-1 h-1.5" />}
                  <div className="text-muted-foreground" title={p.endProjected ? "Ngày kết thúc dự kiến theo lịch tuần" : undefined}>
                    {fmtDate(p.startDate)} → {fmtDate(p.endDate)}{p.endProjected && p.endDate ? " (dự kiến)" : ""}
                  </div>
                </div>
                <div className="md:col-span-1 text-sm font-semibold">{c.class_students?.[0]?.count ?? 0}</div>
                <div className="md:col-span-1 md:text-right">
                  <Badge variant={c.status === "active" ? "jade" : c.status === "planned" ? "gold" : "muted"}>
                    {CLASS_STATUS_LABELS[c.status]}
                  </Badge>
                </div>
              </Link>
              );
            })}
          </div>
        </Card>
      )}

      {creating && (
        <CreateClassModal
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

interface ScheduleDraft {
  weekday: number;
  start_time: string;
  end_time: string;
  room_id: string;
}

function CreateClassModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const courses = useLoad(fetchCourses);
  const rooms = useLoad(fetchRooms);
  const teachers = useLoad(() => fetchProfilesByRole("teacher"));
  const textbooks = useLoad(fetchTextbooks);

  const [name, setName] = useState("");
  const [courseId, setCourseId] = useState("");
  const [textbookId, setTextbookId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [schedules, setSchedules] = useState<ScheduleDraft[]>([
    { weekday: 1, start_time: "18:00", end_time: "19:30", room_id: "" },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function updateSchedule(i: number, patch: Partial<ScheduleDraft>) {
    setSchedules((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createClass({
        name: name.trim(),
        course_id: courseId || null,
        textbook_id: textbookId || null,
        teacher_id: teacherId || null,
        status: "planned",
        start_date: startDate || null,
        schedules: schedules.map((s) => ({
          weekday: s.weekday,
          start_time: s.start_time,
          end_time: s.end_time,
          room_id: s.room_id || null,
        })),
      });
      onSaved();
    } catch (err) {
      setError(dbErrorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Tạo lớp mới" className="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorNote message={error} />}
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Tên lớp" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="HSK1-K12 tối T2-T5" required />
          </Field>
          <Field label="Khóa học" hint={courses.data?.length === 0 ? "Chưa có khóa — tạo ở mục Khóa học trước." : undefined}>
            <Select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">— Chọn khóa —</option>
              {(courses.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({courseSessionsLabel(c.total_sessions)})</option>
              ))}
            </Select>
          </Field>
          <Field label="Giáo viên phụ trách" hint={teachers.data?.length === 0 ? "Gán role giáo viên trong Cài đặt → Phân quyền." : undefined}>
            <Select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">— Chọn giáo viên —</option>
              {(teachers.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Giáo trình" hint="Lớp học theo giáo trình nào — GV gán bài / giao bài tập sẽ chỉ thấy bài của giáo trình này.">
            <Select value={textbookId} onChange={(e) => setTextbookId(e.target.value)}>
              <option value="">— Chưa gán —</option>
              {(textbooks.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Ngày khai giảng">
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-sm font-medium">Lịch học hằng tuần</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setSchedules((prev) => [...prev, { weekday: 3, start_time: "18:00", end_time: "19:30", room_id: "" }])
              }
            >
              <Plus className="h-3.5 w-3.5" /> Thêm buổi
            </Button>
          </div>
          <div className="space-y-2">
            {schedules.map((s, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5">
                <Select
                  className="w-24"
                  value={s.weekday}
                  onChange={(e) => updateSchedule(i, { weekday: Number(e.target.value) })}
                >
                  {WEEKDAY_LABELS.map((label, idx) => (
                    <option key={idx} value={idx}>{label}</option>
                  ))}
                </Select>
                <Input
                  type="time"
                  className="w-28"
                  value={s.start_time}
                  onChange={(e) => updateSchedule(i, { start_time: e.target.value })}
                  required
                />
                <span className="text-muted-foreground">→</span>
                <Input
                  type="time"
                  className="w-28"
                  value={s.end_time}
                  onChange={(e) => updateSchedule(i, { end_time: e.target.value })}
                  required
                />
                <Select
                  className="w-36 flex-1"
                  value={s.room_id}
                  onChange={(e) => updateSchedule(i, { room_id: e.target.value })}
                >
                  <option value="">Phòng (tùy chọn)</option>
                  {(rooms.data ?? []).map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </Select>
                {schedules.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSchedules((prev) => prev.filter((_, idx) => idx !== i))}
                    className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-gold-50 hover:text-gold-700"
                    title="Xóa buổi"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>Hủy</Button>
          <Button type="submit" disabled={saving}>{saving ? "Đang tạo..." : "Tạo lớp"}</Button>
        </div>
      </form>
    </Modal>
  );
}
