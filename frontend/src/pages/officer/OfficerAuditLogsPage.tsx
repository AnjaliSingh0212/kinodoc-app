import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ShieldCheck } from '@phosphor-icons/react';
import { apiRequest } from '../../api/client';
import { DataRow } from '../../components/ui/KinodocPrimitives';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type { AuditLogSummary } from '../../types/api';

export function OfficerAuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLogsSnapshot = useCallback(
    () => apiRequest<AuditLogSummary[]>('/officer/audit-logs?limit=50'),
    [],
  );

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLogs(await fetchLogsSnapshot());
    } catch {
      setError('Could not load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [fetchLogsSnapshot]);

  useEffect(() => {
    let active = true;
    void fetchLogsSnapshot()
      .then((res) => {
        if (active) setLogs(res);
      })
      .catch(() => {
        if (active) setError('Could not load audit logs.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchLogsSnapshot]);

  if (loading) return <LoadingSkeleton name="officer-audit" rows={4} />;
  if (error) return <ErrorRetryCard message={error} onRetry={handleRetry} />;

  return (
    <VStack data-boneyard="officer-audit" gap={5}>
      <VStack gap={1}>
        <Heading level={2} weight="medium">
          Audit Logs
        </Heading>
        <Text color="secondary">
          Immutable log of officer inspections, correction requests, and final credential approvals.
        </Text>
      </VStack>

      <div className="kd-surface-card">
        <HStack justify="between" align="center" padding={4}>
          <HStack gap={2} align="center">
            <ShieldCheck size={16} weight="light" color="var(--color-accent)" />
            <Text weight="semibold" style={{ fontSize: 15 }}>
              Recent Audit Entries ({logs.length})
            </Text>
          </HStack>
          <Text type="supporting" color="secondary">
            Latest 50 events
          </Text>
        </HStack>
        <Divider />

        <VStack gap={0}>
          {logs.map((entry) => (
            <DataRow
              key={entry.id}
              title={entry.action}
              subtitle={`${entry.resource_type}:${entry.resource_id.slice(0, 14)}`}
              trailing={
                <HStack gap={2} align="center" wrap="wrap">
                  <Badge label={entry.actor_role} variant="neutral" />
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {new Date(entry.created_at).toLocaleString()}
                  </Text>
                  {entry.resource_type === 'application' ? (
                    <Button
                      label="Open case"
                      size="sm"
                      variant="ghost"
                      href={`/officer/applications/${entry.resource_id}`}
                      as={Link}
                    />
                  ) : null}
                </HStack>
              }
            />
          ))}
        </VStack>
      </div>
    </VStack>
  );
}
