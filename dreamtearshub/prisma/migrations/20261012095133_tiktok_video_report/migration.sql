-- CreateTable
CREATE TABLE "TiktokProduct" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "KocCampaignProduct" (
    "campaignId" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,

    PRIMARY KEY ("campaignId", "productId"),
    CONSTRAINT "KocCampaignProduct_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "KocCampaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KocCampaignProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "TiktokProduct" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KocVideo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kocId" INTEGER NOT NULL,
    "caption" TEXT,
    "postedAt" DATETIME NOT NULL,
    "productIds" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KocVideo_kocId_fkey" FOREIGN KEY ("kocId") REFERENCES "Koc" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KocVideoStat" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "videoId" TEXT NOT NULL,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "productClicks" INTEGER NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "itemsSold" INTEGER NOT NULL DEFAULT 0,
    "gmv" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "KocVideoStat_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "KocVideo" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TiktokReportImport" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "rows" INTEGER NOT NULL,
    "videos" INTEGER NOT NULL,
    "kocs" INTEGER NOT NULL,
    "userId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_KocCampaignMember" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "campaignId" INTEGER NOT NULL,
    "kocId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "sampleProduct" TEXT,
    "sampleSentAt" DATETIME,
    "trackingCode" TEXT,
    "videoUrl" TEXT,
    "gmv" INTEGER NOT NULL DEFAULT 0,
    "ordersCount" INTEGER NOT NULL DEFAULT 0,
    "cost" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "videoCount" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "syncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KocCampaignMember_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "KocCampaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KocCampaignMember_kocId_fkey" FOREIGN KEY ("kocId") REFERENCES "Koc" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_KocCampaignMember" ("campaignId", "cost", "createdAt", "gmv", "id", "kocId", "note", "ordersCount", "sampleProduct", "sampleSentAt", "status", "trackingCode", "updatedAt", "videoUrl") SELECT "campaignId", "cost", "createdAt", "gmv", "id", "kocId", "note", "ordersCount", "sampleProduct", "sampleSentAt", "status", "trackingCode", "updatedAt", "videoUrl" FROM "KocCampaignMember";
DROP TABLE "KocCampaignMember";
ALTER TABLE "new_KocCampaignMember" RENAME TO "KocCampaignMember";
CREATE UNIQUE INDEX "KocCampaignMember_campaignId_kocId_key" ON "KocCampaignMember"("campaignId", "kocId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "KocVideo_kocId_postedAt_idx" ON "KocVideo"("kocId", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "KocVideoStat_videoId_periodStart_periodEnd_key" ON "KocVideoStat"("videoId", "periodStart", "periodEnd");
