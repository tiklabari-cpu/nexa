import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import {
  isEditableEventType,
  isWithinEditWindow,
  readCardPostback,
  readEditedAt,
  readRichCard,
  readSensitiveTypes,
  readAttachmentScanned,
} from '@siyahtus/types';
import type { ChatEvent } from './types.js';
import {
  connectionBreaks,
  focusStep,
  type ConnectionLabel,
  type TranscriptFocus,
} from './dayConnections.js';
import type { FailedSend } from './failedSends.js';
import { AiHandoffCardLine } from './AiHandoffCard.js';
import { SuggestModal } from './SuggestModal.js';
import { Dropdown } from '../../components/ui/index.js';
import { suggestionSubjectOf, type SuggestionSubject } from '../playbook/ai-suggestions.js';
import { handoffCardIdOf } from './handoffCard.js';
import { eventText } from './systemEventText.js';
import { readReceiptEventId } from './readReceipt.js';
import { AttachmentView } from './Attachment.js';
import { RichCardView } from '../campaigns/RichCardView.js';
import { renderRichText } from './richText.js';
import { getLocale, useTranslate } from '../../lib/i18n.js';
import { Icon } from '../../components/ui/Icon.js';

/**
 * How close to the top the reader has to get before the previous page is
 * requested — about a screenful, so the history is usually already there when
 * they arrive at the seam.
 */
const OLDER_THRESHOLD_PX = 240;

/**
 * How many times a deep link may ask for an older page looking for its target
 * before it settles where the conversation opened — a day is a few pages at
 * most; a target that is still absent after this many asks is not coming.
 */
const MAX_FOCUS_PAGES = 30;

/**
 * How long a deep link waits on an ask that changed nothing before asking
 * again. The paged query drops a request made while it is still refreshing a
 * conversation it had cached (measured in the e2e run, tm 332), and a dropped
 * request moves nothing this component watches.
 */
const FOCUS_RETRY_MS = 400;

/**
 * The conversation.
 *
 * Announced as a polite live region so a screen reader user hears replies
 * without losing their place (design-brief §7). Auto-scroll only follows when
 * the reader is already at the bottom — yanking the view while someone reads
 * back through history is worse than a missed scroll.
 *
 * It also grows *upward*: `onLoadOlder` fetches the page before the oldest
 * event loaded (NFR-P5), which arrives as a prepend. A prepend is the one thing
 * a scroll container handles badly on its own — the browser keeps `scrollTop`,
 * so inserting a screenful above the reader throws them a screenful further
 * down the conversation than where they were reading. So the geometry from
 * before the insert is what the new `scrollTop` is computed from, and the
 * correction is applied in a layout effect, before the browser paints, so the
 * jump is never visible.
 */
export function Transcript({
  chatId,
  events,
  loading,
  currentAgentId,
  hasOlder = false,
  isLoadingOlder = false,
  onLoadOlder,
  failedSends = [],
  onRetry,
  onEdit,
  canSuggest = false,
  connections = [],
  focus,
  customerSeenUpTo = null,
}: {
  /** Which conversation this is — the one thing that means "start over". */
  chatId: string;
  /**
   * A connection or message to open at instead of the newest one (ID-06 ·
   * tm 332) — a search result's deep link. Older pages are read until it is
   * on screen; a message is also highlighted.
   */
  focus?: TranscriptFocus | undefined;
  events: ChatEvent[];
  /**
   * The day's connections, oldest first (ID-02 · tm 286.4). Each one the
   * transcript shows is introduced by a separator naming its number, when it
   * opened and the team it went to; empty for a chat with no day to split.
   */
  connections?: readonly ConnectionLabel[];
  loading: boolean;
  currentAgentId: string | null;
  /**
   * How far the player has read (`seen_up_to` of the customer in `chat.users`,
   * IN-05 · tm 362): "Read · time" is drawn once, under the last team message
   * they had on screen by then. Absent where the surface has no such marker.
   */
  customerSeenUpTo?: string | null;
  /** More history exists above the oldest event loaded. */
  hasOlder?: boolean;
  isLoadingOlder?: boolean;
  onLoadOlder?: () => void;
  /**
   * Messages the server refused, still waiting on the agent (`failedSends.ts`).
   * They sit after the last event because that is when they were written — and
   * because the decision they ask for is the newest thing on screen.
   */
  failedSends?: readonly FailedSend[];
  onRetry?: (entry: FailedSend) => void;
  /**
   * Correct a message already sent (FR-MOD-02.3.7). Absent when the surface has
   * no business offering it — an archived transcript, or a read-only view — in
   * which case no bubble shows the control.
   */
  onEdit?: (eventId: string, text: string) => Promise<unknown>;
  /**
   * Offer "Correct the AI" on the AI's messages and "Offer to the AI's
   * knowledge" on an agent's (AI-23 · tm 318.2). Off where the surface has no
   * place for it — the archive, a read-only view.
   */
  canSuggest?: boolean;
}): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);
  const t = useTranslate();
  // The modal sits beside the log, not in it: a live region would read the
  // whole dialog out as if it were a new message.
  const [suggestion, setSuggestion] = useState<PendingSuggestion | null>(null);

  const breaks = useMemo(
    () =>
      connectionBreaks(events, {
        atStartOfDay: !hasOlder,
        connectionCount: connections.length,
      }),
    [events, hasOlder, connections.length],
  );
  const labels = useMemo(
    () => new Map(connections.map((connection) => [connection.id, connection])),
    [connections],
  );

  /**
   * The scroll geometry to measure the next prepend against.
   *
   * Frozen while a page is in flight, deliberately: the loading skeleton is
   * itself in the scroll flow, so a measurement taken while it is on screen
   * would be inflated by exactly the height that disappears again in the same
   * commit the events arrive in — and the correction would be off by it.
   */
  const anchor = useRef({ scrollTop: 0, scrollHeight: 0 });
  /** The head of the last rendered list, which is how a prepend is recognised. */
  const firstEventId = useRef<string | null>(null);
  const shownChatId = useRef<string | null>(null);

  /** Takes the reading that the next prepend will be measured against. */
  const remember = (node: HTMLDivElement): void => {
    if (isLoadingOlder) return;
    anchor.current = { scrollTop: node.scrollTop, scrollHeight: node.scrollHeight };
  };

  useLayoutEffect(() => {
    const previousChatId = shownChatId.current;
    shownChatId.current = chatId;
    const previousFirst = firstEventId.current;
    firstEventId.current = events[0]?.id ?? null;

    // Opening another conversation starts at its newest message, whatever the
    // reader had scrolled to in the one before it. Asked of `chatId` rather
    // than inferred from the events, because within one conversation the head
    // can change without any of it being new: a refetch re-cuts the chain from
    // the current tail, and guessing "different head, different chat" would
    // throw a reader who is deep in the history down to the bottom.
    const switched = chatId !== previousChatId;
    if (switched) pinnedToBottom.current = true;

    const node = containerRef.current;
    if (!node) return;

    if (!switched && previousFirst !== null && previousFirst !== firstEventId.current) {
      // The list grew (or moved) at the top. Whatever the difference in height
      // is, it is above the reader, so adding it to `scrollTop` leaves the line
      // they were on exactly where it was.
      node.scrollTop = anchor.current.scrollTop + (node.scrollHeight - anchor.current.scrollHeight);
      anchor.current = { scrollTop: node.scrollTop, scrollHeight: node.scrollHeight };
      return;
    }

    if (pinnedToBottom.current) node.scrollTop = node.scrollHeight;
    remember(node);
    // `isLoadingOlder` belongs in the dependencies as well as in `remember`:
    // the commit that raises the skeleton is precisely the one this has to see,
    // because it is the reading it must decline to take.
  }, [chatId, events, isLoadingOlder]);

  /**
   * Is the log scrolling right now? (tm 259.26 · O16)
   *
   * A bubble takes no focus, so once the conversation outgrows the pane a
   * keyboard user could not scroll back through it (axe
   * `scrollable-region-focusable`, the inbox at 390 px). The log is a tab stop
   * exactly while it overflows — `Page`'s rule. Measured again whenever the
   * content changes and whenever the pane is resized.
   */
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const measure = (): void => setOverflowing(node.scrollHeight > node.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, events, failedSends, isLoadingOlder]);

  // A deep link's target: read back until it is loaded, then bring it into
  // view once. After that the reader is in charge — a later page, push or
  // refetch must not drag them back to it.
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const focusSettled = useRef<string | null>(null);
  const focusPages = useRef(0);
  const [focusRetry, setFocusRetry] = useState(0);
  const focusKey =
    focus && (focus.threadId || focus.eventId)
      ? `${chatId}|${focus.threadId ?? ''}|${focus.eventId ?? ''}|${focus.nonce ?? 0}`
      : null;
  useEffect(() => {
    if (!focus || focusKey === null || loading || isLoadingOlder) return;
    if (focusSettled.current === focusKey) return;
    const step = focusStep(events, focus, hasOlder);
    if (step === 'older' && focusPages.current < MAX_FOCUS_PAGES) {
      focusPages.current += 1;
      onLoadOlder?.();
      const retry = setTimeout(() => setFocusRetry((n) => n + 1), FOCUS_RETRY_MS);
      return () => clearTimeout(retry);
    }
    focusSettled.current = focusKey;
    focusPages.current = 0;
    if (step === null || step === 'older') return;
    const node = containerRef.current?.querySelector(`[data-event-id="${step.eventId}"]`);
    if (!node) return;
    pinnedToBottom.current = false;
    node.scrollIntoView({ block: 'center' });
    setHighlighted(step.highlight ? step.eventId : null);
    // `focus` is read through `focusKey`; the object itself is rebuilt by
    // every render of the page and would re-run this for nothing.
  }, [focusKey, focusRetry, events, loading, isLoadingOlder, hasOlder, onLoadOlder]);

  const handleScroll = (): void => {
    const node = containerRef.current;
    if (!node) return;
    // 32px of slack: exact equality never holds with fractional scroll heights.
    pinnedToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 32;
    remember(node);

    // Asking twice costs nothing: `usePagedQuery.fetchNext` is single-flight and
    // a no-op once the thread has no more history behind it.
    if (hasOlder && !isLoadingOlder && node.scrollTop < OLDER_THRESHOLD_PX) onLoadOlder?.();
  };

  const receiptEventId = useMemo(
    () => readReceiptEventId(events, customerSeenUpTo),
    [events, customerSeenUpTo],
  );

  if (loading) {
    return (
      <div className="flex-1 space-y-3 overflow-y-auto p-5" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-10 w-2/3 animate-pulse rounded-lg bg-inset" />
        ))}
      </div>
    );
  }

  return (
    <>
      <div
        ref={containerRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-label={t('inbox.transcript.ariaLabel')}
        // The ring is drawn inside: the pane around the log clips an outer one.
        tabIndex={overflowing ? 0 : undefined}
        className="flex flex-1 flex-col gap-3 overflow-y-auto p-5 focus-visible:-outline-offset-2"
      >
        {isLoadingOlder && (
          <div className="flex shrink-0 flex-col gap-3" data-testid="transcript-older-loading">
            {/* Announced through the log's own live region rather than silently:
            the reader asked for history by scrolling, and a blank pause is
            indistinguishable from having reached the start of the thread. */}
            <span className="sr-only">{t('inbox.transcript.loadingOlder')}</span>
            <div aria-hidden="true" className="h-10 w-2/3 animate-pulse rounded-lg bg-inset" />
            <div
              aria-hidden="true"
              className="h-10 w-1/2 animate-pulse self-end rounded-lg bg-inset"
            />
          </div>
        )}
        {events.map((event, index) => {
          const opens = breaks.get(index);
          return (
            <Fragment key={event.id}>
              {opens !== undefined && (
                <ConnectionSeparator
                  id={opens}
                  label={labels.get(opens)}
                  fallbackAt={event.created_at}
                  showDay={needsDayDivider(events[index - 1], event)}
                />
              )}
              <Bubble
                event={event}
                highlighted={highlighted === event.id}
                isMine={event.author_id === currentAgentId}
                showDayDivider={opens === undefined && needsDayDivider(events[index - 1], event)}
                {...(onEdit ? { onEdit } : {})}
                {...(canSuggest ? { onSuggest: setSuggestion } : {})}
              />
              {receiptEventId === event.id && customerSeenUpTo && (
                <p
                  data-testid="read-receipt"
                  className="-mt-2 self-end text-2xs text-content-tertiary"
                >
                  {t('inbox.transcript.read', { time: formatTime(customerSeenUpTo) })}
                </p>
              )}
            </Fragment>
          );
        })}
        {failedSends.map((entry) => (
          <FailedBubble key={entry.input.idempotencyKey} entry={entry} onRetry={onRetry} />
        ))}
      </div>
      {suggestion && (
        <SuggestModal
          key={suggestion.event.id}
          event={suggestion.event}
          subject={suggestion.subject}
          onClose={() => setSuggestion(null)}
        />
      )}
    </>
  );
}

/** A message the agent chose to suggest about, and what kind of message it is. */
interface PendingSuggestion {
  event: ChatEvent;
  subject: SuggestionSubject;
}

/**
 * Where one connection of the day starts (ID-02 · tm 286.4): `ids.chat` C2 ·
 * 14:02 · Bonus. The connection list may not know a connection yet — the
 * member came back while the agent read, and the chat is still being re-read —
 * so the time falls back to the connection's first event and the team is left
 * out rather than guessed.
 */
function ConnectionSeparator({
  id,
  label,
  fallbackAt,
  showDay,
}: {
  id: string;
  label: ConnectionLabel | undefined;
  fallbackAt: string;
  showDay: boolean;
}): ReactElement {
  const t = useTranslate();
  const at = label?.created_at ?? fallbackAt;
  const params = { label: t('ids.chat.label'), id, time: formatTime(at) };
  const text = label?.team
    ? t('inbox.transcript.connectionWithTeam', { ...params, team: label.team })
    : t('inbox.transcript.connection', params);
  return (
    <>
      {showDay && (
        <div className="my-2 flex items-center gap-3" role="separator">
          <span className="h-px flex-1 bg-border" />
          <span className="text-2xs text-content-tertiary">{formatDay(at)}</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      )}
      <div
        className="my-1 flex items-center gap-3"
        role="separator"
        aria-label={text}
        data-testid="connection-separator"
      >
        <span className="h-px flex-1 bg-border-strong" />
        <span title={t('ids.chat.hint')} className="text-2xs font-medium text-content-secondary">
          {text}
        </span>
        <span className="h-px flex-1 bg-border-strong" />
      </div>
    </>
  );
}

/**
 * A message the server refused (FR-MOD-02.3.3 · FR-MOD-02.3.6).
 *
 * It looks like the agent's own bubble because that is what it is — the same
 * words, in the same place they would have landed — outlined in the danger
 * colour and labelled, so it can never be mistaken for a message that went.
 *
 * Retry appears only when another attempt can plausibly succeed. A button whose
 * outcome is a certain second 403 is a trap: it invites the agent to press it
 * until they give up, when what they actually need is the reason. So a
 * permanent refusal shows the reason and no button, and a transient one shows
 * both.
 */
function FailedBubble({
  entry,
  onRetry,
}: {
  entry: FailedSend;
  onRetry?: (entry: FailedSend) => void;
}): ReactElement {
  const t = useTranslate();
  const isNote = entry.input.recipients === 'agents';

  return (
    <div className="flex max-w-[72%] flex-col items-end gap-1 self-end">
      {isNote && (
        <span className="text-2xs font-medium text-note">{t('inbox.transcript.noteLabel')}</span>
      )}
      <div
        data-testid="failed-send"
        className={`rounded-lg border border-danger px-3 py-2 text-sm ${
          isNote ? 'bg-[var(--bubble-note-bg)] text-content' : 'bg-brand-500 text-white'
        }`}
      >
        {entry.input.text && (
          // A failed send is always the agent's own attempt (never a customer's),
          // so it renders through the same rich-text subset it will show once
          // Retry succeeds (FR-MOD-02.3.5).
          <span className="whitespace-pre-wrap break-words">
            {renderRichText(entry.input.text)}
          </span>
        )}
        {entry.input.attachmentUrl && (
          <div className={entry.input.text ? 'mt-2' : ''}>
            {/* The file is already uploaded — a retry re-sends the same URL, so
              the attachment travels with the message rather than being lost
              with the attempt. */}
            <AttachmentView url={entry.input.attachmentUrl} />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 text-2xs">
        <span className="font-medium text-danger">{t('inbox.transcript.notSent')}</span>
        <span className="text-content-tertiary">{t(entry.errorKey)}</span>
        {entry.retryable && onRetry && (
          <button
            type="button"
            onClick={() => onRetry(entry)}
            className="rounded-sm border border-border px-2 py-0.5 font-medium text-content-secondary transition-colors hover:bg-surface-2 hover:text-content"
          >
            {t('inbox.transcript.retry')}
          </button>
        )}
      </div>
    </div>
  );
}

function Bubble({
  event,
  highlighted = false,
  isMine,
  showDayDivider,
  onEdit,
  onSuggest,
}: {
  event: ChatEvent;
  /** The message a search opened the conversation at (ID-06). */
  highlighted?: boolean;
  isMine: boolean;
  showDayDivider: boolean;
  onEdit?: (eventId: string, text: string) => Promise<unknown>;
  /** Open the suggestion modal for this message (AI-23 · tm 318.2); absent: not offered. */
  onSuggest?: (suggestion: PendingSuggestion) => void;
}): ReactElement {
  const isNote = event.recipients === 'agents';
  const isSystem = event.type === 'system_message' || event.author_type === 'system';
  // The AI's hand-over card has a line of its own (AI-10 · tm 304.2).
  const handoffCardId = isSystem ? handoffCardIdOf(event) : null;
  const pending = event.properties?.['pending'] === true;
  // Drawn around the whole line, outside the bubble's own colours, so it reads
  // the same on a note, a customer message and an agent's.
  const highlightRing = highlighted ? 'rounded-lg ring-2 ring-brand-500 ring-offset-2' : '';
  const editedAt = readEditedAt(event.properties);
  // What the server masked out of this message (tm 300.2 · AI-26) — the reader
  // sees asterisks and is told why, rather than guessing at a garbled message.
  const sensitive = readSensitiveTypes(event.properties);
  // A card from the team (EN-02 · tm 353), and the card button a player's
  // message was sent by: drawn read only, the pressed button marked.
  const richCard = event.type === 'rich_message' ? readRichCard(event.properties?.['card']) : null;
  const postback = event.author_type === 'customer' ? readCardPostback(event.properties) : null;
  const t = useTranslate();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // What the message can be suggested about: the AI's (a correction) or an
  // agent's own (an answer for the AI's knowledge). A message still being
  // sent has no id the server knows.
  const suggestionSubject = onSuggest && !pending ? suggestionSubjectOf(event) : null;

  /**
   * Whether to offer the control at all (FR-MOD-02.3.7).
   *
   * The same four conditions the server checks, asked here so an agent is not
   * offered a button that is certain to come back 403 — with one it cannot see:
   * a conversation that arrives over SMS or Messenger is refused server-side,
   * because the provider cannot recall a delivered message. That one surfaces
   * as the inline failure below rather than as a hidden button, which is the
   * honest way round — the agent finds out the message could not be taken back,
   * instead of quietly believing it was.
   *
   * `isWithinEditWindow` is evaluated at render, so a bubble already on screen
   * keeps its button for as long as nothing re-renders the transcript. The
   * server is the authority either way; the worst case is a button that
   * explains itself when pressed.
   */
  const canEdit =
    onEdit !== undefined &&
    isMine &&
    !pending &&
    event.author_type === 'agent' &&
    isEditableEventType(event.type) &&
    event.text !== null &&
    isWithinEditWindow(event.created_at);

  const save = (): void => {
    const text = draft?.trim();
    if (!onEdit || !text) return;
    setSaving(true);
    setFailed(false);
    void onEdit(event.id, text)
      .then(() => setDraft(null))
      .catch(() => setFailed(true))
      .finally(() => setSaving(false));
  };

  return (
    <>
      {showDayDivider && (
        <div className="my-2 flex items-center gap-3" role="separator">
          <span className="h-px flex-1 bg-border" />
          <span className="text-2xs text-content-tertiary">{formatDay(event.created_at)}</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      )}

      {handoffCardId !== null ? (
        <div data-event-id={event.id} className={`self-stretch ${highlightRing}`}>
          <AiHandoffCardLine event={event} cardId={handoffCardId} />
        </div>
      ) : isSystem ? (
        <p
          data-event-id={event.id}
          className={`self-center text-2xs text-content-tertiary ${highlightRing}`}
        >
          {eventText(event, t)}
        </p>
      ) : (
        <div
          data-event-id={event.id}
          {...(highlighted ? { 'data-highlighted': 'true' } : {})}
          className={`flex max-w-[72%] flex-col gap-1 ${highlightRing} ${
            event.author_type === 'customer' ? 'self-start' : 'self-end items-end'
          }`}
        >
          {isNote && (
            <span className="text-2xs font-medium text-note">
              {t('inbox.transcript.noteLabel')}
            </span>
          )}
          {postback?.source === 'campaign' && (
            <div className="flex flex-col gap-1" data-testid="campaign-card">
              <span className="text-2xs font-medium text-content-tertiary">
                {t('inbox.transcript.campaignCard')}
              </span>
              <RichCardView card={postback.card} pressed={postback.button} className="w-64" />
            </div>
          )}
          <div
            className={`rounded-lg px-3 py-2 text-sm ${bubbleClasses({ isNote, isMine, event })} ${
              pending ? 'opacity-60' : ''
            }`}
          >
            {draft !== null ? (
              // The correction is typed where the message already is, rather
              // than in a modal or back in the composer: the agent is fixing
              // one sentence and needs to see the ones around it.
              <div className="flex flex-col gap-2">
                <textarea
                  aria-label={t('inbox.transcript.editFieldLabel')}
                  value={draft}
                  rows={2}
                  autoFocus
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setDraft(null);
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      save();
                    }
                  }}
                  className="w-full resize-y rounded-sm border border-border bg-surface px-2 py-1 text-sm text-content"
                />
                <div className="flex items-center gap-2 text-2xs">
                  <button
                    type="button"
                    onClick={save}
                    disabled={saving || draft.trim().length === 0}
                    className="rounded-sm border border-border bg-surface px-2 py-0.5 font-medium text-content disabled:opacity-50"
                  >
                    {saving ? t('inbox.transcript.editSaving') : t('inbox.transcript.editSave')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft(null)}
                    className="rounded-sm border border-border bg-surface px-2 py-0.5 font-medium text-content"
                  >
                    {t('inbox.transcript.editCancel')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* React escapes this; there is no dangerouslySetInnerHTML anywhere.
                  A customer's own text is never run through `renderRichText`
                  (FR-MOD-02.3.5 decision, `#### K02.3.5`): their literal asterisks
                  read back exactly as typed rather than being reinterpreted as an
                  agent's formatting. */}
                {richCard ? (
                  <RichCardView card={richCard} className="w-64" />
                ) : (
                  event.text && (
                    <span className="whitespace-pre-wrap break-words">
                      {event.author_type === 'customer' ? event.text : renderRichText(event.text)}
                    </span>
                  )
                )}
                {event.attachment_url && (
                  <div className={event.text ? 'mt-2' : ''}>
                    <AttachmentView
                      url={event.attachment_url}
                      scanned={readAttachmentScanned(event.properties)}
                    />
                  </div>
                )}
              </>
            )}
          </div>
          {failed && (
            <span role="alert" className="text-2xs font-medium text-danger">
              {t('inbox.transcript.editFailed')}
            </span>
          )}
          <span className="tabular flex items-center gap-2 text-2xs text-content-tertiary">
            <span>
              {pending ? t('inbox.transcript.sending') : formatTime(event.created_at)}
              {event.author_type === 'bot' && ` · ${t('inbox.transcript.aiSuffix')}`}
              {/* The marker is the honest half of an in-place edit: the reader
                cannot see the previous wording, so they are at least told the
                wording changed (FR-MOD-02.3.7). Shown on every side of the
                conversation, not only the author's. */}
              {editedAt !== null && ` · ${t('inbox.transcript.edited')}`}
              {postback && ` · ${t('inbox.transcript.cardPressed', { label: postback.label })}`}
            </span>
            {sensitive.length > 0 && (
              <span className="rounded-sm border border-border px-1.5 font-medium text-content-secondary">
                {t('inbox.transcript.sensitiveHidden', {
                  types: sensitive
                    .map((type) => t(`inbox.transcript.sensitiveType.${type}`))
                    .join(', '),
                })}
              </span>
            )}
            {canEdit && draft === null && (
              <button
                type="button"
                aria-label={t('inbox.transcript.editAriaLabel')}
                onClick={() => {
                  setFailed(false);
                  setDraft(event.text ?? '');
                }}
                className="font-medium text-content-secondary underline-offset-2 transition-colors hover:text-content hover:underline"
              >
                {t('inbox.transcript.edit')}
              </button>
            )}
            {suggestionSubject && (
              <Dropdown
                label={t('inbox.suggest.menuLabel')}
                trigger={<Icon name="more" />}
                triggerClassName="rounded-sm px-1 font-medium text-content-secondary transition-colors hover:bg-surface-2 hover:text-content"
                panelClassName="bottom-full right-0 mb-1 min-w-44 p-1"
              >
                {({ close }) => (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onSuggest?.({ event, subject: suggestionSubject });
                    }}
                    className="block w-full rounded-sm px-2.5 py-1.5 text-left text-xs text-content hover:bg-surface-2"
                  >
                    {t(
                      suggestionSubject === 'ai_message'
                        ? 'inbox.suggest.fixAi'
                        : 'inbox.suggest.offerAnswer',
                    )}
                  </button>
                )}
              </Dropdown>
            )}
          </span>
        </div>
      )}
    </>
  );
}

function bubbleClasses({
  isNote,
  isMine,
  event,
}: {
  isNote: boolean;
  isMine: boolean;
  event: ChatEvent;
}): string {
  // An internal note gets its own amber treatment so it can never be mistaken
  // for something the customer saw (FR-MOD-02.3.4).
  if (isNote) return 'bg-[var(--bubble-note-bg)] text-content border border-note/30';
  if (event.author_type === 'bot') return 'bg-[var(--bubble-ai-bg)] text-content';
  if (event.author_type === 'customer') return 'bg-[var(--bubble-customer-bg)] text-content';
  return isMine ? 'bg-brand-500 text-white' : 'bg-[var(--bubble-customer-bg)] text-content';
}

function needsDayDivider(previous: ChatEvent | undefined, current: ChatEvent): boolean {
  if (!previous) return false;
  return (
    new Date(previous.created_at).toDateString() !== new Date(current.created_at).toDateString()
  );
}

/**
 * Explicit locale, not `undefined` (the browser's own) — the agent's chosen
 * language, not the machine's, is what should decide how a timestamp reads
 * (NFR-I18N2; the same runtime-locale leak `format.ts` binds against).
 */
function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
}

function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
}
