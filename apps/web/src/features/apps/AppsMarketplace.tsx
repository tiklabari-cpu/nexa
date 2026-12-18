/**
 * Apps marketplace — FR-MOD-09.1 / 09.2.
 *
 * A grid of third-party integrations. How a card is connected depends on what it
 * says it wants (KK 09.2 "Her biri OAuth/API key"), and the two are genuinely
 * different dialogs rather than one with a different label:
 *
 *   - `provider: 'oauth'` — "Connect" opens a consent dialog listing the
 *     permissions the app asks for, and "Authorize" runs the (mock) handshake
 *     (start → callback), which is the whole of KK 09.1 "Kart → izin/OAuth
 *     akışı".
 *   - `provider: 'api_key'` — there is no consent screen to show, because
 *     nothing is being granted: the admin pastes a key the provider already
 *     issued them. So the dialog is a form, validated against the same bounds
 *     the endpoint enforces (`appApiKeyProblem`), and the key is posted to
 *     `/settings/apps/{id}/connect`.
 *
 * Either way the card flips to Connected. A connected card shows what it linked
 * — the granted account for OAuth, the masked key for an API key — and offers to
 * disconnect. What a connected app *does* — its data in a conversation — shows
 * up in the Details pane, not here.
 *
 * The list drives itself entirely from `/settings/apps`: the status is read, not
 * decided here, so a card can never claim to be connected when it is not.
 *
 * Live or demo (tm 263): every data card says which it is. A card this
 * deployment connects to its real provider (`live_available`) is "Live" — its
 * key is checked with the provider before it is saved, a refusal shows the
 * provider's own reason, and an install from before it went live reads
 * "Reconnect needed". Every other card is "Demo", and connects as it always did.
 *
 * The catalogue is 100+ cards (09.2 v2), so neither the grid nor the request may
 * be unbounded any more:
 *   - The cards are cut into fixed-height rows (`app-grid.ts`) and scrolled
 *     through the shared `VirtualList`, so only the rows inside the viewport plus
 *     an overscan are ever in the DOM (NFR-P4). The cards inside a row carry
 *     `role="listitem"`, one per app, and the row itself is presentational.
 *   - Pages are chained on `next_page_id`, accumulated into one list: reaching
 *     the last rendered row pulls the next page (the windowing already tells us
 *     the user scrolled that far), and a plain "Load more" button does the same
 *     thing for anyone not scrolling with a mouse (NFR-A11Y6).
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  APP_API_KEY_MAX_LENGTH,
  APP_API_KEY_MIN_LENGTH,
  APP_CATEGORIES,
  APP_COLLECTIONS,
  APP_PLACEMENTS,
  APP_PRICING_VALUES,
  appApiKeyProblem,
  appCredentialFields,
  appSubdomainProblem,
  findApp,
  type AppCategory,
  type AppCollection,
  type AppListItem,
  type AppListResponse,
  type AppOAuthStart,
  type AppPlacement,
  type AppPricing,
} from '@siyahtus/types';
import { Card, CardSkeleton, ErrorNotice, Page, Section } from '../../components/Page.js';
import { EmptyState } from '../../components/EmptyState.js';
import { StatusDot } from '../../components/StatusDot.js';
import { VirtualList } from '../../components/VirtualList.js';
import { Modal } from '../../components/ui/index.js';
import { useApiClient } from '../../lib/auth-store.js';
import { formatDateTime } from '../../lib/format.js';
import { FieldError, useForm } from '../../lib/form.js';
import { translateOr, useTranslate, type TFunction } from '../../lib/i18n.js';
import { chunkIntoRows, columnsForWidth } from './app-grid.js';
import { liveConnectErrorText } from './live-errors.js';
import { Icon } from '../../components/ui/Icon.js';

const APPS_KEY = ['settings', 'apps'] as const;

/** Where a channel-typed card sends you to set the channel up (09.2 cross-link). */
const CHANNELS_HREF = '/app/settings/channels';

/** The category chip's translation key, keyed by the catalogue's own category id. */
const CATEGORY_KEY: Record<AppListItem['category'], string> = {
  crm: 'apps.marketplace.category.crm',
  support: 'apps.marketplace.category.support',
  ecommerce: 'apps.marketplace.category.ecommerce',
  payments: 'apps.marketplace.category.payments',
  marketing: 'apps.marketplace.category.marketing',
  productivity: 'apps.marketplace.category.productivity',
  analytics: 'apps.marketplace.category.analytics',
  channels: 'apps.marketplace.category.channels',
};

/** "All" plus the catalogue's categories, in the fixed order the chip row shows them. */
type CategoryFilter = 'all' | AppCategory;
const CATEGORY_FILTERS: readonly CategoryFilter[] = ['all', ...APP_CATEGORIES];

/** The collection tab's translation key (FR-MOD-09.1: By Text/AI-Powered/New/Staff Picks). */
const COLLECTION_KEY: Record<AppCollection, string> = {
  by_text: 'apps.marketplace.collection.byText',
  ai_powered: 'apps.marketplace.collection.aiPowered',
  new: 'apps.marketplace.collection.new',
  staff_picks: 'apps.marketplace.collection.staffPicks',
};
type CollectionFilter = 'all' | AppCollection;
const COLLECTION_FILTERS: readonly CollectionFilter[] = ['all', ...APP_COLLECTIONS];

/** The pricing chip's translation key (FR-MOD-09.1's "ödeme filtresi"). */
const PRICING_KEY: Record<AppPricing, string> = {
  free: 'apps.marketplace.pricing.free',
  paid: 'apps.marketplace.pricing.paid',
};
type PricingFilter = 'all' | AppPricing;
const PRICING_FILTERS: readonly PricingFilter[] = ['all', ...APP_PRICING_VALUES];

/** The placement chip's translation key (FR-MOD-09.1's "yerleşim filtresi"). */
const PLACEMENT_KEY: Record<AppPlacement, string> = {
  details: 'apps.marketplace.placement.details',
  fullscreen: 'apps.marketplace.placement.fullscreen',
  messagebox: 'apps.marketplace.placement.messagebox',
};
type PlacementFilter = 'all' | AppPlacement;
const PLACEMENT_FILTERS: readonly PlacementFilter[] = ['all', ...APP_PLACEMENTS];

/** The skeleton grid, and the shape a row of real cards keeps. */
const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3';

/**
 * Cards per request. The contract caps `limit` at 100; 50 keeps the first paint
 * off the whole catalogue while making the chain short (103 cards → 3 pages).
 */
const PAGE_SIZE = 50;

/**
 * Fixed row height (px) — the virtualizer's one hard requirement, since the
 * spacers above and below the window are `rowHeight × rows`. It covers the card
 * (icon + name + status, category chip, clamped description, action) plus the
 * `gap-3` gutter the row reserves below itself.
 */
const ROW_HEIGHT = 188;

/** The list request for one page of the current filters. */
function buildListUrl(
  query: string,
  category: CategoryFilter,
  collection: CollectionFilter,
  pricing: PricingFilter,
  placement: PlacementFilter,
  pageId?: string,
): string {
  const params = new URLSearchParams();
  // url-pii-ok: API request, not the address bar; the server log masks the value
  if (query) params.set('query', query);
  if (category !== 'all') params.set('category', category);
  if (collection !== 'all') params.set('collection', collection);
  if (pricing !== 'all') params.set('pricing', pricing);
  if (placement !== 'all') params.set('placement', placement);
  params.set('limit', String(PAGE_SIZE));
  if (pageId) params.set('page_id', pageId);
  return `/settings/apps?${params.toString()}`;
}

/**
 * Measures the grid container and derives the column count from it — the same
 * `ResizeObserver`-or-nothing shape `VirtualList` uses to measure its viewport.
 * Before the first measurement (and where there is no layout engine at all) the
 * width reads 0 and `columnsForWidth` falls back to a single column.
 *
 * The measured box is the scroller's *outer* width, so a container sitting within
 * a scrollbar's width of a column boundary can fit one more column than
 * `auto-fill` would have: the cards then render a few px under their 260px
 * minimum, which `minmax(0, 1fr)` absorbs.
 */
function useGridColumns(): { containerRef: RefObject<HTMLDivElement>; columns: number } {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = (): void => setWidth(el.clientWidth);
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { containerRef, columns: columnsForWidth(width) };
}

/**
 * One row of filter chips with a name you can see (UX audit D20). Four rows of
 * chips each starting with "All" gave no hint which dimension a chip filtered.
 * The visible noun is also the group's accessible name (`aria-labelledby`,
 * WCAG 2.5.3): what is read on screen is what a screen-reader or voice user
 * hears and can say, not a second, longer phrase.
 */
function FilterRow({ label, children }: { label: string; children: ReactNode }): ReactElement {
  const labelId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span
        id={labelId}
        className="w-24 shrink-0 text-2xs font-medium uppercase tracking-wide text-content-tertiary"
      >
        {label}
      </span>
      <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1">
        {children}
      </div>
    </div>
  );
}

export function AppsMarketplace(): ReactElement {
  const api = useApiClient();
  const t = useTranslate();

  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [collection, setCollection] = useState<CollectionFilter>('all');
  const [pricing, setPricing] = useState<PricingFilter>('all');
  const [placement, setPlacement] = useState<PlacementFilter>('all');

  // Debounced so typing a name does not fire a request per keystroke, each one
  // counting against the caller's rate limit (CustomersPage pattern).
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const hasActiveFilter =
    debounced !== '' ||
    category !== 'all' ||
    collection !== 'all' ||
    pricing !== 'all' ||
    placement !== 'all';

  const apps = useInfiniteQuery({
    // The filter state is part of the cache key — otherwise switching a filter
    // or typing a new search could show a stale, differently-filtered response.
    // It also resets the page chain: pages from one filter never accumulate
    // onto another.
    queryKey: [...APPS_KEY, debounced, category, collection, pricing, placement],
    queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
      api.get<AppListResponse>(
        buildListUrl(debounced, category, collection, pricing, placement, pageParam),
      ),
    initialPageParam: undefined as string | undefined,
    // Absent on the last page, which is what ends the chain.
    getNextPageParam: (lastPage) => lastPage.next_page_id,
  });

  const items = apps.data?.pages.flatMap((page) => page.items) ?? [];
  const { containerRef, columns } = useGridColumns();
  const rows = chunkIntoRows(items, columns);

  const loadMore = useCallback((): void => {
    if (!apps.hasNextPage || apps.isFetchingNextPage) return;
    void apps.fetchNextPage();
  }, [apps.hasNextPage, apps.isFetchingNextPage, apps.fetchNextPage]);

  return (
    <Section title={t('apps.marketplace.title')} description={t('apps.marketplace.description')}>
      <label className="flex items-center gap-2">
        <span className="sr-only">{t('apps.marketplace.searchLabel')}</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('apps.marketplace.searchPlaceholder')}
          className="w-64 rounded-md border border-border bg-inset px-3 py-1.5 text-sm outline-none placeholder:text-content-tertiary"
        />
      </label>

      <FilterRow label={t('apps.marketplace.filterLabel.category')}>
        {CATEGORY_FILTERS.map((filter) => {
          const active = category === filter;
          return (
            <button
              key={filter}
              type="button"
              aria-pressed={active}
              onClick={() => setCategory(filter)}
              className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                active
                  ? 'bg-brand-100 font-medium text-brand-700 dark:bg-brand-950 dark:text-content'
                  : 'text-content-secondary hover:bg-surface-2'
              }`}
            >
              {filter === 'all' ? t('apps.marketplace.category.all') : t(CATEGORY_KEY[filter])}
            </button>
          );
        })}
      </FilterRow>

      <FilterRow label={t('apps.marketplace.filterLabel.collection')}>
        {COLLECTION_FILTERS.map((filter) => {
          const active = collection === filter;
          return (
            <button
              key={filter}
              type="button"
              aria-pressed={active}
              onClick={() => setCollection(filter)}
              className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                active
                  ? 'bg-brand-100 font-medium text-brand-700 dark:bg-brand-950 dark:text-content'
                  : 'text-content-secondary hover:bg-surface-2'
              }`}
            >
              {filter === 'all' ? t('apps.marketplace.collection.all') : t(COLLECTION_KEY[filter])}
            </button>
          );
        })}
      </FilterRow>

      <FilterRow label={t('apps.marketplace.filterLabel.pricing')}>
        {PRICING_FILTERS.map((filter) => {
          const active = pricing === filter;
          return (
            <button
              key={filter}
              type="button"
              aria-pressed={active}
              onClick={() => setPricing(filter)}
              className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                active
                  ? 'bg-brand-100 font-medium text-brand-700 dark:bg-brand-950 dark:text-content'
                  : 'text-content-secondary hover:bg-surface-2'
              }`}
            >
              {filter === 'all' ? t('apps.marketplace.pricing.all') : t(PRICING_KEY[filter])}
            </button>
          );
        })}
      </FilterRow>

      <FilterRow label={t('apps.marketplace.filterLabel.placement')}>
        {PLACEMENT_FILTERS.map((filter) => {
          const active = placement === filter;
          return (
            <button
              key={filter}
              type="button"
              aria-pressed={active}
              onClick={() => setPlacement(filter)}
              className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                active
                  ? 'bg-brand-100 font-medium text-brand-700 dark:bg-brand-950 dark:text-content'
                  : 'text-content-secondary hover:bg-surface-2'
              }`}
            >
              {filter === 'all' ? t('apps.marketplace.placement.all') : t(PLACEMENT_KEY[filter])}
            </button>
          );
        })}
      </FilterRow>

      {/* The measured element is mounted for every state, not just the loaded
          list: the measurement runs once on mount, so a ref that only appears
          after the skeleton would never be measured and the grid would be stuck
          at one column. */}
      <div ref={containerRef} className="flex flex-col gap-3">
        {apps.error ? (
          <ErrorNotice message={t('apps.marketplace.loadError')} />
        ) : apps.isPending ? (
          <div className={GRID_CLASS}>
            {Array.from({ length: 8 }, (_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title={
              hasActiveFilter
                ? t('apps.marketplace.empty.noMatchTitle')
                : t('apps.marketplace.empty.noneTitle')
            }
            description={
              hasActiveFilter
                ? t('apps.marketplace.empty.noMatchDescription')
                : t('apps.marketplace.empty.noneDescription')
            }
          />
        ) : (
          <VirtualList
            items={rows}
            rowHeight={ROW_HEIGHT}
            label={t('apps.marketplace.listLabel')}
            renderRow={(row, index) => (
              <AppCardRow
                key={row[0]?.id ?? index}
                row={row}
                columns={columns}
                t={t}
                // Infinite scroll: only the last row asks for more, and it only
                // mounts once the window reaches it.
                onReachEnd={index === rows.length - 1 ? loadMore : undefined}
              />
            )}
          />
        )}

        {apps.hasNextPage && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={loadMore}
              disabled={apps.isFetchingNextPage}
              className="rounded-md border border-border bg-inset px-3 py-1.5 text-sm font-medium text-content-secondary transition-colors hover:text-content disabled:opacity-60"
            >
              {apps.isFetchingNextPage
                ? t('apps.marketplace.loadingMore')
                : t('apps.marketplace.loadMore')}
            </button>
          </div>
        )}
      </div>
    </Section>
  );
}

/**
 * One virtualized row of cards.
 *
 * The row is `role="none"`: it exists to lay the cards out, so the cards inside
 * stay the scroller's own `listitem`s (one per app, not one per row of four).
 * Its height is pinned to `ROW_HEIGHT` — the grid stretches every card in the row
 * to fill it, which is also what keeps the virtualizer's spacer maths honest.
 *
 * `onReachEnd` fires on mount, which for the last row means the window has
 * scrolled to the bottom of the list: the virtualizer already did the work an
 * `IntersectionObserver` sentinel would have repeated.
 */
function AppCardRow({
  row,
  columns,
  t,
  onReachEnd,
}: {
  row: AppListItem[];
  columns: number;
  t: TFunction;
  onReachEnd?: (() => void) | undefined;
}): ReactElement {
  useEffect(() => {
    onReachEnd?.();
  }, [onReachEnd]);

  return (
    <div
      role="none"
      className="grid gap-3 pb-3"
      style={{ height: ROW_HEIGHT, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {row.map((app) => (
        <div key={app.id} role="listitem" className="min-w-0">
          <AppCard app={app} t={t} />
        </div>
      ))}
    </div>
  );
}

/**
 * A card either connects here (a data app) or is set up in Channels (a
 * channel-typed app, 09.2). The split keeps the OAuth hooks off the channel
 * path, which has no connection of its own to manage.
 */
function AppCard({ app, t }: { app: AppListItem; t: TFunction }): ReactElement {
  return app.channel ? <ChannelAppCard app={app} t={t} /> : <DataAppCard app={app} t={t} />;
}

/**
 * A channel-typed integration (WhatsApp, Messenger, …): the marketplace lists it
 * for discovery but it is connected in Settings → Channels, so the card links
 * there instead of offering Connect (KK 09.2 "kanal-tipli olanlar Channels'ta
 * da yönetilir").
 */
function ChannelAppCard({ app, t }: { app: AppListItem; t: TFunction }): ReactElement {
  return (
    <Card className="h-full">
      <div data-testid={`app-${app.id}`} className="flex h-full flex-col gap-2 p-4">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="text-xl">
            {app.icon}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{app.name}</span>
          <StatusDot tone="info" label={t('apps.marketplace.card.inChannels')} />
        </div>

        <span className="self-start rounded-sm bg-inset px-1.5 py-0.5 text-2xs text-content-secondary">
          {t(CATEGORY_KEY[app.category])}
        </span>

        {/* Clamped: the row height is fixed, so a long description shortens
            rather than pushing the action out of its card. */}
        <p className="line-clamp-3 flex-1 text-2xs text-content-secondary">
          {translateOr(t, `apps.catalog.${app.id}`, app.description)}
        </p>

        <Link
          to={CHANNELS_HREF}
          className="self-start rounded-md border border-border px-2.5 py-1 text-2xs text-content-secondary transition-colors hover:bg-surface-2"
        >
          {t('apps.marketplace.card.manageInChannels')}
        </Link>
      </div>
    </Card>
  );
}

function DataAppCard({ app, t }: { app: AppListItem; t: TFunction }): ReactElement {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const [connecting, setConnecting] = useState(false);

  const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: APPS_KEY });

  // The (mock) OAuth handshake: start returns a signed state, the callback
  // exchanges it — plus the code the provider "returns" — for a connection.
  // Only ever run for an `oauth` card; the server refuses the other kind here.
  const connect = useMutation({
    mutationFn: async () => {
      const start = await api.post<AppOAuthStart>(`/settings/apps/${app.id}/oauth/start`);
      return api.post<AppListItem>(`/settings/apps/${app.id}/oauth/callback`, {
        state: start.state,
        code: 'mock-auth-code',
      });
    },
    onSuccess: async () => {
      setConnecting(false);
      await invalidate();
    },
  });

  // The API-key path: one request, carrying the key the admin pasted. The key
  // lives in the form's state and this call, and nowhere else — it is never put
  // in the query cache, because the response deliberately does not contain it.
  const connectWithKey = useMutation({
    mutationFn: (credentials: { apiKey: string; subdomain?: string }) =>
      api.post<AppListItem>(`/settings/apps/${app.id}/connect`, {
        api_key: credentials.apiKey,
        ...(credentials.subdomain !== undefined ? { subdomain: credentials.subdomain } : {}),
      }),
    onSuccess: async () => {
      setConnecting(false);
      await invalidate();
    },
  });

  const disconnect = useMutation({
    mutationFn: () => api.delete<void>(`/settings/apps/${app.id}`),
    onSuccess: () => invalidate(),
  });

  // An install from before this card went live holds no key the provider can
  // be asked with (tm 263): kept, and asked for again.
  const needsReconnect = app.installation?.status === 'needs_reconnect';

  return (
    <Card className="h-full">
      <div data-testid={`app-${app.id}`} className="flex h-full flex-col gap-2 p-4">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="text-xl">
            {app.icon}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{app.name}</span>
          <StatusDot
            tone={needsReconnect ? 'warning' : app.installed ? 'success' : 'neutral'}
            label={
              needsReconnect
                ? t('apps.live.status.needsReconnect')
                : app.installed
                  ? t('apps.marketplace.card.connected')
                  : t('apps.marketplace.card.notConnected')
            }
          />
        </div>

        {/* The category and whether the card is real share one line: the row
            height is fixed, so the badge must not cost a line of its own. */}
        <div className="flex items-center gap-1.5">
          <span className="rounded-sm bg-inset px-1.5 py-0.5 text-2xs text-content-secondary">
            {t(CATEGORY_KEY[app.category])}
          </span>
          <LiveBadge live={app.live_available} name={app.name} t={t} />
        </div>

        {/* Clamped: the row height is fixed, so a long description shortens
            rather than pushing the action out of its card. */}
        <p className="line-clamp-3 flex-1 text-2xs text-content-secondary">
          {translateOr(t, `apps.catalog.${app.id}`, app.description)}
        </p>

        {app.installed ? (
          <div className="flex flex-col gap-1">
            {app.installation && (
              <code
                className="truncate text-2xs text-content-tertiary"
                title={app.installation.external_account}
              >
                {app.installation.external_account}
              </code>
            )}
            {/* An automation card reports what this workspace actually wired up
                (FR-MOD-09.4): the number of triggers registered against it and
                when one last fired. Read from the server, never from the
                catalogue — which is what these two figures used to be. */}
            {app.installation?.automation && (
              <p
                data-testid={`app-${app.id}-automation`}
                className="truncate text-2xs text-content-tertiary"
              >
                {t('apps.marketplace.card.automation', {
                  triggers: String(app.installation.automation.triggers),
                  // Translated here rather than taken from the server's own
                  // bucket (`formatLastRun`): that one shapes the *in-chat*
                  // value, which is catalogue-shaped data and deliberately
                  // untranslated like every other card's fields. The console is
                  // chrome, so it gets the locale's date and the locale's word
                  // for "never".
                  lastRun:
                    formatDateTime(app.installation.automation.last_run_at) ??
                    t('apps.marketplace.card.automationNeverRun'),
                })}
              </p>
            )}
            <div className="flex items-center gap-2">
              {needsReconnect && (
                <button
                  type="button"
                  onClick={() => setConnecting(true)}
                  className="rounded-md bg-brand-500 px-2.5 py-1 text-2xs font-medium text-white transition-colors hover:bg-brand-600"
                >
                  {t('apps.live.card.reconnect')}
                </button>
              )}
              <button
                type="button"
                onClick={() => disconnect.mutate()}
                disabled={disconnect.isPending}
                className="rounded-md border border-border px-2.5 py-1 text-2xs text-content-secondary transition-colors hover:bg-surface-2 disabled:opacity-50"
              >
                {disconnect.isPending
                  ? t('apps.marketplace.card.disconnecting')
                  : t('apps.marketplace.card.disconnect')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConnecting(true)}
            className="self-start rounded-md bg-brand-500 px-2.5 py-1 text-2xs font-medium text-white transition-colors hover:bg-brand-600"
          >
            {t('apps.marketplace.card.connect')}
          </button>
        )}
      </div>

      {/* Which dialog opens is the card's own `provider`, not a guess: the
          server refuses the mismatched path, so offering the wrong one would
          only produce a 400 the person cannot act on. */}
      {connecting &&
        (app.provider === 'api_key' ? (
          <ApiKeyDialog
            app={app}
            t={t}
            failure={connectWithKey.error}
            onSubmit={(credentials) => connectWithKey.mutateAsync(credentials)}
            onCancel={() => {
              connectWithKey.reset();
              setConnecting(false);
            }}
          />
        ) : (
          <ConsentDialog
            app={app}
            t={t}
            pending={connect.isPending}
            failed={connect.isError}
            onAuthorize={() => connect.mutate()}
            onCancel={() => setConnecting(false)}
          />
        ))}
    </Card>
  );
}

/**
 * Whether a card talks to its real provider (tm 263). Text, not colour alone,
 * with the longer explanation as its title: "Demo" is what makes a mock card's
 * sample data honest.
 */
function LiveBadge({ live, name, t }: { live: boolean; name: string; t: TFunction }): ReactElement {
  return (
    <span
      title={
        live ? t('apps.live.badge.liveTitle', { name }) : t('apps.live.badge.demoTitle', { name })
      }
      className={`rounded-sm px-1.5 py-0.5 text-2xs font-medium ${
        live ? 'bg-success/10 text-success' : 'bg-inset text-content-tertiary'
      }`}
    >
      {live ? t('apps.live.badge.live') : t('apps.live.badge.demo')}
    </span>
  );
}

/**
 * The permission step of the OAuth flow: what the app is about to be allowed to
 * do, and an explicit Authorize. Nothing is connected until the user acts here.
 */
function ConsentDialog({
  app,
  t,
  pending,
  failed,
  onAuthorize,
  onCancel,
}: {
  app: AppListItem;
  t: TFunction;
  pending: boolean;
  failed: boolean;
  onAuthorize: () => void;
  onCancel: () => void;
}): ReactElement {
  return (
    <Modal
      onClose={onCancel}
      title={t('apps.marketplace.consent.title', { name: app.name })}
      description={t('apps.marketplace.consent.description')}
      className="w-[26rem]"
    >
      <ul className="mt-1 flex flex-col gap-1.5">
        {app.scopes.map((scope) => (
          <li key={scope} className="flex items-center gap-2 text-xs">
            <Icon name="check" size={14} className="text-success" />
            <code className="text-2xs">{scope}</code>
          </li>
        ))}
      </ul>

      {failed && <ErrorNotice message={t('apps.marketplace.consent.error')} />}

      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
        >
          {t('apps.common.cancel')}
        </button>
        <button
          type="button"
          onClick={onAuthorize}
          disabled={pending}
          className="rounded-md bg-brand-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50"
        >
          {pending
            ? t('apps.marketplace.consent.connecting')
            : t('apps.marketplace.consent.authorize')}
        </button>
      </div>
    </Modal>
  );
}

/**
 * The API-key step (09.2). Not a consent screen: nothing is being granted here,
 * so there are no permissions to agree to — the admin already holds a key the
 * provider issued and is handing it over.
 *
 * The field validates against `appApiKeyProblem`, the same rule
 * `POST /settings/apps/{id}/connect` applies, so Submit is disabled exactly when
 * the server would refuse. A validator written to a stricter local guess would
 * silently block keys the endpoint accepts, which is the failure the shared rule
 * exists to prevent.
 *
 * `type="password"` because the value is a live credential and this dialog opens
 * in whatever room the admin is in; the browser's own reveal control is the way
 * back if they need to check a paste.
 */
function ApiKeyDialog({
  app,
  t,
  failure,
  onSubmit,
  onCancel,
}: {
  app: AppListItem;
  t: TFunction;
  /** The last refused attempt, if any — its reason is shown, never the key. */
  failure: unknown;
  onSubmit: (credentials: { apiKey: string; subdomain?: string }) => Promise<unknown>;
  onCancel: () => void;
}): ReactElement {
  // From the shared catalogue, not the response: what a card asks for is the
  // same everywhere (Freshdesk also needs its helpdesk's subdomain).
  const entry = findApp(app.id);
  const needsSubdomain = entry ? appCredentialFields(entry).includes('subdomain') : false;
  const form = useForm({
    initial: { apiKey: '', subdomain: '' },
    validators: {
      subdomain: (value: string) => {
        if (!needsSubdomain) return null;
        const problem = appSubdomainProblem(value);
        if (problem === 'required') return t('apps.live.subdomain.requiredError');
        if (problem === 'invalid') return t('apps.live.subdomain.invalidError');
        return null;
      },
      apiKey: (value: string) => {
        const problem = appApiKeyProblem(value);
        if (problem === 'required') return t('apps.marketplace.apiKey.requiredError');
        if (problem === 'too_short') {
          return t('apps.marketplace.apiKey.tooShortError', {
            min: String(APP_API_KEY_MIN_LENGTH),
          });
        }
        if (problem === 'too_long') {
          return t('apps.marketplace.apiKey.tooLongError', { max: String(APP_API_KEY_MAX_LENGTH) });
        }
        return null;
      },
    },
    onSubmit: async (values) => {
      // Trimmed here as well as on the server: what is validated and what is
      // sent have to be the same string, or the bounds mean two things. A
      // refusal is shown below from the mutation's error; the key stays in
      // the field, never in the message.
      try {
        await onSubmit({
          apiKey: values.apiKey.trim(),
          ...(needsSubdomain ? { subdomain: values.subdomain.trim() } : {}),
        });
      } catch {
        /* rendered from `failure` */
      }
    },
  });
  const keyError = form.errorFor('apiKey');
  const subdomainError = form.errorFor('subdomain');

  return (
    <Modal
      onClose={onCancel}
      title={t('apps.marketplace.apiKey.title', { name: app.name })}
      description={
        app.live_available
          ? t('apps.live.dialog.description', { name: app.name })
          : t('apps.marketplace.apiKey.description')
      }
      className="w-[26rem]"
    >
      <form onSubmit={form.handleSubmit} noValidate className="mt-1 flex flex-col gap-1">
        {needsSubdomain && (
          <>
            <label
              htmlFor={`app-subdomain-${app.id}`}
              className="text-2xs font-medium uppercase tracking-wide text-content-tertiary"
            >
              {t('apps.live.subdomain.label')}
            </label>
            <input
              id={`app-subdomain-${app.id}`}
              autoComplete="off"
              spellCheck={false}
              value={form.values.subdomain}
              onChange={(event) => form.setValue('subdomain', event.target.value)}
              onBlur={() => form.blur('subdomain')}
              aria-invalid={subdomainError ? true : undefined}
              aria-describedby={`app-subdomain-${app.id}-hint${
                subdomainError ? ` app-subdomain-${app.id}-error` : ''
              }`}
              className="rounded-md border border-border bg-inset px-2 py-1.5 font-mono text-sm outline-none"
            />
            <FieldError id={`app-subdomain-${app.id}-error`} message={subdomainError} />
            <p id={`app-subdomain-${app.id}-hint`} className="mb-2 text-2xs text-content-tertiary">
              {t('apps.live.subdomain.hint')}
            </p>
          </>
        )}
        {/* The hint sits outside the label on purpose: text inside it becomes
            part of the field's accessible name. */}
        <label
          htmlFor={`app-api-key-${app.id}`}
          className="text-2xs font-medium uppercase tracking-wide text-content-tertiary"
        >
          {t('apps.marketplace.apiKey.label')}
        </label>
        <input
          id={`app-api-key-${app.id}`}
          type="password"
          autoComplete="off"
          value={form.values.apiKey}
          onChange={(event) => form.setValue('apiKey', event.target.value)}
          onBlur={() => form.blur('apiKey')}
          aria-invalid={keyError ? true : undefined}
          aria-describedby={keyError ? `app-api-key-${app.id}-error` : undefined}
          className="rounded-md border border-border bg-inset px-2 py-1.5 font-mono text-sm outline-none placeholder:text-content-tertiary"
        />
        <FieldError id={`app-api-key-${app.id}-error`} message={keyError} />
        <p className="text-2xs text-content-tertiary">{t('apps.marketplace.apiKey.hint')}</p>

        {failure != null && (
          <ErrorNotice
            message={
              app.live_available
                ? liveConnectErrorText(t, failure, app.name)
                : t('apps.marketplace.apiKey.error')
            }
          />
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            {t('apps.common.cancel')}
          </button>
          <button
            type="submit"
            disabled={!form.canSubmit}
            className="rounded-md bg-brand-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50"
          >
            {form.isSubmitting
              ? t('apps.marketplace.consent.connecting')
              : t('apps.marketplace.apiKey.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** The routed page: the marketplace under the standard module chrome. */
export function AppsMarketplacePage(): ReactElement {
  const t = useTranslate();
  return (
    <Page
      title={t('apps.marketplace.page.title')}
      description={t('apps.marketplace.page.description')}
    >
      <AppsMarketplace />
    </Page>
  );
}
