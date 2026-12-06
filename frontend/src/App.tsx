import { useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import {
  ClipboardText,
  Compass,
  FileText,
  House,
  ListChecks,
  NotePencil,
  ShieldCheck,
} from '@phosphor-icons/react';
import { KinodocAssistantDrawer } from './components/KinodocAssistantDrawer';
import { PortalShell, type NavLinkItem } from './components/PortalShell';
import {
  AccessDenied,
  LoadingSkeleton,
  NotFound,
} from './components/states/SystemStates';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ApplicationBuilderPage } from './pages/citizen/ApplicationBuilderPage';
import { ApplicationsPage } from './pages/citizen/ApplicationsPage';
import { CitizenDashboardPage } from './pages/citizen/CitizenDashboardPage';
import { DocumentVaultPage } from './pages/citizen/DocumentVaultPage';
import { ProfilePage } from './pages/citizen/ProfilePage';
import { ServicesExplorerPage } from './pages/citizen/ServicesExplorerPage';
import { KendraDeskPage } from './pages/kendra/KendraDeskPage';
import { OfficerAuditLogsPage } from './pages/officer/OfficerAuditLogsPage';
import { OfficerDashboardPage } from './pages/officer/OfficerDashboardPage';
import { OfficerQueuePage } from './pages/officer/OfficerQueuePage';
import { OfficerReviewWorkspace } from './pages/officer/OfficerReviewWorkspace';
import { LandingPage } from './pages/public/LandingPage';
import { LoginPage } from './pages/public/LoginPage';
import { PublicVerifyPage } from './pages/public/PublicVerifyPage';
import { RegisterPage } from './pages/public/RegisterPage';

const CITIZEN_NAV: NavLinkItem[] = [
  { to: '/citizen', label: 'Home', icon: <House size={16} /> },
  { to: '/citizen/vault', label: 'My Locker', icon: <FileText size={16} /> },
  { to: '/citizen/services', label: 'Schemes', icon: <Compass size={16} /> },
  { to: '/citizen/apply', label: 'Apply', icon: <NotePencil size={16} /> },
  { to: '/citizen/applications', label: 'Applications', icon: <ClipboardText size={16} /> },
];

const OFFICER_NAV: NavLinkItem[] = [
  { to: '/officer', label: 'Dashboard', icon: <House size={16} /> },
  { to: '/officer/queue', label: 'Queue', icon: <ListChecks size={16} /> },
  { to: '/officer/audit-logs', label: 'Audit Logs', icon: <ShieldCheck size={16} /> },
];

const KENDRA_NAV: NavLinkItem[] = [
  { to: '/kendra', label: 'Counter Desk', icon: <House size={16} /> },
];

function RoleGuard({
  allowedRole,
  children,
}: {
  allowedRole: 'citizen' | 'officer' | 'operator';
  children: ReactNode;
}) {
  const { user, isLoading } = useAuth();
  if (isLoading) return <LoadingSkeleton />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== allowedRole) return <AccessDenied />;
  return <>{children}</>;
}

function CitizenPortalLayout() {
  const [assistantOpen, setAssistantOpen] = useState(false);

  return (
    <PortalShell
      portalLabel="Citizen"
      navItems={CITIZEN_NAV}
      onOpenAssistant={() => setAssistantOpen(true)}
    >
      <Routes>
        <Route index element={<CitizenDashboardPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="locker" element={<DocumentVaultPage />} />
        <Route path="vault" element={<DocumentVaultPage />} />
        <Route path="services" element={<ServicesExplorerPage />} />
        <Route path="apply" element={<ApplicationBuilderPage />} />
        <Route path="applications" element={<ApplicationsPage />} />
        <Route path="applications/:id" element={<ApplicationsPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <KinodocAssistantDrawer isOpen={assistantOpen} onOpenChange={setAssistantOpen} />
    </PortalShell>
  );
}

function OfficerPortalLayout() {
  return (
    <PortalShell portalLabel="Officer" navItems={OFFICER_NAV}>
      <Routes>
        <Route index element={<OfficerDashboardPage />} />
        <Route path="queue" element={<OfficerQueuePage />} />
        <Route path="applications/:id" element={<OfficerReviewWorkspace />} />
        <Route path="audit-logs" element={<OfficerAuditLogsPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </PortalShell>
  );
}

function KendraPortalLayout() {
  return (
    <PortalShell portalLabel="Seva Kendra" navItems={KENDRA_NAV}>
      <Routes>
        <Route index element={<KendraDeskPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </PortalShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify/:referenceNumber" element={<PublicVerifyPage />} />
          <Route
            path="/citizen/*"
            element={
              <RoleGuard allowedRole="citizen">
                <CitizenPortalLayout />
              </RoleGuard>
            }
          />
          <Route
            path="/officer/*"
            element={
              <RoleGuard allowedRole="officer">
                <OfficerPortalLayout />
              </RoleGuard>
            }
          />
          <Route
            path="/kendra/*"
            element={
              <RoleGuard allowedRole="operator">
                <KendraPortalLayout />
              </RoleGuard>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
