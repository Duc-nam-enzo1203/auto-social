-- CreateTable
CREATE TABLE "KocMemberSample" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" INTEGER NOT NULL,
    "productId" INTEGER,
    "variantId" INTEGER,
    "label" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitValue" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "KocMemberSample_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "KocCampaignMember" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KocMemberSample_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "KocMemberSample_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "KocMemberSample_memberId_idx" ON "KocMemberSample"("memberId");

-- CreateIndex
CREATE INDEX "KocMemberSample_variantId_idx" ON "KocMemberSample"("variantId");
