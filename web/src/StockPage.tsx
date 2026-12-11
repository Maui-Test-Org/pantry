import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link } from 'react-router';

export interface StockItem {
  id: number;
  name: string;
  quantity: number;
  unit: string;
}

const UNIT_SUGGESTIONS = ['kg', 'g', 'L', 'ml', 'bottles', 'pieces', 'packs'];

// Matches the API's limits, so the browser stops most mistakes before they are sent.
const MAX_AMOUNT = 1_000_000;
const STEP = 0.001;

async function send(
  url: string,
  method: string,
  body: object,
): Promise<StockItem> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach Pantry. Check the status page.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Only a 4xx carries the API's own message for people; anything else may be a raw
    // server error, such as a database address.
    const clientError = response.status >= 400 && response.status < 500;
    throw new Error(
      clientError && typeof data?.message === 'string' && data.message
        ? data.message
        : 'Something went wrong. Try again, or check the status page.',
    );
  }
  return data as StockItem;
}

export function StockPage() {
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  const latestLoad = useRef(0);
  const loading = useRef(false);

  const load = useCallback(async () => {
    const thisLoad = ++latestLoad.current;
    loading.current = true;
    try {
      const response = await fetch('/api/stock');
      if (!response.ok) throw new Error(String(response.status));
      const list = (await response.json()) as StockItem[];
      // An older load can finish after a newer one; only the newest may update the list.
      if (thisLoad !== latestLoad.current) return;
      setItems(list);
      setLoadError(false);
    } catch {
      if (thisLoad !== latestLoad.current) return;
      setLoadError(true);
    } finally {
      if (thisLoad === latestLoad.current) loading.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const replaceItem = (changed: StockItem) => {
    setItems(
      (current) =>
        current?.map((item) => (item.id === changed.id ? changed : item)) ??
        null,
    );
    // A load still in flight may have read the old amount; a new load supersedes it.
    if (loading.current) void load();
  };

  return (
    <main className="stock">
      <nav>
        <Link to="/status">Status</Link>
      </nav>
      <h1>Stock list</h1>
      <AddItemForm onAdded={load} />
      {loadError && items !== null && (
        <p className="error" role="alert">
          Could not refresh the stock list. Reload the page to try again.
        </p>
      )}
      {items === null ? (
        loadError ? (
          <p className="error" role="alert">
            Could not load the stock list. Check the{' '}
            <Link to="/status">status page</Link>.
          </p>
        ) : (
          <p>Loading stock…</p>
        )
      ) : items.length === 0 ? (
        <p>No items yet. Add the first one above.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Amount</th>
              <th scope="col">Unit</th>
              <th scope="col">Change amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <StockRow key={item.id} item={item} onChanged={replaceItem} />
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

function AddItemForm({ onAdded }: { onAdded: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await send('/api/stock', 'POST', {
        name,
        quantity: Number(amount),
        unit,
      });
      setName('');
      setAmount('');
      setUnit('');
      await onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="add-item" onSubmit={submit}>
      <h2>Add an item</h2>
      <label>
        Name
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={100}
          pattern=".*\S.*"
        />
      </label>
      <label>
        Amount
        <input
          type="number"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
          min={0}
          max={MAX_AMOUNT}
          step={STEP}
        />
      </label>
      <label>
        Unit
        <input
          value={unit}
          onChange={(event) => setUnit(event.target.value)}
          required
          maxLength={100}
          pattern=".*\S.*"
          list="unit-suggestions"
        />
      </label>
      <datalist id="unit-suggestions">
        {UNIT_SUGGESTIONS.map((suggestion) => (
          <option key={suggestion} value={suggestion} />
        ))}
      </datalist>
      <button type="submit" disabled={saving}>
        {saving ? 'Adding…' : 'Add item'}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function StockRow({
  item,
  onChanged,
}: {
  item: StockItem;
  onChanged: (item: StockItem) => void;
}) {
  const [used, setUsed] = useState('');
  const [total, setTotal] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function change(
    event: FormEvent,
    request: () => Promise<StockItem>,
    clear: () => void,
  ) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      onChanged(await request());
      clear();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <tr>
      <th scope="row">{item.name}</th>
      <td className="amount">{item.quantity}</td>
      <td>{item.unit}</td>
      <td>
        <div className="row-actions">
          <form
            onSubmit={(event) =>
              change(
                event,
                () =>
                  send(`/api/stock/${item.id}/use`, 'POST', {
                    amount: Number(used),
                  }),
                () => setUsed(''),
              )
            }
          >
            <input
              type="number"
              aria-label={`Used amount of ${item.name}`}
              placeholder="Used"
              value={used}
              onChange={(event) => {
                setUsed(event.target.value);
                setError('');
              }}
              required
              min={STEP}
              max={MAX_AMOUNT}
              step={STEP}
            />
            <button
              type="submit"
              disabled={saving}
              aria-label={`Subtract used amount from ${item.name}`}
            >
              Subtract
            </button>
          </form>
          <form
            onSubmit={(event) =>
              change(
                event,
                () =>
                  send(`/api/stock/${item.id}`, 'PATCH', {
                    quantity: Number(total),
                  }),
                () => setTotal(''),
              )
            }
          >
            <input
              type="number"
              aria-label={`New total of ${item.name}`}
              placeholder="New total"
              value={total}
              onChange={(event) => {
                setTotal(event.target.value);
                setError('');
              }}
              required
              min={0}
              max={MAX_AMOUNT}
              step={STEP}
            />
            <button
              type="submit"
              disabled={saving}
              aria-label={`Set total of ${item.name}`}
            >
              Set total
            </button>
          </form>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </td>
    </tr>
  );
}
