import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import {
  ArrowRight,
  ArrowUpRight,
  Buildings,
  Check,
  FilePlus,
  FileText,
  Scales,
  ShieldCheck,
  Sparkle,
  Storefront,
  UserCheck,
} from '@phosphor-icons/react';
import { apiRequest } from '../../api/client';
import { SyntheticDemoBanner } from '../../components/SyntheticDemoBanner';
import { DataRow } from '../../components/ui/KinodocPrimitives';
import { useAuth } from '../../context/authState';
import type { ServiceSummary } from '../../types/api';
import { cleanSchemeTitle } from '../../utils/formatters';

type ConsoleTabKey = 'locker' | 'kendra' | 'rules' | 'verify';

const CONSOLE_VIEWS: Record<
  ConsoleTabKey,
  {
    title: string;
    subtitle: string;
    metrics: Array<{ label: string; value: string; note: string; accent: string }>;
    rows: Array<{ title: string; subtitle: string; stat: string; badge: string }>;
    floatingTitle: string;
    floatingValue: string;
    floatingMeta: string;
  }
> = {
  locker: {
    title: 'Citizen Digital Locker',
    subtitle: 'Verified document vault & sharing consent',
    metrics: [
      { label: 'Matched Schemes', value: '5 / 8', note: '1-Tap Ready', accent: '#059669' },
      { label: 'Verified Facts', value: '9', note: 'Officer-signed', accent: '#0052ff' },
      { label: 'Retyped Fields', value: '0', note: 'Auto-prefilled', accent: '#64748b' },
    ],
    rows: [
      {
        title: 'Income Certificate',
        subtitle: '3/3 Locker docs matched · Consent recorded',
        stat: 'Current',
        badge: 'Ready',
      },
      {
        title: 'Domicile Certificate',
        subtitle: '22 yrs Maharashtra residency verified',
        stat: 'KND-2026',
        badge: 'Verified',
      },
    ],
    floatingTitle: 'Certificate Loop Active',
    floatingValue: '1-Tap Prefill',
    floatingMeta: 'Approved docs auto-deposit back to Locker',
  },
  kendra: {
    title: 'Seva Kendra Counter',
    subtitle: 'Local center assisted intake mode',
    metrics: [
      { label: 'Lookup Time', value: '< 2s', note: 'Phone / Name', accent: '#0052ff' },
      { label: 'OTP Consent', value: 'Active', note: 'In-person log', accent: '#059669' },
      { label: 'Tracking Slip', value: 'Public', note: 'Ref Number', accent: '#64748b' },
    ],
    rows: [
      {
        title: 'Walk-In Intake · CSC-042',
        subtitle: 'Smart document scan extracts & checks fields',
        stat: 'SMART SCAN',
        badge: 'Live',
      },
      {
        title: 'Printable Tracking Receipt',
        subtitle: 'Check real-time certificate status without signing in',
        stat: 'SEALED',
        badge: 'Ready',
      },
    ],
    floatingTitle: 'Assisted Citizen Care',
    floatingValue: 'Zero Barrier',
    floatingMeta: 'Same Locker works at counter & home',
  },
  rules: {
    title: 'Official Eligibility Engine',
    subtitle: 'Transparent rule-by-rule assessment',
    metrics: [
      { label: 'Rule Clarity', value: '100%', note: 'Transparent checks', accent: '#0052ff' },
      { label: 'Accuracy', value: 'Verified', note: 'Policy-locked', accent: '#059669' },
      { label: 'Review Priority', value: 'Standard', note: 'Cross-checked', accent: '#64748b' },
    ],
    rows: [
      {
        title: 'Income Limit ≤ INR 8,00,000',
        subtitle: 'Confirmed salary & income proof',
        stat: 'PASS',
        badge: 'Match',
      },
      {
        title: 'Fast-Track Candidate',
        subtitle: 'Zero mismatches · Priority approval queue',
        stat: 'Priority',
        badge: 'Fast-Track',
      },
    ],
    floatingTitle: 'Preliminary Guidance',
    floatingValue: 'Human Final',
    floatingMeta: 'Authorized officers retain 100% authority',
  },
  verify: {
    title: 'Credential Verify Seal',
    subtitle: 'Public authenticity with personal privacy',
    metrics: [
      { label: 'Security', value: 'Sealed', note: 'Tamper-checked', accent: '#0052ff' },
      { label: 'Privacy', value: 'Initials', note: 'Personal info safe', accent: '#059669' },
      { label: 'Audit Trail', value: '100%', note: 'Recorded', accent: '#64748b' },
    ],
    rows: [
      {
        title: 'KND-2026-2EE3D6 · Income',
        subtitle: 'Revenue & Citizen Services · A*** D*******',
        stat: 'SEALED',
        badge: 'Valid',
      },
      {
        title: 'Downstream Scheme Reuse',
        subtitle: 'Accepted directly by EWS & Scholarship schemes',
        stat: '1-Tap',
        badge: 'Linked',
      },
    ],
    floatingTitle: 'Public Verification',
    floatingValue: 'Tamper-Evident',
    floatingMeta: 'Instant certificate lookup by reference code',
  },
};

const CONSOLE_TABS: Array<{ key: ConsoleTabKey; label: string; icon: ReactNode }> = [
  { key: 'locker', label: 'Citizen Locker', icon: <UserCheck size={14} weight="light" /> },
  { key: 'kendra', label: 'Seva Kendra', icon: <Storefront size={14} weight="light" /> },
  { key: 'rules', label: 'Rule Engine', icon: <Scales size={14} weight="light" /> },
  { key: 'verify', label: 'Public Seal', icon: <ShieldCheck size={14} weight="light" /> },
];

function BrandGridLogo({ size = 28 }: { size?: number }) {
  return (
    <img
      src="/kinodoc-logo.png"
      alt=""
      width={size}
      height={size}
      className="kd-brand-logo-img"
      aria-hidden="true"
    />
  );
}

export function LandingPage() {
  const { user } = useAuth();
  const [services, setServices] = useState<ServiceSummary[]>([]);
  const [activeTab, setActiveTab] = useState<ConsoleTabKey>('locker');

  useEffect(() => {
    let active = true;
    void apiRequest<{ items: ServiceSummary[] }>('/services')
      .then((res) => {
        if (active) setServices(res.items);
      })
      .catch(() => {
        if (active) setServices([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const primaryHref = user
    ? user.role === 'officer'
      ? '/officer'
      : user.role === 'operator'
        ? '/kendra'
        : '/citizen'
    : '/register';

  const currentConsole = CONSOLE_VIEWS[activeTab];

  return (
    <div className="kd-land-page">
      {/* Architectural Container with Vertical Rail Hairlines */}
      <div className="kd-land-frame">
        <div className="kd-land-rail-left" aria-hidden="true" />
        <div className="kd-land-rail-right" aria-hidden="true" />

        {/* Single-line Top Navigation */}
        <header className="kd-land-header">
          <Link
            to="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
              textDecoration: 'none',
              color: '#0f172a',
            }}
          >
            <BrandGridLogo />
            <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.04em' }}>
              Kinodoc
            </span>
          </Link>

          <nav className="kd-land-nav-links kd-hide-mobile" aria-label="Landing navigation">
            <a href="#workflow">How it works</a>
            <a href="#schemes">Schemes</a>
            <Link to="/verify/KND-2026-2EE3D6">Verify Seal</Link>
          </nav>

          <HStack gap={2} align="center">
            <Link
              to="/login"
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                color: '#0f172a',
                textDecoration: 'none',
                padding: '8px 12px',
              }}
            >
              Sign in
            </Link>
            <Link to={primaryHref} className="kd-flux-cta kd-flux-cta--sm">
              <span className="kd-flux-cta__sheen" />
              <span style={{ position: 'relative', zIndex: 1 }}>
                {user ? 'Open Portal' : 'Get started'}
              </span>
              <span className="kd-flux-cta__icon">
                <ArrowUpRight size={15} weight="bold" />
              </span>
            </Link>
          </HStack>
        </header>

        {/* Split Hero */}
        <section className="kd-land-hero">
          <VStack gap={5}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'var(--color-accent)',
              }}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 9999,
                  backgroundColor: 'var(--kd-tile-blue)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Sparkle size={15} weight="fill" />
              </span>
              <span>Civic Vault &amp; Verification</span>
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: 'clamp(36px, 4.7vw, 62px)',
                fontWeight: 600,
                lineHeight: 1.04,
                letterSpacing: '-0.045em',
                color: '#0f172a',
              }}
            >
              Citizen records, from{' '}
              <span style={{ color: 'var(--color-accent)' }}>verification to approval.</span>
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: 17,
                lineHeight: 1.6,
                color: '#475569',
                maxWidth: 520,
              }}
            >
              Upload documents once—at home or any local Seva Kendra—check scheme eligibility
              instantly, and send verified proofs straight to revenue officers.
            </p>

            <HStack gap={3} wrap="wrap" align="center" paddingBlockStart={2}>
              <Link to={primaryHref} className="kd-flux-cta">
                <span className="kd-flux-cta__sheen" />
                <span style={{ position: 'relative', zIndex: 1 }}>
                  {user ? 'Open Workspace' : 'Create Citizen Locker'}
                </span>
                <span className="kd-flux-cta__icon">
                  <ArrowUpRight size={16} weight="bold" />
                </span>
              </Link>

              <Link to="/login?role=officer" className="kd-flux-secondary">
                <span>Officer &amp; Kendra Demo</span>
                <span className="kd-flux-secondary__icon">
                  <ShieldCheck size={16} weight="light" />
                </span>
              </Link>
            </HStack>
          </VStack>

          {/* Right Live Operations Console Mockup */}
          <div className="kd-land-console-wrap">
            <div className="kd-land-console">
              <div className="kd-land-console__top">
                <HStack gap={2} align="center">
                  <span
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 9,
                      backgroundColor: 'var(--kd-tile-blue)',
                      color: 'var(--color-accent)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <ShieldCheck size={17} weight="light" />
                  </span>
                  <VStack gap={0}>
                    <span style={{ fontSize: 13.5, fontWeight: 600, color: '#0b162c' }}>
                      {currentConsole.title}
                    </span>
                    <span style={{ fontSize: 11.5, color: '#64748b' }}>
                      {currentConsole.subtitle}
                    </span>
                  </VStack>
                </HStack>

                <Badge label="Live" variant="success" />
              </div>

              <div className="kd-land-console__grid">
                <aside className="kd-land-console__aside">
                  {CONSOLE_TABS.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      className={`kd-console-tab ${activeTab === tab.key ? 'kd-console-tab--active' : ''}`}
                      onClick={() => setActiveTab(tab.key)}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  ))}
                </aside>

                <VStack gap={3} padding={4}>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 10,
                    }}
                  >
                    {currentConsole.metrics.map((m) => (
                      <div
                        key={m.label}
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          border: '1px solid rgba(15, 23, 42, 0.08)',
                          backgroundColor: '#ffffff',
                        }}
                      >
                        <div style={{ fontSize: 11, color: '#64748b', fontWeight: 500 }}>
                          {m.label}
                        </div>
                        <div
                          className="kinodoc-tabular"
                          style={{ fontSize: 18, fontWeight: 700, color: '#0f172a', marginTop: 4 }}
                        >
                          {m.value}
                        </div>
                        <div style={{ fontSize: 11, fontWeight: 600, color: m.accent, marginTop: 2 }}>
                          {m.note}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      border: '1px solid rgba(15, 23, 42, 0.08)',
                      backgroundColor: '#f8fafc',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    {currentConsole.rows.map((row) => (
                      <div
                        key={row.title}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '9px 10px',
                          borderRadius: 9,
                          backgroundColor: '#ffffff',
                          border: '1px solid rgba(15, 23, 42, 0.05)',
                        }}
                      >
                        <HStack gap={2} align="center">
                          <span
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 7,
                              backgroundColor: 'var(--color-accent)',
                              color: '#ffffff',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <Check size={13} weight="bold" />
                          </span>
                          <VStack gap={0}>
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: '#0f172a' }}>
                              {row.title}
                            </span>
                            <span style={{ fontSize: 11, color: '#64748b' }}>{row.subtitle}</span>
                          </VStack>
                        </HStack>
                        <span
                          className="kinodoc-mono"
                          style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--color-accent)' }}
                        >
                          {row.stat}
                        </span>
                      </div>
                    ))}
                  </div>
                </VStack>
              </div>
            </div>

            {/* Overlapping Navy Highlight Card */}
            <div className="kd-land-float-card">
              <div style={{ fontSize: 11, color: '#93c5fd', fontWeight: 600 }}>
                {currentConsole.floatingTitle}
              </div>
              <div style={{ fontSize: 19, fontWeight: 700, marginTop: 4 }}>
                {currentConsole.floatingValue}
              </div>
              <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 4 }}>
                {currentConsole.floatingMeta}
              </div>
            </div>
          </div>
        </section>

        <SyntheticDemoBanner />

        {/* Section 2: 3-Column Architectural Orchestration ("How it works") */}
        <section id="workflow">
          <div className="kd-land-band-header">
            <VStack gap={3}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 11.5,
                  fontWeight: 600,
                  letterSpacing: '0.09em',
                  textTransform: 'uppercase',
                  color: 'var(--color-accent)',
                }}
              >
                <Sparkle size={14} weight="fill" />
                <span>How it works</span>
              </div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 'clamp(28px, 3.6vw, 46px)',
                  fontWeight: 600,
                  lineHeight: 1.06,
                  letterSpacing: '-0.03em',
                }}
              >
                From intake to certificate seal,{' '}
                <span style={{ color: 'var(--color-accent)' }}>fully orchestrated.</span>
              </h2>
            </VStack>

            <p style={{ margin: 0, fontSize: 15.5, lineHeight: 1.65, color: '#475569' }}>
              Kinodoc connects Citizen Lockers, Seva Kendra counters, transparent eligibility checks,
              and officer review queues into one trusted workflow.
            </p>
          </div>

          <div className="kd-land-3col">
            {/* Step 01: Intake */}
            <article className="kd-land-step-card">
              <HStack justify="between" align="center">
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  01
                </Text>
                <Badge label="Intake" variant="neutral" />
              </HStack>

              <div
                style={{
                  padding: 18,
                  borderRadius: 16,
                  border: '1px solid rgba(15, 23, 42, 0.08)',
                  backgroundColor: '#ffffff',
                  boxShadow: '0 18px 44px rgba(15, 23, 42, 0.07)',
                }}
              >
                <HStack gap={2} align="center" style={{ marginBottom: 12 }}>
                  <FilePlus size={16} weight="light" color="var(--color-accent)" />
                  <Text weight="semibold" style={{ fontSize: 12.5 }}>
                    Unified Citizen Upload
                  </Text>
                </HStack>
                <VStack gap={2}>
                  {['Aadhaar / ID Proof', 'Income Certificate', 'Domicile Certificate', 'Consent Record'].map(
                    (item) => (
                      <div
                        key={item}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '7px 10px',
                          borderRadius: 8,
                          backgroundColor: '#f8fafc',
                          fontSize: 12,
                          color: '#475569',
                          fontWeight: 500,
                        }}
                      >
                        <span>{item}</span>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 9999,
                            backgroundColor: 'var(--color-accent)',
                          }}
                        />
                      </div>
                    ),
                  )}
                </VStack>
              </div>

              <VStack gap={1}>
                <Heading level={4}>Documents standardized once.</Heading>
                <Text type="supporting" color="secondary">
                  Upload PDF or photo proofs from your phone or local center with automatic duplicate protection.
                </Text>
              </VStack>
            </article>

            {/* Step 02: Decision (Deep Midnight Navy Spotlight) */}
            <article className="kd-land-step-card kd-land-step-card--navy">
              <HStack justify="between" align="center">
                <span style={{ fontSize: 13, fontWeight: 500, color: '#bfdbfe' }}>02</span>
                <span
                  style={{
                    padding: '3px 10px',
                    borderRadius: 9999,
                    fontSize: 11.5,
                    fontWeight: 600,
                    backgroundColor: 'rgba(255, 255, 255, 0.12)',
                    color: '#ffffff',
                  }}
                >
                  Decision
                </span>
              </HStack>

              <HStack justify="center" align="center" gap={3}>
                <VStack gap={2}>
                  {[
                    <UserCheck key="u" size={16} weight="light" />,
                    <Scales key="s" size={16} weight="light" />,
                    <FileText key="f" size={16} weight="light" />,
                  ].map((ic, idx) => (
                    <span
                      key={idx}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 9999,
                        backgroundColor: '#ffffff',
                        color: 'var(--color-accent)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {ic}
                    </span>
                  ))}
                </VStack>

                <span
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    backgroundColor: '#ffffff',
                    color: 'var(--color-accent)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 0 28px rgba(96, 165, 250, 0.55)',
                  }}
                >
                  <Sparkle size={22} weight="fill" />
                </span>

                <div
                  style={{
                    padding: 14,
                    borderRadius: 14,
                    border: '1px solid rgba(147, 197, 253, 0.35)',
                    backgroundColor: 'rgba(29, 78, 216, 0.4)',
                    minWidth: 145,
                  }}
                >
                  <div style={{ fontSize: 11, color: '#dbeafe' }}>Rule + AI Co-Pilot</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#6ee7b7', marginTop: 6 }}>
                    ● Eligible · Ready
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginTop: 8 }}>5 / 5 Pass</div>
                  <div style={{ fontSize: 11, color: '#dbeafe', marginTop: 4 }}>
                    Route to officer →
                  </div>
                </div>
              </HStack>

              <VStack gap={1}>
                <span style={{ fontSize: 17, fontWeight: 600, color: '#ffffff' }}>
                  Deterministic rules route every case.
                </span>
                <span style={{ fontSize: 13, lineHeight: 1.5, color: '#dbeafe' }}>
                  AI flags anomalies for humans; versioned rules ensure zero silent rejections.
                </span>
              </VStack>
            </article>

            {/* Step 03: Verify & Reuse */}
            <article className="kd-land-step-card">
              <HStack justify="between" align="center">
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  03
                </Text>
                <Badge label="Seal & Reuse" variant="neutral" />
              </HStack>

              <div
                style={{
                  padding: 18,
                  borderRadius: 16,
                  border: '1px solid rgba(15, 23, 42, 0.08)',
                  backgroundColor: '#ffffff',
                  boxShadow: '0 18px 44px rgba(15, 23, 42, 0.07)',
                }}
              >
                <HStack justify="between" align="center" style={{ marginBottom: 14 }}>
                  <Text weight="semibold" style={{ fontSize: 12.5 }}>
                    Verified Reuse Loop
                  </Text>
                  <Text type="supporting" color="secondary">
                    SHA-256
                  </Text>
                </HStack>
                <HStack gap={4} align="center">
                  <div
                    style={{
                      width: 68,
                      height: 68,
                      borderRadius: 9999,
                      background: 'conic-gradient(#0052ff 0 98%, #e2e8f0 98% 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: 9999,
                        backgroundColor: '#ffffff',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <span style={{ fontSize: 13, fontWeight: 700 }}>100%</span>
                      <span style={{ fontSize: 9.5, color: '#64748b' }}>Verified</span>
                    </div>
                  </div>
                  <VStack gap={1} style={{ flex: '1 1 auto' }}>
                    <Text type="supporting" weight="semibold">
                      Auto-Deposited Proof
                    </Text>
                    <Text type="supporting" color="secondary">
                      Issued certificates unlock downstream schemes cleanly.
                    </Text>
                  </VStack>
                </HStack>
              </div>

              <VStack gap={1}>
                <Heading level={4}>Publicly verifiable credentials.</Heading>
                <Text type="supporting" color="secondary">
                  Issued certificates seal into your Locker and verify publicly by reference number while protecting personal privacy.
                </Text>
              </VStack>
            </article>
          </div>
        </section>

        {/* Section 3: Live Catalog Preview */}
        <section id="schemes" style={{ paddingBlock: 64 }}>
          <VStack gap={5}>
            <HStack justify="between" align="end" wrap="wrap" gap={3}>
              <VStack gap={1}>
                <Heading level={2} weight="medium">
                  Supported demonstration schemes
                </Heading>
                <Text color="secondary">
                  Versioned eligibility rules and standardized proof kits configured right now.
                </Text>
              </VStack>
              <Link to="/login" className="kd-inline-link">
                <span>Check live eligibility</span>
                <ArrowRight size={13} weight="bold" />
              </Link>
            </HStack>

            <div className="kd-surface-card">
              {services.length === 0 ? (
                <VStack padding={5}>
                  <Text color="secondary">Loading configured scheme rules...</Text>
                </VStack>
              ) : (
                <VStack gap={0}>
                  {services.map((svc) => (
                    <DataRow
                      key={svc.id}
                      to="/login"
                      title={cleanSchemeTitle(svc.name)}
                      subtitle={svc.description}
                      trailing={
                        <HStack gap={2} align="center" wrap="wrap">
                          <Badge label={svc.category} variant="neutral" />
                          <Text
                            type="supporting"
                            color="secondary"
                            className="kinodoc-mono"
                            style={{ whiteSpace: 'nowrap' }}
                            hasTabularNumbers
                          >
                            {svc.active_rule?.version ?? 'v1.0-demo'}
                          </Text>
                          <span className="kd-inline-link">
                            <span>Check</span>
                            <ArrowRight size={12} weight="bold" />
                          </span>
                        </HStack>
                      }
                    />
                  ))}
                </VStack>
              )}
            </div>
          </VStack>
        </section>

        {/* Section 4: Bottom Interactive CTA + Orbital Shield Hub */}
        <section style={{ paddingBottom: 64 }}>
          <div
            style={{
              border: '1px solid rgba(15, 23, 42, 0.1)',
              borderRadius: 22,
              backgroundColor: '#ffffff',
              padding: 32,
              boxShadow: '0 14px 40px rgba(15, 23, 42, 0.04)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: 32,
              alignItems: 'center',
            }}
          >
            <VStack gap={4}>
              <HStack gap={2} align="center">
                <BrandGridLogo />
                <Text
                  type="supporting"
                  color="secondary"
                  weight="semibold"
                  style={{ letterSpacing: '0.08em', textTransform: 'uppercase' }}
                >
                  Ready to explore
                </Text>
              </HStack>

              <Heading level={2} weight="medium">
                Test Citizen, Seva Kendra &amp; Officer portals with{' '}
                <span style={{ color: 'var(--color-accent)' }}>Kinodoc.</span>
              </Heading>

              <Text color="secondary">
                Use 1-click synthetic demo accounts to upload proofs, test eligibility rules, and inspect the 3-pane approval console.
              </Text>

              <HStack gap={3} wrap="wrap">
                <Link to="/login" className="kd-flux-cta">
                  <span className="kd-flux-cta__sheen" />
                  <span style={{ position: 'relative', zIndex: 1 }}>Explore Demo Accounts</span>
                  <span className="kd-flux-cta__icon">
                    <ArrowUpRight size={16} weight="bold" />
                  </span>
                </Link>
                <Link to="/register" className="kd-flux-secondary">
                  <span>Create Account</span>
                  <span className="kd-flux-secondary__icon">
                    <ArrowRight size={15} weight="bold" />
                  </span>
                </Link>
              </HStack>

              <HStack gap={2} wrap="wrap" paddingBlockStart={2}>
                {['Protected Vault', 'Officer Verification', 'Consent History'].map((tag) => (
                  <span
                    key={tag}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 9999,
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      backgroundColor: '#f8fafc',
                      fontSize: 12,
                      fontWeight: 500,
                      color: '#475569',
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </HStack>
            </VStack>

            {/* Orbital Verification Graphic */}
            <div className="kd-orbital-box" aria-hidden="true">
              <div className="kd-orbital-ring kd-orbital-ring--outer" />
              <div className="kd-orbital-ring kd-orbital-ring--inner" />

              <div className="kd-orbital-core">
                <BrandGridLogo size={38} />
              </div>

              <div className="kd-orbital-node" style={{ top: 18, left: '50%', transform: 'translateX(-50%)' }}>
                <Buildings size={18} weight="light" />
              </div>
              <div className="kd-orbital-node" style={{ bottom: 18, left: '50%', transform: 'translateX(-50%)' }}>
                <UserCheck size={18} weight="light" />
              </div>
              <div className="kd-orbital-node" style={{ left: 22, top: '50%', transform: 'translateY(-50%)' }}>
                <ShieldCheck size={18} weight="light" />
              </div>
              <div className="kd-orbital-node" style={{ right: 22, top: '50%', transform: 'translateY(-50%)' }}>
                <Scales size={18} weight="light" />
              </div>
            </div>
          </div>
        </section>

        {/* Footer */}
        <Divider />
        <HStack justify="between" align="center" wrap="wrap" gap={3} paddingBlock={6}>
          <Text type="supporting" color="secondary">
            Kinodoc Prototype · Synthetic demonstration records and fictional rules only.
          </Text>
          <Text type="supporting" color="secondary">
            Authorized human officers retain final decision authority.
          </Text>
        </HStack>
      </div>
    </div>
  );
}
