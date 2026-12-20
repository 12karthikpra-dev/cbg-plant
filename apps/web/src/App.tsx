import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HomePage } from './pages/HomePage';

const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ProductsPage = lazy(() => import('./pages/ProductsPage').then((m) => ({ default: m.ProductsPage })));
const PortalHubPage = lazy(() => import('./pages/PortalHubPage').then((m) => ({ default: m.PortalHubPage })));
const CommercialAuthPage = lazy(() => import('./pages/CommercialAuthPage').then((m) => ({ default: m.CommercialAuthPage })));
const CustomerPortalPage = lazy(() => import('./pages/CustomerPortalPage').then((m) => ({ default: m.CustomerPortalPage })));
const VendorPortalPage = lazy(() => import('./pages/VendorPortalPage').then((m) => ({ default: m.VendorPortalPage })));
const StaffPortalPage = lazy(() => import('./pages/StaffPortalPage').then((m) => ({ default: m.StaffPortalPage })));
const AdminPortalPage = lazy(() => import('./pages/AdminPortalPage').then((m) => ({ default: m.AdminPortalPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-surface p-6">
          <div className="max-w-md rounded-md border border-error/30 bg-white p-6 space-y-3">
            <h2 className="text-[18px] font-semibold text-error">Application Render Recovery</h2>
            <p className="text-[13px] text-on-surface-variant">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded bg-primary text-white text-[13px] font-medium"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-surface text-on-surface-variant text-[13px]">
      Loading workspace module...
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/portals" element={<PortalHubPage />} />
              <Route path="/login" element={<CommercialAuthPage />} />
              <Route path="/portal/customer" element={<CustomerPortalPage />} />
              <Route path="/portal/vendor" element={<VendorPortalPage />} />
              <Route path="/portal/staff" element={<StaffPortalPage />} />
              <Route path="/portal/admin" element={<AdminPortalPage />} />
              <Route path="/management" element={<AdminPortalPage />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
