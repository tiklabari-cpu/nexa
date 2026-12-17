/**
 * A QR code drawn in the browser from a string, as inline SVG.
 *
 * Used for the authenticator enrolment: the `otpauth://` URI carries the operator's TOTP secret,
 * so it is encoded here, from the value the page already holds, and never sent to an image
 * service. The modules are drawn as one `<path>` (no innerHTML), on a white quiet zone so a dark
 * theme does not invert it into something a phone cannot read.
 */
import qrcode from 'qrcode-generator';
import { useMemo, type ReactElement } from 'react';
import { useTranslate } from '../lib/i18n.js';

const QUIET_ZONE = 4;

function modulePath(value: string): { path: string; size: number } {
  // Version 0 = pick the smallest that fits; level M survives a smudged screen.
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) path += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`;
    }
  }
  return { path, size: count + QUIET_ZONE * 2 };
}

export function QrCode({ value, className }: { value: string; className?: string }): ReactElement {
  const t = useTranslate();
  const { path, size } = useMemo(() => modulePath(value), [value]);
  return (
    <svg
      role="img"
      aria-label={t('auth.enroll.qrLabel')}
      data-testid="enroll-qr"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
