-- Why: Remember which private photo belongs to an item without storing the image itself.
ALTER TABLE stock_items ADD COLUMN photo_id uuid;
