"use client";

import { useTransition } from "react";
import clsx from "clsx";
import type { Tone } from "@/lib/labels";

const toneClass: Record<Tone, string> = {
  neutral: "bg-canvas-soft text-muted",
  ink: "bg-ink text-white",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  accent: "bg-accent text-white",
};

export function InlineStatus({
  value,
  map,
  action,
  label = "Trạng thái",
}: {
  value: string;
  map: Record<string, { label: string; tone: Tone }>;
  action: (status: string) => Promise<unknown>;
  label?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <select
      aria-label={label}
      value={value}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value;
        start(async () => {
          await action(next);
        });
      }}
      className={clsx(
        "h-7 cursor-pointer appearance-none rounded-full border-0 px-3 text-xs font-semibold disabled:opacity-60",
        toneClass[map[value]?.tone ?? "neutral"],
      )}
    >
      {Object.entries(map).map(([key, v]) => (
        <option key={key} value={key} className="bg-canvas text-ink">
          {v.label}
        </option>
      ))}
    </select>
  );
}
