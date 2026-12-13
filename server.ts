import express from 'express';
import http from 'node:http';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import { extractText } from 'unpdf';
import * as XLSX from 'xlsx';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function isPrivateOrBlockedIP(ip: string): boolean {
  let normalized = ip.trim().toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    normalized = normalized.slice(7);
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (normalized.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

async function validateExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Local or internal hostnames are not permitted.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIP(hostname)) {
      throw new Error('Private or reserved IP addresses are not permitted.');
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve hostname.');
  }
  for (const record of records) {
    if (isPrivateOrBlockedIP(record.address)) {
      throw new Error('Target resolves to a restricted network address.');
    }
  }

  return parsed;
}

const BROWSER_FETCH_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 15; 2311DRK48G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,text/plain;q=0.8,*/*;q=0.7',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Upgrade-Insecure-Requests': '1',
};

async function fetchWithSafeRedirects(
  initialUrl: string,
  maxRedirects = 5,
  timeoutMs = 10000
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  for (let i = 0; i <= maxRedirects; i++) {
    const validated = await validateExternalUrl(currentUrl);
    const response = await fetch(validated.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: BROWSER_FETCH_HEADERS,
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Redirect response missing Location header.');
      }
      currentUrl = new URL(location, validated).toString();
      continue;
    }

    return { response, finalUrl: validated.toString() };
  }

  throw new Error('Too many redirects while fetching URL.');
}

async function fetchViaJinaReader(targetUrl: string, timeoutMs = 11000): Promise<{
  title: string;
  markdown: string;
  links: Array<{ text: string; url: string }>;
} | null> {
  try {
    const validated = await validateExternalUrl(targetUrl);
    const readerUrl = `https://r.jina.ai/${validated.toString()}`;
    const res = await fetch(readerUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': BROWSER_FETCH_HEADERS['User-Agent'],
        Accept: 'text/plain, text/markdown;q=0.9, */*;q=0.8',
      },
    });
    if (!res.ok) return null;
    const raw = (await readLimitedText(res, 1024 * 1024)).trim();
    if (!raw || raw.startsWith('{"data":null') || /AbuseAlleviationError/i.test(raw)) {
      return null;
    }

    const titleMatch = raw.match(/^Title:\s*(.+)$/m);
    const title = titleMatch ? titleMatch[1].trim() : validated.hostname;
    const contentIdx = raw.indexOf('Markdown Content:');
    const markdown = (contentIdx >= 0 ? raw.slice(contentIdx + 'Markdown Content:'.length) : raw)
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (markdown.length < 40) return null;

    const links: Array<{ text: string; url: string }> = [];
    const seen = new Set<string>();
    const mdLinkRe = /(?<!!)\[([^\]\n]{2,90})\]\((https?:\/\/[^)\s]+)\)/g;
    let match: RegExpExecArray | null;
    while ((match = mdLinkRe.exec(markdown)) !== null && links.length < 12) {
      const label = match[1].replace(/\s+/g, ' ').trim();
      const href = match[2].trim();
      if (!label || seen.has(href) || href === validated.toString()) continue;
      seen.add(href);
      links.push({ text: label, url: href });
    }

    return { title, markdown, links };
  } catch {
    return null;
  }
}

function decodeDdgRedirectUrl(rawHref: string): string {
  const href = rawHref.trim();
  if (href.includes('uddg=')) {
    try {
      const parsed = new URL(href, 'https://duckduckgo.com');
      return parsed.searchParams.get('uddg') || href;
    } catch {
      return href;
    }
  }
  return href;
}

function extractReadableHtmlText(html: string): string {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, iframe, nav, footer, header, aside').remove();
  $('p, div, li, br, h1, h2, h3, h4, h5, td, th, tr').after('\n');
  const mainEl = $('main, article, [role="main"]').first();
  const source = mainEl.length > 0 && mainEl.text().trim().length > 180 ? mainEl.text() : $('body').text();
  return source
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractCandidateBaseUrlsFromText(text: string): string[] {
  const matches =
    text.match(
      /https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/[a-z0-9._-]+)*(?:\/(?:v1beta|v\d+(?:\.\d+)?|openai|inference\/v\d+|compatibility\/v\d+|compatible-mode\/v\d+|api\/paas\/v\d+)(?:\/openai)?)(?=\b|\/|[^a-zA-Z]|$)/gi
    ) || [];
  const ignoredHosts =
    /(?:^|\.)(?:github\.com|raw\.githubusercontent\.com|gist\.github\.com|gitlab\.com|youtube\.com|youtu\.be|twitter\.com|x\.com|reddit\.com|redd\.it|medium\.com|linkedin\.com|facebook\.com|t\.me|discord\.gg|discord\.com|shields\.io|img\.shields\.io|badgen\.net|w3\.org|schema\.org|example\.com|example\.org|yourdomain\.com|localhost|fonts\.googleapis\.com|npmjs\.com|pypi\.org|wikipedia\.org|duckduckgo\.com|docs\.expo\.dev|openai\.com|anthropic\.com|ycombinator\.com|buymeacoffee\.com|ko-fi\.com|patreon\.com|stripe\.com|r\.jina\.ai)$/i;
  const found = new Set<string>();
  for (const m of matches) {
    try {
      const cleaned = m
        .replace(/[),.;:'"`\]>]+$/, '')
        .replace(/(\/(?:v1beta|v\d+|openai))[A-Z][a-zA-Z0-9.-]*$/, '$1')
        .replace(/\/+$/, '');
      const u = new URL(cleaned);
      if (ignoredHosts.test(u.hostname)) continue;
      if (/^your[-_.]|placeholder/i.test(u.hostname)) continue;
      found.add(cleaned);
    } catch {
      // ignore invalid url
    }
    if (found.size >= 15) break;
  }
  return Array.from(found);
}

async function searchDdgHits(
  ddgQuery: string,
  maxItems = 6
): Promise<Array<{ title: string; url: string; snippet: string; source: string }>> {
  const hits: Array<{ title: string; url: string; snippet: string; source: string }> = [];
  const seen = new Set<string>();

  const pushHit = (title: string, rawHref: string, snippet: string) => {
    if (hits.length >= maxItems) return;
    const href = decodeDdgRedirectUrl(rawHref).replace(/[),.;]+$/, '');
    if (!title || (!href.startsWith('http://') && !href.startsWith('https://'))) return;
    if (/duckduckgo\.com\/(?:y\.js|l\/|html\/)/i.test(href)) return;
    if (seen.has(href)) return;
    seen.add(href);
    let source = 'web';
    try {
      source = new URL(href).hostname.replace(/^www\./, '');
    } catch {
      return;
    }
    hits.push({
      title: title.replace(/\s+/g, ' ').trim(),
      url: href,
      snippet: snippet.replace(/\s+/g, ' ').trim() || `Result from ${source}`,
      source,
    });
  };

  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(ddgQuery)}`;
    const upstream = await fetch(ddgUrl, {
      signal: AbortSignal.timeout(2200),
      headers: BROWSER_FETCH_HEADERS,
    });
    if (upstream.ok && upstream.status !== 202) {
      const html = await upstream.text();
      const $ = cheerio.load(html);
      $('.result').each((_i, el) => {
        const linkEl = $(el).find('a.result__a').first();
        const title = linkEl.text().trim();
        const href = linkEl.attr('href') || '';
        const snippet = $(el).find('.result__snippet').text().trim();
        pushHit(title, href, snippet);
      });
    }
  } catch {
    // fallback below
  }

  if (hits.length < Math.min(2, maxItems)) {
    try {
      const ddgReaderUrl = `https://r.jina.ai/https://html.duckduckgo.com/html/?q=${encodeURIComponent(ddgQuery)}`;
      const jRes = await fetch(ddgReaderUrl, {
        signal: AbortSignal.timeout(11000),
        headers: {
          'User-Agent': BROWSER_FETCH_HEADERS['User-Agent'],
          Accept: 'text/plain, text/markdown;q=0.9',
        },
      });
      if (jRes.ok) {
        const md = await readLimitedText(jRes, 512 * 1024);
        const blocks = md.split(/\r?\n##\s+\[/).slice(1);
        for (const block of blocks) {
          if (hits.length >= maxItems) break;
          const headMatch = block.match(/^([^\]]+)\]\((https?:\/\/[^)\s]+)\)/);
          if (!headMatch) continue;
          const title = headMatch[1].trim();
          const href = headMatch[2].trim();
          const rest = block.slice(headMatch[0].length);
          const linkMatches = Array.from(
            rest.matchAll(/(?<!!)\[([^\]]{16,420})\]\((https?:\/\/[^)\s]+)\)/g)
          );
          const snippetCandidate =
            linkMatches
              .map((m) => m[1].trim())
              .find((txt) => !/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(txt)) || '';
          pushHit(title, href, snippetCandidate);
        }
      }
    } catch {
      // non-fatal
    }
  }

  return hits;
}

const PROMO_NOISE_TOKENS = new Set([
  'HTTP',
  'HTTPS',
  'HTML',
  'JSON',
  'UTF8',
  'UTF-8',
  'NONE',
  'NULL',
  'TRUE',
  'FALSE',
  'CODE',
  'PROMO',
  'VOUCHER',
  'COUPON',
  'REDEEM',
  'CREDIT',
  'CREDITS',
  'BONUS',
  'TRIAL',
  'FREE',
  'OPEN',
  'OPENAI',
  'API',
  'APIS',
  'MODEL',
  'MODELS',
  'TOKEN',
  'TOKENS',
  'LINK',
  'HERE',
  'CLICK',
  'MORE',
  'TEXT',
  'CHAT',
  'DISCORD',
  'TELEGRAM',
  'TWITTER',
  'REDDIT',
  'GITHUB',
  'README',
  'BASE',
  'BASE_URL',
  'YOUR',
  'THIS',
  'THAT',
  'WITH',
  'FROM',
  'ONLY',
  'ENTER',
  'APPLY',
  'ACTIVE',
  'EXPIRED',
  'VALID',
  'TODAY',
  'WORKING',
  'OFFER',
  'OFFERS',
  'DEAL',
  'DEALS',
  'SAVE',
  'DISCOUNT',
  'EXHAUSTED',
  'DEPRECATED',
  'OPENROUTER',
  'DEEPSEEK',
  'SILICONFLOW',
  'ANTHROPIC',
  'GEMINI',
  'CLAUDE',
  '2024',
  '2025',
  '2026',
]);

function detectLanguageTag(text: string): 'ZH' | 'RU' | 'VI' | 'EN' {
  if (/[\u4e00-\u9fff]/.test(text)) return 'ZH';
  if (/[\u0400-\u04ff]/.test(text)) return 'RU';
  if (/[ăâđêôơưàáạảãèéẹẻẽìíịỉĩòóọỏõùúụủũỳýỵỷỹ]/i.test(text)) return 'VI';
  return 'EN';
}

function detectPlatformTag(url: string): 'X' | 'Telegram' | 'Discord' | 'Reddit' | 'GitHub' | 'Web' {
  try {
    const h = new URL(url).hostname.toLowerCase();
    if (h === 'x.com' || h.endsWith('.x.com') || h === 'twitter.com' || h.endsWith('.twitter.com')) {
      return 'X';
    }
    if (h === 't.me' || h.endsWith('.t.me') || h.includes('telegram')) return 'Telegram';
    if (h.includes('discord')) return 'Discord';
    if (h.includes('reddit.com') || h === 'redd.it') return 'Reddit';
    if (h.includes('github.com') || h.includes('githubusercontent.com')) return 'GitHub';
  } catch {
    // ignore
  }
  return 'Web';
}

function normalizeSocialReadUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (
      (u.hostname === 't.me' || u.hostname === 'www.t.me') &&
      !u.pathname.startsWith('/s/') &&
      !u.pathname.startsWith('/+') &&
      !u.pathname.startsWith('/joinchat')
    ) {
      const segs = u.pathname.split('/').filter(Boolean);
      if (segs.length >= 1 && segs.length <= 2) {
        return `https://t.me/s/${segs.join('/')}`;
      }
    }
  } catch {
    // ignore
  }
  return rawUrl;
}

function extractPromoSignalsFromText(text: string): {
  promoCodes: string[];
  redeemUrls: string[];
  freshnessStatus: 'active' | 'expired' | 'unchecked';
  statusReason: string;
} {
  const codes = new Set<string>();
  const addCode = (raw: string, strictDelimiter = false) => {
    const clean = raw.replace(/^["'`({\[]+|["'`.,:;!?)\]}]+$/g, '').trim();
    if (clean.length < 4 || clean.length > 28) return;
    if (/^\d+$/.test(clean)) return;
    if (!/[A-Za-z0-9]/.test(clean)) return;
    if (PROMO_NOISE_TOKENS.has(clean.toUpperCase())) return;
    if (/^(?:https?|www|com|org|net|v1|v1beta)$/i.test(clean)) return;
    if (
      /(?:_DIR|_HOME|_PATH|_URL|_URI|_KEY|_TOKEN|_SECRET|_PORT|_HOST|_ENV|_CONFIG)$/i.test(clean)
    ) {
      return;
    }
    // Never treat plain lowercase or Title-Case English words as promo codes
    if (/^[a-z]+$/.test(clean) || /^[A-Z][a-z]+$/.test(clean)) return;
    // Require at least a digit, hyphen/underscore, or 4+ ALL-CAPS letters (when delimited)
    const hasDigit = /\d/.test(clean);
    const hasSep = /[-_]/.test(clean);
    const isAllCaps = /^[A-Z0-9_-]{4,28}$/.test(clean) && /[A-Z]{2,}/.test(clean);
    if (!hasDigit && !hasSep && !(strictDelimiter && isAllCaps)) return;
    codes.add(clean);
  };

  const labeledRe =
    /(?:promo(?:\s*code)?|voucher(?:\s*code)?|coupon(?:\s*code)?|redeem(?:\s*code)?|gift(?:\s*code)?|referral(?:\s*code)?|invite(?:\s*code)?|bonus(?:\s*code)?|credit(?:\s*code)?|优惠码|兑换码|邀请码|代金券|福利码|口令|промокод|ваучер|купон|код)\s*(?:[:：#=\-]\s*["'`]?|["'`])([A-Za-z0-9][A-Za-z0-9_-]{3,27})["'`]?/gi;
  let m: RegExpExecArray | null;
  while ((m = labeledRe.exec(text)) !== null && codes.size < 8) {
    addCode(m[1], true);
  }

  const verbRe =
    /(?:use|enter|apply|redeem|try|введите|используйте)\s+(?:the\s+)?(?:promo|voucher|coupon|invite|referral|промокод|ваучер|код)(?:\s*code)?\s*(?:[:：]\s*["'`]?|["'`])([A-Za-z0-9][A-Za-z0-9_-]{3,27})["'`]?/gi;
  while ((m = verbRe.exec(text)) !== null && codes.size < 8) {
    addCode(m[1], true);
  }

  if (/(?:promo|voucher|coupon|redeem|credits|bonus|优惠码|兑换码|邀请码|промокод|ваучер)/i.test(text)) {
    const backtickRe = /`([A-Z0-9][A-Z0-9_-]{3,24})`/g;
    while ((m = backtickRe.exec(text)) !== null && codes.size < 8) {
      addCode(m[1], true);
    }
  }

  const redeemUrls = new Set<string>();
  const urlMatches = text.match(/https?:\/\/[^\s<>"{}|\\^`[\])]+/gi) || [];
  for (const rawU of urlMatches) {
    const cleanU = rawU.replace(/[),.;:'"]+$/, '');
    if (
      /(?:invite|promo|voucher|redeem|coupon|gift|bonus|credits|signup|register|aff=|ref=|code=|\/i\/|t\.me\/|discord\.gg\/)/i.test(
        cleanU
      )
    ) {
      redeemUrls.add(cleanU);
    }
    if (redeemUrls.size >= 5) break;
  }

  const expiredRe =
    /\b(?:expired|no longer valid|campaign ended|offer ended|out of stock|all claimed|sold out|exhausted|invalid code|fully redeemed)\b|已过期|已失效|已领完|活动已结束|名额已满|истёк|недействителен|закончился|акция завершена/i;
  const activeRe =
    /\b(?:working|active|still works|redeem now|free credits?|bonus credits?|starter credit|trial credit|valid|2026|new user|limited time)\b|有效|可用|免费额度|赠送|兑换|优惠|代金券|白嫖|действует|активный|бесплатн|бонус|рабочий/i;

  let freshnessStatus: 'active' | 'expired' | 'unchecked' = 'unchecked';
  let statusReason = 'Found online — run Live Check to verify current status.';
  if (expiredRe.test(text)) {
    freshnessStatus = 'expired';
    statusReason = 'Page mentions expired, ended, or fully redeemed.';
  } else if (codes.size > 0 || activeRe.test(text)) {
    freshnessStatus = 'active';
    statusReason =
      codes.size > 0
        ? `Spotted ${codes.size} code${codes.size > 1 ? 's' : ''} with active offer cues.`
        : 'Active promo / credit offer wording detected.';
  }

  return {
    promoCodes: Array.from(codes).slice(0, 6),
    redeemUrls: Array.from(redeemUrls),
    freshnessStatus,
    statusReason,
  };
}

async function readLimitedText(response: Response, maxBytes = 2 * 1024 * 1024): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        chunks.push(value.slice(0, value.byteLength - (total - maxBytes)));
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'ArevirVan Ai App' });
  });

  app.post('/api/fetch-link', async (req, res) => {
    try {
      const inputUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const rawUrl = /^www\./i.test(inputUrl) ? `https://${inputUrl}` : inputUrl;
      if (!rawUrl) {
        return res.status(400).json({ error: 'URL is required.' });
      }

      const validatedInitial = await validateExternalUrl(rawUrl);

      let response: Response | null = null;
      let finalUrl = validatedInitial.toString();
      let directError = '';
      try {
        const fetched = await fetchWithSafeRedirects(finalUrl, 5, 10000);
        response = fetched.response;
        finalUrl = fetched.finalUrl;
      } catch (err) {
        directError = err instanceof Error ? err.message : 'Direct fetch failed.';
      }

      if (!response || !response.ok) {
        const jina = await fetchViaJinaReader(finalUrl);
        if (jina) {
          const parsedFinal = new URL(finalUrl);
          return res.json({
            url: rawUrl,
            finalUrl,
            title: jina.title || parsedFinal.hostname,
            description: jina.markdown.slice(0, 220).replace(/\s+/g, ' '),
            siteName: parsedFinal.hostname,
            contentType: 'text/markdown',
            excerpt: jina.markdown.slice(0, 14000),
            charCount: jina.markdown.length,
            images: [],
            links: jina.links,
          });
        }
        return res.status(502).json({
          error: response
            ? `Upstream returned HTTP ${response.status} ${response.statusText}`
            : directError || 'Could not reach this website.',
        });
      }

      const contentType = response.headers.get('content-type') || 'text/plain';
      if (contentType.toLowerCase().startsWith('image/') && !contentType.includes('svg')) {
        const arrayBuf = await response.arrayBuffer();
        if (arrayBuf.byteLength > 6 * 1024 * 1024) {
          return res.status(400).json({ error: 'Linked image exceeds 6 MB limit.' });
        }
        const cleanMime = contentType.split(';')[0].trim();
        const base64 = Buffer.from(arrayBuf).toString('base64');
        const parsedImg = new URL(finalUrl);
        return res.json({
          url: rawUrl,
          finalUrl,
          title: parsedImg.pathname.split('/').pop() || parsedImg.hostname,
          description: `Direct image from ${parsedImg.hostname}`,
          siteName: parsedImg.hostname,
          contentType: cleanMime,
          excerpt: '',
          charCount: arrayBuf.byteLength,
          isDirectImage: true,
          imageDataUrl: `data:${cleanMime};base64,${base64}`,
          imageMimeType: cleanMime,
          images: [{ url: finalUrl, alt: parsedImg.pathname.split('/').pop() || 'Image' }],
        });
      }

      const rawText = await readLimitedText(response);
      const parsedFinal = new URL(finalUrl);

      if (contentType.includes('application/json')) {
        let formatted = rawText;
        try {
          formatted = JSON.stringify(JSON.parse(rawText), null, 2);
        } catch {
          // keep raw text
        }
        const excerpt = formatted.slice(0, 14000);
        return res.json({
          url: rawUrl,
          finalUrl,
          title: `JSON Resource (${parsedFinal.hostname})`,
          description: `JSON payload from ${parsedFinal.pathname || '/'}`,
          siteName: parsedFinal.hostname,
          contentType,
          excerpt,
          charCount: formatted.length,
        });
      }

      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        const $meta = cheerio.load(rawText);
        const title =
          $meta('meta[property="og:title"]').attr('content')?.trim() ||
          $meta('title').first().text().trim() ||
          parsedFinal.hostname;
        const description =
          $meta('meta[property="og:description"]').attr('content')?.trim() ||
          $meta('meta[name="description"]').attr('content')?.trim() ||
          '';
        const siteName =
          $meta('meta[property="og:site_name"]').attr('content')?.trim() || parsedFinal.hostname;

        const extractedImages: Array<{ url: string; alt: string }> = [];
        const seenImgUrls = new Set<string>();
        const addImg = (src: string | undefined, alt: string) => {
          if (!src || extractedImages.length >= 6) return;
          try {
            const abs = new URL(src, finalUrl).toString();
            if ((abs.startsWith('http://') || abs.startsWith('https://')) && !seenImgUrls.has(abs)) {
              seenImgUrls.add(abs);
              extractedImages.push({ url: abs, alt: alt || title });
            }
          } catch {
            // ignore invalid url
          }
        };

        addImg($meta('meta[property="og:image"]').attr('content'), title);
        addImg($meta('meta[name="twitter:image"]').attr('content'), title);
        $meta('img').each((_i, el) => {
          const src = $meta(el).attr('src') || $meta(el).attr('data-src');
          const alt = ($meta(el).attr('alt') || '').trim();
          if (src && !src.startsWith('data:') && !/icon|logo|avatar|sprite|pixel/i.test(src)) {
            addImg(src, alt);
          }
        });

        const extractedLinks: Array<{ text: string; url: string }> = [];
        const seenLinks = new Set<string>([finalUrl]);
        $meta('a[href]').each((_i, el) => {
          if (extractedLinks.length >= 12) return;
          const href = $meta(el).attr('href');
          const text = $meta(el).text().replace(/\s+/g, ' ').trim();
          if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) return;
          if (text.length < 3 || text.length > 100) return;
          try {
            const abs = new URL(href, finalUrl).toString();
            if ((abs.startsWith('http://') || abs.startsWith('https://')) && !seenLinks.has(abs)) {
              seenLinks.add(abs);
              extractedLinks.push({ text, url: abs });
            }
          } catch {
            // ignore invalid link
          }
        });

        let cleanedText = extractReadableHtmlText(rawText);
        let finalLinks = extractedLinks;
        let finalTitle = title;

        // If the page is a JS-rendered app shell or anti-bot stub, retry with Jina Reader
        const looksBlockedOrEmpty =
          cleanedText.length < 220 ||
          /enable javascript|checking your browser|just a moment\.\.\.|access denied/i.test(cleanedText.slice(0, 400));

        if (looksBlockedOrEmpty) {
          const jina = await fetchViaJinaReader(finalUrl);
          if (jina && jina.markdown.length > cleanedText.length) {
            cleanedText = jina.markdown;
            if (jina.title && (!finalTitle || finalTitle === parsedFinal.hostname)) {
              finalTitle = jina.title;
            }
            if (jina.links.length > finalLinks.length) {
              finalLinks = jina.links;
            }
          }
        }

        const excerpt = cleanedText.slice(0, 14000);
        return res.json({
          url: rawUrl,
          finalUrl,
          title: finalTitle,
          description,
          siteName,
          contentType,
          excerpt,
          charCount: cleanedText.length,
          images: extractedImages,
          links: finalLinks,
        });
      }

      const cleanedPlain = rawText.trim().slice(0, 14000);
      return res.json({
        url: rawUrl,
        finalUrl,
        title: parsedFinal.pathname.split('/').pop() || parsedFinal.hostname,
        description: `Plain text content from ${parsedFinal.hostname}`,
        siteName: parsedFinal.hostname,
        contentType,
        excerpt: cleanedPlain,
        charCount: rawText.length,
        images: [],
        links: [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to inspect link.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/search-images', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!query) {
        return res.status(400).json({ error: 'Search query is required.' });
      }

      const endpoint = new URL('https://commons.wikimedia.org/w/api.php');
      endpoint.searchParams.set('action', 'query');
      endpoint.searchParams.set('generator', 'search');
      endpoint.searchParams.set('gsrnamespace', '6');
      endpoint.searchParams.set('gsrsearch', `${query} filetype:bitmap`);
      endpoint.searchParams.set('gsrlimit', '12');
      endpoint.searchParams.set('prop', 'imageinfo');
      endpoint.searchParams.set('iiprop', 'url|mime|size|extmetadata');
      endpoint.searchParams.set('iiurlwidth', '640');
      endpoint.searchParams.set('format', 'json');
      endpoint.searchParams.set('origin', '*');

      const upstream = await fetch(endpoint.toString(), {
        signal: AbortSignal.timeout(10000),
        headers: {
          'User-Agent': 'ArevirVan-AI-App/1.0 (+https://arevirvan.app)',
          Accept: 'application/json',
        },
      });

      if (!upstream.ok) {
        return res.status(502).json({ error: `Image search returned HTTP ${upstream.status}` });
      }

      const data = (await upstream.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                url?: string;
                thumburl?: string;
                descriptionurl?: string;
                mime?: string;
                width?: number;
                height?: number;
              }>;
            }
          >;
        };
      };

      const pages = Object.values(data?.query?.pages || {});
      const results = pages
        .map((page) => {
          const info = page.imageinfo?.[0];
          if (!info?.url || !info.mime?.startsWith('image/')) return null;
          if (info.mime === 'image/svg+xml' || info.mime === 'image/tiff') return null;
          const cleanTitle = (page.title || '')
            .replace(/^File:/i, '')
            .replace(/\.[^.]+$/, '')
            .replace(/_/g, ' ');
          return {
            title: cleanTitle || query,
            url: info.url,
            thumbUrl: info.thumburl || info.url,
            sourceUrl: info.descriptionurl || info.url,
            mimeType: info.mime,
          };
        })
        .filter(Boolean);

      return res.json({ results });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to search internet images.';
      return res.status(502).json({ error: message });
    }
  });

  app.post('/api/fetch-image-data', async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawUrl) {
        return res.status(400).json({ error: 'Image URL is required.' });
      }

      const { response } = await fetchWithSafeRedirects(rawUrl);
      if (!response.ok) {
        return res.status(502).json({ error: `Image fetch returned HTTP ${response.status}` });
      }

      const contentType = (response.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!contentType.startsWith('image/')) {
        return res.status(400).json({ error: 'URL did not return an image.' });
      }

      const arrayBuf = await response.arrayBuffer();
      if (arrayBuf.byteLength > 6 * 1024 * 1024) {
        return res.status(400).json({ error: 'Image is larger than 6 MB limit.' });
      }

      const base64 = Buffer.from(arrayBuf).toString('base64');
      return res.json({
        dataUrl: `data:${contentType};base64,${base64}`,
        mimeType: contentType,
        sizeBytes: arrayBuf.byteLength,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to download image.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/extract-pdf', async (req, res) => {
    try {
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';
      if (!base64Data) {
        return res.status(400).json({ error: 'PDF data is required.' });
      }
      const stripped = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const buf = Buffer.from(stripped, 'base64');
      if (buf.byteLength > 15 * 1024 * 1024) {
        return res.status(400).json({ error: 'PDF exceeds 15 MB limit.' });
      }
      const { text, totalPages } = await extractText(new Uint8Array(buf), { mergePages: true });
      const cleaned = String(text || '').trim();
      return res.json({
        text: cleaned,
        totalPages: totalPages || 1,
        charCount: cleaned.length,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to parse PDF document.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/extract-excel', async (req, res) => {
    try {
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'spreadsheet.xlsx';
      if (!base64Data) {
        return res.status(400).json({ error: 'Excel file data is required.' });
      }
      const stripped = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const buf = Buffer.from(stripped, 'base64');
      if (buf.byteLength > 15 * 1024 * 1024) {
        return res.status(400).json({ error: 'Spreadsheet exceeds 15 MB limit.' });
      }

      const workbook = XLSX.read(buf, {
        type: 'buffer',
        cellDates: true,
        cellFormula: true,
        sheetRows: 8000,
      });

      const sheetNames = workbook.SheetNames || [];
      if (sheetNames.length === 0) {
        return res.status(400).json({ error: 'No sheets found in this spreadsheet.' });
      }

      const sheetsMeta: Array<{
        name: string;
        rows: number;
        cols: number;
        headers: string[];
        columnProfiles: Array<{
          name: string;
          type: string;
          nonEmpty: number;
          sample?: string;
          stats?: string;
        }>;
      }> = [];

      const textSections: string[] = [];
      let totalRows = 0;

      for (const sheetName of sheetNames.slice(0, 20)) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;

        const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: '',
          blankrows: false,
          raw: false,
        });

        const rowCount = matrix.length;
        totalRows += rowCount;
        const maxCols = matrix.reduce((max, r) => Math.max(max, Array.isArray(r) ? r.length : 0), 0);

        const rawHeaders = Array.isArray(matrix[0]) ? matrix[0] : [];
        const headers = Array.from({ length: Math.min(maxCols, 60) }, (_v, idx) => {
          const val = String(rawHeaders[idx] ?? '').trim();
          return val || `Column_${idx + 1}`;
        });

        const dataRows = matrix.slice(1);
        const columnProfiles = headers.map((colName, colIdx) => {
          let numCount = 0;
          let dateCount = 0;
          let boolCount = 0;
          let strCount = 0;
          let sum = 0;
          let min = Infinity;
          let max = -Infinity;
          let sample = '';

          const scanLimit = Math.min(dataRows.length, 2500);
          for (let r = 0; r < scanLimit; r++) {
            const row = dataRows[r];
            const cellVal = Array.isArray(row) ? row[colIdx] : '';
            const str = String(cellVal ?? '').trim();
            if (!str) continue;
            if (!sample) sample = str.slice(0, 40);

            if (/^(true|false)$/i.test(str)) {
              boolCount++;
            } else {
              const cleanedNum = str.replace(/[$,%\s]/g, '');
              const num = Number(cleanedNum);
              if (cleanedNum !== '' && !Number.isNaN(num) && Number.isFinite(num)) {
                numCount++;
                sum += num;
                if (num < min) min = num;
                if (num > max) max = num;
              } else if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(str) || !Number.isNaN(Date.parse(str)) && str.length >= 6 && /\d/.test(str)) {
                dateCount++;
              } else {
                strCount++;
              }
            }
          }

          const nonEmpty = numCount + dateCount + boolCount + strCount;
          let type = 'empty';
          if (nonEmpty > 0) {
            if (numCount >= strCount && numCount >= dateCount && numCount >= boolCount) type = 'number';
            else if (dateCount >= strCount && dateCount >= numCount) type = 'date';
            else if (boolCount >= strCount) type = 'boolean';
            else type = 'text';
          }

          let stats: string | undefined;
          if (type === 'number' && numCount > 0) {
            const avg = sum / numCount;
            stats = `min=${Number(min.toFixed(2))}, max=${Number(max.toFixed(2))}, sum=${Number(sum.toFixed(2))}, avg=${Number(avg.toFixed(2))}`;
          }

          return {
            name: colName,
            type,
            nonEmpty,
            sample: sample || undefined,
            stats,
          };
        });

        sheetsMeta.push({
          name: sheetName,
          rows: rowCount,
          cols: maxCols,
          headers,
          columnProfiles,
        });

        const csvContent = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
        const profileLines = columnProfiles
          .map(
            (c) =>
              `  - ${c.name} [${c.type}, ${c.nonEmpty} filled]${c.stats ? ` (${c.stats})` : c.sample ? ` e.g. "${c.sample}"` : ''}`
          )
          .join('\n');

        textSections.push(
          `=== SHEET: ${sheetName} (${rowCount} rows x ${maxCols} cols) ===\nColumns Detected:\n${profileLines || '  (empty)'}\n\nData (CSV):\n${csvContent.trim()}`
        );
      }

      const fullText = [
        `Workbook: ${fileName}`,
        `Total Sheets: ${sheetNames.length} (${sheetNames.join(', ')})`,
        `Total Rows Parsed: ${totalRows}`,
        '',
        ...textSections,
      ].join('\n');

      return res.json({
        fileName,
        sheetCount: sheetNames.length,
        totalRows,
        sheets: sheetsMeta,
        text: fullText,
        charCount: fullText.length,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to parse Excel spreadsheet.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/web-search', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 300) : '';
      if (!query) {
        return res.status(400).json({ error: 'Search query is required.' });
      }

      type SearchHit = {
        title: string;
        url: string;
        snippet: string;
        source: string;
        pageExcerpt?: string;
      };

      const results: SearchHit[] = [];
      const seenUrls = new Set<string>();
      const pushHit = (title: string, rawHref: string, snippet: string) => {
        if (results.length >= 6) return;
        const href = decodeDdgRedirectUrl(rawHref).replace(/[),.;]+$/, '');
        if (!title || (!href.startsWith('http://') && !href.startsWith('https://'))) return;
        if (/duckduckgo\.com\/(?:y\.js|l\/|html\/)/i.test(href)) return;
        if (seenUrls.has(href)) return;
        seenUrls.add(href);
        let source = 'web';
        try {
          source = new URL(href).hostname.replace(/^www\./, '');
        } catch {
          return;
        }
        results.push({
          title: title.replace(/\s+/g, ' ').trim(),
          url: href,
          snippet: snippet.replace(/\s+/g, ' ').trim() || `Result from ${source}`,
          source,
        });
      };

      // 1. Direct DuckDuckGo HTML (fast when not rate-limited)
      try {
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
        const upstream = await fetch(ddgUrl, {
          signal: AbortSignal.timeout(5500),
          headers: BROWSER_FETCH_HEADERS,
        });
        if (upstream.ok && upstream.status !== 202) {
          const html = await upstream.text();
          const $ = cheerio.load(html);
          $('.result').each((_i, el) => {
            const linkEl = $(el).find('a.result__a').first();
            const title = linkEl.text().trim();
            const href = linkEl.attr('href') || '';
            const snippet = $(el).find('.result__snippet').text().trim();
            pushHit(title, href, snippet);
          });
        }
      } catch {
        // fallback below
      }

      // 2. DuckDuckGo via Jina Reader (bypasses cloud IP HTTP 202 bot challenge)
      if (results.length < 3) {
        try {
          const ddgReaderUrl = `https://r.jina.ai/https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
          const jRes = await fetch(ddgReaderUrl, {
            signal: AbortSignal.timeout(9500),
            headers: {
              'User-Agent': BROWSER_FETCH_HEADERS['User-Agent'],
              Accept: 'text/plain, text/markdown;q=0.9',
            },
          });
          if (jRes.ok) {
            const md = await readLimitedText(jRes, 512 * 1024);
            const blocks = md.split(/\n##\s+\[/).slice(1);
            for (const block of blocks) {
              if (results.length >= 6) break;
              const headMatch = block.match(/^([^\]]+)\]\((https?:\/\/[^)\s]+)\)/);
              if (!headMatch) continue;
              const title = headMatch[1].trim();
              const href = headMatch[2].trim();
              const rest = block.slice(headMatch[0].length);
              const linkMatches = Array.from(
                rest.matchAll(/(?<!!)\[([^\]]{20,420})\]\((https?:\/\/[^)\s]+)\)/g)
              );
              const snippetCandidate =
                linkMatches
                  .map((m) => m[1].trim())
                  .find((txt) => !/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(txt)) || '';
              pushHit(title, href, snippetCandidate);
            }
          }
        } catch {
          // fallback below
        }
      }

      // 3. Google News RSS for timely topics or to top up sparse results
      const wantsNews = /\b(news|latest|today|update|price|release|2025|2026|current|recent|now)\b/i.test(query);
      if (results.length < 4 || (wantsNews && results.length < 6)) {
        try {
          const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
          const rssRes = await fetch(rssUrl, {
            signal: AbortSignal.timeout(6500),
            headers: { 'User-Agent': BROWSER_FETCH_HEADERS['User-Agent'], Accept: 'application/rss+xml, text/xml' },
          });
          if (rssRes.ok) {
            const xml = await readLimitedText(rssRes, 300 * 1024);
            const $ = cheerio.load(xml, { xmlMode: true });
            $('item').each((_i, el) => {
              if (results.length >= 6) return;
              const title = $(el).find('title').first().text().trim();
              const link = $(el).find('link').first().text().trim();
              const pubDate = $(el).find('pubDate').first().text().trim();
              const sourceName = $(el).find('source').first().text().trim();
              const snippet = [sourceName, pubDate ? pubDate.slice(0, 16) : '']
                .filter(Boolean)
                .join(' · ');
              pushHit(title, link, snippet || title);
            });
          }
        } catch {
          // fallback below
        }
      }

      // 4. Wikipedia API only when live web & news both yielded zero hits
      if (results.length === 0) {
        try {
          const wikiEndpoint = new URL('https://en.wikipedia.org/w/api.php');
          wikiEndpoint.searchParams.set('action', 'query');
          wikiEndpoint.searchParams.set('list', 'search');
          wikiEndpoint.searchParams.set('srsearch', query);
          wikiEndpoint.searchParams.set('srlimit', '5');
          wikiEndpoint.searchParams.set('format', 'json');
          wikiEndpoint.searchParams.set('origin', '*');

          const wikiRes = await fetch(wikiEndpoint.toString(), {
            signal: AbortSignal.timeout(7000),
            headers: { 'User-Agent': BROWSER_FETCH_HEADERS['User-Agent'] },
          });
          if (wikiRes.ok) {
            const wikiJson = (await wikiRes.json()) as {
              query?: {
                search?: Array<{ title: string; snippet: string; pageid: number }>;
              };
            };
            for (const item of wikiJson?.query?.search || []) {
              const cleanSnippet = item.snippet.replace(/<[^>]+>/g, '');
              pushHit(item.title, `https://en.wikipedia.org/?curid=${item.pageid}`, cleanSnippet);
            }
          }
        } catch {
          // ignore
        }
      }

      // 5. Deep-read the top 3 real web pages in parallel so the AI sees actual page content, not just 1-line blurbs
      const readableTargets = results
        .filter((r) => !/news\.google\.com|youtube\.com|youtu\.be/i.test(r.source))
        .slice(0, 3);

      await Promise.all(
        readableTargets.map(async (hit) => {
          try {
            const { response } = await fetchWithSafeRedirects(hit.url, 3, 4500);
            if (!response.ok) return;
            const ct = (response.headers.get('content-type') || '').toLowerCase();
            if (!ct.includes('text/html') && !ct.includes('text/plain') && !ct.includes('application/json')) return;
            const raw = await readLimitedText(response, 350 * 1024);
            const cleaned = ct.includes('text/html') ? extractReadableHtmlText(raw) : raw.trim();
            if (cleaned.length >= 160 && !/enable javascript|checking your browser|access denied/i.test(cleaned.slice(0, 300))) {
              hit.pageExcerpt = cleaned.slice(0, 1600).replace(/\n{2,}/g, ' | ');
            }
          } catch {
            // non-fatal; snippet remains available
          }
        })
      );

      return res.json({ query, results });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Web search failed.';
      return res.status(502).json({ error: message });
    }
  });

  app.post('/api/discover-apis', async (req, res) => {
    try {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 220) : '';
      const query = rawQuery || 'free trial LLM API OpenAI compatible base URL 2026';

      const simplifyQuery = (q: string): string => {
        const stop = new Set([
          'and',
          'or',
          'the',
          'for',
          'with',
          'from',
          'that',
          'this',
          'new',
          'api',
          'apis',
          'free',
          'llm',
          'ai',
          'base_url',
          'endpoint',
          'compatible',
          '2025',
          '2026',
        ]);
        const words = q
          .replace(/\b(?:OR|AND|site:[^\s]+)\b/gi, ' ')
          .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
          .split(/\s+/)
          .filter((w) => w.length > 1 && !stop.has(w.toLowerCase()));
        return words.slice(0, 2).join(' ');
      };
      const topicKeywords = simplifyQuery(query);
      const isChinaOrAsia = /chin|asia|vietnam|siliconflow|qwen|deepseek|modelscope|fpt|glm/i.test(query);
      const isImageQuery = /image|flux|gen|picture|photo|draw/i.test(query);
      const isRoleplayQuery = /roleplay|uncensored|sillytavern|notrack|no-log/i.test(query);

      const extractCandidateBaseUrls = extractCandidateBaseUrlsFromText;

      type DiscoveredItem = {
        title: string;
        url: string;
        snippet: string;
        source: string;
        detectedBaseUrls: string[];
        stars?: number;
        updatedAt?: string;
      };

      const items: DiscoveredItem[] = [];
      const seenUrls = new Set<string>();

      const runDdgSearch = async (ddgQuery: string, maxItems: number) => {
        try {
          const hits = await searchDdgHits(ddgQuery, maxItems);
          for (const h of hits) {
            if (!seenUrls.has(h.url)) {
              seenUrls.add(h.url);
              items.push({
                title: h.title,
                url: h.url,
                snippet: h.snippet,
                source: h.source,
                detectedBaseUrls: extractCandidateBaseUrls(`${h.title} ${h.snippet}`),
              });
            }
          }
        } catch {
          // non-fatal
        }
      };

      const searchHn = async (hnQuery: string, take: number) => {
        try {
          const hnUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(hnQuery)}&tags=story&hitsPerPage=${take}`;
          const hnRes = await fetch(hnUrl, { signal: AbortSignal.timeout(7000) });
          if (!hnRes.ok) return;
          const hnJson = (await hnRes.json()) as {
            hits?: Array<{
              title?: string;
              url?: string;
              objectID?: string;
              story_text?: string;
            }>;
          };
          for (const hit of hnJson.hits || []) {
            const targetUrl =
              hit.url && hit.url.startsWith('https://')
                ? hit.url
                : hit.objectID
                ? `https://news.ycombinator.com/item?id=${hit.objectID}`
                : '';
            if (!targetUrl || seenUrls.has(targetUrl)) continue;
            seenUrls.add(targetUrl);
            let source = 'news.ycombinator.com';
            try {
              source = new URL(targetUrl).hostname;
            } catch {
              // ignore
            }
            const snippet = (hit.story_text || '')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 240);
            items.push({
              title: hit.title || 'Community Discussion',
              url: targetUrl,
              snippet: snippet || 'Shared on Hacker News developer community.',
              source,
              detectedBaseUrls: extractCandidateBaseUrls(`${hit.title || ''} ${hit.story_text || ''}`),
            });
          }
        } catch {
          // non-fatal
        }
      };

      // 1. DuckDuckGo web search
      const ddgPromise = runDdgSearch(
        `${topicKeywords ? `${topicKeywords} ` : ''}free LLM API base_url`,
        6
      );

      // 2. Hacker News Algolia search (concise query guarantees hits)
      const hnQuery = isChinaOrAsia
        ? 'free Chinese LLM API'
        : isImageQuery
        ? 'free image generation API'
        : isRoleplayQuery
        ? 'free LLM router proxy'
        : `${topicKeywords ? `${topicKeywords.split(' ')[0]} ` : ''}free LLM API`;
      const hnPromise = searchHn(hnQuery, 6);

      // 3. GitHub Repository Search: combine top-starred curated directories + freshly updated hidden repos
      const searchGitHub = async (ghQ: string, sort: 'stars' | 'updated', take: number) => {
        try {
          const ghUrl = new URL('https://api.github.com/search/repositories');
          ghUrl.searchParams.set('q', ghQ);
          ghUrl.searchParams.set('sort', sort);
          ghUrl.searchParams.set('order', 'desc');
          ghUrl.searchParams.set('per_page', String(take + 2));

          const ghRes = await fetch(ghUrl.toString(), {
            signal: AbortSignal.timeout(8000),
            headers: {
              'User-Agent': 'ArevirVan-AI-App/1.0',
              Accept: 'application/vnd.github+json',
            },
          });
          if (!ghRes.ok) return;
          const ghJson = (await ghRes.json()) as {
            items?: Array<{
              full_name?: string;
              html_url?: string;
              description?: string;
              stargazers_count?: number;
              updated_at?: string;
              default_branch?: string;
            }>;
          };
          const repos = Array.isArray(ghJson.items) ? ghJson.items : [];
          let added = 0;
          for (const repo of repos) {
            if (added >= take) break;
            if (!repo.html_url || seenUrls.has(repo.html_url)) continue;
            seenUrls.add(repo.html_url);
            added += 1;

            let readmeBaseUrls: string[] = [];
            if (repo.full_name) {
              const branches = Array.from(new Set([repo.default_branch || 'main', 'master']));
              for (const branch of branches) {
                try {
                  const rawReadmeUrl = `https://raw.githubusercontent.com/${repo.full_name}/${branch}/README.md`;
                  const { response: rRes } = await fetchWithSafeRedirects(rawReadmeUrl);
                  if (rRes.ok) {
                    const readmeText = (await rRes.text()).slice(0, 90000);
                    readmeBaseUrls = extractCandidateBaseUrls(readmeText);
                    break;
                  }
                } catch {
                  // try next branch
                }
              }
            }

            items.push({
              title: repo.full_name || 'GitHub Repository',
              url: repo.html_url,
              snippet: repo.description || 'Community-maintained API resource directory on GitHub.',
              source: 'github.com',
              stars: repo.stargazers_count,
              updatedAt: repo.updated_at,
              detectedBaseUrls: readmeBaseUrls,
            });
          }
        } catch {
          // non-fatal
        }
      };

      const ghStarQuery = isChinaOrAsia
        ? 'free llm api OR chinese api in:name,description'
        : isImageQuery
        ? 'free image generation api openai in:name,description'
        : isRoleplayQuery
        ? 'free llm router OR sillytavern api in:name,description'
        : 'free llm api in:name,description';
      const ghFreshQuery = topicKeywords
        ? `${topicKeywords.split(' ')[0]} free api base_url in:readme`
        : 'free llm api base_url in:readme';

      const ghStarsPromise = searchGitHub(ghStarQuery, 'stars', 5);
      const ghFreshPromise = searchGitHub(ghFreshQuery, 'updated', 4);

      await Promise.all([ddgPromise, hnPromise, ghStarsPromise, ghFreshPromise]);

      // Enrich top 6 non-GitHub web results with any Base URLs mentioned on the page
      const webToInspect = items
        .filter((item) => item.source !== 'github.com' && item.detectedBaseUrls.length === 0)
        .slice(0, 6);

      await Promise.all(
        webToInspect.map(async (item) => {
          try {
            const { response: pageRes } = await fetchWithSafeRedirects(item.url);
            if (!pageRes.ok) return;
            const ct = (pageRes.headers.get('content-type') || '').toLowerCase();
            if (!ct.includes('text/') && !ct.includes('json')) return;
            const html = (await pageRes.text()).slice(0, 120000);
            const $ = cheerio.load(html);
            $('td, th, p, div, li, br, code, pre, span').after(' ');
            const text = $('body').text() || html;
            item.detectedBaseUrls = extractCandidateBaseUrls(text);
          } catch {
            // ignore page inspection errors
          }
        })
      );

      // Sort so entries with extracted Base URLs appear first (then stars)
      items.sort((a, b) => {
        const diff = b.detectedBaseUrls.length - a.detectedBaseUrls.length;
        if (diff !== 0) return diff;
        return (b.stars || 0) - (a.stars || 0);
      });

      return res.json({ query, results: items.slice(0, 18) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'API discovery failed.';
      return res.status(502).json({ error: message });
    }
  });

  app.post('/api/test-endpoint', async (req, res) => {
    try {
      const rawBaseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl.trim() : '';
      const apiFormat = typeof req.body?.apiFormat === 'string' ? req.body.apiFormat : 'openai';
      const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
      const model = typeof req.body?.model === 'string' ? req.body.model.trim() : '';

      if (!rawBaseUrl) {
        return res.status(400).json({ error: 'Base URL is required.' });
      }

      const cleanBase = rawBaseUrl
        .replace(/\/+$/, '')
        .replace(/\/chat\/completions$/, '')
        .replace(/\/images\/generations$/, '');

      const isGemini =
        apiFormat === 'gemini-native' ||
        (cleanBase.includes('generativelanguage.googleapis.com/v1beta') &&
          !cleanBase.endsWith('/openai'));
      const isAnthropic =
        apiFormat === 'anthropic' || cleanBase.includes('api.anthropic.com');

      const modelsUrl = isGemini
        ? `${cleanBase}/models?pageSize=20`
        : `${cleanBase}/models`;

      const validated = await validateExternalUrl(modelsUrl);

      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (apiKey) {
        if (isGemini) headers['x-goog-api-key'] = apiKey;
        else if (isAnthropic) {
          headers['x-api-key'] = apiKey;
          headers['anthropic-version'] = '2023-06-01';
        } else {
          headers['Authorization'] = `Bearer ${apiKey}`;
        }
      }

      const started = Date.now();
      const modelsRes = await fetch(validated.toString(), {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(9000),
      });
      const modelsLatency = Date.now() - started;
      const modelsBodyText = await modelsRes.text().catch(() => '');

      let modelsCount = 0;
      let parsedModelsJson: Record<string, unknown> | null = null;
      try {
        parsedModelsJson = JSON.parse(modelsBodyText) as Record<string, unknown>;
        if (Array.isArray(parsedModelsJson?.data)) modelsCount = parsedModelsJson.data.length;
        else if (Array.isArray(parsedModelsJson?.models)) modelsCount = parsedModelsJson.models.length;
      } catch {
        // non-json response
      }

      // If no API key was supplied, just verify reachability and whether it behaves like an LLM API
      if (!apiKey) {
        if (modelsRes.ok && parsedModelsJson && (modelsCount > 0 || parsedModelsJson.data || parsedModelsJson.models)) {
          return res.json({
            status: 'working',
            reachable: true,
            authOk: true,
            latencyMs: modelsLatency,
            modelsCount,
            summary: `Online & open (${modelsLatency}ms · ${modelsCount} models listed).`,
          });
        }

        if (modelsRes.status === 401 || modelsRes.status === 403) {
          return res.json({
            status: 'needs-key',
            reachable: true,
            authOk: false,
            latencyMs: modelsLatency,
            summary: `Server online (${modelsLatency}ms) — valid API endpoint, needs your free API key.`,
          });
        }

        if (modelsRes.status === 429) {
          return res.json({
            status: 'needs-key',
            reachable: true,
            authOk: false,
            latencyMs: modelsLatency,
            summary: `Server online (${modelsLatency}ms) — rate-limited without a key; add your API key to test.`,
          });
        }

        // Secondary probe on /chat/completions in case /models is disabled
        if (!isGemini && !isAnthropic) {
          try {
            const chatProbeUrl = await validateExternalUrl(`${cleanBase}/chat/completions`);
            const pStart = Date.now();
            const probeRes = await fetch(chatProbeUrl.toString(), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ model: model || 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] }),
              signal: AbortSignal.timeout(8000),
            });
            const pLatency = Date.now() - pStart;
            const pText = await probeRes.text().catch(() => '');
            if (
              probeRes.status === 401 ||
              probeRes.status === 403 ||
              probeRes.status === 429 ||
              /api[_ ]?key|unauthorized|auth/i.test(pText)
            ) {
              return res.json({
                status: 'needs-key',
                reachable: true,
                authOk: false,
                latencyMs: pLatency,
                summary: `Server online (${pLatency}ms) — valid OpenAI endpoint, needs an API key.`,
              });
            }
            if (probeRes.ok && /choices/i.test(pText)) {
              return res.json({
                status: 'working',
                reachable: true,
                authOk: true,
                latencyMs: pLatency,
                summary: `Open & working without key (${pLatency}ms)!`,
              });
            }
          } catch {
            // ignore secondary probe failure
          }
        }

        const isHtml = modelsBodyText.trim().startsWith('<');
        return res.json({
          status: 'failed',
          reachable: modelsRes.status > 0 && !isHtml,
          authOk: false,
          latencyMs: modelsLatency,
          summary: isHtml
            ? `Returned a web page (HTTP ${modelsRes.status}) instead of an API response.`
            : `Endpoint returned HTTP ${modelsRes.status}. Check Base URL path.`,
        });
      }

      // With an API key: test both auth/models AND a tiny completion call if model is set
      if (modelsRes.status === 401 || modelsRes.status === 403) {
        const msg =
          (parsedModelsJson?.error as { message?: string } | undefined)?.message ||
          modelsBodyText.slice(0, 140);
        return res.json({
          status: 'failed',
          reachable: true,
          authOk: false,
          latencyMs: modelsLatency,
          summary: `Key rejected (HTTP ${modelsRes.status}): ${msg || 'Invalid or expired API key.'}`,
        });
      }

      if (!model) {
        if (modelsRes.ok) {
          return res.json({
            status: 'working',
            reachable: true,
            authOk: true,
            latencyMs: modelsLatency,
            modelsCount,
            summary: `Key valid! Connected in ${modelsLatency}ms (${modelsCount} models available).`,
          });
        }
        return res.json({
          status: 'failed',
          reachable: true,
          authOk: false,
          latencyMs: modelsLatency,
          summary: `HTTP ${modelsRes.status}: ${modelsBodyText.slice(0, 140) || 'Endpoint check failed.'}`,
        });
      }

      // Run a minimal 1-turn live chat ping to verify quota + model
      const testStart = Date.now();
      let pingUrl = '';
      let pingHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      let pingBody: Record<string, unknown> = {};

      if (isGemini) {
        const cleanModel = model.replace(/^models\//, '');
        pingUrl = `${cleanBase}/models/${encodeURIComponent(cleanModel)}:generateContent`;
        pingHeaders['x-goog-api-key'] = apiKey;
        pingBody = {
          contents: [{ role: 'user', parts: [{ text: 'Reply with just OK.' }] }],
          generationConfig: { maxOutputTokens: 16 },
        };
      } else if (isAnthropic) {
        pingUrl = `${cleanBase}/messages`;
        pingHeaders['x-api-key'] = apiKey;
        pingHeaders['anthropic-version'] = '2023-06-01';
        pingBody = {
          model,
          max_tokens: 16,
          messages: [{ role: 'user', content: 'Reply with just OK.' }],
        };
      } else {
        pingUrl = `${cleanBase}/chat/completions`;
        pingHeaders['Authorization'] = `Bearer ${apiKey}`;
        pingBody = {
          model,
          messages: [{ role: 'user', content: 'Reply with just OK.' }],
          max_tokens: 16,
          stream: false,
        };
      }

      const validatedPing = await validateExternalUrl(pingUrl);
      const pingRes = await fetch(validatedPing.toString(), {
        method: 'POST',
        headers: pingHeaders,
        body: JSON.stringify(pingBody),
        signal: AbortSignal.timeout(12000),
      });
      const pingLatency = Date.now() - testStart;
      const pingText = await pingRes.text().catch(() => '');

      let pingJson: Record<string, unknown> | null = null;
      try {
        pingJson = JSON.parse(pingText) as Record<string, unknown>;
      } catch {
        // ignore
      }

      if (!pingRes.ok || pingJson?.error) {
        const errMsg =
          (pingJson?.error as { message?: string } | undefined)?.message ||
          (typeof pingJson?.message === 'string' ? pingJson.message : '') ||
          pingText.slice(0, 160);
        return res.json({
          status: 'failed',
          reachable: true,
          authOk: pingRes.status !== 401 && pingRes.status !== 403,
          latencyMs: pingLatency,
          modelsCount,
          summary: `HTTP ${pingRes.status}: ${errMsg || 'Model test failed.'}`,
        });
      }

      let replySnippet = 'OK';
      if (isGemini) {
        const c = (pingJson?.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined)?.[0];
        replySnippet = c?.content?.parts?.map((p) => p.text || '').join('').trim() || 'OK';
      } else if (isAnthropic) {
        const c = (pingJson?.content as Array<{ text?: string }> | undefined)?.[0];
        replySnippet = c?.text?.trim() || 'OK';
      } else {
        const c = (pingJson?.choices as Array<{ message?: { content?: string } }> | undefined)?.[0];
        replySnippet = typeof c?.message?.content === 'string' ? c.message.content.trim() : 'OK';
      }

      return res.json({
        status: 'working',
        reachable: true,
        authOk: true,
        chatOk: true,
        latencyMs: pingLatency,
        modelsCount,
        replySnippet: replySnippet.slice(0, 40),
        summary: `Working! "${model}" replied in ${pingLatency}ms${modelsCount ? ` (${modelsCount} models detected)` : ''}.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Endpoint test failed.';
      return res.json({
        status: 'failed',
        reachable: false,
        authOk: false,
        summary: `Connection failed: ${message}`,
      });
    }
  });

  app.post('/api/discover-promos', async (req, res) => {
    try {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 180) : '';
      const scope = typeof req.body?.scope === 'string' ? req.body.scope : 'all';
      const lang = typeof req.body?.lang === 'string' ? req.body.lang : 'all';

      type PromoItem = {
        id: string;
        title: string;
        url: string;
        snippet: string;
        source: string;
        platform: 'X' | 'Telegram' | 'Discord' | 'Reddit' | 'GitHub' | 'Web';
        language: 'ZH' | 'RU' | 'VI' | 'EN';
        promoCodes: string[];
        detectedBaseUrls: string[];
        redeemUrls: string[];
        freshnessStatus: 'active' | 'expired' | 'unchecked';
        statusReason: string;
        postedHint?: string;
        checkedAt?: number;
        latencyMs?: number;
      };

      const items: PromoItem[] = [];
      const seenUrls = new Set<string>();
      const topic = rawQuery || 'AI LLM API OpenRouter SiliconFlow DeepSeek';

      const pushPromoCandidate = (candidate: {
        title: string;
        url: string;
        snippet: string;
        source: string;
        postedHint?: string;
      }) => {
        if (!candidate.url || seenUrls.has(candidate.url)) return;
        seenUrls.add(candidate.url);
        const combined = `${candidate.title}\n${candidate.snippet}`;
        const signals = extractPromoSignalsFromText(combined);
        items.push({
          id: `promo-${items.length}-${Date.now().toString(36)}`,
          title: candidate.title,
          url: candidate.url,
          snippet: candidate.snippet,
          source: candidate.source,
          platform: detectPlatformTag(candidate.url),
          language: detectLanguageTag(combined),
          promoCodes: signals.promoCodes,
          detectedBaseUrls: extractCandidateBaseUrlsFromText(combined),
          redeemUrls: signals.redeemUrls,
          freshnessStatus: signals.freshnessStatus,
          statusReason: signals.statusReason,
          postedHint: candidate.postedHint,
        });
      };

      const queriesToRun: Array<{ q: string; take: number }> = [];
      const addQ = (q: string, take = 5) => queriesToRun.push({ q, take });

      if (scope === 'x' || scope === 'all') {
        if (lang === 'zh') {
          addQ(`site:x.com 优惠码 兑换码 免费额度 ${rawQuery || 'AI API DeepSeek SiliconFlow'}`, 5);
        } else if (lang === 'ru') {
          addQ(`site:x.com промокод ваучер бонус ${rawQuery || 'API нейросеть AI'}`, 5);
        } else {
          addQ(`site:x.com API promo code OR voucher OR credits ${rawQuery || 'OpenRouter OR DeepSeek OR Groq'}`, 5);
        }
      }

      if (scope === 'telegram' || scope === 'all') {
        if (lang === 'ru') {
          addQ(`site:t.me промокод API ${rawQuery || 'нейросеть DeepSeek OpenRouter'}`, 5);
        } else if (lang === 'zh') {
          addQ(`site:t.me 优惠码 兑换码 API ${rawQuery || 'DeepSeek SiliconFlow AI'}`, 5);
        } else {
          addQ(`site:t.me promo OR voucher OR free API ${rawQuery || 'AI LLM OpenRouter'}`, 5);
        }
      }

      if (scope === 'discord' || scope === 'all') {
        addQ(`discord free API promo code OR voucher ${rawQuery || 'LLM OR OpenRouter'}`, 5);
      }

      if (lang === 'zh' || (lang === 'all' && scope === 'all')) {
        addQ(`${rawQuery || 'OpenRouter SiliconFlow DeepSeek'} 优惠码 兑换码 免费额度`, 5);
      }

      if (lang === 'ru' || (lang === 'all' && scope === 'all')) {
        addQ(`промокод ${rawQuery || 'OpenRouter DeepSeek API'} бесплатный`, 5);
      }

      if (scope === 'reddit' || scope === 'all') {
        addQ(`site:reddit.com ${rawQuery || 'OpenRouter LLM API'} promo code OR free credits OR voucher`, 5);
      }

      const ddgPromises = queriesToRun.slice(0, 6).map(async ({ q, take }) => {
        const hits = await searchDdgHits(q, take);
        for (const h of hits) pushPromoCandidate(h);
      });

      const redditPromise =
        scope === 'reddit' || scope === 'all'
          ? (async () => {
              try {
                const rq = `${rawQuery ? `${rawQuery} ` : ''}(promo OR voucher OR coupon OR "free credits" OR "redeem") API`;
                const rUrl = `https://www.reddit.com/search.json?q=${encodeURIComponent(rq)}&sort=new&limit=7`;
                const rRes = await fetch(rUrl, {
                  signal: AbortSignal.timeout(6500),
                  headers: { 'User-Agent': 'ArevirVan-PromoFinder/1.0' },
                });
                if (!rRes.ok) return;
                const rJson = (await rRes.json()) as {
                  data?: {
                    children?: Array<{
                      data?: {
                        title?: string;
                        selftext?: string;
                        permalink?: string;
                        subreddit_name_prefixed?: string;
                        created_utc?: number;
                      };
                    }>;
                  };
                };
                for (const child of rJson?.data?.children || []) {
                  const d = child.data;
                  if (!d?.title || !d.permalink) continue;
                  const fullUrl = `https://www.reddit.com${d.permalink}`;
                  const created = d.created_utc
                    ? new Date(d.created_utc * 1000).toISOString().slice(0, 10)
                    : undefined;
                  pushPromoCandidate({
                    title: d.title,
                    url: fullUrl,
                    snippet: `${d.subreddit_name_prefixed || 'Reddit'}${created ? ` · ${created}` : ''} — ${(d.selftext || '').replace(/\s+/g, ' ').slice(0, 260)}`,
                    source: 'reddit.com',
                    postedHint: created,
                  });
                }
              } catch {
                // non-fatal
              }
            })()
          : Promise.resolve();

      const ghPromise =
        scope === 'github' || scope === 'all'
          ? (async () => {
              try {
                const ghQ = `${rawQuery ? `${rawQuery.split(/\s+/).slice(0, 2).join(' ')} ` : ''}free llm api promo OR voucher OR credits OR 优惠码 OR промокод in:readme`;
                const ghUrl = new URL('https://api.github.com/search/repositories');
                ghUrl.searchParams.set('q', ghQ);
                ghUrl.searchParams.set('sort', 'updated');
                ghUrl.searchParams.set('order', 'desc');
                ghUrl.searchParams.set('per_page', '5');
                const ghRes = await fetch(ghUrl.toString(), {
                  signal: AbortSignal.timeout(7000),
                  headers: {
                    'User-Agent': 'ArevirVan-PromoFinder/1.0',
                    Accept: 'application/vnd.github+json',
                  },
                });
                if (!ghRes.ok) return;
                const ghJson = (await ghRes.json()) as {
                  items?: Array<{
                    full_name?: string;
                    html_url?: string;
                    description?: string;
                    updated_at?: string;
                    default_branch?: string;
                  }>;
                };
                for (const repo of ghJson.items || []) {
                  if (!repo.html_url) continue;
                  let readmeText = '';
                  if (repo.full_name) {
                    const branch = repo.default_branch || 'main';
                    try {
                      const rawUrl = `https://raw.githubusercontent.com/${repo.full_name}/${branch}/README.md`;
                      const { response } = await fetchWithSafeRedirects(rawUrl, 3, 4500);
                      if (response.ok) {
                        readmeText = (await readLimitedText(response, 100 * 1024)).slice(0, 60000);
                      }
                    } catch {
                      // ignore
                    }
                  }
                  const updated = repo.updated_at ? repo.updated_at.slice(0, 10) : undefined;
                  const combined = `${repo.full_name || ''}\n${repo.description || ''}\n${readmeText}`;
                  const sig = extractPromoSignalsFromText(combined);
                  if (!seenUrls.has(repo.html_url)) {
                    seenUrls.add(repo.html_url);
                    items.push({
                      id: `promo-${items.length}-${Date.now().toString(36)}`,
                      title: repo.full_name || 'GitHub API Promo List',
                      url: repo.html_url,
                      snippet: repo.description || 'Freshly updated GitHub repository with free API / promo links.',
                      source: 'github.com',
                      platform: 'GitHub',
                      language: detectLanguageTag(combined),
                      promoCodes: sig.promoCodes,
                      detectedBaseUrls: extractCandidateBaseUrlsFromText(combined),
                      redeemUrls: sig.redeemUrls,
                      freshnessStatus: sig.freshnessStatus,
                      statusReason: sig.statusReason,
                      postedHint: updated,
                    });
                  }
                }
              } catch {
                // non-fatal
              }
            })()
          : Promise.resolve();

      await Promise.all([...ddgPromises, redditPromise, ghPromise]);

      // Live-read top 8 non-GitHub pages to extract visible promo codes, endpoints, and real live status
      const toInspect = items.filter((it) => it.platform !== 'GitHub').slice(0, 8);
      await Promise.all(
        toInspect.map(async (item) => {
          const readTarget = normalizeSocialReadUrl(item.url);
          const started = Date.now();
          try {
            let pageText = '';
            let reachable = false;
            try {
              const { response } = await fetchWithSafeRedirects(readTarget, 4, 4800);
              item.latencyMs = Date.now() - started;
              if (response.ok) {
                reachable = true;
                const ct = (response.headers.get('content-type') || '').toLowerCase();
                if (ct.includes('text/') || ct.includes('json')) {
                  const raw = await readLimitedText(response, 280 * 1024);
                  pageText = ct.includes('html') ? extractReadableHtmlText(raw) : raw;
                }
              } else if (response.status === 404 || response.status === 410) {
                item.freshnessStatus = 'expired';
                item.statusReason = `Page returned HTTP ${response.status} (removed or expired).`;
                item.checkedAt = Date.now();
                return;
              }
            } catch {
              // try Jina fallback below
            }

            if (pageText.length < 180) {
              const jina = await fetchViaJinaReader(readTarget, 6500);
              if (jina) {
                reachable = true;
                item.latencyMs = Date.now() - started;
                pageText = `${jina.title}\n${jina.markdown}`;
              }
            }

            if (pageText) {
              const merged = `${item.title}\n${item.snippet}\n${pageText.slice(0, 24000)}`;
              const signals = extractPromoSignalsFromText(merged);
              const urls = extractCandidateBaseUrlsFromText(merged);
              if (signals.promoCodes.length > 0) {
                item.promoCodes = Array.from(new Set([...item.promoCodes, ...signals.promoCodes])).slice(0, 6);
              }
              if (urls.length > 0) {
                item.detectedBaseUrls = Array.from(new Set([...item.detectedBaseUrls, ...urls])).slice(0, 6);
              }
              if (signals.redeemUrls.length > 0) {
                item.redeemUrls = Array.from(new Set([...item.redeemUrls, ...signals.redeemUrls])).slice(0, 4);
              }
              item.language = detectLanguageTag(merged);
              item.freshnessStatus = signals.freshnessStatus;
              item.statusReason = reachable
                ? `${signals.statusReason}${item.latencyMs ? ` (${item.latencyMs}ms)` : ''}`
                : signals.statusReason;
              item.checkedAt = Date.now();
            } else if (reachable) {
              item.checkedAt = Date.now();
            }
          } catch {
            // non-fatal
          }
        })
      );

      // Filter out clearly off-topic non-AI results (e.g. WiFi/router hardware vouchers) unless user searched for it
      let finalItems = items.filter((it) => {
        const hay = `${it.title} ${it.snippet} ${it.url}`.toLowerCase();
        if (/\bwifi\s+voucher\b|alibaba\.com\/question\/wifi/i.test(hay)) return false;
        return true;
      });
      if (scope !== 'all') {
        const scopeMap: Record<string, string> = {
          x: 'X',
          telegram: 'Telegram',
          discord: 'Discord',
          reddit: 'Reddit',
          github: 'GitHub',
        };
        const targetPlatform = scopeMap[scope];
        const matching = finalItems.filter((it) => it.platform === targetPlatform);
        if (matching.length > 0) finalItems = matching;
      }
      if (lang !== 'all') {
        const langUpper = lang.toUpperCase();
        const matching = finalItems.filter((it) => it.language === langUpper);
        if (matching.length > 0) finalItems = matching;
      }

      // Rank: active with promo codes -> active with baseUrls -> social community drops -> active -> unchecked -> expired
      const scoreItem = (it: PromoItem) => {
        let s = 0;
        if (it.freshnessStatus === 'active') s += 40;
        else if (it.freshnessStatus === 'unchecked') s += 15;
        else s -= 30;
        s += it.promoCodes.length * 14;
        s += it.detectedBaseUrls.length * 8;
        s += it.redeemUrls.length * 4;
        if (it.platform === 'X' || it.platform === 'Telegram' || it.platform === 'Discord' || it.platform === 'Reddit') {
          s += 8;
        }
        if (it.postedHint?.startsWith('2026')) s += 10;
        return s;
      };
      finalItems.sort((a, b) => scoreItem(b) - scoreItem(a));

      return res.json({
        query: topic,
        checkedAt: Date.now(),
        results: finalItems.slice(0, 18),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Promo discovery failed.';
      return res.status(502).json({ error: message });
    }
  });

  app.post('/api/check-promo', async (req, res) => {
    try {
      const pageUrl = typeof req.body?.pageUrl === 'string' ? req.body.pageUrl.trim() : '';
      const baseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl.trim() : '';
      const promoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode.trim() : '';
      const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';

      if (!pageUrl && !baseUrl && !promoCode) {
        return res.status(400).json({ error: 'Provide a page URL, API Base URL, or promo code to check.' });
      }

      let pageReachable = false;
      let pageLatencyMs: number | undefined;
      let pageText = '';
      let foundCodes: string[] = [];
      let foundBaseUrls: string[] = [];
      let foundRedeemUrls: string[] = [];
      let pageStatus: 'active' | 'expired' | 'unchecked' = 'unchecked';
      let pageReason = '';

      if (pageUrl) {
        const normalizedUrl = normalizeSocialReadUrl(
          /^www\./i.test(pageUrl) ? `https://${pageUrl}` : pageUrl
        );
        const start = Date.now();
        try {
          const { response } = await fetchWithSafeRedirects(normalizedUrl, 4, 7000);
          pageLatencyMs = Date.now() - start;
          if (response.status === 404 || response.status === 410) {
            return res.json({
              verdict: 'expired',
              reachable: false,
              latencyMs: pageLatencyMs,
              foundCodes: [],
              foundBaseUrls: [],
              foundRedeemUrls: [],
              summary: `Page offline or removed (HTTP ${response.status}).`,
            });
          }
          if (response.ok) {
            pageReachable = true;
            const ct = (response.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/') || ct.includes('json')) {
              const raw = await readLimitedText(response, 320 * 1024);
              pageText = ct.includes('html') ? extractReadableHtmlText(raw) : raw;
            }
          }
        } catch {
          // try Jina fallback
        }

        if (pageText.length < 180) {
          const jina = await fetchViaJinaReader(normalizedUrl, 8500);
          if (jina) {
            pageReachable = true;
            pageLatencyMs = Date.now() - start;
            pageText = `${jina.title}\n${jina.markdown}`;
          }
        }

        if (pageText) {
          const sig = extractPromoSignalsFromText(pageText);
          foundCodes = sig.promoCodes;
          foundBaseUrls = extractCandidateBaseUrlsFromText(pageText);
          foundRedeemUrls = sig.redeemUrls;
          pageStatus = sig.freshnessStatus;
          pageReason = sig.statusReason;
        }
      }

      const targetBase = baseUrl || foundBaseUrls[0] || '';
      let endpointStatus: 'working' | 'needs-key' | 'failed' | null = null;
      let endpointSummary = '';
      let endpointLatency: number | undefined;

      if (targetBase) {
        try {
          const cleanBase = targetBase
            .replace(/\/+$/, '')
            .replace(/\/chat\/completions$/, '')
            .replace(/\/images\/generations$/, '');
          const isGemini =
            cleanBase.includes('generativelanguage.googleapis.com/v1beta') &&
            !cleanBase.endsWith('/openai');
          const modelsUrl = isGemini ? `${cleanBase}/models?pageSize=20` : `${cleanBase}/models`;
          const validated = await validateExternalUrl(modelsUrl);
          const headers: Record<string, string> = { Accept: 'application/json' };
          if (apiKey) {
            if (isGemini) headers['x-goog-api-key'] = apiKey;
            else headers['Authorization'] = `Bearer ${apiKey}`;
          }
          const eStart = Date.now();
          const eRes = await fetch(validated.toString(), {
            method: 'GET',
            headers,
            signal: AbortSignal.timeout(7000),
          });
          endpointLatency = Date.now() - eStart;
          if (eRes.ok) {
            endpointStatus = 'working';
            endpointSummary = `API endpoint online (${endpointLatency}ms)`;
          } else if (eRes.status === 401 || eRes.status === 403 || eRes.status === 429) {
            endpointStatus = apiKey ? 'failed' : 'needs-key';
            endpointSummary = apiKey
              ? `Key/code rejected (HTTP ${eRes.status})`
              : `API server online (${endpointLatency}ms, requires key/redeem)`;
          } else {
            endpointStatus = 'failed';
            endpointSummary = `Endpoint HTTP ${eRes.status}`;
          }
        } catch (err) {
          endpointStatus = 'failed';
          endpointSummary = err instanceof Error ? err.message : 'API endpoint unreachable';
        }
      }

      let codeMatchedOnPage = false;
      if (promoCode && pageText) {
        codeMatchedOnPage = pageText.toLowerCase().includes(promoCode.toLowerCase());
      }

      let verdict: 'live' | 'needs-key' | 'expired' | 'unreachable' = 'live';
      const summaryParts: string[] = [];

      if (pageStatus === 'expired') {
        verdict = 'expired';
        summaryParts.push(pageReason);
      } else if (endpointStatus === 'working') {
        verdict = 'live';
        summaryParts.push(endpointSummary);
        if (pageReachable && pageReason) summaryParts.push(pageReason);
      } else if (endpointStatus === 'needs-key') {
        verdict = pageStatus === 'active' ? 'live' : 'needs-key';
        summaryParts.push(endpointSummary);
        if (pageReason) summaryParts.push(pageReason);
      } else if (endpointStatus === 'failed' && !pageReachable) {
        verdict = 'unreachable';
        summaryParts.push(endpointSummary || 'Could not reach link or API server.');
      } else if (pageReachable) {
        verdict = pageStatus === 'active' ? 'live' : 'needs-key';
        summaryParts.push(
          `Page live (${pageLatencyMs ?? 0}ms)${pageReason ? ` — ${pageReason}` : ''}`
        );
      } else if (promoCode && !pageUrl && !targetBase) {
        // Search live web quickly for the pasted promo code to verify mentions/expiry
        const hits = await searchDdgHits(`"${promoCode}" (AI OR API OR OpenRouter OR SiliconFlow OR promo OR voucher)`, 4);
        if (hits.length > 0) {
          const combinedHits = hits.map((h) => `${h.title} ${h.snippet}`).join('\n');
          const sig = extractPromoSignalsFromText(combinedHits);
          foundBaseUrls = extractCandidateBaseUrlsFromText(combinedHits);
          foundRedeemUrls = hits.map((h) => h.url).slice(0, 3);
          verdict = sig.freshnessStatus === 'expired' ? 'expired' : 'live';
          summaryParts.push(
            `Found ${hits.length} live web mention${hits.length > 1 ? 's' : ''} of "${promoCode}" — ${sig.statusReason}`
          );
        } else {
          verdict = 'unreachable';
          summaryParts.push(`No active public web listings found for "${promoCode}". Paste its URL or API Base URL to check directly.`);
        }
      } else {
        verdict = 'unreachable';
        summaryParts.push('Target link or API could not be reached.');
      }

      if (promoCode && pageText) {
        summaryParts.push(
          codeMatchedOnPage
            ? `Code "${promoCode}" is still listed on page.`
            : `Code "${promoCode}" was not spotted on the current page.`
        );
      }

      return res.json({
        verdict,
        reachable: pageReachable || endpointStatus === 'working' || endpointStatus === 'needs-key',
        latencyMs: endpointLatency ?? pageLatencyMs,
        foundCodes,
        foundBaseUrls,
        foundRedeemUrls,
        summary: summaryParts.join(' · '),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Live promo check failed.';
      return res.status(502).json({ error: message });
    }
  });

  app.post('/api/chat-proxy', async (req, res) => {
    try {
      const targetUrl = typeof req.body?.targetUrl === 'string' ? req.body.targetUrl.trim() : '';
      const method = typeof req.body?.method === 'string' ? req.body.method.toUpperCase() : 'POST';
      const stream = Boolean(req.body?.stream);
      const clientHeaders = (req.body?.headers && typeof req.body.headers === 'object') ? req.body.headers : {};
      const bodyPayload = req.body?.body;

      if (!targetUrl) {
        return res.status(400).json({ error: 'targetUrl is required.' });
      }
      if (method !== 'POST' && method !== 'GET') {
        return res.status(400).json({ error: 'Only GET and POST methods are supported.' });
      }

      const validated = await validateExternalUrl(targetUrl);

      const allowedHeaderNames = [
        'authorization',
        'content-type',
        'x-api-key',
        'anthropic-version',
        'x-goog-api-key',
        'http-referer',
        'x-title',
        'accept',
      ];
      const forwardHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(clientHeaders)) {
        if (typeof v === 'string' && allowedHeaderNames.includes(k.toLowerCase())) {
          forwardHeaders[k] = v;
        }
      }
      if (!forwardHeaders['Content-Type'] && !forwardHeaders['content-type'] && method === 'POST') {
        forwardHeaders['Content-Type'] = 'application/json';
      }

      const controller = new AbortController();
      req.on('close', () => {
        if (!res.writableEnded) {
          controller.abort();
        }
      });

      let currentUrl = validated.toString();
      let upstream: Response | null = null;
      for (let hop = 0; hop <= 2; hop++) {
        const hopValidated = await validateExternalUrl(currentUrl);
        const attempt = await fetch(hopValidated.toString(), {
          method,
          headers: forwardHeaders,
          body: method === 'POST' ? JSON.stringify(bodyPayload ?? {}) : undefined,
          redirect: 'manual',
          signal: controller.signal,
        });
        if (attempt.status >= 300 && attempt.status < 400) {
          const location = attempt.headers.get('location');
          if (!location) {
            upstream = attempt;
            break;
          }
          currentUrl = new URL(location, hopValidated).toString();
          continue;
        }
        upstream = attempt;
        break;
      }

      if (!upstream) {
        return res.status(502).json({ error: 'Too many redirects from API endpoint.' });
      }

      if (!upstream.ok) {
        const errorText = await upstream.text().catch(() => '');
        return res.status(upstream.status).send(errorText || JSON.stringify({ error: upstream.statusText }));
      }

      if (stream && upstream.body) {
        res.status(upstream.status);
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');

        const reader = upstream.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            res.write(Buffer.from(value));
          }
        }
        return res.end();
      }

      const text = await upstream.text();
      res.status(upstream.status);
      const ct = upstream.headers.get('content-type');
      if (ct) res.setHeader('Content-Type', ct);
      return res.send(text);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return res.end();
      }
      const message = err instanceof Error ? err.message : 'Upstream request failed.';
      return res.status(502).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(hmrDisabled
          ? { hmr: false, ws: false as const, watch: null }
          : { hmr: { server: httpServer } }),
      },
      appType: 'spa',
    });
    if (hmrDisabled) {
      app.get('/@vite/client', async (req, res, next) => {
        try {
          const transformed = await vite.transformRequest(req.originalUrl);
          if (!transformed) return next();
          const patched = transformed.code
            .replace('transport.connect(createHMRHandler(handleMessage));', '/* HMR disabled */')
            .replace('setupForwardConsoleHandler(transport, forwardConsole);', '/* HMR disabled */')
            .replace('else throw new SendBeforeConnectError("send was called before connect");', 'else return;')
            .replace('else throw new SendBeforeConnectError("invoke was called before connect");', 'else return;');
          res.status(200).setHeader('Content-Type', 'text/javascript; charset=utf-8');
          return res.send(patched);
        } catch (err) {
          return next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        return res.sendFile(indexFile);
      }
      return res.status(404).send('App build not found.');
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ArevirVan Ai App listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
