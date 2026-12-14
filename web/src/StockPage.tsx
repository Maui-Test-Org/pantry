import { ItemPhoto, PhotoPicker, encodePhoto } from './ui/ItemPhoto';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { flushSync } from 'react-dom';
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
  // Low comes from the API (one rule, in stock.ts), so the web never works it out again.
  reorderLevel: number | null;
  low: boolean;
  photoId?: string | null;
}

const UNIT_SUGGESTIONS = ['kg', 'g', 'L', 'ml', 'bottles', 'pieces', 'packs'];
const USED_CHIPS = [1, 2, 5];

// The API's limits, checked here too so a mistake is explained before anything is sent.
const MAX_AMOUNT = 1_000_000;

// A plain decimal, with a comma or a dot: "2", "0.5", "0,5", ".5". No signs or exponents.
const DECIMAL = /^(\d+([.,]\d*)?|[.,]\d+)$/;

type AmountCheck = { value: number; error?: undefined } | { error: string };

// "" is left to the caller, which knows what to ask for.
export function parseAmount(
  text: string,
  { allowZero = false } = {},
): AmountCheck {
  const trimmed = text.trim();
  if (!DECIMAL.test(trimmed)) return { error: 'Enter a number, like 2 or 0.5' };
  const value = Number(trimmed.replace(',', '.'));
  if (value === 0 && !allowZero) return { error: 'Enter more than 0' };
  if (value > MAX_AMOUNT) {
    return { error: `Enter ${MAX_AMOUNT.toLocaleString('en')} or less` };
  }
  if (Math.round(value * 1000) / 1000 !== value) {
    return { error: 'Use at most 3 decimal places' };
  }
  return { value };
}

function checkAmount(text: string, empty: string, allowZero: boolean) {
  return text.trim() === ''
    ? { error: empty }
    : parseAmount(text, { allowZero });
}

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
    if (response.status === 503 && data?.message === 'Photos unavailable')
      throw new Error(
        'Photo storage unavailable. Try again or continue without a photo.',
      );
    const clientError = response.status >= 400 && response.status < 500;
    throw new Error(
      clientError && typeof data?.message === 'string' && data.message
        ? data.message
        : 'Something went wrong. Try again, or check the status page.',
    );
  }
  return data as StockItem;
}

function amountText(quantity: number, unit: string) {
  return `${quantity} ${unit}`;
}

function rowId(id: number) {
  return `stock-item-${id}`;
}

export function StockPage() {
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [focusAddedId, setFocusAddedId] = useState<number | null>(null);

  const latestLoad = useRef(0);
  const loading = useRef(false);
  const page = useRef<HTMLDivElement>(null);
  const lastAddedId = useRef<number | null>(null);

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

  const addedRowOrTitle = (id: number | null) =>
    (id !== null && document.getElementById(rowId(id))) ||
    page.current?.querySelector('h1');

  // Adding the first item removes the button that opened the add sheet, and focus with it.
  useEffect(() => {
    if (!items?.some((item) => item.id === focusAddedId)) return;
    const active = document.activeElement;
    if (!active || active === document.body)
      addedRowOrTitle(focusAddedId)?.focus();
    setFocusAddedId(null);
  }, [focusAddedId, items]);

  const openAddSheet = () => {
    lastAddedId.current = null;
    setAdding(true);
  };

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
  const low = items?.filter((item) => item.low).length ?? 0;

  return (
    <div className="stock-page" ref={page}>
      <PageHeader
        title="Stock list"
        subtitle={
          items &&
          items.length > 0 &&
          `${items.length} ${items.length === 1 ? 'item' : 'items'}${
            outOfStock ? `, ${outOfStock} out of stock` : ''
          }${low ? `, ${low} low` : ''}`
        }
        actions={
          items?.length !== 0 && (
            <Button
              variant="primary"
              size="lg"
              className="add-item-button"
              onClick={openAddSheet}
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
          <Button variant="primary" size="lg" onClick={openAddSheet}>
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
          onChanged={(changed, message, keepOpen) => {
            replaceItem(changed);
            if (!keepOpen)
              setUpdatingId((current) =>
                current === changed.id ? null : current,
              );
            notify(message);
          }}
        />
      )}
      {adding && (
        <AddItemSheet
          onClose={() => setAdding(false)}
          returnFocus={() => addedRowOrTitle(lastAddedId.current)}
          onAdded={(added) => {
            lastAddedId.current = added.id;
            setAdding(false);
            setFocusAddedId(added.id);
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
  // Out of stock has its own mark, so an empty item is never also shown as Low.
  const amountClass = empty
    ? 'stock-row-amount is-empty'
    : item.low
      ? 'stock-row-amount is-low'
      : 'stock-row-amount';
  return (
    <button
      type="button"
      id={rowId(item.id)}
      className="stock-row"
      aria-label={`Update ${item.name}`}
      aria-describedby={amountId}
      onClick={onOpen}
    >
      <span className="stock-row-name">
        <ItemPhoto item={item} />
        {item.name}
        {empty && <span className="badge badge-danger">Out of stock</span>}
        {item.low && <span className="badge badge-low">Low</span>}
      </span>
      <span id={amountId} className={amountClass}>
        <span className="stock-row-quantity">{item.quantity}</span>{' '}
        <span className="stock-row-unit">{item.unit}</span>
      </span>
      <svg className="stock-row-chevron" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m9 6 6 6-6 6" />
      </svg>
    </button>
  );
}

type Mode = 'use' | 'set' | 'reorder';

function UpdateSheet({
  item,
  onClose,
  onChanged,
}: {
  item: StockItem;
  onClose: () => void;
  onChanged: (item: StockItem, message: string, keepOpen: boolean) => void;
}) {
  const [photoError, setPhotoError] = useState('');
  const [mode, setMode] = useState<Mode>(item.quantity > 0 ? 'use' : 'set');
  const [amount, setAmount] = useState('');
  // Errors wait until the box is left or Enter is pressed, so typing "0.5" never flashes one.
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // State updates are not applied between two quick taps; the ref is.
  const inFlight = useRef(false);

  const check = checkAmount(
    amount,
    mode === 'use'
      ? 'Enter how much you used'
      : mode === 'set'
        ? 'Enter the new total'
        : 'Enter the reorder level',
    mode !== 'use',
  );
  const fieldError = error || (touched && check.error) || '';

  const edit = (next: string) => {
    setAmount(next);
    setError('');
  };

  const close = () => {
    if (!inFlight.current) onClose();
  };

  // A reorder level is sent alone, so the amount is never touched.
  async function save(
    request: () => Promise<StockItem>,
    message: string,
    action: 'stock' | 'photo' = 'stock',
  ): Promise<void> {
    inFlight.current = true;
    setSaving(true);
    const report = action === 'photo' ? setPhotoError : setError;
    report('');
    try {
      onChanged(await request(), message, action === 'photo');
    } catch (err) {
      report((err as Error).message);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    if (check.error !== undefined) {
      setTouched(true);
      return;
    }
    const value = check.value;
    if (mode === 'use') {
      await save(
        () => send(`/api/stock/${item.id}/use`, 'POST', { amount: value }),
        `Used ${amountText(value, item.unit)} of ${item.name}`,
      );
    } else if (mode === 'set') {
      await save(
        () => send(`/api/stock/${item.id}`, 'PATCH', { quantity: value }),
        `Set ${item.name} to ${amountText(value, item.unit)}`,
      );
    } else {
      await save(
        () => send(`/api/stock/${item.id}`, 'PATCH', { reorderLevel: value }),
        `${item.name} will be marked Low at ${amountText(value, item.unit)}`,
      );
    }
  }

  async function removeLevel() {
    if (inFlight.current) return;
    await save(
      () => send(`/api/stock/${item.id}`, 'PATCH', { reorderLevel: null }),
      `${item.name} is no longer marked Low`,
    );
  }

  const valid = check.error === undefined;
  const confirmLabel = saving
    ? 'Saving…'
    : mode === 'use'
      ? valid
        ? `Use ${amountText(check.value, item.unit)}`
        : 'Use'
      : mode === 'set'
        ? valid
          ? `Set to ${amountText(check.value, item.unit)}`
          : 'Set total'
        : valid
          ? `Mark Low at ${amountText(check.value, item.unit)}`
          : 'Set reorder level';

  return (
    <Sheet
      title={item.name}
      description={
        item.quantity > 0
          ? `${amountText(item.quantity, item.unit)} in stock`
          : 'Out of stock'
      }
      onClose={close}
      returnFocus={() => document.getElementById(rowId(item.id))}
    >
      <form className="sheet-form" onSubmit={submit} noValidate>
        <ItemPhoto item={item} />
        <PhotoPicker
          disabled={saving}
          label={item.photoId ? 'Replace photo' : 'Add photo'}
          onPick={(file) => {
            if (!inFlight.current)
              void save(
                async () =>
                  send(`/api/stock/${item.id}/photo`, 'PUT', {
                    photo: await encodePhoto(file),
                  }),
                `Photo saved for ${item.name}`,
                'photo',
              );
          }}
        />
        {photoError && (
          <p className="alert alert-danger" role="alert">
            {photoError}
          </p>
        )}
        <fieldset className="segmented segmented-3" disabled={saving}>
          <legend className="visually-hidden">What to record</legend>
          {(
            [
              ['use', 'Used'],
              ['set', 'New total'],
              ['reorder', 'Reorder at'],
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
                  // The level is changed from its current value, so it is filled in, not blank.
                  setAmount(
                    value === 'reorder' && item.reorderLevel !== null
                      ? String(item.reorderLevel)
                      : '',
                  );
                  setTouched(false);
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
              : mode === 'set'
                ? `New total (${item.unit})`
                : `Reorder at (${item.unit})`
          }
          hint={
            mode === 'set'
              ? `Now ${amountText(item.quantity, item.unit)}`
              : mode === 'reorder'
                ? item.reorderLevel === null
                  ? 'Not set: this item is never marked Low.'
                  : `Now reorder at ${amountText(item.reorderLevel, item.unit)}. Marked Low at or below this amount.`
                : undefined
          }
          type="text"
          inputMode="decimal"
          autoComplete="off"
          data-autofocus={mode !== 'use' ? true : undefined}
          value={amount}
          onChange={(event) => edit(event.target.value)}
          onBlur={() => setTouched((was) => was || amount.trim() !== '')}
          onKeyDown={(event) => {
            if (event.key === 'Enter') setTouched(true);
          }}
          readOnly={saving}
          error={fieldError}
        />
        {mode === 'reorder' && item.reorderLevel !== null && (
          <Button
            variant="ghost"
            size="lg"
            block
            onClick={removeLevel}
            disabled={saving}
          >
            Remove reorder level
          </Button>
        )}
        {mode === 'use' && (
          <div
            className="chips"
            role="group"
            aria-label={`Quick amounts (${item.unit})`}
          >
            {USED_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className="chip"
                aria-pressed={valid && check.value === chip}
                disabled={saving || chip > item.quantity}
                onClick={() => edit(String(chip))}
              >
                {chip}
              </button>
            ))}
            <button
              type="button"
              className="chip"
              aria-pressed={valid && check.value === item.quantity}
              disabled={saving || item.quantity === 0}
              onClick={() => edit(String(item.quantity))}
            >
              All
            </button>
          </div>
        )}
        <div className="sheet-actions">
          <Button variant="ghost" size="lg" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={saving || !valid}
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

interface AddErrors {
  name?: string;
  amount?: string;
  unit?: string;
  reorder?: string;
}

function AddItemSheet({
  onClose,
  onAdded,
  returnFocus,
}: {
  onClose: () => void;
  onAdded: (item: StockItem) => Promise<void>;
  returnFocus: () => HTMLElement | null | undefined;
}) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('');
  const [photo, setPhoto] = useState<File>();
  const [reorder, setReorder] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<AddErrors>({});
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  const edit =
    (set: (value: string) => void, field: keyof AddErrors) =>
    (value: string) => {
      set(value);
      setErrors((current) => ({ ...current, [field]: undefined }));
      setError('');
    };

  const close = () => {
    if (!inFlight.current) onClose();
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const quantity = checkAmount(amount, 'Enter how much there is', true);
    const level =
      reorder.trim() === ''
        ? { value: null }
        : parseAmount(reorder, { allowZero: true });
    const found: AddErrors = {
      name: name.trim() ? undefined : 'Enter a name',
      amount: quantity.error,
      unit: unit.trim() ? undefined : 'Enter a unit',
      reorder: 'error' in level ? level.error : undefined,
    };
    if (
      found.name ||
      found.unit ||
      found.reorder ||
      quantity.error !== undefined
    ) {
      flushSync(() => setErrors(found));
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError('');
    let added: StockItem;
    try {
      added = await send('/api/stock', 'POST', {
        name,
        quantity: quantity.value,
        photo: photo ? await encodePhoto(photo) : undefined,
        unit,
        reorderLevel: 'value' in level ? level.value : null,
      });
    } catch (err) {
      setError((err as Error).message);
      inFlight.current = false;
      setSaving(false);
      return;
    }
    inFlight.current = false;
    await onAdded(added);
  }

  return (
    <Sheet title="Add an item" onClose={close} returnFocus={returnFocus}>
      <form className="sheet-form" onSubmit={submit} noValidate ref={form}>
        <Field
          label="Name"
          data-autofocus
          value={name}
          onChange={(event) => edit(setName, 'name')(event.target.value)}
          readOnly={saving}
          maxLength={100}
          autoComplete="off"
          error={errors.name}
        />
        <div className="field-row">
          <Field
            label="Amount"
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => edit(setAmount, 'amount')(event.target.value)}
            readOnly={saving}
            autoComplete="off"
            error={errors.amount}
          />
          <Field
            label="Unit"
            value={unit}
            onChange={(event) => edit(setUnit, 'unit')(event.target.value)}
            readOnly={saving}
            maxLength={100}
            autoComplete="off"
            error={errors.unit}
          />
        </div>
        <div
          className="chips chips-wrap"
          role="group"
          aria-label="Common units"
        >
          {UNIT_SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="chip"
              aria-pressed={unit.trim() === suggestion}
              disabled={saving}
              onClick={() => edit(setUnit, 'unit')(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
        <Field
          label="Reorder at (optional)"
          hint="Marked Low at or below this amount. Leave empty to never mark it Low."
          type="text"
          inputMode="decimal"
          value={reorder}
          onChange={(event) => edit(setReorder, 'reorder')(event.target.value)}
          readOnly={saving}
          autoComplete="off"
          error={errors.reorder}
        />
        <PhotoPicker
          disabled={saving}
          label={photo ? 'Photo selected · Change' : 'Add photo (optional)'}
          onPick={(file) => {
            setPhoto(file);
            setError('');
          }}
        />
        {photo && (
          <Button
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setPhoto(undefined);
              setError('');
            }}
          >
            Remove selected photo
          </Button>
        )}
        {error && (
          <p className="alert alert-danger" role="alert">
            {error}
          </p>
        )}
        <div className="sheet-actions">
          <Button variant="ghost" size="lg" onClick={close} disabled={saving}>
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
