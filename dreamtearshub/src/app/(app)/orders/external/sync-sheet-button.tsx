"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { syncExternalDayToAppsScript } from "../actions";

export function SyncSheetButton({ dateKey, configured }: { dateKey: string; configured: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string>("");

  if (!configured) return null;

  return (
    <div className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        className={buttonClass("outline")}
        onClick={() => {
          setMessage("");
          startTransition(async () => {
            const res = await syncExternalDayToAppsScript(dateKey);
            if ("error" in res && res.error) {
              setMessage(res.error);
            } else if ("pulled" in res) {
              setMessage(`Kéo ${res.pulled} đơn · Đẩy ${res.pushed} đơn (tab ${res.sheetName})`);
              router.refresh();
            }
          });
        }}
      >
        <RefreshCw className={pending ? "animate-spin" : ""} />
        {pending ? "Đang đồng bộ..." : "Đồng bộ Apps Script"}
      </button>
      {message ? <span className="text-xs text-muted">{message}</span> : null}
    </div>
  );
}
