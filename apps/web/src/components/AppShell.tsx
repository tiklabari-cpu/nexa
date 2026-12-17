/**
 * The persistent shell: icon rail on the left, the active module beside it.
 *
 * Routes are deep-linkable (`/app/reports`, not a tab in component state) as
 * PRD §8.1 requires — an agent needs to be able to send a colleague a link to
 * what they are looking at, and a reload must not drop them back to the inbox.
 *
 * Every module in the rail is built and reachable. Earlier revisions rendered
 * the unbuilt ones as disabled entries — visible but inert, which said "not
 * here yet" rather than implying the product lacked them. Nothing is inert now,
 * so that branch is gone rather than kept as untested code.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useApiClient, useAuth, useBrand } from '../lib/auth-store.js';
import { useDeployment } from '../lib/deployment.js';
import { liveDataApps } from '../lib/live-apps.js';
import { confirmLeave } from '../lib/dirty-guard.js';
import { LOCALES, LOCALE_NAMES, useLocale, useTranslate } from '../lib/i18n.js';
import { enumLabel } from '../lib/enum-label.js';
import { useNavPinned } from '../lib/nav-store.js';
import { THEMES, THEME_NAMES, useTheme, type Theme } from '../lib/theme.js';
import {
  APP_HEIGHT_VAR,
  isNarrowLayout,
  useViewportLayout,
  useVisualViewportHeight,
} from '../lib/viewport.js';
import { FontPicker } from './FontPicker.js';
import { InviteTeammates, usePendingInvitations } from '../features/team/InviteTeammates.js';
import { CreateTeamButton } from '../features/team/CreateTeamButton.js';
import { roleAtLeast } from '../features/team/RoleMenu.js';
import { useRealtime } from '../features/inbox/useInbox.js';
import { AudioUnlockHint } from '../features/notifications/AudioUnlockHint.js';
import { useNotifications } from '../features/notifications/useNotifications.js';
import { CommandPalette } from './CommandPalette.js';
import { CopilotDrawer } from './CopilotDrawer.js';
import { ShortcutsHost } from './ShortcutsModal.js';
import { NarrowScreenNotice, useNarrowScreenNotice } from './NarrowScreenNotice.js';
import { MaintenancePage, NoticeBar } from './NoticeBar.js';
import { ImpersonationBanner } from './ImpersonationBanner.js';
import { OwnershipTransferBanner } from '../features/ownership/OwnershipTransferBanner.js';
import { useNotice } from '../lib/notice.js';
import { PresenceAvatars } from './PresenceAvatars.js';
import { PresenceNotices } from './PresenceNotices.js';
import { FOOTER, MODULES, isNavVisible, type NavDestination } from './navigation.js';
import {
  resetCopilotDrawer,
  useCopilotDrawerStore,
} from '../features/copilot/copilotDrawerStore.js';
import { useShortcut } from '../lib/shortcuts.js';
import { useSuggestionBadge } from '../features/playbook/useSuggestionBadge.js';
import { Dropdown } from './ui/index.js';

/** Matches the toggle's `aria-controls` to the rail it expands/collapses. */
const NAV_ID = 'app-shell-nav';

/** The shell's one `<main>`, and where the skip link lands (tm 259.20 · O15). */
const MAIN_ID = 'main';

export function AppShell(): ReactElement {
  const t = useTranslate();
  const narrow = useNarrowScreenNotice();
  const { maintenance } = useNotice();
  // Below the desktop layout the shell is as tall as what is visible, so the
  // composer stays above an on-screen keyboard (GV-04 · tm 385).
  const narrowLayout = isNarrowLayout(useViewportLayout());
  useVisualViewportHeight(narrowLayout);

  // The Copilot drawer (IN-09) opens from every screen: the key lives here, in
  // the one component that is on every screen. Its conversation is dropped with
  // the shell, so signing out leaves nothing behind for the next person.
  const toggleCopilot = useCopilotDrawerStore((s) => s.toggle);
  useShortcut('copilot.toggle-drawer', toggleCopilot);
  useEffect(() => resetCopilotDrawer, []);

  // Full maintenance (tm 389.13): nothing in the console would work, so it is
  // not drawn; the notice is polled, and the console returns when it ends.
  if (maintenance?.mode === 'full') return <MaintenancePage />;

  return (
    <div
      className="flex h-full flex-col bg-canvas text-content"
      style={narrowLayout ? { height: `var(${APP_HEIGHT_VAR}, 100%)` } : undefined}
    >
      {/* First stop of the Tab order: a keyboard user would otherwise walk the whole
          rail before reaching the page. Focus is moved by hand rather than left to
          the `#main` fragment, which would also rewrite the address bar. */}
      <a
        href={`#${MAIN_ID}`}
        onClick={(event) => {
          event.preventDefault();
          document.getElementById(MAIN_ID)?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-content focus:shadow-lg"
      >
        {t('shell.skipToContent')}
      </a>
      {/* An operator signed in as this member (tm 389.15): first, above everything. */}
      <ImpersonationBanner />
      <NoticeBar />
      <SandboxBadge />
      <TrialBanner />
      {/* A workspace changing hands, for the three people it concerns (RL-05). */}
      <OwnershipTransferBanner />
      {/* Why your availability changed, and chats a lead must look at (WG-03). */}
      <PresenceNotices />
      {/* A screen not yet laid out below 1024 px says so, above itself (GV-04). */}
      {narrow.show && <NarrowScreenNotice onContinue={narrow.continueAnyway} />}
      <div className="flex min-h-0 flex-1">
        <IconRail />
        {/* The page is a flex child of this region exactly as it was of the row
            above, so every module keeps its box. Below the desktop breakpoint a
            module wider than the window (a fixed menu, a wide table) scrolls
            sideways in here rather than sliding the whole page (tm 259.25 · O6).
            `relative` makes it the containing block of the absolutely placed
            things inside (every `sr-only` label): with `<body>` as theirs they
            sat at their scrolled-away x and widened the document by up to 331 px. */}
        <main
          id={MAIN_ID}
          tabIndex={-1}
          className="flex min-h-0 min-w-0 flex-1 outline-none max-lg:relative max-lg:overflow-x-auto"
        >
          <Outlet />
        </main>
        {/* Beside the page, not over it: it stays open across navigation. */}
        <CopilotDrawer />
      </div>
      {/* Reachable from every module: ⌘K opens it, and it lives outside the
          scrolling area so it overlays whatever is on screen. */}
      <CommandPalette />
      {/* The one key listener, and the "?" window it opens (IN-08). */}
      <ShortcutsHost />
      <RealtimeOwner />
      {/* A chime the browser would not play yet (IN-10). */}
      <AudioUnlockHint />
    </div>
  );
}

/**
 * The session's one realtime connection, and the notifications it drives
 * (FR-MOD-13.8 · FR-EK-C.1).
 *
 * **Why the shell.** Both hooks used to be mounted by `InboxPage`, so the
 * socket's lifetime was one route's lifetime: opening Reports closed the
 * connection, and with it went the sound, the desktop notification and the
 * unread badge — an agent looking at a report was simply not told that a
 * customer had written. The shell is mounted once for everything under `/app`
 * and survives every navigation inside it, so the connection is opened once
 * per session and no amount of moving between modules reconnects it.
 *
 * **Why a component that renders nothing** rather than two calls in `AppShell`
 * itself. Both hooks hold state that a push moves — the unread count, and
 * (before this) the connection status. Held in `AppShell`, every arriving
 * message would re-render the rail, the banners and the active module along
 * with it. Held here, a push re-renders a component with no output. The status
 * goes out through `lib/realtime-status.ts` for the same reason, so the inbox's
 * connection dot updates without anything above it re-rendering.
 *
 * **What did not change.** Pushes still reach the inbox through the app-wide
 * React Query cache and the typing/conflict stores (`applyPush`), which sit
 * above the router and never cared which component opened the socket. And a
 * notification is still suppressed while the tab is focused
 * (`decideNotification`): "the agent is here, do not interrupt them" is
 * deliberately unchanged by this move — see `notifications.ts`.
 */
function RealtimeOwner(): null {
  const notifier = useNotifications();
  useRealtime(notifier.handlePush);
  return null;
}

interface SandboxInfo {
  is_sandbox: boolean;
}

/**
 * "You are in a sandbox" (FR-MOD-11.5 · 11.5-g) — persistent across every
 * module, because it is the one fact a person must not lose track of: acting
 * on this workspace touches no production data and nothing here is billed.
 *
 * **Read the module doc on `Sandbox.tsx` before touching this.** `is_sandbox`
 * is read fresh from `GET /settings/sandbox` — the same query key that screen
 * uses, so the two share one cache — never inferred from a client flag,
 * `localStorage`, or the current route. A caller below `admin`
 * (`minimumRole: 'admin'` on that route) simply gets a 403, which resolves to
 * `!data` the same way `TrialBanner`'s billing read does below: no retry
 * storm, no banner, not a claim either way about which workspace this is.
 */
function SandboxBadge(): ReactElement | null {
  const api = useApiClient();
  const t = useTranslate();
  const { data } = useQuery({
    queryKey: ['settings', 'sandbox'],
    queryFn: () => api.get<SandboxInfo>('/settings/sandbox'),
    retry: false,
    staleTime: 60_000,
  });

  if (!data?.is_sandbox) return null;

  return (
    <div
      role="status"
      data-testid="sandbox-badge"
      className="flex items-center justify-center gap-2 border-b border-border bg-warning/10 px-4 py-1.5 text-xs text-content"
    >
      <span aria-hidden="true">◐</span>
      <span>{t('shell.sandbox.notice')}</span>
    </div>
  );
}

interface TrialInfo {
  access: 'trialing' | 'active' | 'read_only';
  trial: { days_remaining: number | null };
}

/**
 * Trial countdown + Subscribe (FR-MOD-00.2, 01.1.6).
 *
 * A thin bar rather than a rail item: the rail is icon-width, and "12 days
 * left · Subscribe" is text that has to be readable from any module. It reads
 * the same `['billing', 'subscription']` the Billing page does, so the count is
 * one source and the cache is shared.
 *
 * Only owners and admins carry a billing scope; for anyone else the read is a
 * 403, which resolves to no banner rather than a retry storm — the people who
 * cannot subscribe are also the ones not nagged to. An active workspace shows
 * nothing at all.
 *
 * The public pilot sells nothing and hides Billing, so it has a bar of its own
 * ({@link PilotTrialBanner}, tm 257.15) — and a different source, because the
 * people who most need to hear that the trial is over are the agents this one
 * never reaches.
 */
function TrialBanner(): ReactElement | null {
  const { pilot_mode: pilotMode } = useDeployment();
  return pilotMode ? <PilotTrialBanner /> : <BillingTrialBanner />;
}

function BillingTrialBanner(): ReactElement | null {
  const api = useApiClient();
  const t = useTranslate();
  const { data } = useQuery({
    queryKey: ['billing', 'subscription'],
    queryFn: () => api.get<TrialInfo>('/billing/subscription'),
    retry: false,
    staleTime: 60_000,
  });

  if (!data || data.access === 'active') return null;

  const readOnly = data.access === 'read_only';
  const days = data.trial.days_remaining ?? 0;

  return (
    <TrialBar kind={readOnly ? 'ended' : 'remaining'}>
      <span aria-hidden="true">◈</span>
      <span>{readOnly ? t('shell.trial.ended') : t('shell.trial.remaining', { count: days })}</span>
      <NavLink
        to="/app/billing"
        // A 24 px target (WCAG 2.5.8) and the same unsaved-work question every
        // other way out of the module asks (FR-MOD-06.2.1) — tm 259.21 · D2.
        onClick={(event) => {
          if (!confirmLeave()) event.preventDefault();
        }}
        className="-my-1 inline-flex min-h-6 min-w-6 items-center justify-center font-semibold text-content-brand underline-offset-2 hover:underline"
      >
        {t('shell.subscribe')}
      </NavLink>
    </TrialBar>
  );
}

/**
 * The trial bar's frame: the text, and a close button at the far right that hides it for the rest
 * of the browser session. The choice is remembered per kind ("ended" is a different message from
 * "N days left"), so dismissing the countdown does not hide the day the trial actually ends.
 */
const TRIAL_DISMISS_KEY = 'siyahtus.trialBar.dismissed';

function TrialBar({ kind, children }: { kind: string; children: ReactNode }): ReactElement | null {
  const t = useTranslate();
  const [hidden, setHidden] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(TRIAL_DISMISS_KEY) === kind;
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  return (
    <div
      role="status"
      data-testid="trial-badge"
      className="relative flex items-center justify-center gap-2 border-b border-border bg-brand-500/10 py-1.5 pl-4 pr-10 text-xs text-content"
    >
      {children}
      <button
        type="button"
        aria-label={t('shell.trial.dismiss')}
        data-testid="trial-badge-dismiss"
        onClick={() => {
          try {
            sessionStorage.setItem(TRIAL_DISMISS_KEY, kind);
          } catch {
            /* private mode: it stays hidden until the next load */
          }
          setHidden(true);
        }}
        className="absolute right-2 top-1/2 inline-flex min-h-6 min-w-6 -translate-y-1/2 items-center justify-center rounded text-base leading-none text-content-secondary hover:text-content"
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

const DAY_MS = 86_400_000;

/**
 * The pilot's trial bar, for **every role** (tm 257.15 · ADR K-d §3.1).
 *
 * Fed by `agent.license`, which `GET /auth/me` carries for any caller — not by
 * `/billing/subscription`, whose billing scope an agent does not have, which is
 * why an agent used to see no bar and learned the trial was over only from a
 * refused write. Where the old bar offered Subscribe, this one offers the
 * contact address (`GET /deployment` → `contact_email`) as a `mailto:` link:
 * nothing is for sale in the pilot, so the way on is to write to the operator.
 *
 * The address is placed by the sentence, not beside it: `{email}` sits where
 * each language wants it, and the bar splits the finished text there to make it
 * a link. The profile is read once per session, so a trial that ends mid-session
 * is learned from the 402 the next write gets (`common.pilot.licenseExpired`).
 */
function PilotTrialBanner(): ReactElement | null {
  const t = useTranslate();
  const { contact_email: email } = useDeployment();
  const license = useAuth((s) => s.agent?.license);

  if (!license || license.access === 'active') return null;

  const readOnly = license.access === 'read_only';
  const days =
    license.trial_ends_at === null
      ? 0
      : Math.max(0, Math.ceil((Date.parse(license.trial_ends_at) - Date.now()) / DAY_MS));
  const prefix = email ? 'shell.pilotTrial' : 'shell.pilotTrial.noContact';
  const sentence = readOnly
    ? t(`${prefix}.ended`, { email: email ?? '' })
    : t(`${prefix}.remaining`, { count: days, email: email ?? '' });
  const at = email ? sentence.indexOf(email) : -1;

  return (
    <TrialBar kind={readOnly ? 'ended' : 'remaining'}>
      <span aria-hidden="true">◈</span>
      <span>
        {email && at >= 0 ? (
          <>
            {sentence.slice(0, at)}
            <a href={`mailto:${email}`} className="font-semibold text-content-brand underline">
              {email}
            </a>
            {sentence.slice(at + email.length)}
          </>
        ) : (
          sentence
        )}
      </span>
    </TrialBar>
  );
}

function IconRail(): ReactElement {
  const t = useTranslate();
  const scopes = useAuth((s) => s.agent?.scopes ?? []);
  const accountId = useAuth((s) => s.agent?.account_id);
  const role = useAuth((s) => s.agent?.role ?? null);
  const { pinned: pinnedChoice, setPinned } = useNavPinned(accountId);
  // Below 1024 px the rail is the icon column whatever was chosen on a desktop:
  // a 240 px menu would take a phone's whole width (GV-04 · tm 385).
  const narrowLayout = isNarrowLayout(useViewportLayout());
  const pinned = pinnedChoice && !narrowLayout;
  // `POST /invitations` requires `accounts--all:rw` (ADMIN_SCOPES) — an agent
  // role never carries it, so the rail hides the door rather than showing one
  // that only 403s (FR-MOD-01.1.5).
  const canInvite = roleAtLeast(role, 'admin');
  // `POST /groups` requires `groups--all:rw` — `Teams.tsx`'s own `canManage` gate.
  const canManageTeams = scopes.includes('groups--all:rw');
  const badges = useNavBadges();
  const { pilot_mode: pilotMode } = useDeployment();

  return (
    <nav
      id={NAV_ID}
      aria-label={t('shell.modules')}
      className={`flex shrink-0 flex-col gap-1 bg-rail py-3 ${
        pinned ? 'w-60 items-stretch px-2' : 'w-rail items-center'
      }`}
    >
      <AppMenu />

      {!narrowLayout && <NavPinToggle pinned={pinned} onToggle={() => setPinned(!pinned)} />}

      {MODULES.filter((item) => isNavVisible(item, scopes, pilotMode, role)).map((item) => (
        <RailButton
          key={item.to}
          item={badges[item.to] ? { ...item, badge: badges[item.to] } : item}
          pinned={pinned}
        />
      ))}

      <div className={`mt-auto flex flex-col gap-1 ${pinned ? 'items-stretch' : 'items-center'}`}>
        {/* Online teammates (FR-MOD-01.1.4) — above the account avatar, so the
            rail ends with "who else is here" and then "who I am". */}
        <PresenceAvatars pinned={pinned} />
        {/* Qualified leads (FR-MOD-01.1.2) — "what needs a look", between who's
            online and who to invite. */}
        <LeadsPill pinned={pinned} />
        {(canInvite || canManageTeams) && (
          <QuickCreateMenu pinned={pinned} canInvite={canInvite} canManageTeams={canManageTeams} />
        )}
        {FOOTER.filter((item) => isNavVisible(item, scopes, pilotMode)).map((item) => (
          <RailButton key={item.to} item={item} pinned={pinned} />
        ))}
        <AccountMenu />
      </div>
    </nav>
  );
}

interface ChatCountEnvelope {
  total: number;
}

/**
 * Live counts overlaid on the rail (FR-MOD-01.2 — "badge sayaç"). Both sources
 * are counts the module already exposes server-side rather than a new
 * endpoint: Inbox sums the `unassigned` + `queued` views — mutually exclusive
 * in `chat-service.ts`'s `viewFilter` (assigned-or-queued is one of the two,
 * never both), so summing double-counts nothing — and Team reads the same
 * pending-invite list `InviteTeammates.tsx` already queries under
 * `['invitations']`, so this shares that cache rather than adding a second
 * request once that page is open. A caller without the read scope gets a 403
 * that resolves to no entry, the same way `TrialBanner`'s billing read above
 * resolves to no banner — no retry storm (`retry: false`), no badge.
 */
function useNavBadges(): Partial<Record<string, { count: number; ariaLabel: string }>> {
  const api = useApiClient();
  const t = useTranslate();

  const unassigned = useQuery({
    queryKey: ['chats', 'count', 'unassigned'],
    // paging-exempt: only `total` is read, same reasoning as `LeadsPill` below.
    queryFn: () => api.get<ChatCountEnvelope>('/chats?view=unassigned&limit=1'),
    retry: false,
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
  const queued = useQuery({
    queryKey: ['chats', 'count', 'queued'],
    queryFn: () => api.get<ChatCountEnvelope>('/chats?view=queued&limit=1'),
    retry: false,
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
  const invitations = usePendingInvitations();
  // The suggestions a Team Lead or administrator has not decided (AI-23 · tm 318.2).
  const role = useAuth((s) => s.agent?.role ?? null);
  const suggestions = useSuggestionBadge(roleAtLeast(role, 'team_lead'));

  const badges: Partial<Record<string, { count: number; ariaLabel: string }>> = {};

  const inboxCount = (unassigned.data?.total ?? 0) + (queued.data?.total ?? 0);
  if (inboxCount > 0) {
    badges['/app/inbox'] = {
      count: inboxCount,
      ariaLabel: t('shell.nav.badge.inbox', { count: inboxCount }),
    };
  }

  const teamCount = invitations.data?.items.length ?? 0;
  if (teamCount > 0) {
    badges['/app/team'] = {
      count: teamCount,
      ariaLabel: t('shell.nav.badge.team', { count: teamCount }),
    };
  }

  if (suggestions > 0) {
    badges['/app/playbook'] = {
      count: suggestions,
      ariaLabel: t('shell.nav.badge.suggestions', { count: suggestions }),
    };
  }

  return badges;
}

/**
 * The logo opens the app menu (FR-MOD-01.1.1) — a control distinct from
 * `NavPinToggle` right beside it, because a single `aria-expanded` cannot mean
 * both "this menu is open" and "the rail is pinned" at once: PRD's
 * "Logo/Hamburger" pairing becomes two adjacent buttons rather than one
 * overloaded one (the audit that opened this gap flagged exactly that
 * confusion risk).
 *
 * `BrandSwitcher` is nested inside this menu's panel rather than removed —
 * the audit's complaint was that the rail had no *app* menu at all, not that
 * brand-switching was the wrong feature. `brands.spec.ts` opens this menu
 * before reaching for the brand switcher for the same reason: a closed
 * `<details>` does not render its descendants (a real `display: none`, not
 * just the `hidden group-open:block` override `Dropdown`'s own doc explains),
 * so nesting one moves *when* the switcher is reachable, not just where.
 *
 * Beyond that, content is deliberately thin: the one destination the rail has
 * no icon for. `Integrations.tsx`'s own comment says why — "the Apps route is
 * not on the module rail, so without this entry it can only be reached by
 * typing the URL." No new endpoint opens for it.
 */
function AppMenu(): ReactElement {
  const t = useTranslate();
  // The pilot has no marketplace to link to (tm 257.18) — unless it runs live
  // cards, which are then the marketplace (tm 263).
  const deployment = useDeployment();
  const showApps = !deployment.pilot_mode || liveDataApps(deployment).length > 0;

  return (
    <Dropdown
      label={t('shell.menu')}
      triggerTitle={t('shell.menu')}
      trigger="S"
      triggerClassName="brand-mark mb-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500 text-sm font-bold text-white"
      panelClassName="left-11 top-0 w-56 p-2"
    >
      {({ close }) => (
        <div className="flex flex-col gap-1">
          <BrandSwitcher />
          {showApps && (
            <Link
              to="/app/apps"
              className="block rounded-md px-2 py-1.5 text-sm hover:bg-surface-2"
              // Same dirty-guard courtesy as `RailButton` (FR-MOD-06.2.1) — this
              // is another way out of the module holding unsaved work.
              onClick={(event) => {
                if (!confirmLeave()) {
                  event.preventDefault();
                  return;
                }
                close();
              }}
            >
              {t('shell.menu.apps')}
            </Link>
          )}
        </div>
      )}
    </Dropdown>
  );
}

/**
 * The rail's pin/unpin control (FR-MOD-01.5) — a `<button>` rather than the
 * decorative `<span>` it replaces, so the state it drives (`aria-expanded`)
 * and the rail it drives (`aria-controls`) are both exposed to assistive
 * tech. A native button already answers Enter and Space, so no extra
 * keyboard wiring is needed. The hamburger glyph is deliberate — PRD's
 * "Logo/Hamburger" pairing splits across this button and `AppMenu` above it,
 * so this one no longer wears the brand mark that button now owns.
 */
function NavPinToggle({
  pinned,
  onToggle,
}: {
  pinned: boolean;
  onToggle: () => void;
}): ReactElement {
  const t = useTranslate();
  const label = t(pinned ? 'shell.nav.collapse' : 'shell.nav.expand');

  return (
    <button
      type="button"
      aria-expanded={pinned}
      aria-controls={NAV_ID}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className="mb-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/70 hover:bg-white/5 hover:text-white"
    >
      <span aria-hidden="true">☰</span>
    </button>
  );
}

function RailButton({ item, pinned }: { item: NavDestination; pinned: boolean }): ReactElement {
  const t = useTranslate();
  const label = t(item.labelKey);
  // The badge's count is never spoken on its own (NFR-A11Y) — folded into the
  // link's own accessible name instead, so a screen reader hears "Inbox, 3
  // unread" rather than a bare digit next to an icon.
  const accessibleLabel = item.badge ? `${label}, ${item.badge.ariaLabel}` : label;
  const shared = `relative flex h-9 items-center gap-3 rounded-md text-base transition-colors ${
    pinned ? 'px-3' : 'w-9 justify-center'
  }`;

  return (
    <NavLink
      to={item.to}
      aria-label={accessibleLabel}
      title={accessibleLabel}
      // The rail is where unsaved work is most often thrown away: the screen
      // that holds it cannot see this click, so the click asks on its behalf
      // (`lib/dirty-guard.tsx`). With nothing dirty this is a no-op — no
      // dialog, no delay (FR-MOD-06.2.1).
      onClick={(event) => {
        if (!confirmLeave()) event.preventDefault();
      }}
      className={({ isActive }) =>
        `${shared} ${isActive ? 'bg-white/10 text-white' : 'text-white/50 hover:bg-white/5 hover:text-white'}`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span
              aria-hidden="true"
              className={`absolute h-5 w-0.5 rounded-full bg-brand-500 ${pinned ? '-left-2' : '-left-3'}`}
            />
          )}
          <span aria-hidden="true">{item.icon}</span>
          {pinned && <span className="flex-1 truncate text-sm">{label}</span>}
          {item.badge && (
            <span
              aria-hidden="true"
              className={
                pinned
                  ? 'flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-semibold leading-none text-white'
                  : 'absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-semibold leading-none text-white'
              }
            >
              {item.badge.count}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

interface SeatsInfo {
  seats: number;
}

interface RosterCount {
  items: unknown[];
}

/**
 * "+" quick create (FR-MOD-04.1) — reachable from every module, not just Team.
 *
 * Was a single button straight into `InviteTeammates`'s modal; Team now owns
 * two "add a worker" flows (a teammate, a team) and the rail is where an
 * agent already reached for the first, so it grows into a menu rather than
 * gaining a second rail entry. A third item — creating an AI agent from
 * here — is deliberately not offered: `POST /ai-agents` exists now (tm 390), but
 * a workspace has at most one AI agent and its creation lives on the empty
 * Playbook › AI Agent screen, so a "+" item would be a second door to a one-time
 * act (`#### K04.1` in PLAN.md has the fuller record).
 *
 * Each item gates on the same permission its own screen already enforces —
 * Invite on `canInvite` (IconRail, mirrors the server's `accounts--all:rw`),
 * New team on `canManageTeams` (mirrors `groups--all:rw`, `Teams.tsx`'s own
 * `canManage`) — so an item without permission is hidden rather than shown
 * and left to 403, the same courtesy the old single button paid. The menu
 * itself only mounts when at least one item would show (IconRail).
 *
 * Both items reuse their screen's exact modal through the same `trigger`
 * render-prop contract `InviteTeammates` already established (CONVENTIONS §5
 * — no second copy of either form).
 */
function QuickCreateMenu({
  pinned,
  canInvite,
  canManageTeams,
}: {
  pinned: boolean;
  canInvite: boolean;
  canManageTeams: boolean;
}): ReactElement {
  const t = useTranslate();
  const api = useApiClient();

  // "+N" is free seats (`seats − active teammates`), read through the same
  // `['billing','subscription']` and `['agents']` cache keys `TrialBanner` and
  // `PresenceAvatars` already populate on every mount — no extra request in
  // the common case. Skipped entirely for a caller who cannot invite anyway,
  // rather than firing a read that only comes back 403.
  const subscription = useQuery({
    queryKey: ['billing', 'subscription'],
    queryFn: () => api.get<SeatsInfo>('/billing/subscription'),
    retry: false,
    staleTime: 60_000,
    enabled: canInvite,
  });
  const roster = useQuery({
    queryKey: ['agents'],
    queryFn: () => api.get<RosterCount>('/agents'),
    retry: false,
    enabled: canInvite,
  });

  const free =
    subscription.data && roster.data ? subscription.data.seats - roster.data.items.length : null;
  const inviteLabel =
    free === null ? t('shell.invite.label') : t('shell.invite.labelWithCount', { count: free });
  const label = t('shell.quickCreate.label');
  const itemClassName =
    'block w-full rounded-md px-2 py-1.5 text-left text-sm text-content hover:bg-surface-2';

  return (
    <Dropdown
      label={label}
      triggerTitle={label}
      trigger={
        <>
          <span aria-hidden="true">⊕</span>
          {pinned && <span className="truncate text-sm">{label}</span>}
        </>
      }
      triggerClassName={`flex h-9 items-center gap-3 rounded-md text-base text-white/50 transition-colors hover:bg-white/5 hover:text-white ${
        pinned ? 'px-3' : 'w-9 justify-center'
      }`}
      panelClassName="bottom-11 left-0 w-56 p-1"
    >
      {() => (
        // Deliberately not closing the `<details>` on click. `Modal` is not a
        // portal — it renders where its caller sits in the tree — so a modal
        // opened from a menu item still mounts *inside* this panel; closing
        // the panel in the same click would collapse it to `display: none`
        // before paint and take the just-opened modal down with it (the panel
        // is hidden with `display`, not visibility, precisely so a closed
        // `<details>`'s children are actually gone — `Dropdown.tsx`'s own
        // history). The modal's full-screen backdrop covers the still-"open"
        // panel underneath either way, so nothing is visibly wrong; closing
        // it is only cosmetic and left for whichever the agent dismisses next.
        <div className="flex flex-col gap-0.5">
          {canInvite && (
            <InviteTeammates
              trigger={(open) => (
                <button type="button" onClick={open} className={itemClassName}>
                  {inviteLabel}
                </button>
              )}
            />
          )}
          {canManageTeams && (
            <CreateTeamButton
              trigger={(open) => (
                <button type="button" onClick={open} className={itemClassName}>
                  {t('team.teams.newButton')}
                </button>
              )}
            />
          )}
        </div>
      )}
    </Dropdown>
  );
}

interface LeadsCount {
  total: number;
}

/**
 * "N Leads qualified" pill (FR-MOD-01.1.2) — reachable from every module, next
 * to `PresenceAvatars` and `QuickCreateMenu` above.
 *
 * **"Qualified"** is `segment=leads` on `GET /customers` ("gave an email") —
 * the exact filter the Customers page's own Leads tab already uses, read with
 * `limit=1` since only the response's `total` is needed here, not a page of
 * rows. `/reports/overview` also carries a lead figure, but this one is the
 * literal PRD wording ("lead görünümü") and keeps the count and the screen it
 * links to answering the same question.
 *
 * No RTM push carries this count (opening one would be a new RTM action, out
 * of scope here), so — like `PresenceAvatars`'s off-Inbox fallback — it polls.
 *
 * Hidden entirely at 0, including while the read is pending or refused: the
 * PRD's own acceptance text ("Sayı>0 iken görünür") asks for exactly that,
 * and a caller without `customers:ro` should see one fewer rail item rather
 * than a pill stuck at zero.
 */
function LeadsPill({ pinned }: { pinned: boolean }): ReactElement | null {
  const t = useTranslate();
  const api = useApiClient();

  const { data } = useQuery({
    queryKey: ['customers', 'leads', 'count'],
    // paging-exempt: a counter, not a list — the one row is thrown away and only
    // `total` is read, so there is no second page to want.
    queryFn: () => api.get<LeadsCount>('/customers?segment=leads&limit=1'),
    retry: false,
    refetchInterval: 60_000,
  });

  const count = data?.total ?? 0;
  if (count === 0) return null;

  const label = t('shell.leads.label', { count });

  return (
    <NavLink
      to="/app/customers?segment=leads"
      aria-label={label}
      title={label}
      className={`relative flex h-9 items-center gap-3 rounded-md text-base text-white/50 transition-colors hover:bg-white/5 hover:text-white ${
        pinned ? 'px-3' : 'w-9 justify-center'
      }`}
    >
      <span aria-hidden="true">◔</span>
      {pinned ? (
        <span className="truncate text-sm">{label}</span>
      ) : (
        <span
          aria-hidden="true"
          className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-semibold leading-none text-white"
        >
          {count}
        </span>
      )}
    </NavLink>
  );
}

interface BrandSummary {
  id: string;
  name: string;
  is_default: boolean;
}

/**
 * Brand switcher (PRD §5.3-Marka) — hidden entirely on a single-brand license,
 * so the common case carries no extra chrome. Rendered from inside `AppMenu`
 * (FR-MOD-01.1.1) rather than a rail-level sibling; nothing about its own
 * behaviour changed, only what's now above it in the tree. The selection is
 * persisted the same way as the language preference (`lib/i18n.ts`), and
 * every request after a change picks it up through `api-client.ts`'s
 * `X-SiyahTus-Brand` header.
 *
 * The reconciliation effect below is what makes "invalid/deleted brand id"
 * safe: a remembered selection that the license no longer has (or a license
 * that now has just one brand) is treated the same as no selection, falling
 * back to the license's default brand rather than sending a header the server
 * would 404 on.
 */
function BrandSwitcher(): ReactElement | null {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const { brandId, setBrandId } = useBrand();
  const t = useTranslate();

  const { data } = useQuery({
    queryKey: ['settings', 'brands'],
    queryFn: () => api.get<{ items: BrandSummary[] }>('/brands'),
    staleTime: 60_000,
  });
  const brands = data?.items ?? [];

  useEffect(() => {
    if (brands.length === 0) return;
    if (brands.length < 2) {
      // A single brand needs no header at all — NULL context already resolves
      // to it — so a stale id from a since-shrunk license is cleared too.
      if (brandId !== null) setBrandId(null);
      return;
    }
    if (!brands.some((brand) => brand.id === brandId)) {
      setBrandId((brands.find((brand) => brand.is_default) ?? brands[0])!.id);
    }
  }, [brands, brandId, setBrandId]);

  if (brands.length < 2) return null;

  const current = brands.find((brand) => brand.id === brandId) ?? brands[0]!;

  function selectBrand(id: string, close: (returnFocus?: boolean) => void): void {
    if (id !== current.id) {
      setBrandId(id);
      // Every screen's data is scoped by brand; nothing about the previous
      // brand's cache is still valid once the header changes.
      void queryClient.invalidateQueries();
    }
    close(true);
  }

  return (
    <Dropdown
      label={t('shell.brand')}
      triggerTitle={current.name}
      trigger={current.name.slice(0, 2).toUpperCase()}
      triggerClassName="mb-2 flex h-9 w-9 items-center justify-center rounded-md bg-white/10 text-2xs font-semibold text-white"
      panelClassName="left-11 top-0 w-48 p-1"
    >
      {({ close }) => (
        <ul role="listbox" aria-label={t('shell.brand')}>
          {brands.map((brand) => (
            <li key={brand.id}>
              <button
                type="button"
                role="option"
                aria-selected={brand.id === current.id}
                onClick={() => selectBrand(brand.id, close)}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2"
              >
                {brand.name}
                {brand.id === current.id && <span aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dropdown>
  );
}

/**
 * Account menu — the shared Dropdown primitive (FR-EK-C.2), which carries the
 * `<details>`-based keyboard operability, Escape-to-close-and-return-focus, the
 * outside-click dismiss, and the `hidden group-open:block` hiding this menu
 * proved out (a closed `<details>`'s children are not hidden once absolutely
 * positioned — they keep their box, hit area and place in the accessibility
 * tree). Every menu in the app now inherits that rather than re-deriving it.
 */
function AccountMenu(): ReactElement {
  const agent = useAuth((s) => s.agent);
  const signOut = useAuth((s) => s.signOut);
  const t = useTranslate();
  const { locale, setLocale } = useLocale();
  const { theme, setTheme } = useTheme();
  const { contact_email: contactEmail } = useDeployment();

  const initials = (agent?.name ?? agent?.email ?? '?')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <Dropdown
      label={t('shell.account')}
      triggerTitle={agent?.email ?? t('shell.account')}
      trigger={initials}
      triggerClassName="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-2xs font-semibold text-white"
      // Anchored above the trigger: the rail sits at the bottom of the screen,
      // so a downward menu would open off-screen.
      panelClassName="bottom-11 left-0 w-56 p-3"
    >
      {({ close }) => (
        <>
          <p className="truncate text-sm font-medium">
            {agent?.name ?? t('shell.account.agentFallback')}
          </p>
          <p className="truncate text-xs text-content-secondary">{agent?.email}</p>
          <p className="mt-1 text-2xs uppercase tracking-wide text-content-tertiary">
            {agent ? enumLabel(t, 'team.role', agent.role) : null}
          </p>
          {/* Name, visitor-facing name and password (RL-06 · tm 327). */}
          <Link
            to="/app/settings/profile"
            onClick={() => close(false)}
            className="mt-3 block w-full rounded-md border border-border px-2 py-1.5 text-center text-sm hover:bg-surface-2"
          >
            {t('shell.account.profile')}
          </Link>

          {/* Language switcher (I18N1): a plain labelled select so the whole panel
              re-renders in the chosen language the instant it changes. */}
          <label className="mt-3 block text-2xs font-medium uppercase tracking-wide text-content-tertiary">
            {t('shell.account.language')}
            <select
              value={locale}
              onChange={(event) => setLocale(event.target.value as (typeof LOCALES)[number])}
              className="mt-1 w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm normal-case tracking-normal text-content"
            >
              {LOCALES.map((code) => (
                <option key={code} value={code}>
                  {LOCALE_NAMES[code]}
                </option>
              ))}
            </select>
          </label>

          {/* Theme switcher (NFR-I18N2), beside the language it is paired with in
              the requirement. The attribute it drives is on `<html>`, so the
              whole panel — and the widget preview inside Settings — repaints at
              once; nothing here has to re-render for the change to land. */}
          <label className="mt-3 block text-2xs font-medium uppercase tracking-wide text-content-tertiary">
            {t('shell.account.theme')}
            <select
              value={theme}
              onChange={(event) => setTheme(event.target.value as Theme)}
              className="mt-1 w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm normal-case tracking-normal text-content"
            >
              {THEMES.map((code) => (
                <option key={code} value={code}>
                  {t(THEME_NAMES[code])}
                </option>
              ))}
            </select>
          </label>

          {/* Panel font (owner, 2026-10-13), under the theme it sits beside. */}
          <FontPicker />

          {/* Pilot feedback channel (owner decision 2026-11-06 · tm 478): a plain
              `mailto:` to the deployment's support address, nothing sent through
              us. Only the fixed subject goes in the address — no name, workspace
              or e-mail of the person (GV-05). No address configured → no item. */}
          {contactEmail ? (
            <a
              href={`mailto:${contactEmail}?subject=${encodeURIComponent(t('shell.account.feedback.subject'))}`}
              onClick={() => close(false)}
              data-testid="account-feedback"
              className="mt-3 block w-full rounded-md border border-border px-2 py-1.5 text-sm hover:bg-surface-2"
            >
              <span className="block text-center">{t('shell.account.feedback')}</span>
              <span className="mt-0.5 block text-center text-2xs text-content-secondary">
                {t('shell.account.feedback.hint')}
              </span>
            </a>
          ) : null}

          <button
            type="button"
            onClick={() => {
              close(false);
              void signOut();
            }}
            className="mt-3 w-full rounded-md border border-border px-2 py-1.5 text-sm hover:bg-surface-2"
          >
            {t('shell.account.signOut')}
          </button>
        </>
      )}
    </Dropdown>
  );
}
