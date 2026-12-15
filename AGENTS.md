# Pantry: notes for whoever works on it next

Pantry tracks what is in each kitchen's stock room for a small restaurant group, replacing a
shared spreadsheet. This file is for the next developer, human or AI. The people who own Pantry
do not write code day to day, so keep [README.md](README.md) followable by them.

## Stack

- TypeScript everywhere, Node 22 (`.nvmrc`), npm workspaces: `api/` and `web/`.
- `api/`: Fastify and `pg` (node-postgres). No ORM; plain SQL migrations with a small runner.
- `web/`: React, React Router (declarative mode) and Vite, plain CSS.
- PostgreSQL 16, run with Docker Compose.
- Tests: Vitest in both packages; the web tests use Testing Library and jsdom.
- Formatting: Prettier. There is no ESLint.

## Layout

```
.github/workflows/ci.yml  CI: two jobs side by side, checks and tests, and the whole stack in Compose
api/migrations/           Numbered SQL migrations (001_create_stock_items.sql, ...), applied in name order
api/src/photos.ts         Private object storage and thumbnail encoding
api/src/app.ts            buildApp(): the Fastify app, its database pool, /api/health, and the route plugins
api/src/app.test.ts       Health check tests, run against a real Postgres through app.inject
api/src/routes/stock.ts   The stock routes (/api/stock, /api/shopping-list) as a Fastify plugin, and stock.test.ts beside it
api/src/migrate.ts        migrate(): applies the migrations not yet applied; migrate.test.ts beside it
api/src/server.ts         Starts the API: reads env, listens, migrates, closes the pool on SIGTERM/SIGINT;
                          server.test.ts runs it against a database that starts late
api/src/test-database.ts  Vitest global setup: creates and migrates the pantry_test database
api/vitest.config.ts      API test config: the global setup, and test files one at a time
api/tsconfig.json         Type checking (tests included); tsconfig.build.json builds to dist/ without tests
web/index.html            The HTML page Vite serves
web/src/main.tsx          Mounts the React app inside the BrowserRouter
web/src/App.tsx           The routes, inside the AppShell: / is the stock list, /shopping-list the shopping list, /status the status page, any other not found
web/src/StockPage.tsx     The stock list: one row per item, the update sheet (Used / New total / Reorder at) and the add sheet
web/src/ShoppingPage.tsx  The shopping list at /shopping-list: the items that are low or out of stock
web/src/StatusPage.tsx    The status page at /status
web/src/NotFoundPage.tsx  "Page not found", with a button back to the stock list
web/src/ui/ItemPhoto.tsx  Shared thumbnail, camera and file picker
web/src/ui/               The shared building blocks every page uses (see "How to add a page")
web/src/*.test.tsx        Tests next to each component, with fetch mocked
web/src/test-setup.ts     Vitest setup: stands in for <dialog>'s showModal/close, which jsdom lacks
web/src/index.css         All the styling: the design tokens first, then each piece
web/vite.config.ts        Vite: dev server, the /api proxy, and the Vitest setup
docker-compose.yml        db, api and web for local use; the one-command way to run Pantry
Dockerfile                One node:22-alpine image used by both the api and web services
api/Dockerfile            The API image for Cloud Run (built from the repository root)
web/Dockerfile            The web app image for Cloud Run: the Vite build served by nginx
web/nginx/                nginx template for the web image: /api goes to API_URL, other paths to index.html
deploy/cloudbuild.yaml    Cloud Build config that builds one of the two images above
scripts/deploy-staging.sh Builds both images and deploys them to the staging Cloud Run services
scripts/check_photo_policy.py Verifies runtime access and the optional metadata-only role before builds
scripts/rotate_staging.py Rotates the staging database password in Cloud Shell (see README)
.env.example              Every environment variable, with local values
CLAUDE.md                 Points Claude Code at this file
```

## Commands

Run from the repository root.

| Command                                         | What it does                                                 |
| ----------------------------------------------- | ------------------------------------------------------------ |
| `docker compose up --build`                     | Runs everything: web on :5173, API on :3000, db on :5432     |
| `docker compose up -d db`                       | Starts only Postgres, for the Node commands below            |
| `docker compose down` / `down -v`               | Stops everything / also deletes the database volume          |
| `docker compose run --build --rm api npm test`  | Runs all the tests inside Docker (starts the db if needed)   |
| `python3 -B scripts/test_check_photo_policy.py` | Tests the photo bucket policy offline                        |
| `python3 -B scripts/test_rotate_staging.py`     | Tests staging rotation offline with Python 3                 |
| `npm ci`                                        | Installs dependencies exactly as in `package-lock.json`      |
| `npm run dev`                                   | API (`tsx watch`) and web (Vite) together, reloading on save |
| `npm test`                                      | All tests in both packages                                   |
| `npm run typecheck`                             | `tsc --noEmit` in both packages                              |
| `npm run build`                                 | API to `api/dist` with `tsc`, web to `web/dist` with Vite    |
| `npm run format` / `npm run format:check`       | Formats with Prettier / checks formatting, as CI does        |
| `npm run <script> -w api` (or `-w web`)         | Runs one package's script                                    |

`npm run dev` needs Postgres (`docker compose up -d db`) and a `.env` file: `cp .env.example .env`.
The API and the Vite dev server both read the root `.env`; a variable set in the environment wins.

Docker Compose runs the code copied into the image when it was built, with no live reload: after
changing code, run `docker compose up --build` again. Use `npm run dev` while developing.

## Configuration

Every variable is listed in `.env.example`. The `pantry`/`pantry` database credentials there and
in `docker-compose.yml` are local development values, not secrets.

- `PHOTO_BUCKET`: optional private Cloud Storage bucket (see Item photos).
- `DATABASE_URL`: required by the API; it refuses to start without it.
- `PORT` (default 3000) and `HOST` (default 0.0.0.0): where the API listens.
- `API_URL` (default http://localhost:3000): where the Vite dev server proxies `/api`.
- Staging (Cloud Run) reads `DATABASE_URL` without a password and takes the password from
  `PGPASSWORD`; the web image reads `API_URL` as the API's https address. See the Staging section
  of README.md. `PORT` is set by Cloud Run (8080 locally).

## How to add an API route

1. Add the route under `/api/` in a Fastify plugin in `api/src/routes/`, registered from
   `buildApp()` in `api/src/app.ts` with the `pool`, like `routes/stock.ts`. Use the pool for
   queries, always with parameters (`pool.query('... where id = $1', [id])`), never by building
   SQL strings. Validate bodies and
   params with Fastify's JSON schema. `pg` returns `numeric` as a string: cast it in SQL
   (`quantity::float8`) or convert it before it reaches a response.
2. Add tests next to it in `api/src/**/*.test.ts`: build the app with `buildApp()` and call it
   with `app.inject()`, and close it in `afterEach`. Take the database URL from
   `inject('databaseUrl')` (from `vitest`), never from `DATABASE_URL`: it points at the
   `pantry_test` database (see "The database"). Test files run one at a time; a file that writes
   rows clears its tables in `beforeEach` (`TRUNCATE stock_items RESTART IDENTITY`).

## How to add a page

Pages are routed with React Router (the `react-router` package) in declarative mode:
`<BrowserRouter>` in `main.tsx`, `<Routes>` in `App.tsx`.

1. Write the page as a component in `web/src/`, for example `web/src/OrdersPage.tsx`. It renders
   only its content: `AppShell` gives every page the header ("Pantry" and the Stock / Status nav)
   and the `<main>`. Start it with `<PageHeader title="Orders" actions={...} />`. Link between
   pages with `<Link to="/...">` from `react-router`, never a plain `<a>`, so the page does not
   reload.
2. Add a `<Route path="/orders" element={<OrdersPage />} />` inside the `AppShell` route in
   `App.tsx`, and a `<NavLink>` in `web/src/ui/AppShell.tsx` if it belongs in the nav.
3. Add a `*.test.tsx` next to it that mocks `fetch` as `StockPage.test.tsx` does, and renders the
   page inside a `<MemoryRouter>` (a `Link` needs a router). `App.test.tsx` checks the routes.
   A `Sheet` works in tests: `test-setup.ts` gives jsdom `showModal`, `close` and Escape.

Build pages from the pieces in `web/src/ui/`, and add a piece there when a second page needs it:

- `Button`: `variant` `primary` (the page's one main action), `secondary` (default), `ghost`
  (Cancel and other quiet actions) or `danger`; `size` `md` (44px, the smallest touch target) or
  `lg`; `block` for full width. `buttonClass({...})` gives a `Link` the same look.
- `Field`: a labelled input with an optional `hint` and `error` shown under it (the error as an
  alert). Both are linked to the input with `aria-describedby`. Every other prop goes to the
  `<input>`. Forms use `noValidate` and show their own messages, not browser bubbles.
- `Sheet`: a modal on the native `<dialog>`: a bottom sheet on phones, a centred dialog from
  40rem up. Render it to open it and stop rendering it to close it. It never closes itself:
  Escape and a tap outside call `onClose` and the parent decides, so a sheet can refuse to close
  while a save is in flight. A tap counts as outside only when it starts and ends on the
  backdrop. It is labelled by its `title`, focuses the element marked `data-autofocus` (or the
  title), and gives focus back to the opener, or to `returnFocus()` when the opener is gone.
- `PageHeader`: the page's `<h1>`, an optional subtitle, and its actions on the right.
- `Toast`: a short confirmation in a polite live region (`role="status"`); it hides itself.
- `.card`, `.badge` (with `.badge-danger` or `.status-up` / `.status-down`), `.alert alert-danger`
  and `.empty-state` are plain classes in `index.css`.

Style with the design tokens at the top of `web/src/index.css` (`--color-*`, `--space-*`,
`--radius-*`, `--shadow-*`, `--text-*`, `--focus-ring`, `--tap`), never with new hex values or
pixel sizes, so a change there restyles every page. Their text and background pairs meet WCAG AA;
check a new pair before adding it. Keep inputs at 16px (smaller makes phones zoom in), touch
targets at least `--tap`, and check the page at 320px wide: nothing may scroll sideways.

Call the API with relative URLs (`/api/...`); the dev server proxies them. The Vite dev server
answers any other path, such as `/status`, with `index.html`, so a page reloads at its own URL.

## The database

Schema changes are plain SQL files in `api/migrations/`, applied by `migrate()` in
`api/src/migrate.ts`. The API runs it every time it starts, just after it starts listening, so
`docker compose up --build`, `npm run dev` and `npm start` all bring the database up to date.
When Postgres cannot be reached, the API keeps answering (`/api/health` reports the database
down) and tries the migrations again every 3 seconds, logging each failure, until they succeed;
until then the stock routes answer with errors.
It records each applied file's name in the `schema_migrations` table, applies the others in
file name order, each in its own transaction, and holds a Postgres advisory lock while it works,
so two API processes starting together cannot both apply a file.

Tables today: `stock_items` (`id`, `name`, `quantity` as `numeric(12,3)` that cannot go below 0,
`unit`, `reorder_level` as `numeric(12,3)` (null when the item is never reordered, else 0 or more),
`photo_id` (nullable UUID), `created_at`, `updated_at`), with names unique ignoring case (`lower(name)`). An item is Low when
its quantity is above 0 and at or below its reorder level; that rule is written once, in
`api/src/routes/stock.ts`, and the API returns it as `low`.

To change the schema:

1. Add a new file with the next number: `api/migrations/002_what_it_does.sql`. Keep the
   three-digit prefix: files are applied in name order.
2. Never edit or rename a file that has been merged: databases that already ran it will not run
   it again. Fix a mistake with a new file.
3. Restart the API (or run the tests), and check the change in `api/src/**/*.test.ts`.

The tests use their own database, `pantry_test`, on the same Postgres server as `DATABASE_URL`
(or `postgres://pantry:pantry@localhost:5432/pantry` when it is unset). `api/src/test-database.ts`
creates it when missing and migrates it before the tests start, so `npm test`, CI and
`docker compose run --build --rm api npm test` never touch the `pantry` database. The Postgres
user needs permission to create databases, which the `pantry` user in Compose and CI has.
`migrate.test.ts` also creates and drops a `pantry_test_migrate` database, and `server.test.ts` a
`pantry_test_server` database.

## Rules

- One branch per ticket; open a pull request against `main`. Never commit to `main` directly.
- CI must pass before merging.
- Add or update tests with every change.
- When a command or a setup step changes, update README.md and this file in the same pull request.
- No secrets in the repository. Name each one in `.env.example` with an empty or local value,
  and keep the real value out of git (`.env` is ignored).
- Keep it small: no features or abstractions beyond what the ticket asks for, and comments only
  where the code cannot say why.

## Item photos

`api/migrations/003_item_photo.sql` adds nullable `stock_items.photo_id` (UUID). The API stores
only resized JPEGs in the private `PHOTO_BUCKET` using application default credentials. See README
for setup. Tests inject an in-memory photo store. POST stock accepts an optional base64 JPEG;
PUT and GET `/api/stock/:id/photo` replace and serve it. Both list pages use `ui/ItemPhoto.tsx`.
