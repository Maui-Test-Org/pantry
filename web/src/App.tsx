import { Route, Routes } from 'react-router';
import { NotFoundPage } from './NotFoundPage';
import { ShoppingPage } from './ShoppingPage';
import { StatusPage } from './StatusPage';
import { StockPage } from './StockPage';
import { AppShell } from './ui/AppShell';

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<StockPage />} />
        <Route path="/shopping-list" element={<ShoppingPage />} />
        <Route path="/status" element={<StatusPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
