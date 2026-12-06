import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Theme } from '@astryxdesign/core/theme';
import {
  ArrowRight,
  CheckCircle,
  FileText,
  Scales,
  UserCheck,
} from '@phosphor-icons/react';
import { apiRequest } from '../../api/client';
import { SyntheticDemoBanner } from '../../components/SyntheticDemoBanner';
import { useAuth } from '../../context/AuthContext';
import { kinodocTheme } from '../../themes/kinodoc';
import type { ServiceSummary } from '../../types/api';

export function LandingPage() {
  const { user } = useAuth();
  const [services, setServices] = useState<ServiceSummary[]>([]);

  useEffect(() => {
    void apiRequest<{ items: ServiceSummary[] }>('/services')
      .then((res) => setServices(res.items))
      .catch(() => setServices([]));
  }, []);

  const primaryHref = user ? (user.role === 'officer' ? '/officer' : '/citizen') : '/register';

  return (
    <VStack gap={0}>
      {/* Full-bleed dark editorial hero per dessign.md */}
      <Theme theme={kinodocTheme} mode="dark">
        <VStack
          paddingBlockEnd={10}
          style={{ backgroundColor: 'var(--color-background-surface)' }}
        >
          {/* Single-line navigation bar <= 80px */}
          <HStack
            justify="between"
            align="center"
            paddingBlock={4}
            className="kinodoc-container"
          >
            <HStack gap={3} align="center">
              <Heading level={4} weight="semibold">
                Kinodoc
              </Heading>
              <Badge label="PROTOTYPE" variant="neutral" />
            </HStack>
            <HStack gap={3} align="center">
              <Button label="Schemes" variant="ghost" href="#schemes" />
              <Button label="Sign in" variant="secondary" href="/login" as={Link} />
              <Button
                label={user ? 'Open portal' : 'Get started'}
                variant="primary"
                href={primaryHref}
                as={Link}
              />
            </HStack>
          </HStack>

          {/* Hero split: left copy (max 4 elements), right floating UI preview cards */}
          <VStack paddingBlock={8} className="kinodoc-container">
            <Grid columns={{ minWidth: 320, max: 2 }} gap={8} align="center">
              <VStack gap={5} maxWidth={540}>
                <Badge label="AI FOR PUBLIC SERVICES" variant="neutral" />
                <Heading level={1} type="display-1" weight="normal">
                  Verify once. Apply in minutes.
                </Heading>
                <Text color="secondary" type="large">
                  Reusable citizen records, deterministic eligibility checks, and structured
                  officer verification across every scheme.
                </Text>
                <HStack gap={3} wrap="wrap" paddingBlockStart={2}>
                  <Button
                    label={user ? 'Open portal' : 'Get started'}
                    variant="primary"
                    size="lg"
                    href={primaryHref}
                    as={Link}
                  />
                  <Button
                    label="Officer sign in"
                    variant="secondary"
                    size="lg"
                    href="/login?role=officer"
                    as={Link}
                  />
                </HStack>
              </VStack>

              {/* Layered dark UI mockup cards */}
              <VStack gap={4}>
                <Card padding={6} elevation="med">
                  <VStack gap={4}>
                    <HStack justify="between" align="center">
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">
                          Deterministic Rule Check
                        </Text>
                        <Heading level={4} weight="semibold">
                          Income Certificate (Demo)
                        </Heading>
                      </VStack>
                      <Badge label="Eligible" variant="success" />
                    </HStack>
                    <Divider />
                    <HStack justify="between" align="center">
                      <Text color="secondary">Rule Version</Text>
                      <Text hasTabularNumbers weight="medium">
                        v1.0-demo
                      </Text>
                    </HStack>
                    <HStack justify="between" align="center">
                      <Text color="secondary">Verified Threshold</Text>
                      <Text hasTabularNumbers weight="medium" className="kinodoc-status-up">
                        INR 2,40,000 / 8,00,000
                      </Text>
                    </HStack>
                  </VStack>
                </Card>

                <Card padding={5} elevation="low">
                  <HStack justify="between" align="center" gap={3}>
                    <HStack gap={3} align="center">
                      <FileText size={24} />
                      <VStack gap={0.5}>
                        <Text weight="semibold">Vault SHA-256 Standardized</Text>
                        <Text type="supporting" color="secondary">
                          3 required documents confirmed by citizen
                        </Text>
                      </VStack>
                    </HStack>
                    <CheckCircle size={22} className="kinodoc-status-up" />
                  </HStack>
                </Card>
              </VStack>
            </Grid>
          </VStack>
        </VStack>
      </Theme>

      <SyntheticDemoBanner />

      {/* Soft-gray 3-up feature band */}
      <VStack
        paddingBlock={10}
        style={{ backgroundColor: 'var(--color-background-surface)' }}
      >
        <VStack gap={8} className="kinodoc-container">
          <VStack gap={3} maxWidth={600}>
            <Heading level={2} type="display-2" weight="normal">
              Automation on both sides of the counter
            </Heading>
            <Text color="secondary" type="large">
              Citizens store records once with explicit consent; officers review clean evidence
              side by side.
            </Text>
          </VStack>

          <Grid columns={{ minWidth: 260, max: 3 }} gap={6}>
            <Card padding={6}>
              <VStack gap={3}>
                <UserCheck size={28} />
                <Heading level={4} weight="semibold">
                  Reusable Citizen Vault
                </Heading>
                <Text color="secondary">
                  Upload PDF or image documents once. SHA-256 duplicate checks and standardized
                  fields carry across applications with explicit consent.
                </Text>
              </VStack>
            </Card>
            <Card padding={6}>
              <VStack gap={3}>
                <Scales size={28} />
                <Heading level={4} weight="semibold">
                  Deterministic Eligibility
                </Heading>
                <Text color="secondary">
                  Versioned rules compute Eligible, Not Eligible, or Undetermined outcomes. AI
                  explains rules and extracts fields without deciding approvals.
                </Text>
              </VStack>
            </Card>
            <Card padding={6}>
              <VStack gap={3}>
                <FileText size={28} />
                <Heading level={4} weight="semibold">
                  Officer Review Workspace
                </Heading>
                <Text color="secondary">
                  Compare original uploads, AI findings, and rule checks in one split pane. Issue
                  corrections or final decisions with full audit trails.
                </Text>
              </VStack>
            </Card>
          </Grid>
        </VStack>
      </VStack>

      {/* Live scheme rows on crisp white canvas */}
      <VStack id="schemes" paddingBlock={10}>
        <VStack gap={6} className="kinodoc-container">
          <VStack gap={2} maxWidth={620}>
            <Heading level={2} type="display-3" weight="normal">
              Synthetic demonstration schemes
            </Heading>
            <Text color="secondary">
              Explore live rule versions and document requirements configured for this prototype.
            </Text>
          </VStack>

          <VStack gap={0}>
            {services.map((svc) => (
              <VStack key={svc.id} gap={0}>
                <HStack
                  justify="between"
                  align="center"
                  wrap="wrap"
                  gap={4}
                  paddingBlock={4}
                >
                  <VStack gap={1} maxWidth={560}>
                    <HStack gap={2} align="center">
                      <Heading level={4} weight="semibold">
                        {svc.name}
                      </Heading>
                      <Badge label={svc.category} variant="neutral" />
                    </HStack>
                    <Text color="secondary">{svc.description}</Text>
                  </VStack>
                  <HStack gap={4} align="center">
                    <VStack hAlign="end" gap={0.5}>
                      <Text type="supporting" color="secondary">
                        Rule version
                      </Text>
                      <Text hasTabularNumbers weight="medium">
                        {svc.active_rule?.version ?? 'v1.0-demo'}
                      </Text>
                    </VStack>
                    <Button
                      label="Check eligibility"
                      variant="secondary"
                      icon={<ArrowRight size={16} />}
                      href="/login"
                      as={Link}
                    />
                  </HStack>
                </HStack>
                <Divider />
              </VStack>
            ))}
          </VStack>
        </VStack>
      </VStack>

      {/* Dark CTA band */}
      <Theme theme={kinodocTheme} mode="dark">
        <VStack
          paddingBlock={10}
          style={{ backgroundColor: 'var(--color-background-surface)' }}
        >
          <VStack gap={5} hAlign="center" className="kinodoc-container">
            <Heading level={2} type="display-2" weight="normal" justify="center">
              Start an application or inspect the review queue
            </Heading>
            <VStack maxWidth={560}>
              <Text color="secondary" justify="center">
                Sign in with one-click synthetic demo accounts for citizens and officers.
              </Text>
            </VStack>
            <Button label="Open sign in" variant="primary" size="lg" href="/login" as={Link} />
          </VStack>
        </VStack>
      </Theme>

      {/* Clean footer */}
      <VStack paddingBlock={6} className="kinodoc-container">
        <HStack justify="between" align="center" wrap="wrap" gap={3}>
          <Text type="supporting" color="secondary">
            Kinodoc Prototype. Synthetic demonstration records and fictional rules only.
          </Text>
          <Text type="supporting" color="secondary">
            Human officers retain final decision authority.
          </Text>
        </HStack>
      </VStack>
    </VStack>
  );
}
