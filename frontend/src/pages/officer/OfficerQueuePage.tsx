import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { CheckCircle, FileText, Lightning, WarningCircle } from '@phosphor-icons/react';
import { apiRequest } from '../../api/client';
import { DataRow, PillCtaButton } from '../../components/ui/KinodocPrimitives';
import {
  EmptyState,
  ErrorRetryCard,
  LoadingSkeleton,
} from '../../components/states/SystemStates';
import type { ApplicationSummary } from '../../types/api';
import { cleanSchemeTitle } from '../../utils/formatters';

const STATUS_PILLS = [
  { value: 'ALL', label: 'All cases' },
  { value: 'Ready for Review', label: 'Ready for Review' },
  { value: 'Under Review', label: 'Under Review' },
  { value: 'Action Required', label: 'Action Required' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Rejected', label: 'Rejected' },
];

const RISK_WEIGHT: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

function sortQueueByRisk(items: ApplicationSummary[]): ApplicationSummary[] {
  return [...items].sort((a, b) => {
    const ra = RISK_WEIGHT[(a.ai_findings?.risk_level || 'LOW').toUpperCase()] ?? 2;
    const rb = RISK_WEIGHT[(b.ai_findings?.risk_level || 'LOW').toUpperCase()] ?? 2;
    if (ra !== rb) return ra - rb;
    const ta = a.submitted_at ? Date.parse(a.submitted_at) : Number.MAX_SAFE_INTEGER;
    const tb = b.submitted_at ? Date.parse(b.submitted_at) : Number.MAX_SAFE_INTEGER;
    return ta - tb;
  });
}

export function OfficerQueuePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = searchParams.get('status') || 'ALL';

  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchQueueSnapshot = useCallback(async (status: string, refQuery: string) => {
    const params = new URLSearchParams();
    if (status !== 'ALL') params.set('status', status);
    if (refQuery.trim()) params.set('search', refQuery.trim());
    const q = params.toString();
    const res = await apiRequest<{ items: ApplicationSummary[] }>(
      `/officer/applications${q ? `?${q}` : ''}`,
    );
    return sortQueueByRisk(res.items);
  }, []);

  const reloadQueue = useCallback(
    async (status = statusFilter, refQuery = appliedSearch) => {
      setLoading(true);
      setError(null);
      try {
        setApps(await fetchQueueSnapshot(status, refQuery));
      } catch {
        setError('Could not load application queue.');
      } finally {
        setLoading(false);
      }
    },
    [appliedSearch, fetchQueueSnapshot, statusFilter],
  );

  useEffect(() => {
    let active = true;
    void fetchQueueSnapshot(statusFilter, appliedSearch)
      .then((items) => {
        if (active) setApps(items);
      })
      .catch(() => {
        if (active) setError('Could not load application queue.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [appliedSearch, fetchQueueSnapshot, statusFilter]);

  async function handleGreenLaneBatch() {
    setBatchBusy(true);
    setBatchNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{
        approved_count: number;
        reference_numbers: string[];
      }>('/officer/applications/approve-green-lane', { method: 'POST' });
      setBatchNotice(
        res.approved_count > 0
          ? `Approved ${res.approved_count} Green-Lane application(s): ${res.reference_numbers.join(', ')}`
          : 'No Green-Lane applications pending approval.',
      );
      setApps(await fetchQueueSnapshot(statusFilter, search));
    } catch {
      setError('Could not run Green-Lane batch approval.');
    } finally {
      setBatchBusy(false);
    }
  }

  function selectStatus(next: string) {
    setStatusFilter(next);
    if (next === 'ALL') {
      setSearchParams({});
    } else {
      setSearchParams({ status: next });
    }
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setAppliedSearch(search);
  }

  if (loading) return <LoadingSkeleton name="officer-queue" rows={4} />;
  if (error) return <ErrorRetryCard message={error} onRetry={() => void reloadQueue()} />;

  const greenLaneReadyCount = apps.filter(
    (a) => a.status === 'Ready for Review' && a.ai_findings?.fast_track_eligible,
  ).length;

  return (
    <VStack data-boneyard="officer-queue" gap={5}>
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="medium">
            Review Queue
          </Heading>
          <Text color="secondary">
            Prioritized by AI risk &amp; SLA submission age. Click any row to open the 3-pane workspace.
          </Text>
        </VStack>
        {greenLaneReadyCount > 0 ? (
          <PillCtaButton
            label={
              batchBusy
                ? 'Approving Green-Lane...'
                : `Approve ${greenLaneReadyCount} Green-Lane`
            }
            variant="accent"
            isDisabled={batchBusy}
            icon={<Lightning size={13} weight="bold" />}
            onClick={() => void handleGreenLaneBatch()}
          />
        ) : null}
      </HStack>

      {batchNotice ? <Banner status="success" title={batchNotice} collapsible={false} /> : null}

      {/* Clean Pill Filter + Search Bar */}
      <div className="kd-surface-card">
        <VStack gap={3} padding={4}>
          <div className="kd-filter-pills" role="tablist" aria-label="Filter queue by status">
            {STATUS_PILLS.map((pill) => (
              <button
                key={pill.value}
                type="button"
                className={`kd-pill-chip ${statusFilter === pill.value ? 'kd-pill-chip--active' : ''}`}
                onClick={() => selectStatus(pill.value)}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSearchSubmit}>
            <HStack gap={3} wrap="wrap" align="end">
              <TextInput
                type="search"
                label="Reference number"
                isLabelHidden
                value={search}
                onChange={setSearch}
                placeholder="Search reference e.g. KND-2026-..."
              />
              <Button label="Search" variant="secondary" onClick={() => setAppliedSearch(search)} />
            </HStack>
          </form>
        </VStack>
      </div>

      {apps.length === 0 ? (
        <EmptyState
          title="No matching applications"
          description="Try clearing your status or reference-number filter."
          action={
            <Button
              label="Show all cases"
              variant="secondary"
              onClick={() => {
                setSearch('');
                setAppliedSearch('');
                selectStatus('ALL');
              }}
            />
          }
        />
      ) : (
        <div className="kd-surface-card">
          <HStack justify="between" align="center" padding={4}>
            <Text weight="semibold" style={{ fontSize: 15 }}>
              Cases ({apps.length})
            </Text>
            <Text type="supporting" color="secondary">
              Highest-risk &amp; oldest cases first
            </Text>
          </HStack>
          <Divider />
          <VStack gap={0}>
            {apps.map((app) => {
              const risk = (app.ai_findings?.risk_level || '').toUpperCase();
              const discCount = app.ai_findings?.discrepancies?.length || 0;
              const isApproved = app.status === 'Approved';
              const isWarn = app.status === 'Rejected' || app.status === 'Action Required';
              const submittedAt = app.submitted_at
                ? new Date(app.submitted_at).toLocaleString()
                : 'N/A';

              return (
                <DataRow
                  key={app.id}
                  to={`/officer/applications/${app.id}`}
                  leading={
                    <span
                      style={{
                        width: 34,
                        height: 34,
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
                        <CheckCircle size={17} weight="light" />
                      ) : isWarn ? (
                        <WarningCircle size={17} weight="light" />
                      ) : (
                        <FileText size={17} weight="light" />
                      )}
                    </span>
                  }
                  title={cleanSchemeTitle(app.service_name)}
                  subtitle={`${app.reference_number} · Rule ${app.rule_version_used} · Submitted ${submittedAt}`}
                  trailing={
                    <HStack gap={2} align="center" wrap="wrap">
                      {app.ai_findings?.fast_track_eligible ? (
                        <Badge label="Green-Lane" variant="success" />
                      ) : null}
                      {risk ? (
                        <Badge
                          label={`Risk: ${risk}`}
                          variant={risk === 'HIGH' ? 'error' : risk === 'MEDIUM' ? 'warning' : 'success'}
                        />
                      ) : null}
                      {discCount > 0 ? (
                        <Badge label={`${discCount} diff`} variant="warning" />
                      ) : null}
                      <Badge
                        label={app.status}
                        variant={isApproved ? 'success' : isWarn ? 'warning' : 'info'}
                      />
                    </HStack>
                  }
                />
              );
            })}
          </VStack>
        </div>
      )}
    </VStack>
  );
}
