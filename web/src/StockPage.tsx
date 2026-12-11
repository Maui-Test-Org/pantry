import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link } from 'react-router';
import { Button, buttonClass } from './ui/Button';
import { Field } from './ui/Field';
import { PageHeader } from './ui/PageHeader';
import { Sheet } from './ui/Sheet';
import { Toast, type ToastMessage } from './ui/Toast';

export interface StockItem {
  id: number;
  name: string;
  quantity: number;
  unit: string;
}

const UNIT_SUGGESTIONS = ['kg', 'g', 'L', 'ml', 'bottles', 'pieces', 'packs'];
const USED_CHIPS = [1, 2, 5];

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

function amountText(quantity: number | string, unit: string) {
  return `${quantity} ${unit}`;
}

export function StockPage() {
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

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

  const notify = (text: string) => setToast({ id: Date.now(), text });
  const clearToast = useCallback(() => setToast(null), []);

  const replaceItem = (changed: StockItem) => {
    setItems(
      (current) =>
        current?.map((item) => (item.id === changed.id ? changed : item)) ??
        null,
    );
    // A load still in flight may have read the old amount; a new load supersedes it.
    if (loading.current) void load();
  };

  const updating = items?.find((item) => item.id === updatingId);
  const outOfStock = items?.filter((item) => item.quantity === 0).length ?? 0;

  return (
    <div className="stock-page">
      <PageHeader
        title="Stock list"
        subtitle={
          items &&
          items.length > 0 &&
          `${items.length} ${items.length === 1 ? 'item' : 'items'}${
            outOfStock ? `, ${outOfStock} out of stock` : ''
          }`
        }
        actions={
          items?.length !== 0 && (
            <Button
              variant="primary"
              size="lg"
              className="add-item-button"
              onClick={() => setAdding(true)}
            >
              <span aria-hidden="true" className="btn-icon">
                +
              </span>
              Add item
            </Button>
          )
        }
      />
      {loadError && items !== null && (
        <p className="alert alert-danger" role="alert">
          Could not refresh the stock list. Reload the page to try again.
        </p>
      )}
      {items === null ? (
        loadError ? (
          <div className="alert alert-danger" role="alert">
            <p>Could not load the stock list.</p>
            <Link to="/status" className={buttonClass()}>
              Check status
            </Link>
          </div>
        ) : (
          <ul className="stock-list" aria-busy="true">
            <li className="visually-hidden">Loading stock…</li>
            {[0, 1, 2].map((row) => (
              <li key={row} className="stock-row skeleton" aria-hidden="true">
                <span className="skeleton-bar" />
                <span className="skeleton-bar skeleton-bar-short" />
              </li>
            ))}
          </ul>
        )
      ) : items.length === 0 ? (
        <div className="empty-state">
          <p className="empty-state-title">No items yet</p>
          <p>Add what is in the stock room to start keeping track.</p>
          <Button variant="primary" size="lg" onClick={() => setAdding(true)}>
            Add your first item
          </Button>
        </div>
      ) : (
        <ul className="stock-list">
          {items.map((item) => (
            <li key={item.id}>
              <StockRow item={item} onOpen={() => setUpdatingId(item.id)} />
            </li>
          ))}
        </ul>
      )}
      {updating && (
        <UpdateSheet
          key={updating.id}
          item={updating}
          onClose={() => setUpdatingId(null)}
          onChanged={(changed, message) => {
            replaceItem(changed);
            setUpdatingId(null);
            notify(message);
          }}
        />
      )}
      {adding && (
        <AddItemSheet
          onClose={() => setAdding(false)}
          onAdded={(added) => {
            setAdding(false);
            notify(`Added ${added.name}`);
            return load();
          }}
        />
      )}
      <Toast message={toast} onDone={clearToast} />
    </div>
  );
}

function StockRow({ item, onOpen }: { item: StockItem; onOpen: () => void }) {
  const amountId = `stock-amount-${item.id}`;
  const empty = item.quantity === 0;
  return (
    <button
      type="button"
      className="stock-row"
      aria-label={`Update ${item.name}`}
      aria-describedby={amountId}
      onClick={onOpen}
    >
      <span className="stock-row-name">
        {item.name}
        {empty && <span className="badge badge-danger">Out of stock</span>}
      </span>
      <span
        id={amountId}
        className={empty ? 'stock-row-amount is-empty' : 'stock-row-amount'}
      >
        <span className="stock-row-quantity">{item.quantity}</span>{' '}
        <span className="stock-row-unit">{item.unit}</span>
      </span>
      <svg className="stock-row-chevron" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m9 6 6 6-6 6" />
      </svg>
    </button>
  );
}

type Mode = 'use' | 'set';

function UpdateSheet({
  item,
  onClose,
  onChanged,
}: {
  item: StockItem;
  onClose: () => void;
  onChanged: (item: StockItem, message: string) => void;
}) {
  const [mode, setMode] = useState<Mode>(item.quantity > 0 ? 'use' : 'set');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // State updates are not applied between two quick taps; the ref is.
  const inFlight = useRef(false);

  const edit = (next: string) => {
    setAmount(next);
    setError('');
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    const value = Number(amount);
    try {
      const changed =
        mode === 'use'
          ? await send(`/api/stock/${item.id}/use`, 'POST', { amount: value })
          : await send(`/api/stock/${item.id}`, 'PATCH', { quantity: value });
      onChanged(
        changed,
        mode === 'use'
          ? `Used ${amountText(value, item.unit)} of ${item.name}`
          : `Set ${item.name} to ${amountText(value, item.unit)}`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const hasAmount = amount !== '';
  const confirmLabel = saving
    ? 'Saving…'
    : mode === 'use'
      ? hasAmount
        ? `Use ${amountText(amount, item.unit)}`
        : 'Use'
      : hasAmount
        ? `Set to ${amountText(amount, item.unit)}`
        : 'Set total';

  return (
    <Sheet
      title={item.name}
      description={
        item.quantity > 0
          ? `${amountText(item.quantity, item.unit)} in stock`
          : 'Out of stock'
      }
      onClose={onClose}
    >
      <form className="sheet-form" onSubmit={submit}>
        <fieldset className="segmented">
          <legend className="visually-hidden">What to record</legend>
          {(
            [
              ['use', 'Used'],
              ['set', 'New total'],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="segmented-option">
              <input
                type="radio"
                name="mode"
                value={value}
                checked={mode === value}
                onChange={() => {
                  setMode(value);
                  setError('');
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <Field
          label={
            mode === 'use'
              ? `Amount used (${item.unit})`
              : `New total (${item.unit})`
          }
          type="number"
          inputMode="decimal"
          data-autofocus
          value={amount}
          onChange={(event) => edit(event.target.value)}
          required
          min={mode === 'use' ? STEP : 0}
          max={MAX_AMOUNT}
          step={STEP}
          error={error}
        />
        {mode === 'use' && (
          <div className="chips" role="group" aria-label="Quick amounts">
            {USED_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className="chip"
                aria-pressed={amount === String(chip)}
                disabled={chip > item.quantity}
                onClick={() => edit(String(chip))}
              >
                {amountText(chip, item.unit)}
              </button>
            ))}
            <button
              type="button"
              className="chip"
              aria-pressed={hasAmount && Number(amount) === item.quantity}
              disabled={item.quantity === 0}
              onClick={() => edit(String(item.quantity))}
            >
              All
            </button>
          </div>
        )}
        <div className="sheet-actions">
          <Button variant="ghost" size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={saving || !hasAmount}
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function AddItemSheet({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (item: StockItem) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    setError('');
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    let added: StockItem;
    try {
      added = await send('/api/stock', 'POST', {
        name,
        quantity: Number(amount),
        unit,
      });
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
      return;
    }
    await onAdded(added);
  }

  return (
    <Sheet title="Add an item" onClose={onClose}>
      <form className="sheet-form" onSubmit={submit}>
        <Field
          label="Name"
          data-autofocus
          value={name}
          onChange={(event) => edit(setName)(event.target.value)}
          required
          maxLength={100}
          pattern=".*\S.*"
          autoComplete="off"
        />
        <div className="field-row">
          <Field
            label="Amount"
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(event) => edit(setAmount)(event.target.value)}
            required
            min={0}
            max={MAX_AMOUNT}
            step={STEP}
          />
          <Field
            label="Unit"
            value={unit}
            onChange={(event) => edit(setUnit)(event.target.value)}
            required
            maxLength={100}
            pattern=".*\S.*"
            list="unit-suggestions"
            autoComplete="off"
          />
        </div>
        <datalist id="unit-suggestions">
          {UNIT_SUGGESTIONS.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
        {error && (
          <p className="alert alert-danger" role="alert">
            {error}
          </p>
        )}
        <div className="sheet-actions">
          <Button variant="ghost" size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="lg" disabled={saving}>
            {saving ? 'Adding…' : 'Add'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
