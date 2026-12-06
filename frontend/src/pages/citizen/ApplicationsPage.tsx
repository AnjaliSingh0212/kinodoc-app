import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  ArrowSquareOut,
  Certificate,
  CheckCircle,
  FileText,
  FolderOpen,
  WarningCircle,
} from '@phosphor-icons/react';
import { ApiError, apiRequest } from '../../api/client';
import { BezelFrame, DataRow, PillCtaButton } from '../../components/ui/KinodocPrimitives';
import {
  EmptyState,
  ErrorRetryCard,
  LoadingSkeleton,
} from '../../components/states/SystemStates';
import type { ApplicationSummary } from '../../types/api';
import { cleanSchemeTitle, formatDocKey } from '../../utils/formatters';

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

  const querySelected = searchParams.get('selected');
  const queryRef = searchParams.get('ref');

  const fetchAppsSnapshot = useCallback(async () => {
    const res = await apiRequest<{ items: ApplicationSummary[] }>('/applications');
    const targetId = routeAppId || querySelected;
    const match =
      res.items.find((a) => a.id === targetId || (queryRef && a.reference_number === queryRef)) ||
      res.items[0] ||
      null;
    return { items: res.items, match };
  }, [queryRef, querySelected, routeAppId]);

  const applyAppsSnapshot = useCallback(
    (snap: { items: ApplicationSummary[]; match: ApplicationSummary | null }) => {
      setApps(snap.items);
      setSelected(snap.match);
      if (snap.match) {
        setCorrectionDistrict(String(snap.match.form_data?.district ?? ''));
      }
    },
    [],
  );

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      applyAppsSnapshot(await fetchAppsSnapshot());
    } catch {
      setError('Could not load applications.');
    } finally {
      setLoading(false);
    }
  }, [applyAppsSnapshot, fetchAppsSnapshot]);

  useEffect(() => {
    let active = true;
    void fetchAppsSnapshot()
      .then((snap) => {
        if (active) applyAppsSnapshot(snap);
      })
      .catch(() => {
        if (active) setError('Could not load applications.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyAppsSnapshot, fetchAppsSnapshot]);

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

  if (loading) return <LoadingSkeleton name="applications-list" rows={3} />;
  if (error && apps.length === 0) return <ErrorRetryCard message={error} onRetry={handleRetry} />;

  return (
    <VStack data-boneyard="applications-list" gap={5}>
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="medium">
            My Applications
          </Heading>
          <Text color="secondary">
            Track live review milestones, issued certificates, and officer correction requests.
          </Text>
        </VStack>
        <PillCtaButton label="New Application" to="/citizen/apply" variant="accent" />
      </HStack>

      {error ? <Banner status="error" title={error} collapsible={false} /> : null}

      {apps.length === 0 ? (
        <EmptyState
          title="No applications yet"
          description="Check scheme eligibility first or start a prefilled 1-tap application from your Locker."
          action={<PillCtaButton label="Explore Schemes" to="/citizen/services" variant="accent" />}
        />
      ) : (
        <div className="kinodoc-split-2">
          {/* Left: Hairline Applications List */}
          <div className="kd-surface-card">
            <HStack justify="between" align="center" padding={4}>
              <Text weight="semibold" style={{ fontSize: 15 }}>
                Submitted &amp; Drafts ({apps.length})
              </Text>
              <Text type="supporting" color="secondary">
                Select row to track
              </Text>
            </HStack>
            <Divider />
            <VStack gap={0}>
              {apps.map((app) => {
                const isApproved = app.status === 'Approved';
                const isActionNeeded = app.status === 'Action Required';
                return (
                  <DataRow
                    key={app.id}
                    isSelected={selected?.id === app.id}
                    onClick={() => {
                      setSelected(app);
                      setCorrectionDistrict(String(app.form_data?.district ?? ''));
                    }}
                    leading={
                      <span
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          backgroundColor: isApproved
                            ? 'var(--kd-tile-mint)'
                            : isActionNeeded
                              ? 'var(--kd-tile-amber)'
                              : 'var(--kd-tile-blue)',
                          color: isApproved
                            ? 'var(--color-text-success)'
                            : isActionNeeded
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
                        ) : isActionNeeded ? (
                          <WarningCircle size={17} weight="light" />
                        ) : (
                          <FileText size={17} weight="light" />
                        )}
                      </span>
                    }
                    title={cleanSchemeTitle(app.service_name)}
                    subtitle={app.reference_number}
                    trailing={<Badge label={app.status} variant={statusVariant(app.status)} />}
                  />
                );
              })}
            </VStack>
          </div>

          {/* Right: Certificate Spotlight + Connected UPI Timeline */}
          {selected ? (
            <div className="kd-surface-card">
              <VStack gap={5} padding={5}>
                <HStack justify="between" align="start" wrap="wrap" gap={2}>
                  <VStack gap={0}>
                    <Heading level={3} weight="medium">
                      {cleanSchemeTitle(selected.service_name)}
                    </Heading>
                    <Text type="supporting" color="secondary" className="kinodoc-mono" hasTabularNumbers>
                      {selected.reference_number} · Rule {selected.rule_version_used}
                    </Text>
                  </VStack>
                  <Badge label={selected.status} variant={statusVariant(selected.status)} />
                </HStack>

                {/* Emerald Issued Certificate Card */}
                {selected.issued_document_id ? (
                  <div className="kd-cert-card">
                    <VStack gap={3}>
                      <HStack gap={2} align="center">
                        <span
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 10,
                            backgroundColor: '#ffffff',
                            border: '1px solid var(--kd-tile-mint-border)',
                            color: 'var(--color-text-success)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Certificate size={18} weight="light" />
                        </span>
                        <VStack gap={0}>
                          <Text weight="semibold" style={{ color: 'var(--color-text-success)' }}>
                            Official Certificate Deposited in Locker
                          </Text>
                          <Text type="supporting" color="secondary">
                            Verified under {selected.reference_number} for downstream 1-Tap Apply reuse.
                          </Text>
                        </VStack>
                      </HStack>

                      <HStack gap={2} wrap="wrap">
                        <Button
                          label="View in Locker"
                          size="sm"
                          variant="secondary"
                          icon={<FolderOpen size={14} weight="light" />}
                          href="/citizen/vault"
                          as={Link}
                        />
                        <Button
                          label="Verify Public Seal"
                          size="sm"
                          variant="ghost"
                          icon={<ArrowSquareOut size={14} weight="light" />}
                          href={`/verify/${selected.reference_number}`}
                          as={Link}
                        />
                      </HStack>
                    </VStack>
                  </div>
                ) : null}

                {selected.decision_remarks ? (
                  <Banner
                    status={selected.status === 'Action Required' ? 'warning' : 'info'}
                    title="Officer remarks"
                    description={cleanSchemeTitle(selected.decision_remarks)}
                    collapsible={false}
                  />
                ) : null}

                {selected.status === 'Action Required' ? (
                  <BezelFrame>
                    <VStack gap={3} padding={4}>
                      <Text weight="semibold" style={{ fontSize: 15 }}>
                        Respond to Correction Request
                      </Text>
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
                      <HStack justify="end">
                        <PillCtaButton
                          label={submittingCorrection ? 'Resubmitting...' : 'Submit Correction'}
                          variant="accent"
                          isDisabled={submittingCorrection}
                          onClick={() => void handleRespondCorrection()}
                        />
                      </HStack>
                    </VStack>
                  </BezelFrame>
                ) : null}

                <Divider />

                {/* UPI-Style Connected Milestone Timeline */}
                <VStack gap={3}>
                  <Text weight="semibold" style={{ fontSize: 15 }}>
                    Application Milestones
                  </Text>
                  <div className="kd-timeline">
                    {selected.history.map((h) => {
                      const dotCls =
                        h.to_status === 'Approved'
                          ? 'kd-timeline-dot kd-timeline-dot--done'
                          : h.to_status === 'Action Required' || h.to_status === 'Rejected'
                            ? 'kd-timeline-dot kd-timeline-dot--warn'
                            : 'kd-timeline-dot';
                      return (
                        <div key={h.id} className="kd-timeline-step">
                          <span className={dotCls} aria-hidden="true" />
                          <VStack gap={0} style={{ flex: '1 1 auto' }}>
                            <Text weight="medium">
                              {h.from_status ? `${h.from_status} -> ${h.to_status}` : h.to_status}
                            </Text>
                            {h.note ? (
                              <Text type="supporting" color="secondary">
                                {cleanSchemeTitle(h.note)}
                              </Text>
                            ) : null}
                          </VStack>
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {new Date(h.created_at).toLocaleString()}
                          </Text>
                        </div>
                      );
                    })}
                  </div>
                </VStack>

                <Divider />

                {/* Attached Locker Documents */}
                <VStack gap={2}>
                  <Text weight="semibold" style={{ fontSize: 15 }}>
                    Attached Proofs ({selected.attachments.length})
                  </Text>
                  {selected.attachments.length === 0 ? (
                    <Text color="secondary">No attachments linked yet.</Text>
                  ) : (
                    <div
                      style={{
                        borderRadius: 12,
                        border: '1px solid var(--color-border)',
                        overflow: 'hidden',
                      }}
                    >
                      {selected.attachments.map((att) => (
                        <DataRow
                          key={att.id}
                          title={att.document?.original_filename || att.document_id}
                          trailing={
                            <Badge label={formatDocKey(att.requirement_key)} variant="neutral" />
                          }
                        />
                      ))}
                    </div>
                  )}
                </VStack>
              </VStack>
            </div>
          ) : null}
        </div>
      )}
    </VStack>
  );
}
