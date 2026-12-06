-- CreateTable
CREATE TABLE "FieldImage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "inspectionReportId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FieldImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FieldImage_inspectionReportId_idx" ON "FieldImage"("inspectionReportId");

-- AddForeignKey
ALTER TABLE "FieldImage" ADD CONSTRAINT "FieldImage_inspectionReportId_fkey" FOREIGN KEY ("inspectionReportId") REFERENCES "InspectionReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
