"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { DEFAULT_GEMINI_MODEL, getSettings, saveSettings, smtpConfigured } from "@/lib/settings";
import { isValidAppsScriptUrl, testAppsScriptConnection } from "@/lib/apps-script";
import { testGemini } from "@/lib/gemini";
import { escapeHtml, sendMail } from "@/lib/mailer";
import { bool, failure, str, success, type ActionState } from "@/lib/forms";

export async function saveAppSettings(_state: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const appName = str(fd, "appName").slice(0, 60);
  if (!appName) return failure("Nhập tên app.");
  await saveSettings({ appName });
  revalidatePath("/", "layout");
  return success("Đã lưu tên app.");
}

export async function saveSmtp(_state: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const port = str(fd, "smtpPort") || "587";
  if (!/^\d{1,5}$/.test(port)) return failure("Cổng SMTP không hợp lệ.");
  const values = {
    smtpHost: str(fd, "smtpHost"),
    smtpPort: port,
    smtpSecure: bool(fd, "smtpSecure") ? "true" : "false",
    smtpUser: str(fd, "smtpUser"),
    smtpFrom: str(fd, "smtpFrom"),
  };
  const pass = str(fd, "smtpPass");
  await saveSettings(pass ? { ...values, smtpPass: pass } : values);
  revalidatePath("/settings");
  return success("Đã lưu cấu hình email.");
}

export async function saveGemini(_state: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const model = str(fd, "geminiModel") || DEFAULT_GEMINI_MODEL;
  if (!/^[a-z0-9.\-]{3,60}$/i.test(model)) return failure("Tên model không hợp lệ.");
  const key = str(fd, "geminiApiKey");
  const values = bool(fd, "clearGeminiKey") ? { geminiModel: model, geminiApiKey: "" } : key ? { geminiModel: model, geminiApiKey: key } : { geminiModel: model };
  if (key) {
    const error = await testGemini(key, model);
    if (error) return failure(`Không gọi được Gemini: ${error}`);
  }
  await saveSettings(values);
  revalidatePath("/settings");
  return success(key ? "Đã lưu và kiểm tra API key thành công." : "Đã lưu cấu hình AI.");
}

export async function sendTestMail(_state: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const to = str(fd, "to");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return failure("Nhập email nhận thử hợp lệ.");
  const settings = await getSettings();
  if (!smtpConfigured(settings)) return failure("Chưa cấu hình máy chủ SMTP và email gửi.");
  try {
    await sendMail(to, `[${settings.appName}] Email thử`, `<p>Cấu hình email của <strong>${escapeHtml(settings.appName)}</strong> hoạt động.</p>`, settings);
  } catch (error) {
    return failure(`Gửi thất bại: ${error instanceof Error ? error.message : String(error)}`);
  }
  return success(`Đã gửi email thử tới ${to}.`);
}

export async function saveAppsScript(_state: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const appsScriptUrl = str(fd, "appsScriptUrl");
  const appsScriptAutoSync = bool(fd, "appsScriptAutoSync") ? "true" : "false";
  const autoSocialApiKey = str(fd, "autoSocialApiKey");

  if (appsScriptUrl) {
    if (!isValidAppsScriptUrl(appsScriptUrl)) {
      return failure("URL Apps Script phải có dạng https://script.google.com/macros/s/.../exec");
    }
    const ping = await testAppsScriptConnection(appsScriptUrl);
    if (!ping.ok) {
      return failure(`Không kết nối được Apps Script: ${ping.error}`);
    }
    await saveSettings({
      appsScriptUrl,
      appsScriptAutoSync,
      ...(autoSocialApiKey ? { autoSocialApiKey } : {}),
    });
    revalidatePath("/settings");
    revalidatePath("/orders/external");
    return success(`Đã kết nối Sheet "${ping.sheetName || "Apps Script"}" (${ping.rows ?? 0} dòng).`);
  }

  await saveSettings({
    appsScriptUrl: "",
    appsScriptAutoSync: "false",
    ...(autoSocialApiKey ? { autoSocialApiKey } : {}),
  });
  revalidatePath("/settings");
  revalidatePath("/orders/external");
  return success("Đã lưu cấu hình kết nối.");
}
