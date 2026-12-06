import { Badge } from '@astryxdesign/core/Badge';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';

export function SyntheticDemoBanner() {
  return (
    <HStack
      gap={3}
      align="center"
      wrap="wrap"
      paddingBlock={2}
      paddingInline={4}
      className="kinodoc-container"
    >
      <Badge label="SYNTHETIC DEMO" variant="neutral" />
      <Text type="supporting" color="secondary">
        Fictional rules and sample citizen records for demonstration only. Not an official
        government portal.
      </Text>
    </HStack>
  );
}
