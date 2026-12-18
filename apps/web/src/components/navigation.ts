import { AGENT_ROLES, hasAnyScope, roleAtLeast, type AgentRole } from '@siyahtus/types';
import type { IconName } from './ui/Icon.js';

/**
 * The one list of navigable modules.
 *
 * Both the icon rail (which renders them) and the command palette (which jumps
 * to them) read from here, so a module added to the product appears in both
 * without either drifting from the other.
 *
 * Labels are catalogue keys (`nav.inbox`), not literal text: the rail and the
 * palette resolve them through `t()` so a language switch moves both at once
 * (I18N1). Keywords stay literal — they are extra search aliases, not display
 * text, and translating them is a v1 concern.
 */
export interface NavDestination {
  to: string;
  /** i18n key resolved with `t()` for the display label + accessible name. */
  labelKey: string;
  icon: IconName;
  /**
   * Extra words the palette should match besides the label — an agent reaching
   * for "subscription" should land on Billing without having to know we call it
   * that.
   */
  keywords?: string[];
  /**
   * Any-of scope list required to see this destination; omitted means everyone.
   * A courtesy hide — the same one `CommandPalette`'s `ACTIONS` already applies
   * — so a teammate without the scope is not shown a door that only 403s. The
   * route itself carries the real gate. Mirrors that endpoint's own
   * `config.scopes` (server OR-list, `hasAnyScope`/`effectiveScopes` decide it
   * the same way on both sides), not a single hand-picked string: a route
   * commonly accepts a tenant-wide *or* a narrower scope (`chats--all:ro` /
   * `chats--access:ro`), and an ordinary agent only ever holds the narrower one.
   */
  scope?: readonly string[];
  /**
   * Also offered to this role and above, whatever scopes they hold — a door the
   * role is let into by a capability rather than a scope (Playbook for a Team
   * Lead: the suggestion queue, AI-23 · tm 318.2).
   */
  orRole?: AgentRole;
  /**
   * Not offered in the public pilot (`pilot_mode` from `GET /deployment`,
   * tm 257.2) — a surface the pilot does not sell. Hidden from the rail and the
   * palette alike; the API refuses what is behind it on its own.
   */
  pilotHidden?: true;
  /**
   * A live count overlaid on the icon — attached at render by `AppShell.tsx`
   * (`useNavBadges`), not part of this static catalogue, since a count comes
   * from a request and this list does not. `ariaLabel` is the count's spoken
   * form ("3 unread"); `RailButton` prefixes it with the module's own label so
   * the accessible name reads "Inbox, 3 unread" rather than a bare digit.
   */
  badge?: { count: number; ariaLabel: string };
  /**
   * The module is laid out for a narrow window (GV-04 · tm 385): below 1024 px
   * it gets no "designed for desktop" band. Marked only once the screen has
   * been measured at 375 and 768 px — `narrow-inbox.spec.ts` holds the inbox to it.
   */
  responsive?: true;
  /**
   * Every address one level under the module is laid out for a narrow window
   * too (Settings' sections, tm 472.1): `/app/settings/tags` is, but
   * `/app/settings/a/b` is not. Measured section by section at 375 and 768 px
   * by `narrow-settings-customers.spec.ts`.
   */
  responsiveChildren?: true;
}

/**
 * Whether `dest` should be offered to a caller holding `scopes`, on a
 * deployment that is (`pilotMode`) or is not the public pilot.
 */
function isAgentRole(value: string): value is AgentRole {
  return (AGENT_ROLES as readonly string[]).includes(value);
}

export function isNavVisible(
  dest: NavDestination,
  scopes: readonly string[],
  pilotMode = false,
  role: string | null = null,
): boolean {
  if (pilotMode && dest.pilotHidden) return false;
  if (dest.orRole && role !== null && isAgentRole(role) && roleAtLeast(role, dest.orRole)) {
    return true;
  }
  return hasAnyScope(scopes, dest.scope ?? []);
}

export const MODULES: NavDestination[] = [
  {
    to: '/app/home',
    labelKey: 'nav.home',
    icon: 'home',
    keywords: ['dashboard', 'overview', 'start'],
    // `routes/home.ts`: the dashboard rides report-flavoured data on purpose
    // ("a teammate who may not see Reports may not see the dashboard that
    // summarises it"), so it shares Reports' gate rather than staying open.
    scope: ['reports_read'],
  },
  {
    to: '/app/inbox',
    labelKey: 'nav.inbox',
    icon: 'inbox',
    keywords: ['conversations', 'chats', 'tickets'],
    // `GET /chats` (routes/chats.ts) — tenant-wide or the caller's own access;
    // `DEFAULT_AGENT_SCOPES` carries `chats--access:rw`, which implies the `:ro`
    // half here.
    scope: ['chats--all:ro', 'chats--access:ro'],
    responsive: true,
  },
  {
    to: '/app/archive',
    labelKey: 'nav.archive',
    icon: 'archive',
    keywords: ['history', 'past conversations', 'closed', 'transcripts', 'complaints'],
    // `GET /archive/conversations` (routes/archive.ts, AR-01 · tm 335.1) — the
    // same pair as the inbox: tenant-wide or the caller's own teams, the
    // server narrows the rows to what the caller may see.
    scope: ['chats--all:ro', 'chats--access:ro'],
    // Below 1024 px the list fills the screen and a connection opens over it (tm 472.3).
    responsive: true,
  },
  {
    to: '/app/customers',
    labelKey: 'nav.customers',
    icon: 'customers',
    keywords: ['people', 'crm', 'leads', 'campaigns', 'traffic'],
    // `GET /customers` (routes/customers.ts) — `customers:ro` is in
    // `DEFAULT_AGENT_SCOPES` directly, so every role reaches this one.
    scope: ['customers:ro', 'customers:rw'],
    // Cards and a full-screen record below 1024 px (tm 472.1); Real-time,
    // Campaigns and Goals under it are not adapted yet.
    responsive: true,
  },
  {
    to: '/app/team',
    labelKey: 'nav.team',
    icon: 'team',
    keywords: ['agents', 'groups'],
    // `GET /agents` (routes/agents.ts) — the roster read.
    scope: ['agents--all:ro', 'agents--my:ro'],
  },
  {
    to: '/app/playbook',
    labelKey: 'nav.playbook',
    icon: 'playbook',
    keywords: ['skills', 'canned', 'ai'],
    // `routes/playbook.ts`'s `READ` constant, shared by every sub-resource
    // (skills, AI agents, knowledge). Not in `DEFAULT_AGENT_SCOPES` — owners and
    // admins configure the automation, ordinary agents work alongside it
    // (`role-scopes.ts` `ADMIN_SCOPES` comment).
    scope: ['agents-bot--all:ro', 'agents-bot--all:rw'],
    // A Team Lead reaches the suggestion queue here (AI-23 · tm 318.2).
    orRole: 'team_lead',
  },
  {
    to: '/app/reports',
    labelKey: 'nav.reports',
    icon: 'reports',
    keywords: ['analytics', 'metrics', 'kpi'],
    // `GET /reports/overview` (routes/reports.ts). `reports_read--groups` is the
    // team-bounded read a Team Lead holds (RP-01 · tm 368): the same four
    // conversation reports over the teams they lead.
    scope: ['reports_read', 'reports_read--groups'],
    // A Team Lead reaches the AI quality queue here (AI-24 · tm 319.3).
    orRole: 'team_lead',
    // Below 1024 px a report picker and tables as cards (tm 472.3); the AI
    // quality pages under it are not adapted yet.
    responsive: true,
  },
];

export const FOOTER: NavDestination[] = [
  {
    to: '/app/billing',
    labelKey: 'nav.billing',
    icon: 'billing',
    keywords: ['subscription', 'plan', 'invoice', 'payment'],
    // `GET /billing/subscription`'s `BILLING_READ_SCOPES` (routes/reports.ts) —
    // none of the three are in `DEFAULT_AGENT_SCOPES`, so this is admin-only,
    // matching `TrialBanner`'s own "only owners and admins carry a billing
    // scope" note just above it in this file.
    scope: ['billing_manage', 'billing_admin', 'reports_read'],
    // The pilot takes no payment: every billing write is refused there.
    pilotHidden: true,
  },
  {
    to: '/app/settings',
    labelKey: 'nav.settings',
    icon: 'settings',
    keywords: ['channels', 'tags', 'notifications', 'preferences'],
    // Settings has no one landing read — each section gates itself
    // (`SettingsPage.tsx`), and most sections are admin-only. `GET
    // /settings/tags` is the one every role reaches: `tags--groups:ro` is in
    // `DEFAULT_AGENT_SCOPES` ("the inbox reads this list to suggest tags as an
    // agent types", routes/settings.ts) — using it here means the door stays up
    // for every real session and only a PAT scoped narrower than the default
    // set loses it, which is the "sees nothing in the module" case this gate
    // exists for.
    scope: ['tags--all:ro', 'tags--groups:ro'],
    // Below 1024 px the menu is a list and a section opens over it (tm 472.1).
    responsive: true,
    responsiveChildren: true,
  },
  {
    to: '/app/developers',
    labelKey: 'nav.developers',
    icon: 'developers',
    keywords: ['api', 'oauth', 'partner', 'apps', 'zapier', 'make', 'build your own app'],
    scope: ['access_rules:rw'],
  },
];

export const NAV_DESTINATIONS: NavDestination[] = [...MODULES, ...FOOTER];

/**
 * Screens laid out for a narrow window that are not a rail destination of
 * their own: the conversation timeline opens from the inbox's Details (ID-09).
 */
const RESPONSIVE_SUBPATHS: readonly string[] = ['/app/inbox/timeline'];

/** `path` is exactly one segment under `parent` (`/app/settings/tags` under `/app/settings`). */
function isChildOf(path: string, parent: string): boolean {
  const rest = path.startsWith(`${parent}/`) ? path.slice(parent.length + 1) : '';
  return rest.length > 0 && !rest.includes('/');
}

/**
 * Whether the screen at `pathname` works below 1024 px (GV-04 · tm 385). Exact
 * paths only: a module's other pages (`/app/customers/goals` under Customers)
 * are adapted one by one, not inherited — unless the module says every page one
 * level under it is (`responsiveChildren`, Settings' sections).
 */
export function isResponsiveRoute(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return (
    NAV_DESTINATIONS.some(
      (dest) =>
        (dest.responsive && dest.to === path) ||
        (dest.responsiveChildren && isChildOf(path, dest.to)),
    ) || RESPONSIVE_SUBPATHS.includes(path)
  );
}

/**
 * A door the command palette offers that the rail does not (tm 390.2): the AI
 * agent's General settings. The rail already has Playbook; this is the shorter
 * way for someone who types "AI agent" (or "yapay zekâ", the way a Turkish
 * admin says it). Keywords are literal and cover both spellings of the Turkish
 * words, since the palette matches by plain lower-casing, not by folding.
 */
export const AI_AGENT_LINK: NavDestination = {
  to: '/app/playbook?view=general',
  labelKey: 'nav.aiAgent',
  icon: 'aiAgent',
  keywords: [
    'ai agent',
    'assistant',
    'bot',
    'persona',
    'welcome message',
    'yapay zeka',
    'yapay zekâ',
    'ajan',
    'ajani',
    'asistan',
    'karşılama',
  ],
  scope: ['agents-bot--all:ro', 'agents-bot--all:rw'],
};
