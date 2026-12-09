-- AlterTable
ALTER TABLE "Template" ADD COLUMN     "draftJson" JSONB,
ADD COLUMN     "draftSavedAt" TIMESTAMP(3),
ADD COLUMN     "draftSavedById" TEXT;
