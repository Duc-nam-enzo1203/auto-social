import Link from "next/link";
import clsx from "clsx";
import type { ComponentProps, ReactNode } from "react";
import { orderKind, type Tone } from "@/lib/labels";
import { initials } from "@/lib/format";

type Variant = "primary" | "outline" | "soft" | "ghost" | "danger";
type Size = "sm" | "md";

const variants: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-ink-soft",
  outline: "bg-canvas text-ink border border-hairline hover:bg-canvas-soft",
  soft: "bg-canvas-soft text-ink hover:bg-hairline",
  ghost: "text-ink hover:bg-canvas-soft",
  danger: "text-danger hover:bg-danger-soft",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-3.5 text-[13px] gap-1.5",
  md: "h-11 px-4 text-sm gap-2",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return clsx(
    "inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap select-none",
    "transition-colors duration-150 disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
    variants[variant],
    sizes[size],
    className,
  );
}

export function Button({
  variant,
  size,
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type="button" className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({
  variant,
  size,
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

const tones: Record<Tone, string> = {
  neutral: "bg-canvas-soft text-muted",
  ink: "bg-ink text-white",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  accent: "bg-accent text-white",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function LabelBadge({ map, value }: { map: Record<string, { label: string; tone: Tone }>; value: string }) {
  const item = map[value] ?? { label: value, tone: "neutral" as Tone };
  return <Badge tone={item.tone}>{item.label}</Badge>;
}

export function OrderKindBadge({ order, className }: { order: Parameters<typeof orderKind>[0]; className?: string }) {
  const kind = orderKind(order);
  return kind ? <Badge tone={kind.tone} className={className}>{kind.label}</Badge> : null;
}

export function PageHeader({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="mb-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-h2 font-[650] text-balance">{title}</h1>
          {description ? <p className="mt-2 max-w-[68ch] text-base font-light text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children ? <div className="mt-6">{children}</div> : null}
    </header>
  );
}

export function Card({ className, children, ...props }: ComponentProps<"section">) {
  return (
    <section className={clsx("rounded-md border border-hairline-soft bg-canvas", className)} {...props}>
      {children}
    </section>
  );
}

export function SectionTitle({ title, action, className }: { title: string; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx("mb-4 flex items-center justify-between gap-4", className)}>
      <h2 className="text-title font-semibold">{title}</h2>
      {action}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
  required,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  required?: boolean;
}) {
  return (
    <label className={clsx("flex flex-col gap-1.5", className)}>
      <span className="text-xs font-semibold text-ink">
        {label}
        {required ? <span className="text-muted"> *</span> : null}
      </span>
      {children}
      {hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={clsx("field", props.className)} />;
}

export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea {...props} className={clsx("field", props.className)} />;
}

export function Select({ children, ...props }: ComponentProps<"select">) {
  return (
    <select {...props} className={clsx("field", props.className)}>
      {children}
    </select>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-md bg-canvas-soft px-6 py-14 text-center">
      <p className="text-base font-semibold">{title}</p>
      {children ? <p className="mt-1.5 max-w-[52ch] text-sm text-muted">{children}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("overflow-x-auto rounded-md border border-hairline-soft", className)}>
      <table className="w-full border-collapse text-left text-sm num">{children}</table>
    </div>
  );
}

export function Th({ children, className, align }: { children?: ReactNode; className?: string; align?: "right" | "center" }) {
  return (
    <th
      className={clsx(
        "sticky top-0 bg-canvas-soft px-4 py-3 text-xs font-semibold whitespace-nowrap text-muted",
        align === "right" && "text-right",
        align === "center" && "text-center",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className,
  align,
  colSpan,
}: {
  children?: ReactNode;
  className?: string;
  align?: "right" | "center";
  colSpan?: number;
}) {
  return (
    <td
      colSpan={colSpan}
      className={clsx(
        "border-t border-hairline-soft px-4 py-3 align-middle",
        align === "right" && "text-right",
        align === "center" && "text-center",
        className,
      )}
    >
      {children}
    </td>
  );
}

export function KocAvatar({
  src,
  name,
  size = 40,
  className,
}: {
  src?: string | null;
  name: string;
  size?: number;
  className?: string;
}) {
  const style = { width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.34)) };
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} style={style} className={clsx("squircle shrink-0 bg-canvas-soft object-cover", className)} />;
  }
  return (
    <span style={style} className={clsx("squircle inline-flex shrink-0 items-center justify-center bg-canvas-soft font-semibold text-muted", className)}>
      {initials(name)}
    </span>
  );
}

export function PersonAvatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <span
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.34)) }}
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-canvas-soft font-semibold text-muted"
    >
      {initials(name)}
    </span>
  );
}

export function Pagination({
  page,
  total,
  pageSize,
  href,
}: {
  page: number;
  total: number;
  pageSize: number;
  href: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="mt-5 flex items-center justify-between gap-4 text-sm text-muted" aria-label="Phân trang">
      <span className="num">
        {from}–{to} / {total}
      </span>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <ButtonLink href={href(page - 1)} variant="outline" size="sm">
            Trang trước
          </ButtonLink>
        ) : null}
        <span className="num px-2 text-ink">
          {page} / {pages}
        </span>
        {page < pages ? (
          <ButtonLink href={href(page + 1)} variant="outline" size="sm">
            Trang sau
          </ButtonLink>
        ) : null}
      </div>
    </nav>
  );
}

export function Stat({
  label,
  value,
  note,
  noteTone,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  noteTone?: "success" | "danger" | "muted";
}) {
  return (
    <div className="min-w-0 px-6 py-5 first:pl-0">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="num mt-1.5 truncate text-h4 font-[650]">{value}</p>
      {note ? (
        <p
          className={clsx(
            "num mt-1 text-xs",
            noteTone === "success" && "text-success",
            noteTone === "danger" && "text-danger",
            (!noteTone || noteTone === "muted") && "text-muted",
          )}
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}

export function StatStrip({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 divide-hairline-soft border-y border-hairline-soft md:grid-cols-4 md:divide-x [&>*]:md:first:pl-0">
      {children}
    </div>
  );
}
