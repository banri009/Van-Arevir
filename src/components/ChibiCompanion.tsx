import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Brain,
  Check,
  ClipboardPaste,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  Flame,
  FolderOpen,
  Heart,
  KeyRound,
  MessageCircle,
  Moon,
  Pencil,
  Power,
  RotateCcw,
  RotateCw,
  Settings2,
  Sparkles,
  Square,
  Swords,
  Trash2,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  ApiFormat,
  AppSettings,
  AppTab,
  ChatMessage,
  ChibiBuddyConfig,
  ChibiCharacterId,
  ChibiChatMessage,
  ChibiColorPalette,
  ChibiCompanionConfig,
  ChibiFrequency,
  ChibiPose,
} from '../types/chat';
import { compressImageFile, sendChatRequest, testApiEndpoint } from '../utils/aiClient';
import { copyTextToClipboard } from '../utils/clipboard';
import { DEFAULT_CHIBI_BUDDY_CONFIG, DEFAULT_CHIBI_CONFIG } from '../utils/storage';
import { AppleSwitch } from './AppleSwitch';
import { ChibiCharacterSvg, FlyingBookSprite } from './ChibiCharacterSvg';

export interface ChibiAppContext {
  activeTab: AppTab;
  activityLabel: string;
  recentQuery: string;
  eventNonce: number;
}

interface ChibiCompanionProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  appContext: ChibiAppContext;
  onTriggerScreenPrank: (effect: 'none' | 'shake' | 'tilt') => void;
  openSetupNonce?: number;
}

type PrankKind = 'none' | 'stickers' | 'crack' | 'tilt' | 'smudge';
type DrawerTab = 'chat' | 'girls' | 'poses' | 'api';
type TalkTarget = 'mika' | 'yuki' | 'both';

interface StickerItem {
  id: string;
  xPct: number;
  yPct: number;
  rotate: number;
  text: string;
  bgClass: string;
}

interface ActorRuntime {
  pose: ChibiPose;
  x: number;
  y: number;
  facing: 'left' | 'right';
  wallSide: 'left' | 'right' | null;
  climbDir: 'up' | 'down';
  vx: number;
  vy: number;
}

interface FlyingBookState {
  active: boolean;
  x: number;
  y: number;
  landed: boolean;
}

interface ImpactBurst {
  x: number;
  y: number;
  label: string;
}

interface ApiHealthState {
  state: 'ok' | 'exhausted' | 'error';
  reason: string;
  consecutiveFails: number;
}

const SPRITE_SIZE = 92;

const STICKER_PHRASES = [
  'LOOK AT US!!',
  'NO WORK ONLY PLAY >:3',
  'WHATCHA SEARCHING?!',
  'BOOK INCOMING!!',
  'POKE POKE!',
  'CHAOS TIME!!',
];

const PALETTE_SWATCHES: Array<{ id: ChibiColorPalette; label: string; dot: string }> = [
  { id: 'crimson', label: 'Crimson', dot: 'bg-rose-600' },
  { id: 'cyber', label: 'Cyber', dot: 'bg-cyan-500' },
  { id: 'violet', label: 'Violet', dot: 'bg-violet-600' },
  { id: 'sunny', label: 'Sunny', dot: 'bg-amber-500' },
];

const PERSONALITY_PRESETS: Array<{ label: string; text: string }> = [
  {
    label: 'Bratty Teaser',
    text: 'Playful, nosy, slightly bratty chibi who teases you about everything you search, complains if ignored, and brags loudly when praised.',
  },
  {
    label: 'Bookworm Rival',
    text: 'Sharp-tongued, competitive chibi scholar who judges your prompts, throws books when annoyed, and secretly roots for you to succeed.',
  },
  {
    label: 'Chaotic Gremlin',
    text: 'Hyperactive, mischievous mini chaos sprite who loves pranks, screen stickers, wild dares, and dragging the other girl into trouble.',
  },
  {
    label: 'Sweet & Clingy',
    text: 'Affectionate, cheerful chibi companion who cheers you on, asks curious questions about your day, and pouts when left alone.',
  },
  {
    label: 'Calm Observer',
    text: 'Dry-humored, deadpan mini roommate who watches your screen quietly, drops witty one-liners, and keeps cool during clashes.',
  },
];

const POSE_BUTTONS: Array<{ id: ChibiPose; label: string }> = [
  { id: 'idle', label: 'Idle (Still)' },
  { id: 'walk', label: 'Walk' },
  { id: 'climb', label: 'Climb Wall' },
  { id: 'run', label: 'Run' },
  { id: 'mad', label: 'Attack' },
  { id: 'protection', label: 'Guard' },
  { id: 'smile', label: 'Talk / Happy' },
  { id: 'sleep', label: 'Nap' },
  { id: 'closeup', label: 'Close-Up' },
];

const POSE_COMIC_SFX: Partial<Record<ChibiPose, string>> = {
  mad: '*ATTACK!*',
  climb: '*CLIMB!*',
  run: '*DASH!*',
  protection: '*GUARD!*',
  smile: '*HAPPY!*',
  sleep: '*ZZZ...*',
  closeup: '*STARE!*',
};

function isApiExhaustedError(rawMsg: string): boolean {
  const m = rawMsg.toLowerCase();
  return (
    /\b429\b|\b402\b/.test(m) ||
    m.includes('rate limit') ||
    m.includes('ratelimit') ||
    m.includes('quota') ||
    m.includes('exhaust') ||
    m.includes('resource_exhausted') ||
    m.includes('insufficient_quota') ||
    m.includes('limit exceeded') ||
    m.includes('too many requests') ||
    m.includes('billing') ||
    m.includes('credit') ||
    m.includes('payment required') ||
    m.includes('free tier') ||
    m.includes('daily limit') ||
    m.includes('usage limit') ||
    m.includes('exceeded')
  );
}

function parseChibiAiTags(raw: string): {
  cleanText: string;
  pose?: ChibiPose;
  wantPrank: boolean;
  wantClash: boolean;
  wantChase: boolean;
  newMemory?: string;
} {
  let text = raw.trim();
  let pose: ChibiPose | undefined;
  let wantPrank = false;
  let wantClash = false;
  let wantChase = false;
  let newMemory: string | undefined;

  const poseMatch = text.match(
    /\[POSE:(idle|walk|climb|sleep|mad|smile|run|protection|closeup)\]/i
  );
  if (poseMatch) {
    pose = poseMatch[1].toLowerCase() as ChibiPose;
    text = text.replace(poseMatch[0], '').trim();
  }

  if (/\[PRANK\]/i.test(text)) {
    wantPrank = true;
    text = text.replace(/\[PRANK\]/gi, '').trim();
  }

  if (/\[CLASH\]/i.test(text)) {
    wantClash = true;
    text = text.replace(/\[CLASH\]/gi, '').trim();
  }

  if (/\[CHASE\]/i.test(text)) {
    wantChase = true;
    text = text.replace(/\[CHASE\]/gi, '').trim();
  }

  const memMatch = text.match(/\[MEM:([^\]]+)\]/i);
  if (memMatch) {
    newMemory = memMatch[1].trim();
    text = text.replace(memMatch[0], '').trim();
  }

  return { cleanText: text || raw.trim(), pose, wantPrank, wantClash, wantChase, newMemory };
}

export const ChibiCompanion: React.FC<ChibiCompanionProps> = ({
  settings,
  onUpdateSettings,
  appContext,
  onTriggerScreenPrank,
  openSetupNonce = 0,
}) => {
  const chibi: ChibiCompanionConfig = useMemo(
    () => settings.chibi || DEFAULT_CHIBI_CONFIG,
    [settings.chibi]
  );
  const buddy: ChibiBuddyConfig = useMemo(
    () => chibi.buddy || DEFAULT_CHIBI_BUDDY_CONFIG,
    [chibi.buddy]
  );

  // Synchronous ref prevents stale closures from overwriting back-to-back character messages!
  const latestChibiRef = useRef<ChibiCompanionConfig>(chibi);
  latestChibiRef.current = chibi;

  const mikaName = chibi.name.trim() || 'Mika';
  const yukiName = buddy.name.trim() || 'Yuki';
  const buddyPalette: ChibiColorPalette = buddy.palette || 'cyber';
  const buddyFrequency: ChibiFrequency = buddy.frequency || 'normal';
  const buddyAllowMischief = buddy.allowMischief ?? true;

  const patchChibi = useCallback(
    (patch: Partial<ChibiCompanionConfig>) => {
      const curr = latestChibiRef.current;
      const next: ChibiCompanionConfig = {
        ...curr,
        ...patch,
      };
      latestChibiRef.current = next;
      onUpdateSettings({ chibi: next });
    },
    [onUpdateSettings]
  );

  const patchBuddy = useCallback(
    (patch: Partial<ChibiBuddyConfig>) => {
      const curr = latestChibiRef.current;
      const currBuddy = curr.buddy || DEFAULT_CHIBI_BUDDY_CONFIG;
      const next: ChibiCompanionConfig = {
        ...curr,
        buddy: {
          ...currBuddy,
          ...patch,
        },
      };
      latestChibiRef.current = next;
      onUpdateSettings({ chibi: next });
    },
    [onUpdateSettings]
  );

  const appendMessagesAtomic = useCallback(
    (target: ChibiCharacterId, newMsgs: ChibiChatMessage[], nextMemory?: string) => {
      const curr = latestChibiRef.current;
      const currBuddy = curr.buddy || DEFAULT_CHIBI_BUDDY_CONFIG;

      const mergeUnique = (existing: ChibiChatMessage[], additions: ChibiChatMessage[]) => {
        const seen = new Set(existing.map((m) => m.id));
        const filtered = additions.filter((m) => !seen.has(m.id));
        return [...existing, ...filtered].slice(-80);
      };

      if (target === 'yuki') {
        const next: ChibiCompanionConfig = {
          ...curr,
          buddy: {
            ...currBuddy,
            messages: mergeUnique(currBuddy.messages, newMsgs),
            ...(nextMemory !== undefined ? { memory: nextMemory } : {}),
          },
        };
        latestChibiRef.current = next;
        onUpdateSettings({ chibi: next });
      } else {
        const next: ChibiCompanionConfig = {
          ...curr,
          messages: mergeUnique(curr.messages, newMsgs),
          ...(nextMemory !== undefined ? { memory: nextMemory } : {}),
        };
        latestChibiRef.current = next;
        onUpdateSettings({ chibi: next });
      }
    },
    [onUpdateSettings]
  );

  const [actors, setActors] = useState<Record<ChibiCharacterId, ActorRuntime>>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 390;
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    const floorY = Math.max(96, h - 168);
    return {
      mika: {
        pose: 'walk',
        x: Math.max(24, Math.min(w - 120, Math.round(w * 0.22))),
        y: floorY,
        facing: 'right',
        wallSide: null,
        climbDir: 'up',
        vx: 72,
        vy: 0,
      },
      yuki: {
        pose: 'idle',
        x: Math.max(24, Math.min(w - 108, Math.round(w * 0.68))),
        y: floorY,
        facing: 'left',
        wallSide: null,
        climbDir: 'up',
        vx: -76,
        vy: 0,
      },
    };
  });

  const actorsRef = useRef(actors);
  actorsRef.current = actors;

  const [bubbles, setBubbles] = useState<Record<ChibiCharacterId, string>>({
    mika: '',
    yuki: '',
  });
  const bubbleTimersRef = useRef<Record<ChibiCharacterId, number | null>>({
    mika: null,
    yuki: null,
  });

  const [flyingBook, setFlyingBook] = useState<FlyingBookState | null>(null);
  const [impactBurst, setImpactBurst] = useState<ImpactBurst | null>(null);
  const interactionLockUntilRef = useRef<number>(0);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('chat');
  const [talkTarget, setTalkTarget] = useState<TalkTarget>('both');
  const [poseInspectTarget, setPoseInspectTarget] = useState<ChibiCharacterId>('mika');
  const [memoryFolderTab, setMemoryFolderTab] = useState<ChibiCharacterId>('mika');

  const [chatInput, setChatInput] = useState('');
  const [isAiBusy, setIsAiBusy] = useState(false);
  const [thinkingActor, setThinkingActor] = useState<ChibiCharacterId | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  // API Health & Exhaustion tracking
  const [apiHealth, setApiHealth] = useState<ApiHealthState>({
    state: 'ok',
    reason: '',
    consecutiveFails: 0,
  });

  // Screen mischief state
  const [prank, setPrank] = useState<PrankKind>('none');
  const [stickers, setStickers] = useState<StickerItem[]>([]);
  const [smudges, setSmudges] = useState<Array<{ id: string; xPct: number; yPct: number; color: string }>>([]);

  // Setup UI helpers
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [notice, setNotice] = useState('');

  const dragRef = useRef<{
    actorId: ChibiCharacterId | null;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ actorId: null, moved: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const abortRef = useRef<AbortController | null>(null);
  const lastAutoReactRef = useRef<Record<ChibiCharacterId, number>>({ mika: 0, yuki: 0 });
  const lastPoseSwitchRef = useRef<Record<ChibiCharacterId, number>>({ mika: 0, yuki: 0 });
  const lastMischiefTimeRef = useRef<number>(0);
  const lastHandledNonceRef = useRef<number>(0);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Clear exhausted warning automatically when user switches API source / key / model
  useEffect(() => {
    setApiHealth({ state: 'ok', reason: '', consecutiveFails: 0 });
  }, [chibi.apiSource, chibi.apiKey, chibi.baseUrl, chibi.model, settings.activeProfileId, settings.apiKey]);

  const setActorPose = useCallback(
    (id: ChibiCharacterId, nextPose: ChibiPose, opts?: { wallSide?: 'left' | 'right' | null }) => {
      setActors((prev) => {
        const cur = prev[id];
        const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const maxX = Math.max(8, vw - SPRITE_SIZE);
        const maxY = Math.max(90, vh - 168);

        let nextX = cur.x;
        let nextY = cur.y;
        let wallSide = opts?.wallSide !== undefined ? opts.wallSide : cur.wallSide;
        let climbDir = cur.climbDir;

        if (nextPose === 'climb') {
          wallSide = wallSide || (cur.x < vw / 2 ? 'left' : 'right');
          nextX = wallSide === 'left' ? 0 : maxX;
          nextY = Math.min(maxY - 12, Math.max(96, cur.y));
          climbDir = cur.y > vh * 0.5 ? 'up' : 'down';
        } else {
          if (cur.pose === 'climb') {
            nextX = cur.wallSide === 'left' ? 24 : Math.max(16, maxX - 24);
          }
          wallSide = null;
        }

        return {
          ...prev,
          [id]: {
            ...cur,
            pose: nextPose,
            x: nextX,
            y: nextY,
            wallSide,
            climbDir,
          },
        };
      });
    },
    []
  );

  useEffect(() => {
    if (openSetupNonce > 0) {
      setDrawerTab('girls');
      setDrawerOpen(true);
    }
  }, [openSetupNonce]);

  const showBubbleFor = useCallback((id: ChibiCharacterId, text: string, durationMs = 6500) => {
    const existing = bubbleTimersRef.current[id];
    if (existing !== null) {
      window.clearTimeout(existing);
      bubbleTimersRef.current[id] = null;
    }
    setBubbles((prev) => ({ ...prev, [id]: text }));
    if (durationMs > 0) {
      bubbleTimersRef.current[id] = window.setTimeout(() => {
        setBubbles((prev) => ({ ...prev, [id]: '' }));
        bubbleTimersRef.current[id] = null;
      }, durationMs);
    }
  }, []);

  const clearAllPranks = useCallback(() => {
    setPrank('none');
    setStickers([]);
    setSmudges([]);
    onTriggerScreenPrank('none');
  }, [onTriggerScreenPrank]);

  const triggerRandomPrank = useCallback(
    (forcedKind?: PrankKind, culprit: ChibiCharacterId = 'mika') => {
      const curr = latestChibiRef.current;
      const currBuddy = curr.buddy || DEFAULT_CHIBI_BUDDY_CONFIG;
      const culpritAllowed =
        culprit === 'yuki' ? (currBuddy.allowMischief ?? true) : curr.allowMischief;
      if (!culpritAllowed && !forcedKind) return;

      lastMischiefTimeRef.current = Date.now();
      const kinds: PrankKind[] = ['stickers', 'crack', 'tilt', 'smudge'];
      const chosen = forcedKind || kinds[Math.floor(Math.random() * kinds.length)];
      setActorPose(culprit, 'mad');
      setPrank(chosen);

      if (chosen === 'stickers') {
        const bgPool = [
          'bg-rose-500 text-white border-slate-900',
          'bg-amber-400 text-slate-950 border-slate-900',
          'bg-cyan-400 text-slate-950 border-slate-900',
          'bg-violet-500 text-white border-slate-900',
        ];
        setStickers(
          Array.from({ length: 3 }).map((_, idx) => ({
            id: `stk-${Date.now()}-${idx}`,
            xPct: 14 + ((idx * 29 + Math.floor(Math.random() * 14)) % 68),
            yPct: 16 + ((idx * 24 + Math.floor(Math.random() * 16)) % 58),
            rotate: Math.round((Math.random() - 0.5) * 26),
            text: STICKER_PHRASES[(idx + Math.floor(Math.random() * 6)) % STICKER_PHRASES.length],
            bgClass: bgPool[idx % bgPool.length],
          }))
        );
      } else if (chosen === 'smudge') {
        const colors = ['bg-rose-500/45', 'bg-cyan-400/45', 'bg-amber-400/45'];
        setSmudges(
          Array.from({ length: 5 }).map((_, idx) => ({
            id: `smg-${Date.now()}-${idx}`,
            xPct: 12 + Math.floor(Math.random() * 72),
            yPct: 15 + Math.floor(Math.random() * 66),
            color: colors[idx % colors.length],
          }))
        );
      } else if (chosen === 'tilt') {
        onTriggerScreenPrank('tilt');
      } else if (chosen === 'crack') {
        onTriggerScreenPrank('shake');
      }
    },
    [onTriggerScreenPrank, setActorPose]
  );

  // Auto-expire pranks after 22s
  useEffect(() => {
    if (prank === 'none') return;
    const t = window.setTimeout(() => clearAllPranks(), 22000);
    return () => window.clearTimeout(t);
  }, [prank, clearAllPranks]);

  // Shared Companion API settings
  const resolvedApiSettings = useMemo((): AppSettings | null => {
    if (chibi.apiSource === 'main') {
      return settings.apiKey.trim() ? settings : null;
    }
    if (chibi.apiSource !== 'custom') {
      const profile = settings.profiles.find((p) => p.id === chibi.apiSource);
      if (profile && profile.apiKey.trim()) {
        return {
          ...settings,
          apiKey: profile.apiKey,
          baseUrl: profile.baseUrl,
          apiFormat: profile.apiFormat,
          model: profile.model,
        };
      }
    }
    if (!chibi.apiKey.trim()) return null;
    return {
      ...settings,
      apiKey: chibi.apiKey.trim(),
      baseUrl: chibi.baseUrl.trim() || 'https://api.openai.com/v1',
      apiFormat: chibi.apiFormat || 'openai',
      model: chibi.model.trim() || 'gpt-4o-mini',
    };
  }, [chibi.apiFormat, chibi.apiKey, chibi.apiSource, chibi.baseUrl, chibi.model, settings]);

  // Pure visual Clash / Chase animation (NO hardcoded canned dialogue!)
  const startGirlsInteraction = useCallback(
    (mode: 'clash' | 'play') => {
      const curr = latestChibiRef.current;
      const currBuddy = curr.buddy || DEFAULT_CHIBI_BUDDY_CONFIG;
      if (!curr.enabled || !currBuddy.enabled) return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const fightY = Math.max(110, vh - 172);
      const leftX = Math.max(18, Math.round(vw * 0.22));
      const rightX = Math.min(vw - SPRITE_SIZE - 18, Math.round(vw * 0.78 - SPRITE_SIZE));

      interactionLockUntilRef.current = Date.now() + 4400;

      if (mode === 'play') {
        setActors((prev) => ({
          mika: { ...prev.mika, pose: 'run', x: leftX, y: fightY, facing: 'right', wallSide: null, vx: 130 },
          yuki: { ...prev.yuki, pose: 'run', x: rightX, y: fightY, facing: 'left', wallSide: null, vx: -130 },
        }));
        window.setTimeout(() => {
          setActors((prev) => ({
            mika: { ...prev.mika, pose: 'smile' },
            yuki: { ...prev.yuki, pose: 'smile' },
          }));
        }, 1800);
        window.setTimeout(() => {
          setActors((prev) => ({
            mika: { ...prev.mika, pose: 'idle' },
            yuki: { ...prev.yuki, pose: 'idle' },
          }));
        }, 3800);
        return;
      }

      // CLASH / FLYING BOOK ANIMATION
      setActors((prev) => ({
        mika: { ...prev.mika, pose: 'mad', x: leftX, y: fightY, facing: 'right', wallSide: null },
        yuki: { ...prev.yuki, pose: 'protection', x: rightX, y: fightY, facing: 'left', wallSide: null },
      }));

      window.setTimeout(() => {
        setActors((prev) => ({
          mika: { ...prev.mika, pose: 'protection', facing: 'right' },
          yuki: { ...prev.yuki, pose: 'mad', facing: 'left' },
        }));

        const startX = rightX + 12;
        const endX = leftX + 40;
        const startY = fightY + 18;
        const t0 = performance.now();
        const flightMs = 620;

        const stepBook = (now: number) => {
          const p = Math.min(1, (now - t0) / flightMs);
          const bx = startX + (endX - startX) * p;
          const arc = Math.sin(p * Math.PI) * 52;
          const by = startY - arc;
          setFlyingBook({ active: true, x: bx, y: by, landed: p >= 1 });

          if (p < 1) {
            requestAnimationFrame(stepBook);
          } else {
            setImpactBurst({ x: endX + 10, y: fightY + 10, label: 'BONK!!' });
            onTriggerScreenPrank('shake');
            if ((curr.allowMischief || (currBuddy.allowMischief ?? true)) && Math.random() < 0.45) {
              triggerRandomPrank(Math.random() < 0.5 ? 'crack' : 'stickers', 'yuki');
            }
            window.setTimeout(() => setImpactBurst(null), 900);
            window.setTimeout(() => setFlyingBook(null), 650);
          }
        };
        requestAnimationFrame(stepBook);
      }, 720);

      window.setTimeout(() => {
        setActors((prev) => ({
          mika: { ...prev.mika, pose: 'mad' },
          yuki: { ...prev.yuki, pose: 'smile' },
        }));
      }, 1700);

      window.setTimeout(() => {
        setActors((prev) => ({
          mika: { ...prev.mika, pose: 'idle' },
          yuki: { ...prev.yuki, pose: 'idle' },
        }));
      }, 3900);
    },
    [onTriggerScreenPrank, triggerRandomPrank]
  );

  // Real AI API caller (no pre-programmed speech, tracks anti-repetition & API exhaustion!)
  const callCharacterAi = useCallback(
    async (
      speaker: ChibiCharacterId,
      userPrompt: string | null,
      triggerReason: 'banter' | 'autonomous' | 'reply-to-other' | 'clash-banter',
      otherLine?: string
    ): Promise<string | null> => {
      if (!resolvedApiSettings || isAiBusy) return null;
      if (triggerReason !== 'banter' && apiHealth.state === 'exhausted') return null;

      const curr = latestChibiRef.current;
      const currBuddy = curr.buddy || DEFAULT_CHIBI_BUDDY_CONFIG;
      const isYuki = speaker === 'yuki';
      const selfName = isYuki ? currBuddy.name.trim() || 'Yuki' : curr.name.trim() || 'Mika';
      const otherName = isYuki ? curr.name.trim() || 'Mika' : currBuddy.name.trim() || 'Yuki';
      const selfPersonality = isYuki ? currBuddy.personality : curr.personality;
      const selfMemory = isYuki ? currBuddy.memory : curr.memory;
      const selfAutoMem = isYuki ? currBuddy.autoRemember : curr.autoRemember;
      const selfAllowMischief = isYuki ? (currBuddy.allowMischief ?? true) : curr.allowMischief;

      // Gather recent lines across BOTH girls so AI never repeats topics or phrases
      const combinedRecent = [...curr.messages, ...currBuddy.messages]
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-10);
      const recentSaidLines = combinedRecent
        .filter((m) => m.role === 'assistant' && m.content)
        .slice(-6)
        .map((m) => `${m.speakerName || selfName}: "${m.content}"`)
        .join('\n');

      setIsAiBusy(true);
      setThinkingActor(speaker);
      const controller = new AbortController();
      abortRef.current = controller;

      const systemPrompt = `You are ${selfName}, a tiny animated pixel-art chibi girl living inside the user's app screen${
        curr.enabled && currBuddy.enabled ? ` alongside ${otherName}` : ''
      }.
YOUR PERSONALITY: ${selfPersonality}

YOUR OWN STORED MEMORY FOLDER (${selfName}'s private memories about the user):
${selfMemory.trim() || '(Empty so far — pay attention to the user and ask genuine questions!)'}

CURRENT SCREEN CONTEXT:
- Tab: ${appContext.activeTab} (${appContext.activityLabel})
- Typed/Searched: ${appContext.recentQuery || '(none)'}
${otherLine ? `\n${otherName.toUpperCase()} JUST SAID: "${otherLine}" — respond directly to ${otherName}!` : ''}

RECENT LINES ALREADY SPOKEN (NEVER repeat these phrases, jokes, or exact actions):
${recentSaidLines || '(Fresh conversation)'}

INSTRUCTIONS:
1. Write a completely fresh, spontaneous, natural reply in 1-2 expressive sentences (max ~45 words). Never repeat canned catchphrases.
2. ${
        triggerReason === 'autonomous'
          ? `Start a new natural thought or playful remark to ${otherName} or ask the user something specific about what they are doing right now.`
          : triggerReason === 'clash-banter'
          ? `You and ${otherName} just clashed / played! React in the heat of the moment in character.`
          : `Reply directly to the conversation above in character.`
      }
3. Optional control tags at the very start of your reply:
   - [POSE:idle], [POSE:walk], [POSE:climb], [POSE:sleep], [POSE:mad], [POSE:smile], [POSE:run], [POSE:protection], or [POSE:closeup]
   - [CLASH] (to start a book-throwing fight with ${otherName})
   - [CHASE] (to chase/play tag with ${otherName})
   - ${selfAllowMischief ? '[PRANK] (to pull a cheeky screen prank like stickers or tilting the screen!)' : ''}
   - [MEM:short fact] (save a genuine fact about the user into your memory folder).`;

      const historyMsgs: ChatMessage[] = combinedRecent.slice(-8).map((m) => ({
        id: m.id,
        role: m.role,
        content:
          m.role === 'assistant' && m.speakerName ? `${m.speakerName}: ${m.content}` : m.content,
        timestamp: m.timestamp,
      }));

      const triggerMessage: ChatMessage = {
        id: `trig-${Date.now()}`,
        role: 'user',
        content:
          userPrompt ||
          (otherLine
            ? `${otherName} said: "${otherLine}". Reply back naturally!`
            : triggerReason === 'clash-banter'
            ? `[You and ${otherName} just started a playful brawl/chase on screen! Say something live!]`
            : `[Spontaneously speak up to the user or ${otherName} based on what's happening now.]`),
        timestamp: Date.now(),
      };

      const aiSettings: AppSettings = {
        ...resolvedApiSettings,
        systemPrompt,
        webSearchEnabled: false,
        thinkingEffort: 'minimal',
      };

      try {
        const res = await sendChatRequest(
          userPrompt ? [...historyMsgs, triggerMessage] : [...historyMsgs.slice(-6), triggerMessage],
          aiSettings,
          { signal: controller.signal, onUpdate: () => {} },
          ''
        );

        setApiHealth({ state: 'ok', reason: '', consecutiveFails: 0 });

        const parsed = parseChibiAiTags(res.content);
        if (parsed.pose) setActorPose(speaker, parsed.pose);
        if (parsed.wantClash && curr.enabled && currBuddy.enabled) {
          startGirlsInteraction('clash');
        } else if (parsed.wantChase && curr.enabled && currBuddy.enabled) {
          startGirlsInteraction('play');
        } else if (parsed.wantPrank && selfAllowMischief) {
          triggerRandomPrank(undefined, speaker);
        }

        const assistantMsg: ChibiChatMessage = {
          id: `cmsg-${Date.now()}-${speaker}-${Math.random().toString(36).slice(2, 5)}`,
          role: 'assistant',
          speakerId: speaker,
          speakerName: selfName,
          content: parsed.cleanText,
          pose: parsed.pose,
          timestamp: Date.now(),
        };

        let nextMem = selfMemory;
        if (selfAutoMem && parsed.newMemory) {
          const line = `- ${parsed.newMemory}`;
          nextMem = nextMem.trim() ? `${nextMem.trim()}\n${line}` : line;
        }

        appendMessagesAtomic(speaker, [assistantMsg], nextMem);
        showBubbleFor(speaker, parsed.cleanText, 7000);
        return parsed.cleanText;
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          const msg = err instanceof Error ? err.message : 'Companion API request failed.';
          const hitLimit = isApiExhaustedError(msg);
          setApiHealth((prev) => {
            const fails = prev.consecutiveFails + 1;
            const exhausted = hitLimit || fails >= 2;
            return {
              state: exhausted ? 'exhausted' : 'error',
              reason: msg,
              consecutiveFails: fails,
            };
          });

          if (triggerReason === 'banter' || userPrompt) {
            appendMessagesAtomic(speaker, [
              {
                id: `cmsg-${Date.now()}-err-${Math.random().toString(36).slice(2, 5)}`,
                role: 'assistant',
                speakerId: speaker,
                speakerName: selfName,
                content: '',
                error: hitLimit
                  ? `API limit / quota exhausted (${msg}). Please swap in a new API key or profile in the API tab.`
                  : msg,
                timestamp: Date.now(),
              },
            ]);
          }
        }
        return null;
      } finally {
        setIsAiBusy(false);
        setThinkingActor(null);
        abortRef.current = null;
        setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      }
    },
    [
      apiHealth.state,
      appContext.activeTab,
      appContext.activityLabel,
      appContext.recentQuery,
      appendMessagesAtomic,
      isAiBusy,
      resolvedApiSettings,
      setActorPose,
      showBubbleFor,
      startGirlsInteraction,
      triggerRandomPrank,
    ]
  );

  // Trigger real AI banter between both girls
  const runDualBanter = useCallback(
    async (userPrompt: string | null, reason: 'banter' | 'autonomous' | 'clash-banter' = 'banter') => {
      if (!resolvedApiSettings || apiHealth.state === 'exhausted') return;
      const curr = latestChibiRef.current;
      const currBuddy = curr.buddy || DEFAULT_CHIBI_BUDDY_CONFIG;
      const starter: ChibiCharacterId = curr.enabled
        ? Math.random() < 0.55 || !currBuddy.enabled
          ? 'mika'
          : 'yuki'
        : 'yuki';
      const responder: ChibiCharacterId = starter === 'mika' ? 'yuki' : 'mika';
      const responderEnabled = responder === 'yuki' ? currBuddy.enabled : curr.enabled;

      const firstLine = await callCharacterAi(starter, userPrompt, reason);
      if (responderEnabled && firstLine) {
        window.setTimeout(() => {
          void callCharacterAi(responder, null, 'reply-to-other', firstLine);
        }, 350);
      }
    },
    [apiHealth.state, callCharacterAi, resolvedApiSettings]
  );

  // React via REAL AI to searches, chats, and tab switches (paused cleanly when API absent or exhausted)
  useEffect(() => {
    if ((!chibi.enabled && !buddy.enabled) || !resolvedApiSettings || apiHealth.state === 'exhausted') {
      return;
    }
    if (appContext.eventNonce === lastHandledNonceRef.current) return;
    lastHandledNonceRef.current = appContext.eventNonce;

    const getMinGap = (freq: ChibiFrequency) =>
      freq === 'chaotic' ? 14000 : freq === 'normal' ? 30000 : 58000;

    const now = Date.now();
    const isSearchOrPrompt = Boolean(appContext.recentQuery.trim());

    const eligible: ChibiCharacterId[] = [];
    if (chibi.enabled) {
      const gap = isSearchOrPrompt ? 6000 : getMinGap(chibi.frequency);
      if (now - lastAutoReactRef.current.mika >= gap) eligible.push('mika');
    }
    if (buddy.enabled) {
      const gap = isSearchOrPrompt ? 6000 : getMinGap(buddyFrequency);
      if (now - lastAutoReactRef.current.yuki >= gap) eligible.push('yuki');
    }
    if (eligible.length === 0) return;

    const speaker = eligible[Math.floor(Math.random() * eligible.length)];
    lastAutoReactRef.current[speaker] = now;

    const timer = window.setTimeout(() => {
      if (chibi.enabled && buddy.enabled && Math.random() < 0.45) {
        void runDualBanter(null, 'autonomous');
      } else {
        void callCharacterAi(speaker, null, 'autonomous');
      }
    }, 950);

    return () => window.clearTimeout(timer);
  }, [
    apiHealth.state,
    appContext,
    buddy.enabled,
    buddyFrequency,
    callCharacterAi,
    chibi.enabled,
    chibi.frequency,
    resolvedApiSettings,
    runDualBanter,
  ]);

  // Periodic genuine AI Girl-to-Girl conversation loop (when both girls active & API healthy)
  useEffect(() => {
    if (
      !chibi.enabled ||
      !buddy.enabled ||
      drawerOpen ||
      !resolvedApiSettings ||
      apiHealth.state === 'exhausted'
    ) {
      return;
    }

    const freqGap =
      chibi.frequency === 'chaotic' || buddyFrequency === 'chaotic'
        ? 26000
        : chibi.frequency === 'normal' && buddyFrequency === 'normal'
        ? 45000
        : 75000;

    const timer = window.setInterval(() => {
      if (isAiBusy || Date.now() < interactionLockUntilRef.current) return;
      void runDualBanter(null, 'autonomous');
    }, freqGap);

    return () => window.clearInterval(timer);
  }, [
    apiHealth.state,
    buddy.enabled,
    buddyFrequency,
    chibi.enabled,
    chibi.frequency,
    drawerOpen,
    isAiBusy,
    resolvedApiSettings,
    runDualBanter,
  ]);

  // Glitch-free delta-time movement loop (IDLE stays 100% locked/still)
  useEffect(() => {
    if ((!chibi.enabled && !buddy.enabled) || drawerOpen) return;

    let rafId = 0;
    let lastTime = performance.now();

    const stepActor = (
      id: ChibiCharacterId,
      enabled: boolean,
      cur: ActorRuntime,
      dt: number,
      vw: number,
      vh: number
    ): ActorRuntime => {
      if (!enabled || dragRef.current.actorId === id) return cur;

      if (cur.pose !== 'walk' && cur.pose !== 'run' && cur.pose !== 'climb') {
        return cur;
      }

      const maxX = Math.max(8, vw - SPRITE_SIZE);
      const maxY = Math.max(90, vh - 168);

      if (cur.pose === 'climb') {
        const wall = cur.wallSide || (cur.x < vw / 2 ? 'left' : 'right');
        const wallX = wall === 'left' ? 0 : maxX;
        const speedY = 46;
        let nextDir = cur.climbDir;
        let nextY = cur.y + (nextDir === 'up' ? -speedY : speedY) * dt;

        if (nextY <= 76) {
          nextY = 76;
          nextDir = 'down';
        } else if (nextY >= maxY) {
          return {
            ...cur,
            pose: 'walk',
            wallSide: null,
            x: wall === 'left' ? 20 : Math.max(12, maxX - 20),
            y: maxY,
            facing: wall === 'left' ? 'right' : 'left',
            vx: wall === 'left' ? 68 : -68,
          };
        }

        return {
          ...cur,
          wallSide: wall,
          climbDir: nextDir,
          x: wallX,
          y: nextY,
        };
      }

      const speed = cur.pose === 'run' ? 132 : 66;
      let vx = cur.vx >= 0 ? speed : -speed;
      let nextX = cur.x + vx * dt;
      let nextFacing: 'left' | 'right' = vx >= 0 ? 'right' : 'left';

      if (nextX <= 6) {
        nextX = 6;
        vx = speed;
        nextFacing = 'right';
      } else if (nextX >= maxX - 6) {
        nextX = maxX - 6;
        vx = -speed;
        nextFacing = 'left';
      }

      return {
        ...cur,
        x: nextX,
        y: Math.min(maxY, Math.max(82, cur.y)),
        vx,
        facing: nextFacing,
      };
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      const vw = window.innerWidth;
      const vh = window.innerHeight;

      setActors((prev) => {
        const nextMika = stepActor('mika', chibi.enabled, prev.mika, dt, vw, vh);
        const nextYuki = stepActor('yuki', buddy.enabled, prev.yuki, dt, vw, vh);
        if (nextMika === prev.mika && nextYuki === prev.yuki) return prev;
        return { mika: nextMika, yuki: nextYuki };
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [buddy.enabled, chibi.enabled, drawerOpen]);

  // Independent natural physics + active mischief triggers (ZERO scripted dialogue!)
  useEffect(() => {
    if ((!chibi.enabled && !buddy.enabled) || drawerOpen) return;

    const getCycleMs = (freq: ChibiFrequency) =>
      freq === 'chaotic' ? 7500 : freq === 'normal' ? 13500 : 22000;

    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now < interactionLockUntilRef.current || dragRef.current.actorId) return;

      // Active Mischief Trigger scaled by each active girl's frequency!
      const mikaCanMischief = chibi.enabled && chibi.allowMischief;
      const yukiCanMischief = buddy.enabled && buddyAllowMischief;
      if (
        (mikaCanMischief || yukiCanMischief) &&
        prank === 'none' &&
        now - lastMischiefTimeRef.current > 24000
      ) {
        const mischiefChance =
          (mikaCanMischief && chibi.frequency === 'chaotic') ||
          (yukiCanMischief && buddyFrequency === 'chaotic')
            ? 0.28
            : chibi.frequency === 'normal' || buddyFrequency === 'normal'
            ? 0.14
            : 0.05;

        if (Math.random() < mischiefChance) {
          const culprit: ChibiCharacterId =
            mikaCanMischief && yukiCanMischief
              ? Math.random() < 0.5
                ? 'mika'
                : 'yuki'
              : yukiCanMischief
              ? 'yuki'
              : 'mika';
          triggerRandomPrank(undefined, culprit);
          return;
        }
      }

      (['mika', 'yuki'] as ChibiCharacterId[]).forEach((id) => {
        const isEnabled = id === 'mika' ? chibi.enabled : buddy.enabled;
        if (!isEnabled) return;
        const freq = id === 'mika' ? chibi.frequency : buddyFrequency;
        if (now - lastPoseSwitchRef.current[id] < getCycleMs(freq)) return;
        lastPoseSwitchRef.current[id] = now;

        const pool: ChibiPose[] =
          freq === 'chill'
            ? ['idle', 'idle', 'walk', 'sleep', 'smile']
            : freq === 'chaotic'
            ? ['walk', 'run', 'climb', 'mad', 'smile', 'idle']
            : ['idle', 'walk', 'walk', 'climb', 'run', 'smile', 'sleep'];

        const picked = pool[Math.floor(Math.random() * pool.length)];
        setActorPose(id, picked);
      });
    }, 2500);

    return () => window.clearInterval(timer);
  }, [
    buddy.enabled,
    buddyAllowMischief,
    buddyFrequency,
    chibi.allowMischief,
    chibi.enabled,
    chibi.frequency,
    drawerOpen,
    prank,
    setActorPose,
    triggerRandomPrank,
  ]);

  // Pointer drag & click handlers (mobile-safe with pointercancel recovery)
  const makePointerHandlers = (id: ChibiCharacterId) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (actorsRef.current[id].pose === 'closeup') return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on rapid taps
      }
      const cur = actorsRef.current[id];
      dragRef.current = {
        actorId: id,
        moved: false,
        startX: e.clientX,
        startY: e.clientY,
        origX: cur.x,
        origY: cur.y,
      };
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (dragRef.current.actorId !== id) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) dragRef.current.moved = true;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextX = Math.min(vw - SPRITE_SIZE, Math.max(0, dragRef.current.origX + dx));
      const nextY = Math.min(vh - 120, Math.max(64, dragRef.current.origY + dy));
      setActors((prev) => ({
        ...prev,
        [id]: { ...prev[id], x: nextX, y: nextY, wallSide: null },
      }));
    },
    onPointerCancel: () => {
      if (dragRef.current.actorId === id) {
        dragRef.current.actorId = null;
      }
    },
    onPointerUp: () => {
      if (dragRef.current.actorId !== id) return;
      const wasMoved = dragRef.current.moved;
      dragRef.current.actorId = null;

      const cur = actorsRef.current[id];
      const vw = window.innerWidth;
      if (wasMoved) {
        if (cur.x <= 18) {
          setActorPose(id, 'climb', { wallSide: 'left' });
        } else if (cur.x >= vw - SPRITE_SIZE - 18) {
          setActorPose(id, 'climb', { wallSide: 'right' });
        }
        return;
      }

      if (cur.pose === 'closeup') {
        setActorPose(id, 'idle');
        return;
      }

      setTalkTarget(id);
      setPoseInspectTarget(id);
      setMemoryFolderTab(id);
      setDrawerTab('chat');
      setDrawerOpen(true);
    },
  });

  // Immediate optimistic message append + comic reply
  const handleSendBanter = async (customText?: string) => {
    const text = (customText ?? chatInput).trim();
    if (!text || isAiBusy) return;
    if (!customText) setChatInput('');

    // Synchronously show user message in comic chatbox with ZERO lag!
    const userTarget: ChibiCharacterId = talkTarget === 'yuki' ? 'yuki' : 'mika';
    const userMsg: ChibiChatMessage = {
      id: `cmsg-${Date.now()}-u-${Math.random().toString(36).slice(2, 5)}`,
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };
    appendMessagesAtomic(userTarget, [userMsg]);
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);

    if (!resolvedApiSettings) {
      const targetName = talkTarget === 'yuki' ? yukiName : mikaName;
      appendMessagesAtomic(userTarget, [
        {
          id: `cmsg-${Date.now()}-noapi`,
          role: 'assistant',
          speakerId: userTarget,
          speakerName: targetName,
          content: '',
          error: `No API key linked yet. Open the API tab to connect or paste a key for ${mikaName} & ${yukiName}.`,
          timestamp: Date.now(),
        },
      ]);
      return;
    }

    if (apiHealth.state === 'exhausted') {
      const targetName = talkTarget === 'yuki' ? yukiName : mikaName;
      appendMessagesAtomic(userTarget, [
        {
          id: `cmsg-${Date.now()}-exh`,
          role: 'assistant',
          speakerId: userTarget,
          speakerName: targetName,
          content: '',
          error: `Your current API key is exhausted or hit its free limit. Switch to a new key in the API tab and tap Retry!`,
          timestamp: Date.now(),
        },
      ]);
      return;
    }

    if (talkTarget === 'both') {
      await runDualBanter(text, 'banter');
    } else {
      await callCharacterAi(talkTarget, text, 'banter');
    }
  };

  const handleRetryCompanionMessage = async (msgIndex: number) => {
    if (isAiBusy) return;
    let promptText = '';
    for (let i = msgIndex; i >= 0; i--) {
      if (displayedMessages[i]?.role === 'user') {
        promptText = displayedMessages[i].content;
        break;
      }
    }
    if (!promptText) return;
    if (!resolvedApiSettings) {
      setDrawerTab('api');
      return;
    }
    setApiHealth({ state: 'ok', reason: '', consecutiveFails: 0 });
    if (talkTarget === 'both') {
      await runDualBanter(promptText, 'banter');
    } else {
      await callCharacterAi(talkTarget, promptText, 'banter');
    }
  };

  const handleCopyCompanionMessage = async (msgId: string, text: string) => {
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId((curr) => (curr === msgId ? null : curr)), 1500);
    }
  };

  const handleUploadCustomAvatar = async (
    target: ChibiCharacterId,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 480);
      if (target === 'yuki') patchBuddy({ customAvatarDataUrl: compressed.dataUrl });
      else patchChibi({ customAvatarDataUrl: compressed.dataUrl });
      setNotice('Custom chibi image saved!');
      setTimeout(() => setNotice(''), 2000);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to load image.');
      setTimeout(() => setNotice(''), 2400);
    }
  };

  const handleTestChibiKey = async () => {
    setTestingKey(true);
    setTestResult(null);
    try {
      const res = await testApiEndpoint({
        baseUrl: chibi.baseUrl,
        apiFormat: chibi.apiFormat,
        apiKey: chibi.apiKey,
        model: chibi.model,
      });
      setTestResult({ ok: res.status === 'working', msg: res.summary });
      if (res.status === 'working') {
        setApiHealth({ state: 'ok', reason: '', consecutiveFails: 0 });
      }
    } finally {
      setTestingKey(false);
    }
  };

  const displayedMessages = useMemo(() => {
    if (talkTarget === 'mika') return chibi.messages;
    if (talkTarget === 'yuki') return buddy.messages;
    return [
      ...chibi.messages.map((m) => ({
        ...m,
        speakerId: m.speakerId || ('mika' as ChibiCharacterId),
        speakerName: m.speakerName || (m.role === 'assistant' ? mikaName : undefined),
      })),
      ...buddy.messages.map((m) => ({
        ...m,
        speakerId: m.speakerId || ('yuki' as ChibiCharacterId),
        speakerName: m.speakerName || (m.role === 'assistant' ? yukiName : undefined),
      })),
    ]
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-80);
  }, [buddy.messages, chibi.messages, mikaName, talkTarget, yukiName]);

  if (!chibi.enabled && !buddy.enabled && !drawerOpen) {
    return null;
  }

  const activeFolderIsYuki = memoryFolderTab === 'yuki';
  const folderDisplayName = activeFolderIsYuki ? yukiName : mikaName;
  const folderRawName = activeFolderIsYuki ? buddy.name : chibi.name;
  const folderPersonality = activeFolderIsYuki ? buddy.personality : chibi.personality;
  const folderMemory = activeFolderIsYuki ? buddy.memory : chibi.memory;
  const folderAutoRemember = activeFolderIsYuki ? buddy.autoRemember : chibi.autoRemember;
  const folderEnabled = activeFolderIsYuki ? buddy.enabled : chibi.enabled;
  const folderFrequency: ChibiFrequency = activeFolderIsYuki ? buddyFrequency : chibi.frequency;
  const folderAllowMischief = activeFolderIsYuki ? buddyAllowMischief : chibi.allowMischief;
  const folderPalette: ChibiColorPalette = activeFolderIsYuki ? buddyPalette : chibi.palette;
  const folderAvatar = activeFolderIsYuki ? buddy.customAvatarDataUrl : chibi.customAvatarDataUrl;
  const folderMsgs = activeFolderIsYuki ? buddy.messages : chibi.messages;

  const renderFloatingActor = (id: ChibiCharacterId, enabled: boolean, name: string) => {
    if (!enabled || drawerOpen) return null;
    const actor = actors[id];
    const isCloseup = actor.pose === 'closeup';
    const bubbleText = bubbles[id];
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const bubbleOnLeft = actor.x > vw * 0.5;
    const handlers = makePointerHandlers(id);

    return (
      <div
        key={id}
        style={
          isCloseup
            ? {
                left: id === 'yuki' ? '58%' : '42%',
                bottom: '76px',
                transform: 'translateX(-50%)',
              }
            : { left: `${actor.x}px`, top: `${actor.y}px` }
        }
        className="fixed z-[60] pointer-events-none select-none touch-none"
      >
        {/* Comic-Style Floating Speech Bubble */}
        {bubbleText && (
          <div
            className={`pointer-events-auto relative mb-2.5 max-w-[225px] sm:max-w-[260px] rounded-2xl bg-[#FFFDF5] dark:bg-[#171C28] border-2 border-slate-900 dark:border-amber-100/90 px-3 py-2 shadow-[3px_3px_0px_#0f172a] dark:shadow-[3px_3px_0px_#000000] text-xs leading-snug text-slate-900 dark:text-slate-100 ${
              isCloseup
                ? 'mx-auto text-center'
                : bubbleOnLeft
                ? '-translate-x-[128px]'
                : 'translate-x-1'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setTalkTarget(id);
                  setDrawerTab('chat');
                  setDrawerOpen(true);
                }}
                className="text-left flex-1 font-semibold"
              >
                <span
                  className={`inline-block mr-1.5 px-1.5 py-0.5 rounded-md border border-slate-900 text-[10px] font-black uppercase tracking-wide text-white shadow-[1px_1px_0px_#0f172a] ${
                    id === 'yuki' ? 'bg-sky-500' : 'bg-rose-500'
                  }`}
                >
                  {name}!
                </span>
                <span>{bubbleText}</span>
              </button>
              <button
                type="button"
                onClick={() => setBubbles((prev) => ({ ...prev, [id]: '' }))}
                aria-label={`Close ${name} bubble`}
                className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {/* Comic Speech Tail */}
            <span
              aria-hidden="true"
              className={`absolute -bottom-[7px] w-3 h-3 rotate-45 bg-[#FFFDF5] dark:bg-[#171C28] border-r-2 border-b-2 border-slate-900 dark:border-amber-100/90 ${
                isCloseup ? 'left-1/2 -translate-x-1/2' : bubbleOnLeft ? 'right-6' : 'left-6'
              }`}
            />
          </div>
        )}

        <div
          onPointerDown={handlers.onPointerDown}
          onPointerMove={handlers.onPointerMove}
          onPointerCancel={handlers.onPointerCancel}
          onPointerUp={handlers.onPointerUp}
          role="button"
          tabIndex={0}
          aria-label={`${name} companion — tap to talk`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              setTalkTarget(id);
              setDrawerOpen(true);
            }
          }}
          className="pointer-events-auto cursor-grab active:cursor-grabbing inline-flex flex-col items-center focus:outline-none"
        >
          <ChibiCharacterSvg
            characterId={id}
            pose={actor.pose}
            palette={id === 'yuki' ? buddyPalette : chibi.palette}
            facing={actor.facing}
            wallSide={actor.wallSide}
            climbDirection={actor.climbDir}
            size={isCloseup ? 184 : SPRITE_SIZE}
            isSpeaking={Boolean(bubbleText)}
            customAvatarDataUrl={id === 'yuki' ? buddy.customAvatarDataUrl : chibi.customAvatarDataUrl}
          />
          {isCloseup && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActorPose(id, 'idle');
                setBubbles((prev) => ({ ...prev, [id]: '' }));
              }}
              className="mt-1 min-h-[32px] px-3 rounded-xl bg-slate-900 text-white border-2 border-white text-[11px] font-black shadow-[2px_2px_0px_#000]"
            >
              Back Down
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Playful Screen Prank Layers */}
      {(chibi.enabled || buddy.enabled) && prank === 'crack' && (
        <div className="fixed inset-0 z-[55] pointer-events-none">
          <svg
            viewBox="0 0 260 260"
            className="absolute top-0 right-0 w-56 h-56 opacity-75 drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]"
          >
            <g stroke="rgba(255,255,255,0.85)" strokeWidth="2.2" fill="none" strokeLinecap="round">
              <path d="M235 28 L190 66 L152 84 L118 124" />
              <path d="M190 66 L186 112 L172 152" />
              <path d="M190 66 L236 96" />
              <path d="M152 84 L114 70 L82 86" />
              <path d="M210 46 L160 32 L124 42" />
              <circle cx="212" cy="48" r="5" fill="rgba(255,255,255,0.5)" />
            </g>
          </svg>
        </div>
      )}

      {(chibi.enabled || buddy.enabled) && prank === 'smudge' && (
        <div className="fixed inset-0 z-[55] pointer-events-none">
          {smudges.map((s) => (
            <div
              key={s.id}
              style={{ left: `${s.xPct}%`, top: `${s.yPct}%` }}
              className={`absolute w-20 h-20 rounded-full blur-md ${s.color}`}
            />
          ))}
        </div>
      )}

      {(chibi.enabled || buddy.enabled) && prank === 'stickers' && (
        <div className="fixed inset-0 z-[55] pointer-events-none">
          {stickers.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                const rem = stickers.filter((item) => item.id !== s.id);
                setStickers(rem);
                if (rem.length === 0) setPrank('none');
              }}
              style={{
                left: `${s.xPct}%`,
                top: `${s.yPct}%`,
                transform: `rotate(${s.rotate}deg)`,
              }}
              className={`pointer-events-auto absolute px-3 py-2 rounded-xl border-2 font-display text-xs font-black shadow-[3px_3px_0px_#0f172a] active:scale-95 ${s.bgClass}`}
            >
              {s.text}
            </button>
          ))}
        </div>
      )}

      {/* Floating API Exhausted Quick Alert Pill */}
      {(chibi.enabled || buddy.enabled) && apiHealth.state === 'exhausted' && !drawerOpen && (
        <div className="fixed top-14 right-3 z-[65]">
          <button
            type="button"
            onClick={() => {
              setDrawerTab('api');
              setDrawerOpen(true);
            }}
            className="min-h-[34px] px-3 rounded-xl bg-amber-400 text-slate-950 border-2 border-slate-900 shadow-[3px_3px_0px_#0f172a] text-[11px] font-black flex items-center gap-1.5"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Chibi API Exhausted · Swap Key</span>
          </button>
        </div>
      )}

      {/* Clean Screen Quick Bar whenever any prank is active */}
      {(chibi.enabled || buddy.enabled) && prank !== 'none' && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[65]">
          <button
            type="button"
            onClick={clearAllPranks}
            className="min-h-[40px] px-4 rounded-full bg-slate-900/90 dark:bg-white text-white dark:text-slate-900 border-2 border-white/30 shadow-xl text-xs font-bold flex items-center gap-1.5 active:scale-95"
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>Clean Screen</span>
          </button>
        </div>
      )}

      {/* Flying Spinning Book Projectile during Clash */}
      {flyingBook && flyingBook.active && !drawerOpen && (
        <div
          style={{ left: `${flyingBook.x}px`, top: `${flyingBook.y}px` }}
          className="fixed z-[62] pointer-events-none"
        >
          <FlyingBookSprite size={54} landed={flyingBook.landed} />
        </div>
      )}

      {/* Comic Clash Impact Spark */}
      {impactBurst && !drawerOpen && (
        <div
          style={{ left: `${impactBurst.x}px`, top: `${impactBurst.y}px` }}
          className="fixed z-[63] pointer-events-none px-2.5 py-1 rounded-xl bg-amber-400 text-slate-950 font-display text-xs font-black shadow-[3px_3px_0px_#0f172a] border-2 border-slate-900 -rotate-6"
        >
          {impactBurst.label}
        </div>
      )}

      {/* Both Floating Girls */}
      {renderFloatingActor('mika', chibi.enabled, mikaName)}
      {renderFloatingActor('yuki', buddy.enabled, yukiName)}

      {/* Companion Interactive Drawer / Studio Modal */}
      {drawerOpen && (
        <div className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-[#F5F6F8] dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.12] flex flex-col overflow-hidden shadow-2xl">
            {/* Header */}
            <div className="px-4 py-3 bg-white dark:bg-[#13181E] border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ChibiCharacterSvg
                  characterId="mika"
                  pose="idle"
                  palette={chibi.palette}
                  size={38}
                  customAvatarDataUrl={chibi.customAvatarDataUrl}
                />
                {buddy.enabled && (
                  <ChibiCharacterSvg
                    characterId="yuki"
                    pose="idle"
                    palette={buddyPalette}
                    facing="left"
                    size={38}
                    customAvatarDataUrl={buddy.customAvatarDataUrl}
                  />
                )}
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                    {mikaName} &amp; {yukiName}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {apiHealth.state === 'exhausted'
                      ? 'API Exhausted — Switch key in API tab'
                      : resolvedApiSettings
                      ? `Live AI Active · ${resolvedApiSettings.model}`
                      : 'Add Shared API key in API tab to talk'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const anyOn = chibi.enabled || buddy.enabled;
                    patchChibi({ enabled: !anyOn });
                    patchBuddy({ enabled: !anyOn });
                  }}
                  className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1 ${
                    chibi.enabled || buddy.enabled
                      ? 'bg-white dark:bg-[#1A2129] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200'
                      : 'bg-rose-500/15 border-rose-500/30 text-rose-600 dark:text-rose-300'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{chibi.enabled || buddy.enabled ? 'Hide' : 'Summon'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close companion drawer"
                  className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Sub-Tabs */}
            <div className="px-4 py-2 bg-white/80 dark:bg-[#13181E]/70 border-b border-slate-200/80 dark:border-white/[0.06] shrink-0">
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08]">
                {(
                  [
                    { id: 'chat', label: 'Talk', icon: MessageCircle },
                    { id: 'girls', label: 'Girls Info', icon: Users },
                    { id: 'poses', label: 'Poses', icon: Zap },
                    { id: 'api', label: 'API', icon: Settings2 },
                  ] as Array<{ id: DrawerTab; label: string; icon: typeof Sparkles }>
                ).map((t) => {
                  const Icon = t.icon;
                  const active = drawerTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDrawerTab(t.id)}
                      className={`min-h-[34px] px-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap relative ${
                        active
                          ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.label}</span>
                      {t.id === 'api' && apiHealth.state === 'exhausted' && (
                        <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {notice && (
              <div className="mx-4 mt-2 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3 py-1.5 text-xs font-medium text-[var(--accent-text)]">
                {notice}
              </div>
            )}

            {/* Tab Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
              {drawerTab === 'chat' && (
                <>
                  {/* API Exhausted Warning inside Comic Chat */}
                  {apiHealth.state === 'exhausted' && (
                    <div className="rounded-2xl bg-amber-300 text-slate-950 border-2 border-slate-900 shadow-[3px_3px_0px_#0f172a] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-black uppercase">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>Free API Exhausted / Quota Reached</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDrawerTab('api')}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold shrink-0"
                        >
                          Change API
                        </button>
                      </div>
                      <p className="text-[11px] font-semibold leading-snug">
                        {apiHealth.reason || 'Current API key stopped returning responses. Switch to a new key or saved profile to continue.'}
                      </p>
                    </div>
                  )}

                  {/* Speaker Selector */}
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08]">
                    {(
                      [
                        { id: 'both', label: 'Both Girls' },
                        { id: 'mika', label: mikaName },
                        { id: 'yuki', label: yukiName },
                      ] as Array<{ id: TalkTarget; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTalkTarget(opt.id)}
                        className={`min-h-[34px] px-2 rounded-lg text-xs font-semibold truncate ${
                          talkTarget === opt.id
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)]'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Quick Actions Row */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={!chibi.enabled || !buddy.enabled}
                      onClick={() => {
                        setDrawerOpen(false);
                        startGirlsInteraction('clash');
                        if (resolvedApiSettings && apiHealth.state !== 'exhausted') {
                          void runDualBanter(null, 'clash-banter');
                        }
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-rose-500 text-white border-2 border-slate-900 shadow-[2px_2px_0px_#0f172a] text-xs font-black flex items-center gap-1 disabled:opacity-40 active:translate-y-0.5"
                    >
                      <Swords className="w-3.5 h-3.5" />
                      <span>Clash!</span>
                    </button>
                    <button
                      type="button"
                      disabled={!chibi.enabled || !buddy.enabled}
                      onClick={() => {
                        setDrawerOpen(false);
                        startGirlsInteraction('play');
                        if (resolvedApiSettings && apiHealth.state !== 'exhausted') {
                          void runDualBanter(null, 'clash-banter');
                        }
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-sky-400 text-slate-950 border-2 border-slate-900 shadow-[2px_2px_0px_#0f172a] text-xs font-black flex items-center gap-1 disabled:opacity-40 active:translate-y-0.5"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Chase</span>
                    </button>
                    <button
                      type="button"
                      disabled={isAiBusy || !resolvedApiSettings}
                      onClick={() => {
                        const target = talkTarget === 'yuki' ? 'yuki' : 'mika';
                        setActorPose(target, 'smile');
                        void handleSendBanter('*pats your head*');
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] border-2 border-slate-900/80 dark:border-white/25 text-xs font-bold text-rose-600 dark:text-rose-300 flex items-center gap-1 disabled:opacity-40"
                    >
                      <Heart className="w-3.5 h-3.5" />
                      <span>Headpat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (talkTarget === 'yuki' || talkTarget === 'mika') {
                          setMemoryFolderTab(talkTarget);
                        }
                        setDrawerTab('girls');
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>
                        Edit {talkTarget === 'yuki' ? yukiName : talkTarget === 'mika' ? mikaName : 'Girls'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActorPose('mika', 'sleep');
                        setActorPose('yuki', 'sleep');
                        setDrawerOpen(false);
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1"
                    >
                      <Moon className="w-3.5 h-3.5" />
                      <span>Nap</span>
                    </button>
                  </div>

                  {/* COMIC-STYLE CHATBOX PANEL */}
                  <div className="rounded-2xl border-2 border-slate-900 dark:border-white/25 bg-[#FFFDF7] dark:bg-[#111622] shadow-[4px_4px_0px_#0f172a] dark:shadow-[4px_4px_0px_#000000] p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-dashed border-slate-900/15 dark:border-white/15">
                      <span className="px-2 py-0.5 rounded-md bg-amber-300 text-slate-950 border border-slate-900 text-[10px] font-black uppercase tracking-wider">
                        Comic Strip · Live Chat
                      </span>
                      {resolvedApiSettings && chibi.enabled && buddy.enabled && (
                        <button
                          type="button"
                          disabled={isAiBusy || apiHealth.state === 'exhausted'}
                          onClick={() => void runDualBanter(null, 'autonomous')}
                          className="text-[11px] font-bold text-[var(--accent-text)] hover:underline disabled:opacity-40"
                        >
                          Make Them Talk
                        </button>
                      )}
                    </div>

                    {displayedMessages.length === 0 ? (
                      <div className="py-5 px-3 text-center space-y-2">
                        <div className="inline-block px-3 py-1 rounded-xl bg-white dark:bg-[#1A2233] border-2 border-slate-900 dark:border-white/30 shadow-[2px_2px_0px_#0f172a] text-xs font-black text-slate-900 dark:text-white">
                          {resolvedApiSettings
                            ? `Say hi to ${mikaName} & ${yukiName}!`
                            : 'Connect an API key first to start real AI conversations!'}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          No canned scripts—everything they say comes live from your configured AI and saves into their own Memory Folders.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3.5">
                        {displayedMessages.map((m, idx) => {
                          const isUser = m.role === 'user';
                          const isYuki = m.speakerId === 'yuki';
                          const sfx = m.pose ? POSE_COMIC_SFX[m.pose] : undefined;

                          if (isUser) {
                            return (
                              <div key={m.id} className="flex flex-col items-end gap-1">
                                <div className="relative max-w-[86%] rounded-2xl rounded-tr-sm bg-[#FFE66D] text-slate-950 border-2 border-slate-900 shadow-[3px_3px_0px_#0f172a] px-3.5 py-2 text-xs leading-relaxed font-semibold">
                                  <div className="flex items-center justify-end gap-1.5 mb-0.5">
                                    <span className="px-1.5 py-0.2 rounded bg-slate-900 text-[#FFE66D] text-[9px] font-black uppercase tracking-wider">
                                      YOU
                                    </span>
                                  </div>
                                  <div className="whitespace-pre-wrap break-words">{m.content}</div>
                                  <span
                                    aria-hidden="true"
                                    className="absolute -right-[7px] top-3 w-3 h-3 rotate-45 bg-[#FFE66D] border-t-2 border-r-2 border-slate-900"
                                  />
                                </div>
                                <div className="flex items-center gap-1 pr-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyCompanionMessage(m.id, m.content)}
                                    className="text-[10px] font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded"
                                  >
                                    {copiedMsgId === m.id ? (
                                      <Check className="w-3 h-3 text-emerald-500" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>{copiedMsgId === m.id ? 'Copied' : 'Copy'}</span>
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div key={m.id} className="flex flex-col items-start gap-1">
                              <div
                                className={`relative max-w-[88%] rounded-2xl rounded-tl-sm border-2 px-3.5 py-2.5 text-xs leading-relaxed shadow-[3px_3px_0px_#0f172a] dark:shadow-[3px_3px_0px_#000000] ${
                                  m.error
                                    ? 'bg-rose-100 dark:bg-rose-950/80 border-rose-700 text-rose-900 dark:text-rose-100'
                                    : 'bg-white dark:bg-[#192132] border-slate-900 dark:border-amber-100/80 text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                  {m.speakerName && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded-md border border-slate-900 text-[10px] font-black uppercase tracking-wide text-white shadow-[1px_1px_0px_#0f172a] ${
                                        isYuki ? 'bg-sky-500' : 'bg-rose-500'
                                      }`}
                                    >
                                      {m.speakerName}!
                                    </span>
                                  )}
                                  {sfx && !m.error && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-300 text-slate-950 border border-slate-900 text-[9px] font-black tracking-wide">
                                      {sfx}
                                    </span>
                                  )}
                                </div>

                                <div className="whitespace-pre-wrap break-words font-medium">
                                  {m.error || m.content}
                                </div>

                                {m.error && (
                                  <div className="flex items-center gap-1.5 flex-wrap mt-2">
                                    <button
                                      type="button"
                                      disabled={isAiBusy}
                                      onClick={() => void handleRetryCompanionMessage(idx)}
                                      className="min-h-[28px] px-2.5 rounded-lg bg-rose-600 text-white border border-slate-900 text-[11px] font-bold inline-flex items-center gap-1"
                                    >
                                      <RotateCw className="w-3 h-3" />
                                      <span>Retry</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDrawerTab('api')}
                                      className="min-h-[28px] px-2.5 rounded-lg bg-amber-300 text-slate-950 border border-slate-900 text-[11px] font-bold"
                                    >
                                      Change API
                                    </button>
                                  </div>
                                )}

                                <span
                                  aria-hidden="true"
                                  className={`absolute -left-[7px] top-3 w-3 h-3 rotate-45 border-l-2 border-b-2 ${
                                    m.error
                                      ? 'bg-rose-100 dark:bg-rose-950/80 border-rose-700'
                                      : 'bg-white dark:bg-[#192132] border-slate-900 dark:border-amber-100/80'
                                  }`}
                                />
                              </div>

                              {!m.error && m.content && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyCompanionMessage(m.id, m.content)}
                                  className="text-[10px] font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded"
                                >
                                  {copiedMsgId === m.id ? (
                                    <Check className="w-3 h-3 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedMsgId === m.id ? 'Copied' : 'Copy'}</span>
                                </button>
                              )}
                            </div>
                          );
                        })}

                        {/* Live Comic Thinking Bubble */}
                        {isAiBusy && thinkingActor && (
                          <div className="flex justify-start">
                            <div className="relative rounded-2xl rounded-tl-sm bg-white dark:bg-[#192132] border-2 border-slate-900 dark:border-amber-100/80 shadow-[3px_3px_0px_#0f172a] px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                              <span
                                className={`px-1.5 py-0.5 rounded-md border border-slate-900 text-[10px] font-black uppercase text-white ${
                                  thinkingActor === 'yuki' ? 'bg-sky-500' : 'bg-rose-500'
                                }`}
                              >
                                {thinkingActor === 'yuki' ? yukiName : mikaName}!
                              </span>
                              <span className="animate-pulse">...thinking...</span>
                            </div>
                          </div>
                        )}
                        <div ref={chatEndRef} />
                      </div>
                    )}
                  </div>
                </>
              )}

              {drawerTab === 'girls' && (
                <div className="space-y-3">
                  {/* Side-by-Side Girl Cards Picker */}
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'mika' as ChibiCharacterId,
                          label: mikaName,
                          tag: 'Glasses Girl',
                          enabled: chibi.enabled,
                          freq: chibi.frequency,
                          pal: chibi.palette,
                          avatar: chibi.customAvatarDataUrl,
                        },
                        {
                          id: 'yuki' as ChibiCharacterId,
                          label: yukiName,
                          tag: 'Book-Thrower',
                          enabled: buddy.enabled,
                          freq: buddyFrequency,
                          pal: buddyPalette,
                          avatar: buddy.customAvatarDataUrl,
                        },
                      ]
                    ).map((g) => {
                      const selected = memoryFolderTab === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setMemoryFolderTab(g.id)}
                          className={`rounded-2xl p-2.5 border text-left transition-all flex items-center gap-2.5 ${
                            selected
                              ? 'bg-white dark:bg-[#13181E] border-[var(--accent-border)] ring-2 ring-[var(--accent-soft)] shadow-sm'
                              : 'bg-white/60 dark:bg-[#13181E]/60 border-slate-200/80 dark:border-white/[0.08] opacity-80 hover:opacity-100'
                          }`}
                        >
                          <div className="w-11 h-11 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0 overflow-hidden">
                            <ChibiCharacterSvg
                              characterId={g.id}
                              pose={g.enabled ? 'idle' : 'sleep'}
                              palette={g.pal}
                              size={40}
                              customAvatarDataUrl={g.avatar}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  g.enabled ? 'bg-emerald-500' : 'bg-slate-400'
                                }`}
                              />
                              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {g.label}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {g.tag}
                            </div>
                            <div className="text-[10px] font-semibold capitalize text-[var(--accent-text)]">
                              {g.freq} · {g.enabled ? 'Active' : 'Hidden'}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Single-Character Separated Info Card */}
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-3.5">
                    <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-slate-100 dark:border-white/[0.06]">
                      <div className="flex items-center gap-2 min-w-0">
                        <FolderOpen className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {folderDisplayName}&apos;s Info &amp; Behavior
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {activeFolderIsYuki ? 'Girl #2 · Book-Thrower' : 'Girl #1 · Glasses Girl'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-semibold text-slate-500">
                          {folderEnabled ? 'On Screen' : 'Hidden'}
                        </span>
                        <AppleSwitch
                          checked={folderEnabled}
                          onChange={(v) =>
                            activeFolderIsYuki
                              ? patchBuddy({ enabled: v })
                              : patchChibi({ enabled: v })
                          }
                          ariaLabel={`Show ${folderDisplayName}`}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-500">
                        {folderDisplayName}&apos;s Name
                      </label>
                      <input
                        type="text"
                        value={folderRawName}
                        placeholder={activeFolderIsYuki ? 'Yuki' : 'Mika'}
                        onChange={(e) =>
                          activeFolderIsYuki
                            ? patchBuddy({ name: e.target.value })
                            : patchChibi({ name: e.target.value })
                        }
                        className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-500">
                          {folderDisplayName}&apos;s Behavior Energy
                        </label>
                        <div className="mt-1 grid grid-cols-3 gap-1">
                          {(['chill', 'normal', 'chaotic'] as ChibiFrequency[]).map((f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() =>
                                activeFolderIsYuki
                                  ? patchBuddy({ frequency: f })
                                  : patchChibi({ frequency: f })
                              }
                              className={`min-h-[34px] rounded-xl text-[11px] font-semibold capitalize border ${
                                folderFrequency === f
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                                  : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate-500">
                          {folderDisplayName}&apos;s Aura Glow
                        </label>
                        <div className="mt-1 grid grid-cols-4 gap-1">
                          {PALETTE_SWATCHES.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() =>
                                activeFolderIsYuki
                                  ? patchBuddy({ palette: p.id })
                                  : patchChibi({ palette: p.id })
                              }
                              title={p.label}
                              className={`min-h-[34px] rounded-xl border flex items-center justify-center ${
                                folderPalette === p.id
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                                  : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08]'
                              }`}
                            >
                              <span className={`w-3 h-3 rounded-full ${p.dot}`} />
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] px-3 py-2.5">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Allow {folderDisplayName} Screen Pranks
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Let {folderDisplayName} drop stickers, cracks, or tilt screen playfully.
                        </div>
                      </div>
                      <AppleSwitch
                        checked={folderAllowMischief}
                        onChange={(v) =>
                          activeFolderIsYuki
                            ? patchBuddy({ allowMischief: v })
                            : patchChibi({ allowMischief: v })
                        }
                        ariaLabel={`Allow ${folderDisplayName} screen pranks`}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-900 dark:text-white">
                        {folderDisplayName}&apos;s Personality &amp; Speaking Style
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {PERSONALITY_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              activeFolderIsYuki
                                ? patchBuddy({ personality: preset.text })
                                : patchChibi({ personality: preset.text })
                            }
                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-[var(--accent-soft)] border border-slate-200/80 dark:border-white/[0.08] text-[10px] font-semibold text-slate-700 dark:text-slate-300"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={3}
                        value={folderPersonality}
                        onChange={(e) =>
                          activeFolderIsYuki
                            ? patchBuddy({ personality: e.target.value })
                            : patchChibi({ personality: e.target.value })
                        }
                        placeholder={`Describe how ${folderDisplayName} behaves, teases you, and talks...`}
                        className="mt-1 w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] p-2.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                          <Brain className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          <span>{folderDisplayName}&apos;s Memory Folder</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] text-slate-500 flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={folderAutoRemember}
                              onChange={(e) =>
                                activeFolderIsYuki
                                  ? patchBuddy({ autoRemember: e.target.checked })
                                  : patchChibi({ autoRemember: e.target.checked })
                              }
                              className="rounded accent-[var(--accent-solid)]"
                            />
                            <span>Auto-save</span>
                          </label>
                          {folderMemory.trim() && (
                            <button
                              type="button"
                              onClick={() =>
                                activeFolderIsYuki
                                  ? patchBuddy({ memory: '' })
                                  : patchChibi({ memory: '' })
                              }
                              className="text-[11px] font-semibold text-rose-500 flex items-center gap-0.5"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Clear</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <textarea
                        rows={3}
                        value={folderMemory}
                        onChange={(e) =>
                          activeFolderIsYuki
                            ? patchBuddy({ memory: e.target.value })
                            : patchChibi({ memory: e.target.value })
                        }
                        placeholder={`${folderDisplayName}'s private memory folder (also included in Full App Backup)...`}
                        className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] p-2.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <label className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          <span>Custom Pic</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => void handleUploadCustomAvatar(memoryFolderTab, e)}
                          />
                        </label>
                        {folderAvatar && (
                          <button
                            type="button"
                            onClick={() =>
                              activeFolderIsYuki
                                ? patchBuddy({ customAvatarDataUrl: undefined })
                                : patchChibi({ customAvatarDataUrl: undefined })
                            }
                            className="text-[11px] font-semibold text-[var(--accent-text)]"
                          >
                            Use Sprite
                          </button>
                        )}
                        {folderMsgs.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              activeFolderIsYuki
                                ? patchBuddy({ messages: [] })
                                : patchChibi({ messages: [] })
                            }
                            className="text-[11px] font-semibold text-rose-500"
                          >
                            Clear Chat
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (activeFolderIsYuki) {
                            patchBuddy({
                              name: DEFAULT_CHIBI_BUDDY_CONFIG.name,
                              personality: DEFAULT_CHIBI_BUDDY_CONFIG.personality,
                              palette: DEFAULT_CHIBI_BUDDY_CONFIG.palette,
                              frequency: DEFAULT_CHIBI_BUDDY_CONFIG.frequency,
                              allowMischief: DEFAULT_CHIBI_BUDDY_CONFIG.allowMischief,
                            });
                          } else {
                            patchChibi({
                              name: DEFAULT_CHIBI_CONFIG.name,
                              personality: DEFAULT_CHIBI_CONFIG.personality,
                              palette: DEFAULT_CHIBI_CONFIG.palette,
                              frequency: DEFAULT_CHIBI_CONFIG.frequency,
                              allowMischief: DEFAULT_CHIBI_CONFIG.allowMischief,
                            });
                          }
                          setNotice(`Reset ${activeFolderIsYuki ? 'Yuki' : 'Mika'}'s info to default!`);
                          setTimeout(() => setNotice(''), 2000);
                        }}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Info</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {drawerTab === 'poses' && (
                <div className="space-y-4">
                  {/* Girl Picker */}
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => setPoseInspectTarget('mika')}
                      className={`min-h-[34px] rounded-lg text-xs font-semibold ${
                        poseInspectTarget === 'mika'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'text-slate-500'
                      }`}
                    >
                      {mikaName} (Glasses)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPoseInspectTarget('yuki')}
                      className={`min-h-[34px] rounded-lg text-xs font-semibold ${
                        poseInspectTarget === 'yuki'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'text-slate-500'
                      }`}
                    >
                      {yukiName} (Blue Bow)
                    </button>
                  </div>

                  {/* Interactive Stage Preview (all poses including Climb Wall & Close-Up work cleanly inside here!) */}
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 flex flex-col items-center gap-3">
                    <ChibiCharacterSvg
                      characterId={poseInspectTarget}
                      pose={actors[poseInspectTarget].pose}
                      palette={poseInspectTarget === 'yuki' ? buddyPalette : chibi.palette}
                      facing={actors[poseInspectTarget].facing}
                      wallSide={
                        actors[poseInspectTarget].pose === 'climb'
                          ? actors[poseInspectTarget].wallSide || 'left'
                          : null
                      }
                      climbDirection={actors[poseInspectTarget].climbDir}
                      size={actors[poseInspectTarget].pose === 'closeup' ? 164 : 112}
                      isSpeaking={actors[poseInspectTarget].pose === 'smile'}
                      customAvatarDataUrl={
                        poseInspectTarget === 'yuki'
                          ? buddy.customAvatarDataUrl
                          : chibi.customAvatarDataUrl
                      }
                    />
                    <div className="flex items-center gap-2 flex-wrap justify-center">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Active Pose:{' '}
                        <span className="capitalize text-[var(--accent-text)]">
                          {actors[poseInspectTarget].pose}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setDrawerOpen(false)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[11px] font-semibold text-[var(--accent-text)]"
                      >
                        Watch Live on Screen
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Test Smooth Animations
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {POSE_BUTTONS.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setActorPose(poseInspectTarget, b.id)}
                          className={`min-h-[38px] px-2 rounded-xl border text-xs font-semibold transition-colors ${
                            actors[poseInspectTarget].pose === b.id
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                              : 'bg-white dark:bg-[#13181E] border-slate-200/85 dark:border-white/[0.08] text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Trigger Interactions &amp; Screen Mischief
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerOpen(false);
                          startGirlsInteraction('clash');
                          if (resolvedApiSettings && apiHealth.state !== 'exhausted') {
                            void runDualBanter(null, 'clash-banter');
                          }
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1"
                      >
                        <Flame className="w-3.5 h-3.5" />
                        <span>Clash + Throw Book</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerRandomPrank('stickers', poseInspectTarget);
                          setDrawerOpen(false);
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Drop Graffiti Stickers
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerRandomPrank('crack', poseInspectTarget);
                          setDrawerOpen(false);
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Crack Screen Corner
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerRandomPrank('tilt', poseInspectTarget);
                          setDrawerOpen(false);
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Tilt &amp; Shake Screen
                      </button>
                    </div>
                    {prank !== 'none' && (
                      <button
                        type="button"
                        onClick={clearAllPranks}
                        className="w-full min-h-[40px] rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                      >
                        Clean Screen Now
                      </button>
                    )}
                  </div>
                </div>
              )}

              {drawerTab === 'api' && (
                <div className="space-y-4">
                  {/* Exhausted Alert Banner in API tab */}
                  {apiHealth.state === 'exhausted' && (
                    <div className="rounded-2xl bg-amber-300 text-slate-950 border-2 border-slate-900 shadow-[3px_3px_0px_#0f172a] p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-black uppercase">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>API Quota / Limit Reached</span>
                      </div>
                      <p className="text-[11px] font-semibold leading-snug">
                        {apiHealth.reason}
                      </p>
                      <p className="text-[11px] font-bold">
                        Autonomous pulling is paused so it won&apos;t waste retries. Switch profile or paste a fresh API key below to resume!
                      </p>
                    </div>
                  )}

                  {/* Quick Saved Profile Switcher */}
                  {settings.profiles.length > 0 && (
                    <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        Quick Switch Saved API Profile
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {settings.profiles.map((p) => {
                          const active = chibi.apiSource === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                patchChibi({ apiSource: p.id });
                                setApiHealth({ state: 'ok', reason: '', consecutiveFails: 0 });
                                setNotice(`Switched Companion API to "${p.name}"!`);
                                setTimeout(() => setNotice(''), 2000);
                              }}
                              className={`min-h-[32px] px-2.5 rounded-xl text-[11px] font-semibold border ${
                                active
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                                  : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {p.name} ({p.model})
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Shared Companion API Key (powers BOTH Mika & Yuki!) */}
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <KeyRound className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>Shared Companion API ({mikaName} &amp; {yukiName})</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      One live AI brain powers both girls automatically—while their Names, Behavior, Personality, and Memory Folders stay completely separate in Girls Info.
                    </p>
                    <select
                      value={chibi.apiSource}
                      onChange={(e) => patchChibi({ apiSource: e.target.value })}
                      className="w-full min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                    >
                      <option value="custom">Dedicated Companion API Key (Separate from Chat)</option>
                      <option value="main">Share Main App API Key</option>
                      {settings.profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          Saved Profile: {p.name}
                        </option>
                      ))}
                    </select>

                    {chibi.apiSource === 'custom' && (
                      <div className="space-y-2 pt-1">
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'openai', label: 'OpenAI' },
                              { id: 'gemini-native', label: 'Gemini' },
                              { id: 'anthropic', label: 'Claude' },
                            ] as Array<{ id: ApiFormat; label: string }>
                          ).map((fmt) => (
                            <button
                              key={fmt.id}
                              type="button"
                              onClick={() => patchChibi({ apiFormat: fmt.id })}
                              className={`min-h-[34px] rounded-lg text-[11px] font-semibold border ${
                                chibi.apiFormat === fmt.id
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                                  : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {fmt.label}
                            </button>
                          ))}
                        </div>

                        <input
                          type="url"
                          value={chibi.baseUrl}
                          onChange={(e) => patchChibi({ baseUrl: e.target.value })}
                          placeholder="https://api.openai.com/v1"
                          className="w-full min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                        />

                        <input
                          type="text"
                          value={chibi.model}
                          onChange={(e) => patchChibi({ model: e.target.value })}
                          placeholder="Model ID (e.g. gpt-4o-mini, gemini-2.5-flash)"
                          className="w-full min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                        />

                        <div className="flex items-center gap-1 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-2.5 min-h-[38px]">
                          <input
                            type={showApiKey ? 'text' : 'password'}
                            value={chibi.apiKey}
                            onChange={(e) => patchChibi({ apiKey: e.target.value })}
                            placeholder="Paste Companion API key..."
                            className="flex-1 bg-transparent text-xs font-mono text-slate-900 dark:text-white focus:outline-none min-w-0"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const txt = await navigator.clipboard.readText();
                                if (txt.trim()) patchChibi({ apiKey: txt.trim() });
                              } catch {
                                setNotice('Tap box and paste manually.');
                              }
                            }}
                            title="Paste key"
                            className="p-1.5 text-slate-400 hover:text-[var(--accent-text)]"
                          >
                            <ClipboardPaste className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowApiKey((s) => !s)}
                            aria-label="Toggle key visibility"
                            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                          >
                            {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => void handleTestChibiKey()}
                            disabled={testingKey || !chibi.apiKey.trim()}
                            className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                          >
                            {testingKey ? 'Testing...' : 'Test Shared Key'}
                          </button>
                          {testResult && (
                            <span
                              className={`text-[11px] font-medium truncate ${
                                testResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                              }`}
                            >
                              {testResult.msg}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Chat Input Footer (only in Talk tab) */}
            {drawerTab === 'chat' && (
              <div className="p-3 bg-white dark:bg-[#13181E] border-t border-slate-200/80 dark:border-white/[0.08] shrink-0">
                <div className="flex items-end gap-2 rounded-2xl bg-[#FFFDF7] dark:bg-[#0B0E11] border-2 border-slate-900 dark:border-white/25 p-1.5 shadow-[2px_2px_0px_#0f172a]">
                  <textarea
                    rows={1}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendBanter();
                      }
                    }}
                    placeholder={
                      talkTarget === 'both'
                        ? `Talk to both ${mikaName} & ${yukiName}...`
                        : `Talk to ${talkTarget === 'yuki' ? yukiName : mikaName}...`
                    }
                    className="flex-1 min-w-0 bg-transparent px-2 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none resize-none"
                  />
                  <button
                    type="button"
                    onClick={() => (isAiBusy ? abortRef.current?.abort() : void handleSendBanter())}
                    disabled={!isAiBusy && !chatInput.trim()}
                    aria-label={isAiBusy ? 'Stop' : 'Send'}
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white border border-slate-900 flex items-center justify-center shrink-0"
                  >
                    {isAiBusy ? <Square className="w-4 h-4 fill-current" /> : <ArrowUp className="w-5 h-5" />}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
