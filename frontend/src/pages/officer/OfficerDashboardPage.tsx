import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { apiRequest } from '../../api/client';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type { ApplicationSummary, OfficerDashboardStats } from '../../types/api';

export function OfficerDashboardPage() {
  const [stats, setStats] = useState<OfficerDashboardStats | null>(null);
  const [queue, setQueue] = useState<ApplicationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [s, q] = await Promise.all([
        apiRequest<OfficerDashboardStats>('/officer/dashboard'),
        apiRequest<{ items: ApplicationSummary[] }>('/officer/applications'),
      ]);
      setStats(s);
      setQueue(q.items);
    } catch {
      setError('Could not load officer workload dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  if (loading) return <LoadingSkeleton rows={3} />;
  if (error || !stats) return <ErrorRetryCard message={error || 'Unavailable'} onRetry={load} />;

  const metrics = [
    { label: 'Ready for Review', val: stats.ready_for_review },
    { label: 'Under Review', val: stats.under_review },
    { label: 'Action Required', val: stats.action_required },
    { label: 'Approved', val: stats.approved },
    { label: 'Rejected', val: stats.rejected },
  ];

  return (
    <VStack gap={6}>
      <HStack justify="between" align="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="normal">
            Officer Workload Dashboard
          </Heading>
          <Text color="secondary">
            Preliminary AI findings assist verification; authorized officers record final
            decisions.
          </Text>
        </VStack>
        <Button label="Open full queue" variant="primary" href="/officer/queue" as={Link} />
      </HStack>

      <Grid columns={{ minWidth: 180, max: 5 }} gap={4}>
        {metrics.map((m) => (
          <Card key={m.label} padding={5}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                {m.label}
              </Text>
              <Heading level={2} weight="normal">
                <Text hasTabularNumbers type="inherit">
                  {m.val}
                </Text>
              </Heading>
            </VStack>
          </Card>
        ))}
      </Grid>

      <Card padding={6}>
        <VStack gap={4}>
          <HStack justify="between" align="center">
            <Heading level={4}>Pending &amp; Active Applications</Heading>
            <Button label="View audit logs" size="sm" variant="ghost" href="/officer/audit-logs" as={Link} />
          </HStack>
          {queue.length === 0 ? (
            <Text color="secondary">No submitted applications in the queue.</Text>
          ) : (
            queue.slice(0, 8).map((app) => (
              <HStack key={app.id} justify="between" align="center" wrap="wrap" gap={3}>
                <VStack gap={0.5}>
                  <Text weight="semibold">{app.service_name}</Text>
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
                  <Button
                    label="Inspect"
                    size="sm"
                    variant="secondary"
                    href={`/officer/applications/${app.id}`}
                    as={Link}
                  />
                </HStack>
              </HStack>
            ))
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
