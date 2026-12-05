"use client";

import { useState } from "react";
import clsx from "clsx";
import { Check, Copy } from "lucide-react";

/** Selectable text with a one-click copy button (for phone numbers, codes…). */
export function CopyText({ value, label = "Sao chép", className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <span className={clsx("inline-flex items-center gap-1", className)}>
      <span className="num select-all">{value}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={`${label} ${value}`}
        title={copied ? "Đã sao chép" : label}
        className="inline-flex size-5 items-center justify-center rounded text-faint transition-colors hover:bg-hairline hover:text-ink"
      >
        {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  );
}
