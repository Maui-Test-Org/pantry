---
paths:
  - "api/migrations/**"
---

# Migrations

The stock room's data is the only copy the restaurant group has, so a migration must never lose or block it.

- The first line of every migration is a comment saying why it exists: `-- Why: <the reason, in one sentence>`.
- A column added to a table that already has rows is nullable or has a default, so the migration runs on a full database.
- Name every constraint you add (`CONSTRAINT stock_items_reorder_level_check CHECK (...)`), so a later migration can drop or change it by name.
- Test a new migration against a database that already holds rows, not only an empty one.
