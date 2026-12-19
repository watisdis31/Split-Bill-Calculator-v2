-- 006: delivery bill support.
--   billType            'normal' (default) or 'delivery'
--   billAdditionalFees  JSONB array of { "id": text, "name": text, "amount": integer minor units }
--   billPeopleCount     number of people who split the additional fees flat; NULL for normal bills
--
-- Safe for existing data: all columns have a constant default or allow NULL, so
-- existing bills become type 'normal' with no fees and no people count.
-- Run once against existing databases (psql or DBeaver), same as 001-005.

ALTER TABLE "Bills"
  ADD COLUMN IF NOT EXISTS "billType" VARCHAR(20) NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS "billAdditionalFees" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "billPeopleCount" INTEGER NULL;

ALTER TABLE "Bills"
  ADD CONSTRAINT "Bills_type_valid"
    CHECK ("billType" IN ('normal', 'delivery')),
  ADD CONSTRAINT "Bills_additional_fees_is_array"
    CHECK (jsonb_typeof("billAdditionalFees") = 'array'),
  ADD CONSTRAINT "Bills_people_count_range"
    CHECK ("billPeopleCount" IS NULL OR "billPeopleCount" BETWEEN 1 AND 50),
  ADD CONSTRAINT "Bills_delivery_fields"
    CHECK (
      "billType" = 'delivery'
      OR ("billPeopleCount" IS NULL AND "billAdditionalFees" = '[]'::jsonb)
    );

-- Rollback (only if needed):
-- ALTER TABLE "Bills"
--   DROP CONSTRAINT "Bills_delivery_fields",
--   DROP CONSTRAINT "Bills_people_count_range",
--   DROP CONSTRAINT "Bills_additional_fees_is_array",
--   DROP CONSTRAINT "Bills_type_valid",
--   DROP COLUMN "billPeopleCount",
--   DROP COLUMN "billAdditionalFees",
--   DROP COLUMN "billType";
