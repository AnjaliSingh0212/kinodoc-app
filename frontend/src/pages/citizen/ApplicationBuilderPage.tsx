import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { CheckCircle, Eye, UploadSimple } from '@phosphor-icons/react';
import { ApiError, apiRequest } from '../../api/client';
import { DocumentPreviewDrawer } from '../../components/DocumentPreviewDrawer';
import { BezelFrame, PillCtaButton } from '../../components/ui/KinodocPrimitives';
import {
  ConfirmDialog,
  ErrorRetryCard,
  LoadingSkeleton,
} from '../../components/states/SystemStates';
import type {
  ApplicationSummary,
  DocumentSummary,
  ServiceReadinessItem,
  ServiceSummary,
} from '../../types/api';
import {
  cleanSchemeTitle,
  formatDocKey,
  formatFieldLabel,
  formatRuleLabel,
} from '../../utils/formatters';

function buildPrefilledState(r: ServiceReadinessItem): {
  fields: Record<string, string>;
  attachments: Record<string, string>;
} {
  const fields: Record<string, string> = {};
  for (const fieldKey of r.service.active_rule?.required_profile_fields || []) {
    const val = r.prefilled_form?.[fieldKey];
    fields[fieldKey] = val != null ? String(val) : '';
  }
  const attachments: Record<string, string> = {};
  for (const m of r.matched_documents) {
    if (m.status === 'READY' && m.document_id) {
      attachments[m.requirement_key] = m.document_id;
    }
  }
  return { fields, attachments };
}

export function ApplicationBuilderPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [services, setServices] = useState<ServiceSummary[]>([]);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState(
    searchParams.get('service') || 'income-certificate',
  );
  const [readiness, setReadiness] = useState<ServiceReadinessItem | null>(null);
  const [consentConfirmed, setConsentConfirmed] = useState(false);

  const [formFields, setFormFields] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<Record<string, string>>({});
  const [previewDoc, setPreviewDoc] = useState<DocumentSummary | null>(null);

  const [loading, setLoading] = useState(true);
  const [readinessLoading, setReadinessLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [existingConflict, setExistingConflict] = useState<{
    id: string;
    reference_number: string;
    status: string;
  } | null>(null);

  const requestedSlug = searchParams.get('service');

  const fetchInitialSnapshot = useCallback(async () => {
    const [svcRes, docRes] = await Promise.all([
      apiRequest<{ items: ServiceSummary[] }>('/services'),
      apiRequest<{ items: DocumentSummary[] }>('/documents'),
    ]);
    const initialSlug = requestedSlug || svcRes.items[0]?.slug || 'income-certificate';
    const initialReadiness = await apiRequest<ServiceReadinessItem>(
      `/services/${initialSlug}/readiness`,
    ).catch(() => null);
    return {
      services: svcRes.items,
      docs: docRes.items,
      initialSlug,
      initialReadiness,
    };
  }, [requestedSlug]);

  const applyInitialSnapshot = useCallback(
    (snap: {
      services: ServiceSummary[];
      docs: DocumentSummary[];
      initialSlug: string;
      initialReadiness: ServiceReadinessItem | null;
    }) => {
      setServices(snap.services);
      setDocs(snap.docs);
      setSelectedSlug(snap.initialSlug);
      setReadiness(snap.initialReadiness);
      if (snap.initialReadiness) {
        const prefilled = buildPrefilledState(snap.initialReadiness);
        setFormFields(prefilled.fields);
        setAttachments(prefilled.attachments);
      } else {
        setFormFields({});
        setAttachments({});
      }
    },
    [],
  );

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      applyInitialSnapshot(await fetchInitialSnapshot());
    } catch {
      setError('Could not load schemes or vault documents.');
    } finally {
      setLoading(false);
    }
  }, [applyInitialSnapshot, fetchInitialSnapshot]);

  useEffect(() => {
    let active = true;
    void fetchInitialSnapshot()
      .then((snap) => {
        if (active) applyInitialSnapshot(snap);
      })
      .catch(() => {
        if (active) setError('Could not load schemes or vault documents.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyInitialSnapshot, fetchInitialSnapshot]);

  async function handleSelectScheme(nextSlug: string) {
    setSelectedSlug(nextSlug);
    setDraftId(null);
    setExistingConflict(null);
    setError(null);
    setReadinessLoading(true);
    try {
      const r = await apiRequest<ServiceReadinessItem>(`/services/${nextSlug}/readiness`);
      setReadiness(r);
      const prefilled = buildPrefilledState(r);
      setFormFields(prefilled.fields);
      setAttachments(prefilled.attachments);
    } catch {
      setReadiness(null);
    } finally {
      setReadinessLoading(false);
    }
  }

  async function submitCheckout() {
    if (!readiness) return;
    setBusy(true);
    setError(null);
    setExistingConflict(null);
    try {
      const payloadForm: Record<string, unknown> = { ...formFields };
      if (formFields.annual_income_inr) {
        payloadForm.annual_income_inr = Number(formFields.annual_income_inr);
      }
      if (formFields.residency_years) {
        payloadForm.residency_years = Number(formFields.residency_years);
      }
      const attachmentList = Object.entries(attachments)
        .filter(([, docId]) => Boolean(docId))
        .map(([requirement_key, document_id]) => ({ requirement_key, document_id }));

      let targetId = draftId;
      if (targetId) {
        await apiRequest<ApplicationSummary>(`/applications/${targetId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            form_data: payloadForm,
            attachments: attachmentList,
          }),
        });
      } else {
        const draft = await apiRequest<ApplicationSummary>('/applications', {
          method: 'POST',
          body: JSON.stringify({
            service_slug: readiness.service.slug,
            prefill_from_profile: true,
            consent_confirmed: consentConfirmed,
            form_data: payloadForm,
            attachments: attachmentList,
          }),
        });
        targetId = draft.id;
        setDraftId(draft.id);
      }

      const submitted = await apiRequest<ApplicationSummary>(
        `/applications/${targetId}/submit`,
        { method: 'POST' },
      );
      setConfirmSubmitOpen(false);
      navigate(`/citizen/applications/${submitted.id}`, { replace: true });
    } catch (err) {
      setConfirmSubmitOpen(false);
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        typeof err.detail === 'object' &&
        err.detail !== null &&
        'existing_application_id' in err.detail
      ) {
        const d = err.detail as {
          existing_application_id: string;
          reference_number: string;
          status: string;
        };
        if (d.status === 'Draft') {
          setDraftId(d.existing_application_id);
        }
        setExistingConflict({
          id: d.existing_application_id,
          reference_number: d.reference_number,
          status: d.status,
        });
      }
      setError(err instanceof ApiError ? err.message : 'Submission validation failed.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingSkeleton name="application-builder" rows={3} />;
  if (error && services.length === 0) return <ErrorRetryCard message={error} onRetry={handleRetry} />;

  const currentService =
    readiness?.service || services.find((s) => s.slug === selectedSlug) || services[0];
  const requiredFields = currentService?.active_rule?.required_profile_fields || [];
  const requiredDocs = currentService?.active_rule?.required_documents || [];
  const docsById = new Map(docs.map((d) => [d.id, d]));
  const verifiedReusedCount = Object.keys(readiness?.verified_fields || {}).length;

  return (
    <VStack data-boneyard="application-builder" gap={5}>
      <VStack gap={1}>
        <Heading level={2} weight="medium">
          1-Tap Scheme Checkout
        </Heading>
        <Text color="secondary">
          Review prefilled details and auto-matched locker proofs, confirm consent, and submit in one step.
        </Text>
      </VStack>

      {error ? (
        <Banner status="error" title={error} collapsible={false}>
          {existingConflict ? (
            <Button
              label={`Open ${existingConflict.reference_number} (${existingConflict.status})`}
              size="sm"
              variant="secondary"
              onClick={() => navigate(`/citizen/applications/${existingConflict.id}`)}
            />
          ) : null}
        </Banner>
      ) : null}

      {/* Scheme Selector & Readiness Banner */}
      <div className="kd-surface-card">
        <VStack gap={4} padding={5}>
          <HStack justify="between" align="end" wrap="wrap" gap={3}>
            <Selector
              label="Selected government scheme"
              value={selectedSlug}
              onChange={(v) => {
                if (v) void handleSelectScheme(v);
              }}
              options={services.map((s) => ({
                value: s.slug,
                label: `${cleanSchemeTitle(s.name)} (${s.active_rule?.version || 'v1.0'})`,
              }))}
            />
            {readiness ? (
              <Badge
                label={readiness.ready_to_apply ? 'Ready to Submit' : readiness.outcome}
                variant={
                  readiness.ready_to_apply
                    ? 'success'
                    : readiness.outcome === 'Not Eligible'
                      ? 'error'
                      : 'warning'
                }
              />
            ) : null}
          </HStack>

          {readinessLoading ? (
            <Text color="secondary">Checking rules and matching locker documents...</Text>
          ) : readiness ? (
            <Banner
              status={
                readiness.ready_to_apply
                  ? 'success'
                  : readiness.outcome === 'Not Eligible'
                    ? 'error'
                    : 'warning'
              }
              title={formatRuleLabel(readiness.summary)}
              description={
                readiness.missing_items.length > 0
                  ? readiness.missing_items.map((m) => formatRuleLabel(m.reason)).join(' · ')
                  : 'All required fields and matching documents are pre-populated below.'
              }
              collapsible={false}
            />
          ) : null}
        </VStack>
      </div>

      {!readinessLoading && readiness ? (
        <>
          {/* Step 1: Prefilled Fields */}
          <div className="kd-surface-card">
            <VStack gap={4} padding={5}>
              <HStack justify="between" align="center" wrap="wrap" gap={2}>
                <Text weight="semibold" style={{ fontSize: 15 }}>
                  1. Prefilled Applicant Information
                </Text>
                <Badge
                  label={`${verifiedReusedCount} Officer-Verified Reused`}
                  variant={verifiedReusedCount > 0 ? 'success' : 'neutral'}
                />
              </HStack>

              <Grid columns={{ minWidth: 240, max: 2 }} gap={4}>
                {requiredFields.map((fieldKey) => {
                  const verifiedInfo = readiness.verified_fields?.[fieldKey];
                  return (
                    <VStack key={fieldKey} gap={1}>
                      <TextInput
                        label={formatFieldLabel(fieldKey)}
                        value={formFields[fieldKey] || ''}
                        onChange={(v) => setFormFields((prev) => ({ ...prev, [fieldKey]: v }))}
                        isRequired
                      />
                      {verifiedInfo ? (
                        <HStack gap={1} align="center">
                          <CheckCircle size={13} weight="fill" color="var(--color-text-success)" />
                          <Text type="supporting" style={{ color: 'var(--color-text-success)' }}>
                            Verified via {verifiedInfo.reference_number} ({verifiedInfo.officer_badge})
                          </Text>
                        </HStack>
                      ) : null}
                    </VStack>
                  );
                })}
              </Grid>
            </VStack>
          </div>

          {/* Step 2: Hairline Attachment Selector Rows */}
          <div className="kd-surface-card">
            <HStack justify="between" align="center" padding={4}>
              <Text weight="semibold" style={{ fontSize: 15 }}>
                2. Matched Locker Documents ({requiredDocs.length})
              </Text>
              <Text type="supporting" color="secondary">
                Preview or swap any document
              </Text>
            </HStack>
            <Divider />

            <VStack gap={0}>
              {requiredDocs.map((reqKey) => {
                const selectedId = attachments[reqKey] || '';
                const selectedSummary = selectedId ? docsById.get(selectedId) || null : null;
                const matchMeta = readiness.matched_documents.find(
                  (m) => m.requirement_key === reqKey,
                );
                return (
                  <div key={reqKey} className="kd-data-row" style={{ flexWrap: 'wrap', padding: 16 }}>
                    <VStack gap={2} style={{ flex: '1 1 300px' }}>
                      <HStack gap={2} align="center" wrap="wrap">
                        <Text weight="semibold">{formatDocKey(reqKey)}</Text>
                        {selectedSummary?.verified_by_application_id || matchMeta?.is_officer_verified ? (
                          <Badge label="Officer-Verified" variant="success" />
                        ) : selectedSummary ? (
                          <Badge label="Auto-Matched" variant="info" />
                        ) : (
                          <Badge label={matchMeta?.status || 'MISSING'} variant="warning" />
                        )}
                        {matchMeta?.review_status === 'PENDING' ? (
                          <Badge label="Needs Confirm" variant="warning" />
                        ) : null}
                        {matchMeta?.is_blurry && matchMeta?.review_status !== 'CORRECTED' ? (
                          <Badge label="Blurry Scan" variant="warning" />
                        ) : null}
                      </HStack>

                      <Selector
                        label={`Document for ${formatDocKey(reqKey)}`}
                        isLabelHidden
                        value={selectedId}
                        onChange={(v) =>
                          setAttachments((prev) => ({ ...prev, [reqKey]: v || '' }))
                        }
                        placeholder="Select or upload matching document..."
                        options={docs.map((d) => ({
                          value: d.id,
                          label: `${d.custom_label || d.document_subtype || d.original_filename} (${formatDocKey(d.document_type)})`,
                        }))}
                      />
                    </VStack>

                    <HStack gap={2} align="center">
                      {selectedSummary ? (
                        <Button
                          label="Preview"
                          size="sm"
                          variant="secondary"
                          icon={<Eye size={14} weight="light" />}
                          onClick={() => setPreviewDoc(selectedSummary)}
                        />
                      ) : null}
                      <Button
                        label="Upload new"
                        size="sm"
                        variant="ghost"
                        icon={<UploadSimple size={14} weight="light" />}
                        href={`/citizen/vault?preset=${reqKey}`}
                        as={Link}
                      />
                    </HStack>
                  </div>
                );
              })}
            </VStack>
          </div>

          {/* Step 3: Double-Bezel Consent & Final Checkout Tray */}
          <BezelFrame>
            <VStack gap={4} padding={5}>
              <CheckboxInput
                label="I consent to reuse my verified Kinodoc locker details and documents for this application"
                description="Consent is logged per application and can be revoked anytime from Citizen Card & Consents."
                value={consentConfirmed}
                onChange={setConsentConfirmed}
                isRequired
              />

              <Divider />

              <HStack justify="between" align="center" wrap="wrap" gap={3}>
                <Text type="supporting" color="secondary" style={{ maxWidth: 500 }}>
                  Document completeness and official eligibility checks run automatically right after submission.
                </Text>
                <PillCtaButton
                  label={busy ? 'Submitting...' : 'Confirm & Submit'}
                  variant="accent"
                  isDisabled={!consentConfirmed || busy}
                  onClick={() => setConfirmSubmitOpen(true)}
                />
              </HStack>
            </VStack>
          </BezelFrame>
        </>
      ) : null}

      <ConfirmDialog
        isOpen={confirmSubmitOpen}
        onOpenChange={setConfirmSubmitOpen}
        title="Submit application for officer review?"
        description="Your prefilled details and matched documents will be checked against scheme rules and queued for review."
        actionLabel="Confirm & submit"
        isLoading={busy}
        onConfirm={submitCheckout}
      />

      <DocumentPreviewDrawer doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </VStack>
  );
}
