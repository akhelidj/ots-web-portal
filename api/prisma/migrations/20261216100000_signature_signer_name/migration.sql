-- The customer signer's name, kept with the signature so later account changes do not alter it.
ALTER TABLE "ReportSignature" ADD COLUMN "signerName" TEXT;
