import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import {
  ArrowRight,
  Bell,
  Buildings,
  Certificate,
  CheckCircle,
  ClockCountdown,
  CurrencyInr,
  FilePlus,
  FileText,
  GraduationCap,
  HouseLine,
  IdentificationCard,
  WarningCircle,
} from '@phosphor-icons/react';
import { apiRequest } from '../../api/client';
import {
  ActionBubble,
  BentoTile,
  DataRow,
  SpotlightBanner,
} from '../../components/ui/KinodocPrimitives';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type {
  ApplicationSummary,
  CitizenProfileResponse,
  DocumentSummary,
  NotificationSummary,
  ServiceReadinessItem,
} from '../../types/api';
import { cleanSchemeTitle, formatDocList } from '../../utils/formatters';

const QUICK_UPLOAD_BUBBLES: Array<{
  label: string;
  preset: string;
  tone: 'primary' | 'soft' | 'mint' | 'amber';
  icon: ReactNode;
}> = [
  {
    label: 'Aadhaar / ID',
    preset: 'IDENTITY_PROOF',
    tone: 'primary',
    icon: <IdentificationCard size={22} weight="light" />,
  },
  {
    label: 'Income Cert',
    preset: 'INCOME_CERTIFICATE',
    tone: 'mint',
    icon: <CurrencyInr size={22} weight="light" />,
  },
  {
    label: 'Domicile',
    preset: 'DOMICILE_CERTIFICATE',
    tone: 'soft',
    icon: <HouseLine size={22} weight="light" />,
  },
  {
    label: 'Auto / Other',
    preset: 'AUTO',
    tone: 'amber',
    icon: <FilePlus size={22} weight="light" />,
  },
];

function getSchemeIcon(category: string): ReactNode {
  const lower = category.toLowerCase();
  if (lower.includes('benefit') || lower.includes('pension') || lower.includes('income')) {
    return <CurrencyInr size={18} weight="light" />;
  }
  if (lower.includes('education') || lower.includes('scholar')) {
    return <GraduationCap size={18} weight="light" />;
  }
  if (lower.includes('licen') || lower.includes('permit') || lower.includes('trade')) {
    return <Buildings size={18} weight="light" />;
  }
  if (lower.includes('cert')) {
    return <Certificate size={18} weight="light" />;
  }
  return <FileText size={18} weight="light" />;
}

export function CitizenDashboardPage() {
  const [profile, setProfile] = useState<CitizenProfileResponse | null>(null);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationSummary[]>([]);
  const [readiness, setReadiness] = useState<ServiceReadinessItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboardSnapshot = useCallback(async () => {
    const [p, d, a, n, r] = await Promise.all([
      apiRequest<CitizenProfileResponse>('/profile'),
      apiRequest<{ items: DocumentSummary[] }>('/documents'),
      apiRequest<{ items: ApplicationSummary[] }>('/applications'),
      apiRequest<NotificationSummary[]>('/notifications'),
      apiRequest<{ items: ServiceReadinessItem[] }>('/services/readiness'),
    ]);
    return { p, d: d.items, a: a.items, n, r: r.items };
  }, []);

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await loadDashboardSnapshot();
      setProfile(snap.p);
      setDocs(snap.d);
      setApps(snap.a);
      setNotifications(snap.n);
      setReadiness(snap.r);
    } catch {
      setError('Could not load your citizen home.');
    } finally {
      setLoading(false);
    }
  }, [loadDashboardSnapshot]);

  useEffect(() => {
    let active = true;
    void loadDashboardSnapshot()
      .then((snap) => {
        if (!active) return;
        setProfile(snap.p);
        setDocs(snap.d);
        setApps(snap.a);
        setNotifications(snap.n);
        setReadiness(snap.r);
      })
      .catch(() => {
        if (active) setError('Could not load your citizen home.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadDashboardSnapshot]);

  if (loading) return <LoadingSkeleton name="citizen-dashboard" rows={3} />;
  if (error || !profile) {
    return <ErrorRetryCard message={error || 'Profile unavailable'} onRetry={handleRetry} />;
  }

  const readySchemes = readiness.filter((r) => r.ready_to_apply);
  const verifiedFieldCount = Object.keys(profile.verified_facts || {}).length;
  const verifiedDocCount = docs.filter((d) => d.verified_by_application_id).length;
  const approvedAppsCount = apps.filter((a) => a.status === 'Approved').length;
  const actionRequiredApps = apps.filter((a) => a.status === 'Action Required');
  const unreadCount = notifications.filter((n) => !n.read_at).length;

  const sortedReadiness = [...readiness]
    .sort((a, b) => {
      const scoreA = a.ready_to_apply ? 0 : a.outcome === 'Undetermined' ? 1 : 2;
      const scoreB = b.ready_to_apply ? 0 : b.outcome === 'Undetermined' ? 1 : 2;
      return scoreA - scoreB;
    })
    .slice(0, 4);

  const primaryActionApp = actionRequiredApps[0];
  const topReadyScheme = readySchemes[0];

  const spotlightEyebrow = primaryActionApp
    ? 'Action Required'
    : readySchemes.length > 0
      ? 'Ready to Apply'
      : 'Citizen Locker';

  const spotlightTitle = primaryActionApp
    ? `${actionRequiredApps.length} application needs a correction`
    : readySchemes.length > 0
      ? `${readySchemes.length} ${readySchemes.length === 1 ? 'scheme' : 'schemes'} ready in 1 tap`
      : 'Upload a document to unlock 1-tap schemes';

  const spotlightDescription = primaryActionApp
    ? `Update ${cleanSchemeTitle(primaryActionApp.service_name)} (${primaryActionApp.reference_number}) so your officer can complete verification.`
    : readySchemes.length > 0
      ? `${verifiedDocCount} officer-verified docs and ${verifiedFieldCount} verified facts auto-fill eligible forms without retyping.`
      : 'Drop Aadhaar, Income, or Domicile once — Kinodoc extracts verified details and matches eligible public schemes.';

  const spotlightCtaLabel = primaryActionApp
    ? 'Review Now'
    : topReadyScheme
      ? '1-Tap Apply'
      : 'Upload Document';

  const spotlightCtaTo = primaryActionApp
    ? `/citizen/applications/${primaryActionApp.id}`
    : topReadyScheme
      ? `/citizen/apply?service=${topReadyScheme.service.slug}`
      : '/citizen/vault?preset=IDENTITY_PROOF';

  const ageGenderLine = [
    profile.computed_age != null ? `Age ${profile.computed_age}` : null,
    profile.gender || null,
    profile.district || profile.state || null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <VStack data-boneyard="citizen-dashboard" gap={6}>
      {/* Zone 1: Greeting Line + Midnight Navy Double-Bezel Spotlight */}
      <VStack gap={4}>
        <HStack justify="between" align="center" wrap="wrap" gap={2}>
          <VStack gap={0}>
            <Heading level={2} weight="medium">
              Welcome{profile.full_name ? `, ${profile.full_name}` : ''}
            </Heading>
            <Text type="supporting" color="secondary">
              {ageGenderLine || 'Verified single-source Citizen Card & Digital Locker'}
            </Text>
          </VStack>
          <Link to="/citizen/profile" className="kd-inline-link">
            <span>Citizen Card &amp; Consents</span>
            <ArrowRight size={14} weight="bold" />
          </Link>
        </HStack>

        <SpotlightBanner
          eyebrow={spotlightEyebrow}
          title={spotlightTitle}
          description={spotlightDescription}
          ctaLabel={spotlightCtaLabel}
          ctaTo={spotlightCtaTo}
          stats={[
            { label: 'Profile', value: `${profile.completeness_percent}%` },
            { label: 'Documents', value: String(docs.length) },
            { label: 'Verified Facts', value: String(verifiedFieldCount) },
          ]}
          secondaryAction={
            <Link
              to="/citizen/services"
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: '#e2e8f0',
                textDecoration: 'none',
                padding: '6px 10px',
              }}
            >
              Browse All Schemes
            </Link>
          }
        />

        {profile.completeness_percent < 100 || docs.length === 0 || profile.terms_accepted === false ? (
          <div className="kd-surface-card" style={{ borderColor: 'rgba(0, 82, 255, 0.2)' }}>
            <HStack justify="between" align="center" wrap="wrap" gap={3} padding={4}>
              <VStack gap={0}>
                <Text weight="semibold" style={{ fontSize: 14.5 }}>
                  Complete your Citizen Locker setup
                </Text>
                <Text type="supporting" color="secondary">
                  {!profile.terms_accepted
                    ? 'Step 1: Review and agree to terms & sharing consent.'
                    : profile.completeness_percent < 100
                      ? 'Step 2: Add your profile photo and missing Citizen Card details.'
                      : 'Step 3: Upload and verify your first identity or income document.'}
                </Text>
              </VStack>
              <Link
                to={
                  profile.completeness_percent < 100 || profile.terms_accepted === false
                    ? '/citizen/profile'
                    : '/citizen/vault?preset=IDENTITY_PROOF'
                }
                className="kd-inline-link"
              >
                <span>
                  {profile.completeness_percent < 100 || profile.terms_accepted === false
                    ? 'Finish Profile Setup'
                    : 'Verify First Document'}
                </span>
                <ArrowRight size={13} weight="bold" />
              </Link>
            </HStack>
          </div>
        ) : null}
      </VStack>

      {/* Zone 2: PhonePe Circular Quick-Upload Bubbles + Inline Locker Strip */}
      <div className="kd-surface-card">
        <VStack gap={4} padding={5}>
          <HStack justify="between" align="center" gap={2}>
            <Text weight="semibold" style={{ fontSize: 15 }}>
              Quick Upload &amp; Auto-Fill
            </Text>
            <Link to="/citizen/vault" className="kd-inline-link">
              <span>Open Locker</span>
              <ArrowRight size={13} weight="bold" />
            </Link>
          </HStack>

          <div className="kd-action-grid-4">
            {QUICK_UPLOAD_BUBBLES.map((item) => (
              <ActionBubble
                key={item.preset}
                label={item.label}
                tone={item.tone}
                icon={item.icon}
                to={`/citizen/vault?preset=${item.preset}`}
              />
            ))}
          </div>

          <Divider />

          <div className="kd-metric-strip">
            <Link to="/citizen/profile" className="kd-metric-cell">
              <HStack justify="between" align="center" gap={2}>
                <Text type="supporting" color="secondary" weight="medium">
                  Citizen Card
                </Text>
                <Text type="supporting" weight="semibold" hasTabularNumbers>
                  {profile.completeness_percent}%
                </Text>
              </HStack>
              <ProgressBar
                label="Profile completeness"
                isLabelHidden
                value={profile.completeness_percent}
                variant={profile.completeness_percent === 100 ? 'success' : 'accent'}
              />
              <Text type="supporting" color="secondary" maxLines={1}>
                {profile.annual_income_inr != null
                  ? `INR ${profile.annual_income_inr.toLocaleString()} · ${verifiedFieldCount} facts`
                  : `${verifiedFieldCount} verified facts`}
              </Text>
            </Link>

            <Link to="/citizen/vault" className="kd-metric-cell">
              <HStack justify="between" align="center" gap={2}>
                <Text type="supporting" color="secondary" weight="medium">
                  Locker Vault
                </Text>
                <CheckCircle size={15} weight="light" color="var(--color-text-success)" />
              </HStack>
              <Text weight="semibold" style={{ fontSize: 18 }} hasTabularNumbers>
                {docs.length} Documents
              </Text>
              <Text type="supporting" color="secondary" maxLines={1}>
                {verifiedDocCount} officer-verified · reuse anytime
              </Text>
            </Link>

            <Link to="/citizen/applications" className="kd-metric-cell">
              <HStack justify="between" align="center" gap={2}>
                <Text type="supporting" color="secondary" weight="medium">
                  Applications
                </Text>
                <ClockCountdown size={15} weight="light" color="var(--color-accent)" />
              </HStack>
              <Text weight="semibold" style={{ fontSize: 18 }} hasTabularNumbers>
                {apps.length} Tracked
              </Text>
              <Text type="supporting" color="secondary" maxLines={1}>
                {actionRequiredApps.length > 0
                  ? `${actionRequiredApps.length} awaiting fix`
                  : `${approvedAppsCount} approved · ${readySchemes.length} ready`}
              </Text>
            </Link>
          </div>
        </VStack>
      </div>

      {/* Zone 3: Matched Schemes 2x2 Tinted Bento Grid */}
      <VStack gap={3}>
        <HStack justify="between" align="center" wrap="wrap" gap={2}>
          <HStack gap={2} align="center">
            <Text weight="semibold" style={{ fontSize: 16 }}>
              Schemes Matched to Your Locker
            </Text>
            {readySchemes.length > 0 ? (
              <Badge label={`${readySchemes.length} Ready`} variant="success" />
            ) : null}
          </HStack>
          <Link to="/citizen/services" className="kd-inline-link">
            <span>All {readiness.length} Schemes</span>
            <ArrowRight size={13} weight="bold" />
          </Link>
        </HStack>

        <Grid
          columns={{
            minWidth: 280,
            max: Math.min(Math.max(sortedReadiness.length, 1), 2),
          }}
          gap={4}
        >
          {sortedReadiness.map((item) => {
            const matchedCount = item.matched_documents.filter((m) => m.status === 'READY').length;
            const totalDocs = item.matched_documents.length;
            const missingKeys = item.matched_documents
              .filter((m) => m.status !== 'READY')
              .map((m) => m.requirement_key);
            const tileTone = item.ready_to_apply
              ? 'mint'
              : item.outcome === 'Not Eligible'
                ? 'slate'
                : 'blue';
            const badgeVariant = item.ready_to_apply
              ? 'success'
              : item.outcome === 'Not Eligible'
                ? 'error'
                : 'warning';
            const badgeLabel = item.ready_to_apply
              ? 'Ready in 1 Tap'
              : missingKeys.length > 0 && item.outcome !== 'Not Eligible'
                ? `Needs ${missingKeys.length} Doc${missingKeys.length > 1 ? 's' : ''}`
                : item.outcome;
            const conciseSubtitle = item.ready_to_apply
              ? `All ${matchedCount} required documents matched & verified in Locker.`
              : missingKeys.length > 0 && item.outcome !== 'Not Eligible'
                ? `Missing: ${formatDocList(missingKeys, 2)}`
                : cleanSchemeTitle(item.summary);

            return (
              <BentoTile
                key={item.service.id}
                tone={tileTone}
                title={cleanSchemeTitle(item.service.name)}
                subtitle={conciseSubtitle}
                to={`/citizen/apply?service=${item.service.slug}`}
                badge={<Badge label={badgeLabel} variant={badgeVariant} />}
                icon={getSchemeIcon(item.service.category)}
                footer={
                  <>
                    <Text type="supporting" weight="semibold" hasTabularNumbers>
                      {matchedCount}/{totalDocs} docs
                    </Text>
                    <Text type="supporting" color="secondary">
                      · {item.ready_to_apply ? '1-Tap Apply' : 'Check & Apply'}
                    </Text>
                  </>
                }
              />
            );
          })}
        </Grid>
      </VStack>

      {/* Zone 4: Recent Applications & Alerts (Hairline DataRow Containers) */}
      <div className="kinodoc-split-2">
        <div className="kd-surface-card">
          <HStack justify="between" align="center" padding={4}>
            <Text weight="semibold" style={{ fontSize: 15 }}>
              Recent Applications
            </Text>
            <Link to="/citizen/applications" className="kd-inline-link">
              <span>View all</span>
              <ArrowRight size={13} weight="bold" />
            </Link>
          </HStack>
          <Divider />
          {apps.length === 0 ? (
            <VStack gap={2} padding={5}>
              <Text color="secondary">No applications submitted yet.</Text>
              <Link to="/citizen/apply" className="kd-inline-link">
                <span>Start your first 1-tap application</span>
                <ArrowRight size={13} weight="bold" />
              </Link>
            </VStack>
          ) : (
            <VStack gap={0}>
              {apps.slice(0, 4).map((app) => (
                <DataRow
                  key={app.id}
                  to={`/citizen/applications/${app.id}`}
                  leading={
                    <span
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
                        backgroundColor:
                          app.status === 'Approved'
                            ? 'var(--kd-tile-mint)'
                            : app.status === 'Action Required'
                              ? 'var(--kd-tile-amber)'
                              : 'var(--kd-tile-blue)',
                        color:
                          app.status === 'Approved'
                            ? 'var(--color-text-success)'
                            : app.status === 'Action Required'
                              ? 'var(--kd-amber-ink)'
                              : 'var(--color-accent)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {app.status === 'Action Required' ? (
                        <WarningCircle size={16} weight="light" />
                      ) : (
                        <FileText size={16} weight="light" />
                      )}
                    </span>
                  }
                  title={cleanSchemeTitle(app.service_name)}
                  subtitle={app.reference_number}
                  trailing={
                    <Badge
                      label={app.status}
                      variant={
                        app.status === 'Approved'
                          ? 'success'
                          : app.status === 'Rejected' || app.status === 'Action Required'
                            ? 'warning'
                            : 'info'
                      }
                    />
                  }
                />
              ))}
            </VStack>
          )}
        </div>

        <div className="kd-surface-card">
          <HStack justify="between" align="center" padding={4}>
            <HStack gap={2} align="center">
              <Text weight="semibold" style={{ fontSize: 15 }}>
                Alerts &amp; Updates
              </Text>
              {unreadCount > 0 ? <Badge label={`${unreadCount} New`} variant="info" /> : null}
            </HStack>
            <Bell size={16} weight="light" color="var(--color-text-secondary)" />
          </HStack>
          <Divider />
          {notifications.length === 0 ? (
            <VStack padding={5}>
              <Text color="secondary">All caught up — no notifications yet.</Text>
            </VStack>
          ) : (
            <VStack gap={0}>
              {notifications.slice(0, 4).map((n) => (
                <DataRow
                  key={n.id}
                  to={
                    n.reference_id
                      ? `/citizen/applications?ref=${encodeURIComponent(n.reference_id)}`
                      : '/citizen/applications'
                  }
                  leading={
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 9999,
                        backgroundColor: !n.read_at ? 'var(--kd-alert-dot)' : '#cbd5e1',
                        flexShrink: 0,
                      }}
                    />
                  }
                  title={cleanSchemeTitle(n.title)}
                  subtitle={cleanSchemeTitle(n.message)}
                  trailing={!n.read_at ? <Badge label="New" variant="info" /> : undefined}
                />
              ))}
            </VStack>
          )}
        </div>
      </div>
    </VStack>
  );
}
