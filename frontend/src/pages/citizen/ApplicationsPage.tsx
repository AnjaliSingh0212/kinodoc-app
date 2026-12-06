import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ApiError, apiRequest } from '../../api/client';
import {
  EmptyState,
  ErrorRetryCard,
  LoadingSkeleton,
} from '../../components/states/SystemStates';
import type { ApplicationSummary } from '../../types/api';

function statusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'Approved') return 'success';
  if (status === 'Rejected') return 'error';
  if (status === 'Action Required') return 'warning';
  if (status === 'Draft') return 'neutral';
  return 'info';
}

export function ApplicationsPage() {
  const { id: routeAppId } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [selected, setSelected] = useState<ApplicationSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [correctionDistrict, setCorrectionDistrict] = useState('');
  const [correctionNote, setCorrectionNote] = useState('');
  const [submittingCorrection, setSubmittingCorrection] = useState(false);

  async function loadApps() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ items: ApplicationSummary[] }>('/applications');
      setApps(res.items);
      const targetId = routeAppId || searchParams.get('selected');
      const targetRef = searchParams.get('ref');
      const match =
        res.items.find((a) => a.id === targetId || (targetRef && a.reference_number === targetRef)) ||
        res.items[0] ||
        null;
      setSelected(match);
      if (match) {
        setCorrectionDistrict(String(match.form_data?.district ?? ''));
      }
    } catch {
      setError('Could not load applications.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadApps();
  }, []);

  async function handleRespondCorrection() {
    if (!selected) return;
    setSubmittingCorrection(true);
    setError(null);
    try {
      const updated = await apiRequest<ApplicationSummary>(
        `/applications/${selected.id}/respond-correction`,
        {
          method: 'POST',
          body: JSON.stringify({
            form_data: correctionDistrict ? { district: correctionDistrict } : {},
            citizen_note: correctionNote || 'Updated details provided by citizen.',
          }),
        },
      );
      setApps((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setSelected(updated);
      setCorrectionNote('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit correction.');
    } finally {
      setSubmittingCorrection(false);
    }
  }

  if (loading) return <LoadingSkeleton rows={3} />;
  if (error && apps.length === 0) return <ErrorRetryCard message={error} onRetry={loadApps} />;

  return (
    <VStack gap={6}>
      <HStack justify="between" align="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="normal">
            My Applications
          </Heading>
          <Text color="secondary">
            Track submission status, timeline events, officer remarks, and correction requests.
          </Text>
        </VStack>
        <Button label="New application" variant="primary" href="/citizen/apply" as={Link} />
      </HStack>

      {error ? <Banner status="error" title={error} collapsible={false} /> : null}

      {apps.length === 0 ? (
        <EmptyState
          title="No applications yet"
          description="Check scheme eligibility first or start a prefilled application from your profile."
          action={<Button label="Explore schemes" variant="primary" href="/citizen/services" as={Link} />}
        />
      ) : (
        <div className="kinodoc-split-2">
          <VStack gap={3}>
            {apps.map((app) => (
              <Card
                key={app.id}
                padding={4}
                variant={selected?.id === app.id ? 'muted' : 'default'}
              >
                <VStack gap={2}>
                  <HStack justify="between" align="center" wrap="wrap" gap={2}>
                    <Text weight="semibold">{app.service_name}</Text>
                    <Badge label={app.status} variant={statusVariant(app.status)} />
                  </HStack>
                  <HStack justify="between" align="center" wrap="wrap" gap={2}>
                    <Text type="supporting" color="secondary" className="kinodoc-mono">
                      {app.reference_number}
                    </Text>
                    <Button
                      label={selected?.id === app.id ? 'Viewing' : 'Open details'}
                      size="sm"
                      variant={selected?.id === app.id ? 'primary' : 'secondary'}
                      onClick={() => {
                        setSelected(app);
                        setCorrectionDistrict(String(app.form_data?.district ?? ''));
                      }}
                    />
                  </HStack>
                </VStack>
              </Card>
            ))}
          </VStack>

          {selected ? (
            <Card padding={6}>
              <VStack gap={4}>
                <HStack justify="between" align="center" wrap="wrap" gap={2}>
                  <VStack gap={0.5}>
                    <Heading level={3}>{selected.service_name}</Heading>
                    <Text type="supporting" color="secondary" className="kinodoc-mono">
                      {selected.reference_number} | Rule {selected.rule_version_used}
                    </Text>
                  </VStack>
                  <Badge label={selected.status} variant={statusVariant(selected.status)} />
                </HStack>

                {selected.issued_document_id ? (
                  <Banner
                    status="success"
                    title="Official certificate deposited in your Digital Locker"
                    description={`Reference ${selected.reference_number} is verified and ready for 1-Tap Apply on downstream schemes.`}
                    collapsible={false}
                  >
                    <HStack gap={2} wrap="wrap">
                      <Button
                        label="View in Locker"
                        size="sm"
                        variant="secondary"
                        href="/citizen/vault"
                        as={Link}
                      />
                      <Button
                        label="Verify authenticity"
                        size="sm"
                        variant="ghost"
                        href={`/verify/${selected.reference_number}`}
                        as={Link}
                      />
                    </HStack>
                  </Banner>
                ) : null}

                {selected.decision_remarks ? (
                  <Banner
                    status={selected.status === 'Action Required' ? 'warning' : 'info'}
                    title="Officer remarks"
                    description={selected.decision_remarks}
                    collapsible={false}
                  />
                ) : null}

                {selected.status === 'Action Required' ? (
                  <Card padding={4} variant="muted">
                    <VStack gap={3}>
                      <Heading level={4}>Respond to Correction Request</Heading>
                      <TextInput
                        label="District"
                        value={correctionDistrict}
                        onChange={setCorrectionDistrict}
                      />
                      <TextArea
                        label="Response note to officer"
                        value={correctionNote}
                        onChange={setCorrectionNote}
                        rows={2}
                      />
                      <Button
                        label={submittingCorrection ? 'Resubmitting...' : 'Submit correction'}
                        variant="primary"
                        isLoading={submittingCorrection}
                        onClick={() => void handleRespondCorrection()}
                      />
                    </VStack>
                  </Card>
                ) : null}

                <Divider />

                <VStack gap={2}>
                  <Heading level={4}>Status Timeline</Heading>
                  {selected.history.map((h) => (
                    <HStack key={h.id} justify="between" align="start" wrap="wrap" gap={2}>
                      <VStack gap={0}>
                        <Text weight="medium">
                          {h.from_status ? `${h.from_status} -> ${h.to_status}` : h.to_status}
                        </Text>
                        {h.note ? (
                          <Text type="supporting" color="secondary">
                            {h.note}
                          </Text>
                        ) : null}
                      </VStack>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {new Date(h.created_at).toLocaleString()}
                      </Text>
                    </HStack>
                  ))}
                </VStack>

                <Divider />

                <VStack gap={2}>
                  <Heading level={4}>Attached Vault Documents</Heading>
                  {selected.attachments.length === 0 ? (
                    <Text color="secondary">No attachments linked yet.</Text>
                  ) : (
                    selected.attachments.map((att) => (
                      <HStack key={att.id} justify="between" align="center">
                        <Text>{att.document?.original_filename || att.document_id}</Text>
                        <Badge label={att.requirement_key} variant="neutral" />
                      </HStack>
                    ))
                  )}
                </VStack>
              </VStack>
            </Card>
          ) : null}
        </div>
      )}
    </VStack>
  );
}
