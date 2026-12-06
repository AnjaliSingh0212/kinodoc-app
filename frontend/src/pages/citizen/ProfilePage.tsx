import { useEffect, useState, type FormEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ApiError, apiRequest } from '../../api/client';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type { CitizenProfileResponse } from '../../types/api';

export function ProfilePage() {
  const [profile, setProfile] = useState<CitizenProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  async function loadProfile() {
    setLoading(true);
    setError(null);
    try {
      const p = await apiRequest<CitizenProfileResponse>('/profile');
      setProfile(p);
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
    } catch {
      setError('Could not load citizen profile.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProfile();
  }, []);

  async function saveProfile() {
    setSaving(true);
    setSaveMessage(null);
    setError(null);
    try {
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
        }),
      });
      setProfile(updated);
      setSaveMessage('Profile saved and available for consented application prefill.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  }

  async function revokeConsent(consentId: string) {
    try {
      await apiRequest(`/profile/consents/${consentId}/revoke`, { method: 'POST' });
      await loadProfile();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not revoke consent.');
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void saveProfile();
  }

  if (loading) return <LoadingSkeleton rows={3} />;
  if (error && !profile) return <ErrorRetryCard message={error} onRetry={loadProfile} />;
  if (!profile) return null;

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={2} weight="normal">
          Reusable Citizen Profile
        </Heading>
        <Text color="secondary">
          Verify your details once and reuse them across services with recorded consent.
        </Text>
      </VStack>

      <Card padding={5}>
        <VStack gap={2}>
          <HStack justify="between" align="center">
            <Text weight="semibold">Profile completeness</Text>
            <Text hasTabularNumbers weight="semibold">
              {profile.completeness_percent}%
            </Text>
          </HStack>
          <ProgressBar
            label="Profile completeness"
            isLabelHidden
            value={profile.completeness_percent}
            variant={profile.completeness_percent === 100 ? 'success' : 'accent'}
          />
          {profile.missing_fields.length > 0 ? (
            <Text type="supporting" color="secondary">
              Missing: {profile.missing_fields.join(', ')}
            </Text>
          ) : null}
        </VStack>
      </Card>

      {saveMessage ? <Banner status="success" title={saveMessage} collapsible={false} /> : null}
      {error ? <Banner status="error" title={error} collapsible={false} /> : null}

      <Card padding={6}>
        <form onSubmit={handleSubmit}>
          <VStack gap={4}>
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

            <Selector
              label="Preferred assistant language"
              value={language}
              onChange={(v) => setLanguage((v as 'en' | 'hi' | 'mr') || 'en')}
              options={[
                { value: 'en', label: 'English' },
                { value: 'hi', label: 'Hindi' },
                { value: 'mr', label: 'Marathi' },
              ]}
            />

            <HStack justify="end">
              <Button
                label={saving ? 'Saving...' : 'Save profile'}
                variant="primary"
                isLoading={saving}
                onClick={() => void saveProfile()}
              />
            </HStack>
          </VStack>
        </form>
      </Card>

      <Card padding={6}>
        <VStack gap={4}>
          <Heading level={4}>Recorded Consent Ledger</Heading>
          {profile.consents.length === 0 ? (
            <Text color="secondary">No consent records yet.</Text>
          ) : (
            profile.consents.map((c) => (
              <HStack key={c.id} justify="between" align="center" wrap="wrap" gap={3}>
                <VStack gap={0.5} maxWidth={620}>
                  <HStack gap={2} align="center">
                    <Badge label={c.scope} variant="neutral" />
                    <Badge
                      label={c.revoked_at ? 'Revoked' : 'Active'}
                      variant={c.revoked_at ? 'warning' : 'success'}
                    />
                  </HStack>
                  <Text type="supporting" color="secondary">
                    {c.consent_text}
                  </Text>
                </VStack>
                {!c.revoked_at ? (
                  <Button
                    label="Revoke"
                    size="sm"
                    variant="ghost"
                    onClick={() => void revokeConsent(c.id)}
                  />
                ) : null}
              </HStack>
            ))
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
