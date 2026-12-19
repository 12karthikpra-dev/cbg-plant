import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { AboutPage } from './pages/AboutPage';
import { ProductsPage } from './pages/ProductsPage';
import { PortalHubPage } from './pages/PortalHubPage';
import { CommercialAuthPage } from './pages/CommercialAuthPage';
import { CustomerPortalPage } from './pages/CustomerPortalPage';
import { VendorPortalPage } from './pages/VendorPortalPage';
import { StaffPortalPage } from './pages/StaffPortalPage';
import { AdminPortalPage } from './pages/AdminPortalPage';

export default function App() {
  return (
    <BrowserRouter>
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
    </BrowserRouter>
  );
}
