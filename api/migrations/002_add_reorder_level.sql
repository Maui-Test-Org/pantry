-- Optional: an item with no reorder level is never marked Low.
ALTER TABLE stock_items
  ADD COLUMN reorder_level numeric(12, 3) CHECK (reorder_level >= 0);
