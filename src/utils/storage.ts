import {
  ApiProfile,
  AppSettings,
  Conversation,
  JanitorBotDraft,
  ModelOption,
  PromptPreset,
  ProviderPresetId,
} from '../types/chat';

const SETTINGS_KEY = 'arevirvan_ai_settings_v1';
const CONVERSATIONS_FALLBACK_KEY = 'arevirvan_ai_conversations_fallback_v1';
const JANITOR_DRAFTS_KEY = 'arevirvan_janitor_drafts_v1';
const DB_NAME = 'arevirvan_ai_db';
const DB_VERSION = 1;
const STORE_NAME = 'conversations';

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
  systemPrompt: DEFAULT_PROMPT_PRESETS[0].systemPrompt,
  globalMemory: '',
  promptPresets: DEFAULT_PROMPT_PRESETS,
  maxJsonChars: 500000,
  contextWindowTokens: 128000,
  webSearchEnabled: true,
  useCorsProxy: true,
  autoInspectLinks: true,
};

const ALWAYS_WEB_SEARCH_MIGRATION_KEY = 'arevirvan_always_web_search_v1';

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;

    let profiles: ApiProfile[] = Array.isArray(parsed.profiles) ? parsed.profiles : [];
    let activeProfileId = parsed.activeProfileId ?? null;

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
    const validAccents = new Set(['emerald', 'blue', 'indigo', 'rose', 'amber', 'graphite']);
    const accentColor =
      parsed.accentColor && validAccents.has(parsed.accentColor)
        ? parsed.accentColor
        : 'emerald';

    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      themeMode,
      accentColor,
      webSearchEnabled,
      profiles,
      activeProfileId,
      customModels:
        Array.isArray(parsed.customModels) && parsed.customModels.length > 0
          ? parsed.customModels
          : DEFAULT_MODELS,
      scannedModels: Array.isArray(parsed.scannedModels) ? parsed.scannedModels : [],
      promptPresets:
        Array.isArray(parsed.promptPresets) && parsed.promptPresets.length > 0
          ? parsed.promptPresets
          : DEFAULT_PROMPT_PRESETS,
      thinkingEffort: parsed.thinkingEffort || 'normal',
      maxJsonChars: typeof parsed.maxJsonChars === 'number' ? parsed.maxJsonChars : 500000,
      contextWindowTokens:
        typeof parsed.contextWindowTokens === 'number' ? parsed.contextWindowTokens : 128000,
    };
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
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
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
        return {
          ...base,
          ...item,
          concepts: Array.isArray(item.concepts) ? item.concepts : [],
          pov,
          greetings,
          activeGreetingId,
          initialMessage: activeGreeting?.content ?? item.initialMessage ?? '',
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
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


