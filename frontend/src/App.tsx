import { lazy, Suspense, useState, type ReactNode } from 'react';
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
import { PortalShell, type NavLinkItem } from './components/PortalShell';
import {
  AccessDenied,
  LoadingSkeleton,
  NotFound,
} from './components/states/SystemStates';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/authState';

const KinodocAssistantDrawer = lazy(() =>
  import('./components/KinodocAssistantDrawer').then((m) => ({ default: m.KinodocAssistantDrawer })),
);
const LandingPage = lazy(() =>
  import('./pages/public/LandingPage').then((m) => ({ default: m.LandingPage })),
);
const LoginPage = lazy(() =>
  import('./pages/public/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/public/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const PublicVerifyPage = lazy(() =>
  import('./pages/public/PublicVerifyPage').then((m) => ({ default: m.PublicVerifyPage })),
);
const CitizenDashboardPage = lazy(() =>
  import('./pages/citizen/CitizenDashboardPage').then((m) => ({ default: m.CitizenDashboardPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/citizen/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const DocumentVaultPage = lazy(() =>
  import('./pages/citizen/DocumentVaultPage').then((m) => ({ default: m.DocumentVaultPage })),
);
const ServicesExplorerPage = lazy(() =>
  import('./pages/citizen/ServicesExplorerPage').then((m) => ({ default: m.ServicesExplorerPage })),
);
const ApplicationBuilderPage = lazy(() =>
  import('./pages/citizen/ApplicationBuilderPage').then((m) => ({
    default: m.ApplicationBuilderPage,
  })),
);
const ApplicationsPage = lazy(() =>
  import('./pages/citizen/ApplicationsPage').then((m) => ({ default: m.ApplicationsPage })),
);
const KendraDeskPage = lazy(() =>
  import('./pages/kendra/KendraDeskPage').then((m) => ({ default: m.KendraDeskPage })),
);
const OfficerDashboardPage = lazy(() =>
  import('./pages/officer/OfficerDashboardPage').then((m) => ({ default: m.OfficerDashboardPage })),
);
const OfficerQueuePage = lazy(() =>
  import('./pages/officer/OfficerQueuePage').then((m) => ({ default: m.OfficerQueuePage })),
);
const OfficerReviewWorkspace = lazy(() =>
  import('./pages/officer/OfficerReviewWorkspace').then((m) => ({
    default: m.OfficerReviewWorkspace,
  })),
);
const OfficerAuditLogsPage = lazy(() =>
  import('./pages/officer/OfficerAuditLogsPage').then((m) => ({
    default: m.OfficerAuditLogsPage,
  })),
);

const CITIZEN_NAV: NavLinkItem[] = [
  { to: '/citizen', label: 'Home', icon: <House size={18} weight="light" /> },
  {
    to: '/citizen/vault',
    label: 'My Locker',
    mobileLabel: 'Locker',
    icon: <FileText size={18} weight="light" />,
    matchPrefixes: ['/citizen/locker'],
  },
  {
    to: '/citizen/apply',
    label: '1-Tap Apply',
    mobileLabel: 'Apply',
    icon: <NotePencil size={18} weight="regular" />,
    isFeaturedMobile: true,
  },
  { to: '/citizen/services', label: 'Schemes', icon: <Compass size={18} weight="light" /> },
  {
    to: '/citizen/applications',
    label: 'Applications',
    mobileLabel: 'Apps',
    icon: <ClipboardText size={18} weight="light" />,
    dotTrigger: 'notifications',
  },
];

const OFFICER_NAV: NavLinkItem[] = [
  { to: '/officer', label: 'Dashboard', mobileLabel: 'Home', icon: <House size={18} weight="light" /> },
  {
    to: '/officer/queue',
    label: 'Review Queue',
    mobileLabel: 'Queue',
    icon: <ListChecks size={18} weight="light" />,
    matchPrefixes: ['/officer/applications'],
    dotTrigger: 'queue',
  },
  {
    to: '/officer/audit-logs',
    label: 'Audit Logs',
    mobileLabel: 'Audit',
    icon: <ShieldCheck size={18} weight="light" />,
  },
];

const KENDRA_NAV: NavLinkItem[] = [
  {
    to: '/kendra',
    label: 'Counter Desk',
    mobileLabel: 'Counter',
    icon: <House size={18} weight="light" />,
  },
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
      <Suspense fallback={<LoadingSkeleton name="citizen-dashboard" rows={3} />}>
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
      </Suspense>
      {assistantOpen ? (
        <Suspense fallback={null}>
          <KinodocAssistantDrawer isOpen={assistantOpen} onOpenChange={setAssistantOpen} />
        </Suspense>
      ) : null}
    </PortalShell>
  );
}

function OfficerPortalLayout() {
  return (
    <PortalShell portalLabel="Officer" navItems={OFFICER_NAV}>
      <Suspense fallback={<LoadingSkeleton name="officer-dashboard" rows={3} />}>
        <Routes>
          <Route index element={<OfficerDashboardPage />} />
          <Route path="queue" element={<OfficerQueuePage />} />
          <Route path="applications/:id" element={<OfficerReviewWorkspace />} />
          <Route path="audit-logs" element={<OfficerAuditLogsPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </PortalShell>
  );
}

function KendraPortalLayout() {
  return (
    <PortalShell portalLabel="Seva Kendra" navItems={KENDRA_NAV}>
      <Suspense fallback={<LoadingSkeleton name="kendra-desk" rows={3} />}>
        <Routes>
          <Route index element={<KendraDeskPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </PortalShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<LoadingSkeleton rows={3} />}>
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
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}
