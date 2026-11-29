import React from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { HomePage } from './pages/HomePage';
import { AuthPage } from './pages/AuthPage';
import { StorefrontPage } from './pages/StorefrontPage';
import { OrderTrackPage } from './pages/OrderTrackPage';
import { DashboardPage } from './pages/DashboardPage';
import { LegalPage } from './pages/LegalPage';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <div className="min-h-screen flex flex-col bg-[#080a09] text-ink">
        <Navbar />
        <main className="flex-1">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/s/:slug" element={<StorefrontPage />} />
            <Route path="/order/:orderNumber" element={<OrderTrackPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/terms" element={<LegalPage doc="terms" />} />
            <Route path="/privacy" element={<LegalPage doc="privacy" />} />
            <Route path="/refund" element={<LegalPage doc="refund" />} />
          </Routes>
        </main>
        <footer className="no-print hs-dark border-t border-white/8 bg-[#0b0e0c] py-6 text-xs text-stone-500">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 sm:flex-row sm:px-6">
            <span>
              <strong className="text-ink">HaatStack</strong> — Direct-to-buyer commerce engine. Zero commission.
            </span>
            <nav className="flex items-center gap-2.5 text-xs" aria-label="Legal">
              <Link to="/terms" className="transition-colors hover:text-ink">Terms</Link>
              <span aria-hidden>·</span>
              <Link to="/privacy" className="transition-colors hover:text-ink">Privacy</Link>
              <span aria-hidden>·</span>
              <Link to="/refund" className="transition-colors hover:text-ink">Refund</Link>
            </nav>
          </div>
        </footer>
      </div>
    </BrowserRouter>
  );
};

export default App;
