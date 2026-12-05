import { cache } from "react";
import { db } from "@/lib/db";

export type AppSettings = {
  appName: string;
  smtpHost: string;
  smtpPort: string;
  smtpSecure: string;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  geminiApiKey: string;
  geminiModel: string;
  /** "DELIVERED" = only delivered orders earn points; "REVENUE" = every order counted in revenue. */
  loyaltyBasis: string;
  /** VND spent per loyalty point. */
  loyaltyAmountPerPoint: string;
  lastScanDate: string;
  appsScriptUrl: string;
  appsScriptAutoSync: string;
  autoSocialApiKey: string;
};

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const defaults: AppSettings = {
  appName: "MKT Manager",
  smtpHost: "",
  smtpPort: "587",
  smtpSecure: "false",
  smtpUser: "",
  smtpPass: "",
  smtpFrom: "",
  geminiApiKey: "",
  geminiModel: DEFAULT_GEMINI_MODEL,
  loyaltyBasis: "DELIVERED",
  loyaltyAmountPerPoint: "10000",
  lastScanDate: "",
  appsScriptUrl: "",
  appsScriptAutoSync: "false",
  autoSocialApiKey: "",
};

export const getSettings = cache(async (): Promise<AppSettings> => {
  const rows = await db.setting.findMany();
  const values = { ...defaults };
  for (const row of rows) {
    if (row.key in values) values[row.key as keyof AppSettings] = row.value;
  }
  return values;
});

export async function saveSettings(values: Partial<AppSettings>) {
  await db.$transaction(
    Object.entries(values).map(([key, value]) =>
      db.setting.upsert({
        where: { key },
        create: { key, value: String(value ?? "") },
        update: { value: String(value ?? "") },
      }),
    ),
  );
}

export function smtpConfigured(settings: AppSettings) {
  return Boolean(settings.smtpHost && settings.smtpFrom);
}
