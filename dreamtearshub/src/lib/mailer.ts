import nodemailer from "nodemailer";
import { getSettings, smtpConfigured, type AppSettings } from "@/lib/settings";

/** 465 is implicit TLS; 587/25 start plain and upgrade via STARTTLS, so forcing TLS there fails with "wrong version number". */
function transport(settings: AppSettings) {
  const port = Number(settings.smtpPort) || 587;
  const secure = port === 465 ? true : port === 587 || port === 25 ? false : settings.smtpSecure === "true";
  return nodemailer.createTransport({
    host: settings.smtpHost,
    port,
    secure,
    requireTLS: port === 587,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    auth: settings.smtpUser ? { user: settings.smtpUser, pass: settings.smtpPass } : undefined,
  });
}

export async function sendMail(to: string, subject: string, html: string, settings?: AppSettings) {
  const config = settings ?? (await getSettings());
  if (!smtpConfigured(config)) return false;
  await transport(config).sendMail({ from: config.smtpFrom, to, subject, html });
  return true;
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
