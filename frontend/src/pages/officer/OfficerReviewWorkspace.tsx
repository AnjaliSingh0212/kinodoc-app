import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { ArrowClockwise } from '@phosphor-icons/react';
import { ApiError, apiRequest, fetchAuthorizedBlobUrl } from '../../api/client';
import {
  ConfirmDialog,
  ErrorRetryCard,
  LoadingSkeleton,
} from '../../components/states/SystemStates';
import type { ApplicationAttachmentSummary, OfficerWorkspacePayload } from '../../types/api';

export function OfficerReviewWorkspace() {
  const { id } = useParams<{ id: string }>();
  const [workspace, setWorkspace] = useState<OfficerWorkspacePayload | null>(null);
  const [activeDoc, setActiveDoc] = useState<ApplicationAttachmentSummary | null>(null);
  const [docUrl, setDocUrl] = useState<string | null>(null);

  const [remarks, setRemarks] = useState('');
  const [pendingAction, setPendingAction] = useState<
    'Approved' | 'Rejected' | 'Correction' | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadWorkspace() {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const ws = await apiRequest<OfficerWorkspacePayload>(`/officer/applications/${id}`);
      setWorkspace(ws);
      if (ws.application.attachments.length > 0) {
        setActiveDoc(ws.application.attachments[0]);
      }
    } catch {
      setError('Could not load officer review workspace.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadWorkspace();
  }, [id]);

  useEffect(() => {
    let urlToRevoke: string | null = null;
    if (!id || !activeDoc) {
      setDocUrl(null);
      return;
    }
    void fetchAuthorizedBlobUrl(
      `/officer/applications/${id}/documents/${activeDoc.document_id}/file`,
    )
      .then((url) => {
        urlToRevoke = url;
        setDocUrl(url);
      })
      .catch(() => setDocUrl(null));
    return () => {
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    };
  }, [id, activeDoc?.document_id]);

  async function handleClaim() {
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/officer/applications/${id}/claim`, { method: 'POST' });
      await loadWorkspace();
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
      await loadWorkspace();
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
      await loadWorkspace();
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
      await loadWorkspace();
    } catch (err) {
      setPendingAction(null);
      setError(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error && !workspace) return <ErrorRetryCard message={error} onRetry={loadWorkspace} />;
  if (!workspace) return null;

  const { application: app, latest_eligibility: elig, workflow_events: wfEvents } = workspace;
  const ai = app.ai_findings;
  const isTerminal = app.status === 'Approved' || app.status === 'Rejected';

  return (
    <VStack gap={5}>
      <HStack justify="between" align="center" wrap="wrap" gap={3}>
        <VStack gap={0.5}>
          <HStack gap={2} align="center">
            <Button label="Back to queue" size="sm" variant="ghost" href="/officer/queue" as={Link} />
            <Badge label={app.status} variant="info" />
            {ai?.fast_track_eligible ? <Badge label="Green-Lane" variant="success" /> : null}
            {app.issued_document_id ? (
              <Button
                label="Public Verify Link"
                size="sm"
                variant="secondary"
                href={`/verify/${app.reference_number}`}
                as={Link}
              />
            ) : null}
          </HStack>
          <Heading level={2} weight="normal">
            {app.service_name}
          </Heading>
          <Text type="supporting" color="secondary" className="kinodoc-mono">
            {app.reference_number} | Rule {app.rule_version_used}
          </Text>
        </VStack>
        {app.status === 'Ready for Review' ? (
          <Button
            label="Claim for review"
            variant="primary"
            isLoading={busy}
            onClick={() => void handleClaim()}
          />
        ) : null}
      </HStack>

      {error ? <Banner status="error" title={error} collapsible={false} /> : null}

      <div className="kinodoc-split-3">
        {/* Pane 1: Original Document Inspector */}
        <Card padding={5}>
          <VStack gap={4}>
            <Heading level={4}>1. Original Document</Heading>
            <HStack gap={2} wrap="wrap">
              {app.attachments.map((att) => (
                <Button
                  key={att.id}
                  label={
                    att.document?.verified_by_application_id
                      ? `${att.requirement_key} ✓`
                      : att.requirement_key
                  }
                  size="sm"
                  variant={activeDoc?.id === att.id ? 'primary' : 'secondary'}
                  onClick={() => setActiveDoc(att)}
                />
              ))}
            </HStack>

            {activeDoc ? (
              <VStack gap={3}>
                <HStack gap={2} align="center" wrap="wrap">
                  <Text weight="semibold">
                    {activeDoc.document?.custom_label ||
                      activeDoc.document?.document_subtype ||
                      activeDoc.document?.original_filename}
                  </Text>
                  {activeDoc.document?.verified_by_application_id ? (
                    <Badge label="Previously Officer-Verified" variant="success" />
                  ) : null}
                </HStack>
                <Text type="supporting" color="secondary" className="kinodoc-mono">
                  SHA-256: {activeDoc.document?.sha256_hash.slice(0, 24)}...
                </Text>
                {docUrl ? (
                  activeDoc.document?.mime_type === 'application/pdf' ? (
                    <iframe
                      title={activeDoc.document.original_filename}
                      src={docUrl}
                      style={{
                        width: '100%',
                        height: 320,
                        border: '1px solid var(--color-border)',
                        borderRadius: 12,
                      }}
                    />
                  ) : (
                    <img
                      src={docUrl}
                      alt={activeDoc.document?.original_filename || 'Attachment'}
                      style={{
                        maxWidth: '100%',
                        maxHeight: 320,
                        objectFit: 'contain',
                        borderRadius: 12,
                        border: '1px solid var(--color-border)',
                      }}
                    />
                  )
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
        </Card>

        {/* Pane 2: Provenance-separated Citizen vs AI Extracted Fields */}
        <Card padding={5}>
          <VStack gap={4}>
            <Heading level={4}>2. Evidence &amp; Provenance</Heading>

            <VStack gap={2}>
              <HStack gap={2} align="center" wrap="wrap">
                <Badge label="Citizen-Entered Form Data" variant="neutral" />
                {workspace.citizen_profile?.verified_facts_json &&
                Object.keys(workspace.citizen_profile.verified_facts_json as Record<string, unknown>)
                  .length > 0 ? (
                  <Badge label="Verified Facts Reused" variant="success" />
                ) : null}
              </HStack>
              {Object.entries(app.form_data || {}).map(([k, v]) => (
                <HStack key={k} justify="between" align="center" gap={2}>
                  <Text type="supporting" color="secondary">
                    {k}
                  </Text>
                  <Text weight="medium">{String(v)}</Text>
                </HStack>
              ))}
            </VStack>

            <Divider />

            <VStack gap={2}>
              <Badge label="AI-Extracted Standardized Fields" variant="info" />
              {activeDoc?.document?.extraction?.normalized_data &&
              Object.keys(activeDoc.document.extraction.normalized_data).length > 0 ? (
                Object.entries(activeDoc.document.extraction.normalized_data).map(([k, v]) => (
                  <HStack key={k} justify="between" align="center" gap={2}>
                    <Text type="supporting" color="secondary">
                      {k}
                    </Text>
                    <Text weight="medium">{v != null ? String(v) : 'Null'}</Text>
                  </HStack>
                ))
              ) : (
                <Text type="supporting" color="secondary">
                  No AI-standardized fields stored for this attachment.
                </Text>
              )}
            </VStack>

            <Divider />

            <VStack gap={2}>
              <HStack justify="between" align="center">
                <Text weight="semibold">n8n Workflow Events</Text>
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
                wfEvents.map((ev) => (
                  <HStack key={ev.id} justify="between" align="center">
                    <Text type="supporting">{ev.event_type}</Text>
                    <Badge
                      label={ev.status}
                      variant={ev.status === 'DELIVERED' ? 'success' : 'warning'}
                    />
                  </HStack>
                ))
              )}
            </VStack>
          </VStack>
        </Card>

        {/* Pane 3: Deterministic Rules, AI Co-Pilot & Officer Decision Center */}
        <VStack gap={4}>
          <Card padding={5}>
            <VStack gap={3}>
              <HStack justify="between" align="center">
                <Badge label="Deterministic Rule Result" variant="neutral" />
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
                elig.rule_breakdown.map((r) => (
                  <HStack key={r.id} justify="between" align="center" gap={2}>
                    <Text type="supporting">{r.label}</Text>
                    <Badge
                      label={r.status}
                      variant={
                        r.status === 'PASS' ? 'success' : r.status === 'FAIL' ? 'error' : 'warning'
                      }
                    />
                  </HStack>
                ))
              ) : (
                <Text type="supporting" color="secondary">
                  No deterministic snapshot recorded.
                </Text>
              )}
            </VStack>
          </Card>

          <Card padding={5}>
            <VStack gap={3}>
              <HStack justify="between" align="center">
                <Badge label="AI Findings (Preliminary)" variant="info" />
                <Button
                  label="Refresh"
                  size="sm"
                  variant="ghost"
                  icon={<ArrowClockwise size={14} />}
                  onClick={() => void handleRefreshCopilot()}
                />
              </HStack>
              {ai ? (
                <>
                  <Text weight="medium">Risk: {ai.risk_level}</Text>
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
          </Card>

          <Card padding={5}>
            <VStack gap={3}>
              <Heading level={4}>Officer Decision Center</Heading>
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
          </Card>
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
