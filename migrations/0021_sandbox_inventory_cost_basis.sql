-- Preserve the cost basis of inventory already on hand. Listed unit cost can
-- change for future restocks, but existing inventory is sold at its recorded
-- basis instead of being repriced by a terms update.

PRAGMA foreign_keys = ON;

ALTER TABLE ventures ADD COLUMN inventory_unit_cost INTEGER
  CHECK (inventory_unit_cost IS NULL OR (inventory_unit_cost >= 0 AND typeof(inventory_unit_cost) = 'integer'));

UPDATE ventures SET inventory_unit_cost = unit_cost;
