import { ItemPhoto } from './ui/ItemPhoto';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { buttonClass } from './ui/Button';
import { PageHeader } from './ui/PageHeader';
import type { StockItem } from './StockPage';

// The API filters and sorts this list, so the page only shows what it returns.
export function ShoppingPage() {
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let current = true;
    fetch('/api/shopping-list')
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<StockItem[]>;
      })
      .then((list) => {
        if (current) setItems(list);
      })
      .catch(() => {
        if (current) setLoadError(true);
      });
    return () => {
      current = false;
    };
  }, []);

  const outOfStock = items?.filter((item) => item.quantity === 0).length ?? 0;

  return (
    <div className="shopping-page">
      <PageHeader
        title="Shopping list"
        subtitle={
          items && items.length > 0
            ? `${items.length} to order${outOfStock ? `, ${outOfStock} out of stock` : ''}`
            : undefined
        }
      />
      {items === null && !loadError && (
        <p className="shopping-loading" aria-busy="true">
          Loading the shopping list…
        </p>
      )}
      {loadError && (
        <div className="alert alert-danger" role="alert">
          <p>Could not load the shopping list.</p>
          <Link to="/status" className={buttonClass()}>
            Check status
          </Link>
        </div>
      )}
      {items !== null && items.length === 0 && (
        <div className="empty-state">
          <p className="empty-state-title">Nothing to order</p>
          <p>Nothing is low or out of stock right now.</p>
        </div>
      )}
      {items !== null && items.length > 0 && (
        <ul className="stock-list">
          {items.map((item) => (
            <li key={item.id} className="shopping-row">
              <span className="shopping-row-name">
                <ItemPhoto item={item} />
                {item.name}
                {item.quantity === 0 ? (
                  <span className="badge badge-danger">Out of stock</span>
                ) : (
                  <span className="badge badge-low">Low</span>
                )}
              </span>
              <span className="shopping-row-detail">
                <span
                  className={
                    item.quantity === 0
                      ? 'shopping-row-left is-empty'
                      : 'shopping-row-left'
                  }
                >
                  {item.quantity} {item.unit} left
                </span>
                <span>
                  {item.reorderLevel === null
                    ? 'No reorder level set'
                    : `Reorder at ${item.reorderLevel} ${item.unit}`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
