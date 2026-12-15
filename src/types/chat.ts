export type ProviderPresetId =
  | 'openai'
  | 'gemini'
  | 'deepseek'
  | 'openrouter'
  | 'anthropic'
  | 'custom';

export type ApiFormat = 'openai' | 'gemini-native' | 'anthropic';

export type ThinkingEffort = 'minimal' | 'low' | 'normal' | 'high';

export type SyntaxThemeId =
  | 'oneDark'
  | 'tokyoNight'
  | 'dracula'
  | 'githubDark'
  | 'monokai';

export type ThemeMode = 'dark' | 'light';

export type AccentColorId =
  | 'emerald'
  | 'blue'
  | 'indigo'
  | 'rose'
  | 'amber'
  | 'graphite';

export interface ApiProfile {
  id: string;
  name: string;
  apiKey: string;
  baseUrl: string;
  apiFormat: ApiFormat;
  model: string;
  updatedAt: number;
}

export interface PromptPreset {
  id: string;
  name: string;
  systemPrompt: string;
  quickPrompt?: string;
}

export type ModelCapabilityId =
  | 'vision'
  | 'image-gen'
  | 'docs'
  | 'reasoning'
  | 'coding'
  | 'roleplay'
  | 'fast';

export interface ModelOption {
  id: string;
  label: string;
  description: string;
  isReasoning?: boolean;
  supportsVision?: boolean;
  supportsImageGen?: boolean;
  capabilities?: ModelCapabilityId[];
  capabilitySummary?: string;
  bestFor?: string;
  contextLabel?: string;
  providerHint?: ProviderPresetId;
  isScanned?: boolean;
  isFree?: boolean;
}

export interface AppSettings {
  apiKey: string;
  baseUrl: string;
  apiFormat: ApiFormat;
  model: string;
  profiles: ApiProfile[];
  activeProfileId: string | null;
  customModels: ModelOption[];
  scannedModels: ModelOption[];
  lastScannedKeyHint?: string;
  thinkingEffort: ThinkingEffort;
  showThinkingByDefault: boolean;
  hideThinkingCompletely: boolean;
  syntaxTheme: SyntaxThemeId;
  themeMode: ThemeMode;
  accentColor: AccentColorId;
  systemPrompt: string;
  globalMemory: string;
  promptPresets: PromptPreset[];
  maxJsonChars: number;
  contextWindowTokens: number;
  webSearchEnabled: boolean;
  useCorsProxy: boolean;
  autoInspectLinks: boolean;
}

export interface InternetImageResult {
  title: string;
  url: string;
  thumbUrl: string;
  sourceUrl: string;
  mimeType: string;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
  pageExcerpt?: string;
}

export interface LinkPreviewMeta {
  url: string;
  finalUrl: string;
  title: string;
  description: string;
  siteName: string;
  contentType: string;
  excerpt: string;
  charCount: number;
  images?: Array<{ url: string; alt: string }>;
  links?: Array<{ text: string; url: string }>;
  isDirectImage?: boolean;
  imageDataUrl?: string;
  imageMimeType?: string;
  error?: string;
}

export interface ExcelColumnProfile {
  name: string;
  type: string;
  nonEmpty: number;
  sample?: string;
  stats?: string;
}

export interface ExcelSheetSummary {
  name: string;
  rows: number;
  cols: number;
  headers: string[];
  columnProfiles: ExcelColumnProfile[];
}

export interface ExcelMeta {
  fileName: string;
  sheetCount: number;
  totalRows: number;
  sheets: ExcelSheetSummary[];
}

export interface MessageAttachment {
  id: string;
  kind: 'image' | 'json' | 'code' | 'link' | 'pdf' | 'excel' | 'websearch';
  name: string;
  mimeType?: string;
  dataUrl?: string;
  content?: string;
  sizeBytes?: number;
  lineCount?: number;
  pageCount?: number;
  isPasted?: boolean;
  linkMeta?: LinkPreviewMeta;
  excelMeta?: ExcelMeta;
  searchResults?: WebSearchResult[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinking?: string;
  attachments?: MessageAttachment[];
  timestamp: number;
  model?: string;
  profileName?: string;
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  memory?: string;
  memoryUpdatedAt?: number;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export type AppTab = 'chat' | 'chats' | 'janitor' | 'settings';

export type JanitorBotMode = 'multi-narrator' | 'single-char';
export type JanitorBotDepth = 'rich' | 'balanced';
export type JanitorPov = 'any' | 'male' | 'female';
export type JanitorFieldKey =
  | 'title'
  | 'chatName'
  | 'bio'
  | 'personality'
  | 'scenario'
  | 'initialMessage';

export interface JanitorGreeting {
  id: string;
  label: string;
  angle?: string;
  content: string;
}

export interface JanitorIdeaCard {
  id: string;
  title: string;
  tagline: string;
  pitch: string;
  tags: string[];
}

export interface JanitorBotDraft {
  id: string;
  idea: string;
  mode: JanitorBotMode;
  depth: JanitorBotDepth;
  pov: JanitorPov;
  concepts: string[];
  title: string;
  chatName: string;
  bio: string;
  personality: string;
  scenario: string;
  initialMessage: string;
  greetings: JanitorGreeting[];
  activeGreetingId: string;
  isSaved?: boolean;
  savedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export type JanitorReviewCategory =
  | 'Lapse'
  | 'Improvement'
  | 'Formatting'
  | 'Safeguard'
  | 'Continuity';

export type JanitorReviewSeverity = 'high' | 'medium' | 'low';

export interface JanitorReviewFinding {
  id: string;
  targetField: JanitorFieldKey;
  category: JanitorReviewCategory;
  severity: JanitorReviewSeverity;
  title: string;
  observation: string;
  suggestion: string;
  editInstruction: string;
  status: 'pending' | 'applied' | 'dismissed';
}

export interface JanitorReviewReport {
  id: string;
  draftId: string;
  createdAt: number;
  reviewerModel: string;
  overallObservation: string;
  strengths: string[];
  findings: JanitorReviewFinding[];
}



