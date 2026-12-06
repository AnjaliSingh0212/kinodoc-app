import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { apiRequest } from '../../api/client';
import { LoadingSkeleton } from '../../components/states/SystemStates';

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
  const [data, setData] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!referenceNumber) return;
    setLoading(true);
    setNotFound(false);
    void apiRequest<VerifyResult>(`/public/verify/${encodeURIComponent(referenceNumber)}`)
      .then(setData)
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [referenceNumber]);

  return (
    <div style={{ maxWidth: 640, margin: '48px auto', padding: '0 20px' }}>
      <VStack gap={5}>
        <HStack justify="between" align="center">
          <Heading level={2} weight="normal">
            Kinodoc Credential Verification
          </Heading>
          <Button label="Portal Home" variant="ghost" href="/" as={Link} />
        </HStack>

        {loading ? (
          <LoadingSkeleton rows={2} />
        ) : notFound || !data ? (
          <Banner
            status="error"
            title={`Reference "${referenceNumber}" was not found`}
            description="Check the application or certificate reference ID printed on the slip."
            collapsible={false}
          />
        ) : (
          <Card padding={6}>
            <VStack gap={4}>
              <HStack justify="between" align="center" wrap="wrap" gap={2}>
                <Text weight="semibold" className="kinodoc-mono">
                  {data.reference_number}
                </Text>
                <Badge
                  label={data.verified ? 'Verified & Approved' : data.status}
                  variant={data.verified ? 'success' : 'warning'}
                />
              </HStack>
              <Heading level={3}>{data.service_name}</Heading>
              <Text color="secondary">Department: {data.department}</Text>
              <Text>Holder: {data.citizen_initials}</Text>
              {data.issued_at ? <Text>Issued: {data.issued_at}</Text> : null}
              {data.expires_at ? <Text>Valid Until: {data.expires_at}</Text> : null}
              {data.issued_document_sha256 ? (
                <Text type="supporting" color="secondary" className="kinodoc-mono">
                  Certificate SHA-256: {data.issued_document_sha256}
                </Text>
              ) : null}
              <Text type="supporting" color="secondary">
                {data.disclaimer}
              </Text>
            </VStack>
          </Card>
        )}
      </VStack>
    </div>
  );
}
