import type { Metadata } from "next";
import { Download, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import type { OrderIssue } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isAdmin, requireUser } from "@/lib/auth";
import { formatDate, formatNumber, formatVnd, toDateInput } from "@/lib/format";
import { issuePlatforms, issueStatus, issueType } from "@/lib/labels";
import { PAGE_SIZE, issueWhere, pageParam, param, toQueryString } from "@/lib/queries";
import { EmptyState, Field, PageHeader, Pagination, Stat, StatStrip, Table, Td, Th, buttonClass, LabelBadge } from "@/components/ui";
import { ModalForm } from "@/components/client/modal-form";
import { ConfirmButton } from "@/components/client/confirm-button";
import { InlineStatus } from "@/components/client/inline-status";
import { FilterDate, FilterForm, FilterSelect } from "@/components/client/filter-form";
import { ImportDialog } from "@/components/client/import-dialog";
import { importData } from "../../import-actions";
import { deleteIssue, saveIssue, setIssueStatus } from "../actions";

export const metadata: Metadata = { title: "Khiếu nại & tráo hàng" };

function IssueFields({ issue, owners, currentUserId }: { issue?: OrderIssue; owners: { id: number; name: string }[] | null; currentUserId: number }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại">
          <select name="type" defaultValue={issue?.type ?? "COMPLAINT"} className="field">
            {Object.entries(issueType).map(([v, t]) => (
              <option key={v} value={v}>{t.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Trạng thái">
          <select name="status" defaultValue={issue?.status ?? "OPEN"} className="field">
            {Object.entries(issueStatus).map(([v, t]) => (
              <option key={v} value={v}>{t.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Sàn / nguồn đơn">
          <select name="platform" defaultValue={issue?.platform ?? "TikTok Shop"} className="field">
            {issuePlatforms.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </Field>
        <Field label="Ngày phát sinh">
          <input name="issueDate" type="date" defaultValue={toDateInput(issue?.issueDate ?? new Date())} className="field" />
        </Field>
        <Field label="Mã đơn" required hint="Mã đơn ngoài sẽ tự liên kết với đơn trong app">
          <input name="orderCode" defaultValue={issue?.orderCode ?? ""} required className="field" />
        </Field>
        <Field label="Số tiền thiệt hại / hoàn (₫)">
          <input name="amount" defaultValue={issue?.amount || ""} inputMode="numeric" className="field num" />
        </Field>
        <Field label="Tên khách">
          <input name="customerName" defaultValue={issue?.customerName ?? ""} className="field" />
        </Field>
        <Field label="Số điện thoại">
          <input name="phone" defaultValue={issue?.phone ?? ""} className="field" />
        </Field>
      </div>
      <Field label="Lý do" required>
        <input name="reason" defaultValue={issue?.reason ?? ""} required placeholder="VD: Khách gửi trả hộp rỗng" className="field" />
      </Field>
      <Field label="Mô tả chi tiết">
        <textarea name="description" defaultValue={issue?.description ?? ""} rows={2} className="field" />
      </Field>
      <Field label="Link bằng chứng" hint="Video mở hàng, ảnh chụp, link Drive…">
        <input name="evidenceUrl" type="url" defaultValue={issue?.evidenceUrl ?? ""} className="field" />
      </Field>
      <Field label="Hướng xử lý / kết quả">
        <textarea name="resolution" defaultValue={issue?.resolution ?? ""} rows={2} className="field" />
      </Field>
      {owners ? (
        <Field label="Tài khoản phụ trách">
          <select name="ownerId" defaultValue={issue?.ownerId ?? currentUserId} className="field">
            {owners.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </Field>
      ) : null}
    </>
  );
}

export default async function IssuesPage({ searchParams }: PageProps<"/orders/issues">) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = pageParam(sp);
  const where = issueWhere(user, sp);

  const [issues, total, groups, owners] = await Promise.all([
    db.orderIssue.findMany({
      where,
      orderBy: [{ issueDate: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { owner: { select: { name: true } } },
    }),
    db.orderIssue.count({ where }),
    db.orderIssue.groupBy({ by: ["type", "status"], where, _count: { _all: true }, _sum: { amount: true } }),
    isAdmin(user) ? db.user.findMany({ where: { active: true }, select: { id: true, name: true } }) : Promise.resolve(null),
  ]);

  const count = (pred: (g: (typeof groups)[number]) => boolean) => groups.filter(pred).reduce((s, g) => s + g._count._all, 0);
  const open = count((g) => g.status === "OPEN" || g.status === "PROCESSING");
  const swaps = count((g) => g.type === "SWAP");
  const loss = groups.reduce((s, g) => s + (g._sum.amount ?? 0), 0);
  const qs = toQueryString(sp, { page: undefined });

  return (
    <>
      <PageHeader
        title="Khiếu nại & tráo hàng."
        description="Ghi nhận đơn khiếu nại, đơn bị tráo hàng khi hoàn và đổi/trả, kèm bằng chứng để theo đến khi xử lý xong."
        actions={
          <>
            <a href={`/api/export/issues${qs}`} className={buttonClass("outline")}>
              <Download /> Xuất Excel
            </a>
            <ImportDialog title="Nhập khiếu nại từ Excel" action={importData.bind(null, "issues")} templateHref="/api/import-template/issues" />
            <ModalForm title="Ghi nhận khiếu nại / tráo hàng" trigger={<><Plus /> Thêm</>} action={saveIssue.bind(null, null)} width={640}>
              <IssueFields owners={owners} currentUserId={user.id} />
            </ModalForm>
          </>
        }
      />

      <StatStrip>
        <Stat label="Tổng số" value={formatNumber(total)} />
        <Stat label="Chưa xử lý xong" value={formatNumber(open)} noteTone={open ? "danger" : "success"} note={open ? "Cần theo dõi" : "Đã xử lý hết"} />
        <Stat label="Tráo hàng" value={formatNumber(swaps)} />
        <Stat label="Thiệt hại / hoàn tiền" value={formatVnd(loss)} />
      </StatStrip>

      <div className="mt-8 mb-5">
        <FilterForm searchPlaceholder="Mã đơn, tên khách, SĐT" q={param(sp, "q")}>
          <FilterSelect name="type" label="Loại" value={param(sp, "type")} options={Object.entries(issueType).map(([value, v]) => ({ value, label: v.label }))} />
          <FilterSelect name="status" label="Trạng thái" value={param(sp, "status")} options={Object.entries(issueStatus).map(([value, v]) => ({ value, label: v.label }))} />
          <FilterDate name="from" label="Từ ngày" value={param(sp, "from")} />
          <FilterDate name="to" label="Đến ngày" value={param(sp, "to")} />
          {owners ? (
            <FilterSelect name="owner" label="Tất cả tài khoản" value={param(sp, "owner")} options={owners.map((o) => ({ value: String(o.id), label: o.name }))} />
          ) : null}
        </FilterForm>
      </div>

      {issues.length === 0 ? (
        <EmptyState title="Không có khiếu nại nào." />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Ngày</Th>
              <Th>Đơn</Th>
              <Th>Loại & lý do</Th>
              <Th>Khách</Th>
              <Th align="right">Số tiền</Th>
              <Th>Trạng thái</Th>
              {owners ? <Th>Phụ trách</Th> : null}
              <Th><span className="sr-only">Thao tác</span></Th>
            </tr>
          </thead>
          <tbody>
            {issues.map((i) => (
              <tr key={i.id}>
                <Td className="whitespace-nowrap">{formatDate(i.issueDate)}</Td>
                <Td className="whitespace-nowrap">
                  <span className="font-semibold">#{i.orderCode}</span>
                  <span className="block text-xs text-muted">{i.platform}</span>
                </Td>
                <Td className="max-w-[320px]">
                  <LabelBadge map={issueType} value={i.type} />
                  <span className="mt-1 block">{i.reason}</span>
                  {i.evidenceUrl ? (
                    <a href={i.evidenceUrl} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold hover:underline">
                      Bằng chứng <ExternalLink className="size-3" />
                    </a>
                  ) : null}
                </Td>
                <Td>
                  {i.customerName ?? "—"}
                  <span className="block text-xs text-muted">{i.phone ?? ""}</span>
                </Td>
                <Td align="right" className="whitespace-nowrap">{i.amount ? formatVnd(i.amount) : "—"}</Td>
                <Td><InlineStatus value={i.status} map={issueStatus} action={setIssueStatus.bind(null, i.id)} /></Td>
                {owners ? <Td className="whitespace-nowrap text-muted">{i.owner.name}</Td> : null}
                <Td align="right">
                  <div className="flex justify-end gap-1">
                    <ModalForm
                      title={`Đơn #${i.orderCode}`}
                      trigger={<Pencil />}
                      triggerLabel="Sửa"
                      triggerVariant="ghost"
                      triggerSize="sm"
                      triggerClassName="size-9 px-0"
                      action={saveIssue.bind(null, i.id)}
                      width={640}
                    >
                      <IssueFields issue={i} owners={owners} currentUserId={user.id} />
                    </ModalForm>
                    <ConfirmButton action={deleteIssue.bind(null, i.id)} message={`Xóa khiếu nại đơn #${i.orderCode}?`} label="Xóa" className="size-9 px-0">
                      <Trash2 />
                    </ConfirmButton>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} href={(p) => `/orders/issues${toQueryString(sp, { page: p })}`} />
    </>
  );
}
