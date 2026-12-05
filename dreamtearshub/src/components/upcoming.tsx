import Link from "next/link";
import clsx from "clsx";
import { Badge, KocAvatar, PersonAvatar } from "@/components/ui";
import { describeDaysLeft, type UpcomingItem } from "@/lib/occasions";
import { occasionType } from "@/lib/labels";

function DateTile({ date, today }: { date: Date; today: boolean }) {
  return (
    <span
      className={clsx(
        "squircle flex size-14 shrink-0 flex-col items-center justify-center leading-none",
        today ? "bg-ink text-white" : "bg-canvas-soft text-ink",
      )}
    >
      <span className="num text-[22px] font-[650]">{date.getDate()}</span>
      <span className={clsx("mt-1 text-[10px] font-semibold", today ? "text-white/70" : "text-muted")}>
        Th{date.getMonth() + 1}
      </span>
    </span>
  );
}

export function UpcomingList({ items, empty }: { items: UpcomingItem[]; empty?: string }) {
  if (items.length === 0) {
    return <p className="rounded-sm bg-canvas-soft px-5 py-6 text-sm text-muted">{empty ?? "Không có dịp nào sắp tới."}</p>;
  }
  return (
    <ul className="flex flex-col">
      {items.map((item) => (
        <li key={item.key} className="border-t border-hairline-soft first:border-t-0">
          <Link href={item.link} className="group -mx-3 flex items-center gap-4 rounded-sm px-3 py-3 hover:bg-canvas-soft">
            <DateTile date={item.date} today={item.daysLeft === 0} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {item.kind === "BIRTHDAY" ? (
                  item.audience === "KOC" ? (
                    <KocAvatar src={item.avatarPath} name={item.title} size={22} />
                  ) : (
                    <PersonAvatar name={item.title} size={22} />
                  )
                ) : null}
                <p className="truncate font-semibold">{item.title}</p>
              </div>
              <p className="mt-0.5 truncate text-[13px] text-muted">
                {occasionType[item.kind].label} · {item.audience === "KOC" ? "KOC" : "Khách hàng"}
                {item.offer ? ` · ${item.offer}` : ""}
              </p>
            </div>
            <Badge tone={item.daysLeft <= 1 ? "accent" : "neutral"}>{describeDaysLeft(item.daysLeft)}</Badge>
          </Link>
        </li>
      ))}
    </ul>
  );
}
