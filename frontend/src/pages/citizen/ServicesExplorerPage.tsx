import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ArrowClockwise, ArrowRight, ArrowSquareOut, Scales } from '@phosphor-icons/react';
import { ApiError, apiRequest } from '../../api/client';
import { ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type {
  EligibilityCheckResponse,
  ServiceReadinessItem,
  ServiceSummary,
} from '../../types/api';

export function ServicesExplorerPage() {
  const [services, setServices] = useState<ServiceSummary[]>([]);
  const [readinessBySlug, setReadinessBySlug] = useState<Record<string, ServiceReadinessItem>>({});
  const [search, setSearch] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [eligibility, setEligibility] = useState<EligibilityCheckResponse | null>(null);
  const [overrideIncome, setOverrideIncome] = useState('');
  const [overrideResidency, setOverrideResidency] = useState('');
  const [checking, setChecking] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadServices() {
    setLoading(true);
    setError(null);
    try {
      const [res, readyRes] = await Promise.all([
        apiRequest<{ items: ServiceSummary[] }>('/services'),
        apiRequest<{ items: ServiceReadinessItem[] }>('/services/readiness').catch(() => ({
          items: [] as ServiceReadinessItem[],
        })),
      ]);
      setServices(res.items);
      const map: Record<string, ServiceReadinessItem> = {};
      for (const item of readyRes.items) {
        map[item.service.slug] = item;
      }
      setReadinessBySlug(map);
      if (res.items.length > 0 && !selectedSlug) {
        setSelectedSlug(res.items[0].slug);
      }
    } catch {
      setError('Could not load government services catalog.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadServices();
  }, []);

  async function runEligibilityCheck(slug: string) {
    setSelectedSlug(slug);
    setChecking(true);
    setError(null);
    setRefreshMsg(null);
    try {
      const overrides: Record<string, unknown> = {};
      if (overrideIncome.trim()) overrides.annual_income_inr = Number(overrideIncome.trim());
      if (overrideResidency.trim()) overrides.residency_years = Number(overrideResidency.trim());

      const res = await apiRequest<EligibilityCheckResponse>('/eligibility/check', {
        method: 'POST',
        body: JSON.stringify({ service_slug: slug, overrides }),
      });
      setEligibility(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Eligibility evaluation failed.');
    } finally {
      setChecking(false);
    }
  }

  async function refreshSources(slug: string) {
    setRefreshMsg(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        fallback_used: boolean;
        message?: string;
      }>(`/services/${slug}/refresh-sources`, { method: 'POST' });
      setRefreshMsg(
        res.ok
          ? 'Source reference verified via Olostep.'
          : res.message || 'Using configured baseline source metadata.',
      );
      await loadServices();
    } catch {
      setRefreshMsg('Source refresh unavailable; using configured catalog reference.');
    }
  }

  const visibleServices = services.filter(
    (s) =>
      !search.trim() ||
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.department.toLowerCase().includes(search.toLowerCase()),
  );

  if (loading) return <LoadingSkeleton rows={3} />;

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={2} weight="normal">
          Services &amp; Deterministic Eligibility Checker
        </Heading>
        <Text color="secondary">
          Rules are versioned and evaluated deterministically. Missing data yields Undetermined.
        </Text>
      </VStack>

      <TextInput
        type="search"
        label="Search services"
        isLabelHidden
        placeholder="Search schemes or departments..."
        value={search}
        onChange={setSearch}
      />

      {error ? <ErrorRetryCard message={error} onRetry={loadServices} /> : null}
      {refreshMsg ? <Banner status="info" title={refreshMsg} collapsible={false} /> : null}

      <Grid columns={{ minWidth: 300, max: 3 }} gap={5}>
        {visibleServices.map((svc) => {
          const ready = readinessBySlug[svc.slug];
          return (
          <Card
            key={svc.id}
            padding={6}
            variant={selectedSlug === svc.slug ? 'muted' : 'default'}
          >
            <VStack gap={3} justify="between" height="100%">
              <VStack gap={2}>
                <HStack justify="between" align="center" wrap="wrap" gap={2}>
                  <HStack gap={1.5} wrap="wrap">
                    <Badge label={svc.category} variant="neutral" />
                    {ready ? (
                      <Badge
                        label={ready.ready_to_apply ? 'Ready to Apply' : ready.outcome}
                        variant={
                          ready.ready_to_apply
                            ? 'success'
                            : ready.outcome === 'Not Eligible'
                              ? 'error'
                              : 'warning'
                        }
                      />
                    ) : null}
                  </HStack>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {svc.active_rule?.version || 'v1.0'}
                  </Text>
                </HStack>
                <Heading level={4}>{svc.name}</Heading>
                <Text type="supporting" color="secondary">
                  {svc.department}
                </Text>
                <Text color="secondary">{svc.description}</Text>
                <Text type="supporting" color="secondary">
                  Required documents:{' '}
                  {(svc.active_rule?.required_documents || []).join(', ') || 'None'}
                  {ready
                    ? ` (${ready.matched_documents.filter((m) => m.status === 'READY').length}/${ready.matched_documents.length} matched)`
                    : ''}
                </Text>
              </VStack>

              <VStack gap={2}>
                {svc.source_url ? (
                  <HStack gap={2} align="center">
                    <Button
                      label="Official reference"
                      size="sm"
                      variant="ghost"
                      icon={<ArrowSquareOut size={14} />}
                      href={svc.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                    <Button
                      label="Verify"
                      size="sm"
                      variant="ghost"
                      icon={<ArrowClockwise size={14} />}
                      onClick={() => void refreshSources(svc.slug)}
                    />
                  </HStack>
                ) : null}

                <HStack gap={2} wrap="wrap">
                  <Button
                    label={checking && selectedSlug === svc.slug ? 'Checking...' : 'Check eligibility'}
                    variant="secondary"
                    size="sm"
                    icon={<Scales size={14} />}
                    isLoading={checking && selectedSlug === svc.slug}
                    onClick={() => void runEligibilityCheck(svc.slug)}
                  />
                  <Button
                    label={ready?.ready_to_apply ? '1-Tap Apply' : 'Apply'}
                    variant="primary"
                    size="sm"
                    icon={<ArrowRight size={14} />}
                    href={`/citizen/apply?service=${svc.slug}`}
                    as={Link}
                  />
                </HStack>
              </VStack>
            </VStack>
          </Card>
          );
        })}
      </Grid>

      <Card padding={6}>
        <VStack gap={4}>
          <Heading level={4}>Optional Override Test Inputs (Without Saving Profile)</Heading>
          <HStack gap={4} wrap="wrap" align="end">
            <TextInput
              label="Test annual income (INR)"
              value={overrideIncome}
              onChange={setOverrideIncome}
              placeholder="e.g. 240000"
              isOptional
            />
            <TextInput
              label="Test residency years"
              value={overrideResidency}
              onChange={setOverrideResidency}
              placeholder="e.g. 18"
              isOptional
            />
            {selectedSlug ? (
              <Button
                label="Re-run check"
                variant="secondary"
                onClick={() => void runEligibilityCheck(selectedSlug)}
              />
            ) : null}
          </HStack>
        </VStack>
      </Card>

      {eligibility ? (
        <Card padding={6}>
          <VStack gap={4}>
            <HStack justify="between" align="center" wrap="wrap" gap={3}>
              <VStack gap={0.5}>
                <Heading level={3}>{eligibility.service_name}</Heading>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  Rule version: {eligibility.rule_version}
                </Text>
              </VStack>
              <Badge
                label={eligibility.outcome}
                variant={
                  eligibility.outcome === 'Eligible'
                    ? 'success'
                    : eligibility.outcome === 'Not Eligible'
                      ? 'error'
                      : 'warning'
                }
              />
            </HStack>

            <Text>{eligibility.summary}</Text>
            <Divider />

            <VStack gap={2}>
              <Text weight="semibold">Rule-by-Rule Breakdown</Text>
              {eligibility.rule_breakdown.map((item) => (
                <HStack key={item.id} justify="between" align="center" wrap="wrap" gap={2}>
                  <VStack gap={0}>
                    <Text>{item.label}</Text>
                    {item.detail ? (
                      <Text type="supporting" color="secondary">
                        {item.detail}
                      </Text>
                    ) : null}
                  </VStack>
                  <Badge
                    label={item.status}
                    variant={
                      item.status === 'PASS'
                        ? 'success'
                        : item.status === 'FAIL'
                          ? 'error'
                          : 'warning'
                    }
                  />
                </HStack>
              ))}
            </VStack>

            {eligibility.missing_items.length > 0 ? (
              <Banner
                status="warning"
                title="Missing items preventing conclusive check"
                description={eligibility.missing_items.map((m) => m.reason).join(' ')}
                collapsible={false}
              />
            ) : null}

            <Text type="supporting" color="secondary">
              {eligibility.disclaimer}
            </Text>

            <HStack justify="end">
              <Button
                label="Start prefilled application"
                variant="primary"
                icon={<ArrowRight size={16} />}
                href={`/citizen/apply?service=${eligibility.service_slug}`}
                as={Link}
              />
            </HStack>
          </VStack>
        </Card>
      ) : null}
    </VStack>
  );
}
