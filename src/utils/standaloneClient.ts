import { Capacitor, CapacitorHttp, type HttpResponse } from '@capacitor/core';
import type {
  EntertainmentAnimeItem,
  EntertainmentCategory,
  EntertainmentFeedPayload,
  EntertainmentGameItem,
  EntertainmentIntelItem,
  EntertainmentMovieItem,
  EntertainmentMusicTrack,
  EntertainmentSeriesItem,
  ExcelMeta,
  InternetImageResult,
  LinkPreviewMeta,
  WebSearchResult,
} from '../types/chat';

export function isStandaloneNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 15; 2311DRK48G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_USER_AGENT,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,text/plain;q=0.8,*/*;q=0.7',
  'Accept-Language': 'en-US,en;q=0.9',
};

function normalizeHeaderLookup(headers: Record<string, string> | undefined, target: string): string {
  if (!headers) return '';
  const low = target.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === low && typeof v === 'string') return v;
  }
  return '';
}

function httpResponseToWebResponse(res: HttpResponse, fallbackUrl: string): Response {
  const headers = new Headers();
  for (const [k, v] of Object.entries(res.headers || {})) {
    if (typeof v === 'string' && v.length > 0) {
      try {
        headers.set(k, v);
      } catch {
        // ignore invalid header names
      }
    }
  }
  let bodyText = '';
  if (typeof res.data === 'string') {
    bodyText = res.data;
  } else if (res.data !== undefined && res.data !== null) {
    try {
      bodyText = JSON.stringify(res.data);
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json; charset=utf-8');
      }
    } catch {
      bodyText = String(res.data);
    }
  }
  const status = typeof res.status === 'number' && res.status >= 100 && res.status <= 599 ? res.status : 502;
  const webRes = new Response(bodyText, { status, headers });
  if (res.url || fallbackUrl) {
    try {
      Object.defineProperty(webRes, 'url', { value: res.url || fallbackUrl });
    } catch {
      // ignore readonly property issues
    }
  }
  return webRes;
}

export async function nativeRequestToResponse(options: {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<Response> {
  const { url, method = 'GET', headers = {}, body, timeoutMs = 20000, signal } = options;
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (isStandaloneNative()) {
    const reqPromise = CapacitorHttp.request({
      url,
      method,
      headers,
      data: method === 'POST' ? body : undefined,
      connectTimeout: Math.min(timeoutMs, 15000),
      readTimeout: timeoutMs,
      responseType: 'text',
    });

    if (!signal) {
      const nativeRes = await reqPromise;
      return httpResponseToWebResponse(nativeRes, url);
    }

    const abortPromise = new Promise<never>((_resolve, reject) => {
      const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });

    const nativeRes = await Promise.race([reqPromise, abortPromise]);
    return httpResponseToWebResponse(nativeRes, url);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const safeHeaders = { ...headers };
    // Browser fetch forbids setting User-Agent manually
    delete safeHeaders['User-Agent'];
    delete safeHeaders['user-agent'];

    return await fetch(url, {
      method,
      headers: safeHeaders,
      body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body ?? {})) : undefined,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function standaloneChatFetch(options: {
  targetUrl: string;
  method?: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: unknown;
  stream?: boolean;
  signal?: AbortSignal;
}): Promise<Response> {
  const { targetUrl, method = 'POST', headers, body, stream = false, signal } = options;

  // On native Android APK:
  // 1) For streaming chat, try WebView fetch() first so SSE chunks stream smoothly at 60fps.
  //    If the target endpoint blocks WebView CORS, transparently fall back to CapacitorHttp (no CORS!).
  // 2) For non-streaming requests (/models, etc.), use CapacitorHttp directly to avoid CORS failures.
  if (isStandaloneNative()) {
    if (stream && method === 'POST') {
      try {
        const directHeaders = { ...headers };
        delete directHeaders['User-Agent'];
        delete directHeaders['user-agent'];
        const directRes = await fetch(targetUrl, {
          method: 'POST',
          headers: directHeaders,
          body: JSON.stringify(body ?? {}),
          signal,
        });
        return directRes;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw err;
        }
        // Fallback to native Android HTTP layer (bypasses CORS completely)
        return nativeRequestToResponse({
          url: targetUrl,
          method: 'POST',
          headers,
          body,
          timeoutMs: 90000,
          signal,
        });
      }
    }

    return nativeRequestToResponse({
      url: targetUrl,
      method,
      headers,
      body,
      timeoutMs: 60000,
      signal,
    });
  }

  return fetch(targetUrl, {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    signal,
  });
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

function extractReadableHtmlTextDom(html: string): {
  text: string;
  title: string;
  description: string;
  siteName: string;
  images: Array<{ url: string; alt: string }>;
  links: Array<{ text: string; url: string }>;
} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const ogTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || '';
  const docTitle = doc.querySelector('title')?.textContent?.trim() || '';
  const title = ogTitle || docTitle;
  const description =
    doc.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() ||
    doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ||
    '';
  const siteName =
    doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content')?.trim() || '';

  const images: Array<{ url: string; alt: string }> = [];
  const seenImg = new Set<string>();
  const addImg = (src: string | null | undefined, alt: string) => {
    if (!src || images.length >= 6) return;
    if (src.startsWith('data:') || /icon|logo|avatar|sprite|pixel/i.test(src)) return;
    if (!seenImg.has(src)) {
      seenImg.add(src);
      images.push({ url: src, alt: alt || title });
    }
  };
  addImg(doc.querySelector('meta[property="og:image"]')?.getAttribute('content'), title);
  addImg(doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content'), title);
  doc.querySelectorAll('img').forEach((el) => {
    addImg(el.getAttribute('src') || el.getAttribute('data-src'), (el.getAttribute('alt') || '').trim());
  });

  const links: Array<{ text: string; url: string }> = [];
  const seenLinks = new Set<string>();
  doc.querySelectorAll('a[href]').forEach((el) => {
    if (links.length >= 12) return;
    const href = el.getAttribute('href') || '';
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) return;
    if (txt.length < 3 || txt.length > 100) return;
    if (!seenLinks.has(href)) {
      seenLinks.add(href);
      links.push({ text: txt, url: href });
    }
  });

  doc.querySelectorAll('script, style, noscript, svg, iframe, nav, footer, header, aside').forEach((n) => n.remove());
  doc.querySelectorAll('p, div, li, br, h1, h2, h3, h4, h5, td, th, tr').forEach((el) => {
    el.appendChild(doc.createTextNode('\n'));
  });
  const mainEl = doc.querySelector('main, article, [role="main"]');
  const mainTxt = mainEl?.textContent?.trim() || '';
  const bodyTxt = doc.body?.textContent || '';
  const source = mainTxt.length > 180 ? mainTxt : bodyTxt;
  const text = source
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text, title, description, siteName, images, links };
}

function absolutizeLinksAndImages(
  baseUrl: string,
  images: Array<{ url: string; alt: string }>,
  links: Array<{ text: string; url: string }>
) {
  const absImages: Array<{ url: string; alt: string }> = [];
  const seenImg = new Set<string>();
  for (const img of images) {
    try {
      const abs = new URL(img.url, baseUrl).toString();
      if ((abs.startsWith('http://') || abs.startsWith('https://')) && !seenImg.has(abs)) {
        seenImg.add(abs);
        absImages.push({ url: abs, alt: img.alt });
      }
    } catch {
      // ignore
    }
  }

  const absLinks: Array<{ text: string; url: string }> = [];
  const seenLinks = new Set<string>([baseUrl]);
  for (const lnk of links) {
    try {
      const abs = new URL(lnk.url, baseUrl).toString();
      if ((abs.startsWith('http://') || abs.startsWith('https://')) && !seenLinks.has(abs)) {
        seenLinks.add(abs);
        absLinks.push({ text: lnk.text, url: abs });
      }
    } catch {
      // ignore
    }
  }
  return { images: absImages, links: absLinks };
}

async function fetchViaJinaReaderClient(
  targetUrl: string,
  timeoutMs = 11000
): Promise<{
  title: string;
  markdown: string;
  links: Array<{ text: string; url: string }>;
} | null> {
  try {
    const readerUrl = `https://r.jina.ai/${targetUrl}`;
    const res = await nativeRequestToResponse({
      url: readerUrl,
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/plain, text/markdown;q=0.9, */*;q=0.8',
      },
      timeoutMs,
    });
    if (!res.ok) return null;
    const raw = (await res.text()).slice(0, 1024 * 1024).trim();
    if (!raw || raw.startsWith('{"data":null') || /AbuseAlleviationError/i.test(raw)) {
      return null;
    }

    const titleMatch = raw.match(/^Title:\s*(.+)$/m);
    const hostname = (() => {
      try {
        return new URL(targetUrl).hostname;
      } catch {
        return targetUrl;
      }
    })();
    const title = titleMatch ? titleMatch[1].trim() : hostname;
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
      if (!label || seen.has(href) || href === targetUrl) continue;
      seen.add(href);
      links.push({ text: label, url: href });
    }

    return { title, markdown, links };
  } catch {
    return null;
  }
}

async function searchDdgHitsClient(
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

  if (isStandaloneNative()) {
    try {
      const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(ddgQuery)}`;
      const upstream = await nativeRequestToResponse({
        url: ddgUrl,
        method: 'GET',
        headers: DEFAULT_HEADERS,
        timeoutMs: 5500,
      });
      if (upstream.ok && upstream.status !== 202) {
        const html = await upstream.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        doc.querySelectorAll('.result').forEach((el) => {
          const linkEl = el.querySelector('a.result__a');
          const title = (linkEl?.textContent || '').trim();
          const href = linkEl?.getAttribute('href') || '';
          const snippet = (el.querySelector('.result__snippet')?.textContent || '').trim();
          pushHit(title, href, snippet);
        });
      }
    } catch {
      // fallback to Jina below
    }
  }

  if (hits.length < Math.min(2, maxItems)) {
    try {
      const ddgReaderUrl = `https://r.jina.ai/https://html.duckduckgo.com/html/?q=${encodeURIComponent(ddgQuery)}`;
      const jRes = await nativeRequestToResponse({
        url: ddgReaderUrl,
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/plain, text/markdown;q=0.9',
        },
        timeoutMs: 11000,
      });
      if (jRes.ok) {
        const md = (await jRes.text()).slice(0, 512 * 1024);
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

export async function standaloneInspectLink(rawInput: string): Promise<LinkPreviewMeta> {
  const normalized = /^www\./i.test(rawInput.trim()) ? `https://${rawInput.trim()}` : rawInput.trim();
  const parsedInitial = new URL(normalized);
  let finalUrl = parsedInitial.toString();

  if (isStandaloneNative()) {
    let response: Response | null = null;
    try {
      response = await nativeRequestToResponse({
        url: finalUrl,
        method: 'GET',
        headers: DEFAULT_HEADERS,
        timeoutMs: 10000,
      });
      if (response.url) finalUrl = response.url;
    } catch {
      response = null;
    }

    if (response && response.ok) {
      const contentType = normalizeHeaderLookup(
        Object.fromEntries(response.headers.entries()),
        'content-type'
      ) || 'text/plain';

      if (contentType.toLowerCase().startsWith('image/') && !contentType.includes('svg')) {
        try {
          const imgData = await standaloneFetchImageData(finalUrl);
          const parsedImg = new URL(finalUrl);
          return {
            url: normalized,
            finalUrl,
            title: parsedImg.pathname.split('/').pop() || parsedImg.hostname,
            description: `Direct image from ${parsedImg.hostname}`,
            siteName: parsedImg.hostname,
            contentType: imgData.mimeType,
            excerpt: '',
            charCount: imgData.sizeBytes,
            isDirectImage: true,
            imageDataUrl: imgData.dataUrl,
            imageMimeType: imgData.mimeType,
            images: [{ url: finalUrl, alt: parsedImg.pathname.split('/').pop() || 'Image' }],
          };
        } catch {
          // continue fallback
        }
      }

      const rawText = (await response.text()).slice(0, 1500000);
      const parsedFinal = new URL(finalUrl);

      if (contentType.includes('application/json')) {
        let formatted = rawText;
        try {
          formatted = JSON.stringify(JSON.parse(rawText), null, 2);
        } catch {
          // keep raw
        }
        return {
          url: normalized,
          finalUrl,
          title: `JSON Resource (${parsedFinal.hostname})`,
          description: `JSON payload from ${parsedFinal.pathname || '/'}`,
          siteName: parsedFinal.hostname,
          contentType,
          excerpt: formatted.slice(0, 14000),
          charCount: formatted.length,
          images: [],
        };
      }

      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        const parsed = extractReadableHtmlTextDom(rawText);
        const abs = absolutizeLinksAndImages(finalUrl, parsed.images, parsed.links);
        let cleanedText = parsed.text;
        let finalTitle = parsed.title || parsedFinal.hostname;
        let finalLinks = abs.links;

        const looksBlocked =
          cleanedText.length < 220 ||
          /enable javascript|checking your browser|just a moment\.\.\.|access denied/i.test(cleanedText.slice(0, 400));

        if (looksBlocked) {
          const jina = await fetchViaJinaReaderClient(finalUrl);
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

        return {
          url: normalized,
          finalUrl,
          title: finalTitle,
          description: parsed.description,
          siteName: parsed.siteName || parsedFinal.hostname,
          contentType,
          excerpt: cleanedText.slice(0, 14000),
          charCount: cleanedText.length,
          images: abs.images,
          links: finalLinks,
        };
      }

      return {
        url: normalized,
        finalUrl,
        title: parsedFinal.pathname.split('/').pop() || parsedFinal.hostname,
        description: `Plain text content from ${parsedFinal.hostname}`,
        siteName: parsedFinal.hostname,
        contentType,
        excerpt: rawText.trim().slice(0, 14000),
        charCount: rawText.length,
        images: [],
        links: [],
      };
    }
  }

  // Fallback (works on both native Android and browser without server): Jina Reader
  const jina = await fetchViaJinaReaderClient(finalUrl);
  if (jina) {
    return {
      url: normalized,
      finalUrl,
      title: jina.title || parsedInitial.hostname,
      description: jina.markdown.slice(0, 220).replace(/\s+/g, ' '),
      siteName: parsedInitial.hostname,
      contentType: 'text/markdown',
      excerpt: jina.markdown.slice(0, 14000),
      charCount: jina.markdown.length,
      images: [],
      links: jina.links,
    };
  }

  return {
    url: normalized,
    finalUrl,
    title: normalized,
    description: '',
    siteName: parsedInitial.hostname,
    contentType: 'unknown',
    excerpt: '',
    charCount: 0,
    images: [],
    error: 'Could not reach this website from the device.',
  };
}

export async function standaloneWebSearch(query: string): Promise<WebSearchResult[]> {
  const results: WebSearchResult[] = [];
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

  // 1. DuckDuckGo (native direct HTML + Jina Reader fallback)
  const ddgHits = await searchDdgHitsClient(query, 6);
  for (const h of ddgHits) pushHit(h.title, h.url, h.snippet);

  // 2. Google News RSS on native Android (bypasses CORS natively)
  const wantsNews = /\b(news|latest|today|update|price|release|2025|2026|current|recent|now)\b/i.test(query);
  if (isStandaloneNative() && (results.length < 4 || (wantsNews && results.length < 6))) {
    try {
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
      const rssRes = await nativeRequestToResponse({
        url: rssUrl,
        method: 'GET',
        headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'application/rss+xml, text/xml' },
        timeoutMs: 6500,
      });
      if (rssRes.ok) {
        const xml = (await rssRes.text()).slice(0, 300 * 1024);
        const xmlDoc = new DOMParser().parseFromString(xml, 'text/xml');
        xmlDoc.querySelectorAll('item').forEach((el) => {
          if (results.length >= 6) return;
          const title = (el.querySelector('title')?.textContent || '').trim();
          const link = (el.querySelector('link')?.textContent || '').trim();
          const pubDate = (el.querySelector('pubDate')?.textContent || '').trim();
          const sourceName = (el.querySelector('source')?.textContent || '').trim();
          const snippet = [sourceName, pubDate ? pubDate.slice(0, 16) : ''].filter(Boolean).join(' · ');
          pushHit(title, link, snippet || title);
        });
      }
    } catch {
      // ignore
    }
  }

  // 3. Wikipedia API (CORS-friendly everywhere) if still empty
  if (results.length === 0) {
    try {
      const wikiEndpoint = new URL('https://en.wikipedia.org/w/api.php');
      wikiEndpoint.searchParams.set('action', 'query');
      wikiEndpoint.searchParams.set('list', 'search');
      wikiEndpoint.searchParams.set('srsearch', query);
      wikiEndpoint.searchParams.set('srlimit', '5');
      wikiEndpoint.searchParams.set('format', 'json');
      wikiEndpoint.searchParams.set('origin', '*');
      const wikiRes = await nativeRequestToResponse({
        url: wikiEndpoint.toString(),
        method: 'GET',
        headers: { 'User-Agent': BROWSER_USER_AGENT },
        timeoutMs: 7000,
      });
      if (wikiRes.ok) {
        const wikiJson = (await wikiRes.json()) as {
          query?: { search?: Array<{ title: string; snippet: string; pageid: number }> };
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

  // 4. Deep-read top 3 pages directly from the phone
  const readableTargets = results
    .filter((r) => !/news\.google\.com|youtube\.com|youtu\.be/i.test(r.source))
    .slice(0, 3);

  await Promise.all(
    readableTargets.map(async (hit) => {
      try {
        if (isStandaloneNative()) {
          const res = await nativeRequestToResponse({
            url: hit.url,
            method: 'GET',
            headers: DEFAULT_HEADERS,
            timeoutMs: 5000,
          });
          if (res.ok) {
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/html') || ct.includes('text/plain') || ct.includes('application/json')) {
              const raw = (await res.text()).slice(0, 350 * 1024);
              const cleaned = ct.includes('text/html') ? extractReadableHtmlTextDom(raw).text : raw.trim();
              if (
                cleaned.length >= 160 &&
                !/enable javascript|checking your browser|access denied/i.test(cleaned.slice(0, 300))
              ) {
                hit.pageExcerpt = cleaned.slice(0, 1600).replace(/\n{2,}/g, ' | ');
                return;
              }
            }
          }
        }
        const jina = await fetchViaJinaReaderClient(hit.url, 6500);
        if (jina && jina.markdown.length >= 160) {
          hit.pageExcerpt = jina.markdown.slice(0, 1600).replace(/\n{2,}/g, ' | ');
        }
      } catch {
        // non-fatal
      }
    })
  );

  return results;
}

export async function standaloneSearchImages(query: string): Promise<InternetImageResult[]> {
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

  const upstream = await nativeRequestToResponse({
    url: endpoint.toString(),
    method: 'GET',
    headers: { Accept: 'application/json' },
    timeoutMs: 10000,
  });
  if (!upstream.ok) {
    throw new Error(`Image search returned HTTP ${upstream.status}`);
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
          }>;
        }
      >;
    };
  };

  const pages = Object.values(data?.query?.pages || {});
  return pages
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
    .filter((item): item is InternetImageResult => item !== null);
}

export async function standaloneFetchImageData(url: string): Promise<{
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
}> {
  if (isStandaloneNative()) {
    const res = await CapacitorHttp.get({
      url,
      headers: { 'User-Agent': BROWSER_USER_AGENT },
      responseType: 'blob',
      connectTimeout: 10000,
      readTimeout: 15000,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Image fetch returned HTTP ${res.status}`);
    }
    const contentType = (normalizeHeaderLookup(res.headers, 'content-type') || 'image/jpeg')
      .split(';')[0]
      .trim();
    const mimeType = contentType.startsWith('image/') ? contentType : 'image/jpeg';
    const b64 = typeof res.data === 'string' ? res.data.replace(/^data:[^;]+;base64,/, '') : '';
    if (!b64) {
      throw new Error('Could not decode image bytes on device.');
    }
    return {
      dataUrl: `data:${mimeType};base64,${b64}`,
      mimeType,
      sizeBytes: Math.round((b64.length * 3) / 4),
    };
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Image fetch returned HTTP ${res.status}`);
  const blob = await res.blob();
  if (blob.size > 6 * 1024 * 1024) {
    throw new Error('Image exceeds 6 MB limit.');
  }
  const mimeType = blob.type || 'image/jpeg';
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to encode image.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(blob);
  });
  return { dataUrl, mimeType, sizeBytes: blob.size };
}

function base64ToUint8Array(base64Data: string): Uint8Array {
  const stripped = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const bin = atob(stripped);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function standaloneExtractPdf(base64Data: string): Promise<{
  text: string;
  totalPages: number;
  charCount: number;
}> {
  const bytes = base64ToUint8Array(base64Data);
  if (bytes.byteLength > 15 * 1024 * 1024) {
    throw new Error('PDF exceeds 15 MB limit.');
  }
  const { extractText } = await import('unpdf');
  const { text, totalPages } = await extractText(bytes, { mergePages: true });
  const cleaned = String(text || '').trim();
  return {
    text: cleaned,
    totalPages: totalPages || 1,
    charCount: cleaned.length,
  };
}

export async function standaloneExtractExcel(
  base64Data: string,
  fileName: string
): Promise<ExcelMeta & { text: string; charCount: number }> {
  const bytes = base64ToUint8Array(base64Data);
  if (bytes.byteLength > 15 * 1024 * 1024) {
    throw new Error('Spreadsheet exceeds 15 MB limit.');
  }
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(bytes, {
    type: 'array',
    cellDates: true,
    cellFormula: true,
    sheetRows: 8000,
  });

  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    throw new Error('No sheets found in this spreadsheet.');
  }

  const sheetsMeta: ExcelMeta['sheets'] = [];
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
          } else if (
            /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(str) ||
            (!Number.isNaN(Date.parse(str)) && str.length >= 6 && /\d/.test(str))
          ) {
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

      return { name: colName, type, nonEmpty, sample: sample || undefined, stats };
    });

    sheetsMeta.push({ name: sheetName, rows: rowCount, cols: maxCols, headers, columnProfiles });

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

  return {
    fileName,
    sheetCount: sheetNames.length,
    totalRows,
    sheets: sheetsMeta,
    text: fullText,
    charCount: fullText.length,
  };
}

function extractCandidateBaseUrlsFromText(text: string): string[] {
  const matches =
    text.match(
      /https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/[a-z0-9._-]+)*(?:\/(?:v1beta|v\d+(?:\.\d+)?|openai|inference\/v\d+|compatibility\/v\d+|compatible-mode\/v\d+|api\/paas\/v\d+)(?:\/openai)?)(?=\b|\/|[^a-zA-Z]|$)/gi
    ) || [];
  const ignoredHosts =
    /(?:^|\.)(?:github\.com|raw\.githubusercontent\.com|gist\.github\.com|gitlab\.com|youtube\.com|youtu\.be|twitter\.com|x\.com|reddit\.com|redd\.it|medium\.com|linkedin\.com|facebook\.com|t\.me|discord\.gg|discord\.com|shields\.io|img\.shields\.io|badgen\.net|w3\.org|schema\.org|example\.com|example\.org|yourdomain\.com|localhost|fonts\.googleapis\.com|npmjs\.com|pypi\.org|wikipedia\.org|duckduckgo\.com|docs\.expo\.dev|openai\.com|anthropic\.com|ycombinator\.com|buymeacoffee\.com|ko-fi\.com|patreon\.com|stripe\.com|r\.jina\.ai|pastebin\.com|paste\.ee|rentry\.co|bit\.ly|tinyurl\.com|t\.co|cutt\.ly|is\.gd|rb\.gy|shorturl\.at|adf\.ly|linkvertise\.com)$/i;
  const suspiciousTlds = /\.(?:bond|click|loan|win|gq|tk|cf|ml|buzz|top|icu)$/i;
  const found = new Set<string>();
  for (const m of matches) {
    try {
      const cleaned = m
        .replace(/[),.;:'"`\]>]+$/, '')
        .replace(/(\/(?:v1beta|v\d+|openai))[A-Z][a-zA-Z0-9.-]*$/, '$1')
        .replace(/\/+$/, '');
      const u = new URL(cleaned);
      if (ignoredHosts.test(u.hostname)) continue;
      if (suspiciousTlds.test(u.hostname)) continue;
      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(u.hostname)) continue;
      if (/^your[-_.]|placeholder|demo|test[-_.]?api|fake/i.test(u.hostname)) continue;
      found.add(cleaned);
    } catch {
      // ignore
    }
    if (found.size >= 15) break;
  }
  return Array.from(found);
}

const OFFICIAL_TRUSTED_HOSTS = [
  'generativelanguage.googleapis.com',
  'aistudio.google.com',
  'ai.google.dev',
  'api.groq.com',
  'console.groq.com',
  'openrouter.ai',
  'models.github.ai',
  'github.com',
  'integrate.api.nvidia.com',
  'build.nvidia.com',
  'api.cerebras.ai',
  'cloud.cerebras.ai',
  'api.sambanova.ai',
  'cloud.sambanova.ai',
  'api.mistral.ai',
  'console.mistral.ai',
  'api.cohere.ai',
  'cohere.com',
  'router.huggingface.co',
  'huggingface.co',
  'api.together.xyz',
  'together.ai',
  'api.fireworks.ai',
  'fireworks.ai',
  'api.deepinfra.com',
  'deepinfra.com',
  'api.novita.ai',
  'novita.ai',
  'api.hyperbolic.xyz',
  'app.hyperbolic.xyz',
  'api.studio.nebius.com',
  'studio.nebius.com',
  'api.cloudflare.com',
  'developers.cloudflare.com',
  'api.regolo.ai',
  'regolo.ai',
  'api.siliconflow.com',
  'cloud.siliconflow.com',
  'api.siliconflow.cn',
  'cloud.siliconflow.cn',
  'api-inference.modelscope.cn',
  'modelscope.cn',
  'dashscope-intl.aliyuncs.com',
  'alibabacloud.com',
  'open.bigmodel.cn',
  'api.z.ai',
  'z.ai',
  'ark.cn-beijing.volces.com',
  'volcengine.com',
  'api.deepseek.com',
  'platform.deepseek.com',
  'api.moonshot.ai',
  'platform.moonshot.ai',
  'api.stepfun.com',
  'platform.stepfun.com',
  'api.minimaxi.com',
  'minimaxi.com',
  'qianfan.baidubce.com',
  'cloud.baidu.com',
  'api.hunyuan.cloud.tencent.com',
  'cloud.tencent.com',
  'mkp-api.fptcloud.com',
  'marketplace.fptcloud.com',
  'llm.api.cloud.yandex.net',
  'yandex.cloud',
  'developers.sber.ru',
  'gigachat.devices.sberbank.ru',
  'api.vsegpt.ru',
  'vsegpt.ru',
  'api.proxyapi.ru',
  'proxyapi.ru',
  'api.aitunnel.ru',
  'aitunnel.ru',
  'pollinations.ai',
  'enter.pollinations.ai',
  'llm.chutes.ai',
  'chutes.ai',
];

const REPUTABLE_COMMUNITY_HOSTS = [
  'news.ycombinator.com',
  'reddit.com',
  'linux.do',
  'v2ex.com',
  'habr.com',
  'vc.ru',
  'gitee.com',
  'zhihu.com',
  'juejin.cn',
  'csdn.net',
];

function isSuspiciousOrScamHit(title: string, url: string, snippet: string): boolean {
  const hay = `${title}\n${snippet}\n${url}`.toLowerCase();
  let hostname = '';
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return true;
  }

  const blockedDomains =
    /(?:^|\.)(?:bit\.ly|tinyurl\.com|t\.co|cutt\.ly|is\.gd|rb\.gy|shorturl\.at|ow\.ly|adf\.ly|linkvertise\.com|loot-link\.com|work\.ink|pastebin\.com|paste\.ee|rentry\.co|ghostbin\.|controlc\.com|couponfollow\.com|retailmenot\.com|groupon\.com|dealsplus\.com|simplycodes\.com|wert\.codes|apinex\.bond|notrack\.ai|vectorengine\.ai|voidai\.app|electronhub\.ai|megallm\.io|dahl\.global)$/i;
  if (blockedDomains.test(hostname)) return true;

  if (/\.(?:bond|click|loan|win|gq|tk|cf|ml|buzz|work|xyz)$/i.test(hostname) && !hostname.endsWith('hyperbolic.xyz')) {
    return true;
  }

  const scamPatterns = [
    /\b(?:cracked|keygen|key\s*generator|api\s*key\s*generator|leaked\s*(?:openai|api)?\s*keys?|stolen\s*keys?|shared\s*(?:sk-|api)\s*keys?|unlimited\s*free\s*gpt-?4|hacked\s*api|bypass\s*payment|carding|bin\s*method|cc\s*checker|mod\s*apk|apk\s*mod|warez|nullled|nulled)\b/i,
    /\b(?:airdrop|connect\s*wallet|claim\s*tokens|seed\s*phrase|wallet\s*drainer|forex\s*signal|casino|betting|slot\s*machine|viagra|cialis|porn|onlyfans)\b/i,
    /\b(?:wifi\s+voucher|alibaba\.com\/question\/wifi|roblox|robux|vbucks|v-bucks|free\s*nitro\s*generator|steam\s*key\s*generator|gift\s*card\s*generator)\b/i,
    /sk-(?:proj-)?[a-zA-Z0-9]{20,}/,
    /(?:破解|盗版|白嫖账号|卖号|发卡网|卡密|黑号|接码|跑分|菠菜)/,
    /(?:взлом|кряк|слив\s*ключ|бесплатн\w*\s*аккаунт\w*\s*chatgpt\s*плюс|купить\s*аккаунт|пробив|казино)/i,
  ];
  return scamPatterns.some((re) => re.test(hay));
}

function classifySourceTrust(
  url: string,
  detectedBaseUrls: string[],
  stars?: number
): { trustLevel: 'verified-official' | 'trusted-community' | 'review-carefully'; trustNote: string } {
  let hostname = '';
  try {
    hostname = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return { trustLevel: 'review-carefully', trustNote: 'Verify URL before entering any personal info.' };
  }

  const allUrlsToCheck = [hostname];
  for (const b of detectedBaseUrls) {
    try {
      allUrlsToCheck.push(new URL(b).hostname.toLowerCase().replace(/^www\./, ''));
    } catch {
      // ignore
    }
  }

  const matchesOfficial = allUrlsToCheck.some((h) =>
    OFFICIAL_TRUSTED_HOSTS.some((off) => h === off || h.endsWith(`.${off}`))
  );

  if (matchesOfficial && hostname !== 'github.com') {
    return {
      trustLevel: 'verified-official',
      trustNote: 'Official provider domain or official documentation.',
    };
  }

  if (hostname === 'github.com' || hostname === 'gitee.com') {
    if ((stars || 0) >= 25 || detectedBaseUrls.some((b) => OFFICIAL_TRUSTED_HOSTS.some((off) => b.includes(off)))) {
      return {
        trustLevel: 'trusted-community',
        trustNote: stars
          ? `Open-source directory (${stars.toLocaleString()} stars) with official endpoints.`
          : 'Open-source community repository.',
      };
    }
    return {
      trustLevel: 'review-carefully',
      trustNote: 'Community GitHub repo — inspect README & test endpoint before use.',
    };
  }

  if (REPUTABLE_COMMUNITY_HOSTS.some((c) => hostname === c || hostname.endsWith(`.${c}`))) {
    return {
      trustLevel: 'trusted-community',
      trustNote: `Developer community (${hostname}) — verify endpoint & never share personal keys.`,
    };
  }

  if (matchesOfficial) {
    return {
      trustLevel: 'verified-official',
      trustNote: 'References verified official API host.',
    };
  }

  return {
    trustLevel: 'review-carefully',
    trustNote: 'Third-party community post — run Live Test & only use dedicated trial keys.',
  };
}

const PROMO_NOISE_TOKENS = new Set([
  'HTTP', 'HTTPS', 'HTML', 'JSON', 'UTF8', 'UTF-8', 'NONE', 'NULL', 'TRUE', 'FALSE',
  'CODE', 'PROMO', 'VOUCHER', 'COUPON', 'REDEEM', 'CREDIT', 'CREDITS', 'BONUS', 'TRIAL',
  'FREE', 'OPEN', 'OPENAI', 'API', 'APIS', 'MODEL', 'MODELS', 'TOKEN', 'TOKENS', 'LINK',
  'HERE', 'CLICK', 'MORE', 'TEXT', 'CHAT', 'DISCORD', 'TELEGRAM', 'TWITTER', 'REDDIT',
  'GITHUB', 'README', 'BASE', 'BASE_URL', 'YOUR', 'THIS', 'THAT', 'WITH', 'FROM', 'ONLY',
  'ENTER', 'APPLY', 'ACTIVE', 'EXPIRED', 'VALID', 'TODAY', 'WORKING', 'OFFER', 'OFFERS',
  'DEAL', 'DEALS', 'SAVE', 'DISCOUNT', 'EXHAUSTED', 'DEPRECATED', 'OPENROUTER', 'DEEPSEEK',
  'SILICONFLOW', 'ANTHROPIC', 'GEMINI', 'CLAUDE', '2024', '2025', '2026',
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
    if (h === 'x.com' || h.endsWith('.x.com') || h === 'twitter.com' || h.endsWith('.twitter.com')) return 'X';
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
    if (/(?:_DIR|_HOME|_PATH|_URL|_URI|_KEY|_TOKEN|_SECRET|_PORT|_HOST|_ENV|_CONFIG)$/i.test(clean)) return;
    if (/^[a-z]+$/.test(clean) || /^[A-Z][a-z]+$/.test(clean)) return;
    const hasDigit = /\d/.test(clean);
    const hasSep = /[-_]/.test(clean);
    const isAllCaps = /^[A-Z0-9_-]{4,28}$/.test(clean) && /[A-Z]{2,}/.test(clean);
    if (!hasDigit && !hasSep && !(strictDelimiter && isAllCaps)) return;
    codes.add(clean);
  };

  const labeledRe =
    /(?:promo(?:\s*code)?|voucher(?:\s*code)?|coupon(?:\s*code)?|redeem(?:\s*code)?|gift(?:\s*code)?|referral(?:\s*code)?|invite(?:\s*code)?|bonus(?:\s*code)?|credit(?:\s*code)?|优惠码|兑换码|邀请码|代金券|福利码|口令|промокод|ваучер|купон|код)\s*(?:[:：#=\-]\s*["'`]?|["'`])([A-Za-z0-9][A-Za-z0-9_-]{3,27})["'`]?/gi;
  let m: RegExpExecArray | null;
  while ((m = labeledRe.exec(text)) !== null && codes.size < 8) addCode(m[1], true);

  const verbRe =
    /(?:use|enter|apply|redeem|try|введите|используйте)\s+(?:the\s+)?(?:promo|voucher|coupon|invite|referral|промокод|ваучер|код)(?:\s*code)?\s*(?:[:：]\s*["'`]?|["'`])([A-Za-z0-9][A-Za-z0-9_-]{3,27})["'`]?/gi;
  while ((m = verbRe.exec(text)) !== null && codes.size < 8) addCode(m[1], true);

  if (/(?:promo|voucher|coupon|redeem|credits|bonus|优惠码|兑换码|邀请码|промокод|ваучер)/i.test(text)) {
    const backtickRe = /`([A-Z0-9][A-Z0-9_-]{3,24})`/g;
    while ((m = backtickRe.exec(text)) !== null && codes.size < 8) addCode(m[1], true);
  }

  const redeemUrls = new Set<string>();
  const urlMatches = text.match(/https?:\/\/[^\s<>"{}|\\^`[\])]+/gi) || [];
  for (const rawU of urlMatches) {
    const cleanU = rawU.replace(/[),.;:'"]+$/, '');
    if (/(?:invite|promo|voucher|redeem|coupon|gift|bonus|credits|signup|register|aff=|ref=|code=|\/i\/|t\.me\/|discord\.gg\/)/i.test(cleanU)) {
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

export async function standaloneDiscoverApis(rawQueryInput: string, scope = 'all') {
  const rawQuery = rawQueryInput.trim().slice(0, 220);
  const query = rawQuery || 'free trial LLM API OpenAI compatible base URL 2026';

  const stop = new Set([
    'and', 'or', 'the', 'for', 'with', 'from', 'that', 'this', 'new',
    'api', 'apis', 'free', 'llm', 'ai', 'base_url', 'endpoint', 'compatible', '2025', '2026',
  ]);
  const topicKeywords = query
    .replace(/\b(?:OR|AND|site:[^\s]+)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !stop.has(w.toLowerCase()))
    .slice(0, 2)
    .join(' ');

  const isChinaOrAsia =
    scope === 'china' ||
    /chin|asia|vietnam|siliconflow|qwen|deepseek|modelscope|fpt|glm|中文|免费/i.test(query);
  const isRussiaOrCis =
    scope === 'russia' ||
    /russia|yandex|gigachat|vsegpt|proxyapi|habr|росси|нейросеть|бесплатн/i.test(query);
  const isImageQuery = /image|flux|gen|picture|photo|draw/i.test(query);
  const isDiscordScope = scope === 'discord' || /discord/i.test(query);
  const isTelegramScope = scope === 'telegram' || /telegram|t\.me/i.test(query);
  const isRedditScope = scope === 'reddit' || /reddit|localllama|sillytavern/i.test(query);

  type DiscoveredItem = {
    title: string;
    url: string;
    snippet: string;
    source: string;
    platform: 'X' | 'Telegram' | 'Discord' | 'Reddit' | 'GitHub' | 'Web';
    language: 'ZH' | 'RU' | 'VI' | 'EN';
    trustLevel: 'verified-official' | 'trusted-community' | 'review-carefully';
    trustNote: string;
    detectedBaseUrls: string[];
    stars?: number;
    updatedAt?: string;
  };
  const items: DiscoveredItem[] = [];
  const seenUrls = new Set<string>();

  const pushDiscoveredItem = (candidate: {
    title: string;
    url: string;
    snippet: string;
    source: string;
    detectedBaseUrls?: string[];
    stars?: number;
    updatedAt?: string;
  }) => {
    if (!candidate.url || seenUrls.has(candidate.url)) return;
    if (isSuspiciousOrScamHit(candidate.title, candidate.url, candidate.snippet)) return;
    seenUrls.add(candidate.url);
    const combined = `${candidate.title}\n${candidate.snippet}`;
    const detectedBaseUrls =
      candidate.detectedBaseUrls && candidate.detectedBaseUrls.length > 0
        ? candidate.detectedBaseUrls
        : extractCandidateBaseUrlsFromText(combined);
    const trust = classifySourceTrust(candidate.url, detectedBaseUrls, candidate.stars);
    items.push({
      title: candidate.title,
      url: candidate.url,
      snippet: candidate.snippet,
      source: candidate.source,
      platform: detectPlatformTag(candidate.url),
      language: detectLanguageTag(combined),
      trustLevel: trust.trustLevel,
      trustNote: trust.trustNote,
      detectedBaseUrls,
      stars: candidate.stars,
      updatedAt: candidate.updatedAt,
    });
  };

  const runDdg = async (ddgQuery: string, maxItems: number) => {
    const hits = await searchDdgHitsClient(ddgQuery, maxItems);
    for (const h of hits) {
      pushDiscoveredItem({ title: h.title, url: h.url, snippet: h.snippet, source: h.source });
    }
  };

  const hnQuery = isChinaOrAsia
    ? 'free Chinese LLM API'
    : isImageQuery
    ? 'free image generation API'
    : 'free LLM API';

  const runHn = async () => {
    try {
      const hnUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(hnQuery)}&tags=story&hitsPerPage=5`;
      const hnRes = await nativeRequestToResponse({ url: hnUrl, method: 'GET', timeoutMs: 7000 });
      if (!hnRes.ok) return;
      const hnJson = (await hnRes.json()) as {
        hits?: Array<{ title?: string; url?: string; objectID?: string; story_text?: string }>;
      };
      for (const hit of hnJson.hits || []) {
        const targetUrl =
          hit.url && hit.url.startsWith('https://')
            ? hit.url
            : hit.objectID
            ? `https://news.ycombinator.com/item?id=${hit.objectID}`
            : '';
        if (!targetUrl) continue;
        let source = 'news.ycombinator.com';
        try {
          source = new URL(targetUrl).hostname;
        } catch {
          // ignore
        }
        const snippet = (hit.story_text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
        pushDiscoveredItem({
          title: hit.title || 'Community Discussion',
          url: targetUrl,
          snippet: snippet || 'Shared on Hacker News developer community.',
          source,
          detectedBaseUrls: extractCandidateBaseUrlsFromText(`${hit.title || ''} ${hit.story_text || ''}`),
        });
      }
    } catch {
      // ignore
    }
  };

  const runReddit = async (redditQuery: string, take: number) => {
    try {
      const rUrl = `https://www.reddit.com/search.json?q=${encodeURIComponent(redditQuery)}&sort=relevance&t=year&limit=${take}`;
      const rRes = await nativeRequestToResponse({
        url: rUrl,
        method: 'GET',
        headers: { 'User-Agent': BROWSER_USER_AGENT },
        timeoutMs: 6500,
      });
      if (!rRes.ok) return;
      const rJson = (await rRes.json()) as {
        data?: {
          children?: Array<{
            data?: { title?: string; selftext?: string; permalink?: string; subreddit_name_prefixed?: string };
          }>;
        };
      };
      for (const child of rJson?.data?.children || []) {
        const d = child.data;
        if (!d?.title || !d.permalink) continue;
        const fullUrl = `https://www.reddit.com${d.permalink}`;
        pushDiscoveredItem({
          title: d.title,
          url: fullUrl,
          snippet: `${d.subreddit_name_prefixed || 'Reddit'} — ${(d.selftext || '').replace(/\s+/g, ' ').slice(0, 250)}`,
          source: 'reddit.com',
          detectedBaseUrls: extractCandidateBaseUrlsFromText(`${d.title}\n${d.selftext || ''}`),
        });
      }
    } catch {
      // ignore
    }
  };

  const searchGitHub = async (ghQ: string, sort: 'stars' | 'updated', take: number) => {
    try {
      const ghUrl = new URL('https://api.github.com/search/repositories');
      ghUrl.searchParams.set('q', ghQ);
      ghUrl.searchParams.set('sort', sort);
      ghUrl.searchParams.set('order', 'desc');
      ghUrl.searchParams.set('per_page', String(take + 3));

      const ghRes = await nativeRequestToResponse({
        url: ghUrl.toString(),
        method: 'GET',
        headers: { Accept: 'application/vnd.github+json' },
        timeoutMs: 8000,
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
      let added = 0;
      for (const repo of ghJson.items || []) {
        if (added >= take) break;
        if (!repo.html_url || seenUrls.has(repo.html_url)) continue;
        if (isSuspiciousOrScamHit(repo.full_name || '', repo.html_url, repo.description || '')) continue;
        added += 1;

        let readmeBaseUrls: string[] = [];
        if (repo.full_name) {
          const branches = Array.from(new Set([repo.default_branch || 'main', 'master']));
          for (const branch of branches) {
            try {
              const rawReadmeUrl = `https://raw.githubusercontent.com/${repo.full_name}/${branch}/README.md`;
              const rRes = await nativeRequestToResponse({ url: rawReadmeUrl, method: 'GET', timeoutMs: 5000 });
              if (rRes.ok) {
                readmeBaseUrls = extractCandidateBaseUrlsFromText((await rRes.text()).slice(0, 90000));
                break;
              }
            } catch {
              // ignore
            }
          }
        }

        pushDiscoveredItem({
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
      // ignore
    }
  };

  const tasks: Array<Promise<void>> = [];
  if (scope === 'china' || (scope === 'all' && isChinaOrAsia)) {
    tasks.push(runDdg(`${topicKeywords ? `${topicKeywords} ` : ''}免费 LLM API 额度 SiliconFlow ModelScope BigModel base_url`, 6));
    tasks.push(runDdg('linux.do v2ex 免费 API 额度 DeepSeek Qwen SiliconFlow', 4));
  } else if (scope === 'russia' || (scope === 'all' && isRussiaOrCis)) {
    tasks.push(runDdg('habr vc.ru бесплатный API нейросеть YandexGPT GigaChat OpenRouter промокод', 5));
    tasks.push(runDdg(`бесплатный LLM API токен OpenAI compatible ${topicKeywords || 'YandexGPT VseGPT'}`, 5));
  } else if (scope === 'discord' || isDiscordScope) {
    tasks.push(runDdg('discord free LLM API trial credits OpenRouter Groq NVIDIA', 5));
    tasks.push(runReddit('discord (free LLM API OR trial credits OR OpenRouter OR base_url)', 6));
    tasks.push(searchGitHub('discord free llm api in:name,description', 'stars', 4));
  } else if (scope === 'telegram' || isTelegramScope) {
    tasks.push(runDdg('t.me OR telegram free LLM API trial OR бесплатный API OR 免费额度', 6));
    tasks.push(runReddit('telegram (free LLM API OR trial OR SiliconFlow OR YandexGPT)', 5));
    tasks.push(searchGitHub('telegram free llm api in:name,description', 'stars', 4));
  } else if (scope === 'all') {
    tasks.push(runDdg(`${topicKeywords ? `${topicKeywords} ` : ''}free LLM API official trial base_url`, 5));
    tasks.push(runDdg('OrcaRouter AgentRouter OpenRouter free AI API router base_url phcorner github', 4));
    tasks.push(runDdg('t.me habr linux.do free AI API trial credits OpenRouter SiliconFlow', 4));
  } else {
    tasks.push(runDdg(`${topicKeywords ? `${topicKeywords} ` : ''}free LLM API base_url`, 6));
  }

  if (scope === 'reddit' || scope === 'all' || isRedditScope || scope === 'china' || scope === 'russia') {
    const rQ =
      scope === 'russia'
        ? '(YandexGPT OR GigaChat OR VseGPT OR Russian) (free API OR OpenAI compatible)'
        : scope === 'china'
        ? '(SiliconFlow OR ModelScope OR BigModel OR Volcengine) (free API OR trial)'
        : `${topicKeywords ? `${topicKeywords} ` : ''}(free API OR trial credits OR base_url) (LLM OR OpenRouter OR DeepSeek OR Groq)`;
    tasks.push(runReddit(rQ, 6));
  }
  if (scope === 'all' || scope === 'global') {
    tasks.push(runHn());
  }
  if (scope === 'github' || scope === 'all' || scope === 'china' || scope === 'russia') {
    const ghStarQuery = isChinaOrAsia
      ? 'free llm api OR chinese llm api OR siliconflow in:name,description'
      : isRussiaOrCis
      ? 'yandexgpt OR gigachat OR vsegpt OR russian llm api in:name,description'
      : isImageQuery
      ? 'free image generation api openai in:name,description'
      : 'free llm api in:name,description';
    const ghFreshQuery = isRussiaOrCis
      ? 'yandexgpt OR gigachat openai base_url in:readme'
      : topicKeywords
      ? `${topicKeywords.split(' ')[0]} free api base_url in:readme`
      : 'free llm api base_url in:readme';
    tasks.push(searchGitHub(ghStarQuery, 'stars', 5));
    tasks.push(searchGitHub(ghFreshQuery, 'updated', 4));
  }

  await Promise.all(tasks);

  if (isStandaloneNative()) {
    const webToInspect = items
      .filter((item) => item.source !== 'github.com' && item.detectedBaseUrls.length === 0)
      .slice(0, 6);
    await Promise.all(
      webToInspect.map(async (item) => {
        try {
          const readTarget = normalizeSocialReadUrl(item.url);
          const pageRes = await nativeRequestToResponse({ url: readTarget, method: 'GET', timeoutMs: 6000 });
          if (!pageRes.ok) return;
          const html = (await pageRes.text()).slice(0, 120000);
          const text = extractReadableHtmlTextDom(html).text || html;
          const foundUrls = extractCandidateBaseUrlsFromText(text);
          if (foundUrls.length > 0) {
            item.detectedBaseUrls = foundUrls;
            const trust = classifySourceTrust(item.url, foundUrls, item.stars);
            item.trustLevel = trust.trustLevel;
            item.trustNote = trust.trustNote;
          }
        } catch {
          // ignore
        }
      })
    );
  }

  const trustWeight = { 'verified-official': 3, 'trusted-community': 2, 'review-carefully': 1 };
  items.sort((a, b) => {
    const trustDiff = trustWeight[b.trustLevel] - trustWeight[a.trustLevel];
    if (trustDiff !== 0 && (a.detectedBaseUrls.length === 0) === (b.detectedBaseUrls.length === 0)) {
      return trustDiff;
    }
    const urlDiff = b.detectedBaseUrls.length - a.detectedBaseUrls.length;
    if (urlDiff !== 0) return urlDiff;
    if (trustDiff !== 0) return trustDiff;
    return (b.stars || 0) - (a.stars || 0);
  });

  return { query, results: items.slice(0, 20) };
}

export async function standaloneTestEndpoint(params: {
  baseUrl: string;
  apiFormat?: 'openai' | 'gemini-native' | 'anthropic';
  apiKey?: string;
  model?: string;
}) {
  const rawBaseUrl = (params.baseUrl || '').trim();
  const apiFormat = params.apiFormat || 'openai';
  const apiKey = (params.apiKey || '').trim();
  const model = (params.model || '').trim();

  if (!rawBaseUrl) {
    return { status: 'failed' as const, reachable: false, authOk: false, summary: 'Base URL is required.' };
  }

  const cleanBase = rawBaseUrl
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/, '')
    .replace(/\/images\/generations$/, '');

  const isGemini =
    apiFormat === 'gemini-native' ||
    (cleanBase.includes('generativelanguage.googleapis.com/v1beta') && !cleanBase.endsWith('/openai'));
  const isAnthropic = apiFormat === 'anthropic' || cleanBase.includes('api.anthropic.com');
  const modelsUrl = isGemini ? `${cleanBase}/models?pageSize=20` : `${cleanBase}/models`;

  const headers: Record<string, string> = { Accept: 'application/json' };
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
  const modelsRes = await nativeRequestToResponse({
    url: modelsUrl,
    method: 'GET',
    headers,
    timeoutMs: 9000,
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
    // non-json
  }

  if (!apiKey) {
    if (modelsRes.ok && parsedModelsJson && (modelsCount > 0 || parsedModelsJson.data || parsedModelsJson.models)) {
      return {
        status: 'working' as const,
        reachable: true,
        authOk: true,
        latencyMs: modelsLatency,
        modelsCount,
        summary: `Online & open (${modelsLatency}ms · ${modelsCount} models listed).`,
      };
    }
    if (modelsRes.status === 401 || modelsRes.status === 403 || modelsRes.status === 429) {
      return {
        status: 'needs-key' as const,
        reachable: true,
        authOk: false,
        latencyMs: modelsLatency,
        summary: `Server online (${modelsLatency}ms) — valid API endpoint, needs your API key.`,
      };
    }
    if (!isGemini && !isAnthropic) {
      try {
        const pStart = Date.now();
        const probeRes = await nativeRequestToResponse({
          url: `${cleanBase}/chat/completions`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: { model: model || 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
          timeoutMs: 8000,
        });
        const pLatency = Date.now() - pStart;
        const pText = await probeRes.text().catch(() => '');
        if (probeRes.status === 401 || probeRes.status === 403 || probeRes.status === 429 || /api[_ ]?key|unauthorized|auth/i.test(pText)) {
          return {
            status: 'needs-key' as const,
            reachable: true,
            authOk: false,
            latencyMs: pLatency,
            summary: `Server online (${pLatency}ms) — valid OpenAI endpoint, needs an API key.`,
          };
        }
        if (probeRes.ok && /choices/i.test(pText)) {
          return {
            status: 'working' as const,
            reachable: true,
            authOk: true,
            latencyMs: pLatency,
            summary: `Open & working without key (${pLatency}ms)!`,
          };
        }
      } catch {
        // ignore
      }
    }
    const isHtml = modelsBodyText.trim().startsWith('<');
    return {
      status: 'failed' as const,
      reachable: modelsRes.status > 0 && !isHtml,
      authOk: false,
      latencyMs: modelsLatency,
      summary: isHtml
        ? `Returned a web page (HTTP ${modelsRes.status}) instead of an API response.`
        : `Endpoint returned HTTP ${modelsRes.status}. Check Base URL path.`,
    };
  }

  if (modelsRes.status === 401 || modelsRes.status === 403) {
    const msg =
      (parsedModelsJson?.error as { message?: string } | undefined)?.message ||
      modelsBodyText.slice(0, 140);
    return {
      status: 'failed' as const,
      reachable: true,
      authOk: false,
      latencyMs: modelsLatency,
      summary: `Key rejected (HTTP ${modelsRes.status}): ${msg || 'Invalid or expired API key.'}`,
    };
  }

  if (!model) {
    if (modelsRes.ok) {
      return {
        status: 'working' as const,
        reachable: true,
        authOk: true,
        latencyMs: modelsLatency,
        modelsCount,
        summary: `Key valid! Connected in ${modelsLatency}ms (${modelsCount} models available).`,
      };
    }
    return {
      status: 'failed' as const,
      reachable: true,
      authOk: false,
      latencyMs: modelsLatency,
      summary: `HTTP ${modelsRes.status}: ${modelsBodyText.slice(0, 140) || 'Endpoint check failed.'}`,
    };
  }

  const testStart = Date.now();
  let pingUrl = '';
  const pingHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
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

  const pingRes = await nativeRequestToResponse({
    url: pingUrl,
    method: 'POST',
    headers: pingHeaders,
    body: pingBody,
    timeoutMs: 12000,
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
    return {
      status: 'failed' as const,
      reachable: true,
      authOk: pingRes.status !== 401 && pingRes.status !== 403,
      latencyMs: pingLatency,
      modelsCount,
      summary: `HTTP ${pingRes.status}: ${errMsg || 'Model test failed.'}`,
    };
  }

  return {
    status: 'working' as const,
    reachable: true,
    authOk: true,
    chatOk: true,
    latencyMs: pingLatency,
    modelsCount,
    replySnippet: 'OK',
    summary: `Working! "${model}" replied in ${pingLatency}ms${modelsCount ? ` (${modelsCount} models detected)` : ''}.`,
  };
}

export async function standaloneDiscoverPromos(params: {
  query: string;
  scope: 'all' | 'x' | 'telegram' | 'discord' | 'reddit' | 'github';
  lang: 'all' | 'en' | 'zh' | 'ru';
}) {
  const rawQuery = (params.query || '').trim().slice(0, 180);
  const { scope = 'all', lang = 'all' } = params;
  const topic = rawQuery || 'AI LLM API OpenRouter SiliconFlow DeepSeek';

  type PromoItem = {
    id: string;
    title: string;
    url: string;
    snippet: string;
    source: string;
    platform: 'X' | 'Telegram' | 'Discord' | 'Reddit' | 'GitHub' | 'Web';
    language: 'ZH' | 'RU' | 'VI' | 'EN';
    trustLevel: 'verified-official' | 'trusted-community' | 'review-carefully';
    trustNote: string;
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

  const pushPromoCandidate = (candidate: {
    title: string;
    url: string;
    snippet: string;
    source: string;
    postedHint?: string;
  }) => {
    if (!candidate.url || seenUrls.has(candidate.url)) return;
    if (isSuspiciousOrScamHit(candidate.title, candidate.url, candidate.snippet)) return;
    seenUrls.add(candidate.url);
    const combined = `${candidate.title}\n${candidate.snippet}`;
    const signals = extractPromoSignalsFromText(combined);
    const detectedBaseUrls = extractCandidateBaseUrlsFromText(combined);
    const trust = classifySourceTrust(candidate.url, detectedBaseUrls);
    items.push({
      id: `promo-${items.length}-${Date.now().toString(36)}`,
      title: candidate.title,
      url: candidate.url,
      snippet: candidate.snippet,
      source: candidate.source,
      platform: detectPlatformTag(candidate.url),
      language: detectLanguageTag(combined),
      trustLevel: trust.trustLevel,
      trustNote: trust.trustNote,
      promoCodes: signals.promoCodes,
      detectedBaseUrls,
      redeemUrls: signals.redeemUrls,
      freshnessStatus: signals.freshnessStatus,
      statusReason: signals.statusReason,
      postedHint: candidate.postedHint,
    });
  };

  const queriesToRun: Array<{ q: string; take: number }> = [];
  const addQ = (q: string, take = 5) => queriesToRun.push({ q, take });

  if (scope === 'x' || scope === 'all') {
    if (lang === 'zh') addQ(`site:x.com 优惠码 兑换码 免费额度 ${rawQuery || 'AI API DeepSeek SiliconFlow'}`, 5);
    else if (lang === 'ru') addQ(`site:x.com промокод ваучер бонус ${rawQuery || 'API нейросеть AI'}`, 5);
    else addQ(`site:x.com API promo code OR voucher OR credits ${rawQuery || 'OpenRouter OR DeepSeek OR Groq'}`, 5);
  }
  if (scope === 'telegram' || scope === 'all') {
    if (lang === 'ru') addQ(`site:t.me промокод API ${rawQuery || 'нейросеть DeepSeek OpenRouter'}`, 5);
    else if (lang === 'zh') addQ(`site:t.me 优惠码 兑换码 API ${rawQuery || 'DeepSeek SiliconFlow AI'}`, 5);
    else addQ(`site:t.me promo OR voucher OR free API ${rawQuery || 'AI LLM OpenRouter'}`, 5);
  }
  if (scope === 'discord' || scope === 'all') {
    addQ(`(site:discord.com OR discord.gg) free API promo code OR trial credits ${rawQuery || 'LLM OR OpenRouter'}`, 5);
  }
  if (lang === 'zh' || (lang === 'all' && scope === 'all')) {
    addQ(`(site:linux.do OR site:v2ex.com OR SiliconFlow OR ModelScope) ${rawQuery || 'DeepSeek'} 优惠码 兑换码 免费额度`, 5);
  }
  if (lang === 'ru' || (lang === 'all' && scope === 'all')) {
    addQ(`(site:habr.com OR site:vc.ru OR YandexGPT) промокод ${rawQuery || 'OpenRouter DeepSeek API'} бесплатный`, 5);
  }
  if (scope === 'reddit' || scope === 'all') {
    addQ(`site:reddit.com ${rawQuery || 'OpenRouter LLM API'} promo code OR free credits OR voucher`, 5);
  }

  const ddgPromises = queriesToRun.slice(0, 6).map(async ({ q, take }) => {
    const hits = await searchDdgHitsClient(q, take);
    for (const h of hits) pushPromoCandidate(h);
  });

  const redditPromise =
    scope === 'reddit' || scope === 'all'
      ? (async () => {
          try {
            const rq = `${rawQuery ? `${rawQuery} ` : ''}(promo OR voucher OR coupon OR "free credits" OR "redeem") API`;
            const rUrl = `https://www.reddit.com/search.json?q=${encodeURIComponent(rq)}&sort=new&limit=7`;
            const rRes = await nativeRequestToResponse({
              url: rUrl,
              method: 'GET',
              headers: { 'User-Agent': BROWSER_USER_AGENT },
              timeoutMs: 6500,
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
              const created = d.created_utc ? new Date(d.created_utc * 1000).toISOString().slice(0, 10) : undefined;
              pushPromoCandidate({
                title: d.title,
                url: fullUrl,
                snippet: `${d.subreddit_name_prefixed || 'Reddit'}${created ? ` · ${created}` : ''} — ${(d.selftext || '').replace(/\s+/g, ' ').slice(0, 260)}`,
                source: 'reddit.com',
                postedHint: created,
              });
            }
          } catch {
            // ignore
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
            const ghRes = await nativeRequestToResponse({
              url: ghUrl.toString(),
              method: 'GET',
              headers: { Accept: 'application/vnd.github+json' },
              timeoutMs: 7000,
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
                  const rRes = await nativeRequestToResponse({ url: rawUrl, method: 'GET', timeoutMs: 4500 });
                  if (rRes.ok) readmeText = (await rRes.text()).slice(0, 60000);
                } catch {
                  // ignore
                }
              }
              const updated = repo.updated_at ? repo.updated_at.slice(0, 10) : undefined;
              const combined = `${repo.full_name || ''}\n${repo.description || ''}\n${readmeText}`;
              if (isSuspiciousOrScamHit(repo.full_name || '', repo.html_url, combined)) continue;
              const sig = extractPromoSignalsFromText(combined);
              const detectedBaseUrls = extractCandidateBaseUrlsFromText(combined);
              const trust = classifySourceTrust(repo.html_url, detectedBaseUrls);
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
                  trustLevel: trust.trustLevel,
                  trustNote: trust.trustNote,
                  promoCodes: sig.promoCodes,
                  detectedBaseUrls,
                  redeemUrls: sig.redeemUrls,
                  freshnessStatus: sig.freshnessStatus,
                  statusReason: sig.statusReason,
                  postedHint: updated,
                });
              }
            }
          } catch {
            // ignore
          }
        })()
      : Promise.resolve();

  await Promise.all([...ddgPromises, redditPromise, ghPromise]);

  const toInspect = items.filter((it) => it.platform !== 'GitHub').slice(0, 8);
  await Promise.all(
    toInspect.map(async (item) => {
      const readTarget = normalizeSocialReadUrl(item.url);
      const started = Date.now();
      try {
        let pageText = '';
        let reachable = false;
        if (isStandaloneNative()) {
          try {
            const response = await nativeRequestToResponse({
              url: readTarget,
              method: 'GET',
              headers: DEFAULT_HEADERS,
              timeoutMs: 4800,
            });
            item.latencyMs = Date.now() - started;
            if (response.ok) {
              reachable = true;
              const ct = (response.headers.get('content-type') || '').toLowerCase();
              if (ct.includes('text/') || ct.includes('json')) {
                const raw = (await response.text()).slice(0, 280 * 1024);
                pageText = ct.includes('html') ? extractReadableHtmlTextDom(raw).text : raw;
              }
            } else if (response.status === 404 || response.status === 410) {
              item.freshnessStatus = 'expired';
              item.statusReason = `Page returned HTTP ${response.status} (removed or expired).`;
              item.checkedAt = Date.now();
              return;
            }
          } catch {
            // try Jina below
          }
        }

        if (pageText.length < 180) {
          const jina = await fetchViaJinaReaderClient(readTarget, 6500);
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
        // ignore
      }
    })
  );

  let finalItems = items.filter((it) => {
    const hay = `${it.title} ${it.snippet} ${it.url}`.toLowerCase();
    return !(/\bwifi\s+voucher\b|alibaba\.com\/question\/wifi/i.test(hay));
  });

  if (scope !== 'all') {
    const scopeMap: Record<string, string> = {
      x: 'X',
      telegram: 'Telegram',
      discord: 'Discord',
      reddit: 'Reddit',
      github: 'GitHub',
    };
    const matching = finalItems.filter((it) => it.platform === scopeMap[scope]);
    if (matching.length > 0) finalItems = matching;
  }
  if (lang !== 'all') {
    const matching = finalItems.filter((it) => it.language === lang.toUpperCase());
    if (matching.length > 0) finalItems = matching;
  }

  const scoreItem = (it: PromoItem) => {
    let s = 0;
    if (it.freshnessStatus === 'active') s += 40;
    else if (it.freshnessStatus === 'unchecked') s += 15;
    else s -= 30;
    s += it.promoCodes.length * 14;
    s += it.detectedBaseUrls.length * 8;
    s += it.redeemUrls.length * 4;
    if (it.platform === 'X' || it.platform === 'Telegram' || it.platform === 'Discord' || it.platform === 'Reddit') s += 8;
    if (it.postedHint?.startsWith('2026')) s += 10;
    return s;
  };
  finalItems.sort((a, b) => scoreItem(b) - scoreItem(a));

  return { query: topic, checkedAt: Date.now(), results: finalItems.slice(0, 18) };
}

export async function standaloneCheckPromo(params: {
  pageUrl?: string;
  baseUrl?: string;
  promoCode?: string;
  apiKey?: string;
}) {
  const pageUrl = (params.pageUrl || '').trim();
  const baseUrl = (params.baseUrl || '').trim();
  const promoCode = (params.promoCode || '').trim();
  const apiKey = (params.apiKey || '').trim();

  let pageReachable = false;
  let pageLatencyMs: number | undefined;
  let pageText = '';
  let foundCodes: string[] = [];
  let foundBaseUrls: string[] = [];
  let foundRedeemUrls: string[] = [];
  let pageStatus: 'active' | 'expired' | 'unchecked' = 'unchecked';
  let pageReason = '';

  if (pageUrl) {
    const normalizedUrl = normalizeSocialReadUrl(/^www\./i.test(pageUrl) ? `https://${pageUrl}` : pageUrl);
    const start = Date.now();
    if (isStandaloneNative()) {
      try {
        const response = await nativeRequestToResponse({
          url: normalizedUrl,
          method: 'GET',
          headers: DEFAULT_HEADERS,
          timeoutMs: 7000,
        });
        pageLatencyMs = Date.now() - start;
        if (response.status === 404 || response.status === 410) {
          return {
            verdict: 'expired' as const,
            reachable: false,
            latencyMs: pageLatencyMs,
            foundCodes: [],
            foundBaseUrls: [],
            foundRedeemUrls: [],
            summary: `Page offline or removed (HTTP ${response.status}).`,
          };
        }
        if (response.ok) {
          pageReachable = true;
          const ct = (response.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/') || ct.includes('json')) {
            const raw = (await response.text()).slice(0, 320 * 1024);
            pageText = ct.includes('html') ? extractReadableHtmlTextDom(raw).text : raw;
          }
        }
      } catch {
        // try Jina
      }
    }

    if (pageText.length < 180) {
      const jina = await fetchViaJinaReaderClient(normalizedUrl, 8500);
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
        cleanBase.includes('generativelanguage.googleapis.com/v1beta') && !cleanBase.endsWith('/openai');
      const modelsUrl = isGemini ? `${cleanBase}/models?pageSize=20` : `${cleanBase}/models`;
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (apiKey) {
        if (isGemini) headers['x-goog-api-key'] = apiKey;
        else headers['Authorization'] = `Bearer ${apiKey}`;
      }
      const eStart = Date.now();
      const eRes = await nativeRequestToResponse({ url: modelsUrl, method: 'GET', headers, timeoutMs: 7000 });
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

  const codeMatchedOnPage = Boolean(promoCode && pageText && pageText.toLowerCase().includes(promoCode.toLowerCase()));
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
    summaryParts.push(`Page live (${pageLatencyMs ?? 0}ms)${pageReason ? ` — ${pageReason}` : ''}`);
  } else if (promoCode && !pageUrl && !targetBase) {
    const hits = await searchDdgHitsClient(`"${promoCode}" (AI OR API OR OpenRouter OR SiliconFlow OR promo OR voucher)`, 4);
    if (hits.length > 0) {
      const combinedHits = hits.map((h) => `${h.title} ${h.snippet}`).join('\n');
      const sig = extractPromoSignalsFromText(combinedHits);
      foundBaseUrls = extractCandidateBaseUrlsFromText(combinedHits);
      foundRedeemUrls = hits.map((h) => h.url).slice(0, 3);
      verdict = sig.freshnessStatus === 'expired' ? 'expired' : 'live';
      summaryParts.push(`Found ${hits.length} live web mention${hits.length > 1 ? 's' : ''} of "${promoCode}" — ${sig.statusReason}`);
    } else {
      verdict = 'unreachable';
      summaryParts.push(`No active public web listings found for "${promoCode}".`);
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

  return {
    verdict,
    reachable: pageReachable || endpointStatus === 'working' || endpointStatus === 'needs-key',
    latencyMs: endpointLatency ?? pageLatencyMs,
    foundCodes,
    foundBaseUrls,
    foundRedeemUrls,
    summary: summaryParts.join(' · '),
  };
}

function parseRssDomClient(xmlText: string, defaultSource: string, limit = 12) {
  if (!xmlText || typeof DOMParser === 'undefined') return [];
  try {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    const nodes = Array.from(doc.querySelectorAll('item, entry')).slice(0, limit);
    const out: Array<{
      title: string;
      link: string;
      pubDate: string;
      description: string;
      imageUrl?: string;
      source: string;
    }> = [];
    for (const el of nodes) {
      const title = el.querySelector('title')?.textContent?.trim() || '';
      const linkEl = el.querySelector('link');
      const link = linkEl?.getAttribute('href') || linkEl?.textContent?.trim() || '';
      const pubDate =
        el.querySelector('pubDate, updated, published')?.textContent?.trim() || '';
      const rawDesc =
        el.querySelector('description, summary')?.textContent || '';
      const cleanDesc = rawDesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
      const mediaEl = el.querySelector('enclosure, thumbnail, content');
      const mediaUrl = mediaEl?.getAttribute('url') || undefined;
      if (title && link) {
        out.push({
          title,
          link,
          pubDate,
          description: cleanDesc,
          imageUrl: mediaUrl && mediaUrl.startsWith('http') ? mediaUrl : undefined,
          source: defaultSource,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function standaloneFetchEntertainment(params: {
  category: EntertainmentCategory;
  subfilter?: string;
  query?: string;
}): Promise<EntertainmentFeedPayload> {
  const category = params.category;
  const subfilter = (params.subfilter || 'all').trim();
  const query = (params.query || '').trim();
  const fetchedAt = Date.now();

  const fetchIntel = async (q: string, tag: string) => {
    const out: EntertainmentIntelItem[] = [];
    const seenUrls = new Set<string>();
    try {
      const isPh = /philippines|opm/i.test(q);
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
        q
      )}&hl=en-${isPh ? 'PH' : 'US'}&gl=${isPh ? 'PH' : 'US'}&ceid=${isPh ? 'PH' : 'US'}:en`;
      const rssRes = await nativeRequestToResponse({
        url: rssUrl,
        method: 'GET',
        timeoutMs: 4000,
      });
      if (rssRes.ok) {
        const xml = await rssRes.text();
        const parsed = parseRssDomClient(xml, 'Google News', 7);
        parsed.forEach((item, idx) => {
          if (out.length >= 7 || seenUrls.has(item.link)) return;
          seenUrls.add(item.link);
          out.push({
            id: `intel-gn-${tag}-${idx}-${fetchedAt}`,
            title: item.title,
            snippet: item.pubDate ? `${item.source} · ${item.pubDate.slice(0, 16)}` : item.source,
            url: item.link,
            source: item.source,
            tag,
          });
        });
      }
    } catch {
      // ignore
    }
    return out;
  };

  if (category === 'music') {
    const tracks: EntertainmentMusicTrack[] = [];
    try {
      const kwRes = await nativeRequestToResponse({
        url: 'https://kworb.net/spotify/country/ph_daily.html',
        method: 'GET',
        timeoutMs: 7000,
      });
      if (kwRes.ok && typeof DOMParser !== 'undefined') {
        const html = await kwRes.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const rows = Array.from(doc.querySelectorAll('table#spotifydaily tbody tr')).slice(0, 100);
        rows.forEach((tr, idx) => {
          const tds = tr.querySelectorAll('td');
          if (tds.length < 3) return;
          const rank = Number.parseInt(tds[0].textContent?.trim() || '', 10) || idx + 1;
          const trend = tds[1].textContent?.trim() || '=';
          const artistAndTitle = (tds[2].textContent || '').replace(/\s+/g, ' ').trim();
          const trackHref = tds[2].querySelector('a[href*="/track/"]')?.getAttribute('href') || '';
          const match = trackHref.match(/\/track\/([A-Za-z0-9]+)/);
          const url = match
            ? `https://open.spotify.com/track/${match[1]}`
            : 'https://open.spotify.com/playlist/37i9dQZEVXbNBz9cRCSFkY';
          const dashIdx = artistAndTitle.indexOf(' - ');
          const artist = dashIdx > 0 ? artistAndTitle.slice(0, dashIdx).trim() : 'Chart Artist';
          const title = dashIdx > 0 ? artistAndTitle.slice(dashIdx + 3).trim() : artistAndTitle;
          if (title) {
            tracks.push({
              rank,
              title,
              artist,
              daysOnChart: tds[3]?.textContent?.trim(),
              peakRank: tds[4]?.textContent?.trim(),
              streams: tds[6]?.textContent?.trim(),
              trend,
              url,
              source: 'Spotify PH Daily (Kworb)',
            });
          }
        });
      }
    } catch {
      // fallback below
    }
    if (tracks.length === 0) {
      try {
        const apRes = await nativeRequestToResponse({
          url: 'https://rss.marketingtools.apple.com/api/v2/ph/music/most-played/100/songs.json',
          method: 'GET',
          timeoutMs: 7000,
        });
        if (apRes.ok) {
          const json = (await apRes.json()) as {
            feed?: { results?: Array<{ name?: string; artistName?: string; url?: string }> };
          };
          (json.feed?.results || []).slice(0, 100).forEach((r, idx) => {
            if (!r.name) return;
            tracks.push({
              rank: idx + 1,
              title: r.name,
              artist: r.artistName || 'Artist',
              url: r.url || 'https://music.apple.com/ph/charts',
              source: 'Apple Music PH Top 100',
            });
          });
        }
      } catch {
        // ignore
      }
    }
    const intel = await fetchIntel(
      query ? `${query} Philippines Spotify music OPM` : 'Spotify Philippines Top 50 OPM viral songs news 2026',
      'Music Intel'
    );
    const filtered = query
      ? tracks.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(query.toLowerCase()))
      : tracks;
    return {
      category: 'music',
      fetchedAt,
      regionNote: 'Philippines Daily Top 100 Chart · Streams & Peak Stats',
      music: filtered.slice(0, 100),
      intel,
    };
  }

  if (category === 'movies') {
    const movies: EntertainmentMovieItem[] = [];
    const seen = new Set<string>();
    const pushMovie = (m: EntertainmentMovieItem) => {
      const k = m.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!k || seen.has(k)) return;
      seen.add(k);
      movies.push(m);
    };
    const [wtsXml, dvdHtml, itunesJson, intel] = await Promise.all([
      nativeRequestToResponse({ url: 'https://www.whentostream.com/feed/', method: 'GET', timeoutMs: 6500 })
        .then((r) => (r.ok ? r.text() : ''))
        .catch(() => ''),
      nativeRequestToResponse({ url: 'https://www.dvdsreleasedates.com/', method: 'GET', timeoutMs: 6500 })
        .then((r) => (r.ok ? r.text() : ''))
        .catch(() => ''),
      nativeRequestToResponse({ url: 'https://itunes.apple.com/us/rss/topmovies/limit=20/json', method: 'GET', timeoutMs: 6000 })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetchIntel(
        query ? `${query} movie digital HD blu-ray release date` : 'movies digital HD blu-ray release this week upcoming 2026',
        'Movie Release & Rumors'
      ),
    ]);

    parseRssDomClient(wtsXml, 'WhenToStream', 16).forEach((item, idx) => {
      const lower = `${item.title} ${item.description}`.toLowerCase();
      const isClean = /digital|vod|streaming|netflix|prime|hulu|max|apple tv|blu-ray|4k/.test(lower);
      const isUpcoming = /announced|sets.*date|coming soon|slate|trailer/.test(lower);
      pushMovie({
        id: `wts-${idx}`,
        title: item.title,
        releaseDate: item.pubDate ? item.pubDate.slice(0, 16) : 'This Week',
        releaseStatus: isUpcoming ? 'upcoming' : isClean ? 'clean-hd' : 'released-today',
        copyQuality: isClean ? 'Clean Digital HD / Streaming / 4K' : isUpcoming ? 'Upcoming (Wait for Digital)' : 'Check Theatrical vs VOD',
        summary: item.description || 'Tracked streaming & VOD release update.',
        imageUrl: item.imageUrl,
        url: item.link,
        source: 'WhenToStream',
      });
    });

    if (dvdHtml && typeof DOMParser !== 'undefined') {
      try {
        const doc = new DOMParser().parseFromString(dvdHtml, 'text/html');
        let curDate = 'This Month';
        let upcoming = false;
        for (const tr of Array.from(doc.querySelectorAll('table tr'))) {
          const rd = tr.querySelector('td.reldate');
          if (rd) {
            curDate = (rd.textContent || '').replace(/\s+/g, ' ').trim();
            upcoming = !rd.classList.contains('past');
            continue;
          }
          for (const cell of Array.from(tr.querySelectorAll('td.dvdcell'))) {
            if (movies.length >= 45) break;
            const link = Array.from(cell.querySelectorAll('a[href^="/movies/"]')).find((a) => Boolean(a.textContent?.trim()));
            const title = link?.textContent?.trim() || '';
            const href = link?.getAttribute('href') || '';
            if (!title || !href) continue;
            const cellTxt = cell.textContent || '';
            const img = cell.querySelector('img')?.getAttribute('src') || '';
            pushMovie({
              id: `dvd-${movies.length}`,
              title,
              releaseDate: curDate.replace(/\([^)]*\)/g, '').trim(),
              releaseStatus: upcoming ? 'upcoming' : 'clean-hd',
              copyQuality: `${/\b4K\b/i.test(cellTxt) ? '4K UHD + ' : ''}${/Blu-ray/i.test(cellTxt) ? 'Blu-ray + Digital HD' : 'DVD / Digital HD'}`,
              summary: `Official home-video & digital copy schedule (${curDate}).`,
              imageUrl: img.startsWith('/') ? `https://www.dvdsreleasedates.com${img}` : img || undefined,
              url: `https://www.dvdsreleasedates.com${href}`,
              source: 'DVD / Blu-ray Release Dates',
            });
          }
        }
      } catch {
        // ignore
      }
    }

    if (itunesJson && typeof itunesJson === 'object') {
      const entries = (itunesJson as { feed?: { entry?: Array<Record<string, unknown>> } }).feed?.entry || [];
      entries.slice(0, 15).forEach((entry, idx) => {
        const title = (entry['im:name'] as { label?: string } | undefined)?.label || '';
        const rel = (entry['im:releaseDate'] as { attributes?: { label?: string } } | undefined)?.attributes?.label;
        const summary = (entry.summary as { label?: string } | undefined)?.label;
        const imgs = entry['im:image'] as Array<{ label?: string }> | undefined;
        const idObj = entry.id as { label?: string } | undefined;
        if (!title) return;
        pushMovie({
          id: `itunes-${idx}`,
          title,
          releaseDate: rel || 'Available Now',
          releaseStatus: 'clean-hd',
          copyQuality: 'Clean Digital 4K / HD (Storefront)',
          summary: (summary || 'Available now in clean Digital HD on Apple TV.').slice(0, 220),
          imageUrl: imgs?.[imgs.length - 1]?.label,
          url: idObj?.label || 'https://tv.apple.com/',
          source: 'Apple TV / Digital Store',
        });
      });
    }

    const filtered = query
      ? movies.filter((m) => `${m.title} ${m.summary} ${m.copyQuality}`.toLowerCase().includes(query.toLowerCase()))
      : movies;
    return {
      category: 'movies',
      fetchedAt,
      regionNote: 'Clean HD / 4K Blu-ray Digital Verification & Upcoming Movie Tracker',
      movies: filtered.slice(0, 40),
      intel,
    };
  }

  if (category === 'series') {
    const seriesList: EntertainmentSeriesItem[] = [];
    const seen = new Set<string>();
    const fetchMaze = async (url: string, region: EntertainmentSeriesItem['region']) => {
      try {
        const r = await nativeRequestToResponse({ url, method: 'GET', timeoutMs: 6500 });
        if (!r.ok) return;
        const rows = (await r.json()) as Array<{
          id?: number;
          name?: string;
          season?: number;
          number?: number;
          airstamp?: string;
          airdate?: string;
          url?: string;
          show?: { name?: string; url?: string; image?: { medium?: string }; network?: { name?: string } | null; webChannel?: { name?: string } | null };
          _embedded?: { show?: { name?: string; url?: string; image?: { medium?: string }; network?: { name?: string } | null; webChannel?: { name?: string } | null } };
        }>;
        let added = 0;
        for (const ep of rows) {
          if (added >= 24) break;
          const show = ep.show || ep._embedded?.show;
          if (!show?.name) continue;
          const code = `S${String(ep.season ?? 1).padStart(2, '0')}E${String(ep.number ?? 1).padStart(2, '0')}`;
          const k = `${show.name.toLowerCase()}-${code}`;
          if (seen.has(k)) continue;
          seen.add(k);
          added += 1;
          seriesList.push({
            id: `tv-${region}-${ep.id || k}`,
            title: show.name,
            region,
            episodeCode: code,
            episodeTitle: ep.name || 'New Episode',
            network: show.webChannel?.name || show.network?.name || 'TV / Streaming',
            airDateIso: ep.airstamp || ep.airdate,
            statusLabel: ep.airstamp ? 'Live Episode Countdown' : 'Airing Today',
            imageUrl: show.image?.medium,
            url: show.url || ep.url || 'https://www.tvmaze.com/',
            source: 'TVmaze Schedule',
          });
        }
      } catch {
        // ignore
      }
    };
    const addDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    const fetchSeriesNews = async (rssQuery: string, region: EntertainmentSeriesItem['region'], defNet: string) => {
      try {
        const r = await nativeRequestToResponse({
          url: `https://news.google.com/rss/search?q=${encodeURIComponent(rssQuery)}&hl=en-US&gl=US&ceid=US:en`,
          method: 'GET',
          timeoutMs: 4500,
        });
        if (!r.ok) return;
        const items = parseRssDomClient(await r.text(), defNet, 8);
        items.forEach((item, idx) => {
          const cleanTitle = item.title.replace(/\s+-\s+[^-]+$/, '').trim();
          const k = `news-${region}-${cleanTitle.toLowerCase().slice(0, 40)}`;
          if (seen.has(k)) return;
          seen.add(k);
          const isRumor = /\brumor\b|leak|reportedly|eyes|in talks/i.test(cleanTitle);
          const isToku = /kamen rider|super sentai|ultraman|tokusatsu/i.test(cleanTitle);
          seriesList.push({
            id: `tv-news-${region}-${idx}-${fetchedAt}`,
            title: cleanTitle,
            region,
            episodeCode: isRumor ? 'Rumor' : isToku ? 'Tokusatsu' : 'Confirmed',
            episodeTitle: item.pubDate ? `${isRumor ? 'Rumored' : 'Upcoming'} · ${item.pubDate.slice(0, 16)}` : 'Upcoming / Confirmed',
            network: item.source || defNet,
            airDateIso: undefined,
            statusLabel: isRumor ? 'Rumor' : isToku ? 'Tokusatsu · Upcoming' : 'Upcoming Confirmed',
            imageUrl: item.imageUrl,
            url: item.link,
            source: item.source || 'News',
          });
        });
      } catch {
        // ignore
      }
    };
    const fetchToku = async (qStr: string) => {
      try {
        const r = await nativeRequestToResponse({
          url: `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(qStr)}`,
          method: 'GET',
          timeoutMs: 4500,
        });
        if (!r.ok) return;
        const matches = (await r.json()) as Array<{ show?: { id: number; name?: string; status?: string; url?: string; image?: { medium?: string }; network?: { name?: string } | null; _links?: { nextepisode?: { href?: string } } } }>;
        for (const { show } of matches.filter((m) => m.show?.name && (m.show.status === 'Running' || m.show._links?.nextepisode?.href)).slice(0, 4)) {
          if (!show?.name) continue;
          let epCode = 'Tokusatsu';
          let epTitle = 'Upcoming / Running Series';
          let airDateIso: string | undefined;
          if (show._links?.nextepisode?.href) {
            try {
              const er = await nativeRequestToResponse({ url: show._links.nextepisode.href, method: 'GET', timeoutMs: 3500 });
              if (er.ok) {
                const ep = (await er.json()) as { season?: number; number?: number; name?: string; airstamp?: string; airdate?: string };
                epCode = `S${String(ep.season ?? 1).padStart(2, '0')}E${String(ep.number ?? 1).padStart(2, '0')}`;
                epTitle = ep.name || 'Next Episode';
                airDateIso = ep.airstamp || ep.airdate;
              }
            } catch {
              // ignore
            }
          }
          const k = `${show.name.toLowerCase()}-${epCode}`;
          if (seen.has(k)) continue;
          seen.add(k);
          seriesList.push({
            id: `tv-toku-${show.id}`,
            title: show.name,
            region: 'JP',
            episodeCode: epCode,
            episodeTitle: epTitle,
            network: show.network?.name || 'TV Asahi / Toei',
            airDateIso,
            statusLabel: airDateIso ? 'Tokusatsu · Upcoming' : 'Upcoming Confirmed',
            imageUrl: show.image?.medium,
            url: show.url || 'https://www.tvmaze.com/',
            source: 'TVmaze Tokusatsu',
          });
        }
      } catch {
        // ignore
      }
    };

    const [, , , , , , , , , , , , intel] = await Promise.all([
      fetchMaze('https://api.tvmaze.com/schedule?country=KR', 'KR'),
      fetchMaze(`https://api.tvmaze.com/schedule?country=KR&date=${addDays(3)}`, 'KR'),
      fetchMaze(`https://api.tvmaze.com/schedule?country=KR&date=${addDays(7)}`, 'KR'),
      fetchMaze('https://api.tvmaze.com/schedule?country=JP', 'JP'),
      fetchMaze(`https://api.tvmaze.com/schedule?country=JP&date=${addDays(3)}`, 'JP'),
      fetchMaze('https://api.tvmaze.com/schedule?country=US', 'US'),
      fetchMaze(`https://api.tvmaze.com/schedule?country=US&date=${addDays(3)}`, 'US'),
      fetchMaze('https://api.tvmaze.com/schedule/web', 'Global'),
      fetchToku('kamen rider'),
      fetchToku('super sentai'),
      fetchSeriesNews('("K-drama" OR "Korean drama") (premiere OR "release date" OR confirmed OR rumor) 2026 OR 2027', 'KR', 'K-Drama Upcoming'),
      fetchSeriesNews('("Kamen Rider" OR "Super Sentai" OR "J-drama") (new series OR premiere OR release date OR rumor) 2026 OR 2027', 'JP', 'Tokusatsu / J-Drama'),
      fetchIntel(query ? `${query} Kdrama Kamen Rider Sentai TV series rumors` : 'upcoming Korean drama Kamen Rider Super Sentai US TV series premiere rumors 2026', 'Series & Drama Intel'),
    ]);
    await fetchSeriesNews('("TV series" OR "new season") ("premiere date" OR "release date" OR confirmed) 2026 OR 2027', 'US', 'US TV Upcoming');

    const filtered = seriesList.filter((s) => {
      if (subfilter !== 'all') {
        if (subfilter === 'upcoming') {
          const ts = s.airDateIso ? Date.parse(s.airDateIso) : NaN;
          if (!((!Number.isNaN(ts) && ts > Date.now() - 3600_000) || /upcoming|confirmed|tokusatsu|rumor/i.test(s.statusLabel))) return false;
        } else if (subfilter === 'asian') {
          if (!(s.region === 'KR' || s.region === 'JP' || s.region === 'CN')) return false;
        } else if (s.region.toLowerCase() !== subfilter.toLowerCase()) {
          return false;
        }
      }
      if (query) return `${s.title} ${s.episodeTitle} ${s.network}`.toLowerCase().includes(query.toLowerCase());
      return true;
    });
    return {
      category: 'series',
      fetchedAt,
      regionNote: 'Korean, Japanese / Tokusatsu & US Series · Live Countdowns, Upcoming Months & Rumors',
      series: filtered.slice(0, 120),
      intel,
    };
  }

  if (category === 'anime') {
    const animeItems: EntertainmentAnimeItem[] = [];
    const gqlQuery = `
      query ($search: String) {
        airing: Page(page: 1, perPage: 20) {
          media(type: ANIME, status: RELEASING, sort: POPULARITY_DESC, isAdult: false, search: $search) {
            id title { romaji english native } episodes format genres siteUrl coverImage { large }
            studios(isMain: true) { nodes { name } }
            nextAiringEpisode { episode airingAt }
            externalLinks { site url type }
          }
        }
        upcoming: Page(page: 1, perPage: 16) {
          media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false, search: $search) {
            id title { romaji english native } episodes format genres siteUrl coverImage { large }
            studios(isMain: true) { nodes { name } }
            externalLinks { site url type }
          }
        }
      }
    `;
    const [aniRes, intel] = await Promise.all([
      nativeRequestToResponse({
        url: 'https://graphql.anilist.co',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query: gqlQuery, variables: query ? { search: query } : {} }),
        timeoutMs: 7000,
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetchIntel(query ? `${query} anime release episode leaks rumors` : 'ongoing upcoming anime new season leaks rumors 2026', 'Anime News & Rumors'),
    ]);
    if (aniRes && typeof aniRes === 'object') {
      type RawAni = {
        id: number;
        title?: { romaji?: string; english?: string; native?: string };
        episodes?: number | null;
        format?: string;
        genres?: string[];
        siteUrl?: string;
        coverImage?: { large?: string };
        studios?: { nodes?: Array<{ name?: string }> };
        nextAiringEpisode?: { episode?: number; airingAt?: number } | null;
        externalLinks?: Array<{ site?: string; url?: string; type?: string }>;
      };
      const d = (aniRes as { data?: { airing?: { media?: RawAni[] }; upcoming?: { media?: RawAni[] } } }).data;
      const mapM = (m: RawAni, status: 'airing' | 'upcoming'): EntertainmentAnimeItem => {
        const seenLinks = new Set<string>();
        const dedupedLinks: Array<{ label: string; url: string }> = [];
        for (const l of m.externalLinks || []) {
          if (!l.url || !l.site) continue;
          if (!(l.type === 'STREAMING' || /crunchyroll|netflix|hulu|youtube|bilibili|official/i.test(l.site))) {
            continue;
          }
          if (seenLinks.has(l.url)) continue;
          seenLinks.add(l.url);
          dedupedLinks.push({ label: l.site || 'Watch', url: l.url });
          if (dedupedLinks.length >= 4) break;
        }
        return {
          id: `ani-${m.id}`,
          title: m.title?.english || m.title?.romaji || 'Anime',
          nativeTitle: m.title?.native,
          status,
          nextEpisode: m.nextAiringEpisode?.episode,
          totalEpisodes: m.episodes ?? null,
          airingAtUnix: m.nextAiringEpisode?.airingAt,
          format: m.format || 'TV',
          genres: Array.isArray(m.genres) ? m.genres.slice(0, 4) : [],
          studio: m.studios?.nodes?.[0]?.name,
          imageUrl: m.coverImage?.large,
          url: m.siteUrl || `https://anilist.co/anime/${m.id}`,
          streamingLinks: dedupedLinks,
        };
      };
      const seenAniIds = new Set<number>();
      (d?.airing?.media || []).forEach((m) => {
        if (!seenAniIds.has(m.id)) {
          seenAniIds.add(m.id);
          animeItems.push(mapM(m, 'airing'));
        }
      });
      (d?.upcoming?.media || []).forEach((m) => {
        if (!seenAniIds.has(m.id)) {
          seenAniIds.add(m.id);
          animeItems.push(mapM(m, 'upcoming'));
        }
      });
    }
    const filtered =
      subfilter === 'airing'
        ? animeItems.filter((a) => a.status === 'airing')
        : subfilter === 'upcoming'
        ? animeItems.filter((a) => a.status === 'upcoming')
        : animeItems;
    return {
      category: 'anime',
      fetchedAt,
      regionNote: 'Live Ongoing & Upcoming Anime · Next Episode Countdowns & Watch Links',
      anime: filtered,
      intel,
    };
  }

  // GAMES
  const games: EntertainmentGameItem[] = [];
  const seenG = new Set<string>();
  const pushG = (g: EntertainmentGameItem) => {
    const k = g.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
    if (!k || seenG.has(k)) return;
    seenG.add(k);
    games.push(g);
  };
  const classifyKind = (txt: string): EntertainmentGameItem['kind'] => {
    const l = txt.toLowerCase();
    if (/\brumor\b|\bleak\b|alleged|insider|datamine/.test(l)) return 'rumor';
    if (/\bupdate\b|\bpatch\b|patch notes|\bbug fix|\bfix(?:es|ed)?\b|\bdlc\b|expansion|version \d|v\d+\.\d+|title update|hotfix|firmware|stability|nerf|buff/.test(l)) return 'update-dlc';
    return 'release';
  };
  const detectPlat = (txt: string): EntertainmentGameItem['platform'] => {
    const l = txt.toLowerCase();
    if (/switch 2|nintendo switch|\bswitch\b/.test(l)) return 'Switch / Switch 2';
    if (/steam deck|rog ally|legion go|handheld/.test(l)) return 'Handheld';
    if (/\bps5\b|playstation 5|playstation/.test(l)) return 'PS5';
    if (/\bpc\b|\bsteam\b|windows|epic games/.test(l)) return 'PC';
    return 'Multi';
  };
  const [nlXml, psXml, hhXml, gemXml, igXml, ucXml, dsoXml, patchNewsXml, gpJson, intel] = await Promise.all([
    nativeRequestToResponse({ url: 'https://www.nintendolife.com/feeds/latest', method: 'GET', timeoutMs: 6000 }).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    nativeRequestToResponse({ url: 'https://www.pushsquare.com/feeds/latest', method: 'GET', timeoutMs: 6000 }).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    nativeRequestToResponse({ url: 'https://steamdeckhq.com/feed/', method: 'GET', timeoutMs: 6000 }).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    nativeRequestToResponse({ url: 'https://www.gematsu.com/feed', method: 'GET', timeoutMs: 6000 }).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    nativeRequestToResponse({ url: 'https://insider-gaming.com/feed/', method: 'GET', timeoutMs: 6000 }).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    nativeRequestToResponse({ url: 'https://updatecrazy.com/feed/', method: 'GET', timeoutMs: 6000 }).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    nativeRequestToResponse({ url: 'https://www.dsogaming.com/feed/', method: 'GET', timeoutMs: 6000 }).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    nativeRequestToResponse({
      url: `https://news.google.com/rss/search?q=${encodeURIComponent('"patch notes" OR "hotfix" OR "bug fixes" OR "title update" (PS5 OR "Switch 2" OR Nintendo OR Steam OR PC)')}&hl=en-US&gl=US&ceid=US:en`,
      method: 'GET',
      timeoutMs: 4500,
    }).then((r) => (r.ok ? r.text() : '')).catch(() => ''),
    nativeRequestToResponse({ url: 'https://www.gamerpower.com/api/giveaways', method: 'GET', timeoutMs: 6000 }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    fetchIntel(query ? `${query} Switch 2 PS5 PC handheld DLC patch notes rumor` : 'Switch 2 PS5 Steam Deck PC game patch notes bug fixes DLC rumors 2026', 'Gaming Leaks & Patches'),
  ]);

  parseRssDomClient(nlXml, 'Nintendo Life', 10).forEach((i, idx) =>
    pushG({ id: `nl-${idx}`, title: i.title, platform: 'Switch / Switch 2', kind: classifyKind(`${i.title} ${i.description}`), dateHint: i.pubDate.slice(0, 16) || 'Recent', summary: i.description, imageUrl: i.imageUrl, url: i.link, source: 'Nintendo Life' })
  );
  parseRssDomClient(psXml, 'Push Square', 10).forEach((i, idx) =>
    pushG({ id: `ps-${idx}`, title: i.title, platform: 'PS5', kind: classifyKind(`${i.title} ${i.description}`), dateHint: i.pubDate.slice(0, 16) || 'Recent', summary: i.description, imageUrl: i.imageUrl, url: i.link, source: 'Push Square' })
  );
  parseRssDomClient(hhXml, 'SteamDeckHQ', 10).forEach((i, idx) =>
    pushG({ id: `hh-${idx}`, title: i.title, platform: 'Handheld', kind: classifyKind(`${i.title} ${i.description}`), dateHint: i.pubDate.slice(0, 16) || 'Recent', summary: i.description, imageUrl: i.imageUrl, url: i.link, source: 'SteamDeckHQ' })
  );
  parseRssDomClient(igXml, 'Insider Gaming', 10).forEach((i, idx) =>
    pushG({ id: `ig-${idx}`, title: i.title, platform: detectPlat(i.title), kind: /update|patch|dlc/i.test(i.title) ? 'update-dlc' : 'rumor', dateHint: i.pubDate.slice(0, 16) || 'Recent', summary: i.description, imageUrl: i.imageUrl, url: i.link, source: 'Insider Gaming' })
  );
  parseRssDomClient(gemXml, 'Gematsu', 10).forEach((i, idx) =>
    pushG({ id: `gem-${idx}`, title: i.title, platform: detectPlat(i.title), kind: classifyKind(`${i.title} ${i.description}`), dateHint: i.pubDate.slice(0, 16) || 'Recent', summary: i.description, imageUrl: i.imageUrl, url: i.link, source: 'Gematsu' })
  );
  parseRssDomClient(ucXml, 'UpdateCrazy Patches', 14).forEach((i, idx) =>
    pushG({ id: `uc-${idx}`, title: i.title, platform: detectPlat(`${i.title} ${i.description}`), kind: 'update-dlc', dateHint: i.pubDate.slice(0, 16) || 'Patch Notes', summary: i.description, imageUrl: i.imageUrl, url: i.link, source: 'UpdateCrazy Patches' })
  );
  parseRssDomClient(dsoXml, 'DSOGaming (PC)', 10).forEach((i, idx) =>
    pushG({ id: `dso-${idx}`, title: i.title, platform: 'PC', kind: classifyKind(`${i.title} ${i.description}`), dateHint: i.pubDate.slice(0, 16) || 'Recent', summary: i.description, imageUrl: i.imageUrl, url: i.link, source: 'DSOGaming (PC)' })
  );
  parseRssDomClient(patchNewsXml, 'Patch Tracker', 14).forEach((i, idx) => {
    const tClean = i.title.replace(/\s+-\s+[^-]+$/, '').trim();
    pushG({ id: `gnp-${idx}`, title: tClean, platform: detectPlat(`${tClean} ${i.description}`), kind: 'update-dlc', dateHint: i.pubDate.slice(0, 16) || 'Latest Patch', summary: i.description, imageUrl: i.imageUrl, url: i.link, source: i.source || 'Patch Tracker' });
  });
  if (Array.isArray(gpJson)) {
    (gpJson as Array<{ id?: number; title?: string; worth?: string; platforms?: string; open_giveaway_url?: string; thumbnail?: string; description?: string; end_date?: string }>)
      .slice(0, 8)
      .forEach((gp, idx) => {
        if (!gp.title || !gp.open_giveaway_url) return;
        pushG({
          id: `gp-${gp.id || idx}`,
          title: `${gp.title}${gp.worth && gp.worth !== 'N/A' ? ` (${gp.worth} Free)` : ''}`,
          platform: /ps5/i.test(gp.platforms || '') ? 'PS5' : /switch/i.test(gp.platforms || '') ? 'Switch / Switch 2' : 'PC',
          kind: 'freebie',
          dateHint: gp.end_date && gp.end_date !== 'N/A' ? `Ends ${gp.end_date.slice(0, 10)}` : 'Active Giveaway',
          summary: (gp.description || '').slice(0, 200),
          imageUrl: gp.thumbnail,
          url: gp.open_giveaway_url,
          source: `GamerPower (${gp.platforms || 'PC'})`,
        });
      });
  }

  return {
    category: 'games',
    fetchedAt,
    regionNote: 'Switch / Switch 2 · PC · PS5 · Handheld · Bug-Fix Patches, DLC & Rumors',
    games: games.slice(0, 120),
    intel,
  };
}

