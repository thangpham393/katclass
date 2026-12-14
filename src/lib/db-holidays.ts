"use client";

/**
 * NGÀY NGHỈ CỦA TRUNG TÂM (migration 0077) — nghỉ lễ, nghỉ Tết, nghỉ đột xuất.
 * Sinh buổi / xếp lại lịch đều né các ngày này; buổi bị né được cộng ra sau kỳ nghỉ.
 */

import { getSupabase } from "./supabase";
import { currentBranchId } from "./branch";

export interface HolidayRow {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  branch_id: string | null; // null = mọi chi nhánh
  note: string | null;
  created_at: string;
}

/** Ngày nghỉ áp cho chi nhánh `branchId` (gồm ngày nghỉ chung), kết thúc từ `from` trở đi. */
export async function fetchHolidayRanges(
  branchId: string | null,
  from: string,
): Promise<Pick<HolidayRow, "start_date" | "end_date">[]> {
  let q = getSupabase().from("center_holidays").select("start_date, end_date").gte("end_date", from);
  q = branchId ? q.or(`branch_id.is.null,branch_id.eq.${branchId}`) : q;
  const { data, error } = await q;
  if (error) {
    // Chưa chạy migration 0077 thì coi như không có ngày nghỉ
    if (error.code === "42P01" || error.code === "PGRST205") return [];
    throw error;
  }
  return data ?? [];
}

/** Danh sách ngày nghỉ (mới nhất trước) — hiện cả ngày nghỉ chung và của mọi chi nhánh. */
export async function fetchHolidays(): Promise<HolidayRow[]> {
  const { data, error } = await getSupabase()
    .from("center_holidays")
    .select("id, name, start_date, end_date, branch_id, note, created_at")
    .order("start_date", { ascending: false });
  if (error) throw error;
  return (data ?? []) as HolidayRow[];
}

/** Ngày nghỉ giao với [from, to] của chi nhánh đang xem (gồm ngày nghỉ chung) — cho thời khóa biểu. */
export async function fetchHolidaysInRange(from: string, to: string): Promise<HolidayRow[]> {
  const branchId = currentBranchId();
  let q = getSupabase()
    .from("center_holidays")
    .select("id, name, start_date, end_date, branch_id, note, created_at")
    .lte("start_date", to)
    .gte("end_date", from);
  if (branchId) q = q.or(`branch_id.is.null,branch_id.eq.${branchId}`);
  const { data, error } = await q.order("start_date");
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return [];
    throw error;
  }
  return (data ?? []) as HolidayRow[];
}

/** Ngày nghỉ (nếu có) chứa ngày `iso`. */
export function holidayOn(list: HolidayRow[] | null | undefined, iso: string): HolidayRow | undefined {
  return list?.find((h) => iso >= h.start_date && iso <= h.end_date);
}

export interface HolidayInput {
  name: string;
  start_date: string;
  end_date: string;
  branch_id: string | null;
  note?: string | null;
}

export async function createHoliday(input: HolidayInput): Promise<string> {
  const { data, error } = await getSupabase().from("center_holidays").insert(input).select("id").single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function updateHoliday(id: string, patch: Partial<HolidayInput>) {
  const { error } = await getSupabase().from("center_holidays").update(patch).eq("id", id);
  if (error) throw error;
}

/** Một lớp có buổi đã dời vì kỳ nghỉ (RPC remove_center_holiday, 0078). */
export interface HolidayRestoreRow {
  class_id: string;
  class_name: string;
  restorable: number;
  skipped: number;
  conflict: string | null;
  applied: boolean;
}

/**
 * Xoá ngày nghỉ và đưa các buổi đã dời vì kỳ nghỉ này về lịch cũ.
 * `apply = false` chỉ xem trước (không xoá). Lớp vướng trùng GV/phòng thì giữ nguyên.
 */
export async function removeHoliday(id: string, apply: boolean): Promise<HolidayRestoreRow[]> {
  const { data, error } = await getSupabase().rpc("remove_center_holiday", {
    p_holiday_id: id,
    p_apply: apply,
  });
  if (error) throw error;
  return (data ?? []) as HolidayRestoreRow[];
}

/** Một lớp có buổi rơi vào kỳ nghỉ (RPC apply_center_holiday). */
export interface HolidayImpactRow {
  class_id: string;
  class_name: string;
  in_holiday: number;
  moved: number;
  last_old: string | null;
  last_new: string | null;
  held_in_holiday: number;
  conflict: string | null;
  applied: boolean;
}

/**
 * Dời buổi CHƯA HỌC của các lớp đang nằm trong kỳ nghỉ ra sau kỳ nghỉ (giữ thứ tự).
 * `apply = false` chỉ xem trước. Lớp bị trùng giờ GV/phòng thì bỏ qua (conflict).
 */
export async function applyHoliday(id: string, apply: boolean): Promise<HolidayImpactRow[]> {
  const { data, error } = await getSupabase().rpc("apply_center_holiday", {
    p_holiday_id: id,
    p_apply: apply,
  });
  if (error) throw error;
  return (data ?? []) as HolidayImpactRow[];
}
