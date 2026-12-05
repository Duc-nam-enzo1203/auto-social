import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { DEFAULT_GEMINI_MODEL, getSettings, smtpConfigured } from "@/lib/settings";
import { Badge, Field, PageHeader, SectionTitle } from "@/components/ui";
import { ActionForm } from "@/components/client/modal-form";
import { saveAppSettings, saveAppsScript, saveGemini, saveSmtp, sendTestMail } from "./actions";

export const metadata: Metadata = { title: "Cài đặt app" };

export default async function SettingsPage() {
  const user = await requireAdmin();
  const settings = await getSettings();
  const configured = smtpConfigured(settings);

  return (
    <>
      <PageHeader title="Cài đặt app." description="Tên hiển thị, email gửi thông báo nhắc việc và AI đọc đơn." />

      <div className="grid max-w-[920px] gap-14">
        <section className="grid gap-6 md:grid-cols-[260px_minmax(0,1fr)]">
          <div>
            <SectionTitle title="Tên app." />
            <p className="text-sm text-muted">Hiện ở thanh menu, tab trình duyệt và tiêu đề email.</p>
          </div>
          <ActionForm action={saveAppSettings}>
            <Field label="Tên app" required>
              <input name="appName" defaultValue={settings.appName} required maxLength={60} className="field" />
            </Field>
          </ActionForm>
        </section>

        <section className="grid gap-6 border-t border-hairline-soft pt-12 md:grid-cols-[260px_minmax(0,1fr)]">
          <div>
            <SectionTitle title="Email thông báo." />
            <p className="text-sm text-muted">
              Không bắt buộc. Khi có SMTP, mỗi tài khoản có email sẽ nhận bản tổng hợp nhắc việc mỗi ngày. Gmail: dùng smtp.gmail.com, cổng 465, bật SSL và mật khẩu ứng dụng.
            </p>
            <div className="mt-4">{configured ? <Badge tone="success">Đã cấu hình</Badge> : <Badge>Chưa cấu hình</Badge>}</div>
          </div>
          <div className="flex flex-col gap-10">
            <ActionForm action={saveSmtp}>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
                <Field label="Máy chủ SMTP">
                  <input name="smtpHost" defaultValue={settings.smtpHost} placeholder="smtp.gmail.com" className="field" />
                </Field>
                <Field label="Cổng">
                  <input name="smtpPort" defaultValue={settings.smtpPort} inputMode="numeric" className="field num" />
                </Field>
                <Field label="Tài khoản">
                  <input name="smtpUser" defaultValue={settings.smtpUser} autoComplete="off" className="field" />
                </Field>
                <Field label="Mật khẩu" hint={settings.smtpPass ? "Để trống nếu giữ nguyên" : undefined}>
                  <input name="smtpPass" type="password" autoComplete="new-password" placeholder={settings.smtpPass ? "••••••••" : ""} className="field" />
                </Field>
                <Field label="Email gửi đi" className="sm:col-span-2" hint="VD: MKT Manager <no-reply@shop.vn>">
                  <input name="smtpFrom" defaultValue={settings.smtpFrom} className="field" />
                </Field>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="smtpSecure" defaultChecked={settings.smtpSecure === "true"} className="mt-0.5 size-4 accent-ink" />
                <span>
                  Kết nối SSL/TLS ngay từ đầu
                  <span className="block text-xs text-muted">Cổng 465 luôn dùng SSL, cổng 587 luôn dùng STARTTLS, app tự chọn. Ô này chỉ áp dụng cho cổng khác.</span>
                </span>
              </label>
            </ActionForm>

            <ActionForm action={sendTestMail} submitLabel="Gửi thử">
              <Field label="Gửi email thử tới">
                <input name="to" type="email" defaultValue={user.email ?? ""} required className="field" />
              </Field>
            </ActionForm>
          </div>
        </section>

        <section className="grid gap-6 border-t border-hairline-soft pt-12 md:grid-cols-[260px_minmax(0,1fr)]">
          <div>
            <SectionTitle title="AI đọc đơn." />
            <p className="text-sm text-muted">
              Dùng Google Gemini cho trang Lên đơn nhanh khi dữ liệu dán vào không phải dạng bảng (tin nhắn, ghi chú tự do). Lấy key miễn phí tại{" "}
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-semibold underline">aistudio.google.com/apikey</a>.
            </p>
            <div className="mt-4">{settings.geminiApiKey ? <Badge tone="success">Đã có API key</Badge> : <Badge>Chưa cấu hình</Badge>}</div>
          </div>
          <ActionForm action={saveGemini}>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
              <Field label="Gemini API key" hint={settings.geminiApiKey ? "Để trống nếu giữ nguyên. Key mới sẽ được gọi thử trước khi lưu." : "Key sẽ được gọi thử trước khi lưu."}>
                <input
                  name="geminiApiKey"
                  type="password"
                  autoComplete="off"
                  placeholder={settings.geminiApiKey ? "••••••••" + settings.geminiApiKey.slice(-4) : "AIza…"}
                  className="field"
                />
              </Field>
              <Field label="Model" hint={`Mặc định ${DEFAULT_GEMINI_MODEL}`}>
                <input name="geminiModel" defaultValue={settings.geminiModel} placeholder={DEFAULT_GEMINI_MODEL} className="field" />
              </Field>
            </div>
            {settings.geminiApiKey ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="clearGeminiKey" className="size-4 accent-ink" />
                Xóa API key
              </label>
            ) : null}
          </ActionForm>
        </section>

        <section className="grid gap-6 border-t border-hairline-soft pt-12 md:grid-cols-[260px_minmax(0,1fr)]">
          <div>
            <SectionTitle title="Apps Script & Extension." />
            <p className="text-sm text-muted">
              Kết nối Google Apps Script Web App để đồng bộ Đơn ngoài lên Google Sheet, và cấu hình API Key cho Chrome Extension AutoSocial.
            </p>
            <div className="mt-4">
              {settings.appsScriptUrl ? <Badge tone="success">Đã kết nối Sheet</Badge> : <Badge>Chưa kết nối Sheet</Badge>}
            </div>
          </div>
          <ActionForm action={saveAppsScript}>
            <Field label="Google Apps Script Web App URL" hint="Dạng https://script.google.com/macros/s/.../exec">
              <input
                name="appsScriptUrl"
                defaultValue={settings.appsScriptUrl}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="field"
              />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="appsScriptAutoSync"
                defaultChecked={settings.appsScriptAutoSync === "true"}
                className="mt-0.5 size-4 accent-ink"
              />
              <span>
                Tự động đẩy đơn ngoài mới lên Google Sheet
                <span className="block text-xs text-muted">Khi lên đơn mới hoặc lên đơn nhanh, hệ thống tự động gọi Apps Script để ghi dòng mới (chống trùng theo SĐT).</span>
              </span>
            </label>
            <Field label="AutoSocial Extension API Key" hint="Dán key này vào ô Backend API Key trong Side Panel của Extension (Backend URL: http://localhost:3000)">
              <input
                name="autoSocialApiKey"
                defaultValue={settings.autoSocialApiKey}
                placeholder="Ví dụ: dt_autosocial_2026"
                className="field"
              />
            </Field>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
