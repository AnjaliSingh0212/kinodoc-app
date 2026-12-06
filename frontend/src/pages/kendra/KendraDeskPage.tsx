import { useEffect, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ApiError, apiRequest, getStoredToken } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type {
  ApplicationSummary,
  DocumentUploadResponse,
  KendraCitizenLookupItem,
  KendraCitizenWorkspaceSummary,
} from '../../types/api';

const DOC_TYPES = [
  { value: 'AUTO', label: 'Auto-Detect Document Type' },
  { value: 'IDENTITY_PROOF', label: 'Aadhaar / Identity Proof' },
  { value: 'INCOME_PROOF', label: 'Income / Salary Proof' },
  { value: 'INCOME_CERTIFICATE', label: 'Income Certificate' },
  { value: 'ADDRESS_PROOF', label: 'Address Proof / Utility Bill' },
  { value: 'DOMICILE_CERTIFICATE', label: 'Domicile Certificate' },
  { value: 'OTHER', label: 'Other (Custom Name)' },
];

export function KendraDeskPage() {
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [matches, setMatches] = useState<KendraCitizenLookupItem[]>([]);

  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInOtp, setWalkInOtp] = useState('000000');
  const [consentChecked, setConsentChecked] = useState(false);

  const [workspace, setWorkspace] = useState<KendraCitizenWorkspaceSummary | null>(null);
  const [docType, setDocType] = useState('AUTO');
  const [customLabel, setCustomLabel] = useState('');
  const [lastUpload, setLastUpload] = useState<DocumentUploadResponse | null>(null);
  const [submissions, setSubmissions] = useState<ApplicationSummary[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadSubmissions() {
    try {
      const res = await apiRequest<{ items: ApplicationSummary[] }>('/kendra/submissions');
      setSubmissions(res.items);
    } catch {
      // ignore on first load
    }
  }

  useEffect(() => {
    void loadSubmissions();
  }, []);

  async function handleLookup() {
    if (searchQuery.trim().length < 2) return;
    setError(null);
    try {
      const rows = await apiRequest<KendraCitizenLookupItem[]>(
        `/kendra/citizens/lookup?q=${encodeURIComponent(searchQuery.trim())}`,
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
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('document_type', docType);
      if (customLabel.trim()) fd.append('custom_label', customLabel.trim());
      const res = await fetch(`/api/v1/kendra/citizens/${workspace.citizen_id}/documents/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getStoredToken()}` },
        body: fd,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || 'Upload failed.');
      }
      const data = (await res.json()) as DocumentUploadResponse;
      setLastUpload(data);
      await openCitizenWorkspace(workspace.citizen_id);
      setNotice(`Uploaded & scanned ${data.document.original_filename} for citizen.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleConfirmExtraction(documentId: string) {
    if (!workspace) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(
        `/kendra/citizens/${workspace.citizen_id}/profile/apply-extraction/${documentId}`,
        {
          method: 'POST',
          body: JSON.stringify({ confirm_document: true }),
        },
      );
      setLastUpload(null);
      await openCitizenWorkspace(workspace.citizen_id);
      setNotice('Confirmed extracted facts and saved to Citizen Locker profile.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not confirm extraction.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAssistedApply(serviceSlug: string) {
    if (!workspace) return;
    const item = workspace.readiness.find((r) => r.service.slug === serviceSlug);
    if (!item) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const att = item.matched_documents
        .filter((m) => m.status === 'READY' && m.document_id)
        .map((m) => ({
          requirement_key: m.requirement_key,
          document_id: m.document_id as string,
        }));
      const draft = await apiRequest<ApplicationSummary>(
        `/kendra/citizens/${workspace.citizen_id}/applications`,
        {
          method: 'POST',
          body: JSON.stringify({
            service_slug: serviceSlug,
            prefill_from_profile: true,
            consent_confirmed: true,
            consent_text: `In-person Seva Kendra consent (${user?.kendra_operator?.csc_code || 'CSC'}).`,
            attachments: att,
          }),
        },
      );
      const submitted = await apiRequest<ApplicationSummary>(
        `/kendra/applications/${draft.id}/submit`,
        { method: 'POST' },
      );
      setNotice(
        `Submitted ${submitted.service_name} — Reference ${submitted.reference_number} (${submitted.status}).`,
      );
      await loadSubmissions();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Assisted submission failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <VStack gap={6}>
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="normal">
            CSC / Seva Kendra Operator Desk
          </Heading>
          <Text color="secondary">
            {user?.kendra_operator
              ? `${user.kendra_operator.centre_name} · ${user.kendra_operator.csc_code} · ${user.kendra_operator.district}`
              : 'Assisted citizen intake counter'}
          </Text>
        </VStack>
        <Badge label="Seva Kendra Counter" variant="info" />
      </HStack>

      {error ? <Banner status="error" title={error} collapsible={false} /> : null}
      {notice ? <Banner status="success" title={notice} collapsible={false} /> : null}

      <Grid columns={{ minWidth: 300, max: 2 }} gap={4}>
        <Card padding={5}>
          <VStack gap={3}>
            <Heading level={4}>1A. Find Existing Citizen</Heading>
            <HStack gap={2} align="end">
              <TextInput
                label="Phone, email, or name"
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="+9198... or Asha"
              />
              <Button label="Lookup" variant="secondary" onClick={() => void handleLookup()} />
            </HStack>
            {matches.map((m) => (
              <HStack key={m.citizen_id} justify="between" align="center" gap={2}>
                <VStack gap={0}>
                  <Text weight="medium">{m.full_name || m.email}</Text>
                  <Text type="supporting" color="secondary">
                    {m.masked_phone || m.email} · {m.doc_count} docs
                  </Text>
                </VStack>
                <Button
                  label="Select"
                  size="sm"
                  variant="primary"
                  onClick={() => void openCitizenWorkspace(m.citizen_id)}
                />
              </HStack>
            ))}
          </VStack>
        </Card>

        <Card padding={5}>
          <VStack gap={3}>
            <Heading level={4}>1B. Walk-In Citizen Onboard (Consent + Demo OTP)</Heading>
            <TextInput
              label="Citizen full name"
              value={walkInName}
              onChange={setWalkInName}
              placeholder="e.g. Sunita Jadhav"
            />
            <HStack gap={2} wrap="wrap">
              <TextInput
                label="Mobile number"
                value={walkInPhone}
                onChange={setWalkInPhone}
                placeholder="+919822001122"
              />
              <TextInput
                label="OTP (demo: 000000)"
                value={walkInOtp}
                onChange={setWalkInOtp}
              />
            </HStack>
            <CheckboxInput
              label="Citizen is physically at counter and consents to Kendra assistance"
              value={consentChecked}
              onChange={setConsentChecked}
            />
            <Button
              label={busy ? 'Opening...' : 'Onboard & Open Counter Session'}
              variant="primary"
              isDisabled={!walkInName.trim() || !walkInPhone.trim() || !consentChecked || busy}
              onClick={() => void handleOnboardWalkIn()}
            />
          </VStack>
        </Card>
      </Grid>

      {workspace ? (
        <Card padding={6}>
          <VStack gap={5}>
            <HStack justify="between" align="center" wrap="wrap" gap={2}>
              <VStack gap={0.5}>
                <Heading level={3}>
                  Assisting: {workspace.profile.full_name || 'Walk-in Citizen'}
                </Heading>
                <Text color="secondary">
                  Profile {workspace.profile.completeness_percent}% complete ·{' '}
                  {workspace.documents.length} locker document(s) ·{' '}
                  {Object.keys(workspace.profile.verified_facts || {}).length} Officer-Verified claim(s)
                </Text>
              </VStack>
              <Badge label="Consent Recorded" variant="success" />
            </HStack>

            <Divider />

            <VStack gap={3}>
              <Heading level={4}>2. Scan / Upload Citizen Document</Heading>
              <HStack gap={3} wrap="wrap" align="end">
                <Selector
                  label="Category"
                  value={docType}
                  onChange={(v) => setDocType(v || 'AUTO')}
                  options={DOC_TYPES}
                />
                {docType === 'OTHER' ? (
                  <TextInput
                    label="Custom document name"
                    value={customLabel}
                    onChange={setCustomLabel}
                    placeholder="e.g. Ration Card / Salary Slip"
                  />
                ) : null}
                <label>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    disabled={busy}
                    onChange={(e) => void handleKendraUpload(e)}
                  />
                </label>
              </HStack>

              {lastUpload ? (
                <Banner
                  status="info"
                  title={`Extracted from ${lastUpload.document.original_filename} (${lastUpload.document.document_type})`}
                  description={`Confirm facts before submitting: ${Object.keys(lastUpload.profile_diff).join(', ') || 'No new profile diffs'}`}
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

              {workspace.documents
                .filter((d) => d.extraction?.review_status === 'PENDING')
                .map((pendingDoc) => (
                  <HStack key={pendingDoc.id} justify="between" align="center" gap={2}>
                    <Text type="supporting">
                      Pending confirmation: {pendingDoc.custom_label || pendingDoc.original_filename}
                    </Text>
                    <Button
                      label="Confirm fields"
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleConfirmExtraction(pendingDoc.id)}
                    />
                  </HStack>
                ))}
            </VStack>

            <Divider />

            <VStack gap={3}>
              <Heading level={4}>3. Ready Schemes & Assisted 1-Tap Submit</Heading>
              <Grid columns={{ minWidth: 260, max: 2 }} gap={3}>
                {workspace.readiness.map((item) => (
                  <Card key={item.service.id} padding={4} variant="muted">
                    <VStack gap={2}>
                      <HStack justify="between" align="center" gap={2}>
                        <Text weight="semibold">{item.service.name}</Text>
                        <Badge
                          label={item.ready_to_apply ? 'Ready' : item.outcome}
                          variant={item.ready_to_apply ? 'success' : 'warning'}
                        />
                      </HStack>
                      <Text type="supporting" color="secondary">
                        {item.summary}
                      </Text>
                      <Button
                        label="Submit via Seva Kendra"
                        size="sm"
                        variant={item.ready_to_apply ? 'primary' : 'secondary'}
                        isDisabled={busy || !item.ready_to_apply}
                        onClick={() => void handleAssistedApply(item.service.slug)}
                      />
                    </VStack>
                  </Card>
                ))}
              </Grid>
            </VStack>
          </VStack>
        </Card>
      ) : null}

      <Card padding={5}>
        <VStack gap={3}>
          <Heading level={4}>Recent Counter Submissions &amp; Verification Slips</Heading>
          {submissions.length === 0 ? (
            <Text color="secondary">No applications submitted from this Kendra yet.</Text>
          ) : (
            submissions.map((app) => (
              <HStack key={app.id} justify="between" align="center" wrap="wrap" gap={2}>
                <VStack gap={0}>
                  <Text weight="medium">{app.service_name}</Text>
                  <Text type="supporting" color="secondary" className="kinodoc-mono">
                    {app.reference_number} · {app.status}
                  </Text>
                </VStack>
                <Button
                  label="Open Tracking Slip"
                  size="sm"
                  variant="secondary"
                  href={`/verify/${app.reference_number}`}
                  as={Link}
                />
              </HStack>
            ))
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
