/**
 * Command palette (⌘K) — FR-MOD-01.1.3, NFR-A11Y6.
 *
 * One keystroke reaches everything: type to search customers, conversations and
 * tickets, or jump straight to a module. It is the keyboard user's answer to a
 * mouse user's rail — and the fast path for everyone once the product has more
 * screens than a rail can hold.
 *
 * Two things keep it honest. Searches are gated on the caller's scopes, so a
 * token that cannot read customers never fires a request that would 403 — the
 * palette shows only what its holder is allowed to find. And a record it points
 * at is opened by the target screen through a URL parameter, so the same deep
 * link works whether it comes from here, a bookmark, or a colleague's message.
 *
 * Actions (`actions.ts`) are held to that same rule: an entry is offered only to
 * a caller holding a scope its target endpoint accepts, and if none survive the
 * filter the heading goes with them, so nobody is shown a section naming powers
 * they do not have (NFR-S3, NFR-S5). That is a courtesy, not a boundary — the
 * endpoint refuses the request on its own either way, and it is the refusal that
 * protects anything.
 *
 * Choosing an action closes the palette immediately and lets the request finish
 * behind it (FR-EK-A.2): the palette is a launcher, and holding it open over a
 * spinner would trap the keyboard for the one interaction that exists to free
 * it. The catalogue entry shows its own optimistic result and rolls it back if
 * the server refuses; what the palette owes in that case is the part rollback
 * alone does not cover — saying so. A failed action therefore leaves an alert
 * behind, outliving the palette that launched it, because a change that silently
 * un-happened is worse than one that never appeared to happen at all.
 *
 * The fourth result — `ai` — is the opposite of a launcher: a query that does
 * not match an action, a destination or a record is not a dead end, it is a
 * question `POST /palette/ai-query` can answer (FR-MOD-01.1.3). Picking it
 * keeps the palette open and swaps the result list for the answer, because
 * closing over a pending request here would throw away the very thing the
 * agent asked for.
 */
import { useMutation, useQuery, type UseMutationResult } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiClientError, errorMessageKey } from '../lib/api-client.js';
import { useApiClient, useAuth, type CurrentAgent } from '../lib/auth-store.js';
import { useDeployment } from '../lib/deployment.js';
import { useSetRoutingStatus } from '../lib/routing-status.js';
import { confirmLeave } from '../lib/dirty-guard.js';
import { useShortcut } from '../lib/shortcuts.js';
import { foldForSearch } from '../lib/text-fold.js';
import { liveDataApps } from '../lib/live-apps.js';
import { useTranslate, type TFunction } from '../lib/i18n.js';
import { Banner } from './ui/index.js';
import { EmptyState } from './EmptyState.js';
import { Skeleton } from './Skeleton.js';
import {
  messageSearchWords,
  searchShape,
  type SearchKind,
  type SearchResult,
} from '@siyahtus/types';
import { formatDateTime } from '../lib/format.js';
import { AI_AGENT_LINK, NAV_DESTINATIONS, isNavVisible } from './navigation.js';
import { ACTIONS, type ActionDeps, type PaletteResult } from './actions.js';
import { archiveSearchReason } from '../features/inbox/archive-search.js';
import { HighlightedSnippet, refusalText } from '../features/inbox/ArchiveSearch.js';
import {
  groupLabelKey,
  searchSections,
  sectionHref,
} from '../features/settings/settings-sections.js';
import {
  REPORT_TAB_LABEL_KEYS,
  loadSavedReportViews,
  searchReportViews,
} from '../features/reports/report-views.js';
import { Icon } from './ui/Icon.js';
import type { IconName } from './ui/Icon.js';

const CUSTOMER_READ = ['customers:ro', 'customers:rw'];
const TICKET_READ = ['tickets--all:ro', 'tickets--access:ro', 'tickets--all:rw'];
// A write scope satisfies the read one on the server (role-scopes.ts), and an
// owner or admin holds only `chats--all:rw` — so the list names both, as the
// ticket one beside it does.
const CHAT_READ = ['chats--all:ro', 'chats--access:ro', 'chats--all:rw', 'chats--access:rw'];
/** `GET /search` answers a caller holding any of the three; it gates each kind itself. */
const RECORD_READ = [...CUSTOMER_READ, ...CHAT_READ, ...TICKET_READ];
// Same scope the endpoint itself requires (`routes/command-palette.ts`) — the
// same courtesy the other groups get: an entry whose request would 403 is not
// offered at all.
const AI_QUERY_SCOPE = ['reports_read'];
/** The report views are the Reports page's tabs; its own gate is this scope. */
const REPORT_VIEW_SCOPE = ['reports_read'];
/** Settings sections and report views the palette adds below the destinations. */
const SECTION_RESULT_LIMIT = 6;
const SETTINGS_ICON: IconName = 'settings';
const REPORT_ICON: IconName = 'reports';
/** Words that find the "Search the archive" row besides its label. */
const ARCHIVE_KEYWORDS = ['archive', 'arşiv', 'arsiv', 'message', 'mesaj'];
const ARCHIVE_ICON: IconName = 'search';
/** One icon for the whole group — an action is a switch, not a place. */
const ACTION_ICON: IconName = 'action';
/** Echoes Copilot's own icon — both surfaces are "ask the assistant". */
const AI_ICON: IconName = 'ai';
/** A pause this long sends the query; typing on cancels it. */
const SEARCH_DEBOUNCE_MS = 250;
/** Matches the palette shows — the server's best, exact numbers first. */
const SEARCH_LIMIT = 12;

interface PaletteAiAnswer {
  answer: string;
  kind: 'summary' | 'no_data' | 'not_understood';
  metric_source?: string;
}

export function CommandPalette(): ReactElement | null {
  const [open, setOpen] = useState(false);
  const [rawQuery, setRawQuery] = useState('');
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  // Survives the close, because the failure it reports usually arrives after it.
  // Holds the catalogue *key* rather than a finished sentence: the notice can
  // outlive a language switch, and a string frozen at throw time would sit there
  // in the language the agent has just left. `null` means the failure carried no
  // ADR-06 type to speak of, so only the generic line is shown.
  const [actionError, setActionError] = useState<{ messageKey: string | null } | null>(null);
  // The debounced query text once "Ask AI" is chosen — its presence is what
  // switches the list to the answer card. Cleared the moment the agent types
  // again, so editing the query always returns to search rather than leaving
  // a stale answer sitting over a new one it no longer belongs to.
  const [aiAsked, setAiAsked] = useState<string | null>(null);
  // "Search the archive" (ID-07 · tm 333.4): while on, the palette is a message
  // text search and nothing else — the actions, destinations and record lookups
  // would only crowd out what the agent switched it on to find.
  const [archiveMode, setArchiveMode] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const navigate = useNavigate();
  const api = useApiClient();
  const t = useTranslate();
  const aiAnswer = useMutation({
    mutationFn: (askedQuery: string) =>
      api.post<PaletteAiAnswer>('/palette/ai-query', { query: askedQuery }),
  });
  const scopes = useAuth((s) => s.agent?.scopes ?? []);
  const deployment = useDeployment();
  const pilotMode = deployment.pilot_mode;
  const liveApps = liveDataApps(deployment).length > 0;
  const has = useCallback(
    (allowed: string[]) => allowed.some((scope) => scopes.includes(scope)),
    [scopes],
  );

  // Actions read live state to label themselves ("Stop" vs "Start Accepting
  // Chats"), so the store is subscribed to field by field: the whole `agent`
  // object changes identity on every unrelated write, and this list rebuilds on
  // every one of them if it depends on the object.
  const routingStatus = useAuth((s) => s.agent?.routing_status ?? null);
  const setRoutingStatus = useSetRoutingStatus();

  // The optimistic half: a local write with no request behind it, which is what
  // makes it usable as its own undo. Reading the store imperatively keeps this
  // callback stable — it must not change identity every time the very field it
  // writes changes, or the result list rebuilds mid-run.
  const applyRoutingStatus = useCallback((status: CurrentAgent['routing_status']): void => {
    const { agent } = useAuth.getState();
    if (!agent) return;
    useAuth.setState({ agent: { ...agent, routing_status: status } });
  }, []);

  const actionDeps = useMemo<ActionDeps>(
    () => ({
      agent: routingStatus ? { routing_status: routingStatus } : null,
      applyRoutingStatus,
      setRoutingStatus,
    }),
    [routingStatus, applyRoutingStatus, setRoutingStatus],
  );

  const close = useCallback(() => {
    setOpen(false);
    setRawQuery('');
    setQuery('');
    setActiveIndex(0);
    setAiAsked(null);
    setArchiveMode(false);
    aiAnswer.reset();
  }, [aiAnswer.reset]);

  // ⌘K / Ctrl-K opens it from anywhere. Remembering what had focus lets us hand
  // it back on close, so the keyboard user is returned to where they were.
  // The key itself is bound in the shortcut register (lib/shortcuts.ts), read by
  // the shell's one listener (IN-08).
  useShortcut('palette.open', () => {
    returnFocusRef.current = (document.activeElement as HTMLElement | null) ?? null;
    setOpen(true);
  });

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    } else if (returnFocusRef.current) {
      returnFocusRef.current.focus?.();
      returnFocusRef.current = null;
    }
  }, [open]);

  // Debounced so a query fires per pause, not per keystroke — each request
  // counts against the caller's rate limit (180 a minute for an agent), as the
  // customer search learned.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(rawQuery.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [rawQuery]);

  const searching = open && query.length > 0;

  // One server lookup for every record kind (ID-06): a pasted day, connection
  // or message number, a member's number, e-mail or username, a ticket's
  // number or subject. The server looks the value up — a conversation from
  // last month is found like one from this morning — and answers only what
  // the caller may open, each kind behind its own scope.
  //
  // The query travels as `query=`, which the request log masks, and lives in
  // this component's state only: it is never written to the address bar.
  //
  // paging-exempt: a type-ahead, so the top matches are the whole answer.
  // Narrowing the query is the way to the next one, not a second page.
  const records = useQuery({
    queryKey: ['palette', 'search', query],
    queryFn: () =>
      api.get<{ items: SearchResult[] }>(
        // url-pii-ok: API request, not the address bar; the server log masks the value
        `/search?query=${encodeURIComponent(query)}&limit=${SEARCH_LIMIT}`,
      ),
    enabled: searching && !archiveMode && has(RECORD_READ),
    retry: false,
    staleTime: 10_000,
  });

  // The archive search proper: the same endpoint asked for `types=message`,
  // which has its own rules (three letters in a row, at most eight words) — a
  // query that breaks one is explained here instead of sent.
  //
  // paging-exempt: a type-ahead like the lookup above — the best matches are
  // the whole answer, and the Archive view's own search pages the rest.
  const archiveWords = useMemo(() => messageSearchWords(query), [query]);
  const archive = useQuery({
    queryKey: ['palette', 'archive', query],
    queryFn: () =>
      api.get<{ items: SearchResult[] }>(
        // url-pii-ok: API request, not the address bar; the server log masks the value
        `/search?query=${encodeURIComponent(query)}&types=message&limit=${SEARCH_LIMIT}`,
      ),
    enabled: open && archiveMode && archiveWords.ok && has(CHAT_READ),
    retry: false,
    staleTime: 10_000,
  });

  const commands = useMemo<PaletteResult[]>(() => {
    // Opening a record is the same step wherever the row came from: ask before
    // leaving a screen with unsaved work, go there, put the palette away.
    const openTo = (to: string): void => {
      if (!confirmLeave()) return;
      navigate(to);
      close();
    };

    // Archive mode shows the message matches and nothing else.
    if (archiveMode) {
      return (archive.data?.items ?? [])
        .filter((record) => record.kind === 'message')
        .map((record) => recordResult(record, t('palette.archive.group'), t, openTo));
    }

    // Route filtering needs no network, so it tracks the raw input for an
    // instant response; only the record searches wait for the debounce.
    const routeNeedle = foldForSearch(rawQuery.trim());
    const list: PaletteResult[] = [];
    const canArchive = has(CHAT_READ);
    const archiveRow = (id: string, label: string, run: () => void): PaletteResult => ({
      kind: 'action',
      id,
      group: t('palette.archive.group'),
      label,
      icon: ARCHIVE_ICON,
      run,
    });

    // Actions lead: "do it from here" is the reason to reach for the palette
    // over the rail, and the rail cannot offer it at all. Group members must
    // stay contiguous — the heading is drawn wherever the group changes.
    for (const action of ACTIONS) {
      // The gate. An action whose endpoint would answer 403 is not a result the
      // caller can use, so it is not a result — and since nothing is pushed, no
      // heading is drawn over the gap either. The scope set comes from the auth
      // store the searches above already gate on; no request asks what the
      // caller may do, because the token already says so.
      if (!has(action.requiredScope)) continue;

      const label = action.label(actionDeps);
      const matches =
        !routeNeedle ||
        foldForSearch(label).includes(routeNeedle) ||
        action.keywords.some((keyword) => foldForSearch(keyword).includes(routeNeedle));
      if (!matches) continue;

      list.push({
        kind: 'action',
        id: `action:${action.id}`,
        group: t('palette.group.actions'),
        label,
        icon: ACTION_ICON,
        run: () => {
          // Close before the await, not after it: the request outlives this
          // overlay, and the entry has already painted its optimistic result,
          // so there is nothing left here worth looking at.
          close();
          setActionError(null);
          void action.run(actionDeps).catch((error: unknown) => {
            // The entry has undone its own guess by now. The screen is honest
            // again but silent about why it moved back, so say it out loud.
            setActionError({
              messageKey: error instanceof ApiClientError ? errorMessageKey(error) : null,
            });
          });
        },
      });
    }

    // "Search the archive", offered where the agent is looking for a thing to
    // do. A typed query that could be a message search gets its own row at the
    // end instead, so the record lookups above it keep the top.
    // A pasted message or member number is looked up by number, not read as words.
    const shape = searchShape(query);
    const archiveTyped = searching && archiveWords.ok && shape !== 'event' && shape !== 'uuid';
    if (
      canArchive &&
      !archiveTyped &&
      (!routeNeedle ||
        foldForSearch(t('palette.archive.enter')).includes(routeNeedle) ||
        ARCHIVE_KEYWORDS.some((keyword) => foldForSearch(keyword).includes(routeNeedle)))
    ) {
      list.push(
        archiveRow('archive:enter', t('palette.archive.enter'), () => {
          setArchiveMode(true);
          setRawQuery('');
          setQuery('');
        }),
      );
    }

    for (const dest of [...NAV_DESTINATIONS, AI_AGENT_LINK]) {
      // Same courtesy as the actions loop above: a destination that only 403s
      // for this caller is not offered as a result — nor one the public pilot
      // does not offer (tm 257.2), which the rail hides the same way.
      if (!isNavVisible(dest, scopes, pilotMode)) continue;
      const label = t(dest.labelKey);
      const matches =
        !routeNeedle ||
        foldForSearch(label).includes(routeNeedle) ||
        (dest.keywords ?? []).some((keyword) => foldForSearch(keyword).includes(routeNeedle));
      if (!matches) continue;
      list.push({
        kind: 'nav',
        id: `route:${dest.to}`,
        group: t('palette.group.goTo'),
        label,
        icon: dest.icon,
        run: () => {
          // The palette is the third way out of a screen holding unsaved work,
          // after the nav rail and the browser itself (`lib/dirty-guard.tsx`).
          // A guard that covers two of three is the same silent loss, reached
          // by keyboard.
          if (!confirmLeave()) return;
          navigate(dest.to);
          close();
        },
      });
    }

    // Settings sections and report views (IN-11): typed queries only — an
    // empty palette would otherwise open on forty-odd rows. Both lists are
    // already scope-filtered, so a member never sees a section (or the
    // reports) their token would only 403. Choosing one is a navigation like
    // the destinations above, so it asks before leaving a dirty form too.
    if (routeNeedle) {
      // A section that is only the settings door to a destination already listed
      // above (AI Agent → Playbook, Billing) would be the same row twice.
      const listed = new Set(list.map((entry) => entry.id));
      for (const section of searchSections(
        scopes,
        rawQuery,
        (entry) => t(entry.labelKey),
        pilotMode,
        liveApps,
      )
        .filter((section) => !listed.has(`route:${sectionHref(section)}`))
        .slice(0, SECTION_RESULT_LIMIT)) {
        list.push({
          kind: 'nav',
          id: `settings:${section.slug}`,
          group: t('palette.group.settings'),
          label: t(section.labelKey),
          sub: t(groupLabelKey(section)),
          icon: SETTINGS_ICON,
          run: () => openTo(sectionHref(section)),
        });
      }
      if (has(REPORT_VIEW_SCOPE)) {
        for (const view of searchReportViews(
          rawQuery,
          (tab) => t(REPORT_TAB_LABEL_KEYS[tab]),
          loadSavedReportViews(),
          SECTION_RESULT_LIMIT,
        )) {
          list.push({
            kind: 'nav',
            id: `report:${view.id}`,
            group: t('palette.group.reports'),
            label: view.label,
            ...(view.sub ? { sub: view.sub } : {}),
            icon: REPORT_ICON,
            run: () => openTo(view.href),
          });
        }
      }
    }

    if (searching) {
      // Grouped by what the agent would open — members, conversations,
      // tickets — in the server's order within each group, so an exact number
      // stays on top of its group.
      const found = records.data?.items ?? [];
      for (const group of RECORD_GROUPS) {
        for (const record of found) {
          if (!group.kinds.includes(record.kind)) continue;
          list.push(recordResult(record, t(group.labelKey), t, openTo));
        }
      }
    }

    if (searching && list.length === 0 && has(AI_QUERY_SCOPE)) {
      // The palette's fourth result: nothing else matched, so offer to ask
      // instead of just saying so. `query` (debounced), not `rawQuery` — the
      // same text the customer/ticket/chat search above already waits for,
      // and exactly what this pushes into `/palette/ai-query` once chosen.
      list.push({
        kind: 'ai',
        id: 'ai:ask',
        group: t('palette.group.ai'),
        label: t('palette.ai.ask', { query }),
        icon: AI_ICON,
        run: () => {
          setAiAsked(query);
          aiAnswer.mutate(query);
        },
      });
    }

    // Judged after the Ask-AI fallback on purpose: this row is not a match for
    // the query, and must not stop "nothing matched" from offering to ask.
    if (canArchive && archiveTyped) {
      list.push(
        archiveRow('archive:enterFor', t('palette.archive.enterFor', { query }), () =>
          setArchiveMode(true),
        ),
      );
    }

    return list;
  }, [
    rawQuery,
    searching,
    query,
    archiveMode,
    archive.data,
    archiveWords.ok,
    records.data,
    navigate,
    close,
    t,
    has,
    scopes,
    pilotMode,
    liveApps,
    actionDeps,
    aiAnswer.mutate,
  ]);

  // Any change to the result set puts the highlight back on the first row, so
  // Enter never fires a stale selection left over from the previous query.
  useEffect(() => {
    setActiveIndex(0);
  }, [commands]);

  // Keep the highlighted row in view as the arrow keys walk past the fold.
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    // The answer card has replaced the result list; there is nothing left for
    // the arrow keys or Enter to act on until the agent types again.
    if (aiAsked !== null) return;
    // Wraps rather than clamping (NFR-A11Y6): the four result kinds share one
    // flat list, so the end of "Tickets" and the start of "Actions" are just
    // adjacent rows, not a wall — ArrowDown past the last one lands back on
    // the first, and ArrowUp past the first lands on the last. Group headings
    // are never in `commands` at all (they are drawn between rows at render
    // time), so they are structurally unreachable by either key.
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (commands.length > 0) {
        setActiveIndex((index) => (index + 1) % commands.length);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (commands.length > 0) {
        setActiveIndex((index) => (index - 1 + commands.length) % commands.length);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commands[activeIndex]?.run();
    } else if (event.key === 'Backspace' && archiveMode && rawQuery === '') {
      // The chip is deleted like a character: one more Backspace at the start.
      event.preventDefault();
      setArchiveMode(false);
    }
  };

  // Closed and nothing to report: the palette costs the page nothing until the
  // next ⌘K. A pending failure notice is the one reason to stay on screen.
  if (!open && !actionError) return null;

  const busy = archiveMode ? archive.isFetching : searching && records.isFetching;
  // What an empty archive result list says — each case is a different reason
  // there is nothing to show, and "No matches" is the wrong one for most.
  const archiveReason = archive.isError ? archiveSearchReason(archive.error) : null;
  const archiveStatus = !archiveWords.ok
    ? refusalText(t, rawQuery.trim() === '' ? 'too_short' : archiveWords.reason)
    : busy
      ? t('palette.searching')
      : archive.isError
        ? archiveReason
          ? refusalText(t, archiveReason)
          : t('palette.archive.error')
        : t('inbox.archiveSearch.empty.title');

  // Sits above the palette's own layer so a notice raised by one run is still
  // readable if the agent has already reopened the palette to try again.
  const failure = actionError && (
    <div className="fixed inset-x-0 bottom-4 z-[60] flex justify-center px-4">
      <Banner
        tone="danger"
        role="alert"
        title={t('palette.action.failed')}
        dismissible
        onDismiss={() => setActionError(null)}
        dismissLabel={t('palette.action.failedDismiss')}
        className="max-w-xl shadow-lg"
      >
        {actionError.messageKey ? t(actionError.messageKey) : t('palette.action.failedFallback')}
      </Banner>
    </div>
  );

  if (!open) return failure;

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
        // A mousedown on the backdrop dismisses; stopped on the panel so a drag
        // that ends outside does not count as a dismiss.
        onMouseDown={close}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('palette.label')}
          className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-lg"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Icon name="search" className="text-content-tertiary" />
            {archiveMode && (
              <button
                type="button"
                aria-label={t('palette.archive.leave')}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setArchiveMode(false)}
                className="shrink-0 rounded-sm border border-border px-1.5 py-0.5 text-2xs text-content-secondary hover:text-content"
              >
                {t('palette.archive.group')} <Icon name="close" size={12} className="inline" />
              </button>
            )}
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-palette-list"
              aria-activedescendant={
                aiAsked === null && commands[activeIndex]
                  ? `command-option-${activeIndex}`
                  : undefined
              }
              aria-label={t('palette.search')}
              placeholder={t(archiveMode ? 'palette.archive.placeholder' : 'palette.placeholder')}
              value={rawQuery}
              onChange={(event) => {
                setRawQuery(event.target.value);
                // Editing the query abandons whatever answer is on screen — a
                // stale answer left sitting under a new query would look like
                // it was already the answer to the new one.
                if (aiAsked !== null) setAiAsked(null);
              }}
              onKeyDown={onInputKeyDown}
              className="flex-1 bg-transparent py-3 text-sm outline-none placeholder:text-content-tertiary"
            />
            <kbd className="rounded border border-border px-1.5 py-0.5 text-2xs text-content-tertiary">
              Esc
            </kbd>
          </div>

          <ul
            id="command-palette-list"
            role="listbox"
            ref={listRef}
            className="overflow-y-auto py-1"
          >
            {aiAsked !== null ? (
              <li role="presentation" className="px-4 py-3">
                <AiAnswerCard mutation={aiAnswer} t={t} />
              </li>
            ) : commands.length === 0 ? (
              <li
                role="presentation"
                className="px-4 py-6 text-center text-sm text-content-secondary"
              >
                {archiveMode
                  ? archiveStatus
                  : busy
                    ? t('palette.searching')
                    : t('palette.noMatches')}
              </li>
            ) : (
              commands.map((command, index) => {
                const firstOfGroup = index === 0 || commands[index - 1]!.group !== command.group;
                return (
                  <li key={command.id} role="presentation">
                    {firstOfGroup && (
                      <p
                        role="presentation"
                        className="px-4 pb-1 pt-2 text-2xs font-medium uppercase tracking-wide text-content-tertiary"
                      >
                        {command.group}
                      </p>
                    )}
                    <button
                      type="button"
                      role="option"
                      id={`command-option-${index}`}
                      data-index={index}
                      aria-selected={index === activeIndex}
                      onMouseEnter={() => setActiveIndex(index)}
                      // The palette is closing on select, so the click must not
                      // also blur-then-refocus the input mid-teardown.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={command.run}
                      className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors ${
                        index === activeIndex
                          ? 'bg-brand-100 dark:bg-brand-950'
                          : 'hover:bg-surface-2'
                      }`}
                    >
                      <Icon name={command.icon} className="text-content-tertiary" />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium">{command.label}</span>
                          {command.badge && (
                            <span className="shrink-0 rounded-sm border border-border px-1.5 text-2xs text-content-secondary">
                              {command.badge}
                            </span>
                          )}
                        </span>
                        {command.sub &&
                          (command.subHighlights ? (
                            // A message snippet wraps: cut to one line it can lose the very words it matched.
                            <span className="line-clamp-2 break-words text-2xs text-content-tertiary">
                              <HighlightedSnippet
                                snippet={command.sub}
                                highlights={command.subHighlights}
                              />
                            </span>
                          ) : (
                            <span className="block truncate text-2xs text-content-tertiary">
                              {command.sub}
                            </span>
                          ))}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      </div>
      {failure}
    </>
  );
}

/**
 * The AI result's answer, in place of the row it replaced — loading, then one
 * of the three `kind`s the endpoint can return. `no_data` and `not_understood`
 * both render through `EmptyState` (FR-EK-B.1): a topic with nothing to report
 * and a question the palette never learned to answer are both "nothing found
 * here", and the empty rectangle that reads as broken is exactly what that
 * component exists to replace. Their copy comes straight from `answer` rather
 * than a second, hand-written string — the endpoint already phrases the
 * no-data case and lists example topics for the not-understood one, and a
 * second copy invites the two to drift.
 */
function AiAnswerCard({
  mutation,
  t,
}: {
  mutation: UseMutationResult<PaletteAiAnswer, Error, string>;
  t: TFunction;
}): ReactElement {
  if (mutation.isPending) {
    return (
      <div aria-hidden="true" className="flex flex-col gap-2 py-1">
        <Skeleton width="55%" />
        <Skeleton width="90%" />
        <Skeleton width="35%" />
      </div>
    );
  }

  if (mutation.isError) {
    return (
      <p role="alert" className="text-2xs text-danger">
        {t('palette.ai.error')}
      </p>
    );
  }

  if (!mutation.data) return <></>;
  const { answer, kind, metric_source: metricSource } = mutation.data;

  if (kind === 'summary') {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-sm">{answer}</p>
        {metricSource && (
          <p className="text-2xs text-content-tertiary">
            {t('palette.ai.source', { source: metricSource })}
          </p>
        )}
      </div>
    );
  }

  return (
    <EmptyState
      title={t(kind === 'no_data' ? 'palette.ai.noData.title' : 'palette.ai.notUnderstood.title')}
      description={answer}
    />
  );
}

/** The palette's record groups, in the order they are drawn. */
const RECORD_GROUPS: ReadonlyArray<{ kinds: readonly SearchKind[]; labelKey: string }> = [
  { kinds: ['customer'], labelKey: 'palette.group.customers' },
  { kinds: ['chat', 'connection', 'event'], labelKey: 'palette.group.conversations' },
  { kinds: ['ticket'], labelKey: 'palette.group.tickets' },
];

/**
 * Where a match opens. A conversation opens at its day (`chat`), scrolled to
 * the connection (`thread`) or the message (`event`) that was searched for —
 * ids only, never the searched text (GV-05).
 */
function recordTarget(record: SearchResult): string {
  if (record.kind === 'customer') return `/app/customers?customer=${record.customer_id ?? ''}`;
  if (record.kind === 'ticket') return `/app/inbox?ticket=${record.ticket_id ?? ''}`;
  const params = new URLSearchParams({ chat: record.chat_id ?? '' });
  if (record.thread_id) params.set('thread', record.thread_id);
  if (record.event_id) params.set('event', record.event_id);
  return `/app/inbox?${params.toString()}`;
}

/**
 * One match as a palette row. A conversation row carries a badge naming the
 * number it matched (the glossary label, ID-01) and the number itself, so the
 * agent can see the paste landed on the right record before opening it.
 */
function recordResult(
  record: SearchResult,
  group: string,
  t: TFunction,
  open: (to: string) => void,
): PaletteResult {
  const at = formatDateTime(record.at);
  const line = (...parts: Array<string | null | undefined>): string =>
    parts.filter((part): part is string => Boolean(part)).join(' · ');
  const base = { kind: 'content' as const, group, run: () => open(recordTarget(record)) };

  switch (record.kind) {
    case 'customer':
      return {
        ...base,
        id: `customer:${record.customer_id}`,
        label: record.title ?? t('palette.unnamedVisitor'),
        sub: record.subtitle ?? undefined,
        ...(record.matched_on === 'customer_id' ? { badge: t('ids.customer.label') } : {}),
        icon: 'customer',
      };
    case 'ticket':
      return {
        ...base,
        id: `ticket:${record.ticket_id}`,
        label: record.title ?? '',
        sub: line(`#${record.ticket_id}`, record.subtitle),
        ...(record.matched_on === 'ticket_id' ? { badge: t('ids.ticket.label') } : {}),
        icon: 'ticket',
      };
    case 'chat':
      return {
        ...base,
        id: `chat:${record.chat_id}`,
        label: record.title ?? t('palette.visitor'),
        sub: line(record.chat_id, at),
        badge: t('ids.thread.label'),
        icon: 'conversation',
      };
    case 'connection':
      return {
        ...base,
        id: `connection:${record.thread_id}`,
        label: record.title ?? t('palette.visitor'),
        sub: line(record.thread_id, `${t('ids.thread.label')} ${record.chat_id}`, at),
        badge: t('ids.chat.label'),
        icon: 'conversation',
      };
    case 'event':
      return {
        ...base,
        id: `event:${record.event_id}`,
        label: record.title ?? t('palette.visitor'),
        sub: line(record.event_id, at),
        badge: t('ids.event.label'),
        icon: 'conversation',
      };
    case 'message':
      // The text search (ID-07) answers only when asked for by `types`, which
      // archive mode does; a row opens at the message it matched. The snippet
      // stands alone as `sub` so the server's highlight ranges still fit it,
      // and the day moves to the badge.
      return {
        ...base,
        id: `message:${record.event_id}`,
        label: record.title ?? t('palette.visitor'),
        ...(record.subtitle
          ? { sub: record.subtitle, subHighlights: record.highlights ?? [] }
          : {}),
        ...(at ? { badge: at } : {}),
        icon: 'conversation',
      };
  }
}
