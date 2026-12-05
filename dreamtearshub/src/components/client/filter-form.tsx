"use client";

import { useRef, type ReactNode } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Search } from "lucide-react";

/** GET filter form: selects and dates apply immediately, text applies on Enter. */
export function FilterForm({ children, searchPlaceholder, q }: { children?: ReactNode; searchPlaceholder?: string; q?: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  const submit = () => {
    const form = formRef.current;
    if (!form) return;
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(form).entries()) {
      if (typeof value === "string" && value.trim()) params.set(key, value.trim());
    }
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  };

  return (
    <form
      ref={formRef}
      role="search"
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onChange={(event) => {
        const target = event.target as HTMLElement;
        if (target.tagName === "SELECT" || (target as HTMLInputElement).type === "date") submit();
      }}
    >
      {searchPlaceholder !== undefined ? (
        <div className="relative min-w-[220px] flex-1 sm:max-w-[320px]">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            name="q"
            defaultValue={q}
            placeholder={searchPlaceholder}
            aria-label="Tìm kiếm"
            className="field h-10 min-h-10 rounded-full pl-10"
          />
        </div>
      ) : null}
      {children}
    </form>
  );
}

export function FilterSelect({
  name,
  value,
  label,
  options,
}: {
  name: string;
  value?: string;
  label: string;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      name={name}
      defaultValue={value ?? ""}
      aria-label={label}
      className="field h-10 min-h-10 w-auto rounded-full py-0 pr-9 pl-4 text-[13px] font-semibold"
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function FilterDate({ name, value, label }: { name: string; value?: string; label: string }) {
  return (
    <input
      type="date"
      name={name}
      defaultValue={value}
      aria-label={label}
      title={label}
      className="field h-10 min-h-10 w-auto rounded-full py-0 text-[13px]"
    />
  );
}
