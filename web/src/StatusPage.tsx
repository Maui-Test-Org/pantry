import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

type Status = 'up' | 'down' | 'unknown';

interface Health {
  api: Status;
  database: Status;
}

async function fetchHealth(): Promise<Health> {
  let body: Partial<Health>;
  try {
    const response = await fetch('/api/health');
    // The API answers 503 with a JSON body when only the database is down,
    // so the body is read whatever the status code.
    body = (await response.json()) as Partial<Health>;
  } catch {
    body = {};
  }
  if (body.api !== 'up') {
    // Without the API nothing checked the database, so its state is not known.
    return { api: 'down', database: 'unknown' };
  }
  return { api: 'up', database: body.database === 'up' ? 'up' : 'down' };
}

export function StatusPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [checking, setChecking] = useState(false);

  const latestCheck = useRef(0);

  const check = useCallback(async () => {
    const thisCheck = ++latestCheck.current;
    setChecking(true);
    const result = await fetchHealth();
    // An older check can finish after a newer one; only the newest may update the page.
    if (thisCheck !== latestCheck.current) return;
    setHealth(result);
    setChecking(false);
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  return (
    <main>
      <h1>Pantry</h1>
      <p>Pantry is running.</p>
      <ul className="statuses" aria-live="polite">
        <StatusRow label="Web app" status="up" />
        <StatusRow label="API" status={health?.api} />
        <StatusRow label="Database" status={health?.database} />
      </ul>
      <button type="button" onClick={check} disabled={checking}>
        {checking ? 'Checking…' : 'Check again'}
      </button>
      <p>
        <Link to="/">Back to the stock list</Link>
      </p>
    </main>
  );
}

const STATUS_TEXT: Record<Status, string> = {
  up: 'Up',
  down: 'Down',
  unknown: 'Unknown',
};

function StatusRow({ label, status }: { label: string; status?: Status }) {
  const text = status ? STATUS_TEXT[status] : 'Checking…';
  return (
    <li>
      <span>{label}</span>
      <span className={`status status-${status ?? 'checking'}`}>{text}</span>
    </li>
  );
}
