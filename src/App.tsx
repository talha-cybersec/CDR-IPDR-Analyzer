import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '@/context/ThemeContext';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { CaseProvider } from '@/context/CaseContext';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/pages/LoginPage';
import { ImportPage } from '@/pages/ImportPage';
import { CasesPage } from '@/pages/CasesPage';
import { EvidenceIntegrityPage } from '@/pages/EvidenceIntegrityPage';
import { OverviewPage } from '@/pages/OverviewPage';
import { AnalyticsPage } from '@/pages/AnalyticsPage';
import { MapPage } from '@/pages/MapPage';
import { NetworkGraphPage } from '@/pages/NetworkGraphPage';
import { EntityMatrixPage } from '@/pages/EntityMatrixPage';
import { NumberTracePage } from '@/pages/NumberTracePage';
import { RecordsPage } from '@/pages/RecordsPage';
import { IpdrPage } from '@/pages/IpdrPage';
import { UnifiedTimelinePage } from '@/pages/UnifiedTimelinePage';
import { AiAssistantPage } from '@/pages/AiAssistantPage';
import { SettingsPage } from '@/pages/SettingsPage';

function AppRoutes() {
  const { isAuthenticated } = useAuth();

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  return (
    <CaseProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/import" replace />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/cases" element={<CasesPage />} />
          <Route path="/evidence" element={<EvidenceIntegrityPage />} />

          {/* Phase 2: CDR Analysis */}
          <Route path="/overview" element={<OverviewPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/network" element={<NetworkGraphPage />} />
          <Route path="/matrix" element={<EntityMatrixPage />} />
          <Route path="/trace" element={<NumberTracePage />} />
          <Route path="/records" element={<RecordsPage />} />

          {/* Phase 3: IPDR & Linking */}
          <Route path="/ipdr" element={<IpdrPage />} />
          <Route path="/timeline" element={<UnifiedTimelinePage />} />

          {/* Phase 4: Local AI */}
          <Route path="/ai" element={<AiAssistantPage />} />
          <Route path="/settings" element={<SettingsPage />} />

          <Route path="*" element={<Navigate to="/import" replace />} />
        </Route>
      </Routes>
    </CaseProvider>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
