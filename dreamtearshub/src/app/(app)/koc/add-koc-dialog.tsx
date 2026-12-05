"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BadgeCheck, Plus, Search, X } from "lucide-react";
import clsx from "clsx";
import { createKoc, importKocs, lookupKoc, type LookupResult } from "./actions";
import { FormMessage, SubmitButton } from "@/components/client/modal-form";
import { Field, buttonClass } from "@/components/ui";
import type { TaxonomyItem } from "@/lib/taxonomy";
import { PLATFORMS, PLATFORM_KEYS, kocHandle, type PlatformKey } from "@/lib/platforms";
import { TaxonomySelect } from "@/components/client/taxonomy";

type Option = { id: number; name: string };

const nf = new Intl.NumberFormat("vi-VN");

export function AddKocDialog({
  categories,
  levels,
  users,
  campaigns,
  currentUserId,
  defaultOpen,
}: {
  categories: TaxonomyItem[];
  levels: TaxonomyItem[];
  users: Option[];
  campaigns: Option[];
  currentUserId: number;
  defaultOpen?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [platform, setPlatform] = useState<PlatformKey>("TIKTOK");
  const [channel, setChannel] = useState("");
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [manual, setManual] = useState(false);
  const [pending, startLookup] = useTransition();
  const [state, formAction] = useActionState(createKoc, {});
  const [bulkState, bulkAction] = useActionState(importKocs, {});

  const meta = PLATFORMS[platform];
  const isTikTok = platform === "TIKTOK";
  const profile = lookup?.ok ? lookup.profile : null;
  const failedRef = lookup && !lookup.ok ? lookup.ref : null;

  const reset = () => {
    setChannel("");
    setLookup(null);
    setManual(false);
  };

  const close = () => {
    dialogRef.current?.close();
    if (defaultOpen) router.replace("/koc");
  };

  useEffect(() => {
    if (defaultOpen) dialogRef.current?.showModal();
  }, [defaultOpen]);

  const [handledState, setHandledState] = useState(state);
  if (handledState !== state) {
    setHandledState(state);
    if (state.ok) reset();
  }

  useEffect(() => {
    if (state.ok) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const runLookup = () => {
    if (!channel.trim()) return;
    setManual(false);
    startLookup(async () => {
      const result = await lookupKoc(platform, channel);
      setLookup(result);
      if (!result.ok && !isTikTok && result.ref) setManual(true);
    });
  };

  const pickPlatform = (key: PlatformKey) => {
    setPlatform(key);
    reset();
    if (key !== "TIKTOK") setMode("single");
  };

  const showForm = Boolean(profile) || manual;
  const existingId = lookup?.existingId ?? null;
  const fullStats = isTikTok && profile?.source === "profile";
  const formKey = `${platform}:${profile?.channelId ?? failedRef?.channelId ?? "manual"}`;
  const defaultChannel = profile?.channelId ?? failedRef?.channelId ?? channel.trim();
  const defaultLink = profile?.profileUrl ?? failedRef?.profileUrl ?? (/^https?:\/\//i.test(channel.trim()) ? channel.trim() : "");

  return (
    <>
      <button type="button" className={buttonClass("primary")} onClick={() => dialogRef.current?.showModal()}>
        <Plus /> Thêm KOC
      </button>
      <dialog
        ref={dialogRef}
        className="m-auto max-h-[calc(100dvh-48px)] w-[calc(100vw-32px)] max-w-[640px] overflow-visible bg-transparent p-0"
        onClose={() => defaultOpen && router.replace("/koc")}
        onClick={(e) => e.target === dialogRef.current && close()}
      >
        <div className="dialog-panel flex max-h-[calc(100dvh-48px)] flex-col rounded-md bg-canvas shadow-[0_24px_64px_-16px_rgb(20_20_20/0.28)]">
          <div className="flex items-start justify-between gap-4 px-7 pt-6">
            <div>
              <h2 className="text-title font-semibold">Thêm KOC</h2>
              <p className="mt-1 text-sm text-muted">{meta.hint}</p>
            </div>
            <button type="button" onClick={close} className={buttonClass("ghost", "sm", "-mr-2 size-9 px-0")} aria-label="Đóng">
              <X />
            </button>
          </div>

          <div className="flex flex-col gap-3 px-7 pt-5">
            <div role="radiogroup" aria-label="Nền tảng" className="flex flex-wrap gap-1.5">
              {PLATFORM_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={platform === key}
                  onClick={() => pickPlatform(key)}
                  className={clsx(
                    "h-8 rounded-full px-3.5 text-[13px] font-semibold transition-colors",
                    platform === key ? "bg-ink text-white" : "bg-canvas-soft text-muted hover:text-ink",
                  )}
                >
                  {PLATFORMS[key].label}
                </button>
              ))}
            </div>
            {isTikTok ? (
              <div className="inline-flex self-start rounded-full bg-canvas-soft p-1">
                {(["single", "bulk"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={clsx(
                      "h-8 rounded-full px-4 text-[13px] font-semibold",
                      mode === m ? "bg-canvas text-ink shadow-[0_1px_3px_rgb(20_20_20/0.1)]" : "text-muted",
                    )}
                  >
                    {m === "single" ? "Một kênh" : "Nhiều kênh"}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {mode === "single" || !isTikTok ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-7 pt-5 pb-6">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-faint" aria-hidden />
                  <input
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        runLookup();
                      }
                    }}
                    placeholder={meta.placeholder}
                    aria-label={`Kênh ${meta.label}`}
                    className="field pl-10"
                    autoFocus
                  />
                </div>
                <button type="button" onClick={runLookup} disabled={pending || !channel.trim()} className={buttonClass("primary")}>
                  {pending ? "Đang tìm…" : "Lấy thông tin"}
                </button>
              </div>
              {!isTikTok && !showForm ? (
                <button type="button" className="mt-3 self-start text-sm font-semibold text-muted underline hover:text-ink" onClick={() => setManual(true)}>
                  Bỏ qua, nhập thủ công
                </button>
              ) : null}

              {lookup && !lookup.ok ? (
                <div className="mt-4 rounded-sm bg-warning-soft px-4 py-3 text-sm text-warning">
                  <p>{lookup.error}</p>
                  {!manual ? (
                    <button type="button" className="mt-2 font-semibold underline" onClick={() => setManual(true)}>
                      Nhập thủ công
                    </button>
                  ) : null}
                </div>
              ) : null}

              {existingId ? (
                <p className="mt-4 rounded-sm bg-canvas-soft px-4 py-3 text-sm">
                  KOC này đã có trong danh sách.{" "}
                  <Link href={`/koc/${existingId}`} className="font-semibold underline">
                    Mở hồ sơ
                  </Link>
                </p>
              ) : null}

              {profile ? (
                <div className="mt-5 flex items-center gap-4 rounded-md bg-canvas-soft p-4">
                  {profile.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={profile.avatarUrl} alt="" referrerPolicy="no-referrer" className="squircle size-16 shrink-0 bg-hairline object-cover" />
                  ) : (
                    <span className="squircle size-16 shrink-0 bg-hairline" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-base font-semibold">
                      {profile.nickname}
                      {profile.verified ? <BadgeCheck className="size-4 text-accent" aria-label="Đã xác minh" /> : null}
                    </p>
                    <p className="truncate text-[13px] text-muted">
                      {meta.label} · {kocHandle({ platform, channelId: profile.channelId })}
                    </p>
                    {profile.source === "profile" ? (
                      <p className="num mt-1.5 text-[13px]">
                        <b className="font-semibold">{nf.format(profile.followers)}</b> follower
                        {profile.likes ? <> · <b className="font-semibold">{nf.format(profile.likes)}</b> thích</> : null}
                        {profile.videos ? <> · <b className="font-semibold">{nf.format(profile.videos)}</b> {isTikTok || platform === "YOUTUBE" ? "video" : "bài"}</> : null}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[13px] text-warning">Chỉ lấy được tên và ảnh, hãy bổ sung số liệu bên dưới.</p>
                    )}
                  </div>
                </div>
              ) : null}

              {showForm && !existingId ? (
                <form action={formAction} className="mt-5 flex flex-col gap-4" key={formKey}>
                  <input type="hidden" name="platform" value={platform} />
                  <input type="hidden" name="tiktokUid" value={profile?.tiktokUid ?? ""} />
                  <input type="hidden" name="avatarUrl" value={profile?.avatarUrl ?? ""} />
                  <input type="hidden" name="bio" value={profile?.bio ?? ""} />
                  <input type="hidden" name="following" value={profile?.following ?? 0} />
                  <input type="hidden" name="verified" value={profile?.verified ? "1" : "0"} />
                  <input type="hidden" name="region" value={profile?.region ?? ""} />
                  <input type="hidden" name="fetched" value={profile ? "1" : "0"} />

                  {profile || isTikTok ? (
                    <input type="hidden" name="channelId" value={defaultChannel} />
                  ) : null}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Tên hiển thị" required className={profile || isTikTok ? "sm:col-span-2" : undefined}>
                      <input name="nickname" defaultValue={profile?.nickname ?? ""} required className="field" />
                    </Field>
                    {!profile && !isTikTok ? (
                      <Field label="ID / tên tài khoản" required hint="Dùng để tránh thêm trùng">
                        <input name="channelId" defaultValue={defaultChannel} required placeholder="VD: tenkenh" className="field" />
                      </Field>
                    ) : null}
                    {!isTikTok ? (
                      <Field label="Link trang cá nhân" className="sm:col-span-2">
                        <input name="profileUrl" type="url" defaultValue={defaultLink} placeholder="https://…" className="field" />
                      </Field>
                    ) : null}
                  </div>

                  {fullStats && profile ? (
                    <>
                      <input type="hidden" name="followers" value={profile.followers} />
                      <input type="hidden" name="likes" value={profile.likes} />
                      <input type="hidden" name="videos" value={profile.videos} />
                    </>
                  ) : (
                    <div className="grid grid-cols-3 gap-3">
                      <Field label={platform === "YOUTUBE" ? "Người đăng ký" : "Follower"}>
                        <input name="followers" defaultValue={profile?.followers || ""} inputMode="numeric" className="field num" />
                      </Field>
                      <Field label="Lượt thích">
                        <input name="likes" defaultValue={profile?.likes || ""} inputMode="numeric" className="field num" />
                      </Field>
                      <Field label={isTikTok || platform === "YOUTUBE" ? "Số video" : "Số bài đăng"}>
                        <input name="videos" defaultValue={profile?.videos || ""} inputMode="numeric" className="field num" />
                      </Field>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <TaxonomySelect kind="category" name="categoryId" label="Phân loại" items={categories} />
                    <TaxonomySelect kind="level" name="levelId" label="Đánh giá của shop" items={levels} />
                    <Field label="Trạng thái">
                      <select name="status" className="field" defaultValue="POTENTIAL">
                        <option value="POTENTIAL">Tiềm năng</option>
                        <option value="CONTACTED">Đã liên hệ</option>
                        <option value="ACTIVE">Đang hợp tác</option>
                        <option value="PAUSED">Tạm dừng</option>
                      </select>
                    </Field>
                    <Field label="Thêm vào chiến dịch">
                      <select name="campaignId" className="field" defaultValue="">
                        <option value="">Không</option>
                        {campaigns.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Người phụ trách">
                      <select name="ownerId" className="field" defaultValue={currentUserId}>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Số điện thoại">
                      <input name="phone" type="tel" inputMode="tel" autoComplete="off" className="field" />
                    </Field>
                    <Field label="Zalo">
                      <input name="zalo" inputMode="tel" autoComplete="off" placeholder="SĐT hoặc link Zalo" className="field" />
                    </Field>
                    <Field label="Email">
                      <input name="email" type="email" autoComplete="off" className="field" />
                    </Field>
                    <Field label="Sinh nhật">
                      <input name="birthday" type="date" className="field" />
                    </Field>
                    <Field label="Địa chỉ nhận hàng mẫu" className="sm:col-span-2">
                      <input name="address" autoComplete="off" placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành" className="field" />
                    </Field>
                  </div>
                  <Field label="Ghi chú">
                    <textarea name="notes" rows={2} className="field" />
                  </Field>

                  <FormMessage state={state} />
                  <div className="flex justify-end gap-2">
                    <button type="button" className={buttonClass("outline")} onClick={close}>Hủy</button>
                    <SubmitButton>Lưu KOC</SubmitButton>
                  </div>
                </form>
              ) : null}
            </div>
          ) : (
            <form action={bulkAction} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-7 pt-5 pb-6">
              <Field label="Danh sách ID kênh TikTok" hint="Mỗi dòng một kênh, tối đa 30 kênh mỗi lần. Kênh đã có sẽ được bỏ qua.">
                <textarea name="channels" rows={7} required placeholder={"@kenh1\n@kenh2\nhttps://www.tiktok.com/@kenh3"} className="field font-mono text-[13px]" />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <TaxonomySelect kind="category" name="categoryId" label="Phân loại" items={categories} />
                <TaxonomySelect kind="level" name="levelId" label="Đánh giá của shop" items={levels} />
                <Field label="Thêm vào chiến dịch" className="sm:col-span-2">
                  <select name="campaignId" className="field" defaultValue="">
                    <option value="">Không</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <FormMessage state={bulkState} />
              <div className="flex justify-end gap-2">
                <button type="button" className={buttonClass("outline")} onClick={close}>Đóng</button>
                <SubmitButton>Lấy dữ liệu & thêm</SubmitButton>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
