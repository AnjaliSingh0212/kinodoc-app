import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ApiError } from '../../api/client';
import { SyntheticDemoBanner } from '../../components/SyntheticDemoBanner';
import { useAuth } from '../../context/AuthContext';

const DEMO_ACCOUNTS = [
  {
    label: 'Citizen: Asha (Verified profile)',
    email: 'asha.demo@demo.kinodoc.in',
    password: 'DemoCitizen@123',
  },
  {
    label: 'Citizen: Rohan (Onboarding)',
    email: 'rohan.demo@demo.kinodoc.in',
    password: 'DemoCitizen@123',
  },
  {
    label: 'Officer: Meera (Reviewer)',
    email: 'officer.demo@demo.kinodoc.in',
    password: 'DemoOfficer@123',
  },
  {
    label: 'Seva Kendra: Suresh (CSC Counter)',
    email: 'kendra.demo@demo.kinodoc.in',
    password: 'DemoKendra@123',
  },
];

export function LoginPage() {
  const [searchParams] = useSearchParams();
  const initialRoleHint = searchParams.get('role');
  const [email, setEmail] = useState(
    initialRoleHint === 'officer' ? 'officer.demo@demo.kinodoc.in' : '',
  );
  const [password, setPassword] = useState('');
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

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitCredentials(email, password);
  }

  return (
    <VStack gap={0} minHeight="100dvh">
      <SyntheticDemoBanner />
      <Center minHeight="85vh" padding={4}>
        <Card maxWidth={460} width="100%" padding={8}>
          <form onSubmit={handleSubmit}>
            <VStack gap={5}>
              <HStack justify="between" align="center">
                <Button label="Home" variant="ghost" size="sm" href="/" as={Link} />
                <Badge label="CITIZEN & OFFICER ACCESS" variant="neutral" />
              </HStack>

              <VStack gap={1}>
                <Heading level={2} weight="normal">
                  Sign in to Kinodoc
                </Heading>
                <Text color="secondary">
                  Access your citizen document vault or officer review queue.
                </Text>
              </VStack>

              {error ? <Banner status="error" title={error} collapsible={false} /> : null}

              <TextInput
                type="email"
                label="Email address"
                value={email}
                onChange={setEmail}
                isRequired
              />
              <TextInput
                type="password"
                label="Password"
                value={password}
                onChange={setPassword}
                isRequired
              />

              <Button
                label={isSubmitting ? 'Signing in...' : 'Sign in'}
                variant="primary"
                width="100%"
                isLoading={isSubmitting}
                isDisabled={!email || !password}
                onClick={() => void submitCredentials(email, password)}
              />

              <Divider />

              <VStack gap={2}>
                <Text type="label" color="secondary">
                  Quick synthetic demo accounts
                </Text>
                {DEMO_ACCOUNTS.map((acct) => (
                  <Button
                    key={acct.email}
                    label={acct.label}
                    variant="secondary"
                    size="sm"
                    width="100%"
                    onClick={() => {
                      setEmail(acct.email);
                      setPassword(acct.password);
                      void submitCredentials(acct.email, acct.password);
                    }}
                  />
                ))}
              </VStack>

              <HStack justify="center" gap={2}>
                <Text color="secondary">New citizen?</Text>
                <Button label="Create account" variant="ghost" size="sm" href="/register" as={Link} />
              </HStack>
            </VStack>
          </form>
        </Card>
      </Center>
    </VStack>
  );
}
