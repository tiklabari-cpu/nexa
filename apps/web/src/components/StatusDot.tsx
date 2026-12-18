import type { ReactElement } from 'react';
import { Icon } from './ui/Icon.js';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export type StatusShapeKind = 'filled' | 'half' | 'ring' | 'info' | 'dot';

const SHAPE: Record<StatusTone, StatusShapeKind> = {
  success: 'filled',
  warning: 'half',
  danger: 'ring',
  info: 'info',
  neutral: 'dot',
};

/**
 * The shape half of a status: full, half or empty circle, so the state reads
 * without its colour. Drawn as SVG rather than ● ◐ ○, which every font draws
 * at its own size and weight.
 */
export function StatusShape({
  kind,
  size = 8,
}: {
  kind: StatusShapeKind;
  size?: number;
}): ReactElement {
  if (kind === 'info') return <Icon name="info" size={size + 4} />;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-status-shape={kind}
      width={size}
      height={size}
      viewBox="0 0 8 8"
      className="shrink-0"
    >
      {kind === 'filled' && <circle cx="4" cy="4" r="4" fill="currentColor" />}
      {kind === 'dot' && <circle cx="4" cy="4" r="2" fill="currentColor" />}
      {kind === 'ring' && (
        <circle cx="4" cy="4" r="3.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      )}
      {kind === 'half' && (
        <>
          <circle cx="4" cy="4" r="3.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M4 0a4 4 0 0 1 0 8z" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

const COLOUR: Record<StatusTone, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
  neutral: 'text-content-tertiary',
};

/**
 * Status shown as glyph **and** text, not colour alone (NFR-A11Y2).
 *
 * Colour-only status fails colour-blind users, and it also fails everyone else
 * on a washed-out screen or at a glance — which is exactly when an agent checks
 * whether their inbox is still live.
 */
export function StatusDot({
  tone,
  label,
  compact = false,
}: {
  tone: StatusTone;
  label: string;
  /** Glyph only on screen, the word kept for a screen reader — for a header with no room. */
  compact?: boolean;
}): ReactElement {
  return (
    <span className={`inline-flex items-center gap-1.5 text-2xs font-medium ${COLOUR[tone]}`}>
      <StatusShape kind={SHAPE[tone]} />
      {compact ? <span className="sr-only">{label}</span> : label}
    </span>
  );
}
