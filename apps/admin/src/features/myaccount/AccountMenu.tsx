/**
 * "My account" (tm 391 · FR-ADMIN-02): the operator's own security — two-step verification
 * switched on or off (tm 482), a new recovery sheet and their live sessions. Open to every
 * signed-in role (the server's `self` permission); it sits in the strip beside the language and
 * theme switchers, not in the side menu, because it is about the person and not about the
 * platform. The recovery sheet is only offered while an authenticator is on — without one there
 * is no sheet, and no code to ask for one with.
 */
import { useState, type ReactElement } from 'react';
import { Dropdown } from '../../components/ui/Dropdown.js';
import { useAuth } from '../../lib/auth-store.js';
import { useTranslate } from '../../lib/i18n.js';
import { RegenerateRecoveryDialog } from './RegenerateRecoveryDialog.js';
import { SessionsDialog } from './SessionsDialog.js';
import { TwoFactorDialog } from './TwoFactorDialog.js';

type Open = 'twoFactor' | 'recovery' | 'sessions' | null;

export function AccountMenu(): ReactElement {
  const t = useTranslate();
  const [open, setOpen] = useState<Open>(null);
  const enrolled = useAuth((s) => (s.me?.admin.totp_enrolled_at ?? null) !== null);
  const items = enrolled
    ? (['twoFactor', 'recovery', 'sessions'] as const)
    : (['twoFactor', 'sessions'] as const);

  return (
    <>
      <Dropdown
        label={t('shell.account.menu')}
        trigger={t('shell.account.menu')}
        triggerClassName="rounded border border-strip-text/50 px-2 py-0.5 text-xs font-medium text-strip-text hover:bg-strip-text/10"
        panelClassName="right-0 mt-1 w-56 p-1 text-content"
        className="relative"
      >
        {({ close }) => (
          <>
            {items.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  close();
                  setOpen(key);
                }}
                className="block w-full rounded px-3 py-1.5 text-left text-sm hover:bg-surface-2"
              >
                {t(`shell.account.${key}.label`)}
              </button>
            ))}
          </>
        )}
      </Dropdown>
      {open === 'twoFactor' && <TwoFactorDialog onClose={() => setOpen(null)} />}
      {open === 'recovery' && <RegenerateRecoveryDialog onClose={() => setOpen(null)} />}
      {open === 'sessions' && <SessionsDialog onClose={() => setOpen(null)} />}
    </>
  );
}
