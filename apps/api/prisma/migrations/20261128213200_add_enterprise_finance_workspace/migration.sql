-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('TRAINER_FEES', 'VENUE_CATERING', 'COURSE_MATERIALS', 'MARKETING_ADS', 'SOFTWARE_LICENSES', 'TRAVEL_LOGISTICS', 'OFFICE_OPERATIONS', 'TAXES_FEES', 'OTHER');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('DRAFT', 'APPROVED', 'PAID', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityType" ADD VALUE 'PAYMENT_RECONCILED';
ALTER TYPE "ActivityType" ADD VALUE 'EXPENSE_RECORDED';

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "assigned_employee_id" UUID,
ADD COLUMN     "payment_terms" TEXT NOT NULL DEFAULT '30 jours date de facture',
ADD COLUMN     "payment_terms_days" INTEGER NOT NULL DEFAULT 30;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "bank_statement_ref" TEXT,
ADD COLUMN     "receipt_number" TEXT,
ADD COLUMN     "reconciled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reconciled_at" TIMESTAMP(3),
ADD COLUMN     "reconciled_by_id" UUID,
ADD COLUMN     "rejection_reason" TEXT;

-- AlterTable
ALTER TABLE "quotations" ADD COLUMN     "assigned_employee_id" UUID;

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL DEFAULT 'TRAINER_FEES',
    "vendor_name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount_ht" DECIMAL(12,2) NOT NULL,
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 20,
    "tax_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total_ttc" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'MAD',
    "expense_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payment_method" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
    "status" "ExpenseStatus" NOT NULL DEFAULT 'APPROVED',
    "related_programme_id" UUID,
    "related_session_id" UUID,
    "created_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "notes" TEXT NOT NULL DEFAULT '',
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expenses_reference_key" ON "expenses"("reference");

-- CreateIndex
CREATE INDEX "expenses_status_expense_date_idx" ON "expenses"("status", "expense_date");

-- CreateIndex
CREATE INDEX "expenses_category_idx" ON "expenses"("category");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_number_key" ON "payments"("receipt_number");

-- CreateIndex
CREATE INDEX "payments_reconciled_verification_status_idx" ON "payments"("reconciled", "verification_status");

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_assigned_employee_id_fkey" FOREIGN KEY ("assigned_employee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_assigned_employee_id_fkey" FOREIGN KEY ("assigned_employee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_reconciled_by_id_fkey" FOREIGN KEY ("reconciled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_related_programme_id_fkey" FOREIGN KEY ("related_programme_id") REFERENCES "training_programmes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_related_session_id_fkey" FOREIGN KEY ("related_session_id") REFERENCES "training_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

