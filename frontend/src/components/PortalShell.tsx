import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ChatText, SignOut } from '@phosphor-icons/react';
import { SyntheticDemoBanner } from './SyntheticDemoBanner';
import { useAuth } from '../context/AuthContext';

export interface NavLinkItem {
  to: string;
  label: string;
  icon: ReactNode;
}

export function PortalShell({
  portalLabel,
  navItems,
  onOpenAssistant,
  children,
}: {
  portalLabel: string;
  navItems: NavLinkItem[];
  onOpenAssistant?: () => void;
  children: ReactNode;
}) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <VStack gap={0} minHeight="100dvh">
      <SyntheticDemoBanner />
      <Divider />
      <div className="kinodoc-portal-layout">
        {/* Desktop Sidebar */}
        <VStack className="kinodoc-sidebar" padding={5} justify="between" gap={6}>
          <VStack gap={5}>
            <VStack gap={1}>
              <HStack justify="between" align="center">
                <Heading level={4} weight="semibold">
                  Kinodoc
                </Heading>
                <Badge label={portalLabel} variant="neutral" />
              </HStack>
              <Text type="supporting" color="secondary" maxLines={1}>
                {user?.email}
              </Text>
            </VStack>

            <VStack gap={1}>
              {navItems.map((item) => {
                const isActive =
                  item.to === location.pathname ||
                  (item.to !== '/citizen' &&
                    item.to !== '/officer' &&
                    item.to !== '/kendra' &&
                    location.pathname.startsWith(item.to));
                return (
                  <Button
                    key={item.to}
                    label={item.label}
                    icon={item.icon}
                    variant={isActive ? 'primary' : 'ghost'}
                    width="100%"
                    href={item.to}
                    as={Link}
                  />
                );
              })}
            </VStack>
          </VStack>

          <VStack gap={2}>
            {onOpenAssistant ? (
              <Button
                label="Ask Assistant"
                icon={<ChatText size={16} />}
                variant="secondary"
                width="100%"
                onClick={onOpenAssistant}
              />
            ) : null}
            <Button
              label="Sign out"
              icon={<SignOut size={16} />}
              variant="ghost"
              width="100%"
              onClick={() => void handleLogout()}
            />
          </VStack>
        </VStack>

        {/* Main Workspace */}
        <VStack gap={0} minHeight="100%">
          <HStack
            justify="between"
            align="center"
            paddingInline={6}
            paddingBlock={3}
            style={{ borderBottom: '1px solid var(--color-border)' }}
          >
            <Text weight="semibold">{portalLabel} Portal</Text>
            <HStack gap={2} align="center">
              {onOpenAssistant ? (
                <Button
                  label="Kinodoc Assistant"
                  size="sm"
                  variant="secondary"
                  icon={<ChatText size={16} />}
                  onClick={onOpenAssistant}
                />
              ) : null}
              <Button
                label="Sign out"
                size="sm"
                variant="ghost"
                onClick={() => void handleLogout()}
              />
            </HStack>
          </HStack>

          <VStack padding={6} gap={6} maxWidth={1280} width="100%">
            {children}
          </VStack>
        </VStack>
      </div>

      {/* Mobile Bottom Navigation (< 768px) */}
      <nav className="kinodoc-mobile-nav" aria-label="Mobile portal navigation">
        {navItems.map((item) => {
          const isActive =
            item.to === location.pathname ||
            (item.to !== '/citizen' &&
              item.to !== '/officer' &&
              item.to !== '/kendra' &&
              location.pathname.startsWith(item.to));
          return (
            <Button
              key={item.to}
              label={item.label}
              icon={item.icon}
              isIconOnly
              size="sm"
              variant={isActive ? 'primary' : 'ghost'}
              href={item.to}
              as={Link}
            />
          );
        })}
      </nav>
    </VStack>
  );
}
