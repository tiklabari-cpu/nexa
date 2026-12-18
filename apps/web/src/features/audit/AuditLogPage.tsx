/**
 * Audit log — the security trail's read-only screen (NFR-S12).
 *
 * The server already draws every real boundary: `audit_log--all:ro` +
 * `minimumRole: admin` gate the route (08.9.7-a), and RLS scopes every entry to
 * this workspace. The `audit_log--all:ro` check here is a courtesy, not the
 * security boundary — it saves a caller who cannot read the trail from firing a
 * request that would only come back 403, and keeps the Settings door (see
 * `SettingsPage.tsx`) from advertising a screen they cannot open.
 *
 * Filters (action, date range) and "load more" narrow the same base list the
 * API already supports (08.9.7-a/b) — this screen wires the controls to the
 * query string, additively, and keeps the selection in the URL so a filtered
 * view is a link an admin can share (FR-EK-B.1). Free-text search, CSV export
 * and a virtualized "load more" list stay out of scope (Enterprise / page size
 * too small to need it).
 *
 * Action codes (`auth.login`, `member.invited`, …) are the server's own event
 * names. The list is closed (`AUDIT_ACTIONS`), so the table and the filter show
 * a label for each ("Signed in") and a parity test fails when the server
 * writes one that has none (tm 259.16, `audit-labels.ts`); a code with no label
 * is shown raw, and the expanded row keeps the code. Actors are named from the
 * roster and targets read "Workspace" / "App: …" with the raw value on a second
 * line — the CSV export and the access review stay raw, for the auditor.
 * Metadata *keys* in the expanded row (`from`, `to`, `mailbox`, `kind`) remain
 * verbatim: an open vocabulary written one `writeAuditEntry` call at a time
 * cannot be given a dictionary that stays true.
 *
 * ## What the expanded row shows, and why it is not a JSON dump (M-UI-e)
 *
 * The entry's `metadata` is the reason the trail is readable at all — a
 * `member.role_changed` row without `{from, to}` says only that *something*
 * changed — and until now it reached the browser and was thrown away. Three
 * decisions:
 *
 *   - **Every field is shown, none filtered.** The judgement about what a
 *     security event may keep was made at *write* time, per action, with the
 *     reasoning recorded beside each `writeAuditEntry` call: the verification
 *     mailbox is kept because an incident reviewer has to know who was asked to
 *     vouch for a domain, the card's last four is kept and the expiry is not,
 *     and `auth.ip_denied` deliberately stores no address at all. A second
 *     allowlist here could only subtract evidence somebody deliberately kept —
 *     and it would drift, silently hiding fields from actions added later.
 *   - **Rendered as labelled pairs, not raw JSON.** `{"from":"agent",…}` asks
 *     the reader to parse; a `<dl>` does not, and it is navigable by assistive
 *     technology. The screen also says out loud that the recorded detail is
 *     deliberately minimal, so a reviewer looking for a field that was never
 *     written stops looking rather than assuming the screen is hiding it.
 *   - **No copy-to-clipboard, no per-entry download.** The trail already has a
 *     sanctioned way out (`/audit-log/export`), behind its own scope and the
 *     Enterprise entitlement. A one-click "copy the whole record" on the
 *     ungated viewer would be a second export path with no gate of its own.
 *     Reading is not exporting.
 *
 * The detail is fetched by id (`GET /audit-log/:entryId`) rather than read out
 * of the row already in memory. That is what makes `?entry=<id>` a link worth
 * pasting into an incident ticket: it resolves after a reload, after the filter
 * moves, and past the list's 30-day window — none of which a row held in a
 * React Query page can do.
 */
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Fragment } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { CopyId } from '../../components/CopyId.js';
import { Card, ErrorNotice, Page } from '../../components/Page.js';
import { EmptyState } from '../../components/EmptyState.js';
import { ListSkeleton } from '../../components/Skeleton.js';
import { VirtualTable } from '../../components/VirtualList.js';
import { useApiClient, useAuth } from '../../lib/auth-store.js';
import { browserTimeZone, formatDateTime, zonedDayBoundary } from '../../lib/format.js';
import { useTranslate } from '../../lib/i18n.js';
import { AccessReviewExport } from './AccessReviewExport.js';
import {
  actionLabel,
  actorCell,
  buildRoster,
  targetCell,
  type CellText,
  type Roster,
  type RosterMember,
} from './audit-labels.js';
import { Icon } from '../../components/ui/Icon.js';

interface AuditLogEntry {
  id: string;
  action: string;
  actor_id: string | null;
  actor_type: 'agent' | 'bot' | 'customer' | 'system' | 'platform';
  target: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  created_at: string;
}

interface AuditLogPageResponse {
  items: AuditLogEntry[];
  next_page_id?: string;
}

/**
 * What `GET /audit-log/:entryId` adds over a list row: the entry's gapless
 * position in the workspace's audit chain, or `null` on a row written before
 * the chain existed. The hashes that sit beside it in the table are not on this
 * surface at all — they are the evidentiary half of NFR-C6, sold behind
 * `audit_log--export:ro` and the Enterprise `siem_export` entitlement.
 */
interface AuditLogEntryDetail extends AuditLogEntry {
  chain_seq: number | null;
}

/**
 * Who the trail's actor ids are. `status=all` so a suspended teammate still has
 * a name on the entries they wrote. A caller the route refuses (or any failure)
 * gets an empty roster — every actor then reads as a shortened id, which is
 * still true, rather than the whole trail failing to load.
 */
function useRoster(enabled: boolean): Roster {
  const api = useApiClient();
  const query = useQuery({
    queryKey: ['audit-log', 'roster'],
    queryFn: () => api.get<{ items: RosterMember[] }>('/agents?status=all'),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
  return buildRoster(query.data?.items);
}

/** A two-line cell: the words, then the quieter raw value under them. */
function TwoLine({ cell, mono = false }: { cell: CellText | null; mono?: boolean }): ReactElement {
  if (!cell) return <>—</>;
  return (
    <>
      <span className="block" {...(cell.title && !cell.secondary ? { title: cell.title } : {})}>
        {cell.primary}
      </span>
      {cell.secondary && (
        <span
          className={`block truncate text-2xs text-content-tertiary${mono ? ' font-mono' : ''}`}
          {...(cell.title ? { title: cell.title } : {})}
        >
          {cell.secondary}
        </span>
      )}
    </>
  );
}

/**
 * Mirrors `AUDIT_ACTIONS` (apps/api/src/services/audit/audit-log.ts), grouped
 * into the same families its comments name — there is no shared package to
 * import the vocabulary from, so this list is kept in step by hand. An action
 * added server-side and forgotten here is still filterable via a hand-built
 * link; it is only missing from the dropdown.
 */
const ACTION_GROUPS: ReadonlyArray<{ labelKey: string; actions: readonly string[] }> = [
  {
    labelKey: 'audit.group.authentication',
    actions: [
      'auth.login',
      'auth.login_failed',
      'auth.password_reset',
      'auth.verification_sent',
      'auth.email_verified',
      'auth.ip_denied',
      // Grouped with the sign-in refusals because it is the same question —
      // "who was turned away at the door, and why" — even though the door in
      // this case is the region rather than the credential (NFR-C4).
      'security.region_rejected',
      // Same question again, one door along: a provisioning connector asked for
      // somebody outside the domains this workspace has verified (NFR-S11).
      'security.provisioning_domain_rejected',
    ],
  },
  {
    labelKey: 'audit.group.team',
    actions: [
      'member.invited',
      'member.invitation_revoked',
      'member.suspended',
      'member.unsuspended',
      'member.role_changed',
      'ownership.transfer_requested',
      'ownership.transfer_cancelled',
      'ownership.transfer_accepted',
      'ownership.transfer_expired',
      'permissions.changed',
    ],
  },
  {
    labelKey: 'audit.group.settings',
    actions: [
      'settings.security_updated',
      'settings.routing_rule_created',
      'settings.routing_rule_updated',
      'settings.routing_rule_deleted',
      'settings.chat_timeout_updated',
      'settings.widget_updated',
      'settings.prechat_updated',
      'settings.widget_phrases_updated',
      'settings.sales_tracker_updated',
      'settings.appearance_updated',
      'settings.ai_usage_alerts_updated',
      'settings.risk_flags_updated',
      'settings.trusted_domain_added',
      'settings.trusted_domain_removed',
      'settings.ip_allowlist_added',
      'settings.ip_allowlist_removed',
    ],
  },
  {
    // Its own family rather than folded into Settings: these two record what a
    // workspace *committed to* and what that commitment refused, which is what
    // an auditor asks for by name (NFR-C4). Settings entries record a
    // configuration somebody can change back.
    labelKey: 'audit.group.compliance',
    actions: ['compliance.baa_signed', 'compliance.ai_region_blocked', 'compliance.terms_accepted'],
  },
  { labelKey: 'audit.group.salesTracking', actions: ['sale.tracked'] },
  {
    labelKey: 'audit.group.billing',
    actions: [
      'billing.subscription_updated',
      'billing.payment_method_updated',
      'billing.profile_updated',
      'billing.license_activated',
      'billing.payment_started',
      'billing.payment_succeeded',
      'billing.payment_failed',
      'billing.payment_disputed',
      'billing.license_status_changed',
      'billing.crypto_request_updated',
      'billing.subscription_cancel_scheduled',
      'billing.subscription_resumed',
      'billing.subscription_ended',
    ],
  },
  {
    labelKey: 'audit.group.webhooks',
    actions: [
      'webhook.created',
      'webhook.updated',
      'webhook.deleted',
      'webhook.redelivered',
      'webhook.delivery_exhausted',
    ],
  },
  {
    // Conversation lifecycle (FR-MOD-02.8 · FR-MOD-08.6.3). Archiving makes a
    // transcript read-only and reopening makes it writable again; a takeover
    // moves it out of one person's hands into another's. `chat.taken_over`
    // joins them here rather than staying absent from the dropdown, which is
    // what it was before this group existed — the three answer one question,
    // and splitting them would mean asking it twice.
    // `chat.message_edited` joins them for the same reason (FR-MOD-02.3.7): it
    // is the one entry that records the transcript's contents actually
    // *changing*, and the correction overwrites the old wording, so this row is
    // all that is left of it. An entry nobody can find in the dropdown is
    // reachable only by editing the URL.
    // `chat.connection_opened` (ID-02) is the third way a transcript becomes
    // writable again — a member back the same day, or an agent starting a
    // conversation with them, reopening their day's chat — so it sits beside
    // the archive/reopen pair it completes.
    // `chat.ai_returned` / `chat.ai_paused` (AI-11) sit beside the takeover:
    // the three say who answers the conversation now.
    labelKey: 'audit.group.conversations',
    actions: [
      'chat.archived',
      'chat.reopened',
      'chat.connection_opened',
      'chat.taken_over',
      'chat.ai_returned',
      'chat.ai_paused',
      'risk_flag.cleared',
      'chat.message_edited',
      // A timeline download (ID-09 · tm 334.1): the conversation leaving in a file.
      'chat.timeline_exported',
      // A transcript downloaded, printed or mailed (AR-04 · tm 338).
      'chat.transcript_exported',
      'chat.transcript_emailed',
    ],
  },
  {
    labelKey: 'audit.group.tickets',
    actions: [
      'ticket.status_changed',
      'ticket.priority_changed',
      'ticket.merged',
      'ticket.unmerged',
      'ticket.follower_added',
      'ticket.follower_removed',
      // A templated notice mailed to the ticket's customer (FR-MOD-08.7.5).
      // Filed with the ticket lifecycle rather than apart from it: what an
      // auditor is looking for is everything that happened to a ticket, and
      // "we told the customer" is one of those things.
      'ticket.email_sent',
      // A reply to the player and a note for the team (HD-01).
      'ticket.replied',
      'ticket.note_added',
      // A sensitive file a player e-mailed was opened (HD-02 · tm 357).
      'ticket.attachment_opened',
    ],
  },
  {
    // An agent's confirmation that two customer records are one person, and
    // its undoing (ID-03 · K4): what a reader asks after a stranger's history
    // was shown to the wrong visitor. Its own family — a link is neither a
    // conversation nor a credential.
    labelKey: 'audit.group.customerRecords',
    actions: ['customer.identity_linked', 'customer.identity_unlinked'],
  },
  {
    labelKey: 'audit.group.credentials',
    actions: [
      'pat.created',
      'pat.revoked',
      // A share link is a credential too, and the one that reaches furthest:
      // it reads a report with no account behind it (FR-MOD-07.3.1). Filed
      // with the other credentials rather than with reports, because the
      // question it answers — who outside the workspace can read our numbers —
      // is a credential question.
      'report_share.created',
      'report_share.revoked',
      'partner_app.created',
      'partner_app.updated',
      'partner_app.deleted',
      'partner_app.secret_rotated',
      // A custom panel (KN-05 · tm 379) holds a signing secret and is a page the
      // workspace's conversations are handed to — filed with the credentials.
      'custom_panel.created',
      'custom_panel.updated',
      'custom_panel.deleted',
      'custom_panel.secret_rotated',
      // The member token a returning visitor's browser holds (ID-03 · K4): a
      // key rotation or a revocation is how a workspace's regulars all become
      // new visitors at once, so it is found where the other credentials are.
      'member_token_key.rotated',
      'member_tokens.revoked',
      'member_identity_secret.rotated',
    ],
  },
  { labelKey: 'audit.group.data', actions: ['data.retention_pruned', 'data.deleted'] },
  // SiyahTuş staff acting from the root panel (tm 389.5) — one group, so a
  // workspace owner can answer "what did support do here?" with one filter.
  // The AI's configuration (tm 315 · AI-21): the values are in the AI
  // history, which the expanded row links to.
  {
    labelKey: 'audit.group.ai',
    actions: [
      'ai.config_changed',
      'ai.config_submitted',
      'ai.config_approved',
      'ai.config_rejected',
      'ai.config_published',
      'ai.config_rolled_back',
      'ai.paused',
      'ai.resumed',
      'knowledge.crawled',
    ],
  },
  {
    labelKey: 'audit.group.platform',
    actions: [
      'platform.workspace_note_added',
      'platform.workspace_trial_extended',
      'platform.workspace_activated',
      'platform.workspace_plan_changed',
      'platform.workspace_suspended',
      'platform.workspace_unsuspended',
      'platform.workspace_read_only_set',
      'platform.workspace_active_set',
      'platform.workspace_cancelled',
      'platform.workspace_resumed',
      'platform.workspace_overrides_changed',
      'platform.workspace_ai_caps_changed',
      'platform.workspace_owner_verification_resent',
      'platform.workspace_sandbox_reset',
      'platform.workspace_ownership_transferred',
      'platform.workspace_deletion_scheduled',
      'platform.workspace_deletion_cancelled',
      'platform.account_verification_resent',
      'platform.account_password_reset_forced',
      'platform.account_sessions_revoked',
      'platform.account_tokens_revoked',
      'platform.account_two_factor_reset',
      'platform.account_suspended',
      'platform.account_unsuspended',
      'platform.account_exported',
      'platform.account_erased',
      'platform.billing_credit_granted',
      'platform.billing_manual_subscription_created',
      'platform.billing_payment_address_sent',
      'platform.billing_payment_confirmed',
      'platform.billing_payment_request_cancelled',
      'platform.billing_swift_marked_paid',
      'platform.impersonation_started',
      'platform.impersonation_ended',
    ],
  },
];

const ACTION_PARAM = 'action';
const DATE_FROM_PARAM = 'date_from';
const DATE_TO_PARAM = 'date_to';
/** Which entry is expanded. In the URL for the same reason the filters are. */
const ENTRY_PARAM = 'entry';

/**
 * How tall the expanded detail may grow before it scrolls inside its own cell.
 *
 * Not cosmetic: `VirtualTable` sizes its spacers as `rowHeight × count`, so an
 * in-flow detail row is height the window maths does not know about, and past
 * the expanded row the computed window drifts by that much. The virtualizer's
 * overscan is what absorbs it — six rows of slack, `6 × 52 = 312px` — so any
 * cap below that keeps the drift inside rows that are mounted anyway and the
 * seam never shows. 240 leaves a row and a half of margin. Only one entry is
 * ever expanded (the URL holds one id), so the error cannot accumulate.
 *
 * The alternative — teaching the virtualizer about one variable-height row — is
 * a change to a primitive four other screens share, for one screen's benefit.
 */
const DETAIL_MAX_HEIGHT = 240;

/** The id `aria-controls` points at; also what makes the pair addressable. */
function detailRowId(entryId: string): string {
  return `audit-entry-detail-${entryId}`;
}

/**
 * Metadata keys that hold one of the two conversation numbers (ID-05, K1 = A):
 * the code's `chat_id` is the member's day, its `thread_id` one connection — the
 * ids catalogue names them.
 */
const ID_METADATA_KEYS: Readonly<Record<string, 'thread' | 'chat'>> = {
  chat_id: 'thread',
  thread_id: 'chat',
};

/**
 * One metadata value as text.
 *
 * Scalars print themselves; an array becomes a comma list (`fields`, `scopes`
 * and `recipients` are all arrays of short strings); anything else falls back
 * to compact JSON. Nothing in this codebase writes nested metadata — the
 * writer's own comment records that a `grep` finds no second `{` — so the last
 * branch is a floor, not a shape anyone should design around.
 */
function formatMetadataValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) {
    return value.length === 0 ? '—' : value.map(formatMetadataValue).join(', ');
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * The zone the date filter's days are read in: the workspace's (Settings →
 * Company details → Time zone), else the browser's.
 *
 * Only asked once a date is picked — a trail with no date filter sends no
 * instants and has no use for a zone — and the trail waits for the answer
 * (`ready`), so one pick is one request, cut on the right midnight, not a
 * request on the browser's day followed by a corrected one. The company read is
 * admin-only; a caller it refuses, or any failure, reads days on the browser's
 * clock rather than losing the filter.
 */
function useFilterZone(wanted: boolean): { zone: string; ready: boolean } {
  const api = useApiClient();
  const query = useQuery({
    queryKey: ['settings', 'company'],
    queryFn: () => api.get<{ timezone?: string }>('/settings/company'),
    enabled: wanted,
    retry: false,
    staleTime: 60_000,
  });
  return {
    zone: query.data?.timezone || browserTimeZone(),
    ready: !wanted || !query.isPending,
  };
}

/**
 * Builds the request path from the current filters plus an optional page
 * cursor. Omitting every param entirely (rather than sending them empty)
 * keeps the default request identical to the pre-filter screen's — the server
 * default (last 30 days) only ever comes from the caller sending nothing.
 */
function buildQuery(
  action: string,
  dateFrom: string,
  dateTo: string,
  zone: string,
  pageId: string | undefined,
): string {
  const params = new URLSearchParams();
  if (action) params.set('action', action);
  if (dateFrom) params.set('date_from', zonedDayBoundary(dateFrom, 'start', zone));
  if (dateTo) params.set('date_to', zonedDayBoundary(dateTo, 'end', zone));
  if (pageId) params.set('page_id', pageId);
  const query = params.toString();
  return query ? `/audit-log?${query}` : '/audit-log';
}

export function AuditLogPage(): ReactElement {
  const t = useTranslate();
  const api = useApiClient();
  const scopes = useAuth((s) => s.agent?.scopes ?? []);
  const canView = scopes.includes('audit_log--all:ro');

  const [searchParams, setSearchParams] = useSearchParams();
  const action = searchParams.get(ACTION_PARAM) ?? '';
  const dateFrom = searchParams.get(DATE_FROM_PARAM) ?? '';
  const dateTo = searchParams.get(DATE_TO_PARAM) ?? '';
  const expandedId = searchParams.get(ENTRY_PARAM) ?? '';

  // The URL is the single source of truth for filters (no mirrored local
  // state) — the same shape the Tickets grid's sort deep-link uses (02.7-a) —
  // so a shared link and a reload both land on the exact same query.
  function setFilter(param: string, value: string): void {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(param, value);
    else next.delete(param);
    setSearchParams(next, { replace: true });
  }

  const filterZone = useFilterZone(canView && Boolean(dateFrom || dateTo));

  const query = useInfiniteQuery({
    queryKey: ['audit-log', action, dateFrom, dateTo, dateFrom || dateTo ? filterZone.zone : ''],
    queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
      api.get<AuditLogPageResponse>(
        buildQuery(action, dateFrom, dateTo, filterZone.zone, pageParam),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.next_page_id,
    enabled: canView && filterZone.ready,
  });

  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const roster = useRoster(canView);

  // A linked entry that the current filter/page does not contain still has to
  // open — that is the whole point of addressing it by id. It gets the same
  // detail component, mounted above the table instead of inside it, and the
  // moment "load more" or a filter change brings its row into the list the
  // in-flow expansion takes over and this disappears.
  const linkedOutsideList = expandedId !== '' && !items.some((entry) => entry.id === expandedId);

  return (
    <Page
      title={t('audit.title')}
      description={t('audit.description')}
      actions={
        canView ? (
          <AuditFilters
            action={action}
            dateFrom={dateFrom}
            dateTo={dateTo}
            onAction={(value) => setFilter(ACTION_PARAM, value)}
            onDateFrom={(value) => setFilter(DATE_FROM_PARAM, value)}
            onDateTo={(value) => setFilter(DATE_TO_PARAM, value)}
          />
        ) : undefined
      }
    >
      {!canView ? (
        <EmptyState
          title={t('audit.notAvailable.title')}
          description={t('audit.notAvailable.description')}
        />
      ) : query.isError ? (
        <ErrorNotice message={t('audit.loadError')} />
      ) : (
        <>
          {linkedOutsideList && (
            <Card className="mb-4">
              <div className="p-4">
                <p className="mb-2 text-xs font-medium text-content-secondary">
                  {t('audit.detail.linkedEntry')}
                </p>
                <AuditEntryDetail entryId={expandedId} />
              </div>
            </Card>
          )}
          <Card>
            {query.isPending ? (
              <ListSkeleton />
            ) : items.length === 0 ? (
              <EmptyState
                title={t('audit.empty.title')}
                description={t('audit.empty.description')}
              />
            ) : (
              <>
                <VirtualTable
                  items={items}
                  rowHeight={52}
                  caption={t('audit.title')}
                  colSpan={6}
                  head={
                    <thead>
                      <tr className="border-b border-border text-left">
                        <th scope="col" className="px-2 py-2">
                          <span className="sr-only">{t('audit.column.detail')}</span>
                        </th>
                        <Th>{t('audit.column.time')}</Th>
                        <Th>{t('audit.column.action')}</Th>
                        <Th>{t('audit.column.actor')}</Th>
                        <Th>{t('audit.column.target')}</Th>
                        <Th>{t('audit.column.ip')}</Th>
                      </tr>
                    </thead>
                  }
                  renderRow={(entry) => {
                    const expanded = entry.id === expandedId;
                    return (
                      <Fragment key={entry.id}>
                        <tr className="border-b border-border last:border-0">
                          <td className="px-2 py-2.5 align-top">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              // Only while the row exists: an `aria-controls`
                              // pointing at nothing is an assertion the DOM does
                              // not support, and axe rightly flags it.
                              {...(expanded ? { 'aria-controls': detailRowId(entry.id) } : {})}
                              onClick={() => setFilter(ENTRY_PARAM, expanded ? '' : entry.id)}
                              className="rounded-md px-1.5 py-0.5 text-content-tertiary transition-colors hover:bg-inset hover:text-content"
                            >
                              <span className="sr-only">
                                {t('audit.detail.toggleAriaLabel', {
                                  action: actionLabel(t, entry.action),
                                  time: formatDateTime(entry.created_at) ?? entry.created_at,
                                })}
                              </span>
                              <Icon name={expanded ? 'expand' : 'next'} />
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-content-secondary">
                            {formatDateTime(entry.created_at) ?? '—'}
                          </td>
                          <td className="px-4 py-2.5">{actionLabel(t, entry.action)}</td>
                          <td className="px-4 py-2.5">
                            <TwoLine
                              cell={actorCell(t, entry.actor_type, entry.actor_id, roster)}
                              mono
                            />
                          </td>
                          <td className="px-4 py-2.5 text-content-secondary">
                            <TwoLine cell={targetCell(t, entry.target, roster)} mono />
                          </td>
                          <td className="px-4 py-2.5 font-mono text-2xs text-content-secondary">
                            {entry.ip ?? '—'}
                          </td>
                        </tr>
                        {expanded && (
                          <tr
                            id={detailRowId(entry.id)}
                            className="border-b border-border bg-inset"
                          >
                            <td colSpan={6} className="px-4 py-3">
                              <div
                                className="overflow-y-auto"
                                style={{ maxHeight: DETAIL_MAX_HEIGHT }}
                              >
                                <AuditEntryDetail entryId={entry.id} />
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  }}
                />
                {query.hasNextPage && (
                  <div className="flex justify-center border-t border-border p-3">
                    <button
                      type="button"
                      onClick={() => {
                        void query.fetchNextPage();
                      }}
                      disabled={query.isFetchingNextPage}
                      className="rounded-md border border-border bg-inset px-3 py-1.5 text-sm font-medium text-content-secondary transition-colors hover:text-content disabled:opacity-60"
                    >
                      {query.isFetchingNextPage ? t('audit.loading') : t('audit.loadMore')}
                    </button>
                  </div>
                )}
              </>
            )}
          </Card>
          {/*
           * Below the trail, not beside it: the review is a point-in-time
           * snapshot of who holds the keys, gated on exactly the two things
           * that gate this page (`audit_log--all:ro` + admin), and it is the
           * other half of the CC6.1 evidence the trail feeds (tm 215).
           */}
          <div className="mt-6">
            <AccessReviewExport />
          </div>
        </>
      )}
    </Page>
  );
}

/**
 * The expanded row's body: what the entry recorded, fetched by id.
 *
 * Fetched rather than read off the row it hangs under, because the same
 * component also serves a link to an entry that is *not* in the list — a
 * bookmark from an incident ticket, a row older than the list's 30-day window.
 * One code path, and the id in the URL is a real reference rather than an index
 * into whatever happens to be loaded.
 *
 * The pairs are the entry's own metadata keys, verbatim (see the module doc):
 * an open vocabulary written one `writeAuditEntry` call at a time has no
 * dictionary that could stay true. Nothing is filtered out — the decision about
 * what a security event may keep was made at write time, and taking a second
 * bite here could only remove evidence somebody deliberately kept.
 */
/** The target an AI setting's entry points at: its row in the AI history. */
const AI_CHANGE_TARGET = 'ai_config_change:';

function AuditEntryDetail({ entryId }: { entryId: string }): ReactElement {
  const t = useTranslate();
  const api = useApiClient();

  const query = useQuery({
    queryKey: ['audit-log', 'entry', entryId],
    queryFn: () => api.get<AuditLogEntryDetail>(`/audit-log/${entryId}`),
  });

  if (query.isPending) {
    return <p className="text-xs text-content-tertiary">{t('audit.loading')}</p>;
  }
  if (query.isError || !query.data) {
    return <ErrorNotice message={t('audit.detail.loadError')} />;
  }

  const entry = query.data;
  const fields = Object.entries(entry.metadata ?? {});

  return (
    <div className="space-y-3">
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
        <DetailField label={t('audit.detail.entryId')} value={entry.id} mono />
        <DetailField label={t('audit.detail.actionCode')} value={entry.action} mono />
        <DetailField
          label={t('audit.detail.chainPosition')}
          // `null` is a fact about the row, not a missing value: it predates the
          // workspace's chain and cannot be back-computed, so it is said rather
          // than shown as an empty cell. The hashes that would let somebody
          // *verify* the position are deliberately not on this surface.
          value={
            entry.chain_seq === null ? t('audit.detail.chainUnavailable') : `#${entry.chain_seq}`
          }
        />
      </dl>

      <div>
        <p className="mb-1 text-xs font-medium text-content-secondary">
          {t('audit.detail.recordedDetail')}
        </p>
        {fields.length === 0 ? (
          <p className="text-xs text-content-tertiary">{t('audit.detail.noMetadata')}</p>
        ) : (
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
            {fields.map(([key, value]) => {
              // The two numbers a complaint quotes (ID-05): named the way the
              // panel names them, the code's key kept in the tooltip, copyable.
              const idKind = ID_METADATA_KEYS[key];
              if (idKind && typeof value === 'string') {
                return (
                  <div key={key} className="contents">
                    <dt title={key} className="text-xs text-content-tertiary">
                      {t(`ids.${idKind}.label`)} ({t(`audit.detail.id.${idKind}`)})
                    </dt>
                    <dd className="text-xs">
                      <CopyId kind={idKind} value={value} showLabel={false} />
                    </dd>
                  </div>
                );
              }
              return <DetailField key={key} label={key} value={formatMetadataValue(value)} mono />;
            })}
          </dl>
        )}
      </div>

      {/* An AI setting's entry names fields only; the values are in the AI
          history (tm 315 · AI-21), one link away. */}
      {entry.target?.startsWith(AI_CHANGE_TARGET) && (
        <Link
          to={`/app/playbook?view=history&change=${encodeURIComponent(entry.target.slice(AI_CHANGE_TARGET.length))}`}
          className="text-xs text-brand-600 hover:underline"
        >
          {t('audit.detail.aiChange')}
        </Link>
      )}

      {/* Said out loud so a reviewer who cannot find a field stops looking for
          it here: it was never written, rather than being withheld now. */}
      <p className="text-2xs text-content-tertiary">{t('audit.detail.minimalNote')}</p>
    </div>
  );
}

/** One `<dt>`/`<dd>` pair. Wrapped in a `<div>`, which a `<dl>` permits. */
function DetailField({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}): ReactElement {
  return (
    <div className="contents">
      <dt className="text-xs text-content-tertiary">{label}</dt>
      <dd className={`text-xs text-content${mono ? ' break-all font-mono' : ''}`}>{value}</dd>
    </div>
  );
}

/** Action + date range controls, in the page header (the `ReportsPage` range-control shape). */
function AuditFilters({
  action,
  dateFrom,
  dateTo,
  onAction,
  onDateFrom,
  onDateTo,
}: {
  action: string;
  dateFrom: string;
  dateTo: string;
  onAction: (value: string) => void;
  onDateFrom: (value: string) => void;
  onDateTo: (value: string) => void;
}): ReactElement {
  const t = useTranslate();
  return (
    // `min-w-0 max-w-full`: a flex item of the page header, this row would
    // otherwise take its widest option's width and run past a phone's edge.
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
      <label className="flex min-w-0 max-w-full items-center gap-2 text-xs text-content-secondary">
        <span className="sr-only">{t('audit.filterByActionAriaLabel')}</span>
        <select
          value={action}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => onAction(event.target.value)}
          className="max-w-full rounded-md border border-border bg-inset px-2 py-1.5 text-sm text-content outline-none"
        >
          <option value="">{t('audit.allActions')}</option>
          {ACTION_GROUPS.map((group) => (
            <optgroup key={group.labelKey} label={t(group.labelKey)}>
              {group.actions.map((value) => (
                <option key={value} value={value}>
                  {actionLabel(t, value)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {/* The two dates wrap on a phone rather than run past the edge (tm 472.1). */}
      <div className="flex flex-wrap items-center gap-1 text-xs text-content-secondary">
        <label className="flex items-center gap-1">
          <span className="sr-only">{t('audit.fromDateAriaLabel')}</span>
          <input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onDateFrom(event.target.value)}
            className="rounded-md border border-border bg-inset px-2 py-1 text-content"
          />
        </label>
        <Icon name="forward" />
        <label className="flex items-center gap-1">
          <span className="sr-only">{t('audit.toDateAriaLabel')}</span>
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onDateTo(event.target.value)}
            className="rounded-md border border-border bg-inset px-2 py-1 text-content"
          />
        </label>
      </div>
    </div>
  );
}

function Th({ children }: { children: string }): ReactElement {
  return (
    <th scope="col" className="px-4 py-2 text-xs font-medium text-content-secondary">
      {children}
    </th>
  );
}
