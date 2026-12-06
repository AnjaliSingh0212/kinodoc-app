import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  ArrowCounterClockwise,
  ArrowRight,
  CheckCircle,
  ClockCountdown,
  Eye,
  FileText,
  ShieldCheck,
  UploadSimple,
} from '@phosphor-icons/react';
import { ApiError, apiRequest, fetchAuthorizedBlobUrl } from '../../api/client';
import { DocumentPreviewDrawer } from '../../components/DocumentPreviewDrawer';
import { BezelFrame, DataRow, PillCtaButton } from '../../components/ui/KinodocPrimitives';
import {
  EmptyState,
  ErrorRetryCard,
  LoadingSkeleton,
} from '../../components/states/SystemStates';
import type {
  CitizenProfileResponse,
  DocumentSummary,
  DocumentUploadResponse,
} from '../../types/api';
import {
  DOC_TYPE_OPTIONS,
  formatDocKey,
  formatFieldLabel,
  formatProcessingStatus,
} from '../../utils/formatters';

function getDocTitle(doc: DocumentSummary): string {
  return doc.custom_label || doc.document_subtype || doc.original_filename;
}

function getInitials(name: string | null | undefined): string {
  const parts = (name || 'Citizen').trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] || 'CD').slice(0, 2).toUpperCase();
}

export function DocumentVaultPage() {
  const [searchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [profile, setProfile] = useState<CitizenProfileResponse | null>(null);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocumentSummary | null>(null);
  const [previewEntry, setPreviewEntry] = useState<{ id: string; url: string } | null>(null);
  const [drawerDoc, setDrawerDoc] = useState<DocumentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [docType, setDocType] = useState(searchParams.get('preset') || 'AUTO');
  const [customLabel, setCustomLabel] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadAlert, setUploadAlert] = useState<DocumentUploadResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [editFields, setEditFields] = useState<Record<string, string>>({});
  const [editDocType, setEditDocType] = useState('OTHER');
  const [editCustomLabel, setEditCustomLabel] = useState('');
  const [saving1Tap, setSaving1Tap] = useState(false);
  const [reviewMessage, setReviewMessage] = useState<string | null>(null);

  const populateInspector = useCallback((doc: DocumentSummary) => {
    setSelectedDoc(doc);
    setReviewMessage(null);
    setEditDocType(doc.document_type || 'OTHER');
    setEditCustomLabel(doc.custom_label || '');
    const norm = doc.extraction?.normalized_data || {};
    setEditFields({
      person_name: String(norm.person_name ?? ''),
      date_of_birth: String(norm.date_of_birth ?? ''),
      gender: String(norm.gender ?? ''),
      annual_income_inr: norm.annual_income_inr != null ? String(norm.annual_income_inr) : '',
      state: String(norm.state ?? ''),
      district: String(norm.district ?? ''),
      address: String(norm.address ?? ''),
      pincode: String(norm.pincode ?? ''),
      residency_years: norm.residency_years != null ? String(norm.residency_years) : '',
      issue_date: String(norm.issue_date ?? ''),
      expiry_date: String(norm.expiry_date ?? ''),
    });
  }, []);

  const fetchLockerSnapshot = useCallback(async () => {
    const [pRes, dRes] = await Promise.all([
      apiRequest<CitizenProfileResponse>('/profile'),
      apiRequest<{ items: DocumentSummary[] }>('/documents'),
    ]);
    return { pRes, items: dRes.items };
  }, []);

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await fetchLockerSnapshot();
      setProfile(snap.pRes);
      setDocs(snap.items);
      if (snap.items.length > 0 && !selectedDoc) {
        populateInspector(snap.items[0]);
      }
    } catch {
      setError('Could not load your Citizen Locker.');
    } finally {
      setLoading(false);
    }
  }, [fetchLockerSnapshot, populateInspector, selectedDoc]);

  useEffect(() => {
    let active = true;
    void fetchLockerSnapshot()
      .then((snap) => {
        if (!active) return;
        setProfile(snap.pRes);
        setDocs(snap.items);
        if (snap.items.length > 0) {
          populateInspector(snap.items[0]);
        }
      })
      .catch(() => {
        if (active) setError('Could not load your Citizen Locker.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchLockerSnapshot, populateInspector]);

  const selectedDocId = selectedDoc?.id ?? null;

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;
    if (!selectedDocId) return;

    void fetchAuthorizedBlobUrl(`/documents/${selectedDocId}/file`)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        activeUrl = url;
        setPreviewEntry({ id: selectedDocId, url });
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewEntry((prev) => (prev?.id === selectedDocId ? null : prev));
        }
      });

    return () => {
      cancelled = true;
      if (activeUrl) {
        const toRevoke = activeUrl;
        window.setTimeout(() => URL.revokeObjectURL(toRevoke), 1000);
      }
    };
  }, [selectedDocId]);

  const previewUrl =
    previewEntry && selectedDocId && previewEntry.id === selectedDocId ? previewEntry.url : null;

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    setUploadAlert(null);
    setReviewMessage(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('document_type', docType);
      if (customLabel.trim()) {
        form.append('custom_label', customLabel.trim());
      }
      const res = await apiRequest<DocumentUploadResponse>('/documents/upload', {
        method: 'POST',
        body: form,
      });
      setUploadAlert(res);
      if (docType === 'OTHER') setCustomLabel('');
      const snap = await fetchLockerSnapshot();
      setProfile(snap.pRes);
      setDocs(snap.items);
      populateInspector(res.document);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Document upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleOneTapConfirmAndSave() {
    if (!selectedDoc) return;
    setSaving1Tap(true);
    setReviewMessage(null);
    setError(null);
    try {
      const overrides: Record<string, unknown> = {
        full_name: editFields.person_name || null,
        date_of_birth: editFields.date_of_birth || null,
        gender: editFields.gender || null,
        annual_income_inr: editFields.annual_income_inr
          ? Number(editFields.annual_income_inr)
          : null,
        state: editFields.state || null,
        district: editFields.district || null,
        address_line: editFields.address || null,
        pincode: editFields.pincode || null,
        residency_years: editFields.residency_years ? Number(editFields.residency_years) : null,
        person_name: editFields.person_name || null,
        address: editFields.address || null,
        issue_date: editFields.issue_date || null,
        expiry_date: editFields.expiry_date || null,
      };
      const updatedProfile = await apiRequest<CitizenProfileResponse>(
        `/profile/apply-extraction/${selectedDoc.id}`,
        {
          method: 'POST',
          body: JSON.stringify({
            confirm_document: true,
            document_type: editDocType,
            custom_label: editCustomLabel.trim() || null,
            overrides,
          }),
        },
      );
      setProfile(updatedProfile);
      setUploadAlert(null);
      const refreshedDoc = await apiRequest<DocumentSummary>(`/documents/${selectedDoc.id}`);
      setDocs((prev) => prev.map((d) => (d.id === refreshedDoc.id ? refreshedDoc : d)));
      populateInspector(refreshedDoc);
      setReviewMessage('Confirmed & saved extracted details to your Citizen Locker profile.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not confirm and save details.');
    } finally {
      setSaving1Tap(false);
    }
  }

  async function handleReprocess() {
    if (!selectedDoc) return;
    setError(null);
    try {
      const updated = await apiRequest<DocumentSummary>(
        `/documents/${selectedDoc.id}/reprocess`,
        { method: 'POST' },
      );
      setDocs((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      populateInspector(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reprocess failed.');
    }
  }

  const filteredDocs = docs.filter((d) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      d.original_filename.toLowerCase().includes(q) ||
      d.document_type.toLowerCase().includes(q) ||
      formatDocKey(d.document_type).toLowerCase().includes(q) ||
      (d.custom_label || '').toLowerCase().includes(q) ||
      (d.document_subtype || '').toLowerCase().includes(q)
    );
  });

  if (loading) return <LoadingSkeleton name="document-vault" rows={3} />;

  const diffEntries = Object.entries(uploadAlert?.profile_diff || {});
  const verifiedFactsCount = Object.keys(profile?.verified_facts || {}).length;

  return (
    <VStack data-boneyard="document-vault" gap={5}>
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="medium">
            Digital Locker &amp; Smart Upload
          </Heading>
          <Text color="secondary">
            Upload IDs or certificates once. Extracted facts confirm in one tap and prefill future applications.
          </Text>
        </VStack>
        <Link to="/citizen/profile" className="kd-inline-link">
          <span>Card &amp; Consents</span>
          <ArrowRight size={13} weight="bold" />
        </Link>
      </HStack>

      {/* Compact Identity Summary Strip */}
      {profile ? (
        <div className="kd-surface-card">
          <HStack justify="between" align="center" wrap="wrap" gap={3} padding={4}>
            <HStack gap={3} align="center">
              <span className="kd-avatar-chip">{getInitials(profile.full_name)}</span>
              <VStack gap={0}>
                <HStack gap={2} align="center" wrap="wrap">
                  <Text weight="semibold" style={{ fontSize: 15 }}>
                    {profile.full_name || 'Complete Your Identity'}
                  </Text>
                  {verifiedFactsCount > 0 ? (
                    <Badge label={`${verifiedFactsCount} Officer-Verified`} variant="success" />
                  ) : (
                    <Badge label={`${profile.completeness_percent}% Complete`} variant="info" />
                  )}
                </HStack>
                <Text type="supporting" color="secondary">
                  {profile.computed_age != null ? `Age ${profile.computed_age}` : 'DOB unset'} ·{' '}
                  {profile.gender || 'Gender unset'} ·{' '}
                  {profile.annual_income_inr != null
                    ? `INR ${profile.annual_income_inr.toLocaleString()}`
                    : 'Income unset'}{' '}
                  · {[profile.district, profile.state, profile.pincode].filter(Boolean).join(', ') || 'Location unset'}
                </Text>
              </VStack>
            </HStack>

            <Text type="supporting" color="secondary" hasTabularNumbers>
              {docs.length} {docs.length === 1 ? 'document' : 'documents'} stored
            </Text>
          </HStack>
        </div>
      ) : null}

      {/* Smart Upload Bar (AUTO / Custom Other Document) */}
      <div className="kd-surface-card">
        <HStack gap={4} align="end" justify="between" wrap="wrap" padding={5}>
          <HStack gap={4} align="end" wrap="wrap" style={{ flex: '1 1 420px' }}>
            <Selector
              label="Document category"
              value={docType}
              onChange={(v) => setDocType(v || 'AUTO')}
              options={DOC_TYPE_OPTIONS}
            />
            {docType === 'OTHER' ? (
              <TextInput
                label="Custom document name"
                value={customLabel}
                onChange={setCustomLabel}
                placeholder="e.g. Electricity Bill May 2026"
                isRequired
              />
            ) : null}
          </HStack>

          <HStack gap={3} align="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              PDF, JPG, or PNG · Max 10 MB
            </Text>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => void handleFileUpload(e)}
              disabled={uploading}
              style={{ display: 'none' }}
            />
            <PillCtaButton
              label={uploading ? 'Detecting...' : 'Upload & Auto-Fill'}
              variant="accent"
              isDisabled={uploading}
              icon={<UploadSimple size={13} weight="bold" />}
              onClick={() => fileInputRef.current?.click()}
            />
          </HStack>
        </HStack>
      </div>

      {uploadAlert?.duplicate_warning ? (
        <Banner
          status="warning"
          title="Exact duplicate file already saved in your Locker"
          description={uploadAlert.duplicate_notice || ''}
          collapsible={false}
        />
      ) : null}

      {uploadAlert && diffEntries.length > 0 ? (
        <Banner
          status="info"
          title={`Detected ${formatDocKey(uploadAlert.document.document_type)}: ${diffEntries.length} fields ready`}
          description={diffEntries
            .map(([k, d]) => `${formatFieldLabel(k)}: ${String(d.extracted)} (${d.status})`)
            .join(' · ')}
          collapsible={false}
        />
      ) : null}

      {error ? <ErrorRetryCard message={error} onRetry={handleRetry} /> : null}

      {docs.length === 0 ? (
        <EmptyState
          title="Your locker is empty"
          description="Upload Aadhaar/ID, Income Certificate, or any supporting document above to extract and verify your details."
        />
      ) : (
        <div className="kinodoc-split-2">
          {/* Left: Clean Hairline Vault List */}
          <div className="kd-surface-card">
            <VStack gap={3} padding={4}>
              <HStack justify="between" align="center" gap={2}>
                <Text weight="semibold" style={{ fontSize: 15 }}>
                  Stored Documents ({filteredDocs.length})
                </Text>
                <Text type="supporting" color="secondary">
                  Click any document to inspect
                </Text>
              </HStack>
              <TextInput
                type="search"
                label="Search locker"
                isLabelHidden
                placeholder="Filter by name, category, or subtype..."
                value={searchQuery}
                onChange={setSearchQuery}
              />
            </VStack>
            <Divider />
            {filteredDocs.length === 0 ? (
              <VStack padding={5}>
                <Text color="secondary">No documents match &ldquo;{searchQuery}&rdquo;.</Text>
              </VStack>
            ) : (
              <VStack gap={0}>
                {filteredDocs.map((doc) => {
                  const isSelected = selectedDoc?.id === doc.id;
                  const isVerified = Boolean(doc.verified_by_application_id);
                  const isPendingReview = doc.extraction?.review_status === 'PENDING';
                  return (
                    <DataRow
                      key={doc.id}
                      isSelected={isSelected}
                      onClick={() => populateInspector(doc)}
                      leading={
                        <span
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            backgroundColor: isVerified
                              ? 'var(--kd-tile-mint)'
                              : isPendingReview
                                ? 'var(--kd-tile-amber)'
                                : 'var(--kd-tile-blue)',
                            color: isVerified
                              ? 'var(--color-text-success)'
                              : isPendingReview
                                ? 'var(--kd-amber-ink)'
                                : 'var(--color-accent)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {isVerified ? (
                            <ShieldCheck size={17} weight="light" />
                          ) : isPendingReview ? (
                            <ClockCountdown size={17} weight="light" />
                          ) : (
                            <FileText size={17} weight="light" />
                          )}
                        </span>
                      }
                      title={getDocTitle(doc)}
                      subtitle={`${formatDocKey(doc.document_type)} · ${formatProcessingStatus(doc.processing_status)}`}
                      trailing={
                        isVerified ? (
                          <Badge label="Verified" variant="success" />
                        ) : isPendingReview ? (
                          <Badge label="Confirm" variant="warning" />
                        ) : (
                          <Badge label="Saved" variant="neutral" />
                        )
                      }
                    />
                  );
                })}
              </VStack>
            )}
          </div>

          {/* Right: Double-Bezel 1-Tap Document Inspector */}
          {selectedDoc ? (
            <BezelFrame>
              <VStack gap={4} padding={5}>
                <HStack justify="between" align="center" wrap="wrap" gap={2}>
                  <VStack gap={0}>
                    <Text weight="semibold" style={{ fontSize: 16 }}>
                      {getDocTitle(selectedDoc)}
                    </Text>
                    <Text type="supporting" color="secondary" className="kinodoc-mono">
                      Ref seal: {selectedDoc.sha256_hash.slice(0, 14)}
                    </Text>
                  </VStack>
                  <HStack gap={2} align="center">
                    <Button
                      label="Full Preview"
                      size="sm"
                      variant="ghost"
                      icon={<Eye size={14} weight="light" />}
                      onClick={() => setDrawerDoc(selectedDoc)}
                    />
                    <Button
                      label="Reprocess"
                      size="sm"
                      variant="secondary"
                      icon={<ArrowCounterClockwise size={14} weight="light" />}
                      onClick={() => void handleReprocess()}
                    />
                  </HStack>
                </HStack>

                {previewUrl ? (
                  <div className="kd-preview-tray">
                    {selectedDoc.mime_type === 'application/pdf' ? (
                      <iframe
                        key={selectedDoc.id}
                        title={selectedDoc.original_filename}
                        src={previewUrl}
                        style={{
                          width: '100%',
                          height: 220,
                          border: '1px solid var(--color-border)',
                          borderRadius: 10,
                          backgroundColor: '#ffffff',
                        }}
                      />
                    ) : (
                      <img
                        key={selectedDoc.id}
                        src={previewUrl}
                        alt={selectedDoc.original_filename}
                        style={{
                          display: 'block',
                          marginInline: 'auto',
                          maxWidth: '100%',
                          maxHeight: 220,
                          objectFit: 'contain',
                          borderRadius: 10,
                        }}
                      />
                    )}
                  </div>
                ) : null}

                {selectedDoc.extraction?.anomalies &&
                selectedDoc.extraction.anomalies.length > 0 ? (
                  <Banner
                    status="warning"
                    title="Review flags"
                    description={selectedDoc.extraction.anomalies.join(' ')}
                    collapsible={false}
                  />
                ) : null}

                <Divider />

                <HStack justify="between" align="center" wrap="wrap" gap={2}>
                  <Text weight="semibold" style={{ fontSize: 15 }}>
                    1-Tap Verify &amp; Save to Locker
                  </Text>
                  <Badge
                    label={`Review: ${selectedDoc.extraction?.review_status || 'PENDING'}`}
                    variant={
                      selectedDoc.extraction?.review_status === 'PENDING' ? 'warning' : 'success'
                    }
                  />
                </HStack>

                {reviewMessage ? (
                  <Banner status="success" title={reviewMessage} collapsible={false} />
                ) : null}

                <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
                  <Selector
                    label="Category"
                    value={editDocType}
                    onChange={(v) => setEditDocType(v || 'OTHER')}
                    options={DOC_TYPE_OPTIONS.filter((o) => o.value !== 'AUTO')}
                  />
                  {editDocType === 'OTHER' ? (
                    <TextInput
                      label="Custom document name"
                      value={editCustomLabel}
                      onChange={setEditCustomLabel}
                      placeholder="Name this document"
                    />
                  ) : (
                    <TextInput
                      label="Document label (optional)"
                      value={editCustomLabel}
                      onChange={setEditCustomLabel}
                      placeholder={selectedDoc.document_subtype || 'Optional nickname'}
                      isOptional
                    />
                  )}
                </Grid>

                <VStack gap={3}>
                  <TextInput
                    label="Full name"
                    value={editFields.person_name || ''}
                    onChange={(v) => setEditFields((p) => ({ ...p, person_name: v }))}
                  />
                  <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                    <TextInput
                      label="Date of birth (YYYY-MM-DD)"
                      value={editFields.date_of_birth || ''}
                      onChange={(v) => setEditFields((p) => ({ ...p, date_of_birth: v }))}
                    />
                    <TextInput
                      label="Gender"
                      value={editFields.gender || ''}
                      onChange={(v) => setEditFields((p) => ({ ...p, gender: v }))}
                      placeholder="Male / Female / Other"
                    />
                    <TextInput
                      label="Annual income (INR)"
                      value={editFields.annual_income_inr || ''}
                      onChange={(v) => setEditFields((p) => ({ ...p, annual_income_inr: v }))}
                    />
                    <TextInput
                      label="Residency years"
                      value={editFields.residency_years || ''}
                      onChange={(v) => setEditFields((p) => ({ ...p, residency_years: v }))}
                    />
                    <TextInput
                      label="State"
                      value={editFields.state || ''}
                      onChange={(v) => setEditFields((p) => ({ ...p, state: v }))}
                    />
                    <TextInput
                      label="District"
                      value={editFields.district || ''}
                      onChange={(v) => setEditFields((p) => ({ ...p, district: v }))}
                    />
                    <TextInput
                      label="Issue date (ISO)"
                      value={editFields.issue_date || ''}
                      onChange={(v) => setEditFields((p) => ({ ...p, issue_date: v }))}
                    />
                    <TextInput
                      label="Expiry date (ISO)"
                      value={editFields.expiry_date || ''}
                      onChange={(v) => setEditFields((p) => ({ ...p, expiry_date: v }))}
                    />
                  </Grid>
                  <TextInput
                    label="Address"
                    value={editFields.address || ''}
                    onChange={(v) => setEditFields((p) => ({ ...p, address: v }))}
                  />
                </VStack>

                <HStack justify="end">
                  <PillCtaButton
                    label={saving1Tap ? 'Saving...' : 'Confirm & Save to Locker'}
                    variant="accent"
                    isDisabled={saving1Tap}
                    icon={<CheckCircle size={13} weight="bold" />}
                    onClick={() => void handleOneTapConfirmAndSave()}
                  />
                </HStack>
              </VStack>
            </BezelFrame>
          ) : null}
        </div>
      )}

      <DocumentPreviewDrawer doc={drawerDoc} onClose={() => setDrawerDoc(null)} />
    </VStack>
  );
}
