import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <main>
      <h1>Page not found</h1>
      <p>There is nothing at this address.</p>
      <p>
        <Link to="/">Back to the stock list</Link>
      </p>
    </main>
  );
}
