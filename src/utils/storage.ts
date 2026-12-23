import {
  ApiProfile,
  AppSettings,
  BuilderProject,
  ChibiBuddyConfig,
  ChibiColorPalette,
  ChibiCompanionConfig,
  Conversation,
  JanitorBioDesignMode,
  JanitorBotDraft,
  ModelOption,
  PromptPreset,
  ProviderPresetId,
} from '../types/chat';

const SETTINGS_KEY = 'arevirvan_ai_settings_v1';
const CONVERSATIONS_FALLBACK_KEY = 'arevirvan_ai_conversations_fallback_v1';
const JANITOR_DRAFTS_KEY = 'arevirvan_janitor_drafts_v1';
const BUILDER_PROJECTS_KEY = 'arevirvan_builder_projects_v1';
const DB_NAME = 'arevirvan_ai_db';
const DB_VERSION = 2;
const STORE_NAME = 'conversations';
const APK_STORE_NAME = 'apk_sessions';

export const PROVIDER_PRESETS: Array<{
  id: ProviderPresetId;
  label: string;
  baseUrl: string;
  apiFormat: 'openai' | 'gemini-native' | 'anthropic';
  defaultModel: string;
  keyHint: string;
}> = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    apiFormat: 'openai',
    defaultModel: 'gpt-4.1',
    keyHint: 'sk-proj-...',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiFormat: 'gemini-native',
    defaultModel: 'gemini-2.5-flash',
    keyHint: 'AIza...',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiFormat: 'openai',
    defaultModel: 'deepseek-r1',
    keyHint: 'sk-...',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiFormat: 'openai',
    defaultModel: 'claude-sonnet-4',
    keyHint: 'sk-or-...',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiFormat: 'anthropic',
    defaultModel: 'claude-sonnet-4-20250514',
    keyHint: 'sk-ant-...',
  },
  {
    id: 'custom',
    label: 'Custom URL',
    baseUrl: 'https://api.openai.com/v1',
    apiFormat: 'openai',
    defaultModel: 'gpt-4.1',
    keyHint: 'Bearer token / API key',
  },
];

export const DEFAULT_MODELS: ModelOption[] = [
  {
    id: 'gpt-4.1',
    label: 'gpt-4.1',
    description: 'Vision, PDF & Excel · 1M ctx',
    isReasoning: false,
    supportsVision: true,
    supportsImageGen: false,
    capabilities: ['vision', 'docs', 'coding', 'roleplay'],
    bestFor: 'Vision, PDF, Excel & Coding',
    contextLabel: '1M ctx',
    capabilitySummary:
      'See pictures · PDF, Excel & docs · Code & JSON · Best for roleplay · Long docs (1M ctx)',
    providerHint: 'openai',
  },
  {
    id: 'o3-mini',
    label: 'o3-mini',
    description: 'Deep Thinking, Code & Excel · 200K ctx',
    isReasoning: true,
    supportsVision: false,
    supportsImageGen: false,
    capabilities: ['docs', 'reasoning', 'coding', 'fast'],
    bestFor: 'Deep Thinking, Code & Math',
    contextLabel: '200K ctx',
    capabilitySummary:
      'PDF, Excel & docs · Deep thinking · Code & JSON · Fast · Long docs (200K ctx)',
    providerHint: 'openai',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'gemini-2.5-flash',
    description: 'Fast Vision, PDF & Excel · 1M ctx',
    isReasoning: true,
    supportsVision: true,
    supportsImageGen: false,
    capabilities: ['vision', 'docs', 'reasoning', 'coding', 'roleplay', 'fast'],
    bestFor: 'Fast Vision, PDF & Excel',
    contextLabel: '1M ctx',
    capabilitySummary:
      'See pictures · PDF, Excel & docs · Deep thinking · Code & JSON · Fast · Long docs (1M ctx)',
    providerHint: 'gemini',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'gemini-2.5-pro',
    description: 'Vision, Docs, Excel & Thinking · 1M ctx',
    isReasoning: true,
    supportsVision: true,
    supportsImageGen: false,
    capabilities: ['vision', 'docs', 'reasoning', 'coding'],
    bestFor: 'Vision, Docs, Excel & Thinking',
    contextLabel: '1M ctx',
    capabilitySummary:
      'See pictures · PDF, Excel & docs · Deep thinking · Code & JSON · Long docs (1M ctx)',
    providerHint: 'gemini',
  },
  {
    id: 'gemini-2.5-flash-image',
    label: 'gemini-2.5-flash-image',
    description: 'Chat + Generate Pictures · 32K ctx',
    isReasoning: false,
    supportsVision: true,
    supportsImageGen: true,
    capabilities: ['vision', 'image-gen', 'docs', 'fast'],
    bestFor: 'Chat + Generate Pictures',
    contextLabel: '32K ctx',
    capabilitySummary:
      'See pictures · Generate pictures · PDF, Excel & docs · Fast',
    providerHint: 'gemini',
  },
  {
    id: 'claude-sonnet-4',
    label: 'claude-sonnet-4',
    description: 'Vision, Docs, Roleplay & Coding · 200K ctx',
    isReasoning: true,
    supportsVision: true,
    supportsImageGen: false,
    capabilities: ['vision', 'docs', 'reasoning', 'coding', 'roleplay'],
    bestFor: 'Vision, Docs, Roleplay & Coding',
    contextLabel: '200K ctx',
    capabilitySummary:
      'See pictures · PDF, Excel & docs · Deep thinking · Code & JSON · Best for roleplay · Long docs (200K ctx)',
    providerHint: 'anthropic',
  },
  {
    id: 'deepseek-r1',
    label: 'deepseek-r1',
    description: 'Deep Thinking, Code & Excel · 128K ctx',
    isReasoning: true,
    supportsVision: false,
    supportsImageGen: false,
    capabilities: ['docs', 'reasoning', 'coding'],
    bestFor: 'Deep Thinking, Code & Excel',
    contextLabel: '128K ctx',
    capabilitySummary:
      'PDF, Excel & docs · Deep thinking · Code & JSON · Long docs (128K ctx)',
    providerHint: 'deepseek',
  },
];

export const DEFAULT_PROMPT_PRESETS: PromptPreset[] = [
  {
    id: 'preset-default',
    name: 'ArevirVan Assistant',
    systemPrompt:
      'You are ArevirVan AI, a sharp, helpful assistant. Format responses cleanly in Markdown, use fenced code blocks with language identifiers, and explain clearly.',
    quickPrompt: 'Summarize the key points clearly and list actionable next steps.',
  },
  {
    id: 'preset-json',
    name: 'JSON & Schema Debugger',
    systemPrompt:
      'You are a strict JSON and API schema engineer. Inspect nested payloads carefully, point out exact key paths, validate types, and return clean JSON or TypeScript definitions.',
    quickPrompt:
      'Validate this JSON payload, summarize its schema, and show TypeScript interfaces for it.',
  },
  {
    id: 'preset-android',
    name: 'Android 15–16 Kotlin Expert',
    systemPrompt:
      'You are a senior Android 15/16 (API 35-36) Jetpack Compose & Kotlin engineer familiar with Xiaomi HyperOS edge-to-edge rules, Material 3, and Gradle.',
    quickPrompt: 'Review this Android code for API 35-36 compatibility and edge-to-edge safety.',
  },
  {
    id: 'preset-analyst',
    name: 'PDF & Link Analyst',
    systemPrompt:
      'You are a thorough research analyst. Read attached PDFs, web pages, and search results carefully, cite specific sections, and never fabricate facts missing from sources.',
    quickPrompt: 'Extract the main findings, numbers, and takeaways from this document.',
  },
  {
    id: 'preset-excel',
    name: 'Excel & Data Analyst',
    systemPrompt:
      'You are a senior spreadsheet and data analyst. Inspect Excel sheets, column headers, data types, formulas, anomalies, and totals carefully. When asked to clean, filter, calculate, or convert data, provide exact Markdown tables, Excel formulas, or clean JSON output based strictly on the sheet rows.',
    quickPrompt:
      'Analyze every sheet in this Excel workbook: explain what is inside, summarize totals & key insights, and flag any blanks or anomalies.',
  },
];

export const DEFAULT_CHIBI_BUDDY_CONFIG: ChibiBuddyConfig = {
  enabled: true,
  name: 'Yuki',
  palette: 'cyber',
  personality:
    'Feisty, competitive blonde chibi rival & teammate with a blue hairbow. Loves throwing books when annoyed, teasing Mika, playing pranks together, and secretly checking what you search.',
  memory: '',
  autoRemember: true,
  allowMischief: true,
  frequency: 'normal',
  messages: [],
};

export const DEFAULT_CHIBI_CONFIG: ChibiCompanionConfig = {
  enabled: true,
  name: 'Mika',
  palette: 'crimson',
  personality:
    'Playful, nosy, slightly bratty glasses chibi companion living inside the screen. Loves poking fun at whatever the user is searching, building, or chatting about, sparring with Yuki, and acting super proud when praised.',
  memory: '',
  autoRemember: true,
  allowMischief: true,
  frequency: 'normal',
  apiSource: 'custom',
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  apiFormat: 'openai',
  model: 'gpt-4o-mini',
  messages: [],
  buddy: DEFAULT_CHIBI_BUDDY_CONFIG,
};

export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  apiFormat: 'openai',
  model: 'gpt-4.1',
  profiles: [],
  activeProfileId: null,
  customModels: DEFAULT_MODELS,
  scannedModels: [],
  lastScannedKeyHint: '',
  thinkingEffort: 'normal',
  showThinkingByDefault: false,
  hideThinkingCompletely: false,
  syntaxTheme: 'oneDark',
  themeMode: 'dark',
  accentColor: 'emerald',
  rasterWhiteMode: false,
  frostSkatersMode: false,
  tacticalMetalMode: false,
  systemPrompt: DEFAULT_PROMPT_PRESETS[0].systemPrompt,
  globalMemory: '',
  promptPresets: DEFAULT_PROMPT_PRESETS,
  modelPromptConfigs: {},
  maxJsonChars: 500000,
  contextWindowTokens: 128000,
  webSearchEnabled: true,
  useCorsProxy: true,
  autoInspectLinks: true,
  githubToken: '',
  chibi: DEFAULT_CHIBI_CONFIG,
};

const ALWAYS_WEB_SEARCH_MIGRATION_KEY = 'arevirvan_always_web_search_v1';

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

const VALID_ACCENTS = new Set([
  'emerald',
  'blue',
  'indigo',
  'rose',
  'amber',
  'graphite',
  'cyberpunk',
  'doom',
  'aurora',
  'violet',
  'sunset',
]);

const VALID_CHIBI_PALETTES = new Set<ChibiColorPalette>(['crimson', 'cyber', 'violet', 'sunny']);

export function sanitizeChibiBuddyConfig(raw: unknown): ChibiBuddyConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_CHIBI_BUDDY_CONFIG;
  const b = raw as Partial<ChibiBuddyConfig>;
  const palette: ChibiColorPalette =
    b.palette && VALID_CHIBI_PALETTES.has(b.palette) ? b.palette : 'cyber';
  const frequency =
    b.frequency === 'chill' || b.frequency === 'chaotic' ? b.frequency : 'normal';
  return {
    enabled: typeof b.enabled === 'boolean' ? b.enabled : true,
    name: typeof b.name === 'string' && b.name.trim() ? b.name.slice(0, 32) : 'Yuki',
    palette,
    personality:
      typeof b.personality === 'string'
        ? b.personality
        : DEFAULT_CHIBI_BUDDY_CONFIG.personality,
    memory: typeof b.memory === 'string' ? b.memory : '',
    autoRemember: typeof b.autoRemember === 'boolean' ? b.autoRemember : true,
    allowMischief: typeof b.allowMischief === 'boolean' ? b.allowMischief : true,
    frequency,
    customAvatarDataUrl:
      typeof b.customAvatarDataUrl === 'string' ? b.customAvatarDataUrl : undefined,
    messages: Array.isArray(b.messages) ? b.messages.slice(-40) : [],
  };
}

export function sanitizeChibiConfig(raw: unknown): ChibiCompanionConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_CHIBI_CONFIG;
  const c = raw as Partial<ChibiCompanionConfig>;
  const palette: ChibiColorPalette =
    c.palette && VALID_CHIBI_PALETTES.has(c.palette) ? c.palette : 'crimson';
  const frequency =
    c.frequency === 'chill' || c.frequency === 'chaotic' ? c.frequency : 'normal';
  const apiFormat =
    c.apiFormat === 'gemini-native' || c.apiFormat === 'anthropic' ? c.apiFormat : 'openai';
  return {
    enabled: typeof c.enabled === 'boolean' ? c.enabled : true,
    name: typeof c.name === 'string' && c.name.trim() ? c.name.slice(0, 32) : 'Mika',
    palette,
    personality:
      typeof c.personality === 'string' ? c.personality : DEFAULT_CHIBI_CONFIG.personality,
    memory: typeof c.memory === 'string' ? c.memory : '',
    autoRemember: typeof c.autoRemember === 'boolean' ? c.autoRemember : true,
    allowMischief: typeof c.allowMischief === 'boolean' ? c.allowMischief : true,
    frequency,
    apiSource: typeof c.apiSource === 'string' && c.apiSource ? c.apiSource : 'custom',
    apiKey: typeof c.apiKey === 'string' ? c.apiKey : '',
    baseUrl:
      typeof c.baseUrl === 'string' && c.baseUrl.trim()
        ? c.baseUrl
        : DEFAULT_CHIBI_CONFIG.baseUrl,
    apiFormat,
    model:
      typeof c.model === 'string' && c.model.trim() ? c.model : DEFAULT_CHIBI_CONFIG.model,
    customAvatarDataUrl:
      typeof c.customAvatarDataUrl === 'string' ? c.customAvatarDataUrl : undefined,
    messages: Array.isArray(c.messages) ? c.messages.slice(-40) : [],
    buddy: sanitizeChibiBuddyConfig(c.buddy),
  };
}

export function sanitizeSettings(rawInput: unknown): AppSettings {
  if (!rawInput || typeof rawInput !== 'object') return DEFAULT_SETTINGS;
  const parsed = rawInput as Partial<AppSettings>;

  let profiles: ApiProfile[] = Array.isArray(parsed.profiles)
    ? parsed.profiles.filter(
        (p): p is ApiProfile => Boolean(p && typeof p === 'object' && typeof p.id === 'string')
      )
    : [];
  let activeProfileId = typeof parsed.activeProfileId === 'string' ? parsed.activeProfileId : null;

  if (profiles.length === 0 && parsed.apiKey) {
    const migrated: ApiProfile = {
      id: 'profile-default',
      name: 'Primary API',
      apiKey: parsed.apiKey,
      baseUrl: parsed.baseUrl || DEFAULT_SETTINGS.baseUrl,
      apiFormat: parsed.apiFormat || DEFAULT_SETTINGS.apiFormat,
      model: parsed.model || DEFAULT_SETTINGS.model,
      updatedAt: Date.now(),
    };
    profiles = [migrated];
    activeProfileId = migrated.id;
  }

  let webSearchEnabled =
    typeof parsed.webSearchEnabled === 'boolean' ? parsed.webSearchEnabled : true;
  if (!localStorage.getItem(ALWAYS_WEB_SEARCH_MIGRATION_KEY)) {
    webSearchEnabled = true;
    localStorage.setItem(ALWAYS_WEB_SEARCH_MIGRATION_KEY, '1');
  }

  const themeMode = parsed.themeMode === 'light' ? 'light' : 'dark';
  const accentColor =
    parsed.accentColor && VALID_ACCENTS.has(parsed.accentColor)
      ? parsed.accentColor
      : 'emerald';

  return {
    ...DEFAULT_SETTINGS,
    ...parsed,
    themeMode,
    accentColor,
    rasterWhiteMode: Boolean(parsed.rasterWhiteMode),
    frostSkatersMode: Boolean(parsed.frostSkatersMode),
    tacticalMetalMode: Boolean(parsed.tacticalMetalMode),
    webSearchEnabled,
    profiles,
    activeProfileId,
    githubToken: typeof parsed.githubToken === 'string' ? parsed.githubToken : '',
    customModels:
      Array.isArray(parsed.customModels) && parsed.customModels.length > 0
        ? parsed.customModels
        : DEFAULT_MODELS,
    scannedModels: Array.isArray(parsed.scannedModels) ? parsed.scannedModels : [],
    promptPresets:
      Array.isArray(parsed.promptPresets) && parsed.promptPresets.length > 0
        ? parsed.promptPresets
        : DEFAULT_PROMPT_PRESETS,
    modelPromptConfigs:
      parsed.modelPromptConfigs && typeof parsed.modelPromptConfigs === 'object'
        ? Object.fromEntries(
            Object.entries(parsed.modelPromptConfigs).filter(
              ([k, v]) =>
                Boolean(k) &&
                v &&
                typeof v === 'object' &&
                typeof (v as { enabled?: unknown }).enabled === 'boolean'
            ).map(([k, v]) => {
              const cfg = v as {
                enabled: boolean;
                presetId?: unknown;
                lastTestStatus?: unknown;
                lastTestedAt?: unknown;
                lastTestLatencyMs?: unknown;
                lastTestError?: unknown;
              };
              const lastTestStatus =
                cfg.lastTestStatus === 'ok' || cfg.lastTestStatus === 'fail'
                  ? cfg.lastTestStatus
                  : undefined;
              return [
                k,
                {
                  enabled: Boolean(cfg.enabled),
                  presetId:
                    typeof cfg.presetId === 'string' && cfg.presetId.trim()
                      ? cfg.presetId
                      : null,
                  ...(lastTestStatus ? { lastTestStatus } : {}),
                  ...(typeof cfg.lastTestedAt === 'number'
                    ? { lastTestedAt: cfg.lastTestedAt }
                    : {}),
                  ...(typeof cfg.lastTestLatencyMs === 'number'
                    ? { lastTestLatencyMs: cfg.lastTestLatencyMs }
                    : {}),
                  ...(typeof cfg.lastTestError === 'string'
                    ? { lastTestError: cfg.lastTestError }
                    : {}),
                },
              ];
            })
          )
        : {},
    thinkingEffort: parsed.thinkingEffort || 'normal',
    maxJsonChars: typeof parsed.maxJsonChars === 'number' ? parsed.maxJsonChars : 500000,
    contextWindowTokens:
      typeof parsed.contextWindowTokens === 'number' ? parsed.contextWindowTokens : 128000,
    chibi: sanitizeChibiConfig(parsed.chibi),
  };
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage error
  }
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(APK_STORE_NAME)) {
        db.createObjectStore(APK_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function loadAllConversations(): Promise<Conversation[]> {
  try {
    const db = await openDB();
    return await new Promise<Conversation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result as Conversation[]) || [];
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(CONVERSATIONS_FALLBACK_KEY);
      if (!raw) return [];
      const list = JSON.parse(raw) as Conversation[];
      return Array.isArray(list) ? list.sort((a, b) => b.updatedAt - a.updatedAt) : [];
    } catch {
      return [];
    }
  }
}

export async function saveConversation(conversation: Conversation): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(conversation);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const existing = await loadAllConversations();
      const filtered = existing.filter((c) => c.id !== conversation.id);
      filtered.unshift(conversation);
      localStorage.setItem(CONVERSATIONS_FALLBACK_KEY, JSON.stringify(filtered.slice(0, 30)));
    } catch {
      // ignore fallback overflow
    }
  }
}

export async function deleteConversationById(id: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const existing = await loadAllConversations();
      const filtered = existing.filter((c) => c.id !== id);
      localStorage.setItem(CONVERSATIONS_FALLBACK_KEY, JSON.stringify(filtered));
    } catch {
      // ignore
    }
  }
}

export async function clearAllConversations(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    localStorage.removeItem(CONVERSATIONS_FALLBACK_KEY);
  }
}

export function createBlankJanitorDraft(): JanitorBotDraft {
  const now = Date.now();
  const greetingId = `g-${now}-${Math.random().toString(36).slice(2, 5)}`;
  return {
    id: `jbot-${now}-${Math.random().toString(36).slice(2, 6)}`,
    idea: '',
    mode: 'multi-narrator',
    depth: 'rich',
    pov: 'any',
    concepts: [],
    title: '',
    chatName: '',
    bio: '',
    personality: '',
    scenario: '',
    initialMessage: '',
    greetings: [{ id: greetingId, label: 'Scenario 1', content: '' }],
    activeGreetingId: greetingId,
    isSaved: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function loadJanitorDrafts(): JanitorBotDraft[] {
  try {
    const raw = localStorage.getItem(JANITOR_DRAFTS_KEY);
    if (!raw) return [];
    return sanitizeJanitorList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveJanitorDrafts(drafts: JanitorBotDraft[]): void {
  try {
    localStorage.setItem(JANITOR_DRAFTS_KEY, JSON.stringify(drafts.slice(0, 60)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadBuilderProjects(): BuilderProject[] {
  try {
    const raw = localStorage.getItem(BUILDER_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is BuilderProject => Boolean(p && typeof p === 'object' && 'id' in p))
      .map((p) => ({
        id: String(p.id),
        name: String(p.name || 'Untitled App'),
        htmlCode: String(p.htmlCode || ''),
        history: Array.isArray(p.history) ? p.history.map(String) : [],
        messages: Array.isArray(p.messages) ? p.messages : [],
        repoOwner: p.repoOwner ? String(p.repoOwner) : '',
        repoName: p.repoName ? String(p.repoName) : '',
        updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function saveBuilderProjects(projects: BuilderProject[]): void {
  try {
    localStorage.setItem(BUILDER_PROJECTS_KEY, JSON.stringify(projects.slice(0, 30)));
  } catch {
    // ignore quota errors
  }
}

export interface FullAppBackup {
  app: 'ArevirVan Ai App';
  backupType: 'full-backup';
  version: 1;
  exportedAt: string;
  settings: AppSettings;
  conversations: Conversation[];
  janitorDrafts: JanitorBotDraft[];
  builderProjects: BuilderProject[];
}

export interface ParsedBackupSummary {
  isFullBackup: boolean;
  exportedAt: string;
  settings: AppSettings | null;
  conversations: Conversation[];
  janitorDrafts: JanitorBotDraft[];
  builderProjects: BuilderProject[];
  hasGithubToken: boolean;
  profileCount: number;
}

function sanitizeJanitorList(raw: unknown): JanitorBotDraft[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is JanitorBotDraft => Boolean(item && typeof item === 'object' && 'id' in item))
    .map((item) => {
      const base = createBlankJanitorDraft();
      const greetings =
        Array.isArray(item.greetings) && item.greetings.length > 0
          ? item.greetings
          : [{ id: base.activeGreetingId, label: 'Scenario 1', content: item.initialMessage || '' }];
      const activeGreetingId =
        item.activeGreetingId && greetings.some((g) => g.id === item.activeGreetingId)
          ? item.activeGreetingId
          : greetings[0].id;
      const activeGreeting = greetings.find((g) => g.id === activeGreetingId);
      const pov: 'any' | 'male' | 'female' =
        item.pov === 'male' || item.pov === 'female' ? item.pov : 'any';
      const bioDesignMode: JanitorBioDesignMode =
        item.bioDesignMode === 'profile-css' ? 'profile-css' : 'bio-html';
      return {
        ...base,
        ...item,
        concepts: Array.isArray(item.concepts) ? item.concepts : [],
        pov,
        greetings,
        activeGreetingId,
        initialMessage: activeGreeting?.content ?? item.initialMessage ?? '',
        bioDesignHtml: typeof item.bioDesignHtml === 'string' ? item.bioDesignHtml : '',
        bioDesignCss: typeof item.bioDesignCss === 'string' ? item.bioDesignCss : '',
        bioDesignMode,
        bioMediaSlots: Array.isArray(item.bioMediaSlots) ? item.bioMediaSlots : undefined,
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function sanitizeBuilderList(raw: unknown): BuilderProject[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is BuilderProject => Boolean(p && typeof p === 'object' && 'id' in p))
    .map((p) => ({
      id: String(p.id),
      name: String(p.name || 'Untitled App'),
      htmlCode: String(p.htmlCode || ''),
      history: Array.isArray(p.history) ? p.history.map(String) : [],
      messages: Array.isArray(p.messages) ? p.messages : [],
      repoOwner: p.repoOwner ? String(p.repoOwner) : '',
      repoName: p.repoName ? String(p.repoName) : '',
      updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function sanitizeConversationsList(raw: unknown): Conversation[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (c): c is Conversation =>
        Boolean(c && typeof c === 'object' && typeof c.id === 'string' && Array.isArray(c.messages))
    )
    .map((c) => ({
      ...c,
      title: String(c.title || 'Restored Chat'),
      model: String(c.model || DEFAULT_SETTINGS.model),
      createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
      updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : Date.now(),
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function createFullAppBackup(
  conversations: Conversation[],
  settings: AppSettings
): FullAppBackup {
  return {
    app: 'ArevirVan Ai App',
    backupType: 'full-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    conversations,
    janitorDrafts: loadJanitorDrafts(),
    builderProjects: loadBuilderProjects(),
  };
}

export function parseFullBackupJson(rawText: string): ParsedBackupSummary {
  const parsed = JSON.parse(rawText) as Record<string, unknown> | unknown[];

  if (Array.isArray(parsed)) {
    const conversations = sanitizeConversationsList(parsed);
    if (conversations.length === 0) {
      throw new Error('No chats or backup data found in this JSON file.');
    }
    return {
      isFullBackup: false,
      exportedAt: new Date().toISOString(),
      settings: null,
      conversations,
      janitorDrafts: [],
      builderProjects: [],
      hasGithubToken: false,
      profileCount: 0,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON format.');
  }

  const obj = parsed as Record<string, unknown>;

  // Handle single conversation export cleanly
  if (obj.conversation && typeof obj.conversation === 'object') {
    const conversations = sanitizeConversationsList([obj.conversation]);
    if (conversations.length > 0) {
      return {
        isFullBackup: false,
        exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
        settings: null,
        conversations,
        janitorDrafts: [],
        builderProjects: [],
        hasGithubToken: false,
        profileCount: 0,
      };
    }
  }

  const hasSettings = Boolean(obj.settings && typeof obj.settings === 'object');
  const settings = hasSettings ? sanitizeSettings(obj.settings) : null;
  const conversations = sanitizeConversationsList(obj.conversations);
  const janitorDrafts = sanitizeJanitorList(obj.janitorDrafts);
  const builderProjects = sanitizeBuilderList(obj.builderProjects);

  if (!settings && conversations.length === 0 && janitorDrafts.length === 0 && builderProjects.length === 0) {
    throw new Error('No ArevirVan AI backup data found in this file.');
  }

  return {
    isFullBackup: Boolean(obj.backupType === 'full-backup' || hasSettings || janitorDrafts.length || builderProjects.length),
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    settings,
    conversations,
    janitorDrafts,
    builderProjects,
    hasGithubToken: Boolean(settings?.githubToken?.trim()),
    profileCount: settings?.profiles.length || 0,
  };
}

export async function restoreFullAppBackup(
  backup: ParsedBackupSummary,
  currentSettings: AppSettings,
  currentConversations: Conversation[],
  mode: 'merge' | 'replace'
): Promise<{
  settings: AppSettings;
  conversations: Conversation[];
  janitorCount: number;
  builderCount: number;
}> {
  // 1. Settings & API Profiles & GitHub Token
  let nextSettings = currentSettings;
  if (backup.settings) {
    if (mode === 'replace') {
      nextSettings = backup.settings;
    } else {
      const mergedProfileMap = new Map<string, ApiProfile>();
      for (const p of currentSettings.profiles) mergedProfileMap.set(p.id, p);
      for (const p of backup.settings.profiles) mergedProfileMap.set(p.id, p);

      const mergedPresetMap = new Map<string, PromptPreset>();
      for (const p of currentSettings.promptPresets) mergedPresetMap.set(p.id, p);
      for (const p of backup.settings.promptPresets) mergedPresetMap.set(p.id, p);

      const mergedModelMap = new Map<string, ModelOption>();
      for (const m of currentSettings.customModels) mergedModelMap.set(m.id, m);
      for (const m of backup.settings.customModels) mergedModelMap.set(m.id, m);

      nextSettings = {
        ...backup.settings,
        profiles: Array.from(mergedProfileMap.values()),
        promptPresets: Array.from(mergedPresetMap.values()),
        modelPromptConfigs: {
          ...(currentSettings.modelPromptConfigs || {}),
          ...(backup.settings.modelPromptConfigs || {}),
        },
        customModels: Array.from(mergedModelMap.values()),
        githubToken: backup.settings.githubToken?.trim()
          ? backup.settings.githubToken
          : currentSettings.githubToken,
        globalMemory: backup.settings.globalMemory?.trim()
          ? backup.settings.globalMemory
          : currentSettings.globalMemory,
        chibi:
          backup.settings.chibi?.memory?.trim() ||
          backup.settings.chibi?.buddy?.memory?.trim() ||
          backup.settings.chibi?.apiKey?.trim()
            ? backup.settings.chibi
            : currentSettings.chibi,
      };
    }
    saveSettings(nextSettings);
  }

  // 2. Conversations (IndexedDB + local fallback)
  let nextConversations: Conversation[];
  if (mode === 'replace') {
    await clearAllConversations();
    nextConversations = [...backup.conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    for (const conv of nextConversations) {
      await saveConversation(conv);
    }
  } else {
    const convMap = new Map<string, Conversation>();
    for (const c of currentConversations) convMap.set(c.id, c);
    for (const c of backup.conversations) {
      convMap.set(c.id, c);
      await saveConversation(c);
    }
    nextConversations = Array.from(convMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  // 3. Creator Bots
  const existingBots = mode === 'replace' ? [] : loadJanitorDrafts();
  const botMap = new Map<string, JanitorBotDraft>();
  for (const b of existingBots) botMap.set(b.id, b);
  for (const b of backup.janitorDrafts) botMap.set(b.id, b);
  const nextBots = Array.from(botMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  if (mode === 'replace' || backup.janitorDrafts.length > 0) {
    saveJanitorDrafts(nextBots);
  }

  // 4. App Builder Projects
  const existingProjects = mode === 'replace' ? [] : loadBuilderProjects();
  const projMap = new Map<string, BuilderProject>();
  for (const p of existingProjects) projMap.set(p.id, p);
  for (const p of backup.builderProjects) projMap.set(p.id, p);
  const nextProjects = Array.from(projMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  if (mode === 'replace' || backup.builderProjects.length > 0) {
    saveBuilderProjects(nextProjects);
  }

  return {
    settings: nextSettings,
    conversations: nextConversations,
    janitorCount: nextBots.length,
    builderCount: nextProjects.length,
  };
}

export interface PersistedApkSession {
  id: 'active';
  fileName: string;
  fileType: string;
  fileBlob: Blob;
  editedTextFiles: Record<string, string>;
  auditPrompt: string;
  auditResult: string;
  lastAuditPrompt: string;
  appliedImprovementsList: Array<{ label: string; target?: string; type: 'file' | 'android' }>;
  appliedAndroidTweaks: Record<string, unknown> | null;
  updatedAt: number;
}

export async function saveApkStudioSession(
  session: Omit<PersistedApkSession, 'id' | 'updatedAt'>
): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(APK_STORE_NAME, 'readwrite');
      const store = tx.objectStore(APK_STORE_NAME);
      const req = store.put({ ...session, id: 'active', updatedAt: Date.now() });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore storage quota errors on huge APKs
  }
}

export async function loadApkStudioSession(): Promise<PersistedApkSession | null> {
  try {
    const db = await openDB();
    return await new Promise<PersistedApkSession | null>((resolve, reject) => {
      const tx = db.transaction(APK_STORE_NAME, 'readonly');
      const store = tx.objectStore(APK_STORE_NAME);
      const req = store.get('active');
      req.onsuccess = () => resolve((req.result as PersistedApkSession) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearApkStudioSession(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(APK_STORE_NAME, 'readwrite');
      const store = tx.objectStore(APK_STORE_NAME);
      const req = store.delete('active');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}
