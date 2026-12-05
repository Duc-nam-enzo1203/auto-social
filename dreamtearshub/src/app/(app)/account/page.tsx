import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PasswordInput } from "@/components/client/password-input";
import { Field, PageHeader, SectionTitle } from "@/components/ui";
import { ActionForm } from "@/components/client/modal-form";
import { changePassword, updateProfile } from "./actions";

export const metadata: Metadata = { title: "Tài khoản của tôi" };

export default async function AccountPage() {
  const user = await requireUser();

  return (
    <>
      <PageHeader title="Tài khoản của tôi." description={`Đăng nhập với @${user.username} · ${user.role === "ADMIN" ? "Admin" : "Marketing"}`} />

      <div className="grid max-w-[920px] gap-14">
        <section className="grid gap-6 md:grid-cols-[260px_minmax(0,1fr)]">
          <div>
            <SectionTitle title="Thông tin." />
            <p className="text-sm text-muted">Email dùng để nhận bản tổng hợp nhắc việc.</p>
          </div>
          <ActionForm action={updateProfile}>
            <Field label="Họ tên" required>
              <input name="name" defaultValue={user.name} required className="field" />
            </Field>
            <Field label="Email">
              <input name="email" type="email" defaultValue={user.email ?? ""} className="field" />
            </Field>
          </ActionForm>
        </section>

        <section className="grid gap-6 border-t border-hairline-soft pt-12 md:grid-cols-[260px_minmax(0,1fr)]">
          <SectionTitle title="Đổi mật khẩu." />
          <ActionForm action={changePassword} submitLabel="Đổi mật khẩu" resetOnSuccess>
            <Field label="Mật khẩu hiện tại" required>
              <PasswordInput name="current" aria-label="Mật khẩu hiện tại" required autoComplete="current-password" />
            </Field>
            <Field label="Mật khẩu mới" required hint="Tối thiểu 6 ký tự">
              <PasswordInput name="next" aria-label="Mật khẩu mới" required minLength={6} autoComplete="new-password" />
            </Field>
            <Field label="Nhập lại mật khẩu mới" required>
              <PasswordInput name="confirm" aria-label="Nhập lại mật khẩu mới" required minLength={6} autoComplete="new-password" />
            </Field>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
