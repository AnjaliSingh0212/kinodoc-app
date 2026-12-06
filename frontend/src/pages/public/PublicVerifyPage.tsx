import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ArrowLeft, Certificate, WarningCircle } from '@phosphor-icons/react';
import { apiRequest } from '../../api/client';
import { BezelFrame, DataRow } from '../../components/ui/KinodocPrimitives';
import { LoadingSkeleton } from '../../components/states/SystemStates';
import { cleanSchemeTitle } from '../../utils/formatters';

interface VerifyResult {
  reference_number: string;
  verified: boolean;
  status: string;
  service_name: string;
  department: string;
  citizen_initials: string;
  issued_at: string | null;
  expires_at: string | null;
  issued_document_sha256: string | null;
  disclaimer: string;
}

export function PublicVerifyPage() {
  const { referenceNumber } = useParams<{ referenceNumber: string }>();
  const [resolved, setResolved] = useState<{
    ref: string;
    data: VerifyResult | null;
    notFound: boolean;
  } | null>(null);

  useEffect(() => {
    if (!referenceNumber) return;
    let active = true;
    void apiRequest<VerifyResult>(`/public/verify/${encodeURIComponent(referenceNumber)}`)
      .then((data) => {
        if (active) setResolved({ ref: referenceNumber, data, notFound: false });
      })
      .catch(() => {
        if (active) setResolved({ ref: referenceNumber, data: null, notFound: true });
      });
    return () => {
      active = false;
    };
  }, [referenceNumber]);

  const loading = Boolean(referenceNumber && (!resolved || resolved.ref !== referenceNumber));
  const data = resolved && resolved.ref === referenceNumber ? resolved.data : null;
  const notFound = resolved && resolved.ref === referenceNumber ? resolved.notFound : false;

  return (
    <div style={{ maxWidth: 640, margin: '48px auto', padding: '0 20px' }}>
      <VStack gap={5}>
        <HStack justify="between" align="center" wrap="wrap" gap={2}>
          <HStack gap={2} align="center">
            <img
              src="/kinodoc-logo.png"
              alt=""
              width={28}
              height={28}
              className="kd-brand-logo-img"
            />
            <Heading level={2} weight="medium">
              Credential Verification Seal
            </Heading>
          </HStack>
          <Link to="/" className="kd-inline-link">
            <ArrowLeft size={13} weight="bold" />
            <span>Portal Home</span>
          </Link>
        </HStack>

        {loading ? (
          <LoadingSkeleton name="public-verify" rows={2} />
        ) : notFound || !data ? (
          <Banner
            status="error"
            title={`Reference "${referenceNumber}" was not found`}
            description="Check the application or certificate reference ID printed on the tracking slip."
            collapsible={false}
          />
        ) : (
          <div data-boneyard="public-verify">
          <BezelFrame>
            <VStack gap={0}>
              <div
                className={data.verified ? 'kd-cert-card' : undefined}
                style={
                  data.verified
                    ? { borderRadius: 0, border: 'none', borderBottom: '1px solid var(--kd-tile-mint-border)' }
                    : { padding: '18px 20px', backgroundColor: 'var(--kd-tile-amber)' }
                }
              >
                <HStack justify="between" align="center" wrap="wrap" gap={2}>
                  <HStack gap={2} align="center">
                    {data.verified ? (
                      <Certificate size={22} weight="light" color="var(--color-text-success)" />
                    ) : (
                      <WarningCircle size={22} weight="light" color="var(--kd-amber-ink)" />
                    )}
                    <VStack gap={0}>
                      <Text weight="semibold" style={{ fontSize: 16 }}>
                        {cleanSchemeTitle(data.service_name)}
                      </Text>
                      <Text type="supporting" color="secondary" className="kinodoc-mono">
                        {data.reference_number}
                      </Text>
                    </VStack>
                  </HStack>

                  <Badge
                    label={data.verified ? 'Verified & Approved' : data.status}
                    variant={data.verified ? 'success' : 'warning'}
                  />
                </HStack>
              </div>

              <DataRow title="Department" trailing={<Text weight="medium">{data.department}</Text>} />
              <DataRow
                title="Credential Holder"
                trailing={<Text weight="semibold">{data.citizen_initials}</Text>}
              />
              {data.issued_at ? (
                <DataRow
                  title="Issued At"
                  trailing={
                    <Text type="supporting" hasTabularNumbers>
                      {data.issued_at}
                    </Text>
                  }
                />
              ) : null}
              {data.expires_at ? (
                <DataRow
                  title="Valid Until"
                  trailing={
                    <Text type="supporting" hasTabularNumbers>
                      {data.expires_at}
                    </Text>
                  }
                />
              ) : null}
              {data.issued_document_sha256 ? (
                <DataRow
                  title="Verification Reference Code"
                  trailing={
                    <Text type="supporting" className="kinodoc-mono">
                      {data.issued_document_sha256.slice(0, 16)}
                    </Text>
                  }
                />
              ) : null}

              <Divider />
              <VStack padding={4}>
                <Text type="supporting" color="secondary">
                  Public verification page showing certificate authenticity only, with personal details kept private.
                </Text>
              </VStack>
            </VStack>
          </BezelFrame>
          </div>
        )}
      </VStack>
    </div>
  );
}
