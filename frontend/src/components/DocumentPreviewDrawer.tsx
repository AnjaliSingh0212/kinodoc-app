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
import { DataRow } from './ui/KinodocPrimitives';
import type { DocumentSummary } from '../types/api';
import {
  formatDocKey,
  formatFieldLabel,
  formatProcessingStatus,
} from '../utils/formatters';

export function DocumentPreviewDrawer({
  doc,
  onClose,
}: {
  doc: DocumentSummary | null;
  onClose: () => void;
}) {
  const [blobEntry, setBlobEntry] = useState<{ id: string; url: string } | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);

  const docId = doc?.id ?? null;

  useEffect(() => {
    let urlToRevoke: string | null = null;
    let cancelled = false;
    if (!docId) return;

    void fetchAuthorizedBlobUrl(`/documents/${docId}/file`)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        urlToRevoke = url;
        setBlobEntry({ id: docId, url });
        setFailedId((prev) => (prev === docId ? null : prev));
      })
      .catch(() => {
        if (!cancelled) {
          setFailedId(docId);
        }
      });

    return () => {
      cancelled = true;
      if (urlToRevoke) {
        const toRevoke = urlToRevoke;
        window.setTimeout(() => URL.revokeObjectURL(toRevoke), 1000);
      }
    };
  }, [docId]);

  const blobUrl = blobEntry && docId && blobEntry.id === docId ? blobEntry.url : null;
  const isError = Boolean(docId && failedId === docId && !blobUrl);
  const loading = Boolean(docId && !blobUrl && !isError);

  const title =
    doc?.custom_label || doc?.document_subtype || doc?.original_filename || 'Document Preview';

  const extractedEntries =
    doc?.extraction?.normalized_data
      ? Object.entries(doc.extraction.normalized_data).filter(([, v]) => v !== null && v !== '')
      : [];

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
            <VStack gap={0}>
              <Heading level={4}>{title}</Heading>
              <Text type="supporting" color="secondary">
                {doc.original_filename} · {formatDocKey(doc.document_type)}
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
            <Badge label={formatProcessingStatus(doc.processing_status)} variant="neutral" />
          </HStack>

          <Divider />

          {loading ? (
            <Text color="secondary">Loading secure document preview...</Text>
          ) : blobUrl ? (
            <div className="kd-preview-tray">
              {doc.mime_type === 'application/pdf' ? (
                <iframe
                  key={doc.id}
                  title={title}
                  src={blobUrl}
                  style={{
                    width: '100%',
                    height: 360,
                    border: '1px solid var(--color-border)',
                    borderRadius: 10,
                    backgroundColor: '#ffffff',
                  }}
                />
              ) : (
                <img
                  key={doc.id}
                  src={blobUrl}
                  alt={title}
                  style={{
                    display: 'block',
                    marginInline: 'auto',
                    maxWidth: '100%',
                    maxHeight: 360,
                    objectFit: 'contain',
                    borderRadius: 10,
                  }}
                />
              )}
            </div>
          ) : (
            <Banner status="error" title="Preview unavailable" collapsible={false} />
          )}

          {extractedEntries.length > 0 ? (
            <VStack gap={2}>
              <Text weight="semibold" style={{ fontSize: 14 }}>
                Extracted Facts
              </Text>
              <div
                style={{
                  borderRadius: 12,
                  border: '1px solid var(--color-border)',
                  overflow: 'hidden',
                }}
              >
                {extractedEntries.map(([k, v]) => (
                  <DataRow
                    key={k}
                    title={formatFieldLabel(k)}
                    trailing={
                      <Text weight="medium">
                        {k === 'document_type' ? formatDocKey(String(v)) : String(v)}
                      </Text>
                    }
                  />
                ))}
              </div>
            </VStack>
          ) : null}
        </VStack>
      ) : null}
    </Drawer>
  );
}
