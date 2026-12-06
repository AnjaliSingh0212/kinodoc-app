import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import {
  ArrowRight,
  Certificate,
  CurrencyInr,
  FilePlus,
  HouseLine,
  IdentificationCard,
} from '@phosphor-icons/react';
import { apiRequest } from '../../api/client';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type {
  ApplicationSummary,
  CitizenProfileResponse,
  DocumentSummary,
  NotificationSummary,
  ServiceReadinessItem,
} from '../../types/api';

const QUICK_UPLOAD_TILES = [
  {
    label: 'Aadhaar / ID Card',
    hint: 'Auto-fill Name, DOB, Age, Gender',
    preset: 'IDENTITY_PROOF',
    icon: <IdentificationCard size={18} />,
  },
  {
    label: 'Income Certificate',
    hint: 'Fetch Income & Expiry date',
    preset: 'INCOME_CERTIFICATE',
    icon: <CurrencyInr size={18} />,
  },
  {
    label: 'Domicile / Address',
    hint: 'Fill State, District & Years',
    preset: 'DOMICILE_CERTIFICATE',
    icon: <HouseLine size={18} />,
  },
  {
    label: 'Auto / Other Doc',
    hint: 'Auto-detect or custom name',
    preset: 'AUTO',
    icon: <FilePlus size={18} />,
  },
];

export function CitizenDashboardPage() {
  const [profile, setProfile] = useState<CitizenProfileResponse | null>(null);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationSummary[]>([]);
  const [readiness, setReadiness] = useState<ServiceReadinessItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const [p, d, a, n, r] = await Promise.all([
        apiRequest<CitizenProfileResponse>('/profile'),
        apiRequest<{ items: DocumentSummary[] }>('/documents'),
        apiRequest<{ items: ApplicationSummary[] }>('/applications'),
        apiRequest<NotificationSummary[]>('/notifications'),
        apiRequest<{ items: ServiceReadinessItem[] }>('/services/readiness'),
      ]);
      setProfile(p);
      setDocs(d.items);
      setApps(a.items);
      setNotifications(n);
      setReadiness(r.items);
    } catch {
      setError('Could not load your citizen home.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  if (loading) return <LoadingSkeleton rows={3} />;
  if (error || !profile) {
    return <ErrorRetryCard message={error || 'Profile unavailable'} onRetry={loadDashboard} />;
  }

  const readySchemes = readiness.filter((r) => r.ready_to_apply);
  const verifiedFieldCount = Object.keys(profile.verified_facts || {}).length;
  const actionRequiredCount = apps.filter((a) => a.status === 'Action Required').length;

  return (
    <VStack gap={6}>
      <HStack justify="between" align="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="normal">
            Welcome{profile.full_name ? `, ${profile.full_name}` : ''}
          </Heading>
          <Text color="secondary">
            Upload your documents once, confirm your details in one tap, and apply to matched schemes.
          </Text>
        </VStack>
        <HStack gap={2}>
          <Button label="My Profile" variant="ghost" href="/citizen/profile" as={Link} />
          <Button label="Open Locker" variant="primary" href="/citizen/vault" as={Link} />
        </HStack>
      </HStack>

      {/* Quick Upload Tiles (Payment-App Recognize-First Pattern) */}
      <VStack gap={2}>
        <Heading level={4}>Quick Upload &amp; Auto-Fill</Heading>
        <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>
          {QUICK_UPLOAD_TILES.map((tile) => (
            <Card key={tile.preset} padding={4}>
              <VStack gap={2} justify="between" height="100%">
                <HStack gap={2} align="center">
                  {tile.icon}
                  <Text weight="semibold">{tile.label}</Text>
                </HStack>
                <Text type="supporting" color="secondary">
                  {tile.hint}
                </Text>
                <Button
                  label="Upload"
                  size="sm"
                  variant="secondary"
                  icon={<ArrowRight size={14} />}
                  href={`/citizen/vault?preset=${tile.preset}`}
                  as={Link}
                />
              </VStack>
            </Card>
          ))}
        </Grid>
      </VStack>

      {/* Verified Identity Summary + Vault + Applications */}
      <Grid columns={{ minWidth: 240, max: 3 }} gap={4}>
        <Card padding={5}>
          <VStack gap={3}>
            <HStack justify="between" align="center">
              <Text color="secondary">Citizen Card</Text>
              <Badge
                label={
                  verifiedFieldCount > 0
                    ? `${verifiedFieldCount} Officer-Verified`
                    : `${profile.completeness_percent}% Complete`
                }
                variant={verifiedFieldCount > 0 ? 'success' : 'info'}
              />
            </HStack>
            <ProgressBar
              label="Profile completeness"
              isLabelHidden
              value={profile.completeness_percent}
              variant={profile.completeness_percent === 100 ? 'success' : 'accent'}
            />
            <Text type="supporting" color="secondary">
              {profile.computed_age != null ? `Age ${profile.computed_age}` : 'DOB missing'} ·{' '}
              {profile.gender || 'Gender unset'} ·{' '}
              {profile.annual_income_inr != null
                ? `INR ${profile.annual_income_inr.toLocaleString()}`
                : 'Income unset'}
            </Text>
            <Button label="Edit card & consents" size="sm" variant="ghost" href="/citizen/profile" as={Link} />
          </VStack>
        </Card>

        <Card padding={5}>
          <VStack gap={2}>
            <Text color="secondary">My Locker Docs</Text>
            <Heading level={2} weight="normal">
              <Text hasTabularNumbers type="inherit">
                {docs.length}
              </Text>
            </Heading>
            <Text type="supporting" color="secondary">
              {docs.filter((d) => d.verified_by_application_id).length} officer-verified ·{' '}
              {docs.filter((d) => d.extraction?.review_status !== 'PENDING').length} confirmed
            </Text>
            <Button label="Manage locker" size="sm" variant="ghost" href="/citizen/vault" as={Link} />
          </VStack>
        </Card>

        <Card padding={5}>
          <VStack gap={2}>
            <Text color="secondary">Applications</Text>
            <Heading level={2} weight="normal">
              <Text hasTabularNumbers type="inherit">
                {apps.length}
              </Text>
            </Heading>
            <Text type="supporting" color="secondary">
              {actionRequiredCount > 0
                ? `${actionRequiredCount} requiring correction`
                : `${readySchemes.length} schemes ready to apply`}
            </Text>
            <Button
              label="Track status"
              size="sm"
              variant="ghost"
              href="/citizen/applications"
              as={Link}
            />
          </VStack>
        </Card>
      </Grid>

      {/* Schemes Ready for 1-Tap Apply */}
      <VStack gap={3}>
        <HStack justify="between" align="center" wrap="wrap" gap={2}>
          <HStack gap={2} align="center">
            <Certificate size={18} />
            <Heading level={4}>Schemes Matched to Your Locker</Heading>
          </HStack>
          <Button label="See all schemes" size="sm" variant="ghost" href="/citizen/services" as={Link} />
        </HStack>
        <Grid columns={{ minWidth: 260, max: 3 }} gap={4}>
          {readiness.slice(0, 3).map((item) => (
            <Card key={item.service.id} padding={5}>
              <VStack gap={2} justify="between" height="100%">
                <VStack gap={1.5}>
                  <HStack justify="between" align="center" gap={2}>
                    <Badge
                      label={item.ready_to_apply ? 'Ready to Apply' : item.outcome}
                      variant={
                        item.ready_to_apply
                          ? 'success'
                          : item.outcome === 'Not Eligible'
                            ? 'error'
                            : 'warning'
                      }
                    />
                    <Text type="supporting" color="secondary">
                      {item.matched_documents.filter((m) => m.status === 'READY').length}/
                      {item.matched_documents.length} docs
                    </Text>
                  </HStack>
                  <Heading level={4}>{item.service.name}</Heading>
                  <Text type="supporting" color="secondary">
                    {item.summary}
                  </Text>
                </VStack>
                <Button
                  label={item.ready_to_apply ? '1-Tap Apply' : 'Check & Apply'}
                  size="sm"
                  variant={item.ready_to_apply ? 'primary' : 'secondary'}
                  icon={<ArrowRight size={14} />}
                  href={`/citizen/apply?service=${item.service.slug}`}
                  as={Link}
                />
              </VStack>
            </Card>
          ))}
        </Grid>
      </VStack>

      <Grid columns={{ minWidth: 320, max: 2 }} gap={6}>
        <Card padding={6}>
          <VStack gap={4}>
            <HStack justify="between" align="center">
              <Heading level={4}>Recent applications</Heading>
              <Button label="New application" size="sm" variant="secondary" href="/citizen/apply" as={Link} />
            </HStack>
            {apps.length === 0 ? (
              <Text color="secondary">No applications started yet.</Text>
            ) : (
              apps.slice(0, 4).map((app) => (
                <HStack key={app.id} justify="between" align="center" wrap="wrap" gap={2}>
                  <VStack gap={0.5}>
                    <Link to={`/citizen/applications/${app.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                      <Text weight="semibold">{app.service_name}</Text>
                    </Link>
                    <Text type="supporting" color="secondary" className="kinodoc-mono">
                      {app.reference_number}
                    </Text>
                  </VStack>
                  <HStack gap={2} align="center">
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
                    <Button label="Open" size="sm" variant="ghost" href={`/citizen/applications/${app.id}`} as={Link} />
                  </HStack>
                </HStack>
              ))
            )}
          </VStack>
        </Card>

        <Card padding={6}>
          <VStack gap={4}>
            <Heading level={4}>Notifications</Heading>
            {notifications.length === 0 ? (
              <Text color="secondary">No notifications yet.</Text>
            ) : (
              notifications.slice(0, 4).map((n) => (
                <VStack key={n.id} gap={0.5}>
                  <HStack justify="between" align="center" gap={2}>
                    <Link
                      to={
                        n.reference_id
                          ? `/citizen/applications?ref=${encodeURIComponent(n.reference_id)}`
                          : '/citizen/applications'
                      }
                      style={{ textDecoration: 'none', color: 'inherit' }}
                    >
                      <Text weight="semibold">{n.title}</Text>
                    </Link>
                    {!n.read_at ? <Badge label="New" variant="info" /> : null}
                  </HStack>
                  <Text type="supporting" color="secondary">
                    {n.message}
                  </Text>
                </VStack>
              ))
            )}
          </VStack>
        </Card>
      </Grid>
    </VStack>
  );
}
