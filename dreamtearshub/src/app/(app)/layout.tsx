import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { ensureDailyScan } from "@/lib/notify";
import { Sidebar } from "@/components/client/sidebar";
import { logout } from "@/app/login/actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  await ensureDailyScan().catch((error) => console.error("[notify] scan failed", error));

  const [settings, unread] = await Promise.all([
    getSettings(),
    db.notification.count({ where: { userId: user.id, read: false } }),
  ]);

  return (
    <div className="lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <Sidebar appName={settings.appName} user={user} unread={unread} logout={logout} />
      <main className="min-w-0 px-5 pt-8 pb-16 sm:px-8 lg:px-12 lg:pt-12">
        <div className="mx-auto max-w-[1280px]">{children}</div>
      </main>
    </div>
  );
}
