import {
  AppSettings,
  ChatMessage,
  Conversation,
  EntertainmentCategory,
  EntertainmentFeedPayload,
  ExcelMeta,
  InternetImageResult,
  LinkPreviewMeta,
  MessageAttachment,
  ModelCapabilityId,
  ModelOption,
  ThinkingEffort,
  WebSearchResult,
} from '../types/chat';
import {
  isStandaloneNative,
  standaloneChatFetch,
  standaloneCheckPromo,
  standaloneDiscoverPromos,
  standaloneExtractExcel,
  standaloneExtractPdf,
  standaloneFetchEntertainment,
  standaloneFetchImageData,
  standaloneInspectLink,
  standaloneSearchImages,
  standaloneTestEndpoint,
  standaloneWebSearch,
} from './standaloneClient';

export interface FormattedModelDisplay {
  shortName: string;
  namespace: string;
  isFree: boolean;
}

export function formatModelDisplay(rawId: string, explicitIsFree?: boolean): FormattedModelDisplay {
  const trimmed = (rawId || '').trim();
  if (!trimmed) {
    return { shortName: 'Select model', namespace: '', isFree: false };
  }

  let working = trimmed;
  let isFree = Boolean(explicitIsFree);

  if (/:free$/i.test(working)) {
    isFree = true;
    working = working.replace(/:free$/i, '');
  } else if (/(?:\(|\[)\s*free\s*(?:\)|\])$/i.test(working)) {
    isFree = true;
    working = working.replace(/\s*(?:\(|\[)\s*free\s*(?:\)|\])$/i, '').trim();
  }

  const segments = working.split('/').filter(Boolean);
  if (segments.length <= 1) {
    if (!isFree && /^(?:free[-_]|.*[-_]free$)/i.test(working)) {
      isFree = true;
    }
    return { shortName: working, namespace: '', isFree };
  }

  const shortName = segments[segments.length - 1];
  const prefixParts = segments.slice(0, -1);

  if (
    prefixParts.some((p) => p.toLowerCase() === 'free') ||
    /(?:^|[-_])free(?:$|[-_])/i.test(shortName)
  ) {
    isFree = true;
  }

  const meaningful = prefixParts.filter((p) => {
    const low = p.toLowerCase();
    return (
      low !== 'accounts' &&
      low !== 'models' &&
      low !== 'publishers' &&
      low !== 'deployments' &&
      low !== 'free'
    );
  });

  const normalizedNs = meaningful
    .map((p) => (p.toLowerCase() === 'routers' ? 'router' : p))
    .slice(0, 2)
    .join(' · ');

  return {
    shortName: shortName || trimmed,
    namespace: normalizedNs,
    isFree,
  };
}

export function getShortModelName(rawId: string, explicitIsFree?: boolean): string {
  const { shortName, isFree } = formatModelDisplay(rawId, explicitIsFree);
  return isFree ? `${shortName} (free)` : shortName;
}

export function extractUrlsFromText(text: string): string[] {
  const regex = /(?:https?:\/\/|www\.)[^\s<>()[\]"']+/gi;
  const matches = text.match(regex) || [];
  const cleaned = matches
    .map((u) => {
      const stripped = u.replace(/[.,;:!?)]+$/, '');
      return /^www\./i.test(stripped) ? `https://${stripped}` : stripped;
    })
    .filter((u) => {
      try {
        new URL(u);
        return true;
      } catch {
        return false;
      }
    });
  return Array.from(new Set(cleaned)).slice(0, 4);
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function estimateConversationTokens(
  conv: Conversation | null,
  settings: AppSettings,
  pendingText = ''
): number {
  let chars = (settings.systemPrompt || '').length + (settings.globalMemory || '').length;
  if (conv?.memory) chars += conv.memory.length;
  if (pendingText) chars += pendingText.length;

  for (const msg of conv?.messages || []) {
    chars += (msg.content || '').length;
    for (const att of msg.attachments || []) {
      if (att.content) chars += Math.min(att.content.length, settings.maxJsonChars || 500000);
      if (att.linkMeta?.excerpt) chars += att.linkMeta.excerpt.length;
      if (att.searchResults) {
        chars += att.searchResults.reduce(
          (sum, r) => sum + r.title.length + r.snippet.length + r.url.length,
          0
        );
      }
    }
  }
  return Math.ceil(chars / 4);
}

async function postJsonWithWarmupRetry(url: string, payload: Record<string, unknown>): Promise<Response> {
  let lastRes: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') && attempt < 2) {
      const preview = await res.clone().text().catch(() => '');
      if (/starting server|warming up|please wait/i.test(preview)) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
    }
    lastRes = res;
    break;
  }
  return lastRes!;
}

export async function inspectLink(url: string): Promise<LinkPreviewMeta> {
  try {
    const normalized = /^www\./i.test(url.trim()) ? `https://${url.trim()}` : url.trim();
    if (isStandaloneNative()) {
      return await standaloneInspectLink(normalized);
    }
    try {
      const res = await postJsonWithWarmupRetry('/api/fetch-link', { url: normalized });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
        return await standaloneInspectLink(normalized);
      }
      const data = await res.json();
      if (!res.ok) {
        return {
          url: normalized,
          finalUrl: normalized,
          title: normalized,
          description: '',
          siteName: new URL(normalized).hostname,
          contentType: 'unknown',
          excerpt: '',
          charCount: 0,
          images: [],
          error: data.error || `HTTP ${res.status}`,
        };
      }
      return data as LinkPreviewMeta;
    } catch {
      return await standaloneInspectLink(normalized);
    }
  } catch (err) {
    return {
      url,
      finalUrl: url,
      title: url,
      description: '',
      siteName: url,
      contentType: 'unknown',
      excerpt: '',
      charCount: 0,
      images: [],
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function performWebSearch(query: string): Promise<WebSearchResult[]> {
  if (isStandaloneNative()) {
    return await standaloneWebSearch(query);
  }
  try {
    const res = await postJsonWithWarmupRetry('/api/web-search', { query });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      return await standaloneWebSearch(query);
    }
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Web search failed (${res.status})`);
    }
    return Array.isArray(data.results) ? data.results : [];
  } catch (err) {
    const fallback = await standaloneWebSearch(query).catch(() => []);
    if (fallback.length > 0) return fallback;
    throw err;
  }
}

const EXPLICIT_SEARCH_INTENT_RE =
  /\b(?:use\s+(?:your\s+)?(?:live|web|internet)\s+search|(?:live|web)\s+search|run\s+(?:a\s+)?(?:live\s+|web\s+)?search|do\s+(?:a\s+)?(?:live\s+|web\s+)?search|search\s+again|re-?search|search(?:\s+(?:the|on))?\s+(?:web|internet|intetnet|online|google)|look\s+(?:at|on|in|up(?:\s+on)?)\s+(?:the\s+)?(?:web|internet|intetnet|online|google)|look\s+(?:it|that|this)\s+up|check(?:\s+(?:the|on))?\s+(?:web|internet|intetnet|online|google)|browse(?:\s+the)?\s+(?:web|internet|intetnet)|google\s+(?:it|that|this|for|\w+)|find\s+(?:it|that|this|out)?\s*(?:on\s+the\s+)?(?:web|internet|intetnet|online)|verify(?:\s+(?:it|that|this))?\s+(?:on\s+the\s+)?(?:web|internet|online))\b/i;

const PURE_DATE_CHECK_RE =
  /^(?:what(?:'?s|\s+is)?\s+(?:(?:the\s+)?(?:current\s+)?(?:today'?s?\s+)?(?:date|day|time|year)(?:\s+is\s+(?:it|today))?(?:\s+(?:today|now|right\s+now))?|(?:date|day|time|year)\s+is\s+(?:it|today)(?:\s+(?:now|right\s+now))?)|(?:today'?s?|current)\s+(?:date|day|time|year)|(?:date|day|time|year)\s+today)[?!.\s]*$/i;

const SEARCH_META_STOPWORDS = new Set([
  'use',
  'using',
  'your',
  'my',
  'our',
  'cant',
  'cannot',
  'dont',
  'doesnt',
  'didnt',
  'why',
  'not',
  'no',
  'yes',
  'really',
  'actually',
  'run',
  're',
  'look',
  'at',
  'on',
  'the',
  'in',
  'to',
  'for',
  'me',
  'it',
  'its',
  'that',
  'this',
  'then',
  'and',
  'back',
  'get',
  'come',
  'please',
  'pls',
  'plz',
  'can',
  'could',
  'would',
  'will',
  'you',
  'just',
  'go',
  'try',
  'again',
  'do',
  'did',
  'about',
  'of',
  'a',
  'an',
  'internet',
  'intetnet',
  'web',
  'online',
  'google',
  'search',
  'browse',
  'check',
  'verify',
  'confirm',
  'find',
  'up',
  'out',
  'now',
  'live',
  'real',
  'time',
  'website',
  'site',
  'link',
  'page',
  'info',
  'answer',
  'tell',
  'report',
  'result',
  'results',
]);

function extractTopicTokens(text: string): string[] {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !SEARCH_META_STOPWORDS.has(w.toLowerCase()));
}

function stripLeadingSearchCommand(text: string): string {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(
      /^(?:please\s+|can you\s+|could you\s+|just\s+|go\s+)*(?:use\s+(?:your\s+)?(?:live|web|internet)\s+search\s+(?:to\s+)?(?:find|check|look\s+up)?|search|look\s+up|look\s+at|look\s+on|check|browse|google|find|verify)(?:\s+(?:the|on|in))?\s*(?:live\s+)?(?:web|internet|intetnet|online|google)?(?:\s+(?:for|about|on|if|whether|who|what|when|where|why|how))?\s*/i,
      (match) => {
        const wh = match.match(/\b(who|what|when|where|why|how)\b\s*$/i);
        return wh ? `${wh[1]} ` : '';
      }
    )
    .replace(/\s+/g, ' ')
    .trim();
}

const CONVERSATIONAL_FILLER_RE =
  /^(?:ok(?:ay)?|k|kk|thanks?(?:\s+you)?|thx|ty|nice|cool|great|awesome|got\s+it|alright|sure|yes|yeah|yep|yup|no|nope|nah|maybe|lol|lmao|haha+|oh+|ah+|hmm+|wait|stop|continue|go\s+on|keep\s+going|more|next|elaborate|explain(?:\s+(?:more|that|this|again))?|why\??|how\??|really\??|what\??|huh\??|try\s+again|do\s+it\s+again|never\s+mind|nvm|i\s+see|makes\s+sense)[.!?\s]*$/i;

const META_EDIT_OR_CHAT_REPLY_RE =
  /\b(?:rewrite|rephrase|shorten|expand|summarize|translate|proofread|edit\s+(?:this|that|it)|fix\s+(?:this|that|it|the\s+(?:code|bug|typo|grammar|error))|make\s+(?:it|this|that)\s+(?:shorter|longer|better|simpler|darker|funnier|clearer|more)|change\s+(?:the|this|that)|stay\s+on\s+topic|not\s+related|unrelated|off[\s-]?topic|wrong\s+(?:topic|answer)|that'?s\s+not\s+what\s+i|i\s+meant|what\s+did\s+you\s+mean|explain\s+(?:this|that|your|more)|tell\s+me\s+more\s+about\s+(?:this|that)|in\s+character|continue\s+(?:the\s+)?(?:story|rp|roleplay|scene|chat)|don'?t\s+search|stop\s+searching)\b/i;

const REFERENTIAL_FOLLOWUP_RE =
  /\b(?:it|its|it'?s|that|this|those|these|they|them|their|he|him|his|she|her|hers|same\s+(?:one|thing|game|app|show|anime|character)|above|earlier|previous|the\s+(?:game|app|site|website|model|api|bot|character|anime|manga|manhwa|novel|book|movie|film|show|series|episode|season|song|phone|device|company|story)|season\s*\d+|part\s*\d+|episode\s*\d+|chapter\s*\d+)\b/i;

const FACTUAL_OR_LOOKUP_SIGNAL_RE =
  /[?？]|\b(?:who|what|when|where|why|how|which|latest|news|today|current|recent|price|cost|release(?:\s+date)?|launched?|update|version|download|install|link|url|website|official|wiki|specs?|review|vs\.?|versus|compare|recommend|best|top|free|promo|code|meaning|definition|weather|score|standings?|cast|author|creator|developer|2024|2025|2026|2027)\b/i;

const PRONOUN_OR_FILLER_TOKENS = new Set([
  ...SEARCH_META_STOPWORDS,
  'what', 'when', 'where', 'who', 'whom', 'whose', 'which', 'how', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'does', 'should', 'would', 'may', 'might', 'must',
  'there', 'here', 'their', 'theirs', 'they', 'them', 'these', 'those', 'this', 'that', 'it', 'its',
  'he', 'him', 'his', 'she', 'her', 'hers', 'we', 'us', 'our', 'ours', 'you', 'your', 'yours',
  'so', 'but', 'or', 'if', 'as', 'at', 'by', 'from', 'with', 'into', 'than', 'then', 'only',
  'also', 'very', 'more', 'most', 'some', 'any', 'all', 'much', 'many', 'well', 'even', 'still',
  'make', 'made', 'give', 'take', 'want', 'need', 'think', 'know', 'mean', 'meant', 'say', 'said',
  'tell', 'told', 'explain', 'help', 'work', 'works', 'working', 'wrong', 'right', 'good', 'bad',
  'new', 'old', 'real', 'true', 'false', 'related', 'topic', 'chat', 'conversation', 'words', 'put',
  'response', 'respond', 'responding', 'message', 'reply', 'replied', 'part', 'thing', 'things',
  'stuff', 'something', 'anything', 'nothing', 'everything', 'someone', 'anyone', 'way', 'kind',
]);

function extractConversationTopicAnchor(
  previousMessages: ChatMessage[],
  conversationTitle?: string
): string {
  const candidates: string[] = [];

  // 1. Conversation title if meaningful (not default placeholder)
  const cleanTitle = (conversationTitle || '').trim();
  if (
    cleanTitle &&
    !/^(?:new\s+chat|untitled|chat|conversation)$/i.test(cleanTitle) &&
    !PURE_DATE_CHECK_RE.test(cleanTitle)
  ) {
    candidates.push(cleanTitle);
  }

  // 2. Scan recent user + assistant messages (latest first) for substantive subject words
  const recent = previousMessages.slice(-6).reverse();
  for (const msg of recent) {
    if (!msg.content) continue;
    const raw = msg.content.trim();
    if (!raw || PURE_DATE_CHECK_RE.test(raw) || CONVERSATIONAL_FILLER_RE.test(raw)) continue;
    if (msg.role === 'user') {
      // Take first meaningful sentence / phrase from user's prior substantive message
      const firstLine = stripLeadingSearchCommand(raw.split(/[\r\n]+/)[0] || raw);
      const meaningful = firstLine
        .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 1 && !PRONOUN_OR_FILLER_TOKENS.has(w.toLowerCase()));
      if (meaningful.length >= 1) {
        candidates.push(meaningful.slice(0, 6).join(' '));
        if (candidates.length >= 2) break;
      }
    } else if (msg.role === 'assistant' && candidates.length === 0) {
      // Fall back to capitalized proper nouns/titles from assistant's recent message if needed
      const properMatches = raw.match(/\b[A-Z][a-zA-Z0-9-]{2,}(?:\s+[A-Z][a-zA-Z0-9-]{2,}){0,2}\b/g) || [];
      const filteredProper = properMatches.filter(
        (p) => !PRONOUN_OR_FILLER_TOKENS.has(p.toLowerCase())
      );
      if (filteredProper.length > 0) {
        candidates.push(filteredProper.slice(0, 2).join(' '));
      }
    }
  }

  // Deduplicate tokens while keeping order
  const seen = new Set<string>();
  const anchorWords: string[] = [];
  for (const c of candidates) {
    const words = c
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1 && !PRONOUN_OR_FILLER_TOKENS.has(w.toLowerCase()));
    for (const w of words) {
      const low = w.toLowerCase();
      if (!seen.has(low)) {
        seen.add(low);
        anchorWords.push(w);
        if (anchorWords.length >= 6) break;
      }
    }
    if (anchorWords.length >= 6) break;
  }

  return anchorWords.join(' ');
}

function mergeAnchorWithQuery(anchor: string, queryText: string): string {
  const cleanedQuery = stripLeadingSearchCommand(queryText)
    .replace(/[^\p{L}\p{N}\s?!-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!anchor) return cleanedQuery.slice(0, 200);

  const anchorLower = new Set(anchor.toLowerCase().split(/\s+/));
  const querySpecific = cleanedQuery
    .split(/\s+/)
    .filter((w) => {
      const low = w.toLowerCase().replace(/[?!]+$/, '');
      if (!low || anchorLower.has(low)) return false;
      // Drop hanging pronouns when prepending the real subject
      if (/^(?:it|its|that|this|those|these|they|them|their|he|him|his|she|her|hers)$/i.test(low)) {
        return false;
      }
      return true;
    })
    .join(' ');

  return `${anchor}${querySpecific ? ` ${querySpecific}` : ''}`.trim().slice(0, 200);
}

export function resolveWebSearchIntent(
  rawText: string,
  previousMessages: ChatMessage[],
  webSearchEnabled: boolean,
  options?: { conversationTitle?: string; hasAttachments?: boolean }
): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const explicitRequest = EXPLICIT_SEARCH_INTENT_RE.test(trimmed);
  if (!webSearchEnabled && !explicitRequest) return null;

  // Never trigger auto-search on conversational filler, reactions, editing instructions,
  // or attachment-only prompts unless the user explicitly asked to search the web.
  if (!explicitRequest) {
    if (CONVERSATIONAL_FILLER_RE.test(trimmed)) return null;
    if (META_EDIT_OR_CHAT_REPLY_RE.test(trimmed)) return null;
    if (options?.hasAttachments && trimmed.split(/\s+/).length <= 16) return null;
    // Skip conversational statements/opinions that lack question or real-world lookup cues
    const wordCount = trimmed.split(/\s+/).length;
    if (wordCount <= 4 && !FACTUAL_OR_LOOKUP_SIGNAL_RE.test(trimmed)) return null;
    if (!FACTUAL_OR_LOOKUP_SIGNAL_RE.test(trimmed) && previousMessages.length > 0) {
      // Mid-conversation non-question reply (e.g., roleplay turn or casual chat response)
      return null;
    }
  }

  const topicAnchor = extractConversationTopicAnchor(previousMessages, options?.conversationTitle);
  const cleaned = stripLeadingSearchCommand(trimmed);
  const meaningfulTokens = cleaned
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !PRONOUN_OR_FILLER_TOKENS.has(w.toLowerCase()));

  const isReferential = REFERENTIAL_FOLLOWUP_RE.test(trimmed) || meaningfulTokens.length < 2;

  // If the user is referring back to the conversation ("when did it release?", "search about that",
  // "who is he?", "what about season 2?"), anchor the search to the active conversation topic.
  if (isReferential && topicAnchor) {
    const anchored = mergeAnchorWithQuery(topicAnchor, trimmed);
    if (anchored.length >= 3) return anchored;
  }

  if (meaningfulTokens.length >= 2) {
    return (cleaned.length >= 3 ? cleaned : trimmed).slice(0, 200);
  }

  // Vague explicit follow-up with no topic words (e.g., "search online" / "look it up")
  if (topicAnchor) {
    return topicAnchor.slice(0, 200);
  }

  // Legacy fallback: find the latest substantive non-date user question
  for (let i = previousMessages.length - 1; i >= 0; i--) {
    const msg = previousMessages[i];
    if (msg.role !== 'user' || !msg.content) continue;
    if (PURE_DATE_CHECK_RE.test(msg.content.trim())) continue;
    const prevTokens = extractTopicTokens(msg.content);
    if (prevTokens.length >= 2) {
      const prevClean = stripLeadingSearchCommand(msg.content);
      if (prevClean.length >= 3) {
        return prevClean.slice(0, 200);
      }
    }
  }

  return explicitRequest ? (cleaned.length >= 3 ? cleaned : trimmed).slice(0, 200) : null;
}

export async function extractPdfText(base64Data: string): Promise<{
  text: string;
  totalPages: number;
  charCount: number;
}> {
  if (isStandaloneNative()) {
    return await standaloneExtractPdf(base64Data);
  }
  try {
    const res = await fetch('/api/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data }),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      return await standaloneExtractPdf(base64Data);
    }
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Failed to extract PDF (${res.status})`);
    }
    return data;
  } catch {
    return await standaloneExtractPdf(base64Data);
  }
}

export async function extractExcelData(
  base64Data: string,
  fileName: string
): Promise<ExcelMeta & { text: string; charCount: number }> {
  if (isStandaloneNative()) {
    return await standaloneExtractExcel(base64Data, fileName);
  }
  try {
    const res = await fetch('/api/extract-excel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data, fileName }),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      return await standaloneExtractExcel(base64Data, fileName);
    }
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Failed to parse Excel file (${res.status})`);
    }
    return data;
  } catch {
    return await standaloneExtractExcel(base64Data, fileName);
  }
}

export async function searchInternetImages(query: string): Promise<InternetImageResult[]> {
  if (isStandaloneNative()) {
    return await standaloneSearchImages(query);
  }
  try {
    const res = await fetch('/api/search-images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      return await standaloneSearchImages(query);
    }
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Image search failed (${res.status})`);
    }
    return Array.isArray(data.results) ? data.results : [];
  } catch {
    return await standaloneSearchImages(query);
  }
}

export async function fetchImageAsDataUrl(url: string): Promise<{
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
}> {
  if (isStandaloneNative()) {
    return await standaloneFetchImageData(url);
  }
  try {
    const res = await fetch('/api/fetch-image-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      return await standaloneFetchImageData(url);
    }
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Failed to load image (${res.status})`);
    }
    return data;
  } catch {
    return await standaloneFetchImageData(url);
  }
}

export async function compressImageFile(file: File, maxDim = 1280): Promise<{
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () =>
        reject(new Error('Unsupported or unreadable image format (try JPG, PNG, or WebP).'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let mimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        let dataUrl = canvas.toDataURL(mimeType, 0.84);

        // Keep large PNG screenshots compact as JPEG so API gateways do not reject oversized payloads
        if (mimeType === 'image/png' && dataUrl.length > 650000) {
          mimeType = 'image/jpeg';
          dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        }
        if (dataUrl.length > 1400000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }

        const approxBytes = Math.round((dataUrl.length * 3) / 4);
        resolve({ dataUrl, mimeType, sizeBytes: approxBytes });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export interface JsonCheckResult {
  valid: boolean;
  looksLikeJson: boolean;
  formatted: string;
  lineCount: number;
  summary?: string;
  errorMessage?: string;
  errorLine?: number;
  errorColumn?: number;
}

export function validateJsonDetailed(raw: string): JsonCheckResult {
  const trimmed = raw.trim();
  const looksLikeJson =
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (!trimmed) {
    return {
      valid: false,
      looksLikeJson: false,
      formatted: raw,
      lineCount: 0,
      errorMessage: 'Empty input.',
    };
  }

  try {
    const parsed = JSON.parse(trimmed);
    const formatted = JSON.stringify(parsed, null, 2);
    let summary: string = typeof parsed;
    if (Array.isArray(parsed)) {
      summary = `Array (${parsed.length.toLocaleString()} items)`;
    } else if (parsed !== null && typeof parsed === 'object') {
      summary = `Object (${Object.keys(parsed).length.toLocaleString()} keys)`;
    }
    return {
      valid: true,
      looksLikeJson: true,
      formatted,
      lineCount: formatted.split('\n').length,
      summary,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
    let errorLine: number | undefined;
    let errorColumn: number | undefined;

    const lineColMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
    if (lineColMatch) {
      errorLine = Number(lineColMatch[1]);
      errorColumn = Number(lineColMatch[2]);
    } else {
      const posMatch = msg.match(/position\s+(\d+)/i);
      if (posMatch) {
        const pos = Math.min(Number(posMatch[1]), trimmed.length);
        const before = trimmed.slice(0, pos);
        const lines = before.split('\n');
        errorLine = lines.length;
        errorColumn = lines[lines.length - 1].length + 1;
      } else {
        // Modern V8 fallback: check common trailing comma or quote snippet in error message
        const trailingComma = /,\s*[}\]]/.exec(raw);
        if (trailingComma) {
          const before = raw.slice(0, trailingComma.index);
          const lines = before.split('\n');
          errorLine = lines.length;
          errorColumn = lines[lines.length - 1].length + 1;
        } else {
          const snippetMatch = msg.match(/"([^"]{3,40})"\s+is not valid JSON/i);
          if (snippetMatch) {
            const needle = snippetMatch[1].replace(/^\.\.\./, '');
            const idx = raw.indexOf(needle);
            if (idx !== -1) {
              const before = raw.slice(0, idx + needle.length);
              const lines = before.split('\n');
              errorLine = lines.length;
              errorColumn = lines[lines.length - 1].length + 1;
            }
          }
        }
      }
    }

    return {
      valid: false,
      looksLikeJson,
      formatted: raw,
      lineCount: raw.split('\n').length,
      errorMessage: msg,
      errorLine,
      errorColumn,
    };
  }
}

export function detectJsonString(raw: string): { isJson: boolean; formatted: string; lineCount: number } {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    const check = validateJsonDetailed(trimmed);
    if (check.valid) {
      return {
        isJson: true,
        formatted: check.formatted,
        lineCount: check.lineCount,
      };
    }
  }
  return { isJson: false, formatted: raw, lineCount: raw.split('\n').length };
}

function buildTextWithAttachments(msg: ChatMessage, maxAttachmentChars: number): string {
  const parts: string[] = [];
  if (msg.content.trim()) {
    parts.push(msg.content.trim());
  }
  if (msg.attachments && msg.attachments.length > 0) {
    for (const att of msg.attachments) {
      if (att.kind === 'json' || att.kind === 'code') {
        const label = att.kind === 'json' ? 'json' : att.name.split('.').pop() || 'text';
        const body = (att.content || '').slice(0, maxAttachmentChars);
        const truncatedNote =
          (att.content || '').length > maxAttachmentChars
            ? `\n... [truncated at ${maxAttachmentChars.toLocaleString()} of ${(att.content || '').length.toLocaleString()} chars]`
            : '';
        parts.push(`\n[Attached File: ${att.name}]\n\`\`\`${label}\n${body}${truncatedNote}\n\`\`\``);
      } else if (att.kind === 'pdf') {
        const body = (att.content || '').slice(0, maxAttachmentChars);
        parts.push(
          `\n[Attached PDF: ${att.name} (${att.pageCount || 1} pages)]\n${body}`
        );
      } else if (att.kind === 'excel') {
        const body = (att.content || '').slice(0, maxAttachmentChars);
        const sheetSummary = att.excelMeta
          ? ` (${att.excelMeta.sheetCount} sheets, ${att.excelMeta.totalRows} total rows)`
          : '';
        const truncatedNote =
          (att.content || '').length > maxAttachmentChars
            ? `\n... [truncated at ${maxAttachmentChars.toLocaleString()} of ${(att.content || '').length.toLocaleString()} chars]`
            : '';
        parts.push(`\n[Attached Excel Workbook: ${att.name}${sheetSummary}]\n${body}${truncatedNote}`);
      } else if (att.kind === 'apk') {
        const body = (att.content || '').slice(0, maxAttachmentChars);
        const apkSummary = att.apkMeta
          ? ` (${att.apkMeta.packageName || 'unknown package'}, v${att.apkMeta.versionName || '?'}, ${att.apkMeta.framework})`
          : '';
        parts.push(`\n[Attached Android APK: ${att.name}${apkSummary}]\n${body}`);
      } else if (att.kind === 'websearch' && att.searchResults && att.searchResults.length > 0) {
        const formatted = att.searchResults
          .map((r, i) => {
            const excerptBlock = r.pageExcerpt
              ? `\n   Page Excerpt: ${r.pageExcerpt}`
              : '';
            return `${i + 1}. ${r.title}\n   URL: ${r.url}\n   Summary: ${r.snippet}${excerptBlock}`;
          })
          .join('\n\n');
        parts.push(
          `\n[Live Web Search Results — retrieved from the internet for this message. Only use and cite sources that are directly relevant to the user's question and conversation topic; completely ignore any unrelated results.]\n${formatted}`
        );
      } else if (att.kind === 'link' && att.linkMeta) {
        if (att.linkMeta.error) {
          parts.push(`\n[Link Provided: ${att.linkMeta.url} — Could not fetch content: ${att.linkMeta.error}]`);
        } else {
          const imgList =
            att.linkMeta.images && att.linkMeta.images.length > 0
              ? `\nImages found on page:\n${att.linkMeta.images.map((i) => `- ${i.alt}: ${i.url}`).join('\n')}`
              : '';
          const linkList =
            att.linkMeta.links && att.linkMeta.links.length > 0
              ? `\nLinks found on page:\n${att.linkMeta.links.map((l) => `- ${l.text}: ${l.url}`).join('\n')}`
              : '';
          parts.push(
            `\n[Inspected Live Web Page — fetched directly for this message. Answer using this content and listed links.]\nURL: ${att.linkMeta.finalUrl}\nTitle: ${att.linkMeta.title}\nSite: ${att.linkMeta.siteName}\nDescription: ${att.linkMeta.description}${imgList}${linkList}\nPage Content:\n${att.linkMeta.excerpt}`
          );
        }
      }
    }
  }
  return parts.join('\n').trim();
}

function buildCombinedSystemPrompt(settings: AppSettings, chatMemory?: string): string {
  const sections: string[] = [];
  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  sections.push(
    `[Current Date & Live Web Access]\nToday is ${todayLabel}. This app automatically attaches live internet search results ([Live Web Search Results]) and live page text ([Inspected Live Web Page]) directly to user messages. When those blocks are present, trust and relay their up-to-date facts and URLs over your older training cutoff. If a specific fact is missing from the attached search results, briefly tell the user what exact phrase to ask so the app runs a targeted search—never claim the app cannot access the internet.`
  );
  if (settings.systemPrompt.trim()) {
    sections.push(settings.systemPrompt.trim());
  }
  if (settings.globalMemory?.trim()) {
    sections.push(`[Global User Memory]\n${settings.globalMemory.trim()}`);
  }
  if (chatMemory?.trim()) {
    sections.push(
      `[Conversation Memory — Preserve full continuity across API switches]\n${chatMemory.trim()}`
    );
  }
  return sections.join('\n\n').trim();
}

function splitInlineThinkTags(rawText: string): { content: string; thinking: string } {
  let thinking = '';
  let content = rawText;

  const fullThinkRegex = /<think>([\s\S]*?)<\/think>/gi;
  content = content.replace(fullThinkRegex, (_m, inner: string) => {
    thinking += (thinking ? '\n\n' : '') + inner.trim();
    return '';
  });

  const openIdx = content.toLowerCase().indexOf('<think>');
  if (openIdx !== -1) {
    const partialThink = content.slice(openIdx + 7);
    thinking += (thinking ? '\n\n' : '') + partialThink.trim();
    content = content.slice(0, openIdx);
  }

  return {
    content: content.trimStart(),
    thinking: thinking.trim(),
  };
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isLocalHostname(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1' ||
      u.hostname.startsWith('192.168.') ||
      u.hostname.startsWith('10.')
    );
  } catch {
    return false;
  }
}

export const MODEL_CAPABILITY_LABELS: Record<
  ModelCapabilityId,
  { short: string; detail: string }
> = {
  vision: {
    short: 'See pictures',
    detail: 'Can inspect attached photos, screenshots, charts & diagrams',
  },
  'image-gen': {
    short: 'Generate pictures',
    detail: 'Supports generating or editing pictures (when enabled by your API gateway)',
  },
  docs: {
    short: 'PDF, Excel & docs',
    detail: 'Can analyze, summarize, calculate & rewrite PDF, Excel/CSV, Word/text & JSON',
  },
  reasoning: {
    short: 'Deep thinking',
    detail: 'Step-by-step reasoning for complex math, logic & debugging',
  },
  coding: {
    short: 'Code & JSON',
    detail: 'Strong at programming, formulas, schemas & large JSON repair',
  },
  roleplay: {
    short: 'Best for roleplay',
    detail: 'Natural creative writing, character roleplay & expressive dialogue',
  },
  fast: {
    short: 'Fast',
    detail: 'Quick, low-latency everyday responses',
  },
};

export interface RawModelMetadata {
  id: string;
  displayName?: string;
  description?: string;
  ownedBy?: string;
  contextLength?: number;
  inputModalities?: string[];
  outputModalities?: string[];
  modality?: string;
  supportedMethods?: string[];
  capabilitiesObj?: Record<string, unknown>;
  type?: string;
  pricing?: Record<string, unknown>;
  isFreeFlag?: boolean;
  tier?: string;
  tags?: string[];
  cost?: unknown;
  price?: unknown;
  credits?: unknown;
}

function isZeroPriceValue(val: unknown): boolean {
  if (val === 0) return true;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/^\$/, '');
    if (!cleaned) return false;
    const num = Number(cleaned);
    return Number.isFinite(num) && num === 0;
  }
  return false;
}

function isPositivePriceValue(val: unknown): boolean {
  if (typeof val === 'number') return Number.isFinite(val) && val > 0;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/^\$/, '');
    if (!cleaned) return false;
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0;
  }
  return false;
}

export function detectIsFreeModel(meta: RawModelMetadata): boolean {
  if (meta.isFreeFlag === true) return true;

  const idLower = (meta.id || '').trim().toLowerCase();
  if (
    /:free$/i.test(idLower) ||
    /(?:^|\/)free(?:\/|$)/i.test(idLower) ||
    /(?:^|\/)free[-_]/i.test(idLower) ||
    /[-_]free(?:$|\/)/i.test(idLower) ||
    /(?:\(|\[)\s*free\s*(?:\)|\])/i.test(idLower)
  ) {
    return true;
  }

  const tierLower = (meta.tier || '').trim().toLowerCase();
  if (tierLower === 'free' || tierLower === 'free-tier' || tierLower === 'community-free') {
    return true;
  }

  if (
    Array.isArray(meta.tags) &&
    meta.tags.some((t) => String(t).trim().toLowerCase() === 'free')
  ) {
    return true;
  }

  const labelHaystack = `${meta.displayName || ''} ${meta.description || ''}`;
  if (
    /(?:\(|\[)\s*free\s*(?:\)|\])|\bfree\s+(?:tier|model|pool|quota|daily)\b|\$0\s*(?:\/|per)\s*(?:1m|m|1k|token)/i.test(
      labelHaystack
    )
  ) {
    return true;
  }

  if (
    isZeroPriceValue(meta.cost) ||
    isZeroPriceValue(meta.price) ||
    isZeroPriceValue(meta.credits)
  ) {
    return true;
  }

  if (meta.pricing && typeof meta.pricing === 'object') {
    const p = meta.pricing;
    const promptVal =
      p.prompt ?? p.input ?? p.prompt_price ?? p.input_price ?? p.text_input;
    const completionVal =
      p.completion ?? p.output ?? p.completion_price ?? p.output_price ?? p.text_output;
    const requestVal = p.request ?? p.per_request ?? p.credits ?? p.price;

    if (
      isPositivePriceValue(promptVal) ||
      isPositivePriceValue(completionVal) ||
      isPositivePriceValue(requestVal)
    ) {
      return false;
    }

    if (
      (isZeroPriceValue(promptVal) &&
        (completionVal === undefined || isZeroPriceValue(completionVal))) ||
      isZeroPriceValue(requestVal)
    ) {
      return true;
    }
  }

  return false;
}

export function isModelFree(model: Pick<ModelOption, 'id' | 'label' | 'description' | 'isFree'>): boolean {
  if (model.isFree) return true;
  return detectIsFreeModel({
    id: model.id,
    displayName: model.label !== model.id ? model.label : undefined,
    description: model.description,
  });
}

function formatContextLabel(tokens?: number): string {
  if (!tokens || !Number.isFinite(tokens) || tokens <= 0) return '';
  if (tokens >= 990000) {
    const millions =
      tokens >= 1900000 && tokens <= 2150000 ? 2 : Math.max(1, Math.round(tokens / 1000000));
    return `${millions}M ctx`;
  }
  return `${Math.max(1, Math.round(tokens / 1000))}K ctx`;
}

export function detectModelCapabilities(meta: RawModelMetadata): {
  capabilities: ModelCapabilityId[];
  supportsVision: boolean;
  supportsImageGen: boolean;
  isReasoning: boolean;
  isFree: boolean;
  bestFor: string;
  contextLabel: string;
  capabilitySummary: string;
  descriptionLine: string;
} {
  const id = meta.id.trim();
  const isFree = detectIsFreeModel(meta);
  const haystack = `${id} ${meta.displayName || ''} ${meta.description || ''}`.toLowerCase();
  const idLower = id.toLowerCase();

  const inputMods = Array.isArray(meta.inputModalities)
    ? meta.inputModalities.map((m) => String(m).toLowerCase())
    : [];
  const outputMods = Array.isArray(meta.outputModalities)
    ? meta.outputModalities.map((m) => String(m).toLowerCase())
    : [];
  const modalityStr = (meta.modality || '').toLowerCase();
  const supportedMethods = Array.isArray(meta.supportedMethods)
    ? meta.supportedMethods.map((m) => String(m).toLowerCase())
    : [];
  const capObj = meta.capabilitiesObj || {};
  const rawType = (meta.type || '').toLowerCase();

  // 1. Image Generation detection
  const hasExplicitImgOutput =
    outputMods.includes('image') ||
    /->.*image/.test(modalityStr) ||
    capObj.image_generation === true ||
    capObj.imageGeneration === true ||
    rawType === 'image' ||
    (supportedMethods.includes('predict') && /imagen/i.test(idLower));

  const matchesImgGenName =
    /flux|dall-e|gpt-image|imagen|flash-image|image-preview|image-generation|nano-banana|sdxl|stable-diffusion|recraft|ideogram|kolors|playground-v|seedream|wanx|qwen-image/i.test(
      idLower
    );

  const supportsImageGen = Boolean(hasExplicitImgOutput || matchesImgGenName);

  // Pure image-only generator (cannot act as a general PDF/Excel text chatbot)
  const isPureImageModel =
    supportsImageGen &&
    outputMods.length > 0 &&
    !outputMods.includes('text')
      ? true
      : supportsImageGen &&
        /^(?:.*\/)?(?:flux|dall-e|imagen|sdxl|stable-diffusion|recraft|ideogram|kolors|playground-v|seedream|wanx)/i.test(
          idLower
        ) &&
        !idLower.includes('gemini') &&
        !idLower.includes('gpt-image');

  // 2. Vision (See pictures) detection — stay accurate, never fake vision on text-only models
  const hasExplicitVisionInput =
    inputMods.includes('image') ||
    /image.*->/.test(modalityStr) ||
    capObj.vision === true ||
    capObj.image_input === true;

  const hasExplicitTextOnlyInput =
    inputMods.length > 0 && !inputMods.includes('image');

  const matchesVisionId =
    /vision|\bvl\b|-vl\b|_vl\b|4v\b|4\.5v|4\.6v|5v\b|pixtral|internvl|minicpm-v|kimi-vl|qwen[\d.]*-?vl|glm-4v|glm-4\.5v|glm-4\.6v|glm-5v|multimodal/i.test(
      idLower
    ) ||
    (/gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|gpt-4-turbo|\bo3(?:-|$)|\bo4(?:-|$)|chatgpt-4o|gpt-image/i.test(
      idLower
    ) &&
      !/audio|transcribe|tts|realtime/i.test(idLower)) ||
    /claude-3|claude-sonnet-4|claude-opus-4|claude-haiku-4|claude-4/i.test(idLower) ||
    (/gemini-(?:1\.5|2|3|4)|gemma-3-(?:4b|12b|27b)|learnlm/i.test(idLower) &&
      !/embedding|tts/i.test(idLower)) ||
    /llama-3\.2-(?:11b|90b)|llama-4|grok-2-vision|grok-[^/]*vision|grok-4(?:-fast|-heavy|-1)?$|mistral-(?:small|medium)-3|command-a-vision|nano-banana/i.test(
      idLower
    );

  const isKnownTextOnly =
    /deepseek-r1|deepseek-v3|deepseek-v4|deepseek-chat|deepseek-reasoner|\bqwq\b|\bo1-mini\b|codestral|devstral/i.test(
      idLower
    ) && !/vl|vision/i.test(idLower);

  const supportsVision = hasExplicitVisionInput
    ? true
    : hasExplicitTextOnlyInput
    ? /vl\b|vision|4v\b|image-preview/i.test(idLower)
    : !isPureImageModel && !isKnownTextOnly && matchesVisionId;

  // 3. Docs (Analyze & rewrite PDF, Excel, Word/text, JSON)
  const supportsDocs = !isPureImageModel && rawType !== 'audio' && rawType !== 'embedding';

  // 4. Deep Thinking / Reasoning
  const isReasoning =
    capObj.reasoning === true ||
    (!supportsImageGen &&
      /\bo1\b|\bo3\b|\bo4\b|gpt-5|-r1\b|r1\b|reasoner|thinking|\bqwq\b|qwen3|gemini-2\.5|gemini-3|gemini-4|sonnet-4|opus-4|3\.7|3-7|glm-5|glm-4\.5|grok-3-mini|grok-4|magistral/i.test(
        haystack
      ));

  // 5. Coding & JSON
  const supportsCoding =
    supportsDocs &&
    !supportsImageGen &&
    (/coder|codestral|devstral|gpt-4|gpt-5|\bo3\b|\bo4\b|claude|deepseek|gemini|qwen|glm-|llama-4|mistral|grok/i.test(
      idLower
    ) ||
      !(/uncensored|mythomax|lumimaid|noromaid|roleplay|-rp\b/i.test(idLower)));

  // 6. Best for Roleplay / Creative Storytelling
  const isDedicatedRp =
    /uncensored|notrack|hermes|mythomax|roleplay|-rp\b|\brp\b|lumimaid|eva-|noromaid|euryale|magnum|stheno|midnight-rose|dolphin|wizardlm/i.test(
      haystack
    );
  const isExpressiveChat =
    supportsDocs &&
    !supportsImageGen &&
    !/\bo1\b|\bo3\b|\bo4\b|\bqwq\b|coder|codestral|devstral|reasoner/i.test(idLower) &&
    /deepseek-v3|deepseek-v4|deepseek-chat|claude-sonnet|claude-opus|claude-3|glm-4|glm-5|llama-3|llama-4|mistral|mixtral|nemo|gemma|grok|qwen2\.5|qwen3|gpt-4o|gpt-4\.1|gpt-4\.5|gemini-2\.5/i.test(
      idLower
    );
  const supportsRoleplay = Boolean(isDedicatedRp || isExpressiveChat);

  // 7. Fast / Lightweight
  const isFast =
    (/flash|mini|nano|lite|haiku|:free|turbo|instant|schnell|\b8b\b|\b7b\b|\b9b\b|\b4b\b|\b3b\b|small/i.test(
      idLower
    ) &&
      !/\bpro\b|opus|ultra|405b|671b/i.test(idLower)) ||
    false;

  const capabilities: ModelCapabilityId[] = [];
  if (supportsVision) capabilities.push('vision');
  if (supportsImageGen) capabilities.push('image-gen');
  if (supportsDocs) capabilities.push('docs');
  if (isReasoning) capabilities.push('reasoning');
  if (supportsCoding) capabilities.push('coding');
  if (supportsRoleplay) capabilities.push('roleplay');
  if (isFast) capabilities.push('fast');

  let bestFor = 'General Chat';
  if (isPureImageModel) {
    bestFor = 'Generate Pictures';
  } else if (supportsImageGen && supportsDocs) {
    bestFor = 'Chat + Generate Pictures';
  } else if (isDedicatedRp) {
    bestFor = 'Best for Roleplay & Creative';
  } else if (supportsVision && isReasoning && supportsCoding) {
    bestFor = 'Vision, Docs, Excel & Thinking';
  } else if (supportsVision && isFast) {
    bestFor = 'Fast Vision, PDF & Excel';
  } else if (supportsVision) {
    bestFor = 'Vision, PDF & Excel';
  } else if (isReasoning && supportsCoding) {
    bestFor = 'Deep Thinking, Code & Excel';
  } else if (supportsRoleplay) {
    bestFor = 'Roleplay, Writing & Chat';
  } else if (supportsDocs) {
    bestFor = 'PDF, Excel, JSON & Chat';
  }

  const contextLabel = formatContextLabel(meta.contextLength);
  const capabilitySummaryParts = capabilities.map((c) => MODEL_CAPABILITY_LABELS[c].short);
  if (supportsDocs && meta.contextLength && meta.contextLength >= 100000) {
    capabilitySummaryParts.push(`Long docs (${contextLabel})`);
  }
  const capabilitySummary = capabilitySummaryParts.join(' · ') || 'General text chat';

  const ownerHint =
    meta.displayName && meta.displayName !== id
      ? meta.displayName
      : meta.ownedBy && meta.ownedBy !== id
      ? meta.ownedBy
      : '';
  const descriptionLine = [ownerHint, bestFor, contextLabel].filter(Boolean).join(' · ');

  return {
    capabilities,
    supportsVision,
    supportsImageGen,
    isReasoning,
    isFree,
    bestFor,
    contextLabel,
    capabilitySummary,
    descriptionLine,
  };
}

export function normalizeModelOption(m: ModelOption): ModelOption {
  const computedIsFree = isModelFree(m);
  if (
    m.capabilities &&
    m.capabilities.length > 0 &&
    m.bestFor &&
    m.capabilitySummary &&
    m.isFree !== undefined
  ) {
    return m;
  }
  const detected = detectModelCapabilities({
    id: m.id,
    displayName: m.label !== m.id ? m.label : undefined,
    description: m.description,
    isFreeFlag: m.isFree,
  });
  return {
    ...m,
    isReasoning: m.isReasoning ?? detected.isReasoning,
    supportsVision: m.supportsVision ?? detected.supportsVision,
    supportsImageGen: m.supportsImageGen ?? detected.supportsImageGen,
    isFree: m.isFree ?? (computedIsFree || detected.isFree),
    capabilities:
      m.capabilities && m.capabilities.length > 0 ? m.capabilities : detected.capabilities,
    bestFor: m.bestFor || detected.bestFor,
    contextLabel: m.contextLabel || detected.contextLabel,
    capabilitySummary: m.capabilitySummary || detected.capabilitySummary,
  };
}

export async function scanAvailableModels(settings: AppSettings): Promise<ModelOption[]> {
  const apiKey = settings.apiKey.trim();
  const baseUrl = normalizeBaseUrl(settings.baseUrl || 'https://api.openai.com/v1');
  if (!apiKey && !isLocalHostname(baseUrl)) {
    throw new Error('Enter an API key or local Base URL to scan models.');
  }

  const useProxy = settings.useCorsProxy && !isLocalHostname(baseUrl);
  const isGeminiNative =
    settings.apiFormat === 'gemini-native' ||
    (baseUrl.includes('generativelanguage.googleapis.com/v1beta') && !baseUrl.endsWith('/openai'));
  const isAnthropic =
    settings.apiFormat === 'anthropic' || baseUrl.includes('api.anthropic.com');

  let targetUrl = '';
  const headers: Record<string, string> = {};

  if (isGeminiNative) {
    targetUrl = `${baseUrl}/models?pageSize=100`;
    if (apiKey) headers['x-goog-api-key'] = apiKey;
  } else if (isAnthropic) {
    targetUrl = `${baseUrl}/models`;
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    const cleanRoot = baseUrl.replace(/\/chat\/completions$/, '');
    targetUrl = `${cleanRoot}/models`;
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
  }

  let res: Response | null = null;
  if (isStandaloneNative()) {
    res = await standaloneChatFetch({
      targetUrl,
      method: 'GET',
      headers,
      stream: false,
    });
  } else if (useProxy) {
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch('/api/chat-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl,
          method: 'GET',
          headers,
          stream: false,
        }),
      });
      if (res.status === 404 || res.status === 405) {
        res = await fetch(targetUrl, { method: 'GET', headers });
        break;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        const previewText = await res.clone().text().catch(() => '');
        if (/starting server/i.test(previewText) && attempt < 2) {
          await sleepWithSignal(1600);
          continue;
        }
        throw new Error(formatHtmlApiError(previewText));
      }
      break;
    }
  } else {
    res = await fetch(targetUrl, { method: 'GET', headers });
  }

  if (!res) {
    throw new Error('Could not connect to model scan endpoint.');
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(parseApiError(res.status, errText));
  }

  const rawText = await res.text();
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    if (rawText.trim().startsWith('<')) {
      throw new Error(formatHtmlApiError(rawText));
    }
    throw new Error(`Invalid model list from API: ${rawText.slice(0, 160)}`);
  }

  if (isGeminiNative) {
    const models = Array.isArray(data?.models) ? data.models : [];
    const list: ModelOption[] = models
      .filter((m: { supportedGenerationMethods?: string[]; name?: string }) => {
        const methods = Array.isArray(m.supportedGenerationMethods)
          ? m.supportedGenerationMethods
          : [];
        const name = (m.name || '').toLowerCase();
        if (/embedding|aqa/i.test(name)) return false;
        return (
          methods.includes('generateContent') ||
          (methods.includes('predict') && /imagen/i.test(name))
        );
      })
      .map(
        (m: {
          name: string;
          displayName?: string;
          description?: string;
          inputTokenLimit?: number;
          supportedGenerationMethods?: string[];
        }) => {
          const id = m.name.replace(/^models\//, '');
          const detected = detectModelCapabilities({
            id,
            displayName: m.displayName,
            description: m.description,
            contextLength: m.inputTokenLimit,
            supportedMethods: m.supportedGenerationMethods,
          });
          return {
            id,
            label: id,
            description: detected.descriptionLine || m.displayName || 'Gemini',
            isReasoning: detected.isReasoning,
            supportsVision: detected.supportsVision,
            supportsImageGen: detected.supportsImageGen,
            isFree: detected.isFree,
            capabilities: detected.capabilities,
            bestFor: detected.bestFor,
            contextLabel: detected.contextLabel,
            capabilitySummary: detected.capabilitySummary,
            providerHint: 'gemini' as const,
            isScanned: true,
          };
        }
      );
    return list.sort((a, b) => {
      if (Boolean(a.isFree) !== Boolean(b.isFree)) return a.isFree ? -1 : 1;
      return b.id.localeCompare(a.id);
    });
  }

  const rawList = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data?.models)
    ? data.models
    : [];

  const parsed: ModelOption[] = rawList
    .filter((item: { id?: string; model?: string }) => {
      const id = String(item?.id || item?.model || '').toLowerCase();
      if (!id) return false;
      // Filter out non-chat utility endpoints (embeddings, rerankers, moderation, whisper)
      if (/(?:^|\/)(?:text-embedding|embedding-|bge-|rerank|whisper-|omni-moderation|text-moderation)/i.test(id)) {
        return false;
      }
      return true;
    })
    .map(
      (item: {
        id?: string;
        model?: string;
        name?: string;
        display_name?: string;
        description?: string;
        context_length?: number;
        max_context_length?: number;
        input_token_limit?: number;
        owned_by?: string;
        type?: string;
        modality?: string;
        input_modalities?: string[];
        output_modalities?: string[];
        capabilities?: Record<string, unknown>;
        pricing?: Record<string, unknown>;
        is_free?: boolean;
        free?: boolean;
        tier?: string;
        plan?: string;
        access?: string;
        quota_type?: string;
        billing_tier?: string;
        tags?: string[];
        labels?: string[];
        categories?: string[];
        cost?: unknown;
        price?: unknown;
        credits?: unknown;
        credits_required?: unknown;
        architecture?: {
          modality?: string;
          input_modalities?: string[];
          output_modalities?: string[];
        };
      }) => {
        const id = String(item.id || item.model);
        const contextLength =
          item.context_length || item.max_context_length || item.input_token_limit;
        const inputModalities =
          item.architecture?.input_modalities || item.input_modalities;
        const outputModalities =
          item.architecture?.output_modalities || item.output_modalities;
        const modality = item.architecture?.modality || item.modality;
        const rawTags = [
          ...(Array.isArray(item.tags) ? item.tags : []),
          ...(Array.isArray(item.labels) ? item.labels : []),
          ...(Array.isArray(item.categories) ? item.categories : []),
        ].map(String);

        const detected = detectModelCapabilities({
          id,
          displayName: item.display_name || item.name,
          description: item.description,
          ownedBy: item.owned_by,
          contextLength,
          inputModalities,
          outputModalities,
          modality,
          capabilitiesObj: item.capabilities,
          type: item.type,
          pricing: item.pricing,
          isFreeFlag: item.is_free === true || item.free === true,
          tier: item.tier || item.plan || item.access || item.quota_type || item.billing_tier,
          tags: rawTags,
          cost: item.cost,
          price: item.price,
          credits: item.credits ?? item.credits_required,
        });

        return {
          id,
          label: id,
          description: detected.descriptionLine || 'Available via API',
          isReasoning: detected.isReasoning,
          supportsVision: detected.supportsVision,
          supportsImageGen: detected.supportsImageGen,
          isFree: detected.isFree,
          capabilities: detected.capabilities,
          bestFor: detected.bestFor,
          contextLabel: detected.contextLabel,
          capabilitySummary: detected.capabilitySummary,
          isScanned: true,
        };
      }
    );

  return parsed.sort((a, b) => {
    if (Boolean(a.isFree) !== Boolean(b.isFree)) return a.isFree ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}

export function buildLocalMemoryFallback(conv: Conversation): string {
  const bullets: string[] = [];
  for (const m of conv.messages.slice(-16)) {
    const clean = m.content.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const prefix = m.role === 'user' ? 'User' : 'Assistant';
    bullets.push(`- ${prefix}: ${clean.slice(0, 220)}${clean.length > 220 ? '...' : ''}`);
  }
  return bullets.join('\n');
}

export async function generateChatMemorySummary(
  conv: Conversation,
  settings: AppSettings
): Promise<string> {
  const transcript = conv.messages
    .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 2000)}`)
    .join('\n\n')
    .slice(-30000);

  const summaryPrompt: ChatMessage = {
    id: 'mem-req',
    role: 'user',
    timestamp: Date.now(),
    content: `Summarize the key facts, user goals, technical decisions, code/JSON details, and context from this conversation into concise bullet points so another AI model can continue this exact chat seamlessly without losing memory.\n\nExisting Memory:\n${
      conv.memory || 'None'
    }\n\nRecent Messages:\n${transcript}`,
  };

  try {
    const res = await sendChatRequest(
      [summaryPrompt],
      {
        ...settings,
        systemPrompt: 'You create accurate, concise conversation memory summaries.',
        thinkingEffort: 'minimal',
      },
      { onUpdate: () => {} },
      undefined
    );
    return res.content.trim() || buildLocalMemoryFallback(conv);
  } catch {
    return buildLocalMemoryFallback(conv);
  }
}

export interface StreamCallbacks {
  onUpdate: (partial: {
    content: string;
    thinking: string;
    attachments?: MessageAttachment[];
  }) => void;
  signal?: AbortSignal;
}

function isImageGenerationModel(model: string, settings: AppSettings): boolean {
  const fromList = [...settings.scannedModels, ...settings.customModels].find(
    (m) => m.id === model
  );
  if (fromList?.supportsImageGen) return true;
  return detectModelCapabilities({ id: model }).supportsImageGen;
}

export async function sendChatRequest(
  messages: ChatMessage[],
  settings: AppSettings,
  callbacks: StreamCallbacks,
  chatMemory?: string
): Promise<{ content: string; thinking: string; attachments?: MessageAttachment[] }> {
  const apiKey = settings.apiKey.trim();
  const baseUrl = normalizeBaseUrl(settings.baseUrl || 'https://api.openai.com/v1');
  const model = settings.model.trim() || 'gpt-4.1';

  if (!apiKey && !isLocalHostname(baseUrl)) {
    throw new Error('Please enter or select an API Profile in Settings before sending.');
  }

  const shouldUseProxy = settings.useCorsProxy && !isLocalHostname(baseUrl);
  const combinedSystem = buildCombinedSystemPrompt(settings, chatMemory);
  const maxAttachChars = settings.maxJsonChars || 500000;
  const wantsImageGen = isImageGenerationModel(model, settings);

  if (
    settings.apiFormat === 'gemini-native' ||
    (baseUrl.includes('generativelanguage.googleapis.com/v1beta') && !baseUrl.endsWith('/openai'))
  ) {
    return sendGeminiNative(
      messages,
      settings,
      baseUrl,
      model,
      apiKey,
      shouldUseProxy,
      combinedSystem,
      maxAttachChars,
      callbacks,
      wantsImageGen
    );
  }

  if (settings.apiFormat === 'anthropic' || baseUrl.includes('api.anthropic.com')) {
    return sendAnthropic(
      messages,
      settings,
      baseUrl,
      model,
      apiKey,
      shouldUseProxy,
      combinedSystem,
      maxAttachChars,
      callbacks
    );
  }

  if (wantsImageGen && !baseUrl.includes('openrouter.ai')) {
    return sendOpenAIImageGeneration(
      messages,
      settings,
      baseUrl,
      model,
      apiKey,
      shouldUseProxy,
      combinedSystem,
      maxAttachChars,
      callbacks,
      true
    );
  }

  return sendOpenAICompatible(
    messages,
    settings,
    baseUrl,
    model,
    apiKey,
    shouldUseProxy,
    combinedSystem,
    maxAttachChars,
    callbacks,
    wantsImageGen
  );
}

function formatHtmlApiError(rawBody: string): string {
  if (/starting server/i.test(rawBody)) {
    return 'The app server was still waking up after a restart. Wait a moment and tap Retry Here.';
  }
  const titleMatch = rawBody.match(/<title>([^<]+)<\/title>/i);
  const titleHint = titleMatch?.[1]?.trim() ? ` (${titleMatch[1].trim()})` : '';
  return `The API returned a web page${titleHint} instead of JSON. Check your Base URL in Settings or switch API Profiles.`;
}

async function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function performFetch(
  targetUrl: string,
  headers: Record<string, string>,
  body: unknown,
  stream: boolean,
  useProxy: boolean,
  signal?: AbortSignal
): Promise<Response> {
  if (isStandaloneNative()) {
    return standaloneChatFetch({
      targetUrl,
      method: 'POST',
      headers,
      body,
      stream,
      signal,
    });
  }

  if (useProxy) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch('/api/chat-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl,
          method: 'POST',
          headers,
          body,
          stream,
        }),
        signal,
      });

      if (res.status === 404 || res.status === 405) {
        return fetch(targetUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal,
        });
      }

      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        const previewText = await res.clone().text().catch(() => '');
        if (/starting server/i.test(previewText)) {
          if (attempt < 2) {
            await sleepWithSignal(1600, signal);
            continue;
          }
          throw new Error(formatHtmlApiError(previewText));
        }
        if (previewText.trim().startsWith('<')) {
          throw new Error(formatHtmlApiError(previewText));
        }
      }

      return res;
    }
  }

  return fetch(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });
}

function mapEffortToOpenAI(effort: ThinkingEffort): 'low' | 'medium' | 'high' {
  if (effort === 'minimal' || effort === 'low') return 'low';
  if (effort === 'high') return 'high';
  return 'medium';
}

function extractOpenAITextContent(rawContent: unknown): string {
  if (typeof rawContent === 'string') return rawContent;
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function emptyReplyError(hasImages: boolean, model: string): Error {
  if (hasImages) {
    return new Error(
      `Model "${model}" returned an empty reply for your picture. This model cannot see pictures on this API — switch to a "See Pics" model (like gemini-2.5-flash, gpt-4.1, or claude-sonnet-4) or another API Profile.`
    );
  }
  return new Error(
    `Model "${model}" returned an empty reply. Check your API quota or switch API Profiles.`
  );
}

function detectBase64ImageMime(b64: string): string {
  const head = b64.slice(0, 12);
  if (head.startsWith('/9j/')) return 'image/jpeg';
  if (head.startsWith('iVBOR')) return 'image/png';
  if (head.startsWith('UklGR')) return 'image/webp';
  if (head.startsWith('R0lGOD')) return 'image/gif';
  return 'image/png';
}

async function resolveGeneratedImageUrl(
  rawUrl: string,
  model: string,
  idx: number
): Promise<MessageAttachment> {
  const safeName = `${model.replace(/[^a-z0-9_-]+/gi, '-')}-${Date.now()}-${idx + 1}.png`;
  if (rawUrl.startsWith('data:image/')) {
    const mimeMatch = rawUrl.match(/^data:([^;,]+)/);
    return {
      id: `att-gen-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'image',
      name: safeName,
      mimeType: mimeMatch?.[1] || 'image/png',
      dataUrl: rawUrl,
    };
  }
  try {
    const imgData = await fetchImageAsDataUrl(rawUrl);
    if (imgData.dataUrl) {
      return {
        id: `att-gen-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'image',
        name: safeName,
        mimeType: imgData.mimeType || 'image/png',
        dataUrl: imgData.dataUrl,
      };
    }
  } catch {
    // Fall back to direct remote URL
  }
  return {
    id: `att-gen-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'image',
    name: safeName,
    mimeType: 'image/png',
    dataUrl: rawUrl,
  };
}

function extractOpenAIMessageImages(messageObj: Record<string, unknown> | undefined): string[] {
  if (!messageObj) return [];
  const urls: string[] = [];
  if (Array.isArray(messageObj.images)) {
    for (const img of messageObj.images) {
      if (typeof img === 'string') {
        urls.push(img);
      } else if (img && typeof img === 'object') {
        const rec = img as Record<string, unknown>;
        const imageUrl = rec.image_url as Record<string, unknown> | string | undefined;
        if (typeof imageUrl === 'string') urls.push(imageUrl);
        else if (imageUrl && typeof imageUrl.url === 'string') urls.push(imageUrl.url);
        else if (typeof rec.url === 'string') urls.push(rec.url);
        else if (typeof rec.b64_json === 'string') {
          urls.push(`data:${detectBase64ImageMime(rec.b64_json)};base64,${rec.b64_json}`);
        }
      }
    }
  }
  if (Array.isArray(messageObj.content)) {
    for (const part of messageObj.content) {
      if (part && typeof part === 'object') {
        const rec = part as Record<string, unknown>;
        if (rec.type === 'image_url') {
          const iu = rec.image_url as Record<string, unknown> | string | undefined;
          if (typeof iu === 'string') urls.push(iu);
          else if (iu && typeof iu.url === 'string') urls.push(iu.url);
        } else if (rec.type === 'image' && typeof rec.data === 'string') {
          urls.push(`data:${detectBase64ImageMime(rec.data)};base64,${rec.data}`);
        }
      }
    }
  }
  return urls;
}

async function sendOpenAIImageGeneration(
  messages: ChatMessage[],
  settings: AppSettings,
  baseUrl: string,
  model: string,
  apiKey: string,
  useProxy: boolean,
  combinedSystem: string,
  maxAttachChars: number,
  callbacks: StreamCallbacks,
  allowChatFallback: boolean
): Promise<{ content: string; thinking: string; attachments?: MessageAttachment[] }> {
  const cleanRoot = baseUrl
    .replace(/\/chat\/completions$/, '')
    .replace(/\/images\/generations$/, '');
  const endpoint = `${cleanRoot}/images/generations`;

  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const promptText =
    (lastUser?.content || '').trim() || 'A detailed high quality illustration';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  let body: Record<string, unknown> = {
    model,
    prompt: promptText,
    n: 1,
    response_format: 'b64_json',
  };

  let res = await performFetch(endpoint, headers, body, false, useProxy, callbacks.signal);
  let rawText = '';

  if (!res.ok) {
    rawText = await res.text().catch(() => res.statusText);
    // Some gateways do not accept response_format (e.g. gpt-image-1 or custom Gemini wrappers)
    if (res.status === 400 && /response_format|unknown|unrecognized/i.test(rawText)) {
      body = { model, prompt: promptText, n: 1 };
      res = await performFetch(endpoint, headers, body, false, useProxy, callbacks.signal);
      if (!res.ok) {
        rawText = await res.text().catch(() => res.statusText);
      }
    }
  }

  if (!res.ok) {
    const errBody = rawText || (await res.text().catch(() => res.statusText));
    if (
      allowChatFallback &&
      (res.status === 404 ||
        res.status === 405 ||
        /chat\/completions|not supported on .*images/i.test(errBody))
    ) {
      return sendOpenAICompatible(
        messages,
        settings,
        baseUrl,
        model,
        apiKey,
        useProxy,
        combinedSystem,
        maxAttachChars,
        callbacks,
        true
      );
    }
    throw new Error(parseApiError(res.status, errBody));
  }

  const jsonText = rawText || (await res.text());
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(jsonText) as Record<string, unknown>;
  } catch {
    if (jsonText.trim().startsWith('<')) {
      throw new Error(formatHtmlApiError(jsonText));
    }
    throw new Error(`Invalid image response from API: ${jsonText.slice(0, 200)}`);
  }

  if (data?.error) {
    throw new Error(parseApiError(res.status, jsonText));
  }

  const items = Array.isArray(data?.data)
    ? (data.data as Array<Record<string, unknown>>)
    : data?.b64_json || data?.url
    ? [data]
    : [];

  const attachments: MessageAttachment[] = [];
  const revisedPrompts: string[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (typeof item.revised_prompt === 'string' && item.revised_prompt.trim()) {
      revisedPrompts.push(item.revised_prompt.trim());
    }
    if (typeof item.b64_json === 'string' && item.b64_json.trim()) {
      const b64 = item.b64_json.replace(/\s+/g, '');
      const mimeType = detectBase64ImageMime(b64);
      attachments.push({
        id: `att-gen-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'image',
        name: `${model.replace(/[^a-z0-9_-]+/gi, '-')}-${Date.now()}-${i + 1}.${
          mimeType === 'image/jpeg' ? 'jpg' : 'png'
        }`,
        mimeType,
        dataUrl: `data:${mimeType};base64,${b64}`,
      });
    } else if (typeof item.url === 'string' && item.url.trim()) {
      attachments.push(await resolveGeneratedImageUrl(item.url.trim(), model, i));
    }
  }

  if (attachments.length === 0) {
    throw new Error(
      `Model "${model}" completed the request but returned no image data.`
    );
  }

  const caption = revisedPrompts[0] || `Generated image using \`${model}\`.`;
  const result = { content: caption, thinking: '', attachments };
  callbacks.onUpdate(result);
  return result;
}

async function sendOpenAICompatible(
  messages: ChatMessage[],
  settings: AppSettings,
  baseUrl: string,
  model: string,
  apiKey: string,
  useProxy: boolean,
  combinedSystem: string,
  maxAttachChars: number,
  callbacks: StreamCallbacks,
  wantsImageOutput = false,
  forceNoStream = false
): Promise<{ content: string; thinking: string; attachments?: MessageAttachment[] }> {
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const hasAnyImages = messages.some((m) =>
    (m.attachments || []).some((a) => a.kind === 'image' && a.dataUrl)
  );

  const formattedMessages: Array<Record<string, unknown>> = [];
  if (combinedSystem) {
    formattedMessages.push({
      role: 'system',
      content: combinedSystem,
    });
  }

  for (const msg of messages) {
    if (msg.role === 'system') continue;
    const textBody = buildTextWithAttachments(msg, maxAttachChars);
    const images = (msg.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);

    if (images.length > 0 && msg.role === 'user') {
      const contentParts: Array<Record<string, unknown>> = [
        {
          type: 'text',
          text: textBody || 'Please describe and analyze the attached image(s).',
        },
      ];
      for (const img of images) {
        contentParts.push({
          type: 'image_url',
          image_url: { url: img.dataUrl },
        });
      }
      formattedMessages.push({ role: 'user', content: contentParts });
    } else {
      formattedMessages.push({
        role: msg.role,
        content: textBody || ' ',
      });
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  if (baseUrl.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'ArevirVan Ai App';
  }

  const shouldStream = !wantsImageOutput && !forceNoStream;
  const payload: Record<string, unknown> = {
    model,
    messages: formattedMessages,
    stream: shouldStream,
  };

  if (wantsImageOutput && baseUrl.includes('openrouter.ai')) {
    payload.modalities = ['image', 'text'];
  }

  if (/^(o1|o3|o4|gpt-5)/i.test(model)) {
    payload.reasoning_effort = mapEffortToOpenAI(settings.thinkingEffort);
  } else if (baseUrl.includes('openrouter.ai') && /thinking|reason|r1|o3|sonnet-4/i.test(model)) {
    payload.reasoning = { effort: mapEffortToOpenAI(settings.thinkingEffort) };
  }

  const res = await performFetch(endpoint, headers, payload, shouldStream, useProxy, callbacks.signal);
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    if (/images\/generations/i.test(errText)) {
      return sendOpenAIImageGeneration(
        messages,
        settings,
        baseUrl,
        model,
        apiKey,
        useProxy,
        combinedSystem,
        maxAttachChars,
        callbacks,
        false
      );
    }
    throw new Error(parseApiError(res.status, errText));
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.body || !shouldStream || contentType.includes('application/json')) {
    const rawBodyText = await res.text();
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(rawBodyText) as Record<string, unknown>;
    } catch {
      if (rawBodyText.trim().startsWith('<')) {
        throw new Error(formatHtmlApiError(rawBodyText));
      }
      throw new Error(`Invalid response from API: ${rawBodyText.slice(0, 200)}`);
    }
    if (json?.error) {
      throw new Error(parseApiError(res.status, rawBodyText));
    }
    const choices = Array.isArray(json?.choices) ? json.choices : [];
    const firstChoice = choices[0] as Record<string, unknown> | undefined;
    const messageObj = firstChoice?.message as Record<string, unknown> | undefined;
    const rawContent =
      extractOpenAITextContent(messageObj?.content) ||
      (typeof firstChoice?.text === 'string' ? firstChoice.text : '');
    const rawReasoning =
      typeof messageObj?.reasoning_content === 'string'
        ? messageObj.reasoning_content
        : typeof messageObj?.reasoning === 'string'
        ? messageObj.reasoning
        : '';

    const extractedImgUrls = extractOpenAIMessageImages(messageObj);
    const attachments: MessageAttachment[] = [];
    for (let i = 0; i < extractedImgUrls.length; i++) {
      attachments.push(await resolveGeneratedImageUrl(extractedImgUrls[i], model, i));
    }

    const split = splitInlineThinkTags(rawContent);
    const finalRes = {
      content: split.content || (attachments.length > 0 ? `Generated image using \`${model}\`.` : ''),
      thinking: [rawReasoning, split.thinking].filter(Boolean).join('\n\n'),
      ...(attachments.length > 0 ? { attachments } : {}),
    };
    if (!finalRes.content && !finalRes.thinking && attachments.length === 0) {
      throw emptyReplyError(hasAnyImages, model);
    }
    callbacks.onUpdate(finalRes);
    return finalRes;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let rawAll = '';
  let rawContent = '';
  let rawReasoning = '';

  const processLine = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith('data:')) return false;
    const dataStr = trimmed.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return false;
    const parsed = JSON.parse(dataStr);
    if (parsed?.error) {
      throw new Error(parseApiError(res.status, dataStr));
    }
    const delta = parsed?.choices?.[0]?.delta;
    const messageFallback = parsed?.choices?.[0]?.message;
    let changed = false;
    if (delta) {
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
        rawReasoning += delta.reasoning_content;
        changed = true;
      } else if (typeof delta.reasoning === 'string' && delta.reasoning) {
        rawReasoning += delta.reasoning;
        changed = true;
      }
      const deltaText = extractOpenAITextContent(delta.content);
      if (deltaText) {
        rawContent += deltaText;
        changed = true;
      }
    } else if (messageFallback) {
      const msgText = extractOpenAITextContent(messageFallback.content);
      if (msgText) {
        rawContent += msgText;
        changed = true;
      }
    }
    return changed;
  };

  const emitOpenAIUpdate = () => {
    const split = splitInlineThinkTags(rawContent);
    callbacks.onUpdate({
      content: split.content,
      thinking: [rawReasoning.trim(), split.thinking].filter(Boolean).join('\n\n'),
    });
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    rawAll += chunk;
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    let chunkChanged = false;
    for (const line of lines) {
      try {
        if (processLine(line)) chunkChanged = true;
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('API Error')) {
          throw err;
        }
      }
    }
    if (chunkChanged) emitOpenAIUpdate();
  }

  if (buffer.trim()) {
    const trimmedBuf = buffer.trim();
    if (trimmedBuf.startsWith('data:')) {
      try {
        if (processLine(trimmedBuf)) emitOpenAIUpdate();
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('API Error')) {
          throw err;
        }
      }
    } else if (trimmedBuf.startsWith('{') && !rawContent) {
      // Handle non-SSE JSON payload delivered without application/json header
      try {
        const json = JSON.parse(rawAll.trim());
        if (json?.error) {
          throw new Error(parseApiError(res.status, rawAll));
        }
        const msgObj = json?.choices?.[0]?.message;
        const msgText = extractOpenAITextContent(msgObj?.content);
        if (msgText) rawContent = msgText;
        if (typeof msgObj?.reasoning_content === 'string') rawReasoning = msgObj.reasoning_content;
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('API Error')) {
          throw err;
        }
      }
    }
  }

  const split = splitInlineThinkTags(rawContent);
  const finalResult = {
    content: split.content,
    thinking: [rawReasoning.trim(), split.thinking].filter(Boolean).join('\n\n'),
  };
  if (!finalResult.content && !finalResult.thinking) {
    if (shouldStream && !forceNoStream) {
      return sendOpenAICompatible(
        messages,
        settings,
        baseUrl,
        model,
        apiKey,
        useProxy,
        combinedSystem,
        maxAttachChars,
        callbacks,
        wantsImageOutput,
        true
      );
    }
    throw emptyReplyError(hasAnyImages, model);
  }
  return finalResult;
}

async function sendGeminiNative(
  messages: ChatMessage[],
  settings: AppSettings,
  baseUrl: string,
  model: string,
  apiKey: string,
  useProxy: boolean,
  combinedSystem: string,
  maxAttachChars: number,
  callbacks: StreamCallbacks,
  wantsImageOutput = false
): Promise<{ content: string; thinking: string; attachments?: MessageAttachment[] }> {
  const cleanModel = model.replace(/^models\//, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-goog-api-key': apiKey,
  };

  if (/imagen/i.test(cleanModel)) {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const promptText =
      (lastUser?.content || '').trim() || 'A detailed high quality illustration';
    const predictUrl = `${baseUrl}/models/${encodeURIComponent(cleanModel)}:predict`;
    const predictBody = {
      instances: [{ prompt: promptText }],
      parameters: { sampleCount: 1 },
    };
    const res = await performFetch(predictUrl, headers, predictBody, false, useProxy, callbacks.signal);
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(parseApiError(res.status, errText));
    }
    const data = (await res.json()) as {
      predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }>;
    };
    const attachments: MessageAttachment[] = (data.predictions || [])
      .filter((p) => Boolean(p.bytesBase64Encoded))
      .map((p, idx) => {
        const mimeType = p.mimeType || 'image/png';
        return {
          id: `att-gen-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'image' as const,
          name: `${cleanModel}-${Date.now()}-${idx + 1}.png`,
          mimeType,
          dataUrl: `data:${mimeType};base64,${p.bytesBase64Encoded!.replace(/\s+/g, '')}`,
        };
      });
    if (attachments.length === 0) {
      throw new Error(`Imagen model "${cleanModel}" returned no image predictions.`);
    }
    const finalRes = {
      content: `Generated image using \`${cleanModel}\`.`,
      thinking: '',
      attachments,
    };
    callbacks.onUpdate(finalRes);
    return finalRes;
  }

  const endpoint = `${baseUrl}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
  const hasAnyImages = messages.some((m) =>
    (m.attachments || []).some((a) => a.kind === 'image' && a.dataUrl)
  );

  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const parts: Array<Record<string, unknown>> = [];
      const textBody = buildTextWithAttachments(m, maxAttachChars);
      const images = (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
      if (textBody) {
        parts.push({ text: textBody });
      } else if (images.length > 0 && m.role === 'user') {
        parts.push({ text: 'Please describe and analyze the attached image(s).' });
      }
      for (const att of images) {
        if (att.dataUrl) {
          const match = att.dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?;base64,([\s\S]+)$/);
          if (match) {
            parts.push({
              inlineData: {
                mimeType: match[1],
                data: match[2].replace(/\s+/g, ''),
              },
            });
          }
        }
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: parts.length > 0 ? parts : [{ text: ' ' }],
      };
    });

  const payload: Record<string, unknown> = {
    contents,
  };
  if (combinedSystem && !wantsImageOutput) {
    payload.systemInstruction = {
      parts: [{ text: combinedSystem }],
    };
  }

  if (wantsImageOutput) {
    payload.generationConfig = {
      responseModalities: ['TEXT', 'IMAGE'],
    };
  } else if (/gemini-3|gemini-4/i.test(cleanModel)) {
    const levelMap: Record<ThinkingEffort, string> = {
      minimal: /flash-lite|3\.5/i.test(cleanModel) ? 'MINIMAL' : 'LOW',
      low: 'LOW',
      normal: 'MEDIUM',
      high: 'HIGH',
    };
    payload.generationConfig = {
      thinkingConfig: {
        thinkingLevel: levelMap[settings.thinkingEffort],
        includeThoughts: !settings.hideThinkingCompletely,
      },
    };
  } else if (/gemini-2\.5/i.test(cleanModel)) {
    const budgetMap: Record<ThinkingEffort, number> = {
      minimal: /pro/i.test(cleanModel) ? 128 : 0,
      low: 1024,
      normal: 8192,
      high: 24576,
    };
    payload.generationConfig = {
      thinkingConfig: {
        thinkingBudget: budgetMap[settings.thinkingEffort],
        includeThoughts: !settings.hideThinkingCompletely && settings.thinkingEffort !== 'minimal',
      },
    };
  }

  const res = await performFetch(endpoint, headers, payload, true, useProxy, callbacks.signal);
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(parseApiError(res.status, errText));
  }

  if (!res.body) {
    throw new Error('Empty stream response from Gemini.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let rawAll = '';
  let content = '';
  let thinking = '';
  let blockReason = '';
  const generatedImages: MessageAttachment[] = [];

  const handleParts = (parts: Array<Record<string, unknown>>) => {
    for (const p of parts) {
      if (typeof p?.text === 'string') {
        if (p.thought) {
          thinking += p.text;
        } else {
          content += p.text;
        }
      }
      const inline = p?.inlineData as { mimeType?: string; data?: string } | undefined;
      if (inline?.data) {
        const mimeType = inline.mimeType || 'image/png';
        const idx = generatedImages.length;
        generatedImages.push({
          id: `att-gen-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'image',
          name: `${cleanModel}-${Date.now()}-${idx + 1}.${
            mimeType.includes('jpeg') ? 'jpg' : 'png'
          }`,
          mimeType,
          dataUrl: `data:${mimeType};base64,${inline.data.replace(/\s+/g, '')}`,
        });
      }
    }
  };

  const processLine = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return false;
    const dataStr = trimmed.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return false;
    const parsed = JSON.parse(dataStr);
    if (parsed?.error) {
      throw new Error(parseApiError(res.status, dataStr));
    }
    if (parsed?.promptFeedback?.blockReason) {
      blockReason = String(parsed.promptFeedback.blockReason);
    }
    const candidate = parsed?.candidates?.[0];
    if (candidate?.finishReason && ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(candidate.finishReason)) {
      blockReason = String(candidate.finishReason);
    }
    const parts = (candidate?.content?.parts || []) as Array<Record<string, unknown>>;
    if (parts.length === 0) return false;
    handleParts(parts);
    return true;
  };

  const emitGeminiUpdate = () => {
    const split = splitInlineThinkTags(content);
    callbacks.onUpdate({
      content: split.content,
      thinking: [thinking.trim(), split.thinking].filter(Boolean).join('\n\n'),
      ...(generatedImages.length > 0 ? { attachments: [...generatedImages] } : {}),
    });
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    rawAll += chunk;
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    let chunkChanged = false;
    for (const line of lines) {
      try {
        if (processLine(line)) chunkChanged = true;
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('API Error')) {
          throw err;
        }
      }
    }
    if (chunkChanged) emitGeminiUpdate();
  }

  if (buffer.trim()) {
    const trimmedBuf = buffer.trim();
    if (trimmedBuf.startsWith('data:')) {
      try {
        if (processLine(trimmedBuf)) emitGeminiUpdate();
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('API Error')) {
          throw err;
        }
      }
    } else if (trimmedBuf.startsWith('{') && !content && generatedImages.length === 0) {
      try {
        const parsed = JSON.parse(rawAll.trim());
        if (parsed?.error) {
          throw new Error(parseApiError(res.status, rawAll));
        }
        const parts = (parsed?.candidates?.[0]?.content?.parts || []) as Array<Record<string, unknown>>;
        handleParts(parts);
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('API Error')) {
          throw err;
        }
      }
    }
  }

  const split = splitInlineThinkTags(content);
  const finalResult = {
    content: split.content || (generatedImages.length > 0 ? `Generated image using \`${cleanModel}\`.` : ''),
    thinking: [thinking.trim(), split.thinking].filter(Boolean).join('\n\n'),
    ...(generatedImages.length > 0 ? { attachments: generatedImages } : {}),
  };
  if (!finalResult.content && !finalResult.thinking && generatedImages.length === 0) {
    if (blockReason) {
      throw new Error(`Gemini blocked this response (${blockReason}).`);
    }
    throw emptyReplyError(hasAnyImages, cleanModel);
  }
  return finalResult;
}

async function sendAnthropic(
  messages: ChatMessage[],
  settings: AppSettings,
  baseUrl: string,
  model: string,
  apiKey: string,
  useProxy: boolean,
  combinedSystem: string,
  maxAttachChars: number,
  callbacks: StreamCallbacks
): Promise<{ content: string; thinking: string }> {
  const endpoint = baseUrl.endsWith('/messages') ? baseUrl : `${baseUrl}/messages`;
  const hasAnyImages = messages.some((m) =>
    (m.attachments || []).some((a) => a.kind === 'image' && a.dataUrl)
  );

  const formattedMessages = messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const blocks: Array<Record<string, unknown>> = [];
      const images = (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
      for (const att of images) {
        if (att.dataUrl) {
          const match = att.dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?;base64,([\s\S]+)$/);
          if (match) {
            blocks.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: match[1],
                data: match[2].replace(/\s+/g, ''),
              },
            });
          }
        }
      }
      const textBody = buildTextWithAttachments(m, maxAttachChars);
      if (textBody) {
        blocks.push({ type: 'text', text: textBody });
      } else if (images.length > 0 && m.role === 'user') {
        blocks.push({ type: 'text', text: 'Please describe and analyze the attached image(s).' });
      }
      return {
        role: m.role,
        content: blocks.length > 0 ? blocks : [{ type: 'text', text: ' ' }],
      };
    });

  const payload: Record<string, unknown> = {
    model,
    max_tokens: settings.thinkingEffort === 'high' ? 16000 : 8192,
    stream: true,
    messages: formattedMessages,
  };
  if (combinedSystem) {
    payload.system = combinedSystem;
  }
  if (settings.thinkingEffort !== 'minimal' && /sonnet-4|opus-4|3-7/i.test(model)) {
    const budgetMap: Record<ThinkingEffort, number> = {
      minimal: 0,
      low: 2048,
      normal: 4096,
      high: 10240,
    };
    payload.thinking = {
      type: 'enabled',
      budget_tokens: budgetMap[settings.thinkingEffort],
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
  };

  const res = await performFetch(endpoint, headers, payload, true, useProxy, callbacks.signal);
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(parseApiError(res.status, errText));
  }

  if (!res.body) {
    throw new Error('Empty stream response from Anthropic.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let thinking = '';

  const processLine = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return false;
    const dataStr = trimmed.slice(5).trim();
    if (!dataStr) return false;
    const parsed = JSON.parse(dataStr);
    if (parsed.type === 'error' || parsed.error) {
      throw new Error(parseApiError(res.status, dataStr));
    }
    if (parsed.type === 'content_block_delta') {
      if (parsed.delta?.type === 'thinking_delta' && typeof parsed.delta.thinking === 'string') {
        thinking += parsed.delta.thinking;
        return true;
      } else if (parsed.delta?.type === 'text_delta' && typeof parsed.delta.text === 'string') {
        content += parsed.delta.text;
        return true;
      }
    }
    return false;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    let chunkChanged = false;
    for (const line of lines) {
      try {
        if (processLine(line)) chunkChanged = true;
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('API Error')) {
          throw err;
        }
      }
    }
    if (chunkChanged) callbacks.onUpdate({ content, thinking });
  }

  if (buffer.trim()) {
    try {
      if (processLine(buffer.trim())) callbacks.onUpdate({ content, thinking });
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('API Error')) {
        throw err;
      }
    }
  }

  if (!content && !thinking) {
    throw emptyReplyError(hasAnyImages, model);
  }
  return { content, thinking };
}

function parseApiError(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body);
    const msg =
      parsed?.error?.message ||
      parsed?.message ||
      (typeof parsed?.error === 'string' ? parsed.error : '');
    if (msg) return `API Error (${status}): ${msg}`;
  } catch {
    // ignore
  }
  return `API Error (${status}): ${body.slice(0, 220) || 'Request failed'}`;
}

export interface ApiTestResult {
  status: 'working' | 'needs-key' | 'failed';
  reachable: boolean;
  authOk: boolean;
  chatOk?: boolean;
  latencyMs?: number;
  modelsCount?: number;
  replySnippet?: string;
  summary: string;
}

export async function testApiEndpoint(params: {
  baseUrl: string;
  apiFormat?: 'openai' | 'gemini-native' | 'anthropic';
  apiKey?: string;
  model?: string;
}): Promise<ApiTestResult> {
  if (isStandaloneNative()) {
    try {
      return await standaloneTestEndpoint(params);
    } catch (err) {
      return {
        status: 'failed',
        reachable: false,
        authOk: false,
        summary: err instanceof Error ? err.message : 'Connection failed on device.',
      };
    }
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('/api/test-endpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405) {
        return await standaloneTestEndpoint(params);
      }
      if (ct.includes('text/html')) {
        const htmlText = await res.text().catch(() => '');
        if (/starting server/i.test(htmlText) && attempt === 0) {
          await sleepWithSignal(1600);
          continue;
        }
        return await standaloneTestEndpoint(params);
      }
      const json = (await res.json()) as ApiTestResult & { error?: string };
      if (!res.ok && json.error) {
        return {
          status: 'failed',
          reachable: false,
          authOk: false,
          summary: json.error,
        };
      }
      return json;
    } catch {
      return await standaloneTestEndpoint(params);
    }
  }
  return {
    status: 'failed',
    reachable: false,
    authOk: false,
    summary: 'Endpoint test timed out.',
  };
}

export type PromoPlatform = 'X' | 'Telegram' | 'Discord' | 'Reddit' | 'GitHub' | 'Web';
export type PromoLanguage = 'ZH' | 'RU' | 'VI' | 'EN';
export type DiscoveryTrustLevel = 'verified-official' | 'trusted-community' | 'review-carefully';

export interface PromoDiscoveryItem {
  id: string;
  title: string;
  url: string;
  snippet: string;
  source: string;
  platform: PromoPlatform;
  language: PromoLanguage;
  trustLevel?: DiscoveryTrustLevel;
  trustNote?: string;
  promoCodes: string[];
  detectedBaseUrls: string[];
  redeemUrls: string[];
  freshnessStatus: 'active' | 'expired' | 'unchecked';
  statusReason: string;
  postedHint?: string;
  checkedAt?: number;
  latencyMs?: number;
}

export interface PromoCheckResult {
  verdict: 'live' | 'needs-key' | 'expired' | 'unreachable';
  reachable: boolean;
  latencyMs?: number;
  foundCodes: string[];
  foundBaseUrls: string[];
  foundRedeemUrls: string[];
  summary: string;
}

export async function discoverPromoCodes(params: {
  query: string;
  scope: 'all' | 'x' | 'telegram' | 'discord' | 'reddit' | 'github';
  lang: 'all' | 'en' | 'zh' | 'ru';
}): Promise<{ query: string; checkedAt: number; results: PromoDiscoveryItem[] }> {
  if (isStandaloneNative()) {
    return await standaloneDiscoverPromos(params);
  }
  try {
    const res = await postJsonWithWarmupRetry('/api/discover-promos', params);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      return await standaloneDiscoverPromos(params);
    }
    const json = (await res.json()) as {
      query?: string;
      checkedAt?: number;
      results?: PromoDiscoveryItem[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(json.error || 'Promo code search failed.');
    }
    return {
      query: json.query || params.query,
      checkedAt: json.checkedAt || Date.now(),
      results: Array.isArray(json.results) ? json.results : [],
    };
  } catch {
    return await standaloneDiscoverPromos(params);
  }
}

export async function checkPromoLive(params: {
  pageUrl?: string;
  baseUrl?: string;
  promoCode?: string;
  apiKey?: string;
}): Promise<PromoCheckResult> {
  if (isStandaloneNative()) {
    return await standaloneCheckPromo(params);
  }
  try {
    const res = await postJsonWithWarmupRetry('/api/check-promo', params);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      return await standaloneCheckPromo(params);
    }
    const json = (await res.json()) as PromoCheckResult & { error?: string };
    if (!res.ok && json.error) {
      return {
        verdict: 'unreachable',
        reachable: false,
        foundCodes: [],
        foundBaseUrls: [],
        foundRedeemUrls: [],
        summary: json.error,
      };
    }
    return json;
  } catch {
    return await standaloneCheckPromo(params);
  }
}

export async function fetchEntertainmentFeed(params: {
  category: EntertainmentCategory;
  subfilter?: string;
  query?: string;
  forceRefresh?: boolean;
}): Promise<EntertainmentFeedPayload> {
  if (isStandaloneNative()) {
    return await standaloneFetchEntertainment(params);
  }
  try {
    const res = await postJsonWithWarmupRetry('/api/entertainment', params);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
      return await standaloneFetchEntertainment(params);
    }
    const json = (await res.json()) as EntertainmentFeedPayload & { error?: string };
    if (!res.ok) {
      throw new Error(json.error || 'Entertainment feed request failed.');
    }
    return json;
  } catch {
    return await standaloneFetchEntertainment(params);
  }
}
