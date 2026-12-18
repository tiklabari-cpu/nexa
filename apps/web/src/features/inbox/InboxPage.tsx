/**
 * The 3-pane inbox: views, conversation list, transcript, details.
 *
 * Layout follows design-brief §4 — a fixed icon rail and sidebar, a resizable
 * list, and a transcript that takes the remaining width. Every colour and size
 * comes from a token; no component hard-codes a hex value.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { setViewedChat } from '../notifications/useNotifications.js';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { waitingThresholds } from '@siyahtus/types';
import { ApiClientError, errorMessageKey } from '../../lib/api-client.js';
import { useApiClient, useAuth } from '../../lib/auth-store.js';
import { useDeployment } from '../../lib/deployment.js';
import { usePageTitle } from '../../lib/document-title.js';
import { useSetRoutingStatus } from '../../lib/routing-status.js';
import { useRealtimeStatus } from '../../lib/realtime-status.js';
import { useTranslate } from '../../lib/i18n.js';
import { eventText } from './systemEventText.js';
import { StatusDot } from '../../components/StatusDot.js';
import { EmptyState } from '../../components/EmptyState.js';
import { InstallWidgetAction } from '../../components/EmptyStateActions.js';
import { Banner, Modal } from '../../components/ui/index.js';
import { useViewportLayout } from '../../lib/viewport.js';
import { ListSkeleton } from '../../components/Skeleton.js';
import { DetailsPanel } from './DetailsPanel.js';
import { CopilotPanel } from './CopilotPanel.js';
import { Transcript } from './Transcript.js';
import { ArchiveSearchBar, ArchiveSearchResults } from './ArchiveSearch.js';
import { useArchiveLookupSection } from '../archive/ArchiveLookup.js';
import type { LookupTarget } from '../archive/archive-lookup.js';
import {
  textSearchRequest,
  useArchiveSearch,
  type ArchiveSearchHit,
  type ArchiveSearchRequest,
} from './archive-search.js';
import type { TranscriptFocus } from './dayConnections.js';
import { TypingIndicator } from './TypingIndicator.js';
import { ConflictBanner } from './ConflictBanner.js';
import { TakeTourBanner } from './TakeTourBanner.js';
import { AiConfigPublishedBand } from './AiConfigPublishedBand.js';
import {
  useChat,
  useChatList,
  useConnectedChannels,
  useConnectionLabels,
  useEditMessage,
  useMarkSeen,
  useSendMessage,
  useTranscript,
  useViewCounts,
} from './useInbox.js';
import { useFailedSends } from './failedSends.js';
import { useRightPanel } from './rightPanel.js';
import { useCopilotDrawerStore } from '../copilot/copilotDrawerStore.js';
import { usePanelTab } from './panelTab.js';
import { adjacentChatId } from './chatNavigation.js';
import { focusComposerOf } from './composerFocus.js';
import { useShortcut } from '../../lib/shortcuts.js';
import {
  canReadChannels,
  connectedChannelViews,
  showChannelPromo,
  useSavedViews,
  SAVED_VIEW_NAME_MAX,
  type ChannelViewType,
  type ConnectedChannelLike,
  type SavedView,
} from './views.js';
import { TicketDetailPane } from './TicketPane.js';
import { TicketGrid } from './TicketGrid.js';
import { TicketBulkBar } from './TicketBulkBar.js';
import { useAgents, useBulkUpdateTickets, useTicketList } from './useTickets.js';
import {
  pruneTicketSelection,
  selectedTicketIds,
  toggleAllTickets,
  toggleTicketSelection,
} from './ticket-selection.js';
import { ThreadHeader } from './ThreadHeader.js';
import { TEAMS_KEY, claimableTeamIds, type TransferNotice, type TransferTeam } from './transfer.js';
import { canTakeOver, ledTeamIds } from './takeover.js';
import { TeamRowActions } from './TeamRowActions.js';
import { ClaimRowAction } from './ClaimRowAction.js';
import { ReplyArea } from './ReplyArea.js';
import { WaitingTimer } from './WaitingTimer.js';
import { TRAFFIC_TABS, filterByTrafficTab, trafficTabCounts } from './traffic.js';
import { QueueTeamTabs } from './QueueTeamTabs.js';
import {
  clearTicketSort,
  clearTicketView,
  hasTicketSortParams,
  hasTicketViewParam,
  parseTicketSort,
  parseTicketView,
  toggleTicketSort,
  writeTicketSort,
  writeTicketView,
  type TicketSortKey,
} from './ticket-grid.js';
import {
  CHAT_PRIORITY_FILTERS,
  parseChatPriority,
  writeChatPriority,
  type ChatPriorityFilter,
} from './chat-priority.js';
import { parseChatSort, writeChatSort, type ChatSort } from './chat-sort.js';
import { timelineAddress } from '../timeline/timeline.js';
import type { InboxView, TicketView, TrafficTab } from './types.js';
import { Icon } from '../../components/ui/Icon.js';
import type { IconName } from '../../components/ui/Icon.js';

/**
 * The Chats group, in the PRD's own order (02.1.1): All · My chats · Queued ·
 * Unassigned · Supervised · Archive, and "My team" after My chats for whoever
 * leads a team (RL-03). `supervised` is the conversations this
 * agent is watching without owning — the Traffic board's Supervise action is
 * what puts one here.
 */
const VIEWS: Array<{ id: InboxView; icon: IconName }> = [
  { id: 'all', icon: 'inbox' },
  { id: 'my', icon: 'mine' },
  { id: 'team', icon: 'team' },
  { id: 'queued', icon: 'queued' },
  { id: 'unassigned', icon: 'unassigned' },
  { id: 'supervised', icon: 'supervised' },
  { id: 'archived', icon: 'archive' },
];

/**
 * The AI Agents group (PRD 02.1.2): conversations the AI agent is handling, kept
 * out of the human queue, and the ones it resolved on its own. "Solved" is the
 * AI-resolution set ADR-09 bills for — the same conversations Reports counts as
 * "Automated".
 */
const AI_VIEWS: Array<{ id: InboxView; icon: IconName }> = [
  { id: 'ai', icon: 'ai' },
  { id: 'ai_solved', icon: 'solved' },
];

/** Display word per chat-list view — shared by `VIEWS` and `AI_VIEWS`, one `InboxView`. */
const VIEW_LABEL_KEY: Record<InboxView, string> = {
  all: 'inbox.rail.view.all',
  my: 'inbox.rail.view.my',
  team: 'inbox.rail.view.team',
  queued: 'inbox.rail.view.queued',
  unassigned: 'inbox.rail.view.unassigned',
  supervised: 'inbox.rail.view.supervised',
  archived: 'inbox.rail.view.archived',
  ai: 'inbox.rail.view.ai',
  ai_solved: 'inbox.rail.view.aiSolved',
};

/**
 * The PRD keeps chats and tickets in one inbox under two groups, so the
 * selection is one value with two shapes rather than two independent states —
 * two states drift, and the pane ends up rendering a chat under a ticket
 * heading. The ticket view filter itself is not carried here — it is the
 * URL's job (`ticket-grid.ts`), same as the sort, so a filtered link is
 * shareable and the browser's back/forward buttons walk through it.
 */
type Selection = { kind: 'chat'; view: InboxView } | { kind: 'ticket' };

const TICKET_VIEWS: Array<{ id: TicketView; icon: IconName }> = [
  { id: 'all', icon: 'ticket' },
  { id: 'unassigned', icon: 'unassigned' },
  { id: 'my_open', icon: 'mine' },
  { id: 'solved', icon: 'solved' },
];

const TICKET_VIEW_LABEL_KEY: Record<TicketView, string> = {
  all: 'inbox.rail.ticketView.all',
  unassigned: 'inbox.rail.ticketView.unassigned',
  my_open: 'inbox.rail.ticketView.myOpen',
  solved: 'inbox.rail.ticketView.solved',
};

const TRAFFIC_TAB_LABEL_KEY: Record<TrafficTab, string> = {
  all: 'inbox.list.traffic.all',
  chatting: 'inbox.list.traffic.chatting',
  queued: 'inbox.list.traffic.queued',
  waiting: 'inbox.list.traffic.waiting',
};

/**
 * How close to the bottom of the loaded rows counts as "the end" — roughly
 * three list rows, so the next page is already on its way by the time the
 * reader gets there.
 */
const END_OF_LIST_PX = 240;

export function InboxPage(): ReactElement {
  const t = useTranslate();
  usePageTitle(t('inbox.rail.title'));
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [selection, setSelection] = useState<Selection>({ kind: 'chat', view: 'all' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /**
   * Where a deep link asked the open chat to be read from (ID-06 · tm 332):
   * a connection (`?thread=`) or a message (`?event=`) of the day `?chat=`
   * opens. Tied to that chat — opening another one leaves it behind.
   */
  const [focus, setFocus] = useState<(TranscriptFocus & { chatId: string }) | null>(null);
  /**
   * The message search in force in the Archive view (ID-07 · tm 333.4), or null.
   * Component state on purpose: the words are never written to the address bar
   * (GV-05), and a reload is a fresh, unsearched archive.
   */
  const [archiveSearch, setArchiveSearch] = useState<ArchiveSearchRequest | null>(null);
  // What the last hand-off came to (IN-04), until dismissed or the next one.
  const [transferNotice, setTransferNotice] = useState<TransferNotice | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [trafficTab, setTrafficTab] = useState<TrafficTab>('all');
  /**
   * The channel view in force (FR-MOD-02.1.4), or null for every channel.
   *
   * Component state rather than a URL parameter, on purpose: it is a working
   * filter like the real-time tab beside it, not the shareable grid state
   * `?ticket_view`/`?chat_sort` are. Keeping it out of the URL is also what
   * keeps this task's promise that the saved-views schema does not move — a
   * saved view still captures a base view plus a traffic tab, and nothing here
   * writes a third field into `localStorage`.
   */
  const [activeChannel, setActiveChannel] = useState<ChannelViewType | null>(null);
  /**
   * The Queued view's team tab (AU-01), or null for every team's queue. A
   * working filter like the channel above — component state, out of the URL
   * and out of saved views — and it applies only while the Queued view is on.
   */
  const [queueTeam, setQueueTeam] = useState<number | null>(null);

  /**
   * The width class (GV-04 · tm 385): ≥1280 every pane with Details open,
   * 1024–1279 the same with Details closed until asked for, 768–1023 the list
   * and the transcript with Details and Copilot as a sheet from below, and
   * under 768 one pane at a time — the list, or the conversation opened from it.
   */
  const layout = useViewportLayout();
  const narrowLayout = layout === 'tablet' || layout === 'phone';
  const phone = layout === 'phone';
  /** On a phone: which of the two the screen shows. A conversation opened by hand, or a link. */
  const [phonePane, setPhonePane] = useState<'list' | 'thread'>('list');
  /** Below 1024 px the Views menu slides in over the list instead of standing beside it. */
  const [viewsOpen, setViewsOpen] = useState(false);
  /**
   * Details / Copilot under 1280 px, where they start closed: this width's own
   * choice, not the desktop's remembered one, and forgotten when the width class
   * changes (a turned tablet starts from its own default again).
   */
  const [panelOpenHere, setPanelOpenHere] = useState(false);
  useEffect(() => {
    setPanelOpenHere(false);
    setViewsOpen(false);
  }, [layout]);
  /** Open a conversation the agent chose: on a phone the transcript takes the screen. */
  const openChat = (id: string): void => {
    setSelectedId(id);
    setPhonePane('thread');
  };

  // A deep link opens a specific chat or ticket (from the command palette or a
  // shared URL). The record's own detail query loads it regardless of which
  // list view is showing, so all this has to do is point the selection at it
  // under the "All" view and then consume the parameter.
  //
  // A "sorted/filtered grid" link (`?ticket_sort=…`, `?ticket_view=…`,
  // FR-MOD-02.7) is different: those params are the grid's state, not a
  // one-shot target, so they open the tickets grid but stay in the URL rather
  // than being stripped like `?chat`/`?ticket`.
  useEffect(() => {
    const chatId = searchParams.get('chat');
    const ticketId = searchParams.get('ticket');
    if (chatId || ticketId) {
      if (chatId) {
        setSelection({ kind: 'chat', view: 'all' });
        openChat(chatId);
        const threadId = searchParams.get('thread');
        const eventId = searchParams.get('event');
        setFocus(threadId || eventId ? { chatId, threadId, eventId } : null);
      } else if (ticketId) {
        setSelection({ kind: 'ticket' });
        setSelectedTicketId(ticketId);
      }
      const next = new URLSearchParams(searchParams);
      next.delete('chat');
      next.delete('thread');
      next.delete('event');
      next.delete('ticket');
      setSearchParams(next, { replace: true });
      return;
    }
    if (hasTicketSortParams(searchParams) || hasTicketViewParam(searchParams)) {
      setSelection((current) => (current.kind === 'ticket' ? current : { kind: 'ticket' }));
    }
  }, [searchParams, setSearchParams]);

  const onTickets = selection.kind === 'ticket';
  const view = selection.kind === 'chat' ? selection.view : 'all';

  // The Tickets grid sort is the URL's job (FR-MOD-02.7), so a sorted view is
  // shareable and survives a reload. Like the chat list below it asks the server
  // for a different page chain rather than re-ordering the loaded rows — see
  // `ticket-grid.ts`; passing `ticketSort` into `useTicketList`'s query key is
  // what restarts the chain, and nothing here resets it by hand.
  const ticketSort = useMemo(() => parseTicketSort(searchParams), [searchParams]);

  // The view filter is the URL's job too, same contract as the sort above —
  // shareable, survives a reload, and folded into `ticketsKey` (`useTickets.js`)
  // so switching it starts a fresh page chain.
  const ticketView = useMemo(() => parseTicketView(searchParams), [searchParams]);

  // Switching to a chat view drops the grid's sort + view params so a stale
  // `?ticket_sort`/`?ticket_view` does not linger in the URL (and re-open the
  // grid on reload).
  const selectChatView = (next: InboxView): void => {
    setSelection({ kind: 'chat', view: next });
    if (hasTicketSortParams(searchParams) || hasTicketViewParam(searchParams)) {
      setSearchParams(clearTicketView(clearTicketSort(searchParams)), { replace: true });
    }
  };

  /**
   * Picking a channel view (FR-MOD-02.1.4), or clearing it by pressing the row
   * that is already on.
   *
   * It leaves the base view alone — the two are orthogonal axes, so "my
   * WhatsApp chats" is a thing an agent can be looking at — but it does leave
   * the Tickets grid, because a channel view is a statement about
   * *conversations* and the grid has no such column to narrow. Landing on the
   * chat side under `all` is what the click plainly asks for.
   */
  const selectChannel = (next: ChannelViewType | null): void => {
    if (selection.kind === 'ticket') selectChatView('all');
    setActiveChannel(next);
  };

  // A ticket view always lands on the grid, not a stale open ticket. Unlike
  // the sort's header clicks (`replace: true`, below), this pushes a new
  // history entry — the PRD asks the browser's back/forward buttons to walk
  // through a filter switch rather than skip over it.
  const selectTicketView = (next: TicketView): void => {
    setSelection({ kind: 'ticket' });
    setSelectedTicketId(null);
    setSearchParams(writeTicketView(searchParams, next));
  };

  const changeTicketSort = (key: TicketSortKey): void => {
    setSearchParams(writeTicketSort(searchParams, toggleTicketSort(ticketSort, key)), {
      replace: true,
    });
  };

  // The chat list sort (FR-MOD-02.2.1) is the URL's job too, same reasoning and
  // now the same mechanism as the Tickets grid above: shareable, survives a
  // reload, and the server is the one that sorts — see `chat-sort.ts`.
  const chatSort = useMemo(() => parseChatSort(searchParams), [searchParams]);
  const changeChatSort = (sort: ChatSort): void => {
    setSearchParams(writeChatSort(searchParams, sort), { replace: true });
  };

  // The connection dot below reports the shell's socket (`AppShell` ·
  // `RealtimeOwner`), which this screen no longer opens: it outlives the route,
  // so the alerts it drives keep working after an agent navigates away.
  const rtmStatus = useRealtimeStatus();
  // Both narrowed by the channel view, so the rail badge and the list it labels
  // are counting the same filter (FR-MOD-02.1.4; the tm 179.4 rule).
  // "My team" (RL-03 · tm 326): offered to whoever leads a team, read from
  // `GET /groups` under the key the Details panel and the queue tabs share.
  const api = useApiClient();
  const myAccountId = useAuth((s) => s.agent?.account_id ?? null);
  const myRole = useAuth((s) => s.agent?.role ?? null);
  const myCapabilities = useAuth((s) => s.agent?.capabilities);
  const teamsQuery = useQuery({
    queryKey: TEAMS_KEY,
    queryFn: () => api.get<{ items: TransferTeam[] }>('/groups'),
    staleTime: 60_000,
  });
  const ledTeams = ledTeamIds(teamsQuery.data?.items ?? [], myAccountId);
  const leadsTeam = ledTeams.length > 0;
  // Every row of the view is a led team's chat, so the led teams stand in
  // for the row's own (a list summary carries none).
  const canTakeOverTeamRow = canTakeOver(
    {
      role: myRole,
      accountId: myAccountId,
      ...(myCapabilities ? { capabilities: myCapabilities } : {}),
    },
    ledTeams,
    teamsQuery.data?.items ?? [],
  );
  // Teams the agent belongs to: their waiting rows offer Take (WG-07; automatic
  // ones too since a reply needs the assignment, tm 475.4).
  const claimableTeams = claimableTeamIds(teamsQuery.data?.items ?? [], myAccountId);
  const chatViews = leadsTeam ? VIEWS : VIEWS.filter((item) => item.id !== 'team');
  const counts = useViewCounts(activeChannel, leadsTeam);
  // How pressing (AI-12 · tm 307.3): the URL's job and the server's, like the
  // sort — see `chat-priority.ts`. An archived chat has no priority, so that
  // view neither offers the filter nor sends it.
  const priorityParam = useMemo(() => parseChatPriority(searchParams), [searchParams]);
  const priorityFilter = view === 'archived' ? null : priorityParam;
  const changeChatPriority = (priority: ChatPriorityFilter | null): void => {
    setSearchParams(writeChatPriority(searchParams, priority), { replace: true });
  };
  const list = useChatList(
    view,
    chatSort,
    activeChannel,
    view === 'queued' ? queueTeam : null,
    priorityFilter,
  );
  // When a row's waiting counter turns to a warning and an alert (IN-03): the
  // workspace's pair, which the list itself carries — the settings endpoint is
  // the admins', every agent's inbox draws the counter.
  const listedThresholds = list.pages[0]?.waiting_thresholds;
  const thresholds = useMemo(
    () =>
      waitingThresholds({
        warn_seconds: listedThresholds?.warn_seconds ?? null,
        alert_seconds: listedThresholds?.alert_seconds ?? null,
      }),
    [listedThresholds?.warn_seconds, listedThresholds?.alert_seconds],
  );
  // The Archive's search replaces the list while it is asked for; leaving the
  // view leaves the list alone and the words in the bar for the way back.
  const searchActive = view === 'archived' && archiveSearch !== null;
  const search = useArchiveSearch(textSearchRequest(searchActive ? archiveSearch : null));
  const openFound = (hit: ArchiveSearchHit, atMessage: boolean): void => {
    openChat(hit.id);
    setFocus(
      atMessage
        ? {
            chatId: hit.id,
            threadId: hit.match.thread_id,
            eventId: hit.match.event_id,
            nonce: Date.now(),
          }
        : null,
    );
  };
  // A direct match (tm 468) opens its day, at the message when it named one.
  const openLookup = (target: LookupTarget): void => {
    openChat(target.chatId);
    setFocus(
      target.threadId && target.eventId
        ? {
            chatId: target.chatId,
            threadId: target.threadId,
            eventId: target.eventId,
            nonce: Date.now(),
          }
        : null,
    );
  };
  const lookup = useArchiveLookupSection(searchActive ? archiveSearch : null, null, openLookup);
  const chat = useChat(selectedId);
  // The day's earlier connections join the transcript only while the chat read
  // is the selected one's — a stale detail from the chat before would walk the
  // wrong day.
  const dayConnections = chat.data?.id === selectedId ? chat.data?.connections : undefined;
  const transcript = useTranscript(selectedId, dayConnections);
  const connectionLabels = useConnectionLabels(dayConnections);
  const tickets = useTicketList(ticketView, ticketSort, onTickets);

  // A refused reply waits in the transcript rather than vanishing with the
  // attempt (FR-MOD-02.3.3 · FR-MOD-02.3.6). Retry goes back through the same
  // mutation the composer uses — same optimistic bubble, same idempotency key,
  // so the server treats it as a replay of one message and not a second one.
  const failedSends = useFailedSends(onTickets ? null : selectedId);
  const retrySend = useSendMessage(selectedId);
  const editMessage = useEditMessage(selectedId);

  // Read receipt (FR-MOD-02.2.2): only while the transcript pane is actually on
  // screen — the Tickets tab leaves `selectedId`/`transcript` fetching in the
  // background, and that must not silently mark unseen messages as seen.
  const seenChatId = onTickets ? null : selectedId;
  // The *newest* loaded event, which walking back through history cannot move:
  // the pages arrive at the front of this list, so `at(-1)` stays the latest
  // message however far back the agent reads (FR-MOD-02.2.2).
  const lastVisibleEventAt = onTickets ? null : (transcript.events.at(-1)?.created_at ?? null);
  useMarkSeen(seenChatId, lastVisibleEventAt);
  // Opening a chat ends its repeating alert sound (IN-10) — at once while the
  // agent is looking, or the moment they come back to this tab.
  useEffect(() => {
    setViewedChat(seenChatId);
    return () => setViewedChat(null);
  }, [seenChatId]);

  const agent = useAuth((s) => s.agent);
  const setRoutingStatus = useSetRoutingStatus();

  // Whether the right-hand Details panel is shown or collapsed to give the
  // transcript the full width. The choice is remembered across reloads.
  const rightPanel = useRightPanel();
  // Wide, the remembered choice; narrower, this width's own (above).
  const panelOpen = layout === 'wide' ? !rightPanel.expanded : panelOpenHere;
  const setPanelOpen = (open: boolean): void => {
    if (layout === 'wide') rightPanel.setExpanded(!open);
    else setPanelOpenHere(open);
  };
  // A view picked from the sliding menu closes it: the list it chose is the point.
  useEffect(() => setViewsOpen(false), [selection, activeChannel, queueTeam]);

  // The "Views" group (FR-MOD-02.1.4): channel views and custom saved views.
  // Channel state is owner/admin-only, so an ordinary agent never fires the
  // request — their Views group is just their own saved views.
  //
  // The public pilot has no adapter channel to list or promote (tm 257.3): the
  // flag shuts the request and the whole channel block with it — the promo
  // would otherwise offer Messenger/WhatsApp/SMS, and a failed query is not
  // "pending", so it would show on an error too.
  const { pilot_mode: pilotMode } = useDeployment();
  const canChannels = canReadChannels(agent?.scopes ?? []) && !pilotMode;
  const channels = useConnectedChannels(canChannels);
  const channelItems = channels.data?.items ?? [];
  const savedViews = useSavedViews();

  // Applying a saved view sets its base view and real-time tab in one click.
  const applySavedView = (saved: SavedView): void => {
    selectChatView(saved.base);
    setTrafficTab(saved.traffic);
  };

  // Which pane fills the right panel: the persisted Details context, or
  // Copilot (FR-MOD-12.1). The choice persists like Expand does (`panelTab.ts`
  // mirrors `rightPanel.ts`), so the PRD's "geçiş persist" holds across a
  // reload *and* across switching between open chats. The one case that still
  // forces Details is losing the open chat entirely (closed/deselected, not
  // "hasn't loaded yet") — Copilot has nothing to assist with no conversation,
  // and without this a stale "copilot" would otherwise sit unreachable behind
  // the next chat that gets auto-selected.
  const panelTab = usePanelTab();
  const hadOpenChatRef = useRef(false);
  useEffect(() => {
    if (selectedId) {
      hadOpenChatRef.current = true;
    } else if (hadOpenChatRef.current) {
      hadOpenChatRef.current = false;
      panelTab.showDetails();
    }
  }, [selectedId]);

  const chats = list.items;
  // "The first page has landed" — the guard `list.data` used to be. Not
  // `isPending`, which is also false once the list has *failed*: a load error
  // must not read as an empty inbox and drop the open conversation.
  const chatsLoaded = list.pages.length > 0;

  // The real-time tabs segment the loaded list, so the counts move with the
  // same data the rows render from. Selection stays validated against the full
  // list below — switching tabs filters what is shown without dropping the
  // open conversation, which would yank the transcript out from under the agent.
  const trafficCounts = useMemo(() => trafficTabCounts(chats), [chats]);
  const visibleChats = useMemo(() => filterByTrafficTab(chats, trafficTab), [chats, trafficTab]);

  // Alt+↓ / Alt+↑ (IN-08): the next and previous chat of the list on screen, the
  // cursor landing in its composer. The Tickets grid and an archive search are
  // other lists; the keys are left to the browser there.
  const stepChat = (step: 1 | -1): void => {
    const next = adjacentChatId(
      visibleChats.map((item) => item.id),
      selectedId,
      step,
    );
    if (next === null) return;
    if (next !== selectedId) setSelectedId(next);
    focusComposerOf(next);
  };
  const walkable = !onTickets && !searchActive;
  useShortcut('inbox.next-chat', walkable ? () => stepChat(1) : null);
  useShortcut('inbox.prev-chat', walkable ? () => stepChat(-1) : null);
  // The Copilot drawer (IN-09) sits beside whichever conversation is open here:
  // its questions carry the chat, and its summary / draft act on it. The key
  // that opens the drawer is the shell's; this page only says which chat it is
  // beside, and takes the claim back when the page goes.
  const drawerChatId = selectedId && !onTickets && chat.data ? selectedId : null;
  const drawerCanDraft = chat.data?.active ?? false;
  const setDrawerChat = useCopilotDrawerStore((s) => s.setChat);
  useEffect(() => {
    setDrawerChat(drawerChatId ? { id: drawerChatId, canDraft: drawerCanDraft } : null);
  }, [drawerChatId, drawerCanDraft, setDrawerChat]);
  useEffect(() => () => setDrawerChat(null), [setDrawerChat]);
  // The row a key press moved to has to be on screen.
  useEffect(() => {
    document
      .querySelector('button[data-chat-row][aria-current="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  // Keep a selection valid as the list changes underneath — a chat can be
  // transferred away while it is open. Gated on the first page having landed so
  // a deep-linked chat is not reset against the empty array that precedes it.
  //
  // A chat that is real but sits on a page nobody has scrolled to yet would
  // look "gone" here, so the reset waits until the list has stopped growing:
  // while another page is still coming, absence proves nothing.
  useEffect(() => {
    // A search shows other rows than `chats`: its hits may be open, or older
    // than what is loaded, and none of that makes the open chat "gone".
    if (onTickets || !chatsLoaded || searchActive) return;
    if (!selectedId) {
      if (chats.length > 0) setSelectedId(chats[0]!.id);
    } else if (!list.hasNext && !chats.some((c) => c.id === selectedId)) {
      setSelectedId(chats[0]?.id ?? null);
    }
  }, [chats, selectedId, onTickets, chatsLoaded, list.hasNext, searchActive]);

  // A hand-off (IN-04) says what it came to. One that took the chat out of the
  // agent's sight moves the console on — the list is already re-read without
  // it (`useChatAction.transfer`), so the next chat is picked from that list
  // and the one handed off is never read again, which would be a 404.
  const onTransferred = ({ notice, left }: { notice: TransferNotice; left: boolean }): void => {
    setTransferNotice(notice);
    if (left) {
      setSelectedId(null);
      setPhonePane('list');
    }
  };

  const ticketItems = tickets.items;
  const ticketsLoaded = tickets.pages.length > 0;

  // The rows ticked for a bulk action (FR-13-EK.3 · FR-MOD-02.7.1). Ids rather
  // than "everything matching the view": the grid is keyset-paged over a
  // collection that moves while it is read, so only what the agent actually saw
  // may be written. Component state, not the URL — a selection is a gesture in
  // progress, not shareable grid state the way `?ticket_sort` is.
  const [ticketSelection, setTicketSelection] = useState<ReadonlySet<string>>(new Set());
  const bulkUpdate = useBulkUpdateTickets();
  // Only fetched once there is a selection to act on, so the Tickets grid does
  // not pull the licence's agent list just by being opened.
  const bulkAgents = useAgents(onTickets && ticketSelection.size > 0);

  // A ticket that leaves the loaded list — solved into another view, the view
  // switched, a fresh page chain after a re-sort — leaves the selection with it.
  // Without this the bar would go on counting rows that are not on screen and
  // Apply would name ids the agent can no longer see.
  useEffect(() => {
    setTicketSelection((current) =>
      pruneTicketSelection(
        current,
        ticketItems.map((ticket) => ticket.id),
      ),
    );
  }, [ticketItems]);

  // Opening a record and leaving the Tickets group both end the gesture: the
  // bar is not on screen in either case, and a selection that survived out of
  // sight would apply to rows the agent stopped looking at long ago.
  useEffect(() => {
    if (!onTickets || selectedTicketId) setTicketSelection(new Set());
  }, [onTickets, selectedTicketId]);

  // Grid-first: nothing is auto-selected, so opening the Tickets group lands on
  // the grid rather than jumping into a record. A selection that drops out of
  // the loaded list (solved into another view, merged away) falls back to the
  // grid — gated on `!tickets.hasNext` the same way the chat list is above: a
  // ticket that is real but sits on a page nobody has scrolled to yet would
  // otherwise look gone while more pages are still coming.
  useEffect(() => {
    if (!onTickets || !ticketsLoaded) return;
    if (
      selectedTicketId &&
      !tickets.hasNext &&
      !ticketItems.some((t) => t.id === selectedTicketId)
    ) {
      setSelectedTicketId(null);
    }
  }, [ticketItems, selectedTicketId, onTickets, ticketsLoaded, tickets.hasNext]);

  return (
    // Every width has its own layout (GV-04 · tm 385, see `layout` above): the
    // panes no longer keep their desktop width and scroll sideways under 1024 px.
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Take tour (FR-MOD-01.4, 02.2.3): above both the ticket grid and the
          chat panes, since it is a whole-module offer, not a chat-view one. */}
      <TakeTourBanner />
      <AiConfigPublishedBand />
      {/* Below 1024 px the module's name and the way to its views, over the panes.
          A phone reading a conversation gives this row to the transcript. */}
      {narrowLayout && !(phone && phonePane === 'thread') && (
        <div className="flex h-topbar shrink-0 items-center gap-2 border-b border-border bg-surface px-2">
          <button
            type="button"
            onClick={() => setViewsOpen(true)}
            aria-expanded={viewsOpen}
            aria-controls={VIEWS_NAV_ID}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium text-content-secondary hover:bg-surface-2"
          >
            <Icon name="menu" />
            {t('inbox.rail.open')}
          </button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{t('inbox.rail.title')}</h1>
          <ConnectionBadge status={rtmStatus} />
        </div>
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1">
        {/* Below 1024 px the menu lies over the list; a tap beside it closes it. */}
        {narrowLayout && viewsOpen && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('inbox.rail.close')}
            onClick={() => setViewsOpen(false)}
            className="absolute inset-0 z-30 bg-black/40"
          />
        )}
        {/* Views */}
        <nav
          id={VIEWS_NAV_ID}
          aria-label={t('inbox.rail.ariaLabel')}
          onKeyDown={(event) => {
            if (narrowLayout && event.key === 'Escape') setViewsOpen(false);
          }}
          className={`flex w-sidebar shrink-0 flex-col overflow-y-auto border-r border-border bg-surface ${
            narrowLayout
              ? viewsOpen
                ? 'absolute inset-y-0 left-0 z-40 max-w-[85%] shadow-lg'
                : 'hidden'
              : ''
          }`}
        >
          <header className="flex h-topbar items-center justify-between px-4">
            {narrowLayout ? (
              <>
                <h2 className="text-lg font-semibold">{t('inbox.rail.ariaLabel')}</h2>
                <button
                  type="button"
                  onClick={() => setViewsOpen(false)}
                  aria-label={t('inbox.rail.close')}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-content-tertiary hover:bg-surface-2 hover:text-content"
                >
                  <Icon name="close" size={18} />
                </button>
              </>
            ) : (
              <>
                <h1 className="text-lg font-semibold">{t('inbox.rail.title')}</h1>
                <ConnectionBadge status={rtmStatus} />
              </>
            )}
          </header>

          <ul className="flex flex-col gap-0.5 px-2">
            {chatViews.map((item) => (
              <li key={item.id}>
                <ViewButton
                  label={t(VIEW_LABEL_KEY[item.id])}
                  icon={item.icon}
                  active={selection.kind === 'chat' && selection.view === item.id}
                  count={counts[item.id]}
                  onClick={() => selectChatView(item.id)}
                />
              </li>
            ))}
          </ul>

          <h2 className="px-4 pb-1 pt-4 text-2xs font-medium uppercase tracking-wide text-content-tertiary">
            {t('inbox.rail.aiHeading')}
          </h2>
          <ul className="flex flex-col gap-0.5 px-2">
            {AI_VIEWS.map((item) => (
              <li key={item.id}>
                <ViewButton
                  label={t(VIEW_LABEL_KEY[item.id])}
                  icon={item.icon}
                  active={selection.kind === 'chat' && selection.view === item.id}
                  count={counts[item.id]}
                  onClick={() => selectChatView(item.id)}
                />
              </li>
            ))}
          </ul>

          <h2 className="px-4 pb-1 pt-4 text-2xs font-medium uppercase tracking-wide text-content-tertiary">
            {t('inbox.rail.ticketsHeading')}
          </h2>
          <ul className="flex flex-col gap-0.5 px-2">
            {TICKET_VIEWS.map((item) => (
              <li key={item.id}>
                <ViewButton
                  label={t(TICKET_VIEW_LABEL_KEY[item.id])}
                  icon={item.icon}
                  active={selection.kind === 'ticket' && ticketView === item.id}
                  onClick={() => selectTicketView(item.id)}
                />
              </li>
            ))}
            {/* "More" (FR-MOD-02.1.3): the PRD's fourth item — a doorway into the
              grid, not a fifth filter. Every button above already opens the same
              sortable grid directly (no separate compact preview to expand from),
              so this never carries `active`; it lands where rapor-1's own
              `grid/{all|unassigned|my-open}` route defaults to with no prior
              context — the `all` filter. `solved` stays: it is a working filter
              today, and taking it from agents costs more than this addition. */}
            <li>
              <ViewButton
                label={t('inbox.rail.ticketView.more')}
                icon="more"
                active={false}
                onClick={() => selectTicketView('all')}
              />
            </li>
          </ul>

          {/* Views (FR-MOD-02.1.4): channel views — or a promo when no channel is
            connected — plus the agent's own saved filters. */}
          <ViewsGroup
            canReadChannels={canChannels}
            channels={channelItems}
            channelsResolved={!channels.isPending}
            activeChannel={activeChannel}
            onSelectChannel={selectChannel}
            savedViews={savedViews.views}
            onSelectSaved={applySavedView}
            onAddSavedView={(name) => savedViews.add({ name, base: view, traffic: trafficTab })}
            onRemoveSavedView={savedViews.remove}
          />

          <div className="mt-auto border-t border-border p-3">
            {/* `htmlFor` matters here: without it this is an unnamed combobox,
              and the control that decides whether an agent receives work is the
              last one that should be unlabelled (NFR-A11Y5). */}
            <label
              htmlFor="routing-status"
              className="mb-1.5 block text-2xs font-medium uppercase tracking-wide text-content-tertiary"
            >
              {t('inbox.rail.availability')}
            </label>
            <select
              id="routing-status"
              value={agent?.routing_status ?? 'offline'}
              onChange={(event) => void setRoutingStatus(event.target.value as 'accepting_chats')}
              className="w-full rounded-md border border-border bg-inset px-2 py-1.5 text-sm"
            >
              <option value="accepting_chats">{t('inbox.rail.routing.accepting')}</option>
              <option value="not_accepting_chats">{t('inbox.rail.routing.notAccepting')}</option>
              <option value="offline">{t('inbox.rail.routing.offline')}</option>
            </select>
          </div>
        </nav>

        {onTickets ? (
          /* Tickets (FR-MOD-02.7): a full-width sortable grid, or the ticket
           record once a row is opened. The grid spans the list + transcript
           columns — tickets are compared across columns, not scanned in a
           narrow rail, and the row is the link to the conversation behind it. */
          selectedTicketId ? (
            <TicketDetailPane
              ticketId={selectedTicketId}
              candidates={ticketItems}
              onBack={() => setSelectedTicketId(null)}
            />
          ) : (
            <div className="flex min-w-0 flex-1 flex-col bg-canvas">
              <header className="flex h-topbar shrink-0 items-center justify-between border-b border-border bg-surface px-4">
                <h2 className="text-sm font-semibold">{t(TICKET_VIEW_LABEL_KEY[ticketView])}</h2>
                {/* The view's size, from the server's `total` — not the number of
                    rows this browser has chained so far (D3 · FR-MOD-02.1.2).
                    Falls back to the loaded count only before the first page
                    lands, when there is no server number to show yet. Hidden on
                    a load error (FR-MOD-02.1.3): a "0" beside "unavailable"
                    would read as a contradiction, not a size. */}
                {!tickets.isError && (
                  <span className="tabular text-2xs text-content-tertiary">
                    {tickets.total ?? ticketItems.length}
                  </span>
                )}
              </header>
              {/* Bulk actions (FR-13-EK.3 · FR-MOD-02.7.1): renders nothing
                  until something is ticked, so the grid keeps its full height
                  for the common case of reading a queue rather than sweeping
                  it. */}
              <TicketBulkBar
                selectedCount={ticketSelection.size}
                loadedCount={ticketItems.length}
                agents={bulkAgents.data?.items ?? []}
                pending={bulkUpdate.isPending}
                error={bulkUpdate.error}
                result={bulkUpdate.data ?? null}
                onApply={(action) => {
                  bulkUpdate.mutate({
                    ticketIds: selectedTicketIds(ticketItems, ticketSelection),
                    patch: action,
                  });
                }}
                // Dismisses the receipt as well as the ticks: the bar survives
                // an emptied selection precisely so a report can be read, so
                // something has to be able to put it away.
                onClear={() => {
                  bulkUpdate.reset();
                  setTicketSelection(new Set());
                }}
              />
              <div className="min-h-0 flex-1 overflow-hidden p-4">
                <TicketGrid
                  tickets={ticketItems}
                  loading={tickets.isPending}
                  error={tickets.isError}
                  sort={ticketSort}
                  onSort={changeTicketSort}
                  onOpen={setSelectedTicketId}
                  selectedId={selectedTicketId}
                  onEndReached={tickets.fetchNext}
                  selection={ticketSelection}
                  // Every change to the selection drops the last report: a
                  // summary that outlived the rows it counted would be read as
                  // the answer to whatever is ticked now.
                  onToggleOne={(id) => {
                    bulkUpdate.reset();
                    setTicketSelection((current) => toggleTicketSelection(current, id));
                  }}
                  onToggleAll={() => {
                    bulkUpdate.reset();
                    setTicketSelection((current) =>
                      toggleAllTickets(
                        current,
                        ticketItems.map((ticket) => ticket.id),
                      ),
                    );
                  }}
                />
              </div>
            </div>
          )
        ) : (
          <>
            {/* Conversation list */}
            <section
              aria-label={t('inbox.list.ariaLabel')}
              className={`flex shrink-0 flex-col border-r border-border bg-surface ${
                phone
                  ? phonePane === 'list'
                    ? 'w-full border-r-0'
                    : 'hidden'
                  : layout === 'tablet'
                    ? 'w-72'
                    : 'w-list'
              }`}
            >
              <header className="flex h-topbar items-center justify-between gap-2 border-b border-border px-4">
                <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
                  {t(VIEW_LABEL_KEY[view])}
                </h2>
                {/* Sort control (FR-MOD-02.2.1): the server's own `sort` param
                    (`chat-sort.ts`), not a client-side re-order — see there for
                    why that has to be true for a list that keeps paging. */}
                {!searchActive && (
                  <select
                    aria-label={t('inbox.list.sort.ariaLabel')}
                    value={chatSort}
                    onChange={(event) => changeChatSort(event.target.value as ChatSort)}
                    className="shrink-0 rounded-md border border-border bg-inset px-1.5 py-1 text-2xs text-content-secondary"
                  >
                    <option value="newest">{t('inbox.list.sort.newest')}</option>
                    <option value="oldest">{t('inbox.list.sort.oldest')}</option>
                  </select>
                )}
                {/* Priority filter (AI-12): the server's `priority` param. */}
                {view !== 'archived' && (
                  <select
                    aria-label={t('inbox.list.priorityFilter.ariaLabel')}
                    value={priorityFilter ?? ''}
                    onChange={(event) =>
                      changeChatPriority((event.target.value || null) as ChatPriorityFilter | null)
                    }
                    className="shrink-0 rounded-md border border-border bg-inset px-1.5 py-1 text-2xs text-content-secondary"
                  >
                    <option value="">{t('inbox.list.priorityFilter.all')}</option>
                    {CHAT_PRIORITY_FILTERS.map((priority) => (
                      <option key={priority} value={priority}>
                        {t(`inbox.priority.${priority}`)}
                      </option>
                    ))}
                  </select>
                )}
                {!searchActive && (
                  <span className="tabular shrink-0 text-2xs text-content-tertiary">
                    {list.isError ? <CountUnavailable /> : visibleChats.length}
                  </span>
                )}
              </header>

              {/* Message text search (ID-07 · tm 333.4): always on show in the
                  Archive, where the conversations worth searching for end up. */}
              {view === 'archived' && (
                <ArchiveSearchBar
                  active={archiveSearch}
                  onSearch={setArchiveSearch}
                  onClear={() => setArchiveSearch(null)}
                  lookup
                />
              )}

              {/* The Queued view split by team (AU-01): each team's own queue. */}
              {view === 'queued' && (
                <QueueTeamTabs
                  selected={queueTeam}
                  onSelect={setQueueTeam}
                  channel={activeChannel}
                  total={counts.queued}
                  renderCount={(count) => (count === null ? <CountUnavailable /> : (count ?? ''))}
                />
              )}

              {searchActive ? (
                <ArchiveSearchResults
                  search={search}
                  selectedId={selectedId}
                  onOpen={(hit) => openFound(hit, false)}
                  onGoToMessage={(hit) => openFound(hit, true)}
                  lookup={lookup}
                  textSearched={textSearchRequest(archiveSearch) !== null}
                />
              ) : (
                <>
                  {/* Real-time tabs (FR-MOD-03.1.1): a live segmentation of the chat list. */}
                  <div
                    role="tablist"
                    aria-label={t('inbox.list.trafficAriaLabel')}
                    className="flex gap-1 border-b border-border px-2 py-1.5"
                  >
                    {TRAFFIC_TABS.map((tab) => {
                      const active = trafficTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setTrafficTab(tab.id)}
                          className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${
                            active
                              ? 'bg-brand-100 font-medium text-brand-700 dark:bg-brand-950 dark:text-content'
                              : 'text-content-secondary hover:bg-surface-2'
                          }`}
                        >
                          <span>{t(TRAFFIC_TAB_LABEL_KEY[tab.id])}</span>
                          <span
                            aria-hidden="true"
                            className={`tabular rounded-sm px-1 text-2xs ${
                              active
                                ? 'bg-brand-200 dark:bg-brand-900'
                                : 'bg-inset text-content-tertiary'
                            }`}
                          >
                            {list.isError ? <CountUnavailable /> : trafficCounts[tab.id]}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className="flex-1 overflow-y-auto"
                    role="tabpanel"
                    // Reaching the end of what is loaded asks for the next page
                    // (NFR-P5). `fetchNext` is a no-op once the list has ended, so
                    // the last screenful can keep firing this harmlessly.
                    onScroll={(event) => {
                      const el = event.currentTarget;
                      if (el.scrollHeight - el.scrollTop - el.clientHeight < END_OF_LIST_PX) {
                        list.fetchNext();
                      }
                    }}
                  >
                    {/* A failed read is not an empty inbox (tm 259.5): the alert
                    takes the empty state's place when nothing ever loaded, and
                    sits above the rows when a later page or refresh failed. */}
                    {list.isError && (
                      <LoadError
                        title={t('inbox.list.error.title')}
                        error={list.error}
                        retryLabel={t('inbox.list.error.retry')}
                        onRetry={list.refetch}
                      />
                    )}
                    {list.isPending ? (
                      <ListSkeleton />
                    ) : list.isError && !chatsLoaded ? null : visibleChats.length === 0 ? (
                      <EmptyState
                        title={
                          chats.length > 0 && trafficTab !== 'all'
                            ? t('inbox.list.empty.tabTitle')
                            : t('inbox.list.empty.title')
                        }
                        description={
                          chats.length > 0 && trafficTab !== 'all'
                            ? t('inbox.list.empty.tabDescription')
                            : // A channel view that is empty is empty for a reason
                              // the view's own copy cannot state: "new conversations
                              // land here" is true of the inbox and misleading of a
                              // channel nobody has written in on. It is checked
                              // ahead of the per-view text because the channel is
                              // the narrower statement of the two.
                              activeChannel
                              ? t('inbox.list.empty.channel')
                              : view === 'archived'
                                ? t('inbox.list.empty.archived')
                                : view === 'supervised'
                                  ? t('inbox.list.empty.supervised')
                                  : view === 'team'
                                    ? t('inbox.list.empty.team')
                                    : view === 'ai'
                                      ? t('inbox.list.empty.ai')
                                      : view === 'ai_solved'
                                        ? t('inbox.list.empty.aiSolved')
                                        : t('inbox.list.empty.description')
                        }
                        // A workspace nobody can write in to yet (NY-11 · tm 473):
                        // the empty list names the step that fills it. Drawn only
                        // while no website has the widget, so a quiet hour in a
                        // live workspace is not answered with a setup step.
                        action={
                          chats.length === 0 && !activeChannel ? <InstallWidgetAction /> : undefined
                        }
                      />
                    ) : (
                      <ul>
                        {visibleChats.map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              data-chat-row=""
                              onClick={() => openChat(item.id)}
                              aria-current={selectedId === item.id ? 'true' : undefined}
                              className={`flex w-full flex-col gap-1 border-b border-border px-4 py-3 text-left transition-colors ${
                                selectedId === item.id
                                  ? 'bg-brand-100 dark:bg-brand-950'
                                  : 'hover:bg-surface-2'
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                {/* A quiet connection set aside by the sweep (WG-03):
                              dimmed by its colour, not by opacity, so the text keeps
                              its contrast, and named, so the dimming is not the
                              only signal. */}
                                <span
                                  className={`flex-1 truncate text-sm font-medium ${
                                    item.inactive ? 'text-content-secondary' : ''
                                  }`}
                                >
                                  {item.customer_name ?? t('inbox.list.item.visitorFallback')}
                                </span>
                                {item.inactive && (
                                  <span className="shrink-0 rounded-sm border border-border px-1.5 py-0.5 text-2xs text-content-secondary">
                                    {t('inbox.list.item.inactive')}
                                  </span>
                                )}
                                {/* How pressing it is (ADR-08a): an urgent chat is
                              first in its team's queue, and should say why. */}
                                {(item.priority === 'urgent' || item.priority === 'high') && (
                                  <span
                                    className={`shrink-0 rounded-sm bg-inset px-1.5 py-0.5 text-2xs font-medium ${
                                      item.priority === 'urgent' ? 'text-danger' : 'text-warning'
                                    }`}
                                  >
                                    {t(`inbox.priority.${item.priority}`)}
                                  </span>
                                )}
                                {item.queue_position !== null && (
                                  <span className="rounded-sm bg-inset px-1.5 py-0.5 text-2xs text-warning">
                                    {t('inbox.list.item.queuePosition', {
                                      position: item.queue_position,
                                    })}
                                  </span>
                                )}
                                {/* How long the player has waited (IN-03): the server's
                              column, the queue entry for a queued row. */}
                                {item.active &&
                                  (item.queue_position !== null && item.queued_at ? (
                                    <WaitingTimer
                                      since={item.queued_at}
                                      queued
                                      thresholds={thresholds}
                                    />
                                  ) : item.waiting_since ? (
                                    <WaitingTimer
                                      since={item.waiting_since}
                                      queued={false}
                                      thresholds={thresholds}
                                    />
                                  ) : null)}
                                {/* The member's connections today (ID-02 · tm 286.4);
                              one is every chat, so only a return is marked. */}
                                {(item.connection_count ?? 0) > 1 && (
                                  <span className="tabular shrink-0 rounded-sm bg-inset px-1.5 py-0.5 text-2xs text-content-secondary">
                                    {t('inbox.list.item.connections', {
                                      count: item.connection_count ?? 0,
                                    })}
                                  </span>
                                )}
                                {item.unread_count > 0 && (
                                  <span
                                    role="img"
                                    aria-label={t('inbox.list.item.unreadAria', {
                                      count: item.unread_count,
                                    })}
                                    className="h-2 w-2 rounded-full bg-brand-500"
                                  />
                                )}
                              </span>
                              <span className="truncate text-xs text-content-secondary">
                                {(item.last_event ? eventText(item.last_event, t) : null) ??
                                  t('inbox.list.item.noMessages')}
                              </span>
                              {item.tags.length > 0 && (
                                <span className="flex flex-wrap gap-1">
                                  {item.tags.map((tag) => (
                                    <span
                                      key={tag}
                                      className="rounded-sm bg-inset px-1.5 py-0.5 text-2xs text-content-tertiary"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </button>
                            {view === 'queued' &&
                              item.active &&
                              item.queue_group_id != null &&
                              claimableTeams.has(item.queue_group_id) && (
                                <ClaimRowAction
                                  chatId={item.id}
                                  customerName={
                                    item.customer_name ?? t('inbox.list.item.visitorFallback')
                                  }
                                  onOpen={openChat}
                                />
                              )}
                            {view === 'team' && (
                              <TeamRowActions
                                chatId={item.id}
                                customerName={
                                  item.customer_name ?? t('inbox.list.item.visitorFallback')
                                }
                                assigneeId={item.assignee_id}
                                canTakeover={item.active && canTakeOverTeamRow}
                                onOpen={openChat}
                              />
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {/* Scrolling is the normal way to reach the next page; this is
                    the same offer for a keyboard, and the only way out when a
                    real-time tab filters the loaded page down to nothing. */}
                    {!list.isPending && list.hasNext && (
                      <div className="flex justify-center border-t border-border p-3">
                        <button
                          type="button"
                          onClick={list.fetchNext}
                          disabled={list.isFetchingNext}
                          className="rounded-md border border-border bg-inset px-3 py-1.5 text-sm font-medium text-content-secondary transition-colors hover:text-content disabled:opacity-60"
                        >
                          {list.isFetchingNext ? t('inbox.list.loading') : t('inbox.list.loadMore')}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>

            {/* Transcript. On a phone it is not drawn behind the list: drawn hidden, it
                would pin itself to the newest line at no height and open at the top. */}
            {!(phone && phonePane === 'list') && (
              <div className="flex min-w-0 flex-1 flex-col bg-canvas">
                {transferNotice && (
                  <Banner
                    tone={transferNotice.tone}
                    role="status"
                    dismissible
                    dismissLabel={t('inbox.transfer.dismiss')}
                    onDismiss={() => setTransferNotice(null)}
                    className="m-2"
                  >
                    {t(transferNotice.key, transferNotice.params)}
                  </Banner>
                )}
                {selectedId && chat.data ? (
                  <>
                    <ThreadHeader
                      chatId={selectedId}
                      chat={chat.data}
                      threadId={chat.data.thread?.id ?? null}
                      customerName={chats.find((c) => c.id === selectedId)?.customer_name ?? null}
                      active={chat.data.active}
                      onOpenTicket={(ticketId) => {
                        setSelection({ kind: 'ticket' });
                        setSelectedTicketId(ticketId);
                        // A stale filter (e.g. `solved`) could hide the ticket
                        // just created once the agent backs out of its pane.
                        if (hasTicketViewParam(searchParams)) {
                          setSearchParams(clearTicketView(searchParams), { replace: true });
                        }
                      }}
                      // Copilot (FR-MOD-12.1): opens the assist panel for this chat,
                      // bringing the right panel back if it was collapsed.
                      onOpenCopilot={() => {
                        panelTab.showCopilot();
                        setPanelOpen(true);
                      }}
                      // When the panel is open it is collapsed from its own header
                      // (the transcript header is tight at this width); when it is
                      // hidden, this is the way back to it.
                      onShowDetails={panelOpen ? null : () => setPanelOpen(true)}
                      onTransferred={onTransferred}
                      {...(phone ? { onBack: () => setPhonePane('list') } : {})}
                    />

                    {/* An empty thread with a live reply box is how a failed read used
                      to look (tm 259.5); say it failed, and hold the composer. */}
                    {transcript.isError ? (
                      <ThreadLoadError
                        title={t('inbox.thread.transcriptError.title')}
                        error={transcript.error}
                        retryLabel={t('inbox.thread.transcriptError.retry')}
                        onRetry={transcript.refetch}
                      />
                    ) : (
                      <Transcript
                        chatId={selectedId}
                        events={transcript.events}
                        connections={connectionLabels}
                        focus={focus?.chatId === selectedId ? focus : undefined}
                        loading={transcript.isPending}
                        currentAgentId={agent?.account_id ?? null}
                        customerSeenUpTo={
                          chat.data.users.find((u) => u.user_type === 'customer')?.seen_up_to ??
                          null
                        }
                        hasOlder={transcript.hasOlder}
                        isLoadingOlder={transcript.isLoadingOlder}
                        onLoadOlder={transcript.loadOlder}
                        failedSends={failedSends}
                        onRetry={(entry) => retrySend.mutate(entry.input)}
                        canSuggest
                        {...(chat.data.active
                          ? {
                              onEdit: (eventId: string, text: string) =>
                                editMessage.mutateAsync({ eventId, text }),
                            }
                          : {})}
                      />
                    )}

                    <TypingIndicator
                      chatId={selectedId}
                      customerName={chats.find((c) => c.id === selectedId)?.customer_name ?? null}
                      compact={phone}
                    />
                    <ConflictBanner chatId={selectedId} />

                    <ReplyArea
                      chatId={selectedId}
                      chat={chat.data}
                      transcriptFailed={transcript.isError}
                    />
                  </>
                ) : selectedId && chat.isError ? (
                  <ThreadLoadError
                    title={t('inbox.thread.error.title')}
                    error={chat.error}
                    retryLabel={t('inbox.thread.error.retry')}
                    onRetry={() => void chat.refetch()}
                  />
                ) : (
                  <EmptyState
                    title={t('inbox.thread.empty.title')}
                    description={t('inbox.thread.empty.description')}
                  />
                )}
              </div>
            )}

            {/* Right panel — Details or Copilot. Hidden in Expand mode so the
              transcript takes the full width (FR-MOD-01.3 / 12.1). Below 1024 px
              there is no room beside the transcript: a sheet from below (GV-04). */}
            {selectedId && chat.data && panelOpen && (
              <RightPanelFrame
                sheet={narrowLayout}
                label={
                  panelTab.tab === 'copilot'
                    ? t('inbox.copilot.panelLabel')
                    : t('inbox.details.panelLabel')
                }
                onClose={() => setPanelOpen(false)}
              >
                {panelTab.tab === 'copilot' ? (
                  <CopilotPanel
                    chatId={selectedId}
                    canDraft={chat.data.active}
                    onShowDetails={panelTab.showDetails}
                    onCollapse={() => setPanelOpen(false)}
                  />
                ) : (
                  <DetailsPanel
                    chat={chat.data}
                    chatId={selectedId}
                    onCollapse={() => setPanelOpen(false)}
                    // Where a Reopen landed when it was another chat (ID-02-S6) —
                    // opened under "All", as a deep link is, so the selection
                    // check finds it whichever view the agent reopened from.
                    onOpenChat={(id) => {
                      setSelection({ kind: 'chat', view: 'all' });
                      openChat(id);
                      if (narrowLayout) setPanelOpen(false);
                    }}
                    onOpenTimeline={() => navigate(timelineAddress(selectedId))}
                    onTransferred={onTransferred}
                  />
                )}
              </RightPanelFrame>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The Views menu's id, for the button that opens it below 1024 px. */
const VIEWS_NAV_ID = 'inbox-views';

/**
 * Where Details / Copilot sit: beside the transcript on a desktop, or a sheet
 * from below the desktop layout (GV-04 · tm 385) — the same panel either way,
 * stretched to the sheet's width.
 */
function RightPanelFrame({
  sheet,
  label,
  onClose,
  children,
}: {
  sheet: boolean;
  label: string;
  onClose: () => void;
  children: ReactElement;
}): ReactElement {
  if (!sheet) return children;
  return (
    <Modal
      dock="bottom"
      label={label}
      onClose={onClose}
      className="[&>aside]:w-full [&>aside]:min-h-0 [&>aside]:flex-1 [&>aside]:border-l-0"
    >
      {children}
    </Modal>
  );
}

/** A counter whose read failed: a dash for the eye, a sentence for a screen reader. */
function CountUnavailable(): ReactElement {
  const t = useTranslate();
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t('inbox.list.countUnavailable')}</span>
    </>
  );
}

/**
 * A read that failed, said where its content would have been, with the way to
 * ask again. The sentence under the title is the error's own type resolved
 * through `common.errors.*` — offline, a 429 and a 500 should not all read the
 * same.
 */
function LoadError({
  title,
  error,
  retryLabel,
  onRetry,
  fill = false,
}: {
  title: string;
  error: unknown;
  retryLabel: string;
  onRetry: () => void;
  /** Takes the pane's remaining height, like the transcript it stands in for. */
  fill?: boolean;
}): ReactElement {
  const t = useTranslate();
  return (
    <div
      role="alert"
      className={`flex flex-col items-center justify-center gap-2 p-8 text-center ${
        fill ? 'flex-1' : ''
      }`}
    >
      <p className="text-base font-medium">{title}</p>
      <p className="max-w-xs text-sm text-content-secondary">{t(errorMessageKey(error))}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-md border border-border bg-inset px-3 py-1.5 text-sm font-medium text-content-secondary transition-colors hover:text-content"
      >
        {retryLabel}
      </button>
    </div>
  );
}

/**
 * A failed read inside the open conversation's pane. A 404 means the chat is
 * gone, which no retry brings back, so it gets its own sentence and no button;
 * anything else is unreachable-for-now and offers one (tm 259.5).
 */
function ThreadLoadError({
  title,
  error,
  retryLabel,
  onRetry,
}: {
  title: string;
  error: unknown;
  retryLabel: string;
  onRetry: () => void;
}): ReactElement {
  const t = useTranslate();
  if (!(error instanceof ApiClientError && error.status === 404)) {
    return <LoadError title={title} error={error} retryLabel={retryLabel} onRetry={onRetry} fill />;
  }
  return (
    <div
      role="alert"
      className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center"
    >
      <p className="text-base font-medium">{t('inbox.thread.gone.title')}</p>
      <p className="max-w-xs text-sm text-content-secondary">
        {t('inbox.thread.gone.description')}
      </p>
    </div>
  );
}

function ViewButton({
  label,
  icon,
  active,
  count,
  onClick,
}: {
  label: string;
  icon: IconName;
  active: boolean;
  /** `null` is a failed read: a dash, not a stale or zero figure. */
  count?: number | null;
  onClick: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors ${
        active
          ? 'bg-brand-100 font-medium text-brand-700 dark:bg-brand-950 dark:text-content'
          : 'text-content-secondary hover:bg-surface-2'
      }`}
    >
      <Icon name={icon} className="text-content-tertiary" />
      <span className="flex-1">{label}</span>
      {count !== undefined && (
        <span className="tabular text-2xs text-content-tertiary">
          {count === null ? <CountUnavailable /> : count}
        </span>
      )}
    </button>
  );
}

/**
 * The Views group (FR-MOD-02.1.4). Channel views sit up top — one per connected
 * channel, or a promo pointing at Settings when none is connected (the "no
 * channel → channel-promo" criterion) — and the agent's own saved views below.
 * The channel section only renders for owners/admins, who can read and connect
 * channels; an ordinary agent sees just their saved views.
 *
 * A channel row is a *filter*, not a link (tm 218). It used to be
 * `<Link to="/app/settings">`, which meant the group's own heading promised a
 * view and every row in it navigated away instead; the promo — the half of the
 * criterion that was already met — is still that link, and deliberately so:
 * with nothing connected there is nothing to filter to, and Settings → Channels
 * is exactly where the agent needs to go.
 */
function ViewsGroup({
  canReadChannels,
  channels,
  channelsResolved,
  activeChannel,
  onSelectChannel,
  savedViews,
  onSelectSaved,
  onAddSavedView,
  onRemoveSavedView,
}: {
  canReadChannels: boolean;
  channels: ConnectedChannelLike[];
  channelsResolved: boolean;
  activeChannel: ChannelViewType | null;
  onSelectChannel: (channel: ChannelViewType | null) => void;
  savedViews: SavedView[];
  onSelectSaved: (view: SavedView) => void;
  onAddSavedView: (name: string) => SavedView | null;
  onRemoveSavedView: (id: string) => void;
}): ReactElement {
  const t = useTranslate();
  return (
    <>
      <h2 className="px-4 pb-1 pt-4 text-2xs font-medium uppercase tracking-wide text-content-tertiary">
        {t('inbox.rail.viewsHeading')}
      </h2>

      {/* Channel views. Gated on `channelsResolved` so the promo does not flash
          before the first `/channels` response settles. */}
      {canReadChannels &&
        channelsResolved &&
        (showChannelPromo(channels) ? (
          <div
            data-testid="channel-promo"
            className="mx-2 rounded-md border border-dashed border-border p-3"
          >
            <p className="text-2xs text-content-secondary">{t('inbox.rail.channelPromo.text')}</p>
            <Link
              to="/app/settings/channels"
              className="mt-1.5 inline-block text-2xs font-medium text-content-brand hover:underline"
            >
              {t('inbox.rail.channelPromo.cta')}
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5 px-2">
            {connectedChannelViews(channels).map((channel) => {
              const on = activeChannel === channel.type;
              return (
                <li key={channel.type}>
                  {/* A view, not a doorway to Settings (FR-MOD-02.1.4): the row
                    narrows the middle list to the conversations that arrived on
                    this channel, through the server's own `channel` filter.
                    `aria-pressed` rather than the rail's `aria-current`, because
                    this is a filter that composes with whichever view is
                    selected — pressing it does not move "the page" — and it is
                    a toggle: the same click that turned the channel on turns it
                    off, which is why no separate "clear" control is needed. */}
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => onSelectChannel(on ? null : channel.type)}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors ${
                      on
                        ? 'bg-brand-100 font-medium text-brand-700 dark:bg-brand-950 dark:text-content'
                        : 'text-content-secondary hover:bg-surface-2'
                    }`}
                  >
                    <Icon name={channel.icon} className="text-content-tertiary" />
                    <span className="flex-1">{channel.label}</span>
                    <StatusDot tone="success" label={t('inbox.rail.channelConnected')} />
                  </button>
                </li>
              );
            })}
          </ul>
        ))}

      {/* Custom saved views (FR-MOD-02.1.4): the agent's own named filters. */}
      {savedViews.length > 0 && (
        <ul className="flex flex-col gap-0.5 px-2 pt-0.5">
          {savedViews.map((saved) => (
            <li key={saved.id} className="group flex items-center">
              <button
                type="button"
                onClick={() => onSelectSaved(saved)}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm text-content-secondary transition-colors hover:bg-surface-2"
              >
                <Icon name="star" className="text-content-tertiary" />
                <span className="flex-1 truncate">{saved.name}</span>
              </button>
              <button
                type="button"
                onClick={() => onRemoveSavedView(saved.id)}
                aria-label={t('inbox.rail.savedView.remove', { name: saved.name })}
                className="shrink-0 rounded-md px-1.5 py-1 text-2xs text-content-tertiary opacity-0 transition-opacity hover:text-danger focus:opacity-100 group-hover:opacity-100"
              >
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <AddSavedView onAdd={onAddSavedView} />
    </>
  );
}

/**
 * The "Save current view" control: a plain button that reveals a name field.
 * Naming happens inline rather than in a modal — the saved filter is the
 * current one, so the only missing piece is what to call it. An empty name is
 * rejected by the store, so the input stays open until a real name is given.
 */
function AddSavedView({ onAdd }: { onAdd: (name: string) => SavedView | null }): ReactElement {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const t = useTranslate();

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (onAdd(name)) {
      setName('');
      setOpen(false);
    }
  };

  if (!open) {
    return (
      <div className="px-2 pb-1 pt-0.5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-2xs font-medium text-content-tertiary transition-colors hover:bg-surface-2"
        >
          <Icon name="add" />
          {t('inbox.rail.savedView.saveCurrent')}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5 px-2 pb-1 pt-0.5">
      <input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={SAVED_VIEW_NAME_MAX}
        placeholder={t('inbox.rail.savedView.namePlaceholder')}
        aria-label={t('inbox.rail.savedView.nameAriaLabel')}
        className="w-full rounded-md border border-border bg-inset px-2 py-1.5 text-sm"
      />
      <div className="flex gap-1.5">
        <button
          type="submit"
          disabled={name.trim().length === 0}
          className="rounded-md bg-brand-500 px-2.5 py-1 text-2xs font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-50"
        >
          {t('inbox.rail.savedView.submit')}
        </button>
        <button
          type="button"
          onClick={() => {
            setName('');
            setOpen(false);
          }}
          className="rounded-md border border-border px-2.5 py-1 text-2xs text-content-secondary transition-colors hover:bg-surface-2"
        >
          {t('inbox.rail.savedView.cancel')}
        </button>
      </div>
    </form>
  );
}

/**
 * Connection state, shown as text and glyph as well as colour — an agent needs
 * to know their inbox has gone stale, and colour alone fails both colour-blind
 * users and anyone glancing at a bright screen (design-brief §7).
 */
function ConnectionBadge({ status }: { status: string }): ReactElement {
  const t = useTranslate();
  const tone =
    status === 'live' ? 'success' : status === 'offline' ? 'danger' : ('warning' as const);
  const label =
    status === 'live'
      ? t('inbox.rail.connection.live')
      : status === 'offline'
        ? t('inbox.rail.connection.offline')
        : t('inbox.rail.connection.reconnecting');
  return <StatusDot tone={tone} label={label} />;
}
