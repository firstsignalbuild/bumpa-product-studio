-- AlterTable
ALTER TABLE "CatalogIndex" ADD COLUMN     "collections" JSONB NOT NULL DEFAULT '[]';
