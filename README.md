# Pantry

Pantry keeps track of what is in each kitchen's stock room, so the restaurant group has one
place to check stock instead of a shared spreadsheet.

It is a web app that staff open in a browser, with a small API behind it that keeps the stock in
a PostgreSQL database. It has three pages:

- **The stock list** (the page Pantry opens on): every item in the stock room, with how much is
  left and its unit, sorted by name.
- **The shopping list**: only the items that need ordering, out of stock first.
- **The status page** (<http://localhost:5173/status>, or **Status** at the top right of every
  page): shows whether the web app, the API and the database are up.

**Stock**, **Shopping list** and **Status** at the top of every page switch between them. Pantry is made for phones
as much as for laptops.

## Use the stock list

Each item is one row: its name on the left, how much is left and its unit on the right. An item
with none left is marked **Out of stock**. An item at or below its reorder level is marked **Low**.

- **Add an item**: press **Add item** (at the bottom of the screen on a phone, at the top right on
  a laptop). Fill in **Name**, **Amount** and **Unit**, and **Reorder at** if you want one, then
  press **Add**. The amount can have
  decimals, like `2.5`. For the unit, type your own or pick a suggestion (kg, g, L, ml, bottles,
  pieces, packs). Each name can be on the list only once: `Flour` and `flour` count as the same
  item; if it is already there, Pantry says so and keeps what you typed.
- **When you use some**: tap the item. With **Used** selected, tap a quick amount (**1**, **2**,
  **5** or **All**) or type how much you used, then press the green button, which says what will
  happen (for example **Use 2 kg**). Pantry takes it off the amount and shows "Used 2 kg of
  Flour" at the bottom of the screen. If you try to use more than is left, Pantry refuses and says
  how much is left (for example "Only 2 kg left"), so the amount never goes below zero.
- **After a delivery or a stock count**: tap the item, choose **New total**, type the new amount
  and press **Set to ...**. An item that is out of stock opens on **New total**.
- **Reorder levels**: a reorder level is how low an item can get before you order more, for
  example `5` kg for flour. It is optional: an item without one is never marked Low. To set or
  change it on an item you already have, tap the item, choose **Reorder at**, type the level and
  press **Mark Low at ...**. The amount does not change. To remove it, choose **Reorder at** and
  press **Remove reorder level**. Using stock down to the level marks the item **Low** straight
  away; setting a new total above the level clears it. Out of stock is shown as **Out of stock**
  rather than **Low**.

### Item photos

On staging, choose **Add photo (optional)** when adding stock. To add or replace a photo later,
open the item and press **Add photo** or **Replace photo**. Choose an existing picture or press **Take photo** on your phone.
Use **Remove selected photo** to finish adding an item without the picture. Selecting a replacement saves it immediately without changing stock.
Only a small JPEG is kept, not the original. Photos appear beside items on both lists.
Anyone who can open staging can see and change them through Pantry. Use test photos only.

## Use the shopping list

The **Shopping list** page shows only what needs ordering: every item that is **Out of stock** or
**Low**. Out-of-stock items come first, each group sorted by name. For each item it shows how much
is left and its reorder level. When nothing needs ordering it says **Nothing to order**. The page
only reads the list: to change an amount or a level, go back to the **Stock** page.

Press **Cancel**, tap outside the box or press `Esc` to close it without changing anything. While
Pantry is saving a change, the box stays open until the save finishes.

Amounts can use a comma or a dot (`0,5` or `0.5`). Pantry refuses `0` when using some, negative
numbers and amounts with more than 3 decimal places, and says why in the box.

Items cannot be renamed or deleted yet.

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

When everything works, the page shows **Stock list** and either your items or "No items yet"
with an **Add your first item** button. If it says "Could not load the stock list" instead, open the
status page: <http://localhost:5173/status>.

The status page shows **Status** and three rows, **Web app**, **API** and **Database**, each
marked **Up** in green when everything works. If a row says **Down** in red, that part is not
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

The tests never touch your Pantry data: the API tests use a separate database called
`pantry_test` on the same Postgres (`localhost:5432` unless `DATABASE_URL` is set), which they
create the first time.

## Staging

Staging is a shared test copy of Pantry on Google Cloud. Anyone with its address can open it and
add, use or change stock, and it has **no login**, so use only test data there. It starts empty.

### What runs where

Everything is in Google Cloud project `maui-test-517710`, region `asia-southeast2` (Jakarta).

- **pantry-web**: a Cloud Run service with the web app, at the address below.
- **pantry-api**: a Cloud Run service with the API. It has its own address, and the web app sends
  its `/api` calls there, so you never need that address yourself.
- **pantry-staging**: a Cloud SQL PostgreSQL 16 database, database `pantry`. The API runs the
  migrations against it each time it starts, so the tables are created on the first start.

Both services scale to zero when nobody uses them and are as small as Cloud Run allows.

### How to open staging

Open **https://pantry-web-6onowxiqma-et.a.run.app** on a phone or a laptop. The stock list is the first
page. The status page, at `/status` on the same address, shows whether the web app, the API and
the database are **Up**.

### How to put a new version on staging

Use Cloud Shell in the Google Cloud console, with the project `maui-test-517710` selected.

1. Get the latest code from `main`:

   ```sh
   git clone https://github.com/Maui-Test-Org/pantry.git
   cd pantry
   git checkout main && git pull
   ```

2. Deploy it:

   ```sh
   scripts/deploy-staging.sh
   ```

The script builds the API and web images with Cloud Build, puts them in the Artifact Registry
repository `pantry`, deploys `pantry-api` and then `pantry-web`, and prints the web address. It
stops at the first error. It refuses to run if the checkout has uncommitted changes, so every
image is labelled with the commit it was built from.

### Change the staging database password

In Cloud Shell, in the `pantry` folder, run `git checkout main && git pull`, then:

```sh
scripts/rotate_staging.py
```

Use a quiet moment: staging may briefly lose database access. Run only one rotation at a time,
with no deployment in progress. Use the standard staging setup below, with all API traffic on
latest. You need permission to update the Cloud SQL user, read and update secret metadata, add a secret version, update the
Cloud Run service and act as its runtime account (`roles/iam.serviceAccountUser`).

Enter the new password twice at the hidden prompts. Never put it on the command line, in a
file or in chat. The command changes the `pantry` user's password, adds the same value to
`pantry-staging-db-password` and starts a fresh `pantry-api` revision. Only the API uses the
password. Changing Secret Manager alone does not update PostgreSQL.

Wait for **API and database up**, then open [Status](https://pantry-web-6onowxiqma-et.a.run.app/status)
and check all three rows are **Up**.

**Recovery:** These changes are not atomic. If interrupted, wait for any pending Cloud SQL or
Cloud Run operation to finish. Check permissions and service status in the Cloud console, fix
the failed step and rerun the whole command with a fresh password to bring both sides back in
sync. If only the health check failed, check Status and the API revision's traffic first.
Rolling back a revision alone will not restore the database password.

The script locks the secret with a `pantry-rotation` label. After a failure, first confirm
with the team that no rotation or cloud operation is still running. Only then remove that
label from `pantry-staging-db-password` in Secret Manager before retrying. Never remove an
active lock. Existing secret versions are retained.

### One-time setup

Check these steps before the first deployment, including steps 6 and 7 when upgrading to photos.
A person does each one; never paste a password into a chat, a file or the repository.

1. Give the Cloud Run runtime account `pantry-staging-run@maui-test-517710.iam.gserviceaccount.com`
   these two roles: **Cloud SQL Client** (`roles/cloudsql.client`) and **Secret Manager Secret
   Accessor** (`roles/secretmanager.secretAccessor`).
2. Create the database user `pantry` on the `pantry-staging` instance, with a password you choose.
3. Create a Secret Manager secret named `pantry-staging-db-password` and put that password in it
   as its value. Cloud Run reads it from there, so it never goes in the code or the command line.
4. Give the project's default compute account
   `575225359910-compute@developer.gserviceaccount.com` the **Cloud Build Service Account** role
   (`roles/cloudbuild.builds.builder`). Cloud Build runs as that account, and without it every
   build fails because it cannot read the uploaded code.
5. Make sure the person who runs the deploy script can use Cloud Build, Artifact Registry and
   Cloud Run in the project (for example **Editor** plus **Cloud Run Admin**). Cloud Run Admin is
   what lets the script open the services to anyone with the address.

6. Before deploying this version, create `<project-id>-pantry-photos` in Cloud Storage in the
   same region as Pantry. Turn on **Public access prevention** and **Uniform access**. Grant
   **Storage Object User** on this bucket to the API account from step 1. Remove the bucket’s
   default legacy grants so this is its only direct grant for photo contents. Review inherited project access separately.
7. At project level, have an administrator grant the deployer `storage.buckets.get` and
   `storage.buckets.getIamPolicy`. Create a custom role named **Pantry bucket settings reader**
   with only those two permissions (any role ID works for this project-level option). On the project, grant it to the deployer with the condition
   `resource.name == "projects/_/buckets/maui-test-517710-pantry-photos"` (substitute your bucket
   name if different). This grants no access to photo contents.
   For a personal Cloud Shell login, use the project grant above. For automated deployments,
   an administrator can instead grant those same two permissions directly on this bucket to a
   service account or individual federated principal. This option requires the exact project role
   ID `pantryBucketMeta`. Have the administrator grant the deployer `iam.roles.get` separately
   on the project, for example through Role Viewer, so it can check the role. Only trusted administrators should edit that role:
   the script checks its permissions at deployment, not continuously. No other direct roles are accepted.
   The deploy script checks the bucket before building and stops if it cannot confirm these
   settings. It supplies `PHOTO_BUCKET` to the API automatically.

## For developers

Read [AGENTS.md](AGENTS.md): how the code is laid out, every command, and the rules for working
on this repository.

For local Node development,
use a separate private test bucket with application default credentials and set `PHOTO_BUCKET`
in `.env`. Without it, stock works normally but saving photos is unavailable.
