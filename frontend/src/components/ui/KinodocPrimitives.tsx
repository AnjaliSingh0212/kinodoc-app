import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ArrowRight } from '@phosphor-icons/react';

export function ActionBubble({
  label,
  icon,
  tone = 'soft',
  to,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  tone?: 'primary' | 'soft' | 'mint' | 'amber';
  to?: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <span className={`kd-action-bubble__circle kd-action-bubble__circle--${tone}`}>{icon}</span>
      <Text type="supporting" weight="semibold" style={{ textAlign: 'center', lineHeight: 1.25 }}>
        {label}
      </Text>
    </>
  );

  if (to) {
    return (
      <Link to={to} className="kd-action-bubble">
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className="kd-action-bubble">
      {inner}
    </button>
  );
}

export function BentoTile({
  title,
  subtitle,
  badge,
  icon,
  tone = 'white',
  to,
  onClick,
  footer,
}: {
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  icon: ReactNode;
  tone?: 'white' | 'blue' | 'mint' | 'amber' | 'slate';
  to?: string;
  onClick?: () => void;
  footer?: ReactNode;
}) {
  const toneClass = tone === 'white' ? '' : `kd-bento-tile--${tone}`;
  const body = (
    <VStack gap={3} justify="between" height="100%">
      <VStack gap={1.5}>
        {badge ? (
          <HStack justify="between" align="center" gap={2}>
            {badge}
            {to || onClick ? <ArrowRight size={14} weight="bold" color="var(--color-text-secondary)" /> : null}
          </HStack>
        ) : null}
        <Text weight="semibold">{title}</Text>
        {subtitle ? (
          <Text type="supporting" color="secondary" maxLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </VStack>

      <HStack justify="between" align="center" gap={2}>
        <HStack gap={2} align="center">
          {footer}
        </HStack>
        <span className="kd-bento-tile__medallion">{icon}</span>
      </HStack>
    </VStack>
  );

  if (to) {
    return (
      <Link to={to} className={`kd-bento-tile ${toneClass}`}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`kd-bento-tile ${toneClass}`}>
        {body}
      </button>
    );
  }
  return <VStack className={`kd-bento-tile ${toneClass}`}>{body}</VStack>;
}

export function PillCtaButton({
  label,
  to,
  onClick,
  variant = 'accent',
  isDisabled = false,
  submit = false,
  icon,
}: {
  label: string;
  to?: string;
  onClick?: () => void;
  variant?: 'accent' | 'light' | 'dark';
  isDisabled?: boolean;
  submit?: boolean;
  icon?: ReactNode;
}) {
  const content = (
    <>
      <span>{label}</span>
      <span className="kd-btn-arrow-circle" aria-hidden="true">
        {icon || <ArrowRight size={13} weight="bold" />}
      </span>
    </>
  );

  if (to && !isDisabled) {
    return (
      <Link to={to} className={`kd-btn-arrow-pill kd-btn-arrow-pill--${variant}`}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type={submit ? 'submit' : 'button'}
      disabled={isDisabled}
      onClick={onClick}
      className={`kd-btn-arrow-pill kd-btn-arrow-pill--${variant}`}
    >
      {content}
    </button>
  );
}

export function BezelFrame({ children }: { children: ReactNode }) {
  return (
    <VStack className="kd-bezel-outer">
      <VStack className="kd-bezel-inner">{children}</VStack>
    </VStack>
  );
}

export interface SpotlightStatItem {
  label: string;
  value: string;
}

export function SpotlightBanner({
  eyebrow,
  title,
  description,
  ctaLabel,
  ctaTo,
  onCtaClick,
  metaChip,
  stats,
  secondaryAction,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  ctaLabel?: string;
  ctaTo?: string;
  onCtaClick?: () => void;
  metaChip?: ReactNode;
  stats?: SpotlightStatItem[];
  secondaryAction?: ReactNode;
}) {
  return (
    <VStack className="kd-bezel-outer">
      <div className="kd-spotlight-inner">
        <div className="kd-spotlight-top">
          {eyebrow ? (
            <span className="kd-spotlight-eyebrow-pill">
              <span className="kd-spotlight-dot" aria-hidden="true" />
              <span>{eyebrow}</span>
            </span>
          ) : (
            <span />
          )}

          {stats && stats.length > 0 ? (
            <div className="kd-spotlight-stats" role="list" aria-label="Account summary metrics">
              {stats.map((st) => (
                <div key={st.label} className="kd-spotlight-stat" role="listitem">
                  <span className="kd-spotlight-stat__value">{st.value}</span>
                  <span className="kd-spotlight-stat__label">{st.label}</span>
                </div>
              ))}
            </div>
          ) : (
            metaChip
          )}
        </div>

        <div className="kd-spotlight-body">
          <div className="kd-spotlight-copy">
            <h3 className="kd-spotlight-title">{title}</h3>
            <p className="kd-spotlight-desc">{description}</p>
          </div>

          <div className="kd-spotlight-actions">
            {secondaryAction}
            {ctaLabel ? (
              <PillCtaButton
                label={ctaLabel}
                to={ctaTo}
                onClick={onCtaClick}
                variant="light"
              />
            ) : null}
          </div>
        </div>
      </div>
    </VStack>
  );
}

export function MetaNavRow({
  label,
  icon,
  to,
  onClick,
  isActive = false,
  hasDot = false,
  shortcutHint,
}: {
  label: string;
  icon: ReactNode;
  to?: string;
  onClick?: () => void;
  isActive?: boolean;
  hasDot?: boolean;
  shortcutHint?: string;
}) {
  const cls = isActive ? 'kd-nav-row kd-nav-row--active' : 'kd-nav-row';
  const content = (
    <>
      <span className="kd-nav-row__icon">{icon}</span>
      <span className="kd-nav-row__label">{label}</span>
      {hasDot ? <span className="kd-alert-dot" aria-label="Unread alert" /> : null}
      {shortcutHint ? <span className="kd-keycap">{shortcutHint}</span> : null}
    </>
  );

  if (to) {
    return (
      <Link to={to} className={cls} aria-current={isActive ? 'page' : undefined}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={cls}>
      {content}
    </button>
  );
}

export function DataRow({
  leading,
  title,
  subtitle,
  trailing,
  to,
  onClick,
  isSelected = false,
}: {
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  to?: string;
  onClick?: () => void;
  isSelected?: boolean;
}) {
  const cls = [
    'kd-data-row',
    to || onClick ? 'kd-data-row--interactive' : '',
    isSelected ? 'kd-data-row--active' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const content = (
    <>
      <HStack gap={3} align="center">
        {leading}
        <VStack gap={0.5}>
          <Text weight="medium">{title}</Text>
          {subtitle ? (
            <Text type="supporting" color="secondary">
              {subtitle}
            </Text>
          ) : null}
        </VStack>
      </HStack>
      <HStack gap={2} align="center">
        {trailing}
      </HStack>
    </>
  );

  if (to) {
    return (
      <Link to={to} className={cls}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cls}
        style={{ width: '100%', background: 'transparent', border: 'none', textAlign: 'left' }}
      >
        {content}
      </button>
    );
  }
  return <HStack className={cls}>{content}</HStack>;
}
