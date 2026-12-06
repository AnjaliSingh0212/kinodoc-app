import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { apiRequest } from '../../api/client';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type { AuditLogSummary } from '../../types/api';

export function OfficerAuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadLogs() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AuditLogSummary[]>('/officer/audit-logs?limit=50');
      setLogs(res);
    } catch {
      setError('Could not load audit logs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLogs();
  }, []);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorRetryCard message={error} onRetry={loadLogs} />;

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={2} weight="normal">
          Audit Logs
        </Heading>
        <Text color="secondary">
          Traceable record of officer inspections, correction requests, and formal decisions.
        </Text>
      </VStack>

      <Card padding={6}>
        <VStack gap={3}>
          {logs.map((entry) => (
            <HStack key={entry.id} justify="between" align="center" wrap="wrap" gap={2}>
              <HStack gap={2} align="center" wrap="wrap">
                <Badge label={entry.actor_role} variant="neutral" />
                <Text weight="semibold">{entry.action}</Text>
                <Text type="supporting" color="secondary" className="kinodoc-mono">
                  {entry.resource_type}:{entry.resource_id.slice(0, 12)}
                </Text>
              </HStack>
              <HStack gap={2} align="center" wrap="wrap">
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
            </HStack>
          ))}
        </VStack>
      </Card>
    </VStack>
  );
}
