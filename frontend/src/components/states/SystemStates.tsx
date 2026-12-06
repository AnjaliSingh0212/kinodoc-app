import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Skeleton as BoneyardSkeleton } from 'boneyard-js/react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { Skeleton as AstryxSkeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import {
  ArrowCounterClockwise,
  FolderOpen,
  LockKey,
  MagnifyingGlass,
} from '@phosphor-icons/react';

function FallbackSkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <VStack gap={4} padding={4}>
      <AstryxSkeleton width="35%" height={28} radius={2} />
      {Array.from({ length: rows }).map((_, idx) => (
        <Card key={idx} padding={5}>
          <VStack gap={3}>
            <AstryxSkeleton width="45%" height={20} index={idx} />
            <AstryxSkeleton width="85%" height={14} index={idx + 1} />
            <AstryxSkeleton width="60%" height={14} index={idx + 2} />
          </VStack>
        </Card>
      ))}
    </VStack>
  );
}

export function LoadingSkeleton({ rows = 3, name }: { rows?: number; name?: string }) {
  const fallback = <FallbackSkeletonRows rows={rows} />;
  if (!name) return fallback;
  return (
    <BoneyardSkeleton name={name} loading fallback={fallback} select="viewport">
      {null}
    </BoneyardSkeleton>
  );
}

export function ErrorRetryCard({
  title = 'Service temporarily unavailable',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Banner
      status="error"
      title={title}
      description={message}
      collapsible={false}
      endContent={
        onRetry ? (
          <Button
            label="Retry"
            variant="secondary"
            size="sm"
            icon={<ArrowCounterClockwise size={16} />}
            onClick={onRetry}
          />
        ) : undefined
      }
    />
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card padding={8}>
      <Center>
        <VStack gap={3} hAlign="center" maxWidth={440}>
          <FolderOpen size={36} weight="regular" />
          <Heading level={4} justify="center">
            {title}
          </Heading>
          <Text color="secondary" justify="center">
            {description}
          </Text>
          {action ? <HStack paddingBlockStart={2}>{action}</HStack> : null}
        </VStack>
      </Center>
    </Card>
  );
}

export function AccessDenied({
  message = 'You do not have permission to view this portal surface.',
}: {
  message?: string;
}) {
  return (
    <Center minHeight="60vh">
      <Card maxWidth={480} padding={8}>
        <VStack gap={4} hAlign="center">
          <LockKey size={36} weight="regular" />
          <Heading level={2} justify="center">
            Access restricted
          </Heading>
          <Text color="secondary" justify="center">
            {message}
          </Text>
          <Button label="Return home" variant="primary" href="/" as={Link} />
        </VStack>
      </Card>
    </Center>
  );
}

export function NotFound() {
  return (
    <Center minHeight="60vh">
      <Card maxWidth={480} padding={8}>
        <VStack gap={4} hAlign="center">
          <MagnifyingGlass size={36} weight="regular" />
          <Heading level={2} justify="center">
            Page not found
          </Heading>
          <Text color="secondary" justify="center">
            The requested Kinodoc route or record does not exist.
          </Text>
          <Button label="Return home" variant="primary" href="/" as={Link} />
        </VStack>
      </Card>
    </Center>
  );
}

export function ConfirmDialog({
  isOpen,
  onOpenChange,
  title,
  description,
  actionLabel,
  onConfirm,
  isDestructive = false,
  isLoading = false,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  actionLabel: string;
  onConfirm: () => void | Promise<void>;
  isDestructive?: boolean;
  isLoading?: boolean;
}) {
  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      actionLabel={actionLabel}
      actionVariant={isDestructive ? 'destructive' : 'primary'}
      isActionLoading={isLoading}
      onAction={onConfirm}
    />
  );
}
