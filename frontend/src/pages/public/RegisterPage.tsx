import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ApiError } from '../../api/client';
import { SyntheticDemoBanner } from '../../components/SyntheticDemoBanner';
import { useAuth } from '../../context/AuthContext';

export function RegisterPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [language, setLanguage] = useState<'en' | 'hi' | 'mr'>('en');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { register } = useAuth();
  const navigate = useNavigate();

  async function submitForm() {
    setError(null);
    setIsSubmitting(true);
    try {
      await register({
        email,
        password,
        full_name: fullName || undefined,
        phone: phone || undefined,
        preferred_language: language,
        accepted_terms: acceptedTerms,
      });
      navigate('/citizen/profile', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitForm();
  }

  return (
    <VStack gap={0} minHeight="100dvh">
      <SyntheticDemoBanner />
      <Center minHeight="85vh" padding={4}>
        <Card maxWidth={480} width="100%" padding={8}>
          <form onSubmit={handleSubmit}>
            <VStack gap={4}>
              <HStack justify="between" align="center">
                <Button label="Home" variant="ghost" size="sm" href="/" as={Link} />
                <Button label="Sign in" variant="ghost" size="sm" href="/login" as={Link} />
              </HStack>

              <VStack gap={1}>
                <Heading level={2} weight="normal">
                  Create citizen account
                </Heading>
                <Text color="secondary">
                  Build one reusable digital profile and document vault.
                </Text>
              </VStack>

              {error ? <Banner status="error" title={error} collapsible={false} /> : null}

              <TextInput
                label="Full name"
                value={fullName}
                onChange={setFullName}
                isOptional
              />
              <TextInput
                type="email"
                label="Email address"
                value={email}
                onChange={setEmail}
                isRequired
              />
              <TextInput
                type="tel"
                label="Mobile number"
                value={phone}
                onChange={setPhone}
                isOptional
              />
              <TextInput
                type="password"
                label="Password (min 8 characters)"
                value={password}
                onChange={setPassword}
                isRequired
              />
              <Selector
                label="Preferred language"
                value={language}
                onChange={(v) => setLanguage((v as 'en' | 'hi' | 'mr') || 'en')}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'hi', label: 'Hindi' },
                  { value: 'mr', label: 'Marathi' },
                ]}
              />
              <CheckboxInput
                label="I accept the synthetic prototype terms and consent notice"
                description="This demo uses synthetic data and is not an official government service."
                value={acceptedTerms}
                onChange={setAcceptedTerms}
                isRequired
              />

              <Button
                label={isSubmitting ? 'Creating account...' : 'Create account'}
                variant="primary"
                width="100%"
                isLoading={isSubmitting}
                isDisabled={!email || password.length < 8 || !acceptedTerms}
                onClick={() => void submitForm()}
              />
            </VStack>
          </form>
        </Card>
      </Center>
    </VStack>
  );
}
