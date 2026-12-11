CREATE TABLE stock_items (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (btrim(name) <> ''),
  quantity numeric(12, 3) NOT NULL CHECK (quantity >= 0),
  unit text NOT NULL CHECK (btrim(unit) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX stock_items_name_key ON stock_items (lower(name));
