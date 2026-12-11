import { Route, Routes } from 'react-router';
import { NotFoundPage } from './NotFoundPage';
import { StatusPage } from './StatusPage';
import { StockPage } from './StockPage';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<StockPage />} />
      <Route path="/status" element={<StatusPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
