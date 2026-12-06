import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowSquareOut,
  CheckCircle,
  ShieldCheck,
  Sparkle,
  WarningCircle,
  XCircle,
} from '@phosphor-icons/react';
import { ApiError, apiRequest, fetchAuthorizedBlobUrl } from '../../api/client';
import { BezelFrame, DataRow, PillCtaButton } from '../../components/ui/KinodocPrimitives';
import {
  ConfirmDialog,
  ErrorRetryCard,
  LoadingSkeleton,
} from '../../components/states/SystemStates';
import type { ApplicationAttachmentSummary, OfficerWorkspacePayload } from '../../types/api';
import {
  cleanSchemeTitle,
  formatDocKey,
  formatFieldLabel,
  formatRuleLabel,
} from '../../utils/formatters';

export function OfficerReviewWorkspace() {
  const { id } = useParams<{ id: string }>();
  const [workspace, setWorkspace] = useState<OfficerWorkspacePayload | null>(null);
  const [activeDoc, setActiveDoc] = useState<ApplicationAttachmentSummary | null>(null);
  const [docBlobEntry, setDocBlobEntry] = useState<{ key: string; url: string } | null>(null);

  const [remarks, setRemarks] = useState('');
  const [pendingAction, setPendingAction] = useState<
    'Approved' | 'Rejected' | 'Correction' | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchWorkspaceSnapshot = useCallback(async (appId: string) => {
    return apiRequest<OfficerWorkspacePayload>(`/officer/applications/${appId}`);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const ws = await fetchWorkspaceSnapshot(id);
      setWorkspace(ws);
      if (ws.application.attachments.length > 0) {
        setActiveDoc(ws.application.attachments[0]);
      }
    } catch {
      setError('Could not load officer review workspace.');
    } finally {
      setLoading(false);
    }
  }, [fetchWorkspaceSnapshot, id]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void fetchWorkspaceSnapshot(id)
      .then((ws) => {
        if (!active) return;
        setWorkspace(ws);
        if (ws.application.attachments.length > 0) {
          setActiveDoc(ws.application.attachments[0]);
        }
      })
      .catch(() => {
        if (active) setError('Could not load officer review workspace.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchWorkspaceSnapshot, id]);

  const activeDocId = activeDoc?.document_id ?? null;
  const blobKey = id && activeDocId ? `${id}:${activeDocId}` : null;

  useEffect(() => {
    let urlToRevoke: string | null = null;
    let cancelled = false;
    if (!id || !activeDocId || !blobKey) return;

    void fetchAuthorizedBlobUrl(`/officer/applications/${id}/documents/${activeDocId}/file`)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        urlToRevoke = url;
        setDocBlobEntry({ key: blobKey, url });
      })
      .catch(() => {
        if (!cancelled) {
          setDocBlobEntry((prev) => (prev?.key === blobKey ? null : prev));
        }
      });

    return () => {
      cancelled = true;
      if (urlToRevoke) {
        const toRevoke = urlToRevoke;
        window.setTimeout(() => URL.revokeObjectURL(toRevoke), 1000);
      }
    };
  }, [activeDocId, blobKey, id]);

  const docUrl = docBlobEntry && blobKey && docBlobEntry.key === blobKey ? docBlobEntry.url : null;

  async function handleClaim() {
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/officer/applications/${id}/claim`, { method: 'POST' });
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not claim application.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshCopilot() {
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/officer/applications/${id}/copilot`, { method: 'POST' });
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not refresh AI findings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryWorkflows() {
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/officer/workflows/retry-failed', { method: 'POST' });
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Workflow retry failed.');
    } finally {
      setBusy(false);
    }
  }

  async function executeDecision() {
    if (!id || !pendingAction) return;
    setBusy(true);
    setError(null);
    try {
      if (pendingAction === 'Correction') {
        await apiRequest(`/officer/applications/${id}/request-correction`, {
          method: 'POST',
          body: JSON.stringify({ remarks }),
        });
      } else {
        await apiRequest(`/officer/applications/${id}/decision`, {
          method: 'POST',
          body: JSON.stringify({ decision: pendingAction, remarks }),
        });
      }
      setPendingAction(null);
      setRemarks('');
      await refreshWorkspace();
    } catch (err) {
      setPendingAction(null);
      setError(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingSkeleton name="officer-workspace" rows={4} />;
  if (error && !workspace) return <ErrorRetryCard message={error} onRetry={refreshWorkspace} />;
  if (!workspace) return null;

  const { application: app, latest_eligibility: elig, workflow_events: wfEvents } = workspace;
  const ai = app.ai_findings;
  const isTerminal = app.status === 'Approved' || app.status === 'Rejected';
  const formEntries = Object.entries(app.form_data || {});
  const ocrEntries = activeDoc?.document?.extraction?.normalized_data
    ? Object.entries(activeDoc.document.extraction.normalized_data)
    : [];
  const verifiedReusedCount =
    workspace.citizen_profile?.verified_facts_json &&
    typeof workspace.citizen_profile.verified_facts_json === 'object'
      ? Object.keys(workspace.citizen_profile.verified_facts_json as Record<string, unknown>).length
      : 0;

  return (
    <VStack data-boneyard="officer-workspace" gap={5}>
      <HStack justify="between" align="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <HStack gap={2} align="center" wrap="wrap">
            <Button
              label="Back to queue"
              size="sm"
              variant="ghost"
              icon={<ArrowLeft size={14} weight="light" />}
              href="/officer/queue"
              as={Link}
            />
            <Badge label={app.status} variant={app.status === 'Approved' ? 'success' : 'info'} />
            {ai?.fast_track_eligible ? <Badge label="Green-Lane" variant="success" /> : null}
            {app.issued_document_id ? (
              <Button
                label="Public Verify Seal"
                size="sm"
                variant="secondary"
                icon={<ArrowSquareOut size={14} weight="light" />}
                href={`/verify/${app.reference_number}`}
                as={Link}
              />
            ) : null}
          </HStack>
          <Heading level={2} weight="medium">
            {cleanSchemeTitle(app.service_name)}
          </Heading>
          <Text type="supporting" color="secondary" className="kinodoc-mono" hasTabularNumbers>
            {app.reference_number} · Rule {app.rule_version_used}
          </Text>
        </VStack>

        {app.status === 'Ready for Review' ? (
          <PillCtaButton
            label={busy ? 'Claiming...' : 'Claim for Review'}
            variant="accent"
            isDisabled={busy}
            onClick={() => void handleClaim()}
          />
        ) : null}
      </HStack>

      {error ? <Banner status="error" title={error} collapsible={false} /> : null}

      <div className="kinodoc-split-3">
        {/* Pane 1: Double-Bezel Document Inspector */}
        <BezelFrame>
          <VStack gap={4} padding={5}>
            <Text weight="semibold" style={{ fontSize: 15 }}>
              1. Original Evidence
            </Text>

            <div className="kd-filter-pills">
              {app.attachments.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  className={`kd-pill-chip ${activeDoc?.id === att.id ? 'kd-pill-chip--active' : ''}`}
                  onClick={() => setActiveDoc(att)}
                >
                  <span>{formatDocKey(att.requirement_key)}</span>
                  {att.document?.verified_by_application_id ? (
                    <ShieldCheck size={13} weight="fill" />
                  ) : null}
                </button>
              ))}
            </div>

            {activeDoc ? (
              <VStack gap={3}>
                <HStack gap={2} align="center" wrap="wrap">
                  <Text weight="semibold">
                    {activeDoc.document?.custom_label ||
                      activeDoc.document?.document_subtype ||
                      activeDoc.document?.original_filename}
                  </Text>
                  {activeDoc.document?.verified_by_application_id ? (
                    <Badge label="Officer-Verified" variant="success" />
                  ) : null}
                </HStack>
                <Text type="supporting" color="secondary" className="kinodoc-mono">
                  Ref seal: {activeDoc.document?.sha256_hash.slice(0, 14)}
                </Text>

                {docUrl ? (
                  <div className="kd-preview-tray">
                    {activeDoc.document?.mime_type === 'application/pdf' ? (
                      <iframe
                        key={activeDoc.document_id}
                        title={activeDoc.document.original_filename}
                        src={docUrl}
                        style={{
                          width: '100%',
                          height: 310,
                          border: '1px solid var(--color-border)',
                          borderRadius: 10,
                          backgroundColor: '#ffffff',
                        }}
                      />
                    ) : (
                      <img
                        key={activeDoc.document_id}
                        src={docUrl}
                        alt={activeDoc.document?.original_filename || 'Attachment'}
                        style={{
                          display: 'block',
                          marginInline: 'auto',
                          maxWidth: '100%',
                          maxHeight: 310,
                          objectFit: 'contain',
                          borderRadius: 10,
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <Text color="secondary">Loading preview...</Text>
                )}

                {activeDoc.document?.extraction?.anomalies &&
                activeDoc.document.extraction.anomalies.length > 0 ? (
                  <Banner
                    status="warning"
                    title="Extraction warnings"
                    description={activeDoc.document.extraction.anomalies.join(' ')}
                    collapsible={false}
                  />
                ) : null}
              </VStack>
            ) : (
              <Text color="secondary">No documents attached.</Text>
            )}
          </VStack>
        </BezelFrame>

        {/* Pane 2: Provenance-Separated Comparison Table */}
        <div className="kd-surface-card">
          <VStack gap={4} padding={5}>
            <HStack justify="between" align="center" wrap="wrap" gap={2}>
              <Text weight="semibold" style={{ fontSize: 15 }}>
                2. Evidence &amp; Provenance
              </Text>
              {verifiedReusedCount > 0 ? (
                <Badge label={`${verifiedReusedCount} Verified Reused`} variant="success" />
              ) : null}
            </HStack>

            <VStack gap={2}>
              <Text type="supporting" color="secondary" weight="semibold">
                CITIZEN-ENTERED APPLICATION DATA
              </Text>
              <div
                style={{
                  borderRadius: 12,
                  border: '1px solid var(--color-border)',
                  overflow: 'hidden',
                }}
              >
                {formEntries.map(([k, v]) => (
                  <DataRow
                    key={k}
                    title={formatFieldLabel(k)}
                    trailing={<Text weight="medium">{String(v)}</Text>}
                  />
                ))}
              </div>
            </VStack>

            <VStack gap={2}>
              <Text type="supporting" color="secondary" weight="semibold">
                AI-EXTRACTED SCAN FIELDS
              </Text>
              {ocrEntries.length > 0 ? (
                <div
                  style={{
                    borderRadius: 12,
                    border: '1px solid var(--color-border)',
                    backgroundColor: '#f8fafc',
                    overflow: 'hidden',
                  }}
                >
                  {ocrEntries.map(([k, v]) => (
                    <DataRow
                      key={k}
                      title={formatFieldLabel(k)}
                      trailing={
                        <Text weight="medium">
                          {v != null
                            ? k === 'document_type'
                              ? formatDocKey(String(v))
                              : String(v)
                            : 'Null'}
                        </Text>
                      }
                    />
                  ))}
                </div>
              ) : (
                <Text type="supporting" color="secondary">
                  No AI-standardized fields stored for this attachment.
                </Text>
              )}
            </VStack>

            <Divider />

            <VStack gap={2}>
              <HStack justify="between" align="center">
                <Text weight="semibold" style={{ fontSize: 14 }}>
                  Workflow Dispatch Events
                </Text>
                {wfEvents.some((e) => e.status === 'FAILED') ? (
                  <Button
                    label="Retry failed"
                    size="sm"
                    variant="secondary"
                    isDisabled={busy}
                    onClick={() => void handleRetryWorkflows()}
                  />
                ) : null}
              </HStack>
              {wfEvents.length === 0 ? (
                <Text type="supporting" color="secondary">
                  No workflow events emitted yet.
                </Text>
              ) : (
                <div
                  style={{
                    borderRadius: 12,
                    border: '1px solid var(--color-border)',
                    overflow: 'hidden',
                  }}
                >
                  {wfEvents.map((ev) => (
                    <DataRow
                      key={ev.id}
                      title={ev.event_type}
                      trailing={
                        <Badge
                          label={ev.status}
                          variant={ev.status === 'DELIVERED' ? 'success' : 'warning'}
                        />
                      }
                    />
                  ))}
                </div>
              )}
            </VStack>
          </VStack>
        </div>

        {/* Pane 3: Rule Snapshot, AI Co-Pilot & Officer Decision Center */}
        <VStack gap={4}>
          <div className="kd-surface-card">
            <VStack gap={3} padding={5}>
              <HStack justify="between" align="center">
                <Text weight="semibold" style={{ fontSize: 15 }}>
                  3A. Official Eligibility Check
                </Text>
                {elig ? (
                  <Badge
                    label={elig.outcome}
                    variant={
                      elig.outcome === 'Eligible'
                        ? 'success'
                        : elig.outcome === 'Not Eligible'
                          ? 'error'
                          : 'warning'
                    }
                  />
                ) : null}
              </HStack>
              {elig ? (
                <div
                  style={{
                    borderRadius: 12,
                    border: '1px solid var(--color-border)',
                    overflow: 'hidden',
                  }}
                >
                  {elig.rule_breakdown.map((r) => (
                    <DataRow
                      key={r.id}
                      leading={
                        r.status === 'PASS' ? (
                          <CheckCircle size={16} weight="fill" color="var(--color-text-success)" />
                        ) : r.status === 'FAIL' ? (
                          <XCircle size={16} weight="fill" color="var(--kd-alert-dot)" />
                        ) : (
                          <WarningCircle size={16} weight="fill" color="var(--kd-amber-ink)" />
                        )
                      }
                      title={formatRuleLabel(r.label)}
                      trailing={
                        <Badge
                          label={r.status}
                          variant={
                            r.status === 'PASS' ? 'success' : r.status === 'FAIL' ? 'error' : 'warning'
                          }
                        />
                      }
                    />
                  ))}
                </div>
              ) : (
                <Text type="supporting" color="secondary">
                  No rule snapshot recorded yet.
                </Text>
              )}
            </VStack>
          </div>

          <BezelFrame>
            <VStack gap={3} padding={5}>
              <HStack justify="between" align="center" gap={2}>
                <HStack gap={2} align="center">
                  <Sparkle size={16} weight="light" color="var(--color-accent)" />
                  <Text weight="semibold" style={{ fontSize: 15 }}>
                    3B. AI Co-Pilot Findings
                  </Text>
                </HStack>
                <Button
                  label="Refresh"
                  size="sm"
                  variant="ghost"
                  icon={<ArrowClockwise size={14} weight="light" />}
                  onClick={() => void handleRefreshCopilot()}
                />
              </HStack>

              {ai ? (
                <>
                  <HStack gap={2} align="center">
                    <Badge
                      label={`Risk: ${ai.risk_level}`}
                      variant={
                        ai.risk_level === 'HIGH'
                          ? 'error'
                          : ai.risk_level === 'MEDIUM'
                            ? 'warning'
                            : 'success'
                      }
                    />
                    {ai.fast_track_eligible ? (
                      <Badge label="Green-Lane Candidate" variant="success" />
                    ) : null}
                  </HStack>
                  <Text color="secondary">{ai.executive_summary}</Text>
                  {ai.discrepancies.length > 0 ? (
                    <Banner
                      status="warning"
                      title="Flagged discrepancies"
                      description={ai.discrepancies.join(' ')}
                      collapsible={false}
                    />
                  ) : null}
                  <Text type="supporting" color="secondary">
                    {ai.notice}
                  </Text>
                </>
              ) : (
                <Text color="secondary">No AI co-pilot findings generated yet.</Text>
              )}
            </VStack>
          </BezelFrame>

          <BezelFrame>
            <VStack gap={3} padding={5}>
              <Text weight="semibold" style={{ fontSize: 15 }}>
                3C. Officer Decision Center
              </Text>
              {isTerminal ? (
                <Banner
                  status={app.status === 'Approved' ? 'success' : 'error'}
                  title={`Final Decision Recorded: ${app.status}`}
                  description={app.decision_remarks || ''}
                  collapsible={false}
                />
              ) : (
                <>
                  <TextArea
                    label="Officer remarks (required for correction or rejection)"
                    value={remarks}
                    onChange={setRemarks}
                    rows={3}
                  />
                  <HStack gap={2} wrap="wrap">
                    <Button
                      label="Approve"
                      variant="primary"
                      isDisabled={busy}
                      onClick={() => setPendingAction('Approved')}
                    />
                    <Button
                      label="Request correction"
                      variant="secondary"
                      isDisabled={busy || remarks.trim().length < 5}
                      onClick={() => setPendingAction('Correction')}
                    />
                    <Button
                      label="Reject"
                      variant="destructive"
                      isDisabled={busy || remarks.trim().length < 5}
                      onClick={() => setPendingAction('Rejected')}
                    />
                  </HStack>
                </>
              )}
            </VStack>
          </BezelFrame>
        </VStack>
      </div>

      <ConfirmDialog
        isOpen={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        title={
          pendingAction === 'Correction'
            ? 'Send correction request to citizen?'
            : `Record final decision: ${pendingAction}?`
        }
        description={
          pendingAction === 'Correction'
            ? 'This moves the application to Action Required and notifies the citizen.'
            : 'Officer decisions are recorded permanently in the audit log.'
        }
        actionLabel={pendingAction === 'Correction' ? 'Send request' : `Confirm ${pendingAction}`}
        isDestructive={pendingAction === 'Rejected'}
        isLoading={busy}
        onConfirm={executeDecision}
      />
    </VStack>
  );
}
