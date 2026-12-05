"use client";

import { useActionState } from "react";
import { login } from "./actions";
import { FormMessage, SubmitButton } from "@/components/client/modal-form";
import { PasswordInput } from "@/components/client/password-input";
import { Field } from "@/components/ui";

export function LoginForm({ next }: { next?: string }) {
  const [state, action] = useActionState(login, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Tên đăng nhập">
        <input name="username" autoComplete="username" required autoFocus className="field" />
      </Field>
      <Field label="Mật khẩu">
        <PasswordInput name="password" aria-label="Mật khẩu" autoComplete="current-password" required />
      </Field>
      <FormMessage state={state} />
      <SubmitButton className="mt-2 w-full">Đăng nhập</SubmitButton>
    </form>
  );
}
