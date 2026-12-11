# Pantry: notes for whoever works on it next

Pantry tracks what is in each kitchen's stock room for a small restaurant group, replacing a
shared spreadsheet. This file is for the next developer, human or AI. The people who own Pantry
do not write code day to day, so keep [README.md](README.md) followable by them.

## Stack

- TypeScript everywhere, Node 22 (`.nvmrc`), npm workspaces: `api/` and `web/`.
- `api/`: Fastify and `pg` (node-postgres). No ORM, no migrations tool, and no tables yet.
- `web/`: React and Vite, plain CSS.
- PostgreSQL 16, run with Docker Compose.
- Tests: Vitest in both packages; the web tests use Testing Library and jsdom.
- Formatting: Prettier. There is no ESLint.

## Layout

```
.github/workflows/ci.yml  CI: two jobs side by side, checks and tests, and the whole stack in Compose
api/src/app.ts            buildApp(): the Fastify app, its database pool and its routes
api/src/app.test.ts       API tests, run against a real Postgres through app.inject
api/src/server.ts         Starts the API: reads env, listens, closes the pool on SIGTERM/SIGINT
api/tsconfig.json         Type checking (tests included); tsconfig.build.json builds to dist/ without tests
web/index.html            The HTML page Vite serves
web/src/main.tsx          Mounts the React app
web/src/App.tsx           The status page at /
web/src/App.test.tsx      Status page tests, with fetch mocked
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

1. Add the route in `buildApp()` in `api/src/app.ts`, under `/api/`. Use the `pool` there for
   queries, always with parameters (`pool.query('... where id = $1', [id])`), never by building
   SQL strings. When `app.ts` grows, move routes into `api/src/routes/` as Fastify plugins.
2. Add tests next to it in `api/src/*.test.ts`: build the app with `buildApp()` and call it with
   `app.inject()`, and close it in `afterEach`. Tests use the real Postgres, which today is the
   same `pantry` database the app uses on a laptop. The first ticket whose tests write rows must
   give the tests a database of their own (for example `pantry_test`) and keep test files from
   sharing rows, so a test run never touches local data.

## How to add a page

There is no router yet, as there is only one page. The first ticket that adds a second page adds
a router (choose it in that ticket). Put components in `web/src/`, styles in `web/src/index.css`,
and a `*.test.tsx` next to each component that mocks `fetch` as `App.test.tsx` does. Call the API
with relative URLs (`/api/...`); the dev server proxies them.

## The database

There are no tables yet. The first feature ticket adds the first table, and chooses how schema
changes (migrations) are written and run; nothing is chosen yet. Put whatever it is under `api/`,
make it run in Docker Compose and in CI, and document it here and in the README.

## Rules

- One branch per ticket; open a pull request against `main`. Never commit to `main` directly.
- CI must pass before merging.
- Add or update tests with every change.
- When a command or a setup step changes, update README.md and this file in the same pull request.
- No secrets in the repository. Name each one in `.env.example` with an empty or local value,
  and keep the real value out of git (`.env` is ignored).
- Keep it small: no features or abstractions beyond what the ticket asks for, and comments only
  where the code cannot say why.
