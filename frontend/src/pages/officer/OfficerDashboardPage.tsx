import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ArrowRight, CheckCircle, FileText, Lightning, WarningCircle } from '@phosphor-icons/react';
import { apiRequest } from '../../api/client';
import { BezelFrame, DataRow, PillCtaButton } from '../../components/ui/KinodocPrimitives';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type { ApplicationSummary, OfficerDashboardStats } from '../../types/api';
import { cleanSchemeTitle } from '../../utils/formatters';

export function OfficerDashboardPage() {
  const [stats, setStats] = useState<OfficerDashboardStats | null>(null);
  const [queue, setQueue] = useState<ApplicationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboardSnapshot = useCallback(async () => {
    const [s, q] = await Promise.all([
      apiRequest<OfficerDashboardStats>('/officer/dashboard'),
      apiRequest<{ items: ApplicationSummary[] }>('/officer/applications'),
    ]);
    return { stats: s, items: q.items };
  }, []);

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await fetchDashboardSnapshot();
      setStats(snap.stats);
      setQueue(snap.items);
    } catch {
      setError('Could not load officer workload dashboard.');
    } finally {
      setLoading(false);
    }
  }, [fetchDashboardSnapshot]);

  useEffect(() => {
    let active = true;
    void fetchDashboardSnapshot()
      .then((snap) => {
        if (!active) return;
        setStats(snap.stats);
        setQueue(snap.items);
      })
      .catch(() => {
        if (active) setError('Could not load officer workload dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchDashboardSnapshot]);

  if (loading) return <LoadingSkeleton name="officer-dashboard" rows={3} />;
  if (error || !stats) return <ErrorRetryCard message={error || 'Unavailable'} onRetry={handleRetry} />;

  const greenLaneReadyCount = queue.filter(
    (a) => a.status === 'Ready for Review' && a.ai_findings?.fast_track_eligible,
  ).length;

  const metrics = [
    { label: 'Ready for Review', val: stats.ready_for_review, status: 'Ready for Review', color: 'var(--color-accent)' },
    { label: 'Under Review', val: stats.under_review, status: 'Under Review', color: '#0f172a' },
    { label: 'Action Required', val: stats.action_required, status: 'Action Required', color: 'var(--kd-amber-ink)' },
    { label: 'Approved', val: stats.approved, status: 'Approved', color: 'var(--color-text-success)' },
    { label: 'Rejected', val: stats.rejected, status: 'Rejected', color: 'var(--kd-alert-dot)' },
  ];

  return (
    <VStack data-boneyard="officer-dashboard" gap={5}>
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="medium">
            Officer Workload Desk
          </Heading>
          <Text color="secondary">
            Preliminary AI findings assist triage; authorized officers record all final decisions.
          </Text>
        </VStack>
        <PillCtaButton label="Open Full Queue" to="/officer/queue" variant="accent" />
      </HStack>

      {/* Compact Horizontal KPI Ribbon */}
      <div className="kd-surface-card">
        <div className="kd-kpi-ribbon">
          {metrics.map((m) => (
            <Link
              key={m.label}
              to={`/officer/queue?status=${encodeURIComponent(m.status)}`}
              className="kd-kpi-cell"
            >
              <Text type="supporting" color="secondary" weight="medium">
                {m.label}
              </Text>
              <span className="kd-kpi-value" style={{ color: m.color }}>
                {m.val}
              </span>
            </Link>
          ))}
        </div>
      </div>

      {/* Green-Lane Fast-Track Banner */}
      {greenLaneReadyCount > 0 ? (
        <BezelFrame>
          <HStack
            justify="between"
            align="center"
            wrap="wrap"
            gap={3}
            padding={4}
            style={{ backgroundColor: 'var(--kd-tile-mint)' }}
          >
            <HStack gap={3} align="center">
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  backgroundColor: '#ffffff',
                  border: '1px solid var(--kd-tile-mint-border)',
                  color: 'var(--color-text-success)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Lightning size={18} weight="light" />
              </span>
              <VStack gap={0}>
                <Text weight="semibold" style={{ color: 'var(--color-text-success)' }}>
                  {greenLaneReadyCount} Green-Lane {greenLaneReadyCount === 1 ? 'case' : 'cases'} ready
                </Text>
                <Text type="supporting" color="secondary">
                  Zero discrepancies and verified proofs match official criteria — ready for batch approval.
                </Text>
              </VStack>
            </HStack>
            <PillCtaButton
              label="Inspect Green-Lane"
              to="/officer/queue?status=Ready%20for%20Review"
              variant="dark"
            />
          </HStack>
        </BezelFrame>
      ) : null}

      {/* Hairline Pending & Active Cases List */}
      <div className="kd-surface-card">
        <HStack justify="between" align="center" padding={4}>
          <Text weight="semibold" style={{ fontSize: 15 }}>
            Pending &amp; Active Cases ({queue.length})
          </Text>
          <Link to="/officer/audit-logs" className="kd-inline-link">
            <span>View audit logs</span>
            <ArrowRight size={13} weight="bold" />
          </Link>
        </HStack>
        <Divider />

        {queue.length === 0 ? (
          <VStack padding={5}>
            <Text color="secondary">No submitted applications in the queue.</Text>
          </VStack>
        ) : (
          <VStack gap={0}>
            {queue.slice(0, 8).map((app) => {
              const isApproved = app.status === 'Approved';
              const isWarn = app.status === 'Rejected' || app.status === 'Action Required';
              return (
                <DataRow
                  key={app.id}
                  to={`/officer/applications/${app.id}`}
                  leading={
                    <span
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
                        backgroundColor: isApproved
                          ? 'var(--kd-tile-mint)'
                          : isWarn
                            ? 'var(--kd-tile-amber)'
                            : 'var(--kd-tile-blue)',
                        color: isApproved
                          ? 'var(--color-text-success)'
                          : isWarn
                            ? 'var(--kd-amber-ink)'
                            : 'var(--color-accent)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {isApproved ? (
                        <CheckCircle size={16} weight="light" />
                      ) : isWarn ? (
                        <WarningCircle size={16} weight="light" />
                      ) : (
                        <FileText size={16} weight="light" />
                      )}
                    </span>
                  }
                  title={cleanSchemeTitle(app.service_name)}
                  subtitle={`${app.reference_number} · Rule ${app.rule_version_used}`}
                  trailing={
                    <HStack gap={2} align="center" wrap="wrap">
                      {app.ai_findings?.fast_track_eligible ? (
                        <Badge label="Green-Lane" variant="success" />
                      ) : null}
                      <Badge
                        label={app.status}
                        variant={
                          isApproved ? 'success' : isWarn ? 'warning' : 'info'
                        }
                      />
                    </HStack>
                  }
                />
              );
            })}
          </VStack>
        )}
      </div>
    </VStack>
  );
}
