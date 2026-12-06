import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { apiRequest } from '../../api/client';
import {
  EmptyState,
  ErrorRetryCard,
  LoadingSkeleton,
} from '../../components/states/SystemStates';
import type { ApplicationSummary } from '../../types/api';

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'Ready for Review', label: 'Ready for Review' },
  { value: 'Under Review', label: 'Under Review' },
  { value: 'Action Required', label: 'Action Required' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Rejected', label: 'Rejected' },
];

const RISK_WEIGHT: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

export function OfficerQueuePage() {
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleGreenLaneBatch() {
    setBatchBusy(true);
    setBatchNotice(null);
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
      await loadQueue();
    } catch {
      setError('Could not run Green-Lane batch approval.');
    } finally {
      setBatchBusy(false);
    }
  }

  async function loadQueue() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const q = params.toString();
      const res = await apiRequest<{ items: ApplicationSummary[] }>(
        `/officer/applications${q ? `?${q}` : ''}`,
      );
      const sorted = [...res.items].sort((a, b) => {
        const ra = RISK_WEIGHT[(a.ai_findings?.risk_level || 'LOW').toUpperCase()] ?? 2;
        const rb = RISK_WEIGHT[(b.ai_findings?.risk_level || 'LOW').toUpperCase()] ?? 2;
        if (ra !== rb) return ra - rb;
        const ta = a.submitted_at ? Date.parse(a.submitted_at) : Number.MAX_SAFE_INTEGER;
        const tb = b.submitted_at ? Date.parse(b.submitted_at) : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      });
      setApps(sorted);
    } catch {
      setError('Could not load application queue.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadQueue();
  }, [statusFilter]);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorRetryCard message={error} onRetry={loadQueue} />;

  const greenLaneReadyCount = apps.filter(
    (a) => a.status === 'Ready for Review' && a.ai_findings?.fast_track_eligible,
  ).length;

  return (
    <VStack gap={6}>
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="normal">
            Application Queue
          </Heading>
          <Text color="secondary">
            Filter submitted applications and open the split verification workspace.
          </Text>
        </VStack>
        {greenLaneReadyCount > 0 ? (
          <Button
            label={
              batchBusy
                ? 'Approving Green-Lane...'
                : `Approve ${greenLaneReadyCount} Green-Lane`
            }
            variant="primary"
            isLoading={batchBusy}
            onClick={() => void handleGreenLaneBatch()}
          />
        ) : null}
      </HStack>

      {batchNotice ? <Text color="secondary">{batchNotice}</Text> : null}

      <HStack gap={3} wrap="wrap" align="end">
        <Selector
          label="Status"
          value={statusFilter}
          onChange={(v) => setStatusFilter(v || 'ALL')}
          options={STATUS_OPTIONS}
        />
        <TextInput
          type="search"
          label="Reference number"
          value={search}
          onChange={setSearch}
          placeholder="KND-2026-..."
        />
        <Button label="Apply filter" variant="secondary" onClick={() => void loadQueue()} />
      </HStack>

      {apps.length === 0 ? (
        <EmptyState
          title="No matching applications"
          description="Try clearing your status or reference-number filter."
        />
      ) : (
        <VStack gap={3}>
          {apps.map((app) => {
            const risk = (app.ai_findings?.risk_level || '').toUpperCase();
            const discCount = app.ai_findings?.discrepancies?.length || 0;
            return (
              <Card key={app.id} padding={5}>
                <HStack justify="between" align="center" wrap="wrap" gap={3}>
                  <VStack gap={1}>
                    <HStack gap={2} align="center" wrap="wrap">
                      <Heading level={4}>{app.service_name}</Heading>
                      <Badge label={app.status} variant="info" />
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
                        <Badge label={`${discCount} discrepancies`} variant="warning" />
                      ) : null}
                    </HStack>
                    <Text type="supporting" color="secondary" className="kinodoc-mono">
                      {app.reference_number} | Rule {app.rule_version_used} | Submitted{' '}
                      {app.submitted_at ? new Date(app.submitted_at).toLocaleString() : 'N/A'}
                    </Text>
                  </VStack>
                  <Button
                    label="Open workspace"
                    variant="primary"
                    href={`/officer/applications/${app.id}`}
                    as={Link}
                  />
                </HStack>
              </Card>
            );
          })}
        </VStack>
      )}
    </VStack>
  );
}
