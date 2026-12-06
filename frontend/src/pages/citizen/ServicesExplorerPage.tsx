import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  ArrowClockwise,
  ArrowSquareOut,
  CaretDown,
  CaretUp,
  CheckCircle,
  Scales,
  SlidersHorizontal,
  WarningCircle,
  XCircle,
} from '@phosphor-icons/react';
import { ApiError, apiRequest } from '../../api/client';
import { BezelFrame, DataRow, PillCtaButton } from '../../components/ui/KinodocPrimitives';
import { EmptyState, ErrorRetryCard, LoadingSkeleton } from '../../components/states/SystemStates';
import type {
  EligibilityCheckResponse,
  ServiceReadinessItem,
  ServiceSummary,
} from '../../types/api';
import { cleanSchemeTitle, formatDocList, formatRuleLabel } from '../../utils/formatters';

export function ServicesExplorerPage() {
  const [services, setServices] = useState<ServiceSummary[]>([]);
  const [readinessBySlug, setReadinessBySlug] = useState<Record<string, ServiceReadinessItem>>({});
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [readyOnly, setReadyOnly] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [eligibility, setEligibility] = useState<EligibilityCheckResponse | null>(null);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [overrideIncome, setOverrideIncome] = useState('');
  const [overrideResidency, setOverrideResidency] = useState('');
  const [checkingSlug, setCheckingSlug] = useState<string | null>(null);
  const [verifyingSlug, setVerifyingSlug] = useState<string | null>(null);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const eligibilityRef = useRef<HTMLDivElement | null>(null);

  const fetchCatalogSnapshot = useCallback(async () => {
    const [res, readyRes] = await Promise.all([
      apiRequest<{ items: ServiceSummary[] }>('/services'),
      apiRequest<{ items: ServiceReadinessItem[] }>('/services/readiness').catch(() => ({
        items: [] as ServiceReadinessItem[],
      })),
    ]);
    const map: Record<string, ServiceReadinessItem> = {};
    for (const item of readyRes.items) {
      map[item.service.slug] = item;
    }
    return { items: res.items, readinessMap: map };
  }, []);

  const applyCatalogSnapshot = useCallback(
    (snap: { items: ServiceSummary[]; readinessMap: Record<string, ServiceReadinessItem> }) => {
      setServices(snap.items);
      setReadinessBySlug(snap.readinessMap);
      setSelectedSlug((prev) => prev || (snap.items.length > 0 ? snap.items[0].slug : null));
    },
    [],
  );

  const handleRetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      applyCatalogSnapshot(await fetchCatalogSnapshot());
    } catch {
      setError('Could not load government services catalog.');
    } finally {
      setLoading(false);
    }
  }, [applyCatalogSnapshot, fetchCatalogSnapshot]);

  useEffect(() => {
    let active = true;
    void fetchCatalogSnapshot()
      .then((snap) => {
        if (active) applyCatalogSnapshot(snap);
      })
      .catch(() => {
        if (active) setError('Could not load government services catalog.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyCatalogSnapshot, fetchCatalogSnapshot]);

  async function runEligibilityCheck(slug: string) {
    setSelectedSlug(slug);
    setCheckingSlug(slug);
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
      window.setTimeout(() => {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        eligibilityRef.current?.scrollIntoView({
          behavior: reduced ? 'auto' : 'smooth',
          block: 'nearest',
        });
      }, 60);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Eligibility evaluation failed.');
    } finally {
      setCheckingSlug(null);
    }
  }

  async function refreshSources(slug: string) {
    setVerifyingSlug(slug);
    setRefreshMsg(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        fallback_used: boolean;
        message?: string;
      }>(`/services/${slug}/refresh-sources`, { method: 'POST' });
      setRefreshMsg(
        res.ok
          ? 'Official source verified cleanly.'
          : res.message || 'Using configured baseline source metadata.',
      );
      applyCatalogSnapshot(await fetchCatalogSnapshot());
    } catch {
      setRefreshMsg('Live source refresh unavailable; using configured catalog reference.');
    } finally {
      setVerifyingSlug(null);
    }
  }

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const svc of services) {
      counts.set(svc.category, (counts.get(svc.category) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [services]);

  const readyTotal = useMemo(
    () => Object.values(readinessBySlug).filter((r) => r.ready_to_apply).length,
    [readinessBySlug],
  );

  const visibleServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter((s) => {
      if (activeCategory !== 'ALL' && s.category !== activeCategory) return false;
      if (readyOnly && !readinessBySlug[s.slug]?.ready_to_apply) return false;
      if (!q) return true;
      const reqSummary = formatDocList(s.active_rule?.required_documents || [], 6).toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        reqSummary.includes(q)
      );
    });
  }, [services, activeCategory, readyOnly, readinessBySlug, search]);

  if (loading) return <LoadingSkeleton name="services-explorer" rows={3} />;

  return (
    <VStack data-boneyard="services-explorer" gap={6}>
      {/* Page Header & Readiness Summary */}
      <HStack justify="between" align="end" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading level={2} weight="medium">
            Schemes &amp; Eligibility Checker
          </Heading>
          <Text color="secondary">
            Official scheme eligibility requirements checked directly against your Digital Locker.
          </Text>
        </VStack>
        <Badge
          label={`${readyTotal} Ready · ${services.length} Total`}
          variant={readyTotal > 0 ? 'success' : 'info'}
        />
      </HStack>

      {/* Search + Category Filter Strip */}
      <VStack gap={3}>
        <TextInput
          type="search"
          label="Search services"
          isLabelHidden
          placeholder="Search schemes, departments, or required documents..."
          value={search}
          onChange={setSearch}
        />

        <div className="kd-filter-pills" role="tablist" aria-label="Filter schemes by category">
          <button
            type="button"
            className={`kd-pill-chip ${activeCategory === 'ALL' && !readyOnly ? 'kd-pill-chip--active' : ''}`}
            onClick={() => {
              setActiveCategory('ALL');
              setReadyOnly(false);
            }}
          >
            All ({services.length})
          </button>

          {readyTotal > 0 ? (
            <button
              type="button"
              className={`kd-pill-chip ${readyOnly ? 'kd-pill-chip--active' : ''}`}
              onClick={() => setReadyOnly((prev) => !prev)}
            >
              1-Tap Ready ({readyTotal})
            </button>
          ) : null}

          {categories.map(([cat, count]) => (
            <button
              key={cat}
              type="button"
              className={`kd-pill-chip ${activeCategory === cat ? 'kd-pill-chip--active' : ''}`}
              onClick={() => setActiveCategory((prev) => (prev === cat ? 'ALL' : cat))}
            >
              {cat} ({count})
            </button>
          ))}
        </div>
      </VStack>

      {error ? <ErrorRetryCard message={error} onRetry={handleRetry} /> : null}
      {refreshMsg ? <Banner status="info" title={refreshMsg} collapsible={false} /> : null}

      {/* Scannable Bento Scheme Cards */}
      {visibleServices.length === 0 ? (
        <EmptyState
          title="No schemes match those filters"
          description="Try clearing the search query or switching category filters to browse all catalog schemes."
          action={
            <Button
              label="Clear filters"
              variant="secondary"
              onClick={() => {
                setSearch('');
                setActiveCategory('ALL');
                setReadyOnly(false);
              }}
            />
          }
        />
      ) : (
        <Grid columns={{ minWidth: 300, max: 3 }} gap={4}>
          {visibleServices.map((svc) => {
            const ready = readinessBySlug[svc.slug];
            const isSelected = selectedSlug === svc.slug;
            const isReady = Boolean(ready?.ready_to_apply);
            const isCheckingThis = checkingSlug === svc.slug;
            const reqDocs = svc.active_rule?.required_documents || [];
            const matchedCount = ready
              ? ready.matched_documents.filter((m) => m.status === 'READY').length
              : 0;
            const cardClasses = [
              'kd-scheme-card',
              isReady ? 'kd-scheme-card--ready' : '',
              isSelected ? 'kd-scheme-card--selected' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <div key={svc.id} className={cardClasses}>
                <VStack gap={3}>
                  <HStack justify="between" align="center" gap={2}>
                    <HStack gap={1} align="center" wrap="wrap">
                      <Badge label={svc.category} variant="neutral" />
                      {ready ? (
                        <Badge
                          label={ready.ready_to_apply ? 'Ready in 1 Tap' : ready.outcome}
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
                    <Text
                      type="supporting"
                      color="secondary"
                      className="kinodoc-mono"
                      style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                      hasTabularNumbers
                    >
                      {svc.active_rule?.version || 'v1.0'}
                    </Text>
                  </HStack>

                  <VStack gap={1}>
                    <Text weight="semibold" style={{ fontSize: 15.5, lineHeight: 1.3 }} maxLines={2}>
                      {cleanSchemeTitle(svc.name)}
                    </Text>
                    <Text type="supporting" color="secondary" maxLines={1}>
                      {svc.department}
                    </Text>
                  </VStack>

                  <Text type="supporting" color="secondary" maxLines={2} style={{ lineHeight: 1.45 }}>
                    {svc.description}
                  </Text>
                </VStack>

                <VStack gap={3}>
                  <VStack
                    gap={1}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 10,
                      backgroundColor: '#f8fafc',
                      border: '1px solid rgba(15, 23, 42, 0.05)',
                    }}
                  >
                    <HStack justify="between" align="center" gap={2}>
                      <Text type="supporting" color="secondary" weight="medium">
                        Required Proof
                      </Text>
                      {ready ? (
                        <Text
                          type="supporting"
                          weight="semibold"
                          color={isReady ? undefined : 'secondary'}
                          style={isReady ? { color: 'var(--color-text-success)' } : undefined}
                          hasTabularNumbers
                        >
                          {matchedCount}/{ready.matched_documents.length} matched
                        </Text>
                      ) : null}
                    </HStack>
                    <Text type="supporting" maxLines={1}>
                      {formatDocList(reqDocs, 2)}
                    </Text>
                  </VStack>

                  {svc.source_url ? (
                    <HStack justify="between" align="center" gap={2}>
                      <a
                        href={svc.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="kd-subtle-action-link"
                      >
                        <ArrowSquareOut size={13} weight="light" />
                        <span>Official Gazette / Source</span>
                      </a>
                      <button
                        type="button"
                        className="kd-subtle-action-link"
                        disabled={verifyingSlug === svc.slug}
                        onClick={() => void refreshSources(svc.slug)}
                      >
                        <ArrowClockwise size={13} weight="light" />
                        <span>{verifyingSlug === svc.slug ? 'Checking...' : 'Verify'}</span>
                      </button>
                    </HStack>
                  ) : null}

                  <Divider />

                  <HStack justify="between" align="center" gap={2} wrap="wrap">
                    <Button
                      label={isCheckingThis ? 'Checking...' : 'Check rules'}
                      variant="secondary"
                      size="sm"
                      icon={<Scales size={14} weight="light" />}
                      isLoading={isCheckingThis}
                      onClick={() => void runEligibilityCheck(svc.slug)}
                    />
                    <PillCtaButton
                      label={isReady ? '1-Tap Apply' : 'Apply'}
                      to={`/citizen/apply?service=${svc.slug}`}
                      variant={isReady ? 'accent' : 'dark'}
                    />
                  </HStack>
                </VStack>
              </div>
            );
          })}
        </Grid>
      )}

      {/* Compact Collapsible What-If Override Simulator */}
      <div className="kd-surface-card">
        <button
          type="button"
          onClick={() => setSimulatorOpen((prev) => !prev)}
          aria-expanded={simulatorOpen}
          style={{
            display: 'flex',
            width: '100%',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <HStack gap={2} align="center">
            <SlidersHorizontal size={16} weight="light" color="var(--color-accent)" />
            <Text weight="semibold">What-If Income &amp; Residency Simulator</Text>
            <Text type="supporting" color="secondary">
              (Test rule thresholds without altering your Citizen Card)
            </Text>
          </HStack>
          {simulatorOpen ? (
            <CaretUp size={15} weight="light" color="var(--color-text-secondary)" />
          ) : (
            <CaretDown size={15} weight="light" color="var(--color-text-secondary)" />
          )}
        </button>

        {simulatorOpen ? (
          <>
            <Divider />
            <HStack gap={4} wrap="wrap" align="end" padding={5}>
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
                  label="Re-run rule check"
                  variant="secondary"
                  isLoading={checkingSlug === selectedSlug}
                  onClick={() => void runEligibilityCheck(selectedSlug)}
                />
              ) : null}
            </HStack>
          </>
        ) : null}
      </div>

      {/* Double-Bezel Eligibility Breakdown Panel */}
      {eligibility ? (
        <div ref={eligibilityRef} id="eligibility-panel">
          <BezelFrame>
            <VStack gap={4} padding={6}>
              <HStack justify="between" align="center" wrap="wrap" gap={3}>
                <VStack gap={0}>
                  <Text type="supporting" color="secondary" weight="semibold">
                    ELIGIBILITY CHECK
                  </Text>
                  <Heading level={3} weight="medium">
                    {cleanSchemeTitle(eligibility.service_name)}
                  </Heading>
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    Official policy edition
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

              <Text>{formatRuleLabel(eligibility.summary)}</Text>

              <div
                style={{
                  borderRadius: 14,
                  border: '1px solid var(--color-border)',
                  overflow: 'hidden',
                }}
              >
                {eligibility.rule_breakdown.map((item) => (
                  <DataRow
                    key={item.id}
                    leading={
                      item.status === 'PASS' ? (
                        <CheckCircle size={18} weight="fill" color="var(--color-text-success)" />
                      ) : item.status === 'FAIL' ? (
                        <XCircle size={18} weight="fill" color="var(--kd-alert-dot)" />
                      ) : (
                        <WarningCircle size={18} weight="fill" color="var(--kd-amber-ink)" />
                      )
                    }
                    title={formatRuleLabel(item.label)}
                    subtitle={
                      item.detail || item.actual_summary
                        ? formatRuleLabel(item.detail || item.actual_summary || '')
                        : undefined
                    }
                    trailing={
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
                    }
                  />
                ))}
              </div>

              {eligibility.missing_items.length > 0 ? (
                <Banner
                  status="warning"
                  title="Missing items preventing conclusive check"
                  description={eligibility.missing_items.map((m) => formatRuleLabel(m.reason)).join(' ')}
                  collapsible={false}
                />
              ) : null}

              <HStack justify="between" align="center" wrap="wrap" gap={3}>
                <Text type="supporting" color="secondary" style={{ maxWidth: 580 }}>
                  {eligibility.disclaimer}
                </Text>
                <PillCtaButton
                  label="Start Prefilled Application"
                  to={`/citizen/apply?service=${eligibility.service_slug}`}
                  variant="accent"
                />
              </HStack>
            </VStack>
          </BezelFrame>
        </div>
      ) : null}
    </VStack>
  );
}
