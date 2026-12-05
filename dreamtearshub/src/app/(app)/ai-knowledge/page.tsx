import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { getAiConfig } from "@/lib/ai-config";
import { Badge, PageHeader } from "@/components/ui";
import { AiKnowledgeClient } from "./ai-knowledge-client";

export const metadata: Metadata = { title: "Tài liệu & Rules AI" };

export default async function AiKnowledgePage() {
  await requireAdmin();
  const [config, productsCount] = await Promise.all([getAiConfig(), db.product.count()]);

  return (
    <>
      <PageHeader
        title="Tài liệu & Rules AI."
        description="Quản lý tập trung ngữ cảnh shop, luật trả lời từ khóa và tài liệu CSKH. Extension AutoSocial chỉ cần bấm Đồng bộ để nhận bản mới nhất."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success">{productsCount} sản phẩm</Badge>
            <Badge>{config.rules.filter((r) => r.enabled).length} rules đang bật</Badge>
            <Badge>{config.kbDocs.length} tài liệu</Badge>
          </div>
        }
      />
      <AiKnowledgeClient initialConfig={config} />
    </>
  );
}
