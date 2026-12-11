import { Route, Routes } from 'react-router';
import { StatusPage } from './StatusPage';
import { StockPage } from './StockPage';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<StockPage />} />
      <Route path="/status" element={<StatusPage />} />
    </Routes>
  );
}
