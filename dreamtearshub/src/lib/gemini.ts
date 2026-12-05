import { DEFAULT_GEMINI_MODEL, getSettings } from "@/lib/settings";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 60_000;

type JsonSchema = Record<string, unknown>;

export class GeminiError extends Error {}

export async function geminiConfigured() {
  return Boolean((await getSettings()).geminiApiKey);
}

async function call(key: string, model: string, body: unknown) {
  const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  } | null;
  if (!res.ok) return { ok: false as const, status: res.status, message: data?.error?.message ?? `HTTP ${res.status}` };
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  return { ok: true as const, text, finish: data?.candidates?.[0]?.finishReason };
}

function parseJson(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  return JSON.parse(cleaned);
}

/** Asks Gemini for JSON matching `schema`. Falls back to the legacy responseSchema field for older models. */
export async function generateJson<T>(prompt: string, schema: JsonSchema, opts: { key?: string; model?: string } = {}): Promise<T> {
  const settings = await getSettings();
  const key = opts.key ?? settings.geminiApiKey;
  const model = opts.model ?? (settings.geminiModel || DEFAULT_GEMINI_MODEL);
  if (!key) throw new GeminiError("Chưa cấu hình Gemini API key trong Cài đặt app.");

  const contents = [{ role: "user", parts: [{ text: prompt }] }];
  let result = await call(key, model, {
    contents,
    generationConfig: { temperature: 0, responseFormat: { text: { mimeType: "application/json", schema } } },
  });
  if (!result.ok && result.status === 400 && /responseFormat|Unknown name|Invalid JSON payload/i.test(result.message)) {
    result = await call(key, model, {
      contents,
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: schema },
    });
  }
  if (!result.ok) throw new GeminiError(result.message);
  try {
    return parseJson(result.text) as T;
  } catch {
    throw new GeminiError(result.finish === "MAX_TOKENS" ? "Dữ liệu quá dài, hãy chia nhỏ để AI đọc." : "AI trả về dữ liệu không đọc được, thử lại.");
  }
}

/** Returns an error message, or null when the key and model work. */
export async function testGemini(key: string, model: string): Promise<string | null> {
  try {
    await generateJson<{ ok: boolean }>("Trả về {\"ok\": true}.", { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] }, { key, model });
    return null;
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") return "Hết thời gian chờ.";
    return error instanceof Error ? error.message : String(error);
  }
}
