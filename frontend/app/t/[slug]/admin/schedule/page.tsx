"use client";

import { PageHeader } from "../../../../components/ui";
import { ScheduleGrid } from "./ScheduleGrid";

export default function SchedulePage() {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Quản lý giải" title="Xếp lịch sân"
        desc="Lưới khung giờ × sân như bảng lịch Excel: BTC tự xếp từng trận vào ô. Sửa giờ hoặc độ dài một khung thì các khung sau trong ngày dời theo. Không VĐV nào đánh 2 sân cùng khung." />
      <ScheduleGrid />
    </div>
  );
}
