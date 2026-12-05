import type { Tone } from "@/lib/labels";

export type TaxonomyKind = "category" | "level";

export type TaxonomyItem = { id: number; name: string; tone: string | null; count: number };

export const LEVEL_TONES: { value: Tone; label: string }[] = [
  { value: "success", label: "Xanh lá" },
  { value: "ink", label: "Đen" },
  { value: "warning", label: "Cam" },
  { value: "danger", label: "Đỏ" },
  { value: "neutral", label: "Xám" },
];

export function toneOf(tone: string | null | undefined): Tone {
  return LEVEL_TONES.some((t) => t.value === tone) ? (tone as Tone) : "neutral";
}
