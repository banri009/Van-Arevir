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
  | 'graphite'
  | 'cyberpunk'
  | 'doom'
  | 'aurora'
  | 'violet'
  | 'sunset';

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

export interface ModelPromptConfig {
  enabled: boolean;
  presetId: string | null;
  lastTestStatus?: 'ok' | 'fail';
  lastTestedAt?: number;
  lastTestLatencyMs?: number;
  lastTestError?: string;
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
  rasterWhiteMode?: boolean;
  frostSkatersMode?: boolean;
  tacticalMetalMode?: boolean;
  systemPrompt: string;
  globalMemory: string;
  promptPresets: PromptPreset[];
  modelPromptConfigs?: Record<string, ModelPromptConfig>;
  maxJsonChars: number;
  contextWindowTokens: number;
  webSearchEnabled: boolean;
  useCorsProxy: boolean;
  autoInspectLinks: boolean;
  githubToken?: string;
  chibi?: ChibiCompanionConfig;
}

export type ChibiPose =
  | 'idle'
  | 'walk'
  | 'climb'
  | 'sleep'
  | 'mad'
  | 'smile'
  | 'run'
  | 'protection'
  | 'closeup';

export type ChibiCharacterId = 'mika' | 'yuki';

export type ChibiColorPalette = 'crimson' | 'cyber' | 'violet' | 'sunny';

export type ChibiFrequency = 'chill' | 'normal' | 'chaotic';

export interface ChibiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  speakerId?: ChibiCharacterId;
  speakerName?: string;
  content: string;
  pose?: ChibiPose;
  timestamp: number;
  error?: string;
}

export interface ChibiBuddyConfig {
  enabled: boolean;
  name: string;
  palette?: ChibiColorPalette;
  personality: string;
  memory: string;
  autoRemember: boolean;
  allowMischief?: boolean;
  frequency?: ChibiFrequency;
  customAvatarDataUrl?: string;
  messages: ChibiChatMessage[];
}

export interface ChibiCompanionConfig {
  enabled: boolean;
  name: string;
  palette: ChibiColorPalette;
  personality: string;
  memory: string;
  autoRemember: boolean;
  allowMischief: boolean;
  frequency: ChibiFrequency;
  apiSource: 'custom' | 'main' | string;
  apiKey: string;
  baseUrl: string;
  apiFormat: ApiFormat;
  model: string;
  customAvatarDataUrl?: string;
  messages: ChibiChatMessage[];
  buddy?: ChibiBuddyConfig;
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

export interface ApkAttachmentMeta {
  packageName: string;
  appLabel: string;
  versionName: string;
  versionCode: string;
  minSdkVersion: string;
  targetSdkVersion: string;
  framework: string;
  fileCount: number;
  permissionsCount: number;
  nativeAbis: string[];
}

export interface MessageAttachment {
  id: string;
  kind: 'image' | 'json' | 'code' | 'link' | 'pdf' | 'excel' | 'websearch' | 'apk';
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
  apkMeta?: ApkAttachmentMeta;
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

export type AppTab =
  | 'chat'
  | 'chats'
  | 'builder'
  | 'apk'
  | 'janitor'
  | 'entertainment'
  | 'settings';

export type EntertainmentCategory = 'music' | 'movies' | 'series' | 'anime' | 'games';

export interface EntertainmentMusicTrack {
  rank: number;
  title: string;
  artist: string;
  streams?: string;
  peakRank?: string;
  daysOnChart?: string;
  trend?: string;
  url: string;
  source: string;
}

export interface EntertainmentMovieItem {
  id: string;
  title: string;
  releaseDate: string;
  releaseStatus: 'released-today' | 'clean-hd' | 'theaters-only' | 'upcoming';
  copyQuality: string;
  summary: string;
  imageUrl?: string;
  url: string;
  source: string;
}

export interface EntertainmentSeriesItem {
  id: string;
  title: string;
  region: 'KR' | 'JP' | 'US' | 'CN' | 'Global';
  episodeCode: string;
  episodeTitle: string;
  network: string;
  airDateIso?: string;
  statusLabel: string;
  imageUrl?: string;
  url: string;
  source: string;
}

export interface EntertainmentAnimeItem {
  id: string;
  title: string;
  nativeTitle?: string;
  status: 'airing' | 'upcoming';
  nextEpisode?: number;
  totalEpisodes?: number | null;
  airingAtUnix?: number;
  format?: string;
  genres: string[];
  studio?: string;
  imageUrl?: string;
  url: string;
  streamingLinks: Array<{ label: string; url: string }>;
}

export interface EntertainmentGameItem {
  id: string;
  title: string;
  platform: 'Switch / Switch 2' | 'PC' | 'PS5' | 'Handheld' | 'Multi';
  kind: 'release' | 'update-dlc' | 'rumor' | 'freebie';
  dateHint: string;
  summary: string;
  imageUrl?: string;
  url: string;
  source: string;
}

export interface EntertainmentIntelItem {
  id: string;
  title: string;
  snippet: string;
  url: string;
  source: string;
  tag: string;
}

export interface EntertainmentFeedPayload {
  category: EntertainmentCategory;
  fetchedAt: number;
  regionNote: string;
  music?: EntertainmentMusicTrack[];
  movies?: EntertainmentMovieItem[];
  series?: EntertainmentSeriesItem[];
  anime?: EntertainmentAnimeItem[];
  games?: EntertainmentGameItem[];
  intel: EntertainmentIntelItem[];
}

export interface BuilderMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  buildDurationMs?: number;
  timestamp: number;
  model?: string;
  hasCode?: boolean;
  error?: string;
}

export interface BuilderProject {
  id: string;
  name: string;
  htmlCode: string;
  history: string[];
  messages: BuilderMessage[];
  repoOwner?: string;
  repoName?: string;
  updatedAt: number;
}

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

export type JanitorBioDesignMode = 'bio-html' | 'profile-css';

export interface JanitorMediaSlot {
  id: string;
  label: string;
  url: string;
  previewDataUrl?: string;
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
  bioDesignHtml?: string;
  bioDesignCss?: string;
  bioDesignMode?: JanitorBioDesignMode;
  bioMediaSlots?: JanitorMediaSlot[];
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



