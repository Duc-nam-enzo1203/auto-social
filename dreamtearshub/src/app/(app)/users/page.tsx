import type { Metadata } from "next";
import { KeyRound, Lock, LockOpen, Pencil, Plus, Trash2 } from "lucide-react";
import type { User } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate, formatNumber, formatVnd, startOfMonth } from "@/lib/format";
import { REVENUE_WHERE } from "@/lib/labels";
import { PasswordInput } from "@/components/client/password-input";
import { Badge, Field, PageHeader, PersonAvatar, Table, Td, Th } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { deleteUser, resetPassword, saveUser, toggleActive } from "./actions";

export const metadata: Metadata = { title: "Tài khoản & phân quyền" };

function UserFields({ user }: { user?: Pick<User, "name" | "username" | "email" | "role"> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Họ tên" required className="sm:col-span-2">
        <input name="name" defaultValue={user?.name} required className="field" />
      </Field>
      <Field label="Tên đăng nhập" required hint="Chữ thường, số, dấu chấm">
        <input name="username" defaultValue={user?.username} required autoComplete="off" pattern="[a-z0-9._\-]{3,32}" className="field" />
      </Field>
      <Field label="Vai trò">
        <select name="role" defaultValue={user?.role ?? "MARKETING"} className="field">
          <option value="MARKETING">Marketing</option>
          <option value="ADMIN">Admin</option>
        </select>
      </Field>
      <Field label="Email nhận thông báo" className="sm:col-span-2">
        <input name="email" type="email" defaultValue={user?.email ?? ""} className="field" />
      </Field>
      {user ? null : (
        <Field label="Mật khẩu" required hint="Tối thiểu 6 ký tự" className="sm:col-span-2">
          <PasswordInput name="password" aria-label="Mật khẩu" required minLength={6} autoComplete="new-password" />
        </Field>
      )}
    </div>
  );
}

export default async function UsersPage() {
  const admin = await requireAdmin();
  const monthStart = startOfMonth(new Date());

  const [users, customers, wholesale, monthOrders] = await Promise.all([
    db.user.findMany({ orderBy: [{ role: "asc" }, { createdAt: "asc" }] }),
    db.customer.groupBy({ by: ["ownerId"], _count: { _all: true } }),
    db.customer.groupBy({ by: ["ownerId"], where: { type: "WHOLESALE" }, _count: { _all: true } }),
    db.order.groupBy({
      by: ["ownerId"],
      where: { orderDate: { gte: monthStart }, ...REVENUE_WHERE },
      _count: { _all: true },
      _sum: { total: true },
    }),
  ]);
  const count = (rows: { ownerId: number; _count: { _all: number } }[], id: number) => rows.find((r) => r.ownerId === id)?._count._all ?? 0;
  const top = Math.max(0, ...users.map((u) => count(customers, u.id)));

  return (
    <>
      <PageHeader
        title="Tài khoản & phân quyền."
        description="Admin có toàn quyền. Marketing dùng đầy đủ chức năng KOC, đơn hàng, khách hàng nhưng chỉ thấy khách và đơn của chính mình."
        actions={
          <ModalForm title="Tạo tài khoản" trigger={<><Plus /> Tạo tài khoản</>} action={saveUser.bind(null, null)} submitLabel="Tạo">
            <UserFields />
          </ModalForm>
        }
      />

      <Table>
        <thead>
          <tr>
            <Th>Tài khoản</Th>
            <Th>Vai trò</Th>
            <Th align="right">Khách hàng</Th>
            <Th align="right">Khách sỉ</Th>
            <Th align="right">Đơn tháng này</Th>
            <Th align="right">Doanh số tháng</Th>
            <Th>Ngày tạo</Th>
            <Th className="w-0"><span className="sr-only">Thao tác</span></Th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => {
            const customerCount = count(customers, u.id);
            const month = monthOrders.find((r) => r.ownerId === u.id);
            const self = u.id === admin.id;
            return (
              <tr key={u.id} className={u.active ? undefined : "text-muted"}>
                <Td>
                  <div className="flex items-center gap-3">
                    <PersonAvatar name={u.name} />
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-semibold">
                        {u.name}
                        {self ? <span className="text-xs font-normal text-muted">(bạn)</span> : null}
                        {!u.active ? <Badge tone="danger">Đã khóa</Badge> : null}
                      </p>
                      <p className="text-xs text-muted">@{u.username}{u.email ? ` · ${u.email}` : ""}</p>
                    </div>
                  </div>
                </Td>
                <Td><Badge tone={u.role === "ADMIN" ? "ink" : "neutral"}>{u.role === "ADMIN" ? "Admin" : "Marketing"}</Badge></Td>
                <Td align="right">
                  <span className="inline-flex items-center gap-2">
                    {customerCount > 0 && customerCount === top ? <Badge tone="accent">Nhiều nhất</Badge> : null}
                    <span className="font-semibold">{formatNumber(customerCount)}</span>
                  </span>
                </Td>
                <Td align="right">{formatNumber(count(wholesale, u.id))}</Td>
                <Td align="right">{formatNumber(month?._count._all ?? 0)}</Td>
                <Td align="right" className="whitespace-nowrap">{formatVnd(month?._sum.total ?? 0)}</Td>
                <Td className="whitespace-nowrap text-muted">{formatDate(u.createdAt)}</Td>
                <Td>
                  <div className="flex items-center justify-end gap-1">
                    <ModalForm
                      title={`Sửa ${u.name}`}
                      trigger={<Pencil />}
                      triggerLabel={`Sửa ${u.name}`}
                      triggerVariant="ghost"
                      triggerSize="sm"
                      triggerClassName="size-9 px-0"
                      action={saveUser.bind(null, u.id)}
                    >
                      <UserFields user={u} />
                    </ModalForm>
                    <ModalForm
                      title={`Đặt lại mật khẩu cho ${u.name}`}
                      trigger={<KeyRound />}
                      triggerLabel={`Đặt lại mật khẩu ${u.name}`}
                      triggerVariant="ghost"
                      triggerSize="sm"
                      triggerClassName="size-9 px-0"
                      action={resetPassword.bind(null, u.id)}
                      width={440}
                    >
                      <Field label="Mật khẩu mới" required hint="Tối thiểu 6 ký tự">
                        <PasswordInput name="password" aria-label="Mật khẩu mới" required minLength={6} autoComplete="new-password" />
                      </Field>
                    </ModalForm>
                    {self ? null : (
                      <>
                        <ConfirmButton
                          action={toggleActive.bind(null, u.id)}
                          message={u.active ? `Khóa ${u.name}? Tài khoản sẽ không đăng nhập được.` : `Mở khóa ${u.name}?`}
                          label={u.active ? `Khóa ${u.name}` : `Mở khóa ${u.name}`}
                          variant="ghost"
                          className="size-9 px-0"
                        >
                          {u.active ? <Lock /> : <LockOpen />}
                        </ConfirmButton>
                        <ModalForm
                          title={`Xóa tài khoản ${u.name}`}
                          description="Khách hàng, đơn hàng, khiếu nại và KOC của tài khoản này sẽ được chuyển sang tài khoản bạn chọn."
                          trigger={<Trash2 />}
                          triggerLabel={`Xóa ${u.name}`}
                          triggerVariant="ghost"
                          triggerSize="sm"
                          triggerClassName="size-9 px-0 text-danger"
                          action={deleteUser.bind(null, u.id)}
                          submitLabel="Xóa tài khoản"
                          width={460}
                        >
                          <Field label="Chuyển dữ liệu cho">
                            <select name="transferTo" defaultValue={admin.id} className="field">
                              {users.filter((o) => o.id !== u.id).map((o) => (
                                <option key={o.id} value={o.id}>{o.name} (@{o.username})</option>
                              ))}
                            </select>
                          </Field>
                        </ModalForm>
                      </>
                    )}
                  </div>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </>
  );
}
