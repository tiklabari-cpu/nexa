/**
 * The ticket half of the inbox (PRD FR-MOD-02.1.3, HelpDesk layer FR-MOD-13.6).
 *
 * A ticket has no transcript to stream, so this pane is a record rather than a
 * conversation: what it is about, who owns it, and the chat it came from. The
 * link back to that chat is the point — an agent picking up follow-up work
 * needs the conversation that produced it, and hunting for it by customer name
 * is how context gets lost.
 *
 * The HelpDesk controls live here too: priority, followers, and merge/unmerge.
 * A merged ticket is folded under its primary and disappears from every list, so
 * the only place to undo that is the primary's own pane — which is why the
 * merged-in children are listed here with their own unmerge affordance.
 */
import { useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState.js';
import { ListSkeleton } from '../../components/Skeleton.js';
import { VirtualList } from '../../components/VirtualList.js';
import { CopyId } from '../../components/CopyId.js';
import { StatusDot } from '../../components/StatusDot.js';
import { Banner } from '../../components/ui/index.js';
import { errorMessageKey } from '../../lib/api-client.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { useTranslate, type TFunction } from '../../lib/i18n.js';
import {
  useAddFollower,
  useAgents,
  useMergeTicket,
  useRemoveFollower,
  useSetTicketCustomFields,
  useTicket,
  useTicketEmailTemplates,
  useUnmergeTicket,
  useUpdateTicket,
} from './useTickets.js';
import { TICKET_PRIORITIES, hasElevatedPriority, nearestPriority } from './ticket-priority.js';
import { TicketSlaBadge } from './TicketSlaBadge.js';
import { CustomFields } from '../custom-fields/CustomFields.js';
import { TicketComposer } from './TicketComposer.js';
import { TicketThread } from './TicketThread.js';
import type { Ticket, TicketDetail, TicketStatus } from './types.js';
import { Icon } from '../../components/ui/Icon.js';

const STATUSES: TicketStatus[] = ['open', 'pending', 'solved', 'closed', 'spam'];

/** Solved and closed read as done; spam is its own thing, and not a success. */
function toneFor(status: TicketStatus): 'success' | 'warning' | 'neutral' | 'danger' {
  if (status === 'open') return 'warning';
  if (status === 'solved' || status === 'closed') return 'success';
  if (status === 'spam') return 'danger';
  return 'neutral';
}

/** Display word for the raw status enum — kept in one place so the pane and the grid agree. */
const STATUS_LABEL_KEY: Record<TicketStatus, string> = {
  open: 'inbox.ticketStatus.open',
  pending: 'inbox.ticketStatus.pending',
  solved: 'inbox.ticketStatus.solved',
  closed: 'inbox.ticketStatus.closed',
  spam: 'inbox.ticketStatus.spam',
};

/** Display word for a named priority level — `nearestPriority().label` is English-only. */
const PRIORITY_LABEL_KEY: Record<string, string> = {
  Urgent: 'inbox.priority.urgent',
  High: 'inbox.priority.high',
  Normal: 'inbox.priority.normal',
  Low: 'inbox.priority.low',
};

const PRIORITY_PILL: Record<'danger' | 'warning' | 'neutral', string> = {
  danger: 'bg-inset text-danger',
  warning: 'bg-inset text-warning',
  neutral: 'bg-inset text-content-tertiary',
};

/** A small coloured label for a non-default priority, in the list and the pane. */
function PriorityPill({ value, t }: { value: number; t: TFunction }): ReactElement | null {
  if (!hasElevatedPriority(value)) return null;
  const level = nearestPriority(value);
  return (
    <span className={`rounded-sm px-1.5 py-0.5 text-2xs ${PRIORITY_PILL[level.tone]}`}>
      {t(PRIORITY_LABEL_KEY[level.label] ?? level.label)}
    </span>
  );
}

export function TicketList({
  tickets,
  loading,
  selectedId,
  onSelect,
}: {
  tickets: Ticket[];
  loading: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}): ReactElement {
  const t = useTranslate();
  if (loading) {
    return <ListSkeleton rows={3} />;
  }

  if (tickets.length === 0) {
    return (
      <EmptyState
        title={t('inbox.ticket.list.empty.title')}
        description={t('inbox.ticket.list.empty.description')}
      />
    );
  }

  return (
    <VirtualList
      items={tickets}
      rowHeight={60}
      maxHeight="100%"
      label={t('inbox.ticket.list.ariaLabel')}
      renderRow={(ticket) => (
        <div key={ticket.id} role="listitem">
          <button
            type="button"
            onClick={() => onSelect(ticket.id)}
            aria-current={selectedId === ticket.id ? 'true' : undefined}
            className={`flex w-full flex-col gap-1 border-b border-border px-4 py-3 text-left transition-colors ${
              selectedId === ticket.id ? 'bg-brand-100 dark:bg-brand-950' : 'hover:bg-surface-2'
            }`}
          >
            <span className="flex items-center gap-2">
              <span className="flex-1 truncate text-sm font-medium">{ticket.subject}</span>
              <PriorityPill value={ticket.priority} t={t} />
            </span>
            <span className="flex items-center gap-2 text-xs text-content-secondary">
              <span className="truncate">
                {ticket.customer_name ?? t('inbox.ticket.visitorFallback')}
              </span>
              <StatusDot tone={toneFor(ticket.status)} label={t(STATUS_LABEL_KEY[ticket.status])} />
              <TicketSlaBadge sla={ticket.sla} />
            </span>
          </button>
        </div>
      )}
    />
  );
}

/**
 * An id for a person to quote, not to read: one quiet monospace line that ends
 * in an ellipsis when it is long, whole in the tooltip, and whole on the
 * clipboard after a single click (`select-all` selects the full text, not the
 * clipped part).
 */
function IdRef({ id, className }: { id: string; className: string }): ReactElement {
  return (
    <span
      title={id}
      className={`inline-block max-w-[9rem] select-all truncate align-bottom font-mono ${className}`}
    >
      {id}
    </span>
  );
}

/**
 * Splits a `{id}`-carrying template around the id so it keeps its monospace
 * styling instead of collapsing into plain interpolated text.
 */
function withMonospaceId(template: string, id: string): ReactElement {
  const [before, after] = template.split('{id}');
  return (
    <>
      {before}
      <IdRef id={id} className="text-xs" />
      {after}
    </>
  );
}

/** The banner shown at the top of a ticket that has been folded into another. */
function MergedBanner({
  ticket,
  onUnmerge,
  pending,
}: {
  ticket: TicketDetail;
  onUnmerge: () => void;
  pending: boolean;
}): ReactElement {
  const t = useTranslate();
  return (
    <Banner
      tone="neutral"
      className="mb-6 max-w-xl"
      cta={
        <button
          type="button"
          onClick={onUnmerge}
          disabled={pending}
          className="rounded-md border border-border px-2.5 py-1 text-xs font-medium disabled:opacity-40"
        >
          {t('inbox.ticket.unmerge')}
        </button>
      }
    >
      {withMonospaceId(t('inbox.ticket.merged.banner'), ticket.merged_into_id ?? '')}
    </Banner>
  );
}

/**
 * Custom fields on the ticket (FR-MOD-08.7.6). Renders nothing when the
 * workspace has defined none, so the pane stays uncluttered until a field
 * exists. The values are set through the ticket's own PUT and validated against
 * their definitions.
 */
function TicketCustomFieldsSection({ ticket }: { ticket: TicketDetail }): ReactElement | null {
  const setFields = useSetTicketCustomFields(ticket.id);
  const t = useTranslate();
  if (ticket.custom_fields.length === 0) return null;

  return (
    <section className="mt-8 max-w-xl border-t border-border pt-6">
      <h3 className="mb-3 text-2xs font-medium uppercase tracking-wide text-content-tertiary">
        {t('inbox.ticket.section.customFields')}
      </h3>
      <CustomFields
        fields={ticket.custom_fields}
        canEdit
        save={(values) => setFields.mutateAsync(values).then(() => undefined)}
      />
    </section>
  );
}

/** Followers: passive watchers of a ticket (FR-MOD-13.6). */
function FollowersSection({ ticket }: { ticket: TicketDetail }): ReactElement {
  const agents = useAgents(true);
  const add = useAddFollower();
  const remove = useRemoveFollower();
  const [choice, setChoice] = useState('');
  const t = useTranslate();

  const following = new Set(ticket.followers.map((f) => f.account_id));
  const addable = (agents.data?.items ?? []).filter((agent) => !following.has(agent.id));

  return (
    <section className="mt-8 max-w-xl border-t border-border pt-6">
      <h3 className="mb-2 text-2xs font-medium uppercase tracking-wide text-content-tertiary">
        {t('inbox.ticket.followers.heading')}
      </h3>

      {ticket.followers.length === 0 ? (
        <p className="text-sm text-content-tertiary">{t('inbox.ticket.followers.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {ticket.followers.map((follower) => (
            <li key={follower.account_id} className="flex items-center gap-2 text-sm">
              <span className="flex-1 truncate">{follower.name ?? follower.account_id}</span>
              <button
                type="button"
                onClick={() =>
                  remove.mutate({ ticketId: ticket.id, accountId: follower.account_id })
                }
                disabled={remove.isPending}
                className="text-xs text-content-tertiary hover:text-danger disabled:opacity-40"
                aria-label={t('inbox.ticket.followers.remove', {
                  name: follower.name ?? follower.account_id,
                })}
              >
                {t('inbox.ticket.followers.removeLabel')}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex gap-2">
        <label htmlFor="ticket-follower" className="sr-only">
          {t('inbox.ticket.followers.addSrLabel')}
        </label>
        <select
          id="ticket-follower"
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
          disabled={addable.length === 0}
          className="flex-1 rounded-md border border-border bg-inset px-2 py-1.5 text-sm disabled:opacity-40"
        >
          <option value="">
            {addable.length === 0
              ? t('inbox.ticket.followers.allFollowing')
              : t('inbox.ticket.followers.addPlaceholder')}
          </option>
          {addable.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!choice || add.isPending}
          onClick={() => {
            add.mutate({ ticketId: ticket.id, accountId: choice });
            setChoice('');
          }}
          className="rounded-md border border-border px-3 py-1.5 text-sm font-medium disabled:opacity-40"
        >
          {t('inbox.ticket.followers.addButton')}
        </button>
      </div>

      {(add.isError || remove.isError) && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {t('inbox.ticket.followers.error')}
        </p>
      )}
    </section>
  );
}

/**
 * Merge controls (FR-MOD-13.6). A standalone ticket can be merged into another;
 * a primary lists the tickets folded into it, each with its own unmerge.
 */
function MergeSection({
  ticket,
  candidates,
}: {
  ticket: TicketDetail;
  candidates: Ticket[];
}): ReactElement {
  const merge = useMergeTicket();
  const unmerge = useUnmergeTicket();
  const [choice, setChoice] = useState('');
  const t = useTranslate();

  const targets = candidates.filter((candidate) => candidate.id !== ticket.id);
  const isPrimary = ticket.merged_ticket_ids.length > 0;

  return (
    <section className="mt-8 max-w-xl border-t border-border pt-6">
      <h3 className="mb-2 text-2xs font-medium uppercase tracking-wide text-content-tertiary">
        {t('inbox.ticket.merge.heading')}
      </h3>

      {isPrimary ? (
        <>
          <p className="mb-2 text-sm text-content-secondary">
            {t('inbox.ticket.merge.foldedCount', { count: ticket.merged_ticket_ids.length })}
          </p>
          <ul className="flex flex-col gap-1.5">
            {ticket.merged_ticket_ids.map((id) => (
              <li key={id} className="flex items-center gap-2 text-sm">
                <span className="flex-1">
                  <IdRef id={id} className="text-xs" />
                </span>
                <button
                  type="button"
                  onClick={() => unmerge.mutate(id)}
                  disabled={unmerge.isPending}
                  className="text-xs text-content-tertiary hover:text-content disabled:opacity-40"
                >
                  {t('inbox.ticket.unmerge')}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : targets.length === 0 ? (
        <p className="text-sm text-content-tertiary">{t('inbox.ticket.merge.noTargets')}</p>
      ) : (
        <div className="flex gap-2">
          <label htmlFor="ticket-merge" className="sr-only">
            {t('inbox.ticket.merge.selectLabel')}
          </label>
          <select
            id="ticket-merge"
            value={choice}
            onChange={(event) => setChoice(event.target.value)}
            className="flex-1 rounded-md border border-border bg-inset px-2 py-1.5 text-sm"
          >
            <option value="">{t('inbox.ticket.merge.selectPlaceholder')}</option>
            {targets.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {t('inbox.ticket.merge.option', {
                  subject: candidate.subject,
                  status: t(STATUS_LABEL_KEY[candidate.status]),
                  date: formatDate(candidate.created_at) ?? '',
                })}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!choice || merge.isPending}
            onClick={() => {
              merge.mutate({ ticketId: ticket.id, into: choice });
              setChoice('');
            }}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium disabled:opacity-40"
          >
            {t('inbox.ticket.merge.cta')}
          </button>
        </div>
      )}

      {(merge.isError || unmerge.isError) && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {t(errorMessageKey(merge.error ?? unmerge.error))}
        </p>
      )}
    </section>
  );
}

/** "← Tickets" — returns from a ticket record to the grid (FR-MOD-02.7). */
function BackToTickets({ onBack }: { onBack: () => void }): ReactElement {
  const t = useTranslate();
  return (
    <button
      type="button"
      onClick={onBack}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-content-secondary hover:bg-surface-2"
    >
      <Icon name="back" />
      {t('inbox.ticket.backToTickets')}
    </button>
  );
}

export function TicketDetailPane({
  ticketId,
  candidates,
  onBack,
}: {
  ticketId: string | null;
  candidates: Ticket[];
  /** When set, the pane shows a "← Tickets" control back to the grid. */
  onBack?: () => void;
}): ReactElement {
  const ticket = useTicket(ticketId);
  const update = useUpdateTicket(ticketId);
  const unmerge = useUnmergeTicket();
  const [subject, setSubject] = useState<string | null>(null);
  // Which template the *next* status change should notify the customer with, or
  // '' for none. Deliberately not remembered across tickets: a notice is about
  // one transition, and a picker that stayed set would mail the next customer
  // whatever the last one got.
  const [noticeTemplateId, setNoticeTemplateId] = useState('');
  // Somebody to write to: an address shown, or one the caller's role may not
  // see (`customers.contact.view` off, tm 325.6) — the server still mails it.
  const reachable =
    (ticket.data?.customer_email ?? null) !== null || ticket.data?.customer_has_email === true;
  // Only asked for when there is somebody to write to. A picker offering a
  // notice that the server can only refuse with "no customer e-mail address" is
  // a control that exists to fail.
  const templates = useTicketEmailTemplates(ticketId !== null && reachable);
  const t = useTranslate();

  if (!ticketId || !ticket.data) {
    return (
      <div className="flex min-w-0 flex-1 flex-col bg-canvas">
        {onBack && (
          <header className="flex h-topbar shrink-0 items-center border-b border-border bg-surface px-4">
            <BackToTickets onBack={onBack} />
          </header>
        )}
        <EmptyState
          title={t('inbox.ticket.detail.empty.title')}
          description={t('inbox.ticket.detail.empty.description')}
        />
      </div>
    );
  }

  const data = ticket.data;
  const draft = subject ?? data.subject;
  const dirty = draft.trim() !== data.subject && draft.trim().length > 0;
  // A merged ticket is folded under its primary; the server refuses edits until
  // it is unmerged, so the controls follow that rule rather than letting an
  // agent try a change that can only bounce back.
  const merged = data.merged_into_id !== null;
  const priorityValue = String(nearestPriority(data.priority).value);
  // A template the workspace has switched off is one it decided not to send;
  // the server refuses it, so it is not offered. Same rule as `merged` above:
  // the controls follow the server's answer rather than letting an agent try a
  // change that can only bounce back.
  const enabledTemplates = (templates.data?.items ?? []).filter((template) => template.enabled);

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-canvas">
      <header className="flex h-topbar shrink-0 items-center gap-3 border-b border-border bg-surface px-4">
        {onBack && <BackToTickets onBack={onBack} />}
        <h2 className="flex-1 truncate text-sm font-semibold">{data.subject}</h2>
        <PriorityPill value={data.priority} t={t} />
        <span className="text-xs">
          <TicketSlaBadge sla={data.sla} />
        </span>
        <IdRef id={data.id} className="text-2xs text-content-tertiary" />
        <StatusDot tone={toneFor(data.status)} label={t(STATUS_LABEL_KEY[data.status])} />
      </header>

      <div className="flex-1 overflow-y-auto p-6">
        {merged && (
          <MergedBanner
            ticket={data}
            onUnmerge={() => unmerge.mutate(data.id)}
            pending={unmerge.isPending}
          />
        )}

        <dl className="grid max-w-xl grid-cols-[8rem_1fr] gap-y-3 text-sm">
          <dt className="text-content-tertiary">{t('inbox.ticket.row.customer')}</dt>
          <dd>
            {data.customer_name ?? t('inbox.ticket.visitorFallback')}
            {data.customer_email && (
              <span className="ml-2 text-content-tertiary">{data.customer_email}</span>
            )}
          </dd>

          <dt className="text-content-tertiary">{t('inbox.ticket.row.assignee')}</dt>
          <dd>
            {data.assignee_name ?? (
              <span className="text-content-tertiary">{t('inbox.ticket.assigneeUnassigned')}</span>
            )}
          </dd>

          <dt className="text-content-tertiary">{t('inbox.ticket.row.created')}</dt>
          <dd>{formatDateTime(data.created_at)}</dd>

          <dt className="text-content-tertiary">{t('inbox.ticket.row.fromChat')}</dt>
          <dd>
            {data.source_chat_id ? (
              // Both numbers (ID-05): the day the chat belongs to — the link
              // back to it — and the connection the ticket was opened from.
              <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <CopyId
                  kind="thread"
                  value={data.source_chat_id}
                  href={`/app/inbox?chat=${encodeURIComponent(data.source_chat_id)}`}
                />
                {data.source_thread_id && <CopyId kind="chat" value={data.source_thread_id} />}
              </span>
            ) : (
              <span className="text-content-tertiary">{t('inbox.ticket.createdDirectly')}</span>
            )}
          </dd>

          {data.related_ticket_id && (
            // The player answered a closed or long-quiet ticket by e-mail, and
            // the answer opened this one (HD-03 · tm 358): the way back to it.
            <>
              <dt className="text-content-tertiary">{t('inbox.ticket.row.related')}</dt>
              <dd>
                <Link
                  to={`/app/inbox?ticket=${encodeURIComponent(data.related_ticket_id)}`}
                  className="font-mono text-xs text-content-brand underline underline-offset-2"
                >
                  {data.related_ticket_id}
                </Link>
              </dd>
            </>
          )}
        </dl>

        <TicketThread ticketId={data.id} />

        <div className="mt-8 max-w-xl border-t border-border pt-6">
          <label
            htmlFor="ticket-subject"
            className="mb-1.5 block text-2xs font-medium uppercase tracking-wide text-content-tertiary"
          >
            {t('inbox.ticket.subjectLabel')}
          </label>
          <div className="flex gap-2">
            <input
              id="ticket-subject"
              value={draft}
              disabled={merged}
              onChange={(event) => setSubject(event.target.value)}
              className="flex-1 rounded-md border border-border bg-inset px-2.5 py-1.5 text-sm disabled:opacity-40"
            />
            <button
              type="button"
              // Disabled until something actually changed: a save button that
              // is always live invites saving nothing and wondering if it worked.
              disabled={!dirty || merged || update.isPending}
              onClick={() => {
                update.mutate({ subject: draft.trim() });
                setSubject(null);
              }}
              className="rounded-md bg-brand-500 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
            >
              {t('inbox.ticket.saveButton')}
            </button>
          </div>

          <label
            htmlFor="ticket-status"
            className="mb-1.5 mt-6 block text-2xs font-medium uppercase tracking-wide text-content-tertiary"
          >
            {t('inbox.ticket.statusLabel')}
          </label>
          <select
            id="ticket-status"
            value={data.status}
            disabled={merged || update.isPending}
            onChange={(event) => {
              update.mutate({
                status: event.target.value as TicketStatus,
                // Only when one is picked. An absent key leaves the endpoint's
                // behaviour exactly as it was before templates had a consumer.
                ...(noticeTemplateId ? { email_template_id: noticeTemplateId } : {}),
              });
              // One transition, one notice: the picker resets so the next status
              // change is a deliberate choice rather than a repeat of this one.
              setNoticeTemplateId('');
            }}
            className="w-full max-w-xs rounded-md border border-border bg-inset px-2 py-1.5 text-sm disabled:opacity-40"
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(STATUS_LABEL_KEY[status])}
              </option>
            ))}
          </select>

          {/* The consuming half of FR-MOD-08.7.5: pick a template and the next
              status change mails the customer that branded text, placeholders
              filled from this ticket. Absent entirely when the workspace has
              authored none, when the token cannot read the library, or when
              there is no address — an option nobody can take is noise. */}
          {!merged && enabledTemplates.length > 0 && (
            <>
              <label
                htmlFor="ticket-notice-template"
                className="mb-1.5 mt-6 block text-2xs font-medium uppercase tracking-wide text-content-tertiary"
              >
                {t('inbox.ticket.notice.label')}
              </label>
              <select
                id="ticket-notice-template"
                value={noticeTemplateId}
                disabled={update.isPending}
                onChange={(event) => setNoticeTemplateId(event.target.value)}
                className="w-full max-w-xs rounded-md border border-border bg-inset px-2 py-1.5 text-sm disabled:opacity-40"
              >
                <option value="">{t('inbox.ticket.notice.none')}</option>
                {enabledTemplates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-content-tertiary">
                {!noticeTemplateId
                  ? t('inbox.ticket.notice.hint')
                  : data.customer_email
                    ? t('inbox.ticket.notice.hintSelected', { email: data.customer_email })
                    : t('inbox.ticket.notice.hintSelectedHidden')}
              </p>
            </>
          )}

          <label
            htmlFor="ticket-priority"
            className="mb-1.5 mt-6 block text-2xs font-medium uppercase tracking-wide text-content-tertiary"
          >
            {t('inbox.ticket.priorityLabel')}
          </label>
          <select
            id="ticket-priority"
            value={priorityValue}
            disabled={merged || update.isPending}
            onChange={(event) => update.mutate({ priority: Number(event.target.value) })}
            className="w-full max-w-xs rounded-md border border-border bg-inset px-2 py-1.5 text-sm disabled:opacity-40"
          >
            {TICKET_PRIORITIES.map((level) => (
              <option key={level.value} value={level.value}>
                {t(PRIORITY_LABEL_KEY[level.label] ?? level.label)}
              </option>
            ))}
          </select>

          {update.isError && (
            <p role="alert" className="mt-3 text-xs text-danger">
              {t('inbox.ticket.updateError')}
            </p>
          )}
        </div>

        {/* A merged ticket manages nothing of its own — followers and further
            merges belong to its primary — so these are hidden while it is folded in. */}
        {!merged && (
          <>
            <TicketCustomFieldsSection ticket={data} />
            <FollowersSection ticket={data} />
            <MergeSection ticket={data} candidates={candidates} />
          </>
        )}
      </div>

      <TicketComposer key={data.id} ticket={data} />
    </div>
  );
}
