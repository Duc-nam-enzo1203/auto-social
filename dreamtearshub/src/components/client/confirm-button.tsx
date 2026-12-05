"use client";

import { useTransition, type ReactNode } from "react";
import { buttonClass } from "@/components/ui";

/** Runs a bound server action after a native confirm prompt. */
export function ConfirmButton({
  action,
  message,
  children,
  label,
  variant = "danger",
  size = "sm",
  className,
}: {
  action: () => Promise<unknown>;
  message: string;
  children: ReactNode;
  label?: string;
  variant?: "danger" | "ghost" | "outline" | "soft" | "primary";
  size?: "sm" | "md";
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={pending}
      className={buttonClass(variant, size, className)}
      onClick={() => {
        if (!window.confirm(message)) return;
        startTransition(async () => {
          const result = await action();
          if (result && typeof result === "object" && "error" in result && result.error) {
            window.alert(String(result.error));
          }
        });
      }}
    >
      {children}
    </button>
  );
}
