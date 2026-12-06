import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { VStack } from '@astryxdesign/core/Stack';
import { ApiError } from '../../api/client';
import { SyntheticDemoBanner } from '../../components/SyntheticDemoBanner';
import { SignIn1, type DemoAccountOption } from '../../components/ui/modern-stunning-sign-in';
import { useAuth } from '../../context/authState';

const DEMO_ACCOUNTS: DemoAccountOption[] = [
  {
    roleLabel: 'Citizen · Verified',
    name: 'Asha Deshmukh',
    email: 'asha.demo@demo.kinodoc.in',
    password: 'DemoCitizen@123',
  },
  {
    roleLabel: 'Citizen · Onboarding',
    name: 'Rohan Kulkarni',
    email: 'rohan.demo@demo.kinodoc.in',
    password: 'DemoCitizen@123',
  },
  {
    roleLabel: 'Officer · Desk',
    name: 'Meera Joshi',
    email: 'officer.demo@demo.kinodoc.in',
    password: 'DemoOfficer@123',
  },
  {
    roleLabel: 'Seva Kendra · CSC',
    name: 'Suresh Patil (VLE)',
    email: 'kendra.demo@demo.kinodoc.in',
    password: 'DemoKendra@123',
  },
];

export function LoginPage() {
  const [searchParams] = useSearchParams();
  const initialRoleHint = searchParams.get('role');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  async function submitCredentials(nextEmail: string, nextPassword: string) {
    setError(null);
    setIsSubmitting(true);
    try {
      const user = await login(nextEmail, nextPassword);
      const nextRoute =
        user.role === 'officer' ? '/officer' : user.role === 'operator' ? '/kendra' : '/citizen';
      navigate(nextRoute, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <VStack gap={0} minHeight="100dvh">
      <SyntheticDemoBanner />
      <SignIn1
        initialEmail={initialRoleHint === 'officer' ? 'officer.demo@demo.kinodoc.in' : ''}
        error={error}
        isSubmitting={isSubmitting}
        demoAccounts={DEMO_ACCOUNTS}
        onSubmitCredentials={submitCredentials}
      />
    </VStack>
  );
}
