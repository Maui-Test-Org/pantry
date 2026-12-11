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
api/src/app.ts            buildApp(): the Fastify app, its database pool, /api/health, and the route plugins
api/src/app.test.ts       Health check tests, run against a real Postgres through app.inject
api/src/routes/stock.ts   The stock routes (/api/stock) as a Fastify plugin, and stock.test.ts beside it
api/src/migrate.ts        migrate(): applies the migrations not yet applied; migrate.test.ts beside it
api/src/server.ts         Starts the API: reads env, listens, migrates, closes the pool on SIGTERM/SIGINT;
                          server.test.ts runs it against a database that starts late
api/src/test-database.ts  Vitest global setup: creates and migrates the pantry_test database
api/vitest.config.ts      API test config: the global setup, and test files one at a time
api/tsconfig.json         Type checking (tests included); tsconfig.build.json builds to dist/ without tests
web/index.html            The HTML page Vite serves
web/src/main.tsx          Mounts the React app inside the BrowserRouter
web/src/App.tsx           The routes: / is the stock list, /status the status page, any other the not found page
web/src/StockPage.tsx     The stock list: the table, the add form, and each row's Used / New total
web/src/StatusPage.tsx    The status page at /status
web/src/NotFoundPage.tsx  "Page not found", with a link back to the stock list
web/src/*.test.tsx        Tests next to each component, with fetch mocked
web/src/index.css         All the styling
web/vite.config.ts        Vite: dev server, the /api proxy, and the Vitest setup
docker-compose.yml        db, api and web for local use; the one-command way to run Pantry
Dockerfile                One node:22-alpine image used by both the api and web services
.env.example              Every environment variable, with local values
CLAUDE.md                 Points Claude Code at this file
```

## Commands

Run from the repository root.

| Command                                        | What it does                                                 |
| ---------------------------------------------- | ------------------------------------------------------------ |
| `docker compose up --build`                    | Runs everything: web on :5173, API on :3000, db on :5432     |
| `docker compose up -d db`                      | Starts only Postgres, for the Node commands below            |
| `docker compose down` / `down -v`              | Stops everything / also deletes the database volume          |
| `docker compose run --build --rm api npm test` | Runs all the tests inside Docker (starts the db if needed)   |
| `npm ci`                                       | Installs dependencies exactly as in `package-lock.json`      |
| `npm run dev`                                  | API (`tsx watch`) and web (Vite) together, reloading on save |
| `npm test`                                     | All tests in both packages                                   |
| `npm run typecheck`                            | `tsc --noEmit` in both packages                              |
| `npm run build`                                | API to `api/dist` with `tsc`, web to `web/dist` with Vite    |
| `npm run format` / `npm run format:check`      | Formats with Prettier / checks formatting, as CI does        |
| `npm run <script> -w api` (or `-w web`)        | Runs one package's script                                    |

`npm run dev` needs Postgres (`docker compose up -d db`) and a `.env` file: `cp .env.example .env`.
The API and the Vite dev server both read the root `.env`; a variable set in the environment wins.

Docker Compose runs the code copied into the image when it was built, with no live reload: after
changing code, run `docker compose up --build` again. Use `npm run dev` while developing.

## Configuration

Every variable is listed in `.env.example`. The `pantry`/`pantry` database credentials there and
in `docker-compose.yml` are local development values, not secrets.

- `DATABASE_URL`: required by the API; it refuses to start without it.
- `PORT` (default 3000) and `HOST` (default 0.0.0.0): where the API listens.
- `API_URL` (default http://localhost:3000): where the Vite dev server proxies `/api`.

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

1. Write the page as a component in `web/src/`, for example `web/src/OrdersPage.tsx`, with its
   styles in `web/src/index.css`. Link between pages with `<Link to="/...">` from `react-router`,
   never a plain `<a>`, so the page does not reload.
2. Add a `<Route path="/orders" element={<OrdersPage />} />` in `App.tsx`.
3. Add a `*.test.tsx` next to it that mocks `fetch` as `StockPage.test.tsx` does, and renders the
   page inside a `<MemoryRouter>` (a `Link` needs a router). `App.test.tsx` checks the routes.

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
`unit`, `created_at`, `updated_at`), with names unique ignoring case (`lower(name)`).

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
