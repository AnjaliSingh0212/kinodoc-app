import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer } from '@astryxdesign/core/Drawer';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { fetchAuthorizedBlobUrl } from '../api/client';
import type { DocumentSummary } from '../types/api';

export function DocumentPreviewDrawer({
  doc,
  onClose,
}: {
  doc: DocumentSummary | null;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let urlToRevoke: string | null = null;
    if (!doc) {
      setBlobUrl(null);
      return;
    }
    setLoading(true);
    void fetchAuthorizedBlobUrl(`/documents/${doc.id}/file`)
      .then((url) => {
        urlToRevoke = url;
        setBlobUrl(url);
      })
      .catch(() => setBlobUrl(null))
      .finally(() => setLoading(false));

    return () => {
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    };
  }, [doc?.id]);

  const title = doc?.custom_label || doc?.document_subtype || doc?.original_filename || 'Document Preview';

  return (
    <Drawer
      isOpen={Boolean(doc)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      label="Document Preview"
      side="end"
      width={500}
    >
      {doc ? (
        <VStack gap={4} padding={2}>
          <HStack justify="between" align="center" gap={2} wrap="wrap">
            <VStack gap={0.5}>
              <Heading level={4}>{title}</Heading>
              <Text type="supporting" color="secondary" className="kinodoc-mono">
                {doc.original_filename} · {doc.document_type}
              </Text>
            </VStack>
            <Button label="Close" size="sm" variant="ghost" onClick={onClose} />
          </HStack>

          <HStack gap={2} wrap="wrap">
            {doc.verified_by_application_id ? (
              <Badge label="Officer-Verified" variant="success" />
            ) : (
              <Badge
                label={`Review: ${doc.extraction?.review_status || 'PENDING'}`}
                variant={doc.extraction?.review_status === 'PENDING' ? 'warning' : 'info'}
              />
            )}
            <Badge label={doc.processing_status} variant="neutral" />
          </HStack>

          <Divider />

          {loading ? (
            <Text color="secondary">Loading secure document preview...</Text>
          ) : blobUrl ? (
            doc.mime_type === 'application/pdf' ? (
              <iframe
                title={title}
                src={blobUrl}
                style={{
                  width: '100%',
                  height: 360,
                  border: '1px solid var(--color-border)',
                  borderRadius: 12,
                }}
              />
            ) : (
              <img
                src={blobUrl}
                alt={title}
                style={{
                  maxWidth: '100%',
                  maxHeight: 360,
                  objectFit: 'contain',
                  borderRadius: 12,
                  border: '1px solid var(--color-border)',
                }}
              />
            )
          ) : (
            <Banner status="error" title="Preview unavailable" collapsible={false} />
          )}

          {doc.extraction?.normalized_data &&
          Object.keys(doc.extraction.normalized_data).length > 0 ? (
            <VStack gap={2}>
              <Heading level={5}>Extracted Facts</Heading>
              {Object.entries(doc.extraction.normalized_data)
                .filter(([, v]) => v !== null && v !== '')
                .map(([k, v]) => (
                  <HStack key={k} justify="between" align="center" gap={2}>
                    <Text type="supporting" color="secondary">
                      {k.replace(/_/g, ' ')}
                    </Text>
                    <Text weight="medium">{String(v)}</Text>
                  </HStack>
                ))}
            </VStack>
          ) : null}
        </VStack>
      ) : null}
    </Drawer>
  );
}
