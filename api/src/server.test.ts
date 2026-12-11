import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import {
  connect,
  createServer,
  type AddressInfo,
  type Server,
  type Socket,
} from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  inject,
  it,
} from 'vitest';
import pg from 'pg';

// A database of its own, so the migrations the server applies leave pantry_test alone.
const SCRATCH_DATABASE = 'pantry_test_server';
const serverUrl = new URL(inject('databaseUrl'));

let api: ChildProcess | undefined;
let proxy: { server: Server; sockets: Set<Socket> } | undefined;

async function onServer(sql: string) {
  const client = new pg.Client({ connectionString: serverUrl.href });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

function databaseUrlAt(port: number) {
  const url = new URL(serverUrl);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  url.pathname = `/${SCRATCH_DATABASE}`;
  return url.href;
}

// Holds its port from the start, so nothing else can take it, and drops every
// connection until forward() is called: until then the database looks down.
async function databaseStandIn() {
  const sockets = new Set<Socket>();
  let forwarding = false;
  const server = createServer((socket) => {
    if (!forwarding) {
      socket.destroy();
      return;
    }
    const upstream = connect(
      Number(serverUrl.port || 5432),
      serverUrl.hostname,
    );
    for (const end of [socket, upstream]) {
      sockets.add(end);
      end.on('error', () => {});
      end.on('close', () => sockets.delete(end));
    }
    socket.pipe(upstream).pipe(socket);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  proxy = { server, sockets };
  return {
    port: (server.address() as AddressInfo).port,
    forward: () => {
      forwarding = true;
    },
  };
}

// Starts src/server.ts and resolves with its address once it listens.
function startApi(databaseUrl: string) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: '0',
      HOST: '127.0.0.1',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  api = child;
  return new Promise<string>((resolve, reject) => {
    child.on('exit', (code) => reject(new Error(`API exited with ${code}`)));
    child.stdout!.setEncoding('utf8').on('data', (chunk: string) => {
      const address = /Server listening at (http:\/\/127\.0\.0\.1:\d+)/.exec(
        chunk,
      );
      if (address) resolve(address[1]);
    });
  });
}

async function until(check: () => Promise<boolean>) {
  while (!(await check())) await sleep(100);
}

describe('server', () => {
  beforeAll(async () => {
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DATABASE} WITH (FORCE)`);
    await onServer(`CREATE DATABASE ${SCRATCH_DATABASE}`);
  });

  afterEach(async () => {
    if (api && api.exitCode === null && api.signalCode === null) {
      api.kill('SIGKILL');
      await once(api, 'exit');
    }
    api = undefined;
    if (proxy) {
      for (const socket of proxy.sockets) socket.destroy();
      proxy.server.close();
      proxy = undefined;
    }
  });

  afterAll(async () => {
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DATABASE} WITH (FORCE)`);
  });

  it('reports the database down while it is unreachable, then migrates once it is up', async () => {
    const database = await databaseStandIn();
    const base = await startApi(databaseUrlAt(database.port));

    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(503);
    expect(await health.json()).toEqual({ api: 'up', database: 'down' });

    database.forward();
    await until(async () => (await fetch(`${base}/api/stock`)).ok);
    expect(await (await fetch(`${base}/api/stock`)).json()).toEqual([]);
  }, 20_000);

  it('stops cleanly on SIGTERM while waiting for the database', async () => {
    await startApi(databaseUrlAt((await databaseStandIn()).port));

    const exited = once(api!, 'exit');
    api!.kill('SIGTERM');
    expect(await exited).toEqual([0, null]);
  });
});
