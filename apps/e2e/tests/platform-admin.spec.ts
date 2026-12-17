/**
 * The root (platform) panel, v1 (tm 389.6 · FR-ADMIN-01/02): an operator is created with the
 * bootstrap CLI, signs in with the password alone (the authenticator is optional since tm 482),
 * sees the shell, turns two-step verification on from My account, and every screen on the way
 * passes axe in both themes.
 *
 * It runs against the real thing: `platform-api` (its own process, as `siyahtus_platform`),
 * the admin SPA's Vite server proxying `/platform` to it, and the run's private database. The
 * unit suite (`apps/admin`) holds the SPA's reactions to every server answer against a fake;
 * what only this level can show is that the two agree — the token swap between the password and
 * code steps, the one-time recovery sheet, a code the server accepts once, a session that
 * survives a reload — and that the page that results is accessible with the real stylesheet
 * (contrast is only decidable here: jsdom has no computed colour).
 *
 * One (tm 391 · FR-ADMIN-04) works the operator directory: it invites an operator, who accepts from
 * the mailed link, is signed in at once and sets up an authenticator from My account, then changes
 * their role and disables them. The next
 * (tm 391 · FR-ADMIN-06) reads the signed trail the operations above left, verifies the chain,
 * exports a signed page, and works the operator's own security (sessions, a new recovery sheet).
 *
 * One (tm 389.10 · FR-ADMIN-09) suspends a workspace from the panel and watches its owner be
 * turned away at the workspace panel's sign-in, then lifts it and watches them get in. The last
 * (tm 389.15 · FR-ADMIN-21) enters a workspace as its owner, read-only: the one-time link opens
 * the workspace panel in a tab of its own under the red band, a write is refused, and "End
 * session" closes it for good.
 *
 * The specs below are one story told in order (`serial`): the operator the first creates is the
 * one the rest sign in as. The bootstrap CLI refuses once any operator exists, so a retry of the
 * first test cannot re-create them — which is why a failure here is reported as a failure and not
 * retried into confusion. The global setup truncates every table, platform ones included, before
 * the suite, so each run starts with no operator.
 */
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Page, TestInfo } from '@playwright/test';
import { assertNoBlockingViolations, scanScreen } from './a11y.js';
import { API_BASE, expect, ownerAccessToken, ownerAccessTokenFor, test } from './fixtures.js';
import { linkIn, waitForMail } from './mailbox.js';
import { STACK_ADMIN, STACK_API, USUAL_PORTS } from './stack-ports.js';
import { nextTotpCode, stepOf, totpCode } from './totp.js';

const run = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, '../../..');

/** What the browser sees: the usual origin, which a private stack's resolver rule maps onto its own. */
const ADMIN = `http://localhost:${USUAL_PORTS.admin}`;
const SESSION_KEY = 'siyahtus.platform.session';

// The standalone Playwright browser renders the panel in the OS language otherwise (the panel
// follows `navigator.language`); the assertions below are in English.
test.use({ locale: 'en-US' });
test.describe.configure({ mode: 'serial' });

const OPERATOR = {
  email: `operator-${Date.now().toString(36)}@platform.test`,
  password: 'e2e operator password 1',
};

/** The authenticator's secret, read off the enrolment screen — the one place it is ever shown. */
let secret = '';
/** The step of the code the enrolment used; the server accepts a code once. */
let usedStep = 0;
/** The sheet issued at enrolment. */
let recoveryCodes: string[] = [];

/**
 * `pnpm --filter @siyahtus/api platform:bootstrap-admin` — the way an operator really gets the
 * first superadmin. It connects as `siyahtus_platform` with the environment this run was started
 * with (`DATABASE_PLATFORM_URL` of the private database), and takes the password from the
 * environment rather than an argument.
 */
async function bootstrapOperator(): Promise<void> {
  try {
    await run(
      'pnpm',
      ['--filter', '@siyahtus/api', 'platform:bootstrap-admin', '--email', OPERATOR.email],
      {
        cwd: repoRoot,
        // `pnpm` is a shell shim on Windows (see `global-setup.ts`).
        shell: true,
        env: { ...process.env, PLATFORM_BOOTSTRAP_PASSWORD: OPERATOR.password },
        maxBuffer: 4 * 1024 * 1024,
      },
    );
  } catch (error) {
    const output = error as { stdout?: string; stderr?: string };
    throw new Error(
      `platform:bootstrap-admin failed — it refuses once any operator exists, so a leftover one ` +
        `(a retry, or a shared database the global setup did not wipe) shows up here:\n` +
        `${output.stderr ?? ''}${output.stdout ?? ''}`,
    );
  }
}

/** axe over the current screen in both themes; the attribute is what `tokens.css` keys off. */
async function scanBothThemes(page: Page, screen: string, testInfo: TestInfo): Promise<void> {
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    assertNoBlockingViolations(await scanScreen(page, `Admin ${screen} (${theme})`, testInfo));
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
}

async function typePassword(page: Page): Promise<void> {
  await page.getByLabel('Email').fill(OPERATOR.email);
  await page.getByLabel('Password').fill(OPERATOR.password);
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('creates the first superadmin, signs in with the password alone, and turns two-step verification on', async ({
  page,
}, testInfo) => {
  await bootstrapOperator();

  await page.goto(`${ADMIN}/`);
  await expect(page.getByRole('heading', { name: 'Sign in to the platform panel' })).toBeVisible();
  // The strip is there before anyone has signed in, and it says which region this is.
  await expect(page.getByTestId('platform-strip')).toContainText(/PLATFORM · (EU|US)/);
  await expect(page).toHaveTitle(/^\[OPS\]/);
  await scanBothThemes(page, 'sign-in', testInfo);

  await typePassword(page);

  // No authenticator yet, and none needed to sign in (tm 482): the password opens the shell.
  // The twelve pages a superadmin can open, on the dashboard.
  const menu = page.getByRole('navigation', { name: 'Main menu' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('link')).toHaveCount(12);
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await expect(page.getByText(`Signed in as ${OPERATOR.email}`)).toBeVisible();
  await expect(page.getByTestId('platform-strip')).toContainText(/PLATFORM · (EU|US)/);
  await expect(page).toHaveTitle(/^\[OPS\] Dashboard/);
  await scanBothThemes(page, 'dashboard', testInfo);

  // Two-step verification, from My account: off, then on with the QR code and its secret.
  await page.getByRole('button', { name: 'My account' }).click();
  await page.getByRole('button', { name: 'Two-step verification' }).click();
  const setup = page.getByRole('dialog', { name: 'Two-step verification' });
  await expect(setup.getByText(/^Off: your password alone signs you in\./)).toBeVisible();
  await setup.getByRole('button', { name: 'Turn on' }).click();
  secret = (await setup.getByTestId('enroll-secret').innerText()).replace(/\s+/g, '');
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await expect(
    setup.getByRole('img', { name: 'QR code for your authenticator app' }),
  ).toBeVisible();
  await scanBothThemes(page, 'two-step verification setup', testInfo);

  usedStep = stepOf();
  await setup.getByLabel('Code from the app').fill(totpCode(secret, usedStep));
  // On a signed-in session the password comes with the code (tm 482).
  await setup.getByLabel('Password').fill(OPERATOR.password);
  await setup.getByRole('button', { name: 'Activate' }).click();

  // The one-time recovery sheet holds the shell back until the codes are saved.
  const sheet = page.getByRole('list', { name: 'Recovery codes' });
  await expect(sheet).toBeVisible();
  recoveryCodes = (await sheet.getByRole('listitem').allInnerTexts()).map((code) => code.trim());
  expect(recoveryCodes).toHaveLength(10);
  expect(new Set(recoveryCodes).size).toBe(10);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await scanBothThemes(page, 'recovery sheet', testInfo);

  await expect(page.getByRole('button', { name: 'Continue to the panel' })).toBeDisabled();
  await page.getByLabel('I have saved these codes').check();
  await page.getByRole('button', { name: 'Continue to the panel' }).click();
  await expect(menu).toBeVisible();

  // Navigating is client-side and the menu marks where the operator is.
  await menu.getByRole('link', { name: 'Audit' }).click();
  await expect(page).toHaveURL(`${ADMIN}/audit`);
  await expect(menu.getByRole('link', { name: 'Audit' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('table', { name: 'Entries' })).toBeVisible();
  await scanBothThemes(page, 'audit', testInfo);

  // An address that is not a page says so, inside the shell.
  await page.goto(`${ADMIN}/no-such-page`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await scanBothThemes(page, 'not found', testInfo);

  // The session is the tab's: a reload resumes it without the password.
  expect(await page.evaluate((key) => sessionStorage.getItem(key), SESSION_KEY)).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
});

test('refuses a replayed code, accepts the next one, and signs out', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`${ADMIN}/`);
  await typePassword(page);

  await expect(page.getByRole('heading', { name: 'Enter your authenticator code' })).toBeVisible();

  // The enrolment spent this step's code. Presenting it again — within its thirty seconds, from
  // the same authenticator — is a 401 like a wrong one (replay protection).
  await page.getByLabel('Authenticator code').fill(totpCode(secret, usedStep));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('alert')).toContainText('That code did not work.');
  await expect(page.getByRole('navigation')).toHaveCount(0);

  // A reload at the code step resumes at the code step (`GET /auth/me` → 403 + `next`).
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Enter your authenticator code' })).toBeVisible();

  const fresh = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(fresh);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to the platform panel' })).toBeVisible();
  expect(await page.evaluate((key) => sessionStorage.getItem(key), SESSION_KEY)).toBeNull();
  // An own sign-out is not "your session ended".
  await expect(page.getByText('Your session ended. Sign in again.')).toHaveCount(0);
});

test('signs in with a recovery code, once', async ({ page }) => {
  await page.goto(`${ADMIN}/`);
  await typePassword(page);
  await page.getByRole('button', { name: 'Use a recovery code instead' }).click();
  await page.getByLabel('Recovery code').fill(recoveryCodes[0]!);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();

  // Each code works once.
  await typePassword(page);
  await page.getByRole('button', { name: 'Use a recovery code instead' }).click();
  await page.getByLabel('Recovery code').fill(recoveryCodes[0]!);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('alert')).toContainText('That code did not work.');
  await expect(page.getByRole('navigation')).toHaveCount(0);
});

test('reaches platform-api only through its own origin, and the tenant API knows nothing of it', async ({
  request,
}) => {
  // Through the admin server's same-origin proxy (dialled as Node must: the shard's own port):
  // the unauthenticated region the strip shows.
  const meta = await request.get(`${STACK_ADMIN}/platform/v1/meta`);
  expect(meta.ok(), `GET /platform/v1/meta → ${meta.status()}`).toBe(true);
  expect((await meta.json()) as { region: string }).toMatchObject({
    region: expect.stringMatching(/^(eu|us)$/),
  });

  // The workspace API never serves the platform surface (it is loaded in the platform process
  // only): not even to a signed-in workspace owner. Without a token it would answer 401 for any
  // path, which proves nothing about the route.
  const token = await ownerAccessToken(request);
  const tenant = await request.get(`${STACK_API}/platform/v1/meta`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(tenant.status()).toBe(404);
});

test('suspends a workspace from the panel: its owner is turned away at sign-in until the suspension is lifted', async ({
  page,
  request,
}, testInfo) => {
  // Three codes from three different thirty-second steps: the sign-in, then a fresh one for each
  // of the two destructive actions (`recentTotp`).
  test.setTimeout(180_000);

  // A workspace of its own — the seeded ones serve every other spec in parallel.
  const unique = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}`;
  const owner = { email: `owner-${unique}@suspend.test`, password: 'suspend e2e password 1' };
  const name = `Suspend Co ${unique}`;
  const signup = await request.post(`${API_BASE}/auth/signup`, {
    data: {
      email: owner.email,
      password: owner.password,
      name: 'Robin Owner',
      organization_name: name,
    },
  });
  expect(signup.ok(), `signup → ${signup.status()}`).toBe(true);
  const login = await request.post(`${API_BASE}/auth/login`, {
    data: { email: owner.email, password: owner.password },
  });
  const { memberships } = (await login.json()) as { memberships: Array<{ license_id: string }> };
  const licenseId = memberships[0]!.license_id;

  // The operator opens the workspace.
  await page.goto(`${ADMIN}/workspaces/${licenseId}`);
  await typePassword(page);
  const signInCode = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(signInCode);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();

  const act = async (label: string, confirm: string, why: string) => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('button', { name: label }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reason').fill(why);
    const code = await nextTotpCode(secret, usedStep);
    usedStep = stepOf();
    await dialog.getByLabel('Authenticator code').fill(code);
    await dialog.getByRole('button', { name: confirm }).click();
    await expect(page.getByText(`${label}: done.`)).toBeVisible();
  };

  await act('Suspend', 'Suspend', 'e2e: chargeback investigation');
  await expect(
    page.getByText('Nobody in the workspace can sign in.', { exact: false }),
  ).toBeVisible();
  await scanBothThemes(page, 'suspended workspace', testInfo);

  // The owner, at the workspace panel: the password is right, the workspace is locked.
  const tenant = await page.context().newPage();
  await tenant.goto('/');
  await tenant.getByLabel('Email').fill(owner.email);
  await tenant.getByLabel('Password').fill(owner.password);
  await tenant.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    tenant.getByText(
      'This workspace is temporarily suspended. Contact SiyahTuş support for details.',
    ),
  ).toBeVisible();
  await expect(tenant.getByRole('link', { name: 'Inbox' })).toHaveCount(0);

  await act('Lift suspension', 'Lift suspension', 'e2e: investigation closed');

  // Back in: a fresh workspace opens on its first-run wizard.
  await tenant.getByRole('button', { name: 'Sign in' }).click();
  await expect(tenant.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
});

test('opens the Operations page: every section answers from the real stack and passes axe', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);

  await page.goto(`${ADMIN}/operations`);
  await typePassword(page);
  const signInCode = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(signInCode);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: 'Operations', level: 1 })).toBeVisible();

  for (const heading of [
    'Scheduler jobs',
    'Job queues',
    'Webhook deliveries',
    'SIEM export',
    'Event partitions',
    'Unverified sign-ups',
    'Component status',
  ]) {
    await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeVisible();
  }

  // The partitions are the real `events` table's, read past row-level security.
  const partitions = page.getByRole('table', { name: 'Monthly partitions of the events table' });
  await expect(partitions).toContainText('events_default');
  // The queue table is there; the document worker is not part of this build.
  const queues = page.getByRole('table', {
    name: 'Background job queues and what is waiting in them',
  });
  await expect(queues).toContainText('AI replies');
  await expect(queues.getByRole('row', { name: /Document worker/ })).toContainText('Not installed');
  // Whatever the stack's scheduler is doing, the page said so rather than failing.
  await expect(page.getByText('This section could not be loaded')).toHaveCount(0);
  await expect(
    page.getByRole('list', { name: 'Component status' }).getByRole('listitem'),
  ).toHaveCount(12);

  await scanBothThemes(page, 'operations', testInfo);
});

test('enters a workspace as its owner, read-only: a tab of its own under the red band, a refused write, then "End session"', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(180_000);

  // A workspace of its own, set up past the first-run wizard — the seeded ones serve every other
  // spec in parallel, and a session writes to its workspace's audit trail.
  const unique = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}`;
  const owner = {
    email: `owner-${unique}@impersonate.test`,
    password: 'impersonate e2e password 1',
    orgPrefix: `Impersonate Co ${unique}`,
  };
  const signup = await request.post(`${API_BASE}/auth/signup`, {
    data: {
      email: owner.email,
      password: owner.password,
      name: 'Robin Owner',
      organization_name: owner.orgPrefix,
    },
  });
  expect(signup.ok(), `signup → ${signup.status()}`).toBe(true);
  const ownerToken = await ownerAccessTokenFor(request, owner);
  const setUp = await request.post(`${API_BASE}/onboarding/complete`, {
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  expect(setUp.ok(), `onboarding/complete → ${setUp.status()}`).toBe(true);
  const me = await request.get(`${API_BASE}/auth/me`, {
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  const { license_id: licenseId } = (await me.json()) as { license_id: string };

  // The operator opens the workspace and asks for a read-only session as its owner.
  await page.goto(`${ADMIN}/workspaces/${licenseId}`);
  await typePassword(page);
  const signInCode = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(signInCode);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: owner.orgPrefix, level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Enter as customer' }).click();
  const dialog = page.getByRole('dialog');
  const member = dialog.getByLabel('Member', { exact: true });
  const option = member.locator('option', { hasText: owner.email });
  await expect(option).toHaveCount(1);
  await member.selectOption((await option.getAttribute('value'))!);
  await expect(dialog.getByRole('radio', { name: /Read-only/ })).toBeChecked();
  await dialog.getByLabel('Reason').fill('e2e: the owner reports an empty inbox');
  await dialog.getByRole('button', { name: 'Create the link' }).click();

  const ready = page.getByTestId('impersonation-handoff');
  await expect(ready).toContainText(`Read-only session as ${owner.email}.`);
  await scanBothThemes(page, 'impersonation link', testInfo);

  // The link opens the workspace panel in a tab of its own, signed in as the owner.
  const opened = page.context().waitForEvent('page');
  await ready.getByRole('link', { name: 'Open the workspace' }).click();
  const tab = await opened;
  const band = tab.getByRole('region', { name: 'Support session' });
  await expect(band).toContainText(`Signed in as ${owner.email} — read-only`);
  await expect(band).toContainText(/Ends in (29|30):\d\d/);
  await expect(tab.getByRole('link', { name: 'Inbox' })).toBeVisible();
  // The one-time code is out of the address bar.
  expect(new URL(tab.url()).hash).toBe('');
  assertNoBlockingViolations(
    await scanScreen(tab, 'Console under a support session', testInfo, {
      include: '[data-testid="impersonation-banner"]',
    }),
  );

  // What the tab holds reads as the owner and writes nothing.
  const stored = await tab.evaluate(() => sessionStorage.getItem('siyahtus.impersonation'));
  const { token } = JSON.parse(stored!) as { token: string };
  const write = await request.post(`${API_BASE}/settings/tags`, {
    headers: { authorization: `Bearer ${token}` },
    data: { name: 'from-support' },
  });
  expect(write.status()).toBe(403);
  expect(((await write.json()) as { error: { type: string } }).error.type).toBe(
    'impersonation_read_only',
  );

  // "End session": the tab says it is over, and what it held is dead.
  await band.getByRole('button', { name: 'End session' }).click();
  await expect(tab.getByTestId('impersonation-ended')).toContainText('You ended the session.');
  await expect(band).toHaveCount(0);
  const after = await request.get(`${API_BASE}/auth/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(after.status()).toBe(401);

  // The root panel no longer lists it as open (opening the link closed the dialog).
  await page.goto(`${ADMIN}/support`);
  await expect(page.getByText('No operator is inside a workspace right now.')).toBeVisible();
});

test('opens the Security page: blocks a domain with a reason, lifts it, every section answers and passes axe', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);

  await page.goto(`${ADMIN}/security`);
  await typePassword(page);
  const signInCode = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(signInCode);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: 'Security', level: 1 })).toBeVisible();

  for (const heading of [
    'Sign-up blocklist',
    'Failed sign-ins',
    'Sign-ups by address',
    'Abuse counters',
    'Impersonation sessions',
  ]) {
    await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeVisible();
  }
  // No section failed, and the sign-up address count says it is not kept rather than showing nothing.
  await expect(page.getByText('This section could not be loaded')).toHaveCount(0);
  await expect(page.getByText('does not keep the address it came from')).toBeVisible();

  const blocklist = page.getByRole('region', { name: 'Sign-up blocklist' });
  await blocklist.getByRole('button', { name: 'Block…' }).click();
  const add = page.getByRole('dialog');
  await add.getByLabel('Value').fill('*.E2E-Burner.test');
  await add.getByLabel('Reason').fill('End-to-end check of the sign-up blocklist');
  await add.getByRole('button', { name: 'Block' }).click();
  // Stored the way the sign-up gate compares it.
  await expect(blocklist.getByRole('cell', { name: 'e2e-burner.test', exact: true })).toBeVisible();

  await blocklist.getByRole('button', { name: 'Lift the block on e2e-burner.test' }).click();
  const lift = page.getByRole('dialog');
  await lift.getByLabel('Reason').fill('End-to-end check done');
  await lift.getByRole('button', { name: 'Lift' }).click();
  await expect(blocklist.getByRole('cell', { name: 'e2e-burner.test', exact: true })).toHaveCount(
    0,
  );

  await scanBothThemes(page, 'security', testInfo);
});

test('opens Settings › AI: both providers read from the environment, the stub answers the connection test, axe passes', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);

  await page.goto(`${ADMIN}/settings`);
  await typePassword(page);
  const signInCode = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(signInCode);
  await page.getByRole('button', { name: 'Verify' }).click();
  const ai = page.getByRole('region', { name: 'AI providers' });
  await expect(ai.getByRole('heading', { name: 'AI providers', level: 2 })).toBeVisible();
  // Nothing is stored on the e2e stack: the tenant API runs on its environment (the stub).
  await expect(ai.getByText('From the environment', { exact: true })).toHaveCount(2);
  await expect(ai.getByText('No re-embedding recorded.')).toBeVisible();

  await ai.getByRole('button', { name: 'Test the model', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('End-to-end check of the connection test');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(
    ai.getByText(/^Model: answered in \d+ ms \(mock, From the environment\)\.$/),
  ).toBeVisible();

  await scanBothThemes(page, 'settings-ai', testInfo);
});

test('opens Billing › Payment queue and Payment settings: every section answers from the real stack and passes axe', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);

  await page.goto(`${ADMIN}/billing`);
  await typePassword(page);
  const signInCode = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(signInCode);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: 'Billing', level: 1 })).toBeVisible();

  // Read only: the switches are the whole stack's, and the tenant specs pay against them.
  await page.getByRole('tab', { name: 'Payment queue' }).click();
  for (const heading of ['Crypto payment requests', 'Bank transfers']) {
    await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeVisible();
  }
  await expect(page.getByText(/could not be loaded/)).toHaveCount(0);
  await scanBothThemes(page, 'billing-payment-queue', testInfo);

  await page.getByRole('tab', { name: 'Payment settings' }).click();
  for (const heading of ['Payment methods', 'Bank account', 'Statement issuer']) {
    await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeVisible();
  }
  await expect(page.getByText(/could not be loaded/)).toHaveCount(0);
  // Nothing stored on the e2e stack: ADR-13a's defaults — both manual methods on, cards off.
  await expect(page.getByRole('checkbox', { name: 'Bank transfer (SWIFT)' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Card \(Stripe\)/ })).not.toBeChecked();
  await scanBothThemes(page, 'billing-payment-settings', testInfo);
});

test('works the operator directory: invites an operator, who accepts and enrols, then changes their role and disables them', async ({
  page,
  request,
  browser,
}, testInfo) => {
  // Four codes from four different thirty-second steps: the sign-in, the invitation, the role and
  // the disabling (each one is a `recentTotp` action).
  test.setTimeout(300_000);
  const invitee = `invitee-${Date.now().toString(36)}@platform.test`;

  await page.goto(`${ADMIN}/admins`);
  await typePassword(page);
  const signInCode = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(signInCode);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: 'Admins', level: 1 })).toBeVisible();

  const operators = page.getByRole('table', { name: 'Operators' });
  await expect(operators.getByText(OPERATOR.email)).toBeVisible();
  await expect(operators.getByText('(you)')).toBeVisible();
  await scanBothThemes(page, 'admins directory', testInfo);

  /** One dialog action: reason, a fresh code, confirm. */
  const confirmWithCode = async (confirm: string, why: string) => {
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reason').fill(why);
    const code = await nextTotpCode(secret, usedStep);
    usedStep = stepOf();
    await dialog.getByLabel('Authenticator code').fill(code);
    await dialog.getByRole('button', { name: confirm, exact: true }).click();
  };

  // Invite.
  await page.getByRole('button', { name: 'Invite an operator' }).click();
  await page.getByRole('dialog').getByLabel('Email address').fill(invitee);
  await page.getByRole('dialog').getByLabel('Role').selectOption('support');
  await confirmWithCode('Send invitation', 'e2e: joins the support rota');
  await expect(page.getByText(`Invitation sent to ${invitee}.`)).toBeVisible();
  const pending = page.getByRole('table', { name: 'Pending invitations' });
  await expect(pending.getByText(invitee)).toBeVisible();
  await scanBothThemes(page, 'admins directory with an invitation', testInfo);

  // The invitee follows the mailed link and chooses a password — which signs them in (tm 482) —
  // then sets up an authenticator from My account.
  const mail = await waitForMail(request, invitee, 'invited to operate');
  // A browser context of their own: the operator's session lives in this tab's storage, and a
  // second tab of the same context would be handed it.
  const joinerContext = await browser.newContext({ locale: 'en-US' });
  const joiner = await joinerContext.newPage();
  await joiner.goto(linkIn(mail, '/invite'));
  await joiner.getByLabel('Password').fill('e2e invitee password 1');
  await joiner.getByRole('button', { name: 'Accept and continue' }).click();
  await expect(joiner.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
  await joiner.getByRole('button', { name: 'My account' }).click();
  await joiner.getByRole('button', { name: 'Two-step verification' }).click();
  const joinerSetup = joiner.getByRole('dialog', { name: 'Two-step verification' });
  await joinerSetup.getByRole('button', { name: 'Turn on' }).click();
  const joinerSecret = (await joinerSetup.getByTestId('enroll-secret').innerText()).replace(
    /\s+/g,
    '',
  );
  await joinerSetup.getByLabel('Code from the app').fill(totpCode(joinerSecret));
  await joinerSetup.getByLabel('Password').fill('e2e invitee password 1');
  await joinerSetup.getByRole('button', { name: 'Activate' }).click();
  await joiner.getByLabel('I have saved these codes').check();
  await joiner.getByRole('button', { name: 'Continue to the panel' }).click();
  await expect(joiner.getByRole('navigation', { name: 'Main menu' })).toBeVisible();

  // The directory now lists them as an operator with an authenticator, and the invitation is spent.
  await page.reload();
  const row = page.getByRole('row').filter({ hasText: invitee });
  await expect(row.getByText('Support', { exact: true })).toBeVisible();
  await expect(row.getByText('Set up', { exact: true })).toBeVisible();
  await expect(page.getByText('No invitation is waiting.')).toBeVisible();

  const choose = async (label: string) => {
    await row.getByRole('button', { name: `Actions for ${invitee}` }).click();
    await row.getByRole('button', { name: label, exact: true }).click();
  };

  // Role.
  await choose('Change role');
  await page.getByRole('dialog').getByLabel('Role').selectOption('billing');
  await confirmWithCode('Change role', 'e2e: moves to the finance rota');
  await expect(page.getByText(`${invitee} is now Billing.`)).toBeVisible();
  await expect(row.getByText('Billing', { exact: true })).toBeVisible();

  // Disable: the row says so, and the invitee's open session is over.
  await choose('Disable');
  await confirmWithCode('Disable', 'e2e: leaves the rota');
  await expect(page.getByText(`${invitee} was disabled.`)).toBeVisible();
  await expect(row.getByText(/^Disabled /)).toBeVisible();
  await scanBothThemes(page, 'admins directory with a disabled operator', testInfo);
  // (`/invite` is the page they are still on, and it answers a signed-out visitor with its own
  // page; the address bar was cleared of the token, so go to the panel's front door.)
  await joiner.goto(`${ADMIN}/`);
  await expect(
    joiner.getByRole('heading', { name: 'Sign in to the platform panel' }),
  ).toBeVisible();
  await joinerContext.close();
});

test('reads the audit trail the operations left, verifies the chain, exports a signed page, lists the operator’s sessions and renews the recovery sheet', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);

  await page.goto(`${ADMIN}/audit`);
  await typePassword(page);
  const signInCode = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await page.getByLabel('Authenticator code').fill(signInCode);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: 'Audit', level: 1 })).toBeVisible();

  // The trail, filtered to one action of the story above.
  const entries = page.getByRole('table', { name: 'Entries' });
  await expect(entries.getByText('admin.invited')).toBeVisible();
  await page.getByLabel('Action').selectOption('admin.role_changed');
  await expect(entries.getByText('admin.role_changed')).toBeVisible();
  await expect(entries.getByText('admin.invited')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(entries.getByText('admin.invited')).toBeVisible();

  // Verify: the chain the suite has written so far is whole.
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await expect(page.getByText(/^The chain is intact: \d+ entries checked/)).toBeVisible();

  // Export: a file, and what the page says about itself.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export from the start' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^platform-audit-\d+-\d+\.ndjson$/);
  const facts = page.getByLabel('The exported page');
  await expect(facts.getByText('Intact')).toBeVisible();
  await expect(facts.getByText('Signature (X-Siyahtus-Signature)')).toBeVisible();
  await expect(facts.getByText('No — this was the last page')).toBeVisible();
  await scanBothThemes(page, 'audit with a verification and an export', testInfo);

  // My account: the sessions, then a new recovery sheet.
  await page.getByRole('button', { name: 'My account' }).click();
  await page.getByRole('button', { name: 'My sessions' }).click();
  const sessions = page.getByRole('dialog');
  await expect(sessions.getByRole('table', { name: 'My sessions' })).toBeVisible();
  await expect(sessions.getByText('This session')).toHaveCount(1);
  await scanBothThemes(page, 'my sessions', testInfo);
  await sessions.getByRole('button', { name: 'Sign out all other sessions' }).click();
  await expect(sessions.getByText(/^Other sessions ended: \d+\.$/)).toBeVisible();
  await sessions.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'My account' }).click();
  await page.getByRole('button', { name: 'Renew recovery codes' }).click();
  const renew = page.getByRole('dialog');
  const code = await nextTotpCode(secret, usedStep);
  usedStep = stepOf();
  await renew.getByLabel('Authenticator code').fill(code);
  await renew.getByRole('button', { name: 'Renew codes' }).click();
  const sheet = page.getByRole('list', { name: 'Recovery codes' });
  await expect(sheet).toBeVisible();
  const renewed = (await sheet.getByRole('listitem').allInnerTexts()).map((c) => c.trim());
  expect(renewed).toHaveLength(10);
  // Ten new codes: none of the sheet issued at enrolment survives.
  expect(renewed.filter((c) => recoveryCodes.includes(c))).toEqual([]);
  await page.getByLabel('I have saved these codes').check();
  await page.getByRole('button', { name: 'Continue to the panel' }).click();
  await expect(page.getByRole('heading', { name: 'Audit', level: 1 })).toBeVisible();
});
