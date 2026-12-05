"use client";

import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { scanNow } from "../occasion-actions";

export function ScanButton() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");

  return (
    <span className="inline-flex items-center gap-3">
      <span role="status" className="text-xs text-muted">{message}</span>
      <button
        type="button"
        disabled={pending}
        className={buttonClass("outline")}
        onClick={() =>
          startTransition(async () => {
            const result = await scanNow();
            setMessage(result.created ? `${result.created} nhắc việc mới.` : "Không có nhắc việc mới.");
          })
        }
      >
        <RefreshCw className={pending ? "animate-spin" : undefined} /> Quét lại
      </button>
    </span>
  );
}
