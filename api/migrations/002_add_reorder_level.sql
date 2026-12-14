ALTER TABLE stock_items
  ADD COLUMN reorder_level numeric(12, 3) CHECK (reorder_level >= 0);
