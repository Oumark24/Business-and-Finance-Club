-- Preserve the allocated background labor weight alongside each wage payment.
-- Existing immutable wage rows remain unchanged; their null value denotes a
-- pre-allocation legacy record. New rows record the conservation allocation.

PRAGMA foreign_keys = ON;

ALTER TABLE background_wages
  ADD COLUMN labor_weight INTEGER;
