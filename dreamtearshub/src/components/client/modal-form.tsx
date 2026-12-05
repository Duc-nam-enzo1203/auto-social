"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { X } from "lucide-react";
import clsx from "clsx";
import type { ActionState } from "@/lib/forms";
import { buttonClass } from "@/components/ui";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function SubmitButton({ children, className, variant = "primary" }: { children: ReactNode; className?: string; variant?: "primary" | "outline" | "soft" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass(variant, "md", className)} aria-busy={pending}>
      {pending ? "Đang lưu…" : children}
    </button>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-sm bg-danger-soft px-4 py-3 text-sm text-danger">
        {state.error}
      </p>
    );
  }
  if (state.ok && state.message) {
    return <p className="rounded-sm bg-success-soft px-4 py-3 text-sm text-success">{state.message}</p>;
  }
  return null;
}

/** Inline form (no dialog) with error/success feedback. */
export function ActionForm({
  action,
  children,
  submitLabel = "Lưu",
  className,
  resetOnSuccess,
}: {
  action: Action;
  children: ReactNode;
  submitLabel?: string;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction] = useActionState(action, {});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok && resetOnSuccess) formRef.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <form ref={formRef} action={formAction} className={clsx("flex flex-col gap-4", className)}>
      {children}
      <FormMessage state={state} />
      <div>
        <SubmitButton>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}

export function ModalForm({
  title,
  description,
  trigger,
  triggerVariant = "primary",
  triggerSize = "md",
  triggerClassName,
  triggerLabel,
  action,
  children,
  submitLabel = "Lưu",
  width = 560,
}: {
  title: string;
  description?: string;
  trigger: ReactNode;
  triggerVariant?: "primary" | "outline" | "soft" | "ghost";
  triggerSize?: "sm" | "md";
  triggerClassName?: string;
  triggerLabel?: string;
  action: Action;
  children: ReactNode;
  submitLabel?: string;
  width?: number;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction] = useActionState(action, {});

  useEffect(() => {
    if (state.ok) {
      dialogRef.current?.close();
      formRef.current?.reset();
    }
  }, [state]);

  return (
    <>
      <button
        type="button"
        aria-label={triggerLabel}
        className={buttonClass(triggerVariant, triggerSize, triggerClassName)}
        onClick={() => dialogRef.current?.showModal()}
      >
        {trigger}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={undefined}
        className="m-auto max-h-[calc(100dvh-48px)] w-[calc(100vw-32px)] overflow-visible bg-transparent p-0 text-left font-normal backdrop:backdrop-blur-[2px]"
        style={{ maxWidth: width }}
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <div className="dialog-panel flex max-h-[calc(100dvh-48px)] flex-col rounded-md bg-canvas shadow-[0_24px_64px_-16px_rgb(20_20_20/0.28)]">
          <div className="flex items-start justify-between gap-4 px-7 pt-6 pb-4">
            <div>
              <h2 className="text-title font-semibold">{title}</h2>
              {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className={buttonClass("ghost", "sm", "-mr-2 size-9 px-0")}
              aria-label="Đóng"
            >
              <X />
            </button>
          </div>
          <form ref={formRef} action={formAction} className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-7 pb-2">{children}</div>
            <div className="flex flex-col gap-3 px-7 pt-4 pb-6">
              <FormMessage state={state} />
              <div className="flex justify-end gap-2">
                <button type="button" className={buttonClass("outline")} onClick={() => dialogRef.current?.close()}>
                  Hủy
                </button>
                <SubmitButton>{submitLabel}</SubmitButton>
              </div>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}
