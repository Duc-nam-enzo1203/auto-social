-- CreateTable
CREATE TABLE "KocLevel" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "tone" TEXT NOT NULL DEFAULT 'neutral',
    "sortOrder" INTEGER NOT NULL DEFAULT 0
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Koc" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "channelId" TEXT NOT NULL,
    "tiktokUid" TEXT,
    "nickname" TEXT NOT NULL,
    "avatarPath" TEXT,
    "bio" TEXT,
    "followers" INTEGER NOT NULL DEFAULT 0,
    "following" INTEGER NOT NULL DEFAULT 0,
    "likes" BIGINT NOT NULL DEFAULT 0,
    "videos" INTEGER NOT NULL DEFAULT 0,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "region" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "zalo" TEXT,
    "address" TEXT,
    "birthday" DATETIME,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'POTENTIAL',
    "categoryId" INTEGER,
    "levelId" INTEGER,
    "ownerId" INTEGER,
    "lastSyncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Koc_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "KocCategory" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Koc_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "KocLevel" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Koc_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Koc" ("address", "avatarPath", "bio", "birthday", "categoryId", "channelId", "createdAt", "email", "followers", "following", "id", "lastSyncedAt", "likes", "nickname", "notes", "ownerId", "phone", "region", "status", "tiktokUid", "updatedAt", "verified", "videos", "zalo") SELECT "address", "avatarPath", "bio", "birthday", "categoryId", "channelId", "createdAt", "email", "followers", "following", "id", "lastSyncedAt", "likes", "nickname", "notes", "ownerId", "phone", "region", "status", "tiktokUid", "updatedAt", "verified", "videos", "zalo" FROM "Koc";
DROP TABLE "Koc";
ALTER TABLE "new_Koc" RENAME TO "Koc";
CREATE UNIQUE INDEX "Koc_channelId_key" ON "Koc"("channelId");
CREATE INDEX "Koc_status_idx" ON "Koc"("status");
CREATE INDEX "Koc_categoryId_idx" ON "Koc"("categoryId");
CREATE INDEX "Koc_levelId_idx" ON "Koc"("levelId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "KocLevel_name_key" ON "KocLevel"("name");
