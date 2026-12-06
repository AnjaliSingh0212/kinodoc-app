import { useEffect, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  ArrowCounterClockwise,
  CheckCircle,
  Eye,
  UploadSimple,
} from '@phosphor-icons/react';
import { ApiError, apiRequest, fetchAuthorizedBlobUrl } from '../../api/client';
import { DocumentPreviewDrawer } from '../../components/DocumentPreviewDrawer';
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

const DOC_TYPE_OPTIONS = [
  { value: 'AUTO', label: 'Auto-Detect Document Type (Recommended)' },
  { value: 'IDENTITY_PROOF', label: 'Aadhaar / Identity Proof' },
  { value: 'INCOME_CERTIFICATE', label: 'Income Certificate' },
  { value: 'INCOME_PROOF', label: 'Income / Salary Proof' },
  { value: 'SALARY_SLIP', label: 'Salary Slip (Supports Income Cert)' },
  { value: 'DOMICILE_CERTIFICATE', label: 'Domicile Certificate' },
  { value: 'RESIDENCY_PROOF', label: 'Residency Proof (Supports Domicile)' },
  { value: 'ADDRESS_PROOF', label: 'Address Proof / Utility Bill' },
  { value: 'AGE_PROOF', label: 'Age / Birth Proof' },
  { value: 'OTHER', label: 'Other Document (Custom Name)' },
];

export function DocumentVaultPage() {
  const [searchParams] = useSearchParams();
  const [profile, setProfile] = useState<CitizenProfileResponse | null>(null);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocumentSummary | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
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

  function selectDocument(doc: DocumentSummary) {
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
  }

  async function loadLocker() {
    setLoading(true);
    setError(null);
    try {
      const [pRes, dRes] = await Promise.all([
        apiRequest<CitizenProfileResponse>('/profile'),
        apiRequest<{ items: DocumentSummary[] }>('/documents'),
      ]);
      setProfile(pRes);
      setDocs(dRes.items);
      if (dRes.items.length > 0 && !selectedDoc) {
        selectDocument(dRes.items[0]);
      }
    } catch {
      setError('Could not load your Citizen Locker.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLocker();
  }, []);

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;
    setPreviewUrl(null);
    if (!selectedDoc) {
      return;
    }
    void fetchAuthorizedBlobUrl(`/documents/${selectedDoc.id}/file`)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        activeUrl = url;
        setPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl(null);
      });
    return () => {
      cancelled = true;
      setPreviewUrl(null);
      if (activeUrl) {
        const toRevoke = activeUrl;
        window.setTimeout(() => URL.revokeObjectURL(toRevoke), 1000);
      }
    };
  }, [selectedDoc?.id]);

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
      await loadLocker();
      selectDocument(res.document);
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
      selectDocument(refreshedDoc);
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
      selectDocument(updated);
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
      (d.custom_label || '').toLowerCase().includes(q) ||
      (d.document_subtype || '').toLowerCase().includes(q)
    );
  });

  if (loading) return <LoadingSkeleton rows={3} />;

  const diffEntries = Object.entries(uploadAlert?.profile_diff || {});

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={2} weight="normal">
          My Locker &amp; Smart Upload
        </Heading>
        <Text color="secondary">
          Upload any document (Aadhaar, Income, Domicile, or Other). Fields are extracted automatically
          for 1-tap review &amp; reuse across schemes.
        </Text>
      </VStack>

      {/* Citizen Card Summary */}
      {profile ? (
        <Card padding={5}>
          <HStack justify="between" align="center" wrap="wrap" gap={3}>
            <VStack gap={1}>
              <HStack gap={2} align="center" wrap="wrap">
                <Heading level={4}>{profile.full_name || 'Complete Your Identity'}</Heading>
                {Object.keys(profile.verified_facts || {}).length > 0 ? (
                  <Badge
                    label={`${Object.keys(profile.verified_facts).length} Officer-Verified Facts`}
                    variant="success"
                  />
                ) : (
                  <Badge label={`${profile.completeness_percent}% Complete`} variant="info" />
                )}
              </HStack>
              <Text type="supporting" color="secondary">
                DOB: {profile.date_of_birth || '—'}{' '}
                {profile.computed_age != null ? `(Age ${profile.computed_age})` : ''} · Gender:{' '}
                {profile.gender || '—'} · Income:{' '}
                {profile.annual_income_inr != null
                  ? `INR ${profile.annual_income_inr.toLocaleString()}`
                  : '—'}{' '}
                · {[profile.district, profile.state, profile.pincode].filter(Boolean).join(', ') ||
                  'Location unset'}
              </Text>
            </VStack>
          </HStack>
        </Card>
      ) : null}

      {/* Smart Upload Bar with Auto-Detect & Custom Name for Other */}
      <Card padding={6}>
        <HStack gap={4} align="end" wrap="wrap">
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
          <VStack gap={1}>
            <Text type="label">Upload PDF, JPG, or PNG (max 10 MB)</Text>
            <label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => void handleFileUpload(e)}
                disabled={uploading}
                style={{ display: 'none' }}
              />
              <Button
                label={uploading ? 'Detecting & extracting...' : 'Upload & auto-fill'}
                variant="primary"
                icon={<UploadSimple size={16} />}
                isLoading={uploading}
                onClick={(e) => {
                  const input = e.currentTarget.parentElement?.querySelector('input');
                  input?.click();
                }}
              />
            </label>
          </VStack>
        </HStack>
      </Card>

      {uploadAlert?.duplicate_warning ? (
        <Banner
          status="warning"
          title="Exact duplicate file detected (SHA-256)"
          description={uploadAlert.duplicate_notice || ''}
          collapsible={false}
        />
      ) : null}

      {uploadAlert && diffEntries.length > 0 ? (
        <Banner
          status="info"
          title={`Detected ${uploadAlert.document.document_subtype || uploadAlert.document.document_type}: ${diffEntries.length} profile fields ready`}
          description={diffEntries
            .map(([k, d]) => `${k}: ${String(d.extracted)} (${d.status})`)
            .join(' | ')}
          collapsible={false}
        />
      ) : null}

      {error ? <ErrorRetryCard message={error} onRetry={loadLocker} /> : null}

      {docs.length === 0 ? (
        <EmptyState
          title="Your locker is empty"
          description="Upload Aadhaar/ID, Income Certificate, or any supporting document above to auto-fill your profile."
        />
      ) : (
        <div className="kinodoc-split-2">
          {/* Left: Document List */}
          <VStack gap={3}>
            <TextInput
              type="search"
              label="Search locker"
              isLabelHidden
              placeholder="Filter by name, subtype, or category..."
              value={searchQuery}
              onChange={setSearchQuery}
            />
            {filteredDocs.map((doc) => {
              const isSelected = selectedDoc?.id === doc.id;
              const displayTitle = doc.custom_label || doc.document_subtype || doc.original_filename;
              return (
                <Card key={doc.id} padding={4} variant={isSelected ? 'muted' : 'default'}>
                  <VStack gap={2}>
                    <HStack justify="between" align="center" wrap="wrap" gap={2}>
                      <VStack gap={0.5}>
                        <Text weight="semibold">{displayTitle}</Text>
                        {displayTitle !== doc.original_filename ? (
                          <Text type="supporting" color="secondary">
                            {doc.original_filename}
                          </Text>
                        ) : null}
                      </VStack>
                      <HStack gap={1.5} wrap="wrap">
                        <Badge label={doc.document_type} variant="neutral" />
                        {doc.verified_by_application_id ? (
                          <Badge label="Officer-Verified" variant="success" />
                        ) : null}
                      </HStack>
                    </HStack>
                    <HStack justify="between" align="center" wrap="wrap" gap={2}>
                      <Text type="supporting" color="secondary" className="kinodoc-mono">
                        SHA-256: {doc.sha256_hash.slice(0, 14)}...
                      </Text>
                      <HStack gap={2} align="center">
                        <Badge
                          label={doc.processing_status}
                          variant={
                            doc.processing_status === 'COMPLETED' ||
                            doc.processing_status === 'OCR_COMPLETED'
                              ? 'success'
                              : 'warning'
                          }
                        />
                        <Button
                          label="Preview"
                          size="sm"
                          variant="ghost"
                          icon={<Eye size={14} />}
                          onClick={() => setDrawerDoc(doc)}
                        />
                        <Button
                          label={isSelected ? 'Editing' : 'Review'}
                          size="sm"
                          variant={isSelected ? 'primary' : 'secondary'}
                          onClick={() => selectDocument(doc)}
                        />
                      </HStack>
                    </HStack>
                  </VStack>
                </Card>
              );
            })}
          </VStack>

          {/* Right: 1-Tap Inline Review, Edit & Save to Profile */}
          {selectedDoc ? (
            <Card padding={6}>
              <VStack gap={4}>
                <HStack justify="between" align="center" wrap="wrap" gap={2}>
                  <VStack gap={0.5}>
                    <Heading level={4}>
                      {selectedDoc.custom_label ||
                        selectedDoc.document_subtype ||
                        selectedDoc.original_filename}
                    </Heading>
                    <Text type="supporting" color="secondary" className="kinodoc-mono">
                      {selectedDoc.sha256_hash.slice(0, 28)}...
                    </Text>
                  </VStack>
                  <HStack gap={2}>
                    <Button
                      label="Full Preview"
                      size="sm"
                      variant="ghost"
                      icon={<Eye size={14} />}
                      onClick={() => setDrawerDoc(selectedDoc)}
                    />
                    <Button
                      label="Reprocess"
                      size="sm"
                      variant="secondary"
                      icon={<ArrowCounterClockwise size={14} />}
                      onClick={() => void handleReprocess()}
                    />
                  </HStack>
                </HStack>

                {previewUrl ? (
                  selectedDoc.mime_type === 'application/pdf' ? (
                    <iframe
                      key={selectedDoc.id}
                      title={selectedDoc.original_filename}
                      src={previewUrl}
                      style={{
                        width: '100%',
                        height: 220,
                        border: '1px solid var(--color-border)',
                        borderRadius: 12,
                      }}
                    />
                  ) : (
                    <img
                      src={previewUrl}
                      alt={selectedDoc.original_filename}
                      style={{
                        maxWidth: '100%',
                        maxHeight: 220,
                        objectFit: 'contain',
                        borderRadius: 12,
                        border: '1px solid var(--color-border)',
                      }}
                    />
                  )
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
                  <Heading level={4}>1-Tap Verify &amp; Save to Profile</Heading>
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

                <HStack gap={2} wrap="wrap" justify="end">
                  <Button
                    label={saving1Tap ? 'Saving...' : 'Confirm & Save to Locker'}
                    variant="primary"
                    icon={<CheckCircle size={16} />}
                    isLoading={saving1Tap}
                    onClick={() => void handleOneTapConfirmAndSave()}
                  />
                </HStack>
              </VStack>
            </Card>
          ) : null}
        </div>
      )}

      <DocumentPreviewDrawer doc={drawerDoc} onClose={() => setDrawerDoc(null)} />
    </VStack>
  );
}
