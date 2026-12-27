-- Preserve separate sale and customer measurements on closure audit records.
-- Nullable columns keep pre-metric closure history readable and unmodified.

PRAGMA foreign_keys = ON;

ALTER TABLE venture_closures ADD COLUMN units_sold INTEGER;
ALTER TABLE venture_closures ADD COLUMN sales_transactions INTEGER;
ALTER TABLE venture_closures ADD COLUMN verified_customer_count INTEGER;
ALTER TABLE venture_closures ADD COLUMN aggregate_customer_count INTEGER;
ALTER TABLE venture_closures ADD COLUMN unidentified_records INTEGER;
ALTER TABLE venture_closures ADD COLUMN customer_measurement TEXT;
ALTER TABLE venture_closures ADD COLUMN customer_count_estimated INTEGER;
