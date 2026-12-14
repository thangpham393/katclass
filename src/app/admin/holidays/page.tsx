"use client";

import { useState } from "react";
import { CalendarRange, CalendarX2, MoveRight, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select, Field } from "@/components/ui/select";
import { LoadingRows, ErrorNote } from "@/components/ui/loading";
import { useBranch } from "@/components/shell/branch-provider";
import { dbErrorMessage, todayISO } from "@/lib/db";
import {
  applyHoliday,
  createHoliday,
  fetchHolidays,
  removeHoliday,
  type HolidayImpactRow,
  type HolidayRestoreRow,
  type HolidayRow,
} from "@/lib/db-holidays";
import { useLoad } from "@/lib/use-load";

const fmt = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};
const fmtShort = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
};
const dayCount = (h: Pick<HolidayRow, "start_date" | "end_date">) =>
  Math.round(
    (new Date(h.end_date + "T00:00:00").getTime() - new Date(h.start_date + "T00:00:00").getTime()) / 86400000,
  ) + 1;

export default function AdminHolidaysPage() {
  const { data, loading, error, reload } = useLoad(fetchHolidays);
  const { branches } = useBranch();
  const [impactFor, setImpactFor] = useState<HolidayRow | null>(null);
  const [removing, setRemoving] = useState<HolidayRow | null>(null);

  const today = todayISO();
  const upcoming = (data ?? []).filter((h) => h.end_date >= today).reverse(); // gần nhất trước
  const past = (data ?? []).filter((h) => h.end_date < today);
  const branchName = (id: string | null) =>
    id ? branches.find((b) => b.id === id)?.name ?? "Chi nhánh" : "Tất cả chi nhánh";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Ngày nghỉ lễ</h1>
        <p className="mt-1 text-muted-foreground">
          Nghỉ lễ, nghỉ Tết, nghỉ đột xuất của trung tâm. Khi sinh buổi học theo lịch tuần, các
          ngày này được bỏ qua và buổi bị bỏ được cộng ra sau kỳ nghỉ.
        </p>
      </div>

      <HolidayForm
        branches={branches}
        onCreated={(h) => {
          reload();
          setImpactFor(h);
        }}
      />

      {error && <ErrorNote message={error} />}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4 text-brand-600" /> Sắp tới & đang nghỉ
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
          {loading ? (
            <LoadingRows rows={3} className="p-0" />
          ) : upcoming.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Chưa có ngày nghỉ sắp tới.
            </p>
          ) : (
            <ul className="divide-y">
              {upcoming.map((h) => (
                <HolidayItem
                  key={h.id}
                  h={h}
                  branchName={branchName(h.branch_id)}
                  onImpact={() => setImpactFor(h)}
                  onDelete={() => setRemoving(h)}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {past.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base text-muted-foreground">Đã qua</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
            <ul className="divide-y">
              {past.map((h) => (
                <HolidayItem
                  key={h.id}
                  h={h}
                  branchName={branchName(h.branch_id)}
                  onDelete={() => setRemoving(h)}
                />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {impactFor && <ImpactModal holiday={impactFor} onClose={() => setImpactFor(null)} />}
      {removing && (
        <RemoveModal
          holiday={removing}
          onClose={() => setRemoving(null)}
          onRemoved={reload}
        />
      )}
    </div>
  );
}

function HolidayItem({
  h,
  branchName,
  onImpact,
  onDelete,
}: {
  h: HolidayRow;
  branchName: string;
  onImpact?: () => void;
  onDelete: () => void;
}) {
  const n = dayCount(h);
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{h.name}</div>
        <div className="text-sm text-muted-foreground">
          {h.start_date === h.end_date ? fmt(h.start_date) : `${fmt(h.start_date)} → ${fmt(h.end_date)}`}
          {" · "}
          {n} ngày
          {h.note && <> · {h.note}</>}
        </div>
      </div>
      <Badge variant={h.branch_id ? "outline" : "muted"}>{branchName}</Badge>
      {onImpact && (
        <Button size="sm" variant="outline" onClick={onImpact}>
          <MoveRight className="h-3.5 w-3.5" /> Dời buổi đã sinh
        </Button>
      )}
      <button
        onClick={onDelete}
        aria-label={`Xoá ${h.name}`}
        className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-gold-50 hover:text-gold-700"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </li>
  );
}

function HolidayForm({
  branches,
  onCreated,
}: {
  branches: { id: string; name: string }[];
  onCreated: (h: HolidayRow) => void;
}) {
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [branchId, setBranchId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const endDate = end || start;
  const invalid = !name.trim() || !start || endDate < start;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (invalid) return;
    setSaving(true);
    setErr(null);
    try {
      const input = {
        name: name.trim(),
        start_date: start,
        end_date: endDate,
        branch_id: branchId || null,
        note: note.trim() || null,
      };
      const id = await createHoliday(input);
      setName("");
      setStart("");
      setEnd("");
      setNote("");
      onCreated({ id, created_at: new Date().toISOString(), ...input });
    } catch (e2) {
      setErr(dbErrorMessage(e2));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarX2 className="h-4 w-4 text-brand-600" /> Thêm ngày nghỉ
        </CardTitle>
      </CardHeader>
      {err && <ErrorNote message={err} />}
      <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Tên kỳ nghỉ" required>
            <Input
              placeholder="Nghỉ Tết Nguyên đán"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Từ ngày" required>
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Đến ngày" hint="Để trống nếu chỉ nghỉ 1 ngày">
            <Input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
          </Field>
          <Field label="Áp dụng cho">
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">Tất cả chi nhánh</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label="Ghi chú">
              <Input placeholder="Không bắt buộc" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          <div className="flex items-end">
            <Button type="submit" className="w-full" disabled={saving || invalid}>
              <Plus className="h-4 w-4" /> Lưu ngày nghỉ
            </Button>
          </div>
        </form>
        {start && endDate < start && (
          <p className="mt-2 text-sm text-gold-700">Ngày kết thúc phải sau ngày bắt đầu.</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Xem trước + dời buổi chưa học của các lớp đang nằm trong kỳ nghỉ ra sau kỳ nghỉ. */
function ImpactModal({ holiday, onClose }: { holiday: HolidayRow; onClose: () => void }) {
  const preview = useLoad(() => applyHoliday(holiday.id, false), [holiday.id]);
  const [applying, setApplying] = useState(false);
  const [done, setDone] = useState<HolidayImpactRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const rows = done ?? preview.data ?? [];
  const movable = rows.filter((r) => r.in_holiday > 0 && !r.conflict);

  async function apply() {
    setApplying(true);
    setErr(null);
    try {
      setDone(await applyHoliday(holiday.id, true));
    } catch (e) {
      setErr(dbErrorMessage(e));
    } finally {
      setApplying(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Dời buổi học — ${holiday.name}`} className="max-w-3xl">
      <p className="text-sm text-muted-foreground">
        Các lớp có buổi <b>chưa học</b> rơi vào {fmt(holiday.start_date)}
        {holiday.end_date !== holiday.start_date && <> → {fmt(holiday.end_date)}</>}. Buổi trong kỳ
        nghỉ và các buổi sau đó được lùi theo lịch tuần, giữ nguyên thứ tự; HV/PH nhận thông báo
        đổi lịch.
      </p>
      {(preview.error || err) && <ErrorNote message={(err ?? preview.error)!} />}
      {preview.loading && !done ? (
        <LoadingRows rows={3} />
      ) : rows.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          Không lớp nào có buổi rơi vào kỳ nghỉ này. Lớp sinh buổi sau này sẽ tự né.
        </p>
      ) : (
        <div className="scroll-x mt-4">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-2 pr-2">Lớp</th>
                <th className="px-2 py-2 text-center">Buổi trong kỳ nghỉ</th>
                <th className="px-2 py-2 text-center">Số buổi dời</th>
                <th className="px-2 py-2">Buổi cuối</th>
                <th className="py-2 pl-2">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.class_id} className="border-t align-top">
                  <td className="py-2 pr-2 font-semibold">{r.class_name}</td>
                  <td className="px-2 py-2 text-center">
                    {r.in_holiday}
                    {r.held_in_holiday > 0 && (
                      <div className="text-xs text-gold-700">+{r.held_in_holiday} đã học / buổi bù</div>
                    )}
                  </td>
                  <td className="px-2 py-2 text-center">{r.moved}</td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {r.last_old && r.last_new ? (
                      <>
                        {fmtShort(r.last_old)} → <b>{fmtShort(r.last_new)}</b>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-2 pl-2">
                    {r.applied ? (
                      <Badge variant="jade">Đã dời</Badge>
                    ) : r.conflict ? (
                      <span className="text-xs text-destructive">Trùng lịch, xếp tay: {r.conflict}</span>
                    ) : r.in_holiday === 0 ? (
                      <span className="text-xs text-muted-foreground">
                        Chỉ còn buổi đã học / buổi bù — sửa tay nếu cần
                      </span>
                    ) : done ? (
                      <span className="text-xs text-muted-foreground">Không đổi</span>
                    ) : (
                      <Badge variant="muted">Sẽ dời</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          {done ? "Đóng" : "Để sau"}
        </Button>
        {!done && movable.length > 0 && (
          <Button onClick={apply} disabled={applying}>
            <MoveRight className="h-4 w-4" />
            {applying ? "Đang dời…" : `Dời buổi cho ${movable.length} lớp`}
          </Button>
        )}
      </div>
    </Modal>
  );
}

/** Xoá ngày nghỉ: xem trước các lớp sẽ học lại theo lịch cũ, rồi xoá + đưa buổi về. */
function RemoveModal({
  holiday,
  onClose,
  onRemoved,
}: {
  holiday: HolidayRow;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const preview = useLoad(() => removeHoliday(holiday.id, false), [holiday.id]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<HolidayRestoreRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const rows = done ?? preview.data ?? [];
  const restoreCount = rows.filter((r) => r.restorable > 0 && !r.conflict).length;

  async function confirmRemove() {
    setBusy(true);
    setErr(null);
    try {
      setDone(await removeHoliday(holiday.id, true));
      onRemoved();
    } catch (e) {
      setErr(dbErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Xoá ngày nghỉ — ${holiday.name}`} className="max-w-2xl">
      {done ? (
        <p className="text-sm text-emerald-700">
          Đã xoá ngày nghỉ.{" "}
          {restoreCount > 0
            ? `${restoreCount} lớp đã học lại theo lịch cũ, HV/PH được báo.`
            : "Không có buổi nào cần đưa về."}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Các buổi đã dời ra sau kỳ nghỉ này sẽ được đưa về đúng ngày giờ, phòng, GV cũ. Buổi đã
          học, đã đổi lịch sau đó hoặc ngày cũ đã qua thì giữ nguyên.
        </p>
      )}
      {(preview.error || err) && <ErrorNote message={(err ?? preview.error)!} />}
      {preview.loading && !done ? (
        <LoadingRows rows={2} />
      ) : rows.length === 0 ? (
        !done && (
          <p className="mt-4 rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">
            Chưa có buổi nào được dời vì kỳ nghỉ này — xoá không ảnh hưởng lịch học.
          </p>
        )
      ) : (
        <div className="scroll-x mt-4">
          <table className="w-full min-w-[30rem] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-2 pr-2">Lớp</th>
                <th className="px-2 py-2 text-center">Đưa về</th>
                <th className="px-2 py-2 text-center">Giữ nguyên</th>
                <th className="py-2 pl-2">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.class_id} className="border-t align-top">
                  <td className="py-2 pr-2 font-semibold">{r.class_name}</td>
                  <td className="px-2 py-2 text-center">{r.conflict ? 0 : r.restorable}</td>
                  <td className="px-2 py-2 text-center">{r.conflict ? r.restorable + r.skipped : r.skipped}</td>
                  <td className="py-2 pl-2">
                    {r.applied ? (
                      <Badge variant="jade">Đã đưa về</Badge>
                    ) : r.conflict ? (
                      <span className="text-xs text-destructive">Trùng lịch, sửa tay: {r.conflict}</span>
                    ) : r.restorable === 0 ? (
                      <span className="text-xs text-muted-foreground">Không còn buổi đưa về được</span>
                    ) : (
                      <Badge variant="muted">Sẽ đưa về</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          {done ? "Đóng" : "Huỷ"}
        </Button>
        {!done && !preview.loading && !preview.error && (
          <Button variant="destructive" onClick={confirmRemove} disabled={busy}>
            <Trash2 className="h-4 w-4" />
            {busy
              ? "Đang xoá…"
              : restoreCount > 0
                ? `Xoá & đưa ${restoreCount} lớp về lịch cũ`
                : "Xoá ngày nghỉ"}
          </Button>
        )}
      </div>
    </Modal>
  );
}
