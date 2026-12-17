/**
 * "Two-step verification" (tm 482 · owner request 2026-12-17): the operator's own authenticator,
 * switched on and off from the account menu. It is optional — the password alone signs an
 * operator without one in — but the destructive actions (a full support session, operator
 * changes, a new recovery sheet) stand on a fresh code, so the server refuses them with
 * `platform_totp_enrollment_required` until it is on; this dialog says so.
 *
 * On: the same three steps as the old sign-in enrolment — a secret drawn as a QR code (and typed
 * out), a code that proves the app holds it, here with the password too (a session left open
 * must not be enough to bind somebody else's authenticator) — and the recovery sheet that follows takes over the
 * screen through `RecoveryCodesPage`, as it always has. Off: the password and a code from the app,
 * or a recovery code for a lost phone; every other session of the operator ends with it.
 */
import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { QrCode } from '../../components/QrCode.js';
import { Modal } from '../../components/ui/Modal.js';
import { ApiClientError, errorMessageKey } from '../../lib/api-client.js';
import { useAuth } from '../../lib/auth-store.js';
import { formatDate } from '../../lib/format.js';
import { useTranslate } from '../../lib/i18n.js';
import { groupSecret } from '../auth/ChallengePage.js';
import { FIELD_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../workspaces/ui.js';

export function TwoFactorDialog({ onClose }: { onClose: () => void }): ReactElement {
  const t = useTranslate();
  const enrolledAt = useAuth((s) => s.me?.admin.totp_enrolled_at ?? null);
  const discardEnrollment = useAuth((s) => s.discardEnrollment);
  const [busy, setBusy] = useState(false);
  /** Set once the switch-off went through, so the dialog can say so in its new state. */
  const [turnedOff, setTurnedOff] = useState(false);
  const [enrolling, setEnrolling] = useState(false);

  const close = (): void => {
    if (busy) return;
    discardEnrollment();
    onClose();
  };

  const enabledDate = formatDate(enrolledAt);
  return (
    <Modal
      onClose={close}
      // The strip's text colour is inherited otherwise (see `SessionsDialog`).
      className="text-content"
      title={t('shell.account.twoFactor.title')}
      description={
        enrolledAt === null
          ? t('shell.account.twoFactor.offBody')
          : enabledDate
            ? t('shell.account.twoFactor.onBody', { date: enabledDate })
            : t('shell.account.twoFactor.onBodyUndated')
      }
    >
      {turnedOff && (
        <p role="status" className="mb-4 text-sm text-content-secondary">
          {t('shell.account.twoFactor.turnedOff')}
        </p>
      )}
      {enrolledAt !== null ? (
        <DisableForm onBusy={setBusy} onDone={() => setTurnedOff(true)} onCancel={close} />
      ) : enrolling ? (
        <EnrollForm onBusy={setBusy} onCancel={close} />
      ) : (
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} className={SECONDARY_BUTTON_CLASS}>
            {t('shell.account.sessions.close')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTurnedOff(false);
              setEnrolling(true);
            }}
            className={PRIMARY_BUTTON_CLASS}
          >
            {t('shell.account.twoFactor.turnOn')}
          </button>
        </div>
      )}
    </Modal>
  );
}

function EnrollForm({
  onBusy,
  onCancel,
}: {
  onBusy: (busy: boolean) => void;
  onCancel: () => void;
}): ReactElement {
  const t = useTranslate();
  const enrollment = useAuth((s) => s.enrollment);
  const startEnrollment = useAuth((s) => s.startEnrollment);
  const activate = useAuth((s) => s.activate);
  const [startError, setStartError] = useState<unknown>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    startEnrollment().catch((error: unknown) => setStartError(error));
  }, [startEnrollment]);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (code.replace(/[\s-]/g, '').length < 6) {
      setFailure(t('ui.form.minLength', { count: 6 }));
      return;
    }
    if (password.length === 0) {
      setFailure(t('ui.form.required'));
      return;
    }
    setPending(true);
    onBusy(true);
    setFailure(null);
    try {
      await activate(code, password);
      // The recovery sheet takes over the screen; this dialog goes with the shell.
    } catch (error) {
      setFailure(
        error instanceof ApiClientError && error.status === 401
          ? t('shell.account.twoFactor.invalid')
          : t(errorMessageKey(error)),
      );
      setPending(false);
      onBusy(false);
    }
  };

  if (startError !== null) {
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-sm text-danger">
          {t(errorMessageKey(startError))}
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={onCancel} className={SECONDARY_BUTTON_CLASS}>
            {t('ui.confirm.cancel')}
          </button>
        </div>
      </div>
    );
  }
  if (enrollment === null) {
    return (
      <p role="status" className="text-sm text-content-secondary">
        {t('auth.enroll.starting')}
      </p>
    );
  }
  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-2">
        <QrCode
          value={enrollment.otpauth_uri}
          className="h-44 w-44 rounded-md border border-border"
        />
        <p className="text-center text-xs text-content-secondary">{t('auth.enroll.qrHint')}</p>
      </div>
      <div>
        <p className="text-sm font-medium">{t('auth.enroll.secretLabel')}</p>
        <p
          data-testid="enroll-secret"
          className="tabular mt-1 select-all break-all rounded-md bg-surface-2 px-3 py-2 font-mono text-sm"
        >
          {groupSecret(enrollment.secret)}
        </p>
      </div>
      <div>
        <label htmlFor="two-factor-enroll-code" className="text-sm font-medium">
          {t('auth.enroll.code')}
        </label>
        <input
          id="two-factor-enroll-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setFailure(null);
          }}
          aria-invalid={failure ? 'true' : undefined}
          className={`${FIELD_CLASS} tabular w-40`}
        />
      </div>
      <div>
        <label htmlFor="two-factor-enroll-password" className="text-sm font-medium">
          {t('shell.account.twoFactor.password')}
        </label>
        <input
          id="two-factor-enroll-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setFailure(null);
          }}
          className={FIELD_CLASS}
        />
      </div>
      {failure && (
        <p role="alert" className="text-sm text-danger">
          {failure}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={onCancel}
          className={SECONDARY_BUTTON_CLASS}
        >
          {t('ui.confirm.cancel')}
        </button>
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON_CLASS}>
          {pending ? t('auth.enroll.submitting') : t('auth.enroll.submit')}
        </button>
      </div>
    </form>
  );
}

function DisableForm({
  onBusy,
  onDone,
  onCancel,
}: {
  onBusy: (busy: boolean) => void;
  onDone: () => void;
  onCancel: () => void;
}): ReactElement {
  const t = useTranslate();
  const disable = useAuth((s) => s.disableTwoFactor);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (password.length === 0) {
      setFailure(t('ui.form.required'));
      return;
    }
    if (code.replace(/[\s-]/g, '').length < 6) {
      setFailure(t('ui.form.minLength', { count: 6 }));
      return;
    }
    setPending(true);
    onBusy(true);
    setFailure(null);
    try {
      await disable(
        useRecovery ? { password, recoveryCode: code.trim() } : { password, code: code.trim() },
      );
      onDone();
    } catch (error) {
      setFailure(
        error instanceof ApiClientError && error.status === 401
          ? t('shell.account.twoFactor.invalid')
          : t(errorMessageKey(error)),
      );
    } finally {
      setPending(false);
      onBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-content-secondary">{t('shell.account.twoFactor.offWarning')}</p>
      <div>
        <label htmlFor="two-factor-password" className="text-sm font-medium">
          {t('shell.account.twoFactor.password')}
        </label>
        <input
          id="two-factor-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setFailure(null);
          }}
          className={FIELD_CLASS}
        />
      </div>
      <div>
        <label htmlFor="two-factor-code" className="text-sm font-medium">
          {useRecovery ? t('auth.verify.recoveryCode') : t('auth.verify.code')}
        </label>
        <input
          id="two-factor-code"
          type="text"
          inputMode={useRecovery ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setFailure(null);
          }}
          className={`${FIELD_CLASS} tabular w-48`}
        />
        <button
          type="button"
          onClick={() => {
            setUseRecovery((current) => !current);
            setCode('');
            setFailure(null);
          }}
          className="mt-1 text-xs font-medium text-content-brand underline underline-offset-2"
        >
          {useRecovery ? t('auth.verify.useApp') : t('auth.verify.useRecovery')}
        </button>
      </div>
      {failure && (
        <p role="alert" className="text-sm text-danger">
          {failure}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={onCancel}
          className={SECONDARY_BUTTON_CLASS}
        >
          {t('ui.confirm.cancel')}
        </button>
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON_CLASS}>
          {pending ? t('ui.confirm.pending') : t('shell.account.twoFactor.turnOff')}
        </button>
      </div>
    </form>
  );
}
