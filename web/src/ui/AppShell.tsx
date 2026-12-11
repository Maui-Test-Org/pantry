import { Link, NavLink, Outlet } from 'react-router';

export function AppShell() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          <Link to="/" className="wordmark">
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="wordmark-mark"
            >
              <rect x="5" y="2.5" width="14" height="4" rx="1.5" />
              <path d="M6 8h12a1 1 0 0 1 1 1v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1Zm2.5 5v4h7v-4h-7Z" />
            </svg>
            Pantry
          </Link>
          <nav className="app-nav" aria-label="Main">
            <NavLink to="/" end className="app-nav-link">
              Stock
            </NavLink>
            <NavLink to="/shopping-list" className="app-nav-link">
              Shopping list
            </NavLink>
            <NavLink to="/status" className="app-nav-link">
              Status
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}
