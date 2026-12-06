import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  ArrowRight,
  Camera,
  CheckCircle,
  Compass,
  FilePlus,
  ShieldCheck,
  Trash,
  UserCheck,
} from '@phosphor-icons/react';
import { ApiError, apiRequest } from '../../api/client';
import { BezelFrame, DataRow, PillCtaButton } from '../../components/ui/KinodocPrimitives';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type { CitizenProfileResponse, DocumentSummary } from '../../types/api';
import { formatFieldLabel } from '../../utils/formatters';

const LANGUAGE_OPTIONS: Array<{ value: 'en' | 'hi' | 'mr'; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'mr', label: 'Marathi' },
];

const DEFAULT_AVATAR_PRESETS: Array<{
  id: string;
  label: string;
  bg: string;
  accent: string;
}> = [
  { id: 'preset:cobalt', label: 'Cobalt Civic', bg: '#0052ff', accent: '#bfdbfe' },
  { id: 'preset:navy', label: 'Midnight Trust', bg: '#0b162c', accent: '#93c5fd' },
  { id: 'preset:emerald', label: 'Verified Mint', bg: '#047857', accent: '#a7f3d0' },
  { id: 'preset:slate', label: 'Steel Slate', bg: '#334155', accent: '#cbd5e1' },
];

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'KD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function AvatarVisual({
  avatarUrl,
  fullName,
  size = 68,
}: {
  avatarUrl: string | null;
  fullName: string;
  size?: number;
}) {
  if (avatarUrl && avatarUrl.startsWith('data:image/')) {
    return (
      <img
        src={avatarUrl}
        alt={fullName || 'Citizen profile'}
        className="kd-avatar-circle"
        style={{ width: size, height: size }}
      />
    );
  }
  const preset =
    DEFAULT_AVATAR_PRESETS.find((p) => p.id === avatarUrl) || DEFAULT_AVATAR_PRESETS[0];
  return (
    <span
      className="kd-avatar-circle"
      style={{
        width: size,
        height: size,
        background: `linear-gradient(145deg, ${preset.bg} 0%, #0f172a 140%)`,
        color: '#ffffff',
        fontWeight: 700,
        fontSize: Math.round(size * 0.34),
        letterSpacing: '-0.02em',
        borderColor: preset.accent,
      }}
    >
      {getInitials(fullName || 'Kinodoc')}
    </span>
  );
}

async function resizeAvatarFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });
    const canvas = document.createElement('canvas');
    const dim = 192;
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing unavailable.');

    const srcMin = Math.min(img.width, img.height);
    const sx = Math.max(0, (img.width - srcMin) / 2);
    const sy = Math.max(0, (img.height - srcMin) / 2);
    ctx.drawImage(img, sx, sy, srcMin, srcMin, 0, 0, dim, dim);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ProfilePage() {
  const [profile, setProfile] = useState<CitizenProfileResponse | null>(null);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [avatarUrl, setAvatarUrl] = useState<string | null>('preset:cobalt');
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [annualIncome, setAnnualIncome] = useState('');
  const [stateName, setStateName] = useState('');
  const [district, setDistrict] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [pincode, setPincode] = useState('');
  const [residencyYears, setResidencyYears] = useState('');
  const [language, setLanguage] = useState<'en' | 'hi' | 'mr'>('en');

  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const applyProfileFields = useCallback((p: CitizenProfileResponse) => {
    setProfile(p);
    setAvatarUrl(p.avatar_url || 'preset:cobalt');
    setTermsAccepted(p.terms_accepted ?? true);
    setFullName(p.full_name || '');
    setDob(p.date_of_birth || '');
    setGender(p.gender || '');
    setAnnualIncome(p.annual_income_inr !== null ? String(p.annual_income_inr) : '');
    setStateName(p.state || '');
    setDistrict(p.district || '');
    setAddressLine(p.address_line || '');
    setPincode(p.pincode || '');
    setResidencyYears(p.residency_years !== null ? String(p.residency_years) : '');
    setLanguage((p.preferred_language as 'en' | 'hi' | 'mr') || 'en');
  }, []);

  const fetchSnapshot = useCallback(async () => {
    const [profRes, docsRes] = await Promise.all([
      apiRequest<CitizenProfileResponse>('/profile'),
      apiRequest<{ items: DocumentSummary[] }>('/documents'),
    ]);
    return { profile: profRes, docs: docsRes.items };
  }, []);

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await fetchSnapshot();
      applyProfileFields(snap.profile);
      setDocs(snap.docs);
    } catch {
      setError('Could not load citizen profile.');
    } finally {
      setLoading(false);
    }
  }, [applyProfileFields, fetchSnapshot]);

  useEffect(() => {
    let active = true;
    void fetchSnapshot()
      .then((snap) => {
        if (active) {
          applyProfileFields(snap.profile);
          setDocs(snap.docs);
        }
      })
      .catch(() => {
        if (active) setError('Could not load citizen profile.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyProfileFields, fetchSnapshot]);

  async function saveProfile(override?: { accept_terms?: boolean; avatar_url?: string | null }) {
    setSaving(true);
    setSaveMessage(null);
    setError(null);
    try {
      const nextAvatar =
        override && 'avatar_url' in override ? override.avatar_url : avatarUrl;
      const nextTerms = override?.accept_terms ?? termsAccepted;
      const updated = await apiRequest<CitizenProfileResponse>('/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: fullName || null,
          date_of_birth: dob || null,
          gender: gender || null,
          annual_income_inr: annualIncome ? Number(annualIncome) : null,
          state: stateName || null,
          district: district || null,
          address_line: addressLine || null,
          pincode: pincode || null,
          residency_years: residencyYears ? Number(residencyYears) : null,
          preferred_language: language,
          avatar_url: nextAvatar,
          accept_terms: nextTerms ? true : undefined,
        }),
      });
      applyProfileFields(updated);
      setSaveMessage('Profile photo, details, and consent saved for 1-Tap scheme prefill.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose a PNG, JPEG, or WebP profile image.');
      return;
    }
    try {
      const dataUrl = await resizeAvatarFile(file);
      setAvatarUrl(dataUrl);
      await saveProfile({ avatar_url: dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process profile photo.');
    }
  }

  async function revokeConsent(consentId: string) {
    setError(null);
    try {
      await apiRequest(`/profile/consents/${consentId}/revoke`, { method: 'POST' });
      const snap = await fetchSnapshot();
      applyProfileFields(snap.profile);
      setDocs(snap.docs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not revoke consent.');
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void saveProfile();
  }

  if (loading) return <LoadingSkeleton name="profile-setup" rows={3} />;
  if (error && !profile) return <ErrorRetryCard message={error} onRetry={handleRetry} />;
  if (!profile) return null;

  const verifiedFactsCount = Object.keys(profile.verified_facts || {}).length;
  const verifiedDocsCount = docs.filter((d) => Boolean(d.verified_by_application_id)).length;
  const step1Done = Boolean(profile.terms_accepted);
  const step2Done = profile.completeness_percent >= 80 && Boolean(avatarUrl);
  const step3Done = docs.length > 0;

  return (
    <VStack data-boneyard="profile-setup" gap={5}>
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="medium">
            Citizen Card &amp; Setup
          </Heading>
          <Text color="secondary">
            Complete your terms consent, profile photo, and reusable citizen details once.
          </Text>
        </VStack>
        <Link to="/citizen/vault" className="kd-inline-link">
          <span>Open Locker</span>
          <ArrowRight size={13} weight="bold" />
        </Link>
      </HStack>

      {/* New-User & Account Setup Stepper */}
      <div className="kd-setup-stepper" aria-label="Account setup steps">
        <div className={`kd-setup-step ${step1Done ? 'kd-setup-step--done' : 'kd-setup-step--active'}`}>
          <HStack justify="between" align="center" gap={2}>
            <ShieldCheck size={17} weight="light" color={step1Done ? '#047857' : '#0052ff'} />
            <Badge label={step1Done ? 'Agreed' : 'Step 1'} variant={step1Done ? 'success' : 'info'} />
          </HStack>
          <VStack gap={1}>
            <Text weight="semibold" style={{ fontSize: 13.5 }}>
              1. Terms &amp; Consent
            </Text>
            <Text type="supporting" color="secondary">
              Authorize reusable locker details across applications.
            </Text>
          </VStack>
          {!step1Done ? (
            <Button
              label="Agree Now"
              size="sm"
              variant="primary"
              isDisabled={saving}
              onClick={() => void saveProfile({ accept_terms: true })}
            />
          ) : null}
        </div>

        <div className={`kd-setup-step ${step2Done ? 'kd-setup-step--done' : step1Done ? 'kd-setup-step--active' : ''}`}>
          <HStack justify="between" align="center" gap={2}>
            <UserCheck size={17} weight="light" color={step2Done ? '#047857' : '#0052ff'} />
            <Badge
              label={step2Done ? 'Complete' : `${profile.completeness_percent}%`}
              variant={step2Done ? 'success' : 'warning'}
            />
          </HStack>
          <VStack gap={1}>
            <Text weight="semibold" style={{ fontSize: 13.5 }}>
              2. Photo &amp; Profile
            </Text>
            <Text type="supporting" color="secondary">
              Pick a portrait badge or photo and save your details.
            </Text>
          </VStack>
        </div>

        <div className={`kd-setup-step ${step3Done ? 'kd-setup-step--done' : step2Done ? 'kd-setup-step--active' : ''}`}>
          <HStack justify="between" align="center" gap={2}>
            <FilePlus size={17} weight="light" color={step3Done ? '#047857' : '#0052ff'} />
            <Badge
              label={verifiedDocsCount > 0 ? `${verifiedDocsCount} Verified` : `${docs.length} Uploaded`}
              variant={verifiedDocsCount > 0 ? 'success' : step3Done ? 'info' : 'warning'}
            />
          </HStack>
          <VStack gap={1}>
            <Text weight="semibold" style={{ fontSize: 13.5 }}>
              3. Document Verification
            </Text>
            <Text type="supporting" color="secondary">
              Upload ID or income proofs for officer verification.
            </Text>
          </VStack>
          <Link to="/citizen/vault" className="kd-inline-link">
            <span>Go to Locker</span>
            <ArrowRight size={12} weight="bold" />
          </Link>
        </div>

        <div className={`kd-setup-step ${step3Done && step2Done ? 'kd-setup-step--done' : ''}`}>
          <HStack justify="between" align="center" gap={2}>
            <Compass size={17} weight="light" color={step3Done ? '#047857' : '#64748b'} />
            <Badge label={step3Done && step2Done ? 'Ready' : 'Step 4'} variant={step3Done && step2Done ? 'success' : 'neutral'} />
          </HStack>
          <VStack gap={1}>
            <Text weight="semibold" style={{ fontSize: 13.5 }}>
              4. 1-Tap Schemes
            </Text>
            <Text type="supporting" color="secondary">
              Check eligible benefits and submit without retyping.
            </Text>
          </VStack>
          <Link to="/citizen/services" className="kd-inline-link">
            <span>Explore Schemes</span>
            <ArrowRight size={12} weight="bold" />
          </Link>
        </div>
      </div>

      {/* Double-Bezel Completeness & Officer-Verified Summary */}
      <BezelFrame>
        <VStack gap={4} padding={5}>
          <HStack justify="between" align="center" wrap="wrap" gap={4}>
            <HStack gap={3} align="center">
              <AvatarVisual avatarUrl={avatarUrl} fullName={fullName || profile.full_name || ''} size={64} />
              <VStack gap={1}>
                <HStack gap={2} align="center" wrap="wrap">
                  <Text weight="semibold" style={{ fontSize: 17 }}>
                    {fullName || profile.full_name || 'Complete Your Profile'}
                  </Text>
                  {verifiedFactsCount > 0 ? (
                    <Badge label={`${verifiedFactsCount} Officer-Verified`} variant="success" />
                  ) : null}
                </HStack>
                <Text type="supporting" color="secondary">
                  Card readiness: {profile.completeness_percent}% · {docs.length} locker document(s)
                </Text>
              </VStack>
            </HStack>

            <VStack gap={2} align="end">
              <HStack gap={2} align="center" wrap="wrap">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handlePhotoUpload(e)}
                  style={{ display: 'none' }}
                />
                <Button
                  label="Upload Photo"
                  size="sm"
                  variant="secondary"
                  icon={<Camera size={14} weight="light" />}
                  onClick={() => photoInputRef.current?.click()}
                />
                {avatarUrl?.startsWith('data:image/') ? (
                  <Button
                    label="Use Preset"
                    size="sm"
                    variant="ghost"
                    icon={<Trash size={14} weight="light" />}
                    onClick={() => {
                      setAvatarUrl('preset:cobalt');
                      void saveProfile({ avatar_url: 'preset:cobalt' });
                    }}
                  />
                ) : null}
              </HStack>
              <div className="kd-avatar-grid" aria-label="Default avatar styles">
                {DEFAULT_AVATAR_PRESETS.map((preset) => {
                  const active = avatarUrl === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.label}
                      aria-label={`Select ${preset.label} avatar`}
                      className={`kd-avatar-preset-btn ${active ? 'kd-avatar-preset-btn--active' : ''}`}
                      style={{
                        background: `linear-gradient(145deg, ${preset.bg} 0%, #0f172a 140%)`,
                        color: '#ffffff',
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                      onClick={() => setAvatarUrl(preset.id)}
                    >
                      {getInitials(fullName || profile.full_name || 'KD')}
                    </button>
                  );
                })}
              </div>
            </VStack>
          </HStack>

          <ProgressBar
            label="Profile completeness"
            isLabelHidden
            value={profile.completeness_percent}
            variant={profile.completeness_percent === 100 ? 'success' : 'accent'}
          />

          {profile.missing_fields.length > 0 ? (
            <Text type="supporting" color="secondary">
              Still needed: {profile.missing_fields.map(formatFieldLabel).join(', ')}
            </Text>
          ) : (
            <Text type="supporting" style={{ color: 'var(--color-text-success)' }}>
              All core profile fields are populated and ready for 1-Tap scheme prefill.
            </Text>
          )}
        </VStack>
      </BezelFrame>

      {saveMessage ? <Banner status="success" title={saveMessage} collapsible={false} /> : null}
      {error ? <Banner status="error" title={error} collapsible={false} /> : null}

      {/* Citizen Profile Form Surface */}
      <div className="kd-surface-card">
        <form onSubmit={handleSubmit}>
          <VStack gap={4} padding={6}>
            <Text weight="semibold" style={{ fontSize: 15 }}>
              Identity &amp; Eligibility Details
            </Text>
            <Grid columns={{ minWidth: 260, max: 2 }} gap={4}>
              <TextInput label="Full name" value={fullName} onChange={setFullName} />
              <TextInput
                label="Date of birth (YYYY-MM-DD)"
                value={dob}
                onChange={setDob}
                placeholder="1989-05-14"
              />
              <TextInput label="Gender" value={gender} onChange={setGender} isOptional />
              <TextInput
                label="Annual household income (INR)"
                value={annualIncome}
                onChange={setAnnualIncome}
                placeholder="240000"
              />
              <TextInput label="State" value={stateName} onChange={setStateName} />
              <TextInput label="District" value={district} onChange={setDistrict} />
              <TextInput label="Pincode" value={pincode} onChange={setPincode} />
              <TextInput
                label="Years of state residency"
                value={residencyYears}
                onChange={setResidencyYears}
              />
            </Grid>

            <TextArea
              label="Residential address"
              value={addressLine}
              onChange={setAddressLine}
              rows={2}
            />

            <VStack gap={2}>
              <Text type="label">Preferred assistant language</Text>
              <div className="kd-segmented-group" role="radiogroup" aria-label="Preferred language">
                {LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={language === opt.value}
                    className={`kd-segmented-btn ${language === opt.value ? 'kd-segmented-btn--active' : ''}`}
                    onClick={() => setLanguage(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </VStack>

            {!profile.terms_accepted ? (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 14px',
                  borderRadius: 12,
                  backgroundColor: '#eff5ff',
                  border: '1px solid rgba(0, 82, 255, 0.2)',
                  fontSize: 13,
                  color: '#0f172a',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  style={{ accentColor: '#0052ff' }}
                />
                <span>
                  I accept the Kinodoc Terms of Use and authorize verified profile reuse across schemes.
                </span>
              </label>
            ) : null}

            <HStack justify="end">
              <PillCtaButton
                label={saving ? 'Saving...' : 'Save Citizen Card'}
                variant="accent"
                submit
                isDisabled={saving}
                icon={<CheckCircle size={13} weight="bold" />}
              />
            </HStack>
          </VStack>
        </form>
      </div>

      {/* Hairline Recorded Consent Ledger */}
      <div className="kd-surface-card">
        <HStack justify="between" align="center" padding={4}>
          <Text weight="semibold" style={{ fontSize: 15 }}>
            Recorded Consent Ledger ({profile.consents.length})
          </Text>
          <Text type="supporting" color="secondary">
            Revoke consent at any time
          </Text>
        </HStack>
        <Divider />
        {profile.consents.length === 0 ? (
          <VStack padding={5}>
            <Text color="secondary">No consent records yet.</Text>
          </VStack>
        ) : (
          <VStack gap={0}>
            {profile.consents.map((c) => (
              <DataRow
                key={c.id}
                title={formatFieldLabel(c.scope)}
                subtitle={`${c.consent_text} · ${new Date(c.granted_at).toLocaleDateString()}`}
                trailing={
                  <HStack gap={2} align="center">
                    <Badge
                      label={c.revoked_at ? 'Revoked' : 'Active'}
                      variant={c.revoked_at ? 'warning' : 'success'}
                    />
                    {!c.revoked_at ? (
                      <Button
                        label="Revoke"
                        size="sm"
                        variant="ghost"
                        onClick={() => void revokeConsent(c.id)}
                      />
                    ) : null}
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
