import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Đăng nhập" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const [{ next }, settings] = await Promise.all([searchParams, getSettings()]);

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section className="flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-16">
        <div className="flex items-center gap-2.5">
          <span className="squircle inline-flex size-9 items-center justify-center bg-ink text-sm font-[650] text-white">
            {settings.appName.slice(0, 1).toUpperCase()}
          </span>
          <span className="text-base font-[650]">{settings.appName}</span>
        </div>

        <div className="mx-auto w-full max-w-[380px] py-16">
          <h1 className="text-h2 font-[650]">Đăng nhập.</h1>
          <p className="mt-2 mb-8 text-base font-light text-muted">Dùng tài khoản admin cấp cho bạn.</p>
          <LoginForm next={typeof next === "string" ? next : undefined} />
        </div>

        <p className="text-xs text-faint">Quên mật khẩu? Nhờ admin đặt lại trong mục Tài khoản &amp; phân quyền.</p>
      </section>

      <section className="hidden p-4 lg:block">
        <div className="flex h-full flex-col justify-end overflow-hidden rounded-md bg-ink p-14 text-white">
          <p className="max-w-[16ch] text-[56px] leading-none font-[650]">Đơn, khách, KOC. Một chỗ.</p>
          <p className="mt-6 max-w-[44ch] text-lg font-light text-white/60">
            Tìm KOC bằng ID kênh TikTok và các mạng xã hội khác, theo dõi hàng mẫu theo chiến dịch, lên đơn ngoài theo ngày và không bỏ lỡ sinh nhật hay ngày sale nào.
          </p>
        </div>
      </section>
    </main>
  );
}
