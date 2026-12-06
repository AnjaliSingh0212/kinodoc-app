import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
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
import {
  ArrowRight,
  CheckCircle,
  ClockCountdown,
  FileText,
  Funnel,
  MagnifyingGlass,
  UploadSimple,
  UserPlus,
} from '@phosphor-icons/react';
import { ApiError, apiRequest, getStoredToken } from '../../api/client';
import { DataRow, PillCtaButton, SpotlightBanner } from '../../components/ui/KinodocPrimitives';
import { useAuth } from '../../context/authState';
import type {
  ApplicationSummary,
  DocumentUploadResponse,
  KendraCitizenLookupItem,
  KendraCitizenWorkspaceSummary,
  ServiceSummary,
} from '../../types/api';
import {
  cleanSchemeTitle,
  DOC_TYPE_OPTIONS,
  formatDocKey,
  formatDocList,
  formatFieldLabel,
  formatRuleLabel,
} from '../../utils/formatters';

function getInitials(name: string | null | undefined): string {
  const parts = (name || 'Citizen').trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] || 'CD').slice(0, 2).toUpperCase();
}

export function KendraDeskPage() {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [matches, setMatches] = useState<KendraCitizenLookupItem[]>([]);

  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInOtp, setWalkInOtp] = useState('000000');
  const [consentChecked, setConsentChecked] = useState(false);

  const [workspace, setWorkspace] = useState<KendraCitizenWorkspaceSummary | null>(null);
  const [catalogServices, setCatalogServices] = useState<ServiceSummary[]>([]);
  const [docType, setDocType] = useState('AUTO');
  const [customLabel, setCustomLabel] = useState('');
  const [lastUpload, setLastUpload] = useState<DocumentUploadResponse | null>(null);
  const [submissions, setSubmissions] = useState<ApplicationSummary[]>([]);

  // Counter Bento Filter State
  const [schemeQuery, setSchemeQuery] = useState('');
  const [schemeCategory, setSchemeCategory] = useState<string>('ALL');
  const [readyOnly, setReadyOnly] = useState(false);
  const [submissionFilter, setSubmissionFilter] = useState<'ALL' | 'Approved' | 'Active'>('ALL');
  const [submissionQuery, setSubmissionQuery] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchInitialDeskData = useCallback(async () => {
    const [subRes, svcRes] = await Promise.all([
      apiRequest<{ items: ApplicationSummary[] }>('/kendra/submissions').catch(() => ({
        items: [] as ApplicationSummary[],
      })),
      apiRequest<{ items: ServiceSummary[] }>('/services').catch(() => ({
        items: [] as ServiceSummary[],
      })),
    ]);
    return { submissions: subRes.items, services: svcRes.items };
  }, []);

  useEffect(() => {
    let active = true;
    void fetchInitialDeskData().then(({ submissions: subs, services: svcs }) => {
      if (active) {
        setSubmissions(subs);
        setCatalogServices(svcs);
      }
    });
    return () => {
      active = false;
    };
  }, [fetchInitialDeskData]);

  async function handleLookup(overrideQuery?: string) {
    const q = (overrideQuery ?? searchQuery).trim();
    if (q.length < 2) return;
    if (overrideQuery !== undefined) setSearchQuery(overrideQuery);
    setError(null);
    try {
      const rows = await apiRequest<KendraCitizenLookupItem[]>(
        `/kendra/citizens/lookup?q=${encodeURIComponent(q)}`,
      );
      setMatches(rows);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Citizen lookup failed.');
    }
  }

  async function openCitizenWorkspace(citizenId: string) {
    setBusy(true);
    setError(null);
    setLastUpload(null);
    try {
      const ws = await apiRequest<KendraCitizenWorkspaceSummary>(
        `/kendra/citizens/${citizenId}/summary`,
      );
      setWorkspace(ws);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open citizen workspace.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOnboardWalkIn() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const ws = await apiRequest<KendraCitizenWorkspaceSummary>('/kendra/citizens/onboard', {
        method: 'POST',
        body: JSON.stringify({
          full_name: walkInName.trim(),
          phone: walkInPhone.trim(),
          consent_confirmed: consentChecked,
          consent_otp: walkInOtp.trim(),
        }),
      });
      setWorkspace(ws);
      setNotice(`Active counter session opened for ${ws.profile.full_name || walkInName}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Walk-in onboarding failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleKendraUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !workspace) return;
    if (docType === 'OTHER' && !customLabel.trim()) {
      setError('Enter a custom document name when uploading Other.');
      e.target.value = '';
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('document_type', docType);
      if (docType === 'OTHER' && customLabel.trim()) {
        fd.append('custom_label', customLabel.trim());
      }
      const token = getStoredToken();
      const res = await fetch(`/api/v1/kendra/citizens/${workspace.citizen_id}/documents/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: fd,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new ApiError(res.status, body.detail || 'Counter upload failed.', body);
      }
      const data = (await res.json()) as DocumentUploadResponse;
      setLastUpload(data);
      await openCitizenWorkspace(workspace.citizen_id);
      setNotice(`Uploaded ${data.document.original_filename} to citizen locker.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
    } finally {
      e.target.value = '';
      setBusy(false);
    }
  }

  async function handleConfirmExtraction(docId: string) {
    if (!workspace) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(
        `/kendra/citizens/${workspace.citizen_id}/documents/${docId}/apply-to-profile`,
        {
          method: 'POST',
          body: JSON.stringify({ confirm_document: true }),
        },
      );
      setLastUpload(null);
      await openCitizenWorkspace(workspace.citizen_id);
      setNotice('Confirmed extracted details and updated Citizen Card.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Confirmation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAssistedApply(serviceSlug: string) {
    if (!workspace) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const app = await apiRequest<ApplicationSummary>(
        `/kendra/citizens/${workspace.citizen_id}/apply`,
        {
          method: 'POST',
          body: JSON.stringify({
            service_slug: serviceSlug,
            consent_confirmed: true,
            auto_submit: true,
          }),
        },
      );
      const { submissions: subs } = await fetchInitialDeskData();
      setSubmissions(subs);
      await openCitizenWorkspace(workspace.citizen_id);
      setNotice(`Submitted ${app.service_name} — Tracking Ref: ${app.reference_number}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Assisted application failed.');
    } finally {
      setBusy(false);
    }
  }

  const categories = useMemo(() => {
    const source = workspace ? workspace.readiness.map((r) => r.service.category) : catalogServices.map((s) => s.category);
    return ['ALL', ...Array.from(new Set(source.filter(Boolean)))];
  }, [workspace, catalogServices]);

  const filteredReadiness = useMemo(() => {
    if (!workspace) return [];
    const q = schemeQuery.trim().toLowerCase();
    return workspace.readiness.filter((item) => {
      if (schemeCategory !== 'ALL' && item.service.category !== schemeCategory) return false;
      if (readyOnly && !item.ready_to_apply) return false;
      if (!q) return true;
      return (
        cleanSchemeTitle(item.service.name).toLowerCase().includes(q) ||
        item.service.department.toLowerCase().includes(q) ||
        item.service.category.toLowerCase().includes(q)
      );
    });
  }, [workspace, schemeQuery, schemeCategory, readyOnly]);

  const filteredCatalog = useMemo(() => {
    const q = schemeQuery.trim().toLowerCase();
    return catalogServices.filter((svc) => {
      if (schemeCategory !== 'ALL' && svc.category !== schemeCategory) return false;
      if (!q) return true;
      return (
        cleanSchemeTitle(svc.name).toLowerCase().includes(q) ||
        svc.department.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q) ||
        formatDocList(svc.active_rule?.required_documents || [], 4).toLowerCase().includes(q)
      );
    });
  }, [catalogServices, schemeQuery, schemeCategory]);

  const filteredSubmissions = useMemo(() => {
    const q = submissionQuery.trim().toLowerCase();
    return submissions.filter((app) => {
      if (submissionFilter === 'Approved' && app.status !== 'Approved') return false;
      if (submissionFilter === 'Active' && app.status === 'Approved') return false;
      if (!q) return true;
      return (
        cleanSchemeTitle(app.service_name).toLowerCase().includes(q) ||
        app.reference_number.toLowerCase().includes(q) ||
        app.status.toLowerCase().includes(q)
      );
    });
  }, [submissions, submissionFilter, submissionQuery]);

  const verifiedFactsCount = workspace
    ? Object.keys(workspace.profile.verified_facts || {}).length
    : 0;
  const pendingDocs =
    workspace?.documents.filter((d) => d.extraction?.review_status === 'PENDING') || [];

  return (
    <VStack data-boneyard="kendra-desk" gap={5}>
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="medium">
            Seva Kendra Counter Desk
          </Heading>
          <Text color="secondary">
            {user?.kendra_operator
              ? `${user.kendra_operator.centre_name} · ${user.kendra_operator.csc_code} · ${user.kendra_operator.district}`
              : 'Assisted citizen intake, locker verification, and 1-tap submission counter'}
          </Text>
        </VStack>
        <HStack gap={2} align="center">
          <Badge label={`${submissions.length} Counter Slips`} variant="neutral" />
          <Badge label="CSC Counter Mode" variant="info" />
        </HStack>
      </HStack>

      {error ? <Banner status="error" title={error} collapsible={false} /> : null}
      {notice ? <Banner status="success" title={notice} collapsible={false} /> : null}

      {/* Top Bento Grid: Citizen Lookup + Walk-In Onboard */}
      <div className="kd-kendra-bento-top">
        <div className="kd-kendra-bento-card">
          <VStack gap={3} padding={5}>
            <HStack justify="between" align="center" wrap="wrap" gap={2}>
              <HStack gap={2} align="center">
                <MagnifyingGlass size={16} weight="light" color="var(--color-accent)" />
                <Text weight="semibold" style={{ fontSize: 15 }}>
                  1A. Find Existing Citizen
                </Text>
              </HStack>
              <HStack gap={1} align="center">
                {['Asha', 'Rohan'].map((quickName) => (
                  <button
                    key={quickName}
                    type="button"
                    className="kd-pill-chip"
                    onClick={() => void handleLookup(quickName)}
                  >
                    Quick: {quickName}
                  </button>
                ))}
              </HStack>
            </HStack>

            <HStack gap={2} align="end">
              <TextInput
                label="Phone, email, or name"
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="+9198... or Asha"
              />
              <Button label="Lookup" variant="secondary" onClick={() => void handleLookup()} />
            </HStack>

            {matches.length === 0 ? (
              <div
                style={{
                  marginTop: 4,
                  padding: '12px 14px',
                  borderRadius: 12,
                  backgroundColor: '#f8fafc',
                  border: '1px dashed rgba(15, 23, 42, 0.12)',
                }}
              >
                <Text type="supporting" color="secondary">
                  Search by citizen name, mobile, or email—or tap a quick preset above—to open their verified Digital Locker.
                </Text>
              </div>
            ) : null}
          </VStack>

          {matches.length > 0 ? (
            <>
              <Divider />
              <VStack gap={0}>
                {matches.map((m) => (
                  <DataRow
                    key={m.citizen_id}
                    isSelected={workspace?.citizen_id === m.citizen_id}
                    onClick={() => void openCitizenWorkspace(m.citizen_id)}
                    leading={<span className="kd-avatar-chip">{getInitials(m.full_name || m.email)}</span>}
                    title={m.full_name || m.email}
                    subtitle={`${m.masked_phone || m.email} · ${m.doc_count} docs`}
                    trailing={
                      <span className="kd-inline-link">
                        <span>Select</span>
                        <ArrowRight size={12} weight="bold" />
                      </span>
                    }
                  />
                ))}
              </VStack>
            </>
          ) : null}
        </div>

        <div className="kd-kendra-bento-card">
          <VStack gap={3} padding={5}>
            <HStack gap={2} align="center">
              <UserPlus size={16} weight="light" color="var(--color-accent)" />
              <Text weight="semibold" style={{ fontSize: 15 }}>
                1B. Walk-In Citizen Onboard
              </Text>
            </HStack>
            <TextInput
              label="Citizen full name"
              value={walkInName}
              onChange={setWalkInName}
              placeholder="e.g. Sunita Jadhav"
            />
            <Grid columns={{ minWidth: 160, max: 2 }} gap={3}>
              <TextInput
                label="Mobile number"
                value={walkInPhone}
                onChange={setWalkInPhone}
                placeholder="+919822001122"
              />
              <TextInput
                label="OTP Verification"
                value={walkInOtp}
                onChange={setWalkInOtp}
              />
            </Grid>
            <CheckboxInput
              label="Citizen is physically at counter and consents to Kendra assistance"
              value={consentChecked}
              onChange={setConsentChecked}
            />
            <HStack justify="end">
              <PillCtaButton
                label={busy ? 'Opening...' : 'Open Counter Session'}
                variant="accent"
                isDisabled={!walkInName.trim() || !walkInPhone.trim() || !consentChecked || busy}
                onClick={() => void handleOnboardWalkIn()}
              />
            </HStack>
          </VStack>
        </div>
      </div>

      {/* Step 2 & 3: Active Citizen Session Spotlight + Scan + Bento Schemes */}
      {workspace ? (
        <VStack gap={5}>
          <SpotlightBanner
            eyebrow="Active Counter Session · Consent Recorded"
            title={`Assisting: ${workspace.profile.full_name || 'Walk-in Citizen'}`}
            description={`${workspace.profile.district || 'District unset'} · Scan documents once, confirm extracted details, and submit matched schemes in 1 tap.`}
            stats={[
              { label: 'Profile', value: `${workspace.profile.completeness_percent}%` },
              { label: 'Documents', value: String(workspace.documents.length) },
              { label: 'Verified Facts', value: String(verifiedFactsCount) },
            ]}
            ctaLabel={busy ? 'Scanning...' : 'Scan & Upload'}
            onCtaClick={() => fileInputRef.current?.click()}
            secondaryAction={
              <button
                type="button"
                onClick={() => {
                  setWorkspace(null);
                  setLastUpload(null);
                }}
                style={{
                  padding: '8px 14px',
                  borderRadius: 9999,
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  backgroundColor: 'rgba(255, 255, 255, 0.1)',
                  color: '#ffffff',
                  fontFamily: 'var(--font-family-body)',
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                End Session
              </button>
            }
          />

          {/* Scan & Upload Citizen Document */}
          <div className="kd-surface-card">
            <VStack gap={4} padding={5}>
              <Text weight="semibold" style={{ fontSize: 15 }}>
                2. Scan &amp; Confirm Citizen Document
              </Text>

              <HStack gap={4} align="end" justify="between" wrap="wrap">
                <HStack gap={3} align="end" wrap="wrap" style={{ flex: '1 1 380px' }}>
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
                      placeholder="e.g. Ration Card / Salary Slip"
                    />
                  ) : null}
                </HStack>

                <HStack gap={2} align="center">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    disabled={busy}
                    onChange={(e) => void handleKendraUpload(e)}
                    style={{ display: 'none' }}
                  />
                  <PillCtaButton
                    label={busy ? 'Scanning...' : 'Scan & Upload'}
                    variant="accent"
                    isDisabled={busy}
                    icon={<UploadSimple size={13} weight="bold" />}
                    onClick={() => fileInputRef.current?.click()}
                  />
                </HStack>
              </HStack>

              {lastUpload ? (
                <Banner
                  status="info"
                  title={`Extracted ${lastUpload.document.original_filename} (${formatDocKey(lastUpload.document.document_type)})`}
                  description={`Fields detected: ${
                    Object.keys(lastUpload.profile_diff).map(formatFieldLabel).join(', ') ||
                    'No new profile changes'
                  }`}
                  collapsible={false}
                >
                  <Button
                    label="1-Tap Confirm & Save to Citizen Profile"
                    size="sm"
                    variant="primary"
                    onClick={() => void handleConfirmExtraction(lastUpload.document.id)}
                  />
                </Banner>
              ) : null}

              {pendingDocs.length > 0 ? (
                <div
                  style={{
                    borderRadius: 12,
                    border: '1px solid var(--color-border)',
                    overflow: 'hidden',
                  }}
                >
                  {pendingDocs.map((pendingDoc) => (
                    <DataRow
                      key={pendingDoc.id}
                      leading={<ClockCountdown size={16} weight="light" color="var(--kd-amber-ink)" />}
                      title={pendingDoc.custom_label || pendingDoc.original_filename}
                      subtitle={`${formatDocKey(pendingDoc.document_type)} · Pending confirmation`}
                      trailing={
                        <Button
                          label="Confirm fields"
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleConfirmExtraction(pendingDoc.id)}
                        />
                      }
                    />
                  ))}
                </div>
              ) : null}
            </VStack>
          </div>
        </VStack>
      ) : null}

      {/* Bento Scheme Filter & Assisted Submit Directory */}
      <div className="kd-surface-card">
        <VStack gap={4} padding={5}>
          <HStack justify="between" align="end" wrap="wrap" gap={3}>
            <VStack gap={1}>
              <HStack gap={2} align="center">
                <Funnel size={16} weight="light" color="var(--color-accent)" />
                <Text weight="semibold" style={{ fontSize: 15.5 }}>
                  {workspace ? '3. Schemes & Assisted 1-Tap Submit' : 'Supported Schemes & Filter Directory'}
                </Text>
              </HStack>
              <Text type="supporting" color="secondary">
                Filter by category, search documents, or isolate citizen-ready schemes for instant submission.
              </Text>
            </VStack>
            <div style={{ minWidth: 240, flex: '0 1 300px' }}>
              <TextInput
                type="search"
                label="Filter schemes"
                isLabelHidden
                placeholder="Search schemes or required docs..."
                value={schemeQuery}
                onChange={setSchemeQuery}
              />
            </div>
          </HStack>

          <HStack gap={2} wrap="wrap" align="center">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`kd-pill-chip ${schemeCategory === cat ? 'kd-pill-chip--active' : ''}`}
                onClick={() => setSchemeCategory(cat)}
              >
                {cat === 'ALL' ? 'All Categories' : cat}
              </button>
            ))}
            {workspace ? (
              <button
                type="button"
                className={`kd-pill-chip ${readyOnly ? 'kd-pill-chip--active' : ''}`}
                onClick={() => setReadyOnly((prev) => !prev)}
              >
                Ready in 1 Tap ({workspace.readiness.filter((r) => r.ready_to_apply).length})
              </button>
            ) : null}
          </HStack>

          {workspace ? (
            filteredReadiness.length === 0 ? (
              <Text color="secondary">No schemes match the current filter.</Text>
            ) : (
              <div className="kd-kendra-bento-schemes">
                {filteredReadiness.map((item) => {
                  const isReady = item.ready_to_apply;
                  const matchedDocsCount = item.matched_documents.filter(
                    (m) => m.status === 'READY',
                  ).length;
                  return (
                    <div
                      key={item.service.id}
                      className={`kd-scheme-card ${isReady ? 'kd-scheme-card--ready' : ''}`}
                    >
                      <VStack gap={2}>
                        <HStack justify="between" align="center" gap={2}>
                          <Badge
                            label={isReady ? 'Ready in 1 Tap' : item.outcome}
                            variant={
                              isReady
                                ? 'success'
                                : item.outcome === 'Not Eligible'
                                  ? 'error'
                                  : 'warning'
                            }
                          />
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {matchedDocsCount}/{item.matched_documents.length} docs
                          </Text>
                        </HStack>
                        <Text weight="semibold" style={{ fontSize: 15 }} maxLines={2}>
                          {cleanSchemeTitle(item.service.name)}
                        </Text>
                        <Text type="supporting" color="secondary" maxLines={2}>
                          {formatRuleLabel(item.summary)}
                        </Text>
                      </VStack>

                      <HStack justify="between" align="center">
                        <Text type="supporting" color="secondary" maxLines={1}>
                          {item.service.category}
                        </Text>
                        <PillCtaButton
                          label="Submit"
                          variant={isReady ? 'accent' : 'dark'}
                          isDisabled={busy || !isReady}
                          onClick={() => void handleAssistedApply(item.service.slug)}
                        />
                      </HStack>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="kd-kendra-bento-schemes">
              {filteredCatalog.map((svc) => (
                <div key={svc.id} className="kd-scheme-card">
                  <VStack gap={2}>
                    <HStack justify="between" align="center" gap={2}>
                      <Badge label={svc.category} variant="neutral" />
                      <Text type="supporting" color="secondary">
                        {svc.department.split(' ')[0]}
                      </Text>
                    </HStack>
                    <Text weight="semibold" style={{ fontSize: 15 }} maxLines={2}>
                      {cleanSchemeTitle(svc.name)}
                    </Text>
                    <Text type="supporting" color="secondary" maxLines={2}>
                      Needs: {formatDocList(svc.active_rule?.required_documents || [])}
                    </Text>
                  </VStack>
                  <HStack justify="end">
                    <button
                      type="button"
                      className="kd-pill-chip"
                      onClick={() => void handleLookup('Asha')}
                    >
                      Open Citizen to Apply
                    </button>
                  </HStack>
                </div>
              ))}
            </div>
          )}
        </VStack>
      </div>

      {/* Recent Counter Submissions & Verification Slips with Filter */}
      <div className="kd-surface-card">
        <VStack gap={3} padding={4}>
          <HStack justify="between" align="center" wrap="wrap" gap={3}>
            <VStack gap={0}>
              <Text weight="semibold" style={{ fontSize: 15 }}>
                Recent Counter Submissions &amp; Verification Slips ({filteredSubmissions.length})
              </Text>
              <Text type="supporting" color="secondary">
                Filter receipts by status or search scheme / reference code
              </Text>
            </VStack>
            <HStack gap={2} wrap="wrap" align="center">
              {(['ALL', 'Approved', 'Active'] as const).map((statusTab) => (
                <button
                  key={statusTab}
                  type="button"
                  className={`kd-pill-chip ${submissionFilter === statusTab ? 'kd-pill-chip--active' : ''}`}
                  onClick={() => setSubmissionFilter(statusTab)}
                >
                  {statusTab === 'ALL' ? 'All Slips' : statusTab === 'Active' ? 'Pending / Draft' : 'Approved'}
                </button>
              ))}
              <div style={{ minWidth: 200 }}>
                <TextInput
                  type="search"
                  label="Filter receipts"
                  isLabelHidden
                  placeholder="Ref or scheme..."
                  value={submissionQuery}
                  onChange={setSubmissionQuery}
                />
              </div>
            </HStack>
          </HStack>
        </VStack>
        <Divider />
        {filteredSubmissions.length === 0 ? (
          <VStack padding={5}>
            <Text color="secondary">No counter receipts match this filter.</Text>
          </VStack>
        ) : (
          <VStack gap={0}>
            {filteredSubmissions.map((app) => (
              <DataRow
                key={app.id}
                leading={
                  <span
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 10,
                      backgroundColor:
                        app.status === 'Approved' ? 'var(--kd-tile-mint)' : 'var(--kd-tile-blue)',
                      color:
                        app.status === 'Approved'
                          ? 'var(--color-text-success)'
                          : 'var(--color-accent)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {app.status === 'Approved' ? (
                      <CheckCircle size={16} weight="light" />
                    ) : (
                      <FileText size={16} weight="light" />
                    )}
                  </span>
                }
                title={cleanSchemeTitle(app.service_name)}
                subtitle={`${app.reference_number} · ${app.status}`}
                trailing={
                  <HStack gap={2} align="center">
                    <Badge
                      label={app.status}
                      variant={
                        app.status === 'Approved'
                          ? 'success'
                          : app.status === 'Rejected' || app.status === 'Action Required'
                            ? 'error'
                            : 'info'
                      }
                    />
                    <Button
                      label="Tracking Slip"
                      size="sm"
                      variant="secondary"
                      href={`/verify/${app.reference_number}`}
                      as={Link}
                    />
                  </HStack>
                }
              />
            ))}
          </VStack>
        )}
      </div>
    </VStack>
  );
}
