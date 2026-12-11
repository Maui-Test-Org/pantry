import { Link } from 'react-router';
import { buttonClass } from './ui/Button';
import { PageHeader } from './ui/PageHeader';

export function NotFoundPage() {
  return (
    <div className="empty-state">
      <PageHeader title="Page not found" />
      <p>There is nothing at this address.</p>
      <Link to="/" className={buttonClass({ variant: 'primary', size: 'lg' })}>
        Back to the stock list
      </Link>
    </div>
  );
}
