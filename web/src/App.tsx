import { useCallback, useEffect, useState } from 'react';

type Status = 'up' | 'down';

interface Health {
  api: Status;
  database: Status;
}

async function fetchHealth(): Promise<Health> {
  try {
    const response = await fetch('/api/health');
    // The API answers 503 with a JSON body when only the database is down,
    // so the body is read whatever the status code.
    const body = (await response.json()) as Partial<Health>;
    return {
      api: body.api === 'up' ? 'up' : 'down',
      database: body.database === 'up' ? 'up' : 'down',
    };
  } catch {
    return { api: 'down', database: 'down' };
  }
}

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    setHealth(await fetchHealth());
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
    </main>
  );
}

function StatusRow({ label, status }: { label: string; status?: Status }) {
  const text =
    status === 'up' ? 'Up' : status === 'down' ? 'Down' : 'Checking…';
  return (
    <li>
      <span>{label}</span>
      <span className={`status status-${status ?? 'checking'}`}>{text}</span>
    </li>
  );
}
