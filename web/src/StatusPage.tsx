import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './ui/Button';
import { PageHeader } from './ui/PageHeader';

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
    <>
      <PageHeader
        title="Status"
        subtitle="Pantry is running."
        actions={
          <Button onClick={check} disabled={checking}>
            {checking ? 'Checking…' : 'Check again'}
          </Button>
        }
      />
      <ul className="card statuses" aria-live="polite">
        <StatusRow label="Web app" status="up" />
        <StatusRow label="API" status={health?.api} />
        <StatusRow label="Database" status={health?.database} />
      </ul>
    </>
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
      <span className={`badge status-${status ?? 'checking'}`}>{text}</span>
    </li>
  );
}
