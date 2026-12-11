# Pantry

Pantry keeps track of what is in each kitchen's stock room, so the restaurant group has one
place to check stock instead of a shared spreadsheet.

It is a web app that staff open in a browser, with a small API behind it that keeps the stock in
a PostgreSQL database. Right now it has one page, a status page that shows whether the web app,
the API and the database are up. Stock features come in later tickets.

## Run it on your laptop

You only need Docker Desktop. It runs the web app, the API and the database for you.

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it. Wait
   until it says Docker is running.
2. Get the code. Either:
   - with Git: `git clone https://github.com/Maui-Test-Org/pantry.git`, or
   - on the [GitHub page](https://github.com/Maui-Test-Org/pantry), click the green **Code**
     button, then **Download ZIP**, and unzip it. The unzipped folder is called `pantry-main`; that is
     the folder the steps below call `pantry`.
3. Open a terminal in the `pantry` folder:
   - Mac: open the Terminal app, type `cd ` (with a space), drag the `pantry` folder onto the
     window, and press Enter.
   - Windows: open the `pantry` folder in File Explorer, click the address bar, type
     `powershell`, and press Enter.
4. Start Pantry:

   ```sh
   docker compose up --build
   ```

   The first time takes a few minutes while it downloads what it needs. It is ready when the
   messages slow down and you see `VITE ... ready`.

5. Open <http://localhost:5173> in your browser.

When everything works, the page shows **Pantry** and three rows, **Web app**, **API** and
**Database**, each marked **Up** in green. If a row says **Down** in red, that part is not
working; press **Check again** after fixing it. If the API is down, the database shows
**Unknown**, because the page checks the database through the API.

### Stop it

- Press `Ctrl+C` in the terminal where Pantry is running.
- To also remove the stopped containers, run `docker compose down`. Your data is kept.
- To start from an empty database, run `docker compose down -v`. This deletes all Pantry data
  on your laptop.

### Common problems

- **"Cannot connect to the Docker daemon" or "docker: command not found"**: Docker Desktop is
  not running or not installed. Open Docker Desktop, wait until it says it is running, and try
  again.
- **"port is already allocated" or "address already in use"**: another program is using port
  5173, 3000 or 5432 (often another copy of Pantry, or a PostgreSQL installed on your laptop).
  Stop that program, or run `docker compose down` in any other Pantry folder, and try again.
- **The page does not open**: wait a minute after starting; the first start is slow. Check the
  terminal for red error messages.

## Run the tests

### The Docker way

In a terminal in the `pantry` folder, run:

```sh
docker compose run --build --rm api npm test
```

It rebuilds Pantry with your latest changes, starts the database if it is not already running,
runs every test, and prints how many passed.

### The Node way

1. Install Node.js 22, version 22.22.2 or a later 22.x (Node 23 and 24 are not supported) (the major version is in `.nvmrc`; with nvm,
   run `nvm install` then `nvm use`).
2. Install the dependencies: `npm ci`
3. Start only the database: `docker compose up -d db`
4. Run the tests: `npm test`

The API tests use the database at `postgres://pantry:pantry@localhost:5432/pantry` unless
`DATABASE_URL` is set.

## For developers

Read [AGENTS.md](AGENTS.md): how the code is laid out, every command, and the rules for working
on this repository.
