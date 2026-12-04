"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, CalendarClock, Trash2 } from "lucide-react";
import { api, isoToVnLocal, vnLocalToIso } from "../../../lib/api";
import type { Match, Tournament } from "../../../lib/types";
import { Button, Card, Field, Modal, Notice } from "../../../components/ui";
import { useAdmin } from "./AdminContext";

/**
 * Sửa thông tin giải: tên, đường dẫn, địa điểm, giờ bắt đầu, số sân, phút/trận, phút nghỉ, giới hạn nội dung/VĐV.
 * Đổi số sân hoặc phút/trận mà còn trận đã xếp lịch chưa đánh → hỏi có xếp lại lịch không (sang trang Xếp lịch).
 */
export function TournamentInfoCard({ matches }: { matches: Match[] | null }) {
  const { t, busy, act } = useAdmin();
  const router = useRouter();
  const initial = {
    name: t.name, slug: t.slug, venue: t.venue ?? "", startsAt: isoToVnLocal(t.starts_at),
    courts: t.courts, slotMinutes: t.slot_minutes, restMinutes: t.rest_minutes ?? 10,
    maxCategoriesPerAthlete: t.max_categories_per_athlete ? String(t.max_categories_per_athlete) : "",
  };
  const [form, setForm] = useState(initial);
  const [askReschedule, setAskReschedule] = useState<number | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const numeric = k === "courts" || k === "slotMinutes" || k === "restMinutes";
    setForm((f) => ({ ...f, [k]: numeric ? Number(e.target.value) : e.target.value }));
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const capacityChanged = form.courts !== t.courts || form.slotMinutes !== t.slot_minutes;
    const maxCategoriesPerAthlete = form.maxCategoriesPerAthlete.trim() ? Number(form.maxCategoriesPerAthlete) : null;
    const ok = await act(() => api<Tournament>(`/tournaments/${t.id}`, {
      method: "PATCH",
      body: { name: form.name, slug: form.slug, venue: form.venue, startsAt: vnLocalToIso(form.startsAt), courts: form.courts, slotMinutes: form.slotMinutes, restMinutes: form.restMinutes, maxCategoriesPerAthlete },
    }), (r) => [
      "Đã lưu thông tin giải",
      r.shiftedSlots ? `${r.shiftedSlots} khung giờ trên lưới lịch đã dời theo giờ khai mạc mới` : "",
      r.unplacedMatches ? `${r.unplacedMatches} trận xếp ở sân bị bỏ đã về "Chưa xếp", hãy xếp lại trên lưới` : "",
    ].filter(Boolean).join(" — "));
    if (!ok) return;
    const waiting = (matches ?? []).filter((m) => ["pending", "scheduled"].includes(m.status) && m.scheduledAt && !m.calledAt).length;
    if (capacityChanged && waiting) setAskReschedule(waiting);
    if (form.slug !== t.slug) router.replace(`/t/${form.slug}/admin`);
  }

  return (
    <Card title="Thông tin giải" hint="Sửa tên, đường dẫn, giờ khai mạc, số sân; đổi số sân / phút mỗi trận nên xếp lại lịch.">
      <form onSubmit={save} className="grid gap-4">
        <Field label="Tên giải" required minLength={3} maxLength={200} value={form.name} onChange={set("name")} />
        <Field label="Đường dẫn (slug)" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} value={form.slug} onChange={set("slug")}
          hint={form.slug !== t.slug ? "Đổi đường dẫn: link cũ (đã gửi cho VĐV, mã QR…) sẽ không mở được nữa." : "Chữ thường, số và dấu gạch ngang."} />
        <Field label="Địa điểm" maxLength={200} value={form.venue} onChange={set("venue")} />
        <Field label="Bắt đầu (giờ Việt Nam)" type="datetime-local" required value={form.startsAt} onChange={set("startsAt")} />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Field label="Số sân" type="number" min={1} max={50} required value={form.courts} onChange={set("courts")} />
          <Field label="Phút / trận" type="number" min={5} max={240} required value={form.slotMinutes} onChange={set("slotMinutes")} />
          <Field label="Phút nghỉ giữa 2 trận" type="number" min={0} max={60} required value={form.restMinutes} onChange={set("restMinutes")} hint="VĐV vừa đánh xong được ưu tiên nghỉ; 0 = không cần" />
          <Field label="Nội dung tối đa / VĐV" type="number" min={1} max={20} placeholder="Không giới hạn" value={form.maxCategoriesPerAthlete} onChange={set("maxCategoriesPerAthlete")} hint="Bỏ trống = không giới hạn" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || !dirty}>Lưu thông tin</Button>
          {dirty && <Button variant="ghost" onClick={() => setForm(initial)}>Huỷ thay đổi</Button>}
        </div>
      </form>
      {askReschedule !== null && (
        <div role="alert" className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
          <p className="flex items-center gap-2 font-bold"><CalendarClock className="h-4 w-4" aria-hidden />Xếp lại lịch {askReschedule} trận chưa đánh?</p>
          <p className="mt-1">Lịch hiện tại được xếp theo số sân / phút mỗi trận cũ. Trận đã gọi vào sân hoặc đang đánh giữ nguyên.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href={`/t/${form.slug}/admin/schedule`} className="inline-flex min-h-11 items-center rounded-full bg-primary text-on-primary hover:bg-primary-hover px-4 text-sm font-bold">Xếp lại lịch</Link>
            <Button variant="ghost" onClick={() => setAskReschedule(null)}>Để sau</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/**
 * Vùng nguy hiểm: xoá giải (xoá mềm — khôi phục trong 7 ngày ở trang chủ, mục "Giải đã xoá").
 * Chỉ quản trị viên / người tạo giải; không xoá giải đang diễn ra; phải gõ lại đường dẫn để xác nhận.
 */
export function DangerZone() {
  const { t, busy, act } = useAdmin();
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  const [forceOpen, setForceOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!t.canDelete) return null;
  const ongoing = t.status === "ongoing";

  async function remove(force = false) {
    setError(null);
    try {
      await api(`/tournaments/${t.id}`, { method: "DELETE", body: force ? { force: true } : { confirmSlug: confirm } });
      router.push("/"); // trang chủ có mục "Giải đã xoá" để khôi phục
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section aria-labelledby="danger-h" className="rounded-2xl border-2 border-red-200 bg-surface p-5 sm:p-6">
      <h2 id="danger-h" className="flex items-center gap-2 text-lg font-bold text-red-700"><AlertTriangle className="h-5 w-5" aria-hidden />Vùng nguy hiểm</h2>
      <p className="mt-2 text-sm text-slate-600">
        <strong>Xoá giải</strong> cùng toàn bộ nội dung, đội, VĐV đăng ký, trận, biên bản, nhật ký và phân công trọng tài.
        Giải biến khỏi trang công khai ngay; <strong>khôi phục được trong 7 ngày</strong> (trang chủ → mục &quot;Giải đã xoá&quot;), sau đó xoá hẳn.
      </p>
      <div className="mt-4 grid gap-3 sm:max-w-md">
        {ongoing ? (
          <p className="rounded-2xl bg-slate-50 p-3 text-sm text-slate-700">
            Giải đang diễn ra — dùng nút <strong>Xoá không cần điều kiện</strong> bên dưới hoặc đổi trạng thái trước khi xoá thường.
          </p>
        ) : (
          <>
            <Field label={`Gõ "${t.slug}" để xác nhận`} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" spellCheck={false} />
            <Button variant="danger" disabled={busy || confirm !== t.slug} onClick={() => void act(() => remove(false), "Đã xoá giải")}>
              <Trash2 className="h-4 w-4" aria-hidden />Xoá giải
            </Button>
          </>
        )}
        <Button variant="danger" disabled={busy} onClick={() => setForceOpen(true)}>
          <Trash2 className="h-4 w-4" aria-hidden />Xoá không cần điều kiện
        </Button>
        {error && <Notice kind="error">{error}</Notice>}
      </div>
      <Modal open={forceOpen} onClose={() => setForceOpen(false)} title="Xoá giải không cần điều kiện?">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Xoá ngay giải <strong>{t.name}</strong> ({t.slug}) bất kể trạng thái hiện tại, không cần nhập lại đường dẫn.
            Giải vẫn có thể khôi phục trong 7 ngày tại mục <em>Giải đã xoá</em>.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setForceOpen(false)}>Huỷ</Button>
            <Button variant="primary" disabled={busy} onClick={async () => {
              setForceOpen(false);
              await act(() => remove(true), "Đã xoá giải");
            }}>
              <Trash2 className="h-4 w-4" aria-hidden />Xác nhận xoá ngay
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
