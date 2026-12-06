import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import {
  CaretDown,
  CaretUp,
  CaretUpDown,
  MagnifyingGlass,
  SignOut,
  Sparkle,
  UserCircle,
} from '@phosphor-icons/react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/authState';
import type { NotificationSummary, OfficerDashboardStats } from '../types/api';
import { SyntheticDemoBanner } from './SyntheticDemoBanner';
import { MetaNavRow } from './ui/KinodocPrimitives';

export interface NavLinkItem {
  to: string;
  label: string;
  mobileLabel?: string;
  icon: ReactNode;
  isFeaturedMobile?: boolean;
  matchPrefixes?: string[];
  dotTrigger?: 'notifications' | 'queue';
}

function getInitials(rawName: string): string {
  const parts = rawName
    .trim()
    .split(/[\s.@_-]+/)
    .filter(Boolean);
  if (parts.length === 0) return 'KD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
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
  const [toolsOpen, setToolsOpen] = useState(true);
  const [hasUnreadAlert, setHasUnreadAlert] = useState(false);

  useEffect(() => {
    if (!onOpenAssistant) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenAssistant?.();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpenAssistant]);

  useEffect(() => {
    let active = true;
    async function checkAlerts() {
      try {
        if (user?.role === 'citizen') {
          const items = await apiRequest<NotificationSummary[]>('/notifications');
          if (active) setHasUnreadAlert(items.some((n) => !n.read_at));
        } else if (user?.role === 'officer') {
          const stats = await apiRequest<OfficerDashboardStats>('/officer/dashboard');
          if (active) setHasUnreadAlert(stats.ready_for_review > 0);
        }
      } catch {
        // Non-fatal alert dot failure
      }
    }
    if (user) void checkAlerts();
    return () => {
      active = false;
    };
  }, [user, location.pathname]);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  function isRouteActive(item: NavLinkItem): boolean {
    if (item.to === location.pathname) return true;
    if (item.matchPrefixes?.some((p) => location.pathname.startsWith(p))) return true;
    if (item.to !== '/citizen' && item.to !== '/officer' && item.to !== '/kendra') {
      return location.pathname.startsWith(item.to);
    }
    return false;
  }

  const displayName =
    user?.officer?.full_name ||
    user?.kendra_operator?.full_name ||
    user?.email.split('@')[0] ||
    'Kinodoc User';
  const contextSubtitle =
    user?.officer
      ? `${user.officer.department} · ${user.officer.badge_code}`
      : user?.kendra_operator
        ? `${user.kendra_operator.centre_name} (${user.kendra_operator.csc_code})`
        : `${portalLabel} Locker`;

  const activeNavMatch = navItems.find(isRouteActive);
  const topbarTitle =
    location.pathname === '/citizen/profile'
      ? 'Citizen Card & Consents'
      : activeNavMatch?.label || `${portalLabel} Workspace`;
  const hasQuickTools = Boolean(onOpenAssistant) || user?.role === 'citizen';

  return (
    <VStack gap={0} minHeight="100dvh">
      <SyntheticDemoBanner />

      <div className="kinodoc-portal-layout">
        {/* Desktop Meta Business Suite Inspired Sidebar */}
        <aside className="kinodoc-sidebar" aria-label="Portal navigation">
          <VStack gap={4}>
            <Link to={navItems[0]?.to || '/'} className="kd-brand-lockup">
              <img
                src="/kinodoc-logo.png"
                alt=""
                width={30}
                height={30}
                className="kd-brand-logo-img"
              />
              <VStack gap={0}>
                <Text weight="semibold" style={{ fontSize: 16, letterSpacing: '-0.025em' }}>
                  Kinodoc
                </Text>
              </VStack>
            </Link>

            <div className="kd-context-pill">
              <span className="kd-avatar-chip">{getInitials(displayName)}</span>
              <VStack gap={0} style={{ flex: '1 1 auto', minWidth: 0 }}>
                <Text weight="semibold" maxLines={1} style={{ fontSize: 13 }}>
                  {displayName}
                </Text>
                <Text type="supporting" color="secondary" maxLines={1} style={{ fontSize: 11.5 }}>
                  {contextSubtitle}
                </Text>
              </VStack>
              <CaretUpDown size={14} color="var(--color-text-secondary)" />
            </div>

            <VStack gap={1}>
              {navItems.map((item) => (
                <MetaNavRow
                  key={item.to}
                  to={item.to}
                  label={item.label}
                  icon={item.icon}
                  isActive={isRouteActive(item)}
                  hasDot={
                    Boolean(item.dotTrigger) &&
                    hasUnreadAlert &&
                    (item.dotTrigger === 'notifications' || item.dotTrigger === 'queue')
                  }
                />
              ))}
            </VStack>

            {hasQuickTools ? (
              <>
                <Divider />

                <VStack gap={1}>
                  <button
                    type="button"
                    className="kd-sidebar-section-btn"
                    onClick={() => setToolsOpen((prev) => !prev)}
                    aria-expanded={toolsOpen}
                  >
                    <span>Tools &amp; quick access</span>
                    {toolsOpen ? <CaretUp size={13} /> : <CaretDown size={13} />}
                  </button>

                  {toolsOpen ? (
                    <VStack gap={1}>
                      {onOpenAssistant ? (
                        <MetaNavRow
                          label="Ask Assistant"
                          icon={<Sparkle size={18} weight="light" />}
                          shortcutHint="Ctrl+K"
                          onClick={onOpenAssistant}
                        />
                      ) : null}
                      {user?.role === 'citizen' ? (
                        <MetaNavRow
                          label="Profile & Consents"
                          icon={<UserCircle size={18} weight="light" />}
                          to="/citizen/profile"
                          isActive={location.pathname === '/citizen/profile'}
                        />
                      ) : null}
                    </VStack>
                  ) : null}
                </VStack>
              </>
            ) : null}
          </VStack>

          <VStack gap={1}>
            <Divider />
            <MetaNavRow
              label="Sign out"
              icon={<SignOut size={18} weight="light" />}
              onClick={() => void handleLogout()}
            />
          </VStack>
        </aside>

        {/* Main Workspace */}
        <VStack gap={0} minHeight="100%">
          <header className="kd-topbar">
            <HStack gap={2} align="center">
              <img
                src="/kinodoc-logo.png"
                alt=""
                width={26}
                height={26}
                className="kd-brand-logo-img kd-mobile-only"
              />
              <Text weight="semibold" style={{ fontSize: 15, letterSpacing: '-0.01em' }}>
                {topbarTitle}
              </Text>
            </HStack>

            <HStack gap={2} align="center">
              {onOpenAssistant ? (
                <button
                  type="button"
                  className="kd-topbar-search-pill"
                  onClick={onOpenAssistant}
                >
                  <MagnifyingGlass size={14} weight="regular" />
                  <span>Ask Assistant</span>
                  <span className="kd-keycap">Ctrl+K</span>
                </button>
              ) : (
                <Text type="supporting" color="secondary">
                  {portalLabel}
                </Text>
              )}
              <span className="kd-mobile-only">
                <Button
                  label="Sign out"
                  size="sm"
                  variant="ghost"
                  icon={<SignOut size={16} />}
                  isIconOnly
                  onClick={() => void handleLogout()}
                />
              </span>
            </HStack>
          </header>

          <VStack padding={6} gap={6} maxWidth={1200} width="100%" style={{ marginInline: 'auto' }}>
            {children}
          </VStack>
        </VStack>
      </div>

      {/* Mobile Bottom Navigation (< 768px — PhonePe Style Dock) */}
      <nav className="kinodoc-mobile-nav" aria-label="Mobile portal navigation">
        {navItems.map((item) => {
          const active = isRouteActive(item);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={active ? 'kd-mobile-tab kd-mobile-tab--active' : 'kd-mobile-tab'}
              aria-current={active ? 'page' : undefined}
            >
              {item.isFeaturedMobile ? (
                <span className="kd-mobile-tab__pill">{item.icon}</span>
              ) : (
                <span>{item.icon}</span>
              )}
              <span>{item.mobileLabel || item.label}</span>
            </Link>
          );
        })}
      </nav>
    </VStack>
  );
}
