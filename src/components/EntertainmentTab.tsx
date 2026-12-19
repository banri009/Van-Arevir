import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  ChevronRight,
  Clapperboard,
  Disc3,
  ExternalLink,
  Film,
  Gamepad2,
  Loader2,
  Music2,
  RefreshCw,
  Search,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import {
  AppSettings,
  ChatMessage,
  EntertainmentCategory,
  EntertainmentFeedPayload,
} from '../types/chat';
import {
  fetchEntertainmentFeed,
  performWebSearch,
  sendChatRequest,
} from '../utils/aiClient';
import { MarkdownRenderer } from './MarkdownRenderer';
import { FrostSkatersOverlay } from './FrostSkatersOverlay';

interface EntertainmentTabProps {
  settings: AppSettings;
  onOpenSettings: () => void;
  onOpenModelSheet: () => void;
}

const SECTION_TABS: Array<{
  id: EntertainmentCategory;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'music', label: 'Spotify PH Top 100', Icon: Music2 },
  { id: 'movies', label: 'Movies', Icon: Film },
  { id: 'series', label: 'TV Series', Icon: Tv },
  { id: 'anime', label: 'Anime', Icon: Clapperboard },
  { id: 'games', label: 'Games', Icon: Gamepad2 },
];

const SUBFILTERS: Record<EntertainmentCategory, Array<{ id: string; label: string }>> = {
  music: [
    { id: 'all', label: 'Top 100' },
    { id: 'top25', label: 'Top 25' },
    { id: 'movers', label: 'Rising / New' },
  ],
  movies: [
    { id: 'all', label: 'All Releases' },
    { id: 'clean-hd', label: 'Clean HD / Blu-ray' },
    { id: 'released-today', label: 'Released Now' },
    { id: 'upcoming', label: 'Upcoming' },
  ],
  series: [
    { id: 'all', label: 'All Regions' },
    { id: 'upcoming', label: 'Upcoming / Confirmed' },
    { id: 'asian', label: 'Asian (KR / JP)' },
    { id: 'kr', label: 'Korean' },
    { id: 'jp', label: 'Japanese / Tokusatsu' },
    { id: 'us', label: 'American' },
  ],
  anime: [
    { id: 'all', label: 'All Anime' },
    { id: 'airing', label: 'Ongoing / Countdowns' },
    { id: 'upcoming', label: 'Upcoming' },
  ],
  games: [
    { id: 'all', label: 'All Platforms' },
    { id: 'switch', label: 'Switch / Switch 2' },
    { id: 'pc', label: 'PC' },
    { id: 'ps5', label: 'PS5' },
    { id: 'handheld', label: 'Handheld' },
    { id: 'updates', label: 'Updates & DLC' },
    { id: 'rumors', label: 'Rumors & Leaks' },
    { id: 'freebies', label: 'Freebies' },
  ],
};

const AI_SCOUT_PRESETS: Array<{
  label: string;
  categoryHint: EntertainmentCategory;
  prompt: string;
}> = [
  {
    label: 'Movies: Clean HD / Blu-ray vs Cam Check',
    categoryHint: 'movies',
    prompt:
      'Find movies released today or this week and tell me clearly which ones already have an official Clean Digital HD / 4K Blu-ray copy versus still Theaters-Only, plus upcoming big releases and rumors.',
  },
  {
    label: 'PH Spotify Top 100 & OPM Trends',
    categoryHint: 'music',
    prompt:
      'Summarize the latest Philippines Spotify Top 100 chart movers, viral OPM hits, new entries, and upcoming music drops.',
  },
  {
    label: 'K-Drama, J-Drama & US Series Countdowns',
    categoryHint: 'series',
    prompt:
      'Give me a full roundup of trending Asian (Korean, Japanese, Chinese) and American TV series airing right now, next episode dates/countdowns, where to watch, and renewal rumors.',
  },
  {
    label: 'Ongoing & Upcoming Anime + Leaks',
    categoryHint: 'anime',
    prompt:
      'List top ongoing anime with next episode schedules, official streaming links, upcoming seasonal anime dates, and credible new season leaks or rumors.',
  },
  {
    label: 'Switch 2, PS5, PC & Handheld Updates / DLC / Rumors',
    categoryHint: 'games',
    prompt:
      'Cover every nook and cranny in gaming right now: Nintendo Switch & Switch 2, PS5, PC, and Handheld (Steam Deck / ROG Ally / Legion Go) new releases, major patches/updates, DLCs, freebies, and credible rumors.',
  },
];

function formatCountdownFromUnix(unixSeconds: number | undefined, nowMs: number): string {
  if (!unixSeconds) return '';
  const diffSec = Math.floor(unixSeconds - nowMs / 1000);
  if (diffSec <= 0) return 'Aired / Updating';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}

function formatCountdownFromIso(iso: string | undefined, nowMs: number): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.floor((ts - nowMs) / 1000);
  if (diffSec <= -3600) return 'Aired today';
  if (diffSec <= 0) return 'Airing now';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return `In ${days}d ${String(hours).padStart(2, '0')}h`;
  return `In ${hours}h ${String(mins).padStart(2, '0')}m`;
}

interface MediaThumbProps {
  src?: string;
  alt: string;
  fallbackIcon: React.ReactNode;
  aspectClass?: string;
}

const MediaThumb: React.FC<MediaThumbProps> = ({
  src,
  alt,
  fallbackIcon,
  aspectClass = 'w-16 h-20',
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${aspectClass} rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] flex items-center justify-center text-slate-400 dark:text-slate-500 shrink-0`}
      >
        {fallbackIcon}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${aspectClass} rounded-xl object-cover bg-slate-200 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] shrink-0`}
    />
  );
};

export const EntertainmentTab: React.FC<EntertainmentTabProps> = ({
  settings,
  onOpenSettings,
  onOpenModelSheet,
}) => {
  const [category, setCategory] = useState<EntertainmentCategory>('music');
  const [subfilter, setSubfilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const [feedsByKey, setFeedsByKey] = useState<Record<string, EntertainmentFeedPayload>>({});
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const loadedKeyTimeRef = useRef<Record<string, number>>({});
  const prefetchedRef = useRef(false);

  // Intelligent Deep-Dive AI Entertainment Scout
  const [scoutOpen, setScoutOpen] = useState(false);
  const [scoutPrompt, setScoutPrompt] = useState('');
  const [scoutRunning, setScoutRunning] = useState(false);
  const [scoutAnswer, setScoutAnswer] = useState('');
  const [scoutThinking, setScoutThinking] = useState('');
  const [scoutError, setScoutError] = useState('');
  const [scoutSources, setScoutSources] = useState<Array<{ title: string; url: string; source: string }>>([]);
  const scoutAbortRef = useRef<AbortController | null>(null);

  // Live 30s ticker so episode & anime countdowns stay accurate
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Sync Entertainment sub-category to root dataset so Raster Editorial Mode shifts colors (Blue/Purple/Emerald/Yellow)
  useEffect(() => {
    document.documentElement.dataset.subtab = category;
    return () => {
      delete document.documentElement.dataset.subtab;
    };
  }, [category]);

  const loadFeed = useCallback(
    async (
      targetCat: EntertainmentCategory,
      targetQuery: string,
      forceRefresh = false
    ) => {
      const cacheKey = `${targetCat}::${targetQuery.trim().toLowerCase()}`;
      const lastFetched = loadedKeyTimeRef.current[cacheKey] || 0;
      if (!forceRefresh && Date.now() - lastFetched < 240_000) {
        return;
      }

      setLoading(true);
      setErrorMsg('');
      try {
        const data = await fetchEntertainmentFeed({
          category: targetCat,
          subfilter: 'all',
          query: targetQuery,
          forceRefresh,
        });
        loadedKeyTimeRef.current[cacheKey] = Date.now();
        setFeedsByKey((prev) => ({ ...prev, [cacheKey]: data }));
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not load live entertainment feed.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Fetch only when category or search query changes (never on subfilter click!)
  useEffect(() => {
    void loadFeed(category, activeQuery);
  }, [category, activeQuery, loadFeed]);

  // Background-warm remaining primary categories once mounted so category switches are instant
  useEffect(() => {
    if (prefetchedRef.current) return;
    prefetchedRef.current = true;
    const otherCats: EntertainmentCategory[] = ['movies', 'series', 'anime', 'games', 'music'];
    const timer = setTimeout(() => {
      void (async () => {
        for (const cat of otherCats) {
          const key = `${cat}::`;
          if (loadedKeyTimeRef.current[key]) continue;
          try {
            const data = await fetchEntertainmentFeed({
              category: cat,
              subfilter: 'all',
              query: '',
              forceRefresh: false,
            });
            loadedKeyTimeRef.current[key] = Date.now();
            setFeedsByKey((prev) => (prev[key] ? prev : { ...prev, [key]: data }));
          } catch {
            // ignore background warm failure
          }
        }
      })();
    }, 600);
    return () => clearTimeout(timer);
  }, []);

  const handleSelectCategory = (nextCat: EntertainmentCategory) => {
    setCategory(nextCat);
    setSubfilter('all');
    setSearchInput('');
    setActiveQuery('');
  };

  const activeFeedKey = `${category}::${activeQuery.trim().toLowerCase()}`;
  const fallbackFeedKey = `${category}::`;
  const currentFeed = feedsByKey[activeFeedKey] || (!activeQuery ? feedsByKey[fallbackFeedKey] : undefined);

  const runIntelligentScout = async (customPrompt?: string, categoryHint?: EntertainmentCategory) => {
    const q = (customPrompt ?? scoutPrompt).trim();
    if (!q) return;

    if (!settings.apiKey.trim() && !settings.baseUrl.includes('localhost')) {
      setScoutOpen(true);
      setScoutError('Configure an API key in Settings first so the Entertainment AI Scout can analyze live sources.');
      return;
    }

    if (customPrompt) setScoutPrompt(customPrompt);
    setScoutOpen(true);
    setScoutRunning(true);
    setScoutError('');
    setScoutAnswer('');
    setScoutThinking('');
    setScoutSources([]);

    scoutAbortRef.current?.abort();
    const controller = new AbortController();
    scoutAbortRef.current = controller;

    try {
      const targetCat = categoryHint || category;
      const todayLabel = new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });

      // Multi-angle live web research covering nook & cranny across entertainment sources
      const searchQueries = [
        `${q} release date 2026`,
        `${q} digital HD blu-ray countdown patch update rumors links`,
      ];
      const searchResultsBatches = await Promise.all(
        searchQueries.map((sq) => performWebSearch(sq).catch(() => []))
      );
      if (controller.signal.aborted) return;

      const mergedResults = searchResultsBatches.flat();
      const seenLinks = new Set<string>();
      const uniqueSearch = mergedResults.filter((r) => {
        if (!r.url || seenLinks.has(r.url)) return false;
        seenLinks.add(r.url);
        return true;
      });
      setScoutSources(
        uniqueSearch.slice(0, 8).map((r) => ({ title: r.title, url: r.url, source: r.source }))
      );

      const webContext = uniqueSearch
        .slice(0, 10)
        .map(
          (r, i) =>
            `[${i + 1}] ${r.title} (${r.source})\nURL: ${r.url}\nSnippet: ${r.snippet}${
              r.pageExcerpt ? `\nExcerpt: ${r.pageExcerpt.slice(0, 400)}` : ''
            }`
        )
        .join('\n\n');

      const feedSnapshot = currentFeed
        ? JSON.stringify({
            category: currentFeed.category,
            musicTop15: currentFeed.music?.slice(0, 15),
            moviesTop15: currentFeed.movies?.slice(0, 15),
            seriesTop15: currentFeed.series?.slice(0, 15),
            animeTop15: currentFeed.anime?.slice(0, 15),
            gamesTop15: currentFeed.games?.slice(0, 15),
            intel: currentFeed.intel?.slice(0, 6),
          }).slice(0, 6500)
        : '';

      const scoutSystemMsg: ChatMessage = {
        id: 'ent-sys',
        role: 'system',
        timestamp: Date.now(),
        content: `You are the ArevirVan AI Entertainment Scout — an expert, thorough researcher covering Music (especially Philippines Spotify Top 100 & OPM), Movies, TV Series (Korean, Japanese, Chinese/Asian & American), Anime, and Video Games (Nintendo Switch / Switch 2, PC, PS5, Steam Deck / ROG Ally / Handhelds, DLCs, patches, and credible leaks/rumors).

Today's date is ${todayLabel}.
RULES:
1. Search every nook and cranny of the provided live feed snapshot and web search results.
2. For Movies: explicitly distinguish between **Clean Digital HD / 4K Blu-ray / Streaming** availability versus **Theaters-Only (No Clean Digital Copy Yet)** or **Upcoming**, and cite release dates. Do NOT link to piracy/malware sites — cite official storefronts, release trackers, or credible news outlets.
3. For Series & Anime: give exact next episode numbers, release dates/airing days/countdowns, networks/platforms (Netflix, Crunchyroll, tvN, SBS, etc.), official links, and rumors on upcoming seasons.
4. For Games: separate clearly by platform (Switch / Switch 2, PC, PS5, Handheld), highlight recent patches/updates, DLCs, freebies, and label leaks/rumors clearly as rumors with their source.
5. Format clearly with Markdown headings, bullet lists, and clickable links.`,
      };

      const scoutUserMsg: ChatMessage = {
        id: 'ent-usr',
        role: 'user',
        timestamp: Date.now(),
        content: `Active tab: ${targetCat}\nUser question: ${q}\n\n--- LIVE WEB SEARCH RESULTS ---\n${
          webContext || 'No direct web hits returned.'
        }\n\n--- LIVE APP FEED SNAPSHOT ---\n${feedSnapshot || 'None loaded.'}`,
      };

      const result = await sendChatRequest([scoutSystemMsg, scoutUserMsg], settings, {
        signal: controller.signal,
        onUpdate: (partial) => {
          setScoutAnswer(partial.content);
          setScoutThinking(partial.thinking);
        },
      });
      setScoutAnswer(result.content);
      setScoutThinking(result.thinking);
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setScoutError(err instanceof Error ? err.message : 'AI Entertainment Scout failed.');
      }
    } finally {
      setScoutRunning(false);
    }
  };

  const liveQuery = searchInput.trim().toLowerCase();

  // Instant 0ms client-side subfiltering + live text filtering across all 5 categories
  const filteredMusic = useMemo(() => {
    let list = currentFeed?.music || [];
    if (subfilter === 'top25') list = list.slice(0, 25);
    else if (subfilter === 'movers') {
      list = list.filter(
        (t) =>
          t.trend?.includes('+') ||
          t.trend?.toUpperCase().includes('NEW') ||
          t.trend?.toUpperCase().includes('RE')
      );
    }
    if (liveQuery) {
      list = list.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(liveQuery));
    }
    return list;
  }, [currentFeed?.music, subfilter, liveQuery]);

  const filteredMovies = useMemo(() => {
    let list = currentFeed?.movies || [];
    if (subfilter !== 'all') {
      list = list.filter((m) => m.releaseStatus === subfilter);
    }
    if (liveQuery) {
      list = list.filter((m) =>
        `${m.title} ${m.summary} ${m.copyQuality}`.toLowerCase().includes(liveQuery)
      );
    }
    return list;
  }, [currentFeed?.movies, subfilter, liveQuery]);

  const filteredSeries = useMemo(() => {
    let list = currentFeed?.series || [];
    if (subfilter !== 'all') {
      list = list.filter((s) => {
        if (subfilter === 'upcoming') {
          const ts = s.airDateIso ? Date.parse(s.airDateIso) : NaN;
          return (
            (!Number.isNaN(ts) && ts > Date.now() - 3600_000) ||
            /upcoming|confirmed|tokusatsu|rumor/i.test(s.statusLabel)
          );
        }
        if (subfilter === 'asian') {
          return s.region === 'KR' || s.region === 'JP' || s.region === 'CN';
        }
        return s.region.toLowerCase() === subfilter.toLowerCase();
      });
    }
    if (liveQuery) {
      list = list.filter((s) =>
        `${s.title} ${s.episodeTitle} ${s.network} ${s.region} ${s.statusLabel}`
          .toLowerCase()
          .includes(liveQuery)
      );
    }
    return list;
  }, [currentFeed?.series, subfilter, liveQuery]);

  const filteredAnime = useMemo(() => {
    let list = currentFeed?.anime || [];
    if (subfilter === 'airing' || subfilter === 'upcoming') {
      list = list.filter((a) => a.status === subfilter);
    }
    if (liveQuery) {
      list = list.filter((a) =>
        `${a.title} ${a.nativeTitle || ''} ${a.genres.join(' ')} ${a.studio || ''}`
          .toLowerCase()
          .includes(liveQuery)
      );
    }
    return list;
  }, [currentFeed?.anime, subfilter, liveQuery]);

  const filteredGames = useMemo(() => {
    let list = currentFeed?.games || [];
    if (subfilter === 'switch') list = list.filter((g) => g.platform === 'Switch / Switch 2');
    else if (subfilter === 'pc') list = list.filter((g) => g.platform === 'PC');
    else if (subfilter === 'ps5') list = list.filter((g) => g.platform === 'PS5');
    else if (subfilter === 'handheld') list = list.filter((g) => g.platform === 'Handheld');
    else if (subfilter === 'updates') list = list.filter((g) => g.kind === 'update-dlc');
    else if (subfilter === 'rumors') list = list.filter((g) => g.kind === 'rumor');
    else if (subfilter === 'freebies') list = list.filter((g) => g.kind === 'freebie');
    if (liveQuery) {
      list = list.filter((g) =>
        `${g.title} ${g.summary} ${g.platform} ${g.source}`
          .toLowerCase()
          .includes(liveQuery)
      );
    }
    return list;
  }, [currentFeed?.games, subfilter, liveQuery]);

  return (
    <div className="tactical-transparent-bg h-full flex flex-col bg-[#F5F6F8] dark:bg-[#0B0E11] overflow-hidden">
      {/* Header & Intelligent Search / AI Scout Bar */}
      <header className="shrink-0 bg-white/90 dark:bg-[#13181E]/95 backdrop-blur-xl border-b border-slate-200/85 dark:border-white/[0.08] px-4 py-3">
        <div className="max-w-7xl mx-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="tactical-radar-emblem w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center shrink-0">
                <Disc3 className="w-5 h-5 text-[var(--accent-text)]" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display raster-brand text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
                  Entertainment Radar
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Spotify PH Top 100 Music · Clean HD Movies · Asian &amp; US Series · Anime Countdowns · Switch 2 / PC / PS5 / Handheld
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenModelSheet}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
              >
                {settings.model.split('/').pop() || 'Model'}
              </button>
              <button
                type="button"
                data-spark="true"
                onClick={() => void loadFeed(category, activeQuery, true)}
                disabled={loading}
                className="tactical-mech-btn min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[var(--accent-text)]' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                data-spark="true"
                onClick={() => setScoutOpen((v) => !v)}
                className={`tactical-mech-btn min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  scoutOpen
                    ? 'bg-[var(--accent-solid)] text-[var(--accent-on-solid)]'
                    : 'bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] hover:opacity-90'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Deep Scout</span>
              </button>
            </div>
          </div>

          {/* Primary Category Switcher + Live Filter Input */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="tactical-seg-track flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06]">
              {SECTION_TABS.map(({ id, label, Icon }) => {
                const active = category === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-spark="true"
                    onClick={() => handleSelectCategory(id)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[var(--accent-solid)] text-[var(--accent-on-solid)] shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setActiveQuery(searchInput.trim());
              }}
              className="flex items-center gap-2 flex-1 md:max-w-md"
            >
              <div className="frost-input-shell tactical-search-shell relative flex-1 flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 min-h-[40px]">
                <FrostSkatersOverlay compact />
                <span aria-hidden="true" data-frost-layer="tactical" className="tactical-focus-line" />
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setSearchInput(nextVal);
                    if (nextVal.trim() === '' && activeQuery !== '') {
                      setActiveQuery('');
                    }
                  }}
                  placeholder={`Filter ${category === 'music' ? 'Spotify PH Top 100' : category} or search web...`}
                  className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                />
                {(searchInput || activeQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setActiveQuery('');
                    }}
                    aria-label="Clear search"
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-white/10 hover:opacity-90 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                Search
              </button>
            </form>
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
        <div className="max-w-7xl mx-auto space-y-5">
          {/* Intelligent Nook & Cranny AI Scout Panel */}
          {scoutOpen && (
            <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Intelligent Nook &amp; Cranny Entertainment Scout
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Searches live web sources &amp; feeds for clean HD vs theatrical copy dates, exact next episode countdowns, anime rumors, and Switch 2 / PS5 / PC / Handheld updates.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setScoutOpen(false)}
                  className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-[#0B0E11] text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {AI_SCOUT_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={scoutRunning}
                    onClick={() => void runIntelligentScout(preset.prompt, preset.categoryHint)}
                    className="min-h-[36px] px-3 rounded-xl bg-slate-50 dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium text-[var(--accent-text)] whitespace-nowrap transition-colors disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="frost-input-shell flex-1 min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3.5 flex items-center focus-within:border-[var(--accent-border)]">
                  <FrostSkatersOverlay compact />
                  <input
                    type="text"
                    value={scoutPrompt}
                    onChange={(e) => setScoutPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void runIntelligentScout();
                      }
                    }}
                    placeholder="Ask anything (e.g. 'Does Kraven or Sonic 3 have a Clean HD Blu-ray copy yet?', 'Switch 2 rumors today', 'Solo Leveling next episode')..."
                    className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                {scoutRunning ? (
                  <button
                    type="button"
                    onClick={() => scoutAbortRef.current?.abort()}
                    className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void runIntelligentScout()}
                    disabled={!scoutPrompt.trim()}
                    className="min-h-[44px] px-5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-xs font-semibold text-[var(--accent-on-solid)] flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Run Deep Scout</span>
                  </button>
                )}
              </div>

              {scoutError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
                  <span>{scoutError}</span>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="underline font-semibold shrink-0"
                  >
                    Open Settings
                  </button>
                </div>
              )}

              {(scoutRunning || scoutAnswer || scoutThinking) && (
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] p-3.5 space-y-3">
                  {scoutRunning && !scoutAnswer && (
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-text)]" />
                      <span>Scanning live web sources &amp; synthesizing nook-and-cranny report...</span>
                    </div>
                  )}
                  {scoutThinking && (
                    <details className="text-xs text-slate-500 dark:text-slate-400">
                      <summary className="cursor-pointer font-medium select-none">
                        AI Thinking Process
                      </summary>
                      <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] max-h-40 overflow-y-auto">
                        {scoutThinking}
                      </pre>
                    </details>
                  )}
                  {scoutAnswer && (
                    <div className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                      <MarkdownRenderer
                        content={scoutAnswer}
                        syntaxTheme={settings.syntaxTheme}
                      />
                    </div>
                  )}
                  {scoutSources.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.06] space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Verified Sources Checked
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {scoutSources.map((s, idx) => (
                          <a
                            key={`${s.url}-${idx}`}
                            href={s.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 max-w-xs truncate"
                          >
                            <span className="truncate">{s.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Subfilter Bar + Section Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {SUBFILTERS[category].map((sf) => (
                <button
                  key={sf.id}
                  type="button"
                  onClick={() => setSubfilter(sf.id)}
                  className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    subfilter === sf.id
                      ? 'bg-[var(--accent-solid)] border-transparent text-[var(--accent-on-solid)]'
                      : 'bg-white dark:bg-[#13181E] border-slate-200/85 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {sf.label}
                </button>
              ))}
            </div>
            {currentFeed?.regionNote && (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {currentFeed.regionNote}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          {loading && !currentFeed ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)]" />
              <span>Fetching live {category} charts, release dates, countdowns &amp; news...</span>
            </div>
          ) : (
            <div key={category} className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Primary Content Column (8 cols on XL) */}
              <div className="xl:col-span-8 space-y-3">
                {/* 1. MUSIC: PH SPOTIFY TOP 100 */}
                {category === 'music' && (
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200/80 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Philippines Spotify Top 100 Music ({filteredMusic.length})
                      </h2>
                      <a
                        href="https://open.spotify.com/playlist/37i9dQZEVXbNBz9cRCSFkY"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                      >
                        <span>Spotify PH Daily Chart</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    {filteredMusic.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        No songs matched your current filter.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                        {filteredMusic.map((track, idx) => (
                          <div
                            key={`${track.rank}-${track.title}-${idx}`}
                            className="tactical-track-row px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <div
                                className={`tactical-rank-badge w-10 text-right font-mono tabular-nums shrink-0 ${
                                  track.rank <= 3 ? 'tactical-rank-top' : ''
                                }`}
                              >
                                <div className="text-sm font-bold text-slate-900 dark:text-white">
                                  #{track.rank}
                                </div>
                                {track.trend && (
                                  <div
                                    className={`text-[11px] font-semibold ${
                                      track.trend.includes('+') || track.trend.includes('NEW')
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : track.trend.includes('-')
                                        ? 'text-rose-500 dark:text-rose-400'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {track.trend}
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                  {track.title}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                                  <span className="font-medium text-slate-700 dark:text-slate-300">
                                    {track.artist}
                                  </span>
                                  {track.streams && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono tabular-nums">{track.streams} streams</span>
                                    </>
                                  )}
                                  {track.peakRank && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono tabular-nums">Peak #{track.peakRank}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                type="button"
                                data-spark="true"
                                onClick={() =>
                                  void runIntelligentScout(
                                    `Tell me about "${track.title}" by ${track.artist} on Spotify Philippines chart, lyrics meaning, viral origin, and latest updates.`,
                                    'music'
                                  )
                                }
                                className="tactical-mech-btn min-h-[38px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-[var(--accent-text)] whitespace-nowrap"
                              >
                                Scout
                              </button>
                              <a
                                href={track.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="tactical-mech-btn min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-slate-600 dark:text-slate-300 flex items-center justify-center"
                                aria-label={`Open ${track.title}`}
                              >
                                <ExternalLink className="w-4 h-4" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 2. MOVIES: CLEAN HD / BLU-RAY / RELEASED TODAY / UPCOMING */}
                {category === 'movies' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredMovies.length === 0 ? (
                      <div className="md:col-span-2 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        No movies matched your filter. Try AI Deep Scout above to check Clean HD / Blu-ray status for any movie.
                      </div>
                    ) : (
                      filteredMovies.map((movie) => {
                        const statusColor =
                          movie.releaseStatus === 'clean-hd'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : movie.releaseStatus === 'released-today'
                            ? 'text-sky-600 dark:text-sky-400'
                            : movie.releaseStatus === 'upcoming'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400';

                        return (
                          <article
                            key={movie.id}
                            className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-3.5 flex gap-3"
                          >
                            <MediaThumb
                              src={movie.imageUrl}
                              alt={movie.title}
                              fallbackIcon={<Film className="w-6 h-6" />}
                            />
                            <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                              <div>
                                <div className={`text-xs font-semibold ${statusColor}`}>
                                  {movie.copyQuality}
                                </div>
                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug mt-0.5 line-clamp-2">
                                  {movie.title}
                                </h3>
                                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                                  {movie.releaseDate} · {movie.source}
                                </div>
                                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-1.5 leading-relaxed">
                                  {movie.summary}
                                </p>
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runIntelligentScout(
                                      `Check "${movie.title}" release status: Is there an official Clean HD / 4K Blu-ray / Streaming copy available today or when is its VOD release date? Include where to watch and any sequel/cast rumors.`,
                                      'movies'
                                    )
                                  }
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-[var(--accent-text)] whitespace-nowrap"
                                >
                                  Check Clean Copy
                                </button>
                                <a
                                  href={movie.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <span>Details</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                )}

                {/* 3. TV SERIES: ASIAN (KR / JP / CN) + AMERICAN + LIVE COUNTDOWN */}
                {category === 'series' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredSeries.length === 0 ? (
                      <div className="md:col-span-2 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        No TV episodes matched your region filter. Use AI Deep Scout to search any Korean, Japanese, or US show countdown!
                      </div>
                    ) : (
                      filteredSeries.map((show) => {
                        const countdown = formatCountdownFromIso(show.airDateIso, nowMs);
                        return (
                          <article
                            key={show.id}
                            className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-3.5 flex gap-3"
                          >
                            <MediaThumb
                              src={show.imageUrl}
                              alt={show.title}
                              fallbackIcon={<Tv className="w-6 h-6" />}
                            />
                            <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                              <div>
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-semibold text-[var(--accent-text)]">
                                    {show.region} · {show.network}
                                  </span>
                                  {countdown ? (
                                    <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 shrink-0">
                                      <CalendarClock className="w-3 h-3" />
                                      {countdown}
                                    </span>
                                  ) : (
                                    <span className="font-mono text-[11px] font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                                      {show.statusLabel}
                                    </span>
                                  )}
                                </div>
                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                                  {show.title}
                                </h3>
                                <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                                  <span className="font-mono tabular-nums font-medium">{show.episodeCode}</span>
                                  {' — '}
                                  {show.episodeTitle}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runIntelligentScout(
                                      `Give me full episode schedule, next episode countdown, streaming links, and season rumors for the series "${show.title}" (${show.region}).`,
                                      'series'
                                    )
                                  }
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-[var(--accent-text)] whitespace-nowrap"
                                >
                                  Countdown &amp; Links
                                </button>
                                <a
                                  href={show.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <span>Schedule</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                )}

                {/* 4. ANIME: ONGOING / UPCOMING / COUNTDOWN / STREAMING LINKS */}
                {category === 'anime' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredAnime.length === 0 ? (
                      <div className="md:col-span-2 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        No anime matched your filter.
                      </div>
                    ) : (
                      filteredAnime.map((ani) => {
                        const countdown = formatCountdownFromUnix(ani.airingAtUnix, nowMs);
                        return (
                          <article
                            key={ani.id}
                            className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-3.5 flex gap-3"
                          >
                            <MediaThumb
                              src={ani.imageUrl}
                              alt={ani.title}
                              fallbackIcon={<Clapperboard className="w-6 h-6" />}
                            />
                            <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                                  <span className="font-semibold text-[var(--accent-text)]">
                                    {ani.status === 'airing' ? 'Ongoing' : 'Upcoming'} · {ani.format || 'TV'}
                                    {ani.studio ? ` · ${ani.studio}` : ''}
                                  </span>
                                  {ani.nextEpisode && countdown && (
                                    <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                      <CalendarClock className="w-3 h-3" />
                                      Ep {ani.nextEpisode} in {countdown}
                                    </span>
                                  )}
                                </div>

                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 line-clamp-2">
                                  {ani.title}
                                </h3>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                  {ani.genres.join(' · ')}
                                  {ani.totalEpisodes ? ` · ${ani.totalEpisodes} eps` : ''}
                                </div>

                                {ani.streamingLinks.length > 0 && (
                                  <div className="flex flex-wrap gap-2 mt-1.5">
                                    {ani.streamingLinks.map((lnk, lnkIdx) => (
                                      <a
                                        key={`${ani.id}-${lnk.url}-${lnkIdx}`}
                                        href={lnk.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-0.5"
                                      >
                                        <span>{lnk.label}</span>
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runIntelligentScout(
                                      `Scout "${ani.title}" anime: next episode release date, countdown, official streaming links (Crunchyroll/Netflix/Muse), manga status, and any season/cour leaks or rumors.`,
                                      'anime'
                                    )
                                  }
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-[var(--accent-text)] whitespace-nowrap"
                                >
                                  Scout Leaks &amp; Watch
                                </button>
                                <a
                                  href={ani.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <span>AniList</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                )}

                {/* 5. GAMES: SWITCH / SWITCH 2 / PC / PS5 / HANDHELD / DLC / RUMORS */}
                {category === 'games' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredGames.length === 0 ? (
                      <div className="md:col-span-2 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                        <div>No game releases or updates matched this filter.</div>
                        {(subfilter !== 'all' || searchInput || activeQuery) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSubfilter('all');
                              setSearchInput('');
                              setActiveQuery('');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-[var(--accent-text)] font-semibold"
                          >
                            Clear filters
                          </button>
                        )}
                      </div>
                    ) : (
                      filteredGames.map((game) => {
                        const kindLabel =
                          game.kind === 'rumor'
                            ? 'Rumor / Leak'
                            : game.kind === 'update-dlc'
                            ? 'Update / DLC'
                            : game.kind === 'freebie'
                            ? 'Freebie'
                            : 'Release / News';
                        return (
                          <article
                            key={game.id}
                            className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-3.5 flex gap-3"
                          >
                            <MediaThumb
                              src={game.imageUrl}
                              alt={game.title}
                              aspectClass="w-20 h-20"
                              fallbackIcon={<Gamepad2 className="w-6 h-6" />}
                            />
                            <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  <span className="font-semibold text-[var(--accent-text)]">
                                    {game.platform}
                                  </span>
                                  <span aria-hidden="true" className="text-slate-400">·</span>
                                  <span
                                    className={`font-semibold ${
                                      game.kind === 'rumor'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : game.kind === 'freebie'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : game.kind === 'update-dlc'
                                        ? 'text-sky-600 dark:text-sky-400'
                                        : 'text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    {kindLabel}
                                  </span>
                                </div>
                                <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug mt-0.5 line-clamp-2">
                                  {game.title}
                                </h3>
                                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                                  {game.source} · {game.dateHint}
                                </div>
                                {game.summary && (
                                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-1 leading-relaxed">
                                    {game.summary}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runIntelligentScout(
                                      `Deep dive into "${game.title}" (${game.platform}): patch notes, DLC details, Switch 2 / PS5 / PC / Handheld performance notes, release dates, and related rumors.`,
                                      'games'
                                    )
                                  }
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-[var(--accent-text)] whitespace-nowrap"
                                >
                                  Scout Details
                                </button>
                                <a
                                  href={game.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <span>Read</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Right Sidebar: Rumors, Updates & Nook-and-Cranny Web Radar (4 cols on XL) */}
              <aside className="xl:col-span-4 space-y-3">
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Rumors, Leaks &amp; Web Intel
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        const preset = AI_SCOUT_PRESETS.find((p) => p.categoryHint === category);
                        if (preset) void runIntelligentScout(preset.prompt, preset.categoryHint);
                      }}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-0.5"
                    >
                      <span>Summarize All</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {(currentFeed?.intel || []).length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Tap Refresh or run AI Deep Scout to pull fresh rumors and announcements.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {(currentFeed?.intel || []).map((item) => (
                        <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                          <div className="text-[11px] font-medium text-[var(--accent-text)]">
                            {item.tag} · {item.source}
                          </div>
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-slate-900 dark:text-white hover:text-[var(--accent-text)] leading-snug flex items-start justify-between gap-1.5"
                          >
                            <span className="line-clamp-2">{item.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 text-slate-400" />
                          </a>
                          {item.snippet && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                              {item.snippet}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </aside>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
