-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffRole" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT,
    "roles" TEXT[],
    "grantedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "shop" TEXT NOT NULL,
    "readOnly" BOOLEAN NOT NULL DEFAULT false,
    "readOnlyReason" TEXT,
    "wholesaleDocs" TEXT[] DEFAULT ARRAY['sell_sheet']::TEXT[],
    "requirePackagingMedia" BOOLEAN NOT NULL DEFAULT false,
    "requireDisplayMedia" BOOLEAN NOT NULL DEFAULT false,
    "cacheEndpoints" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "CatalogIndex" (
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "brandId" TEXT,
    "brandName" TEXT,
    "familyId" TEXT,
    "divisionId" TEXT,
    "collectionIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "variantCount" INTEGER NOT NULL,
    "thumbnailUrl" TEXT,
    "mediaRequired" INTEGER NOT NULL DEFAULT 0,
    "mediaComplete" INTEGER NOT NULL DEFAULT 0,
    "firstIssue" TEXT,
    "issueCount" INTEGER NOT NULL DEFAULT 0,
    "dtcScore" DOUBLE PRECISION,
    "wholesaleScore" DOUBLE PRECISION,
    "dtcBlockers" INTEGER NOT NULL DEFAULT 0,
    "wholesaleBlockers" INTEGER NOT NULL DEFAULT 0,
    "dtcEligible" BOOLEAN NOT NULL DEFAULT false,
    "wholesaleEnabled" BOOLEAN NOT NULL DEFAULT false,
    "missingPhotos" BOOLEAN NOT NULL DEFAULT false,
    "missingContent" BOOLEAN NOT NULL DEFAULT false,
    "variantIssues" BOOLEAN NOT NULL DEFAULT false,
    "wholesaleIncomplete" BOOLEAN NOT NULL DEFAULT false,
    "searchText" TEXT NOT NULL,
    "shopifyUpdatedAt" TIMESTAMP(3) NOT NULL,
    "indexedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stale" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CatalogIndex_pkey" PRIMARY KEY ("shop","productId")
);

-- CreateTable
CREATE TABLE "SkuIndex" (
    "shop" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "normSku" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productTitle" TEXT NOT NULL,
    "variantTitle" TEXT NOT NULL,

    CONSTRAINT "SkuIndex_pkey" PRIMARY KEY ("shop","variantId")
);

-- CreateTable
CREATE TABLE "IndexState" (
    "shop" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "total" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,
    "lastSyncAt" TIMESTAMP(3),
    "message" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndexState_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "ReviewItem" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "digest" TEXT,
    "rulesVersion" TEXT,
    "changedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "submittedBy" TEXT,
    "submittedAt" TIMESTAMP(3),
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "reason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewEvent" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromState" TEXT NOT NULL,
    "toState" TEXT NOT NULL,
    "comment" TEXT,
    "digest" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyVerification" (
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "reviewer" TEXT NOT NULL,
    "sourceReference" TEXT NOT NULL,
    "evidenceNote" TEXT,
    "noWarningApplicable" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyVerification_pkey" PRIMARY KEY ("shop","productId")
);

-- CreateTable
CREATE TABLE "WarningEntry" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WarningEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlacementDraft" (
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlacementDraft_pkey" PRIMARY KEY ("shop","productId","role","mediaId")
);

-- CreateTable
CREATE TABLE "PartnerDocument" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WriteOperation" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "productId" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "steps" JSONB NOT NULL,
    "results" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WriteOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BulkJob" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "actorName" TEXT,
    "kind" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "total" INTEGER NOT NULL,
    "saved" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "conflicted" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BulkJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BulkJobTarget" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT,
    "before" JSONB,
    "after" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BulkJobTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "resourceId" TEXT,
    "triggeredAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "result" TEXT,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncQueue" (
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "notBefore" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SyncQueue_pkey" PRIMARY KEY ("shop","productId")
);

-- CreateTable
CREATE TABLE "PreviewCode" (
    "codeHash" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "channel" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreviewCode_pkey" PRIMARY KEY ("codeHash")
);

-- CreateTable
CREATE TABLE "UsedNonce" (
    "nonce" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsedNonce_pkey" PRIMARY KEY ("nonce")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "changedKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "result" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Session_shop_idx" ON "Session"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "StaffRole_shop_userId_key" ON "StaffRole"("shop", "userId");

-- CreateIndex
CREATE INDEX "CatalogIndex_shop_shopifyUpdatedAt_idx" ON "CatalogIndex"("shop", "shopifyUpdatedAt");

-- CreateIndex
CREATE INDEX "CatalogIndex_shop_status_idx" ON "CatalogIndex"("shop", "status");

-- CreateIndex
CREATE INDEX "SkuIndex_shop_normSku_idx" ON "SkuIndex"("shop", "normSku");

-- CreateIndex
CREATE INDEX "ReviewItem_shop_channel_state_idx" ON "ReviewItem"("shop", "channel", "state");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewItem_shop_productId_channel_key" ON "ReviewItem"("shop", "productId", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "WarningEntry_shop_code_key" ON "WarningEntry"("shop", "code");

-- CreateIndex
CREATE INDEX "PartnerDocument_shop_productId_idx" ON "PartnerDocument"("shop", "productId");

-- CreateIndex
CREATE INDEX "WriteOperation_shop_createdAt_idx" ON "WriteOperation"("shop", "createdAt");

-- CreateIndex
CREATE INDEX "BulkJob_shop_status_idx" ON "BulkJob"("shop", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BulkJobTarget_jobId_productId_key" ON "BulkJobTarget"("jobId", "productId");

-- CreateIndex
CREATE INDEX "WebhookEvent_shop_resourceId_idx" ON "WebhookEvent"("shop", "resourceId");

-- CreateIndex
CREATE INDEX "AuditLog_shop_createdAt_idx" ON "AuditLog"("shop", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_shop_resource_idx" ON "AuditLog"("shop", "resource");

-- AddForeignKey
ALTER TABLE "ReviewEvent" ADD CONSTRAINT "ReviewEvent_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ReviewItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BulkJobTarget" ADD CONSTRAINT "BulkJobTarget_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "BulkJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
