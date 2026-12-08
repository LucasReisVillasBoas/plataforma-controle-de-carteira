import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthBoundary, LoginPage, FirstAccessPage } from '@/features/auth';
import NotFound from '@/pages/NotFound';
import { PlatformPage } from './PlatformPage';
import { PlatformEntry } from '@/features/acessos/PlatformEntry';

export function AppRoutes() {
  return <BrowserRouter>
    <Routes>
      <Route element={<AuthBoundary />}>
        <Route index element={<LoginPage />} />
        <Route path="/primeiro-acesso" element={<FirstAccessPage />} />
        <Route path="/plataforma" element={<PlatformEntry>{role => <PlatformPage role={role} />}</PlatformEntry>} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  </BrowserRouter>;
}
