"use client";

import { useTransition } from "react";
import clsx from "clsx";
import { memberStatus } from "@/lib/labels";
import { setMemberStatus } from "../../actions";

const toneClass: Record<string, string> = {
  neutral: "bg-canvas-soft text-muted",
  warning: "bg-warning-soft text-warning",
  accent: "bg-accent text-white",
  success: "bg-success-soft text-success",
  danger: "bg-danger-soft text-danger",
  ink: "bg-ink text-white",
};

export function MemberStatusSelect({ id, value }: { id: number; value: string }) {
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Tiến độ"
      defaultValue={value}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value;
        start(() => setMemberStatus(id, next));
      }}
      className={clsx(
        "h-7 cursor-pointer appearance-none rounded-full border-0 px-3 text-xs font-semibold disabled:opacity-60",
        toneClass[memberStatus[value]?.tone ?? "neutral"],
      )}
    >
      {Object.entries(memberStatus).map(([key, v]) => (
        <option key={key} value={key} className="bg-canvas text-ink">
          {v.label}
        </option>
      ))}
    </select>
  );
}
