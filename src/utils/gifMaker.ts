import { JanitorBioDesignMode, JanitorBotDraft, JanitorMediaSlot } from '../types/chat';

export interface GifFrameInput {
  id: string;
  name: string;
  dataUrl: string;
  sourceUrl?: string;
}

export interface GifEncodeOptions {
  width: number;
  height: number;
  delayMs: number;
  loop: boolean;
  fitMode?: 'cover' | 'contain';
  bgColor?: string;
  onProgress?: (percent: number) => void;
}

export interface GifEncodeResult {
  blob: Blob;
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  frameCount: number;
  delayMs: number;
}

export interface ScrapedWebsiteImage {
  url: string;
  alt: string;
  isGif: boolean;
}

// ---------- Byte buffer helper ----------
class ByteBuffer {
  private bytes: number[] = [];

  writeByte(val: number) {
    this.bytes.push(val & 0xff);
  }

  writeBytes(arr: number[] | Uint8Array) {
    for (let i = 0; i < arr.length; i++) {
      this.bytes.push(arr[i] & 0xff);
    }
  }

  writeU16(val: number) {
    this.bytes.push(val & 0xff, (val >> 8) & 0xff);
  }

  writeAscii(str: string) {
    for (let i = 0; i < str.length; i++) {
      this.bytes.push(str.charCodeAt(i) & 0xff);
    }
  }

  toUint8Array(): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(new ArrayBuffer(this.bytes.length));
    out.set(this.bytes);
    return out;
  }
}

// ---------- LZW encoder for GIF (8-bit minCodeSize = 8 -> 256 colors) ----------
function lzwEncode(indexedPixels: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const maxStack = 4096;

  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let bitBuf = 0;
  let bitCount = 0;

  const out: number[] = [];
  const subBlock: number[] = [];

  const flushSubBlock = () => {
    if (subBlock.length === 0) return;
    out.push(subBlock.length);
    for (let i = 0; i < subBlock.length; i++) out.push(subBlock[i]);
    subBlock.length = 0;
  };

  const writeCode = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      subBlock.push(bitBuf & 0xff);
      if (subBlock.length === 255) flushSubBlock();
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  // Flat hash map: (prefix << 8) | suffix -> code
  const tableSize = 1 << 20;
  const dict = new Int32Array(tableSize);
  const resetDict = () => {
    dict.fill(-1);
    codeSize = minCodeSize + 1;
    nextCode = endCode + 1;
  };

  out.push(minCodeSize);
  resetDict();
  writeCode(clearCode);

  if (indexedPixels.length === 0) {
    writeCode(endCode);
    if (bitCount > 0) subBlock.push(bitBuf & 0xff);
    flushSubBlock();
    out.push(0);
    return new Uint8Array(out);
  }

  let prefix = indexedPixels[0];

  for (let i = 1; i < indexedPixels.length; i++) {
    const k = indexedPixels[i];
    const key = (prefix << 8) | k;
    const existing = dict[key];
    if (existing !== -1) {
      prefix = existing;
    } else {
      writeCode(prefix);
      if (nextCode < maxStack) {
        dict[key] = nextCode++;
        if (nextCode > 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        writeCode(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }

  writeCode(prefix);
  writeCode(endCode);
  if (bitCount > 0) {
    subBlock.push(bitBuf & 0xff);
  }
  flushSubBlock();
  out.push(0); // block terminator
  return new Uint8Array(out);
}

// ---------- Fast Median-Cut 256-color quantizer ----------
function quantizeFrame(rgba: Uint8ClampedArray): {
  palette: Uint8Array;
  indexed: Uint8Array;
} {
  const pixelCount = rgba.length >> 2;
  const sampleStep = pixelCount > 45000 ? Math.ceil(pixelCount / 45000) : 1;

  // Deduplicate sampled colors slightly (top 5 bits per channel = 32,768 buckets)
  const bucketCounts = new Uint32Array(32768);
  const bucketR = new Float64Array(32768);
  const bucketG = new Float64Array(32768);
  const bucketB = new Float64Array(32768);

  for (let i = 0; i < pixelCount; i += sampleStep) {
    const off = i << 2;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    bucketCounts[key]++;
    bucketR[key] += r;
    bucketG[key] += g;
    bucketB[key] += b;
  }

  interface ColorBox {
    colors: Array<{ r: number; g: number; b: number; w: number }>;
    totalWeight: number;
  }

  const initial: Array<{ r: number; g: number; b: number; w: number }> = [];
  let initialWeight = 0;
  for (let k = 0; k < 32768; k++) {
    const w = bucketCounts[k];
    if (w > 0) {
      initial.push({
        r: Math.round(bucketR[k] / w),
        g: Math.round(bucketG[k] / w),
        b: Math.round(bucketB[k] / w),
        w,
      });
      initialWeight += w;
    }
  }

  const boxes: ColorBox[] = [{ colors: initial, totalWeight: initialWeight }];

  const splitChannel = (box: ColorBox): 'r' | 'g' | 'b' => {
    let minR = 255, maxR = 0;
    let minG = 255, maxG = 0;
    let minB = 255, maxB = 0;
    for (let i = 0; i < box.colors.length; i++) {
      const c = box.colors[i];
      if (c.r < minR) minR = c.r;
      if (c.r > maxR) maxR = c.r;
      if (c.g < minG) minG = c.g;
      if (c.g > maxG) maxG = c.g;
      if (c.b < minB) minB = c.b;
      if (c.b > maxB) maxB = c.b;
    }
    const rRange = maxR - minR;
    const gRange = maxG - minG;
    const bRange = maxB - minB;
    if (gRange >= rRange && gRange >= bRange) return 'g';
    if (rRange >= bRange) return 'r';
    return 'b';
  };

  while (boxes.length < 256) {
    // Pick largest box with > 1 color
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.colors.length <= 1) continue;
      if (b.totalWeight > bestScore) {
        bestScore = b.totalWeight;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;

    const target = boxes[bestIdx];
    const ch = splitChannel(target);
    target.colors.sort((a, b) => a[ch] - b[ch]);

    const half = target.totalWeight / 2;
    let acc = 0;
    let splitAt = 1;
    for (let i = 0; i < target.colors.length - 1; i++) {
      acc += target.colors[i].w;
      if (acc >= half) {
        splitAt = i + 1;
        break;
      }
    }
    const leftColors = target.colors.slice(0, splitAt);
    const rightColors = target.colors.slice(splitAt);
    const leftW = leftColors.reduce((s, c) => s + c.w, 0);
    const rightW = target.totalWeight - leftW;

    boxes.splice(
      bestIdx,
      1,
      { colors: leftColors, totalWeight: leftW },
      { colors: rightColors, totalWeight: rightW }
    );
  }

  const palette = new Uint8Array(256 * 3);
  const palCount = Math.min(256, boxes.length);
  for (let i = 0; i < palCount; i++) {
    const b = boxes[i];
    if (b.colors.length === 0) continue;
    let sr = 0, sg = 0, sb = 0, sw = 0;
    for (let j = 0; j < b.colors.length; j++) {
      const c = b.colors[j];
      sr += c.r * c.w;
      sg += c.g * c.w;
      sb += c.b * c.w;
      sw += c.w;
    }
    const pOff = i * 3;
    palette[pOff] = Math.round(sr / sw);
    palette[pOff + 1] = Math.round(sg / sw);
    palette[pOff + 2] = Math.round(sb / sw);
  }

  // Nearest-color lookup with 5-bit cache for instant mapping
  const cache = new Int16Array(32768);
  cache.fill(-1);
  const indexed = new Uint8Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const off = i << 2;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let idx = cache[key];
    if (idx === -1) {
      let bestDist = 0x7fffffff;
      let bestI = 0;
      for (let p = 0; p < palCount; p++) {
        const pOff = p * 3;
        const dr = r - palette[pOff];
        const dg = g - palette[pOff + 1];
        const db = b - palette[pOff + 2];
        // Weighted perceptual RGB distance
        const dist = dr * dr * 3 + dg * dg * 4 + db * db * 2;
        if (dist < bestDist) {
          bestDist = dist;
          bestI = p;
          if (dist === 0) break;
        }
      }
      idx = bestI;
      cache[key] = idx;
    }
    indexed[i] = idx;
  }

  return { palette, indexed };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode one of the selected images.'));
    img.src = src;
  });
}

function uint8ToDataUrl(bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<string> {
  const blob = new Blob([bytes], { type: mime });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode GIF data URL.'));
    reader.readAsDataURL(blob);
  });
}

export async function createAnimatedGif(
  frames: GifFrameInput[],
  options: GifEncodeOptions
): Promise<GifEncodeResult> {
  if (frames.length === 0) {
    throw new Error('Add at least 1 image frame to build a GIF.');
  }

  const width = Math.max(80, Math.min(640, Math.round(options.width)));
  const height = Math.max(60, Math.min(640, Math.round(options.height)));
  const delayCs = Math.max(2, Math.min(1000, Math.round(options.delayMs / 10)));
  const fitMode = options.fitMode || 'cover';
  const bgColor = options.bgColor || '#0f172a';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable on this device.');
  }

  const buf = new ByteBuffer();
  // Header: GIF89a
  buf.writeAscii('GIF89a');
  // Logical Screen Descriptor (no global color table; each frame carries a local palette for sharp colors)
  buf.writeU16(width);
  buf.writeU16(height);
  buf.writeByte(0x70); // 8-bit color resolution, no global table
  buf.writeByte(0x00); // background color index
  buf.writeByte(0x00); // pixel aspect ratio

  // NETSCAPE 2.0 Application Extension for looping
  if (options.loop) {
    buf.writeByte(0x21); // Extension Introducer
    buf.writeByte(0xff); // Application Extension Label
    buf.writeByte(11);
    buf.writeAscii('NETSCAPE2.0');
    buf.writeByte(3); // sub-block length
    buf.writeByte(1); // sub-block id
    buf.writeU16(0); // 0 = loop forever
    buf.writeByte(0); // terminator
  }

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const img = await loadImageElement(frame.dataUrl);

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const scale =
      fitMode === 'cover'
        ? Math.max(width / iw, height / ih)
        : Math.min(width / iw, height / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (width - dw) / 2;
    const dy = (height - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);

    const imageData = ctx.getImageData(0, 0, width, height);
    const { palette, indexed } = quantizeFrame(imageData.data);
    const lzw = lzwEncode(indexed, 8);

    // Graphic Control Extension
    buf.writeByte(0x21);
    buf.writeByte(0xf9);
    buf.writeByte(4);
    buf.writeByte(0x04); // disposal method: do not dispose
    buf.writeU16(delayCs);
    buf.writeByte(0x00); // transparent color index (unused)
    buf.writeByte(0x00); // terminator

    // Image Descriptor with Local Color Table (256 colors -> 0x87)
    buf.writeByte(0x2c);
    buf.writeU16(0);
    buf.writeU16(0);
    buf.writeU16(width);
    buf.writeU16(height);
    buf.writeByte(0x87); // Local Color Table flag=1, size=2^(7+1)=256
    buf.writeBytes(palette);
    buf.writeBytes(lzw);

    options.onProgress?.(Math.round(((i + 1) / frames.length) * 100));
    // Yield to UI thread on Android/mobile so page stays responsive
    if (frames.length > 1) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // GIF Trailer
  buf.writeByte(0x3b);
  const bytes = buf.toUint8Array();
  const blob = new Blob([bytes], { type: 'image/gif' });
  const dataUrl = await uint8ToDataUrl(bytes, 'image/gif');

  return {
    blob,
    dataUrl,
    sizeBytes: bytes.byteLength,
    width,
    height,
    frameCount: frames.length,
    delayMs: delayCs * 10,
  };
}

// ---------- Website Image Scraper & CORS-safe fetcher ----------
export async function scrapeImagesFromWebsite(targetUrl: string): Promise<{
  sourceUrl: string;
  pageTitle: string;
  images: ScrapedWebsiteImage[];
}> {
  const cleanUrl = targetUrl.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Enter a full website link starting with https:// or http://');
  }

  const res = await fetch('/api/scrape-images', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: cleanUrl }),
  });

  const json = (await res.json()) as {
    sourceUrl?: string;
    pageTitle?: string;
    images?: ScrapedWebsiteImage[];
    error?: string;
  };

  if (!res.ok) {
    throw new Error(json.error || 'Could not scan images from that website.');
  }

  return {
    sourceUrl: json.sourceUrl || cleanUrl,
    pageTitle: json.pageTitle || '',
    images: Array.isArray(json.images) ? json.images : [],
  };
}

export async function fetchImageDataUrlProxy(imageUrl: string): Promise<{
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
}> {
  const res = await fetch('/api/fetch-image-data', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: imageUrl }),
  });
  const json = (await res.json()) as {
    dataUrl?: string;
    mimeType?: string;
    sizeBytes?: number;
    error?: string;
  };
  if (!res.ok || !json.dataUrl) {
    throw new Error(json.error || 'Failed to import image from website.');
  }
  return {
    dataUrl: json.dataUrl,
    mimeType: json.mimeType || 'image/jpeg',
    sizeBytes: json.sizeBytes || 0,
  };
}

// ---------- Intelligent Bio HTML Auto-Arranger ----------
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function summarizeLines(raw: string, maxChars: number): string {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/^[#>*\s]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars).trimEnd()}…`;
}

export interface AutoArrangeTheme {
  id: 'editorial-dark' | 'tactical-metal' | 'dossier-cream' | 'neon-cyber' | 'soft-rose';
  label: string;
}

export const AUTO_ARRANGE_THEMES: AutoArrangeTheme[] = [
  { id: 'editorial-dark', label: 'Midnight Editorial' },
  { id: 'tactical-metal', label: 'Tactical Metal' },
  { id: 'dossier-cream', label: 'Dossier Cream' },
  { id: 'neon-cyber', label: 'Cyber Glow' },
  { id: 'soft-rose', label: 'Soft Scrapbook' },
];

export function buildAutoArrangedBioHtml(
  draft: JanitorBotDraft,
  slots: JanitorMediaSlot[],
  themeId: AutoArrangeTheme['id'] = 'editorial-dark',
  mode: JanitorBioDesignMode = 'bio-html'
): { html: string; css: string } {
  const title = escapeHtml((draft.title || 'Character Showcase').trim());
  const chatName = escapeHtml((draft.chatName || 'Narrator').trim());
  const concepts = (draft.concepts || []).slice(0, 6);
  const bioText = (draft.bio || draft.idea || '').trim();
  const personalityText = (draft.personality || '').trim();
  const scenarioText = (draft.scenario || '').trim();

  // Separate slots into hero (SLOT_1), featured GIF/highlight, and remaining gallery items
  const populatedIndices = slots
    .map((s, idx) => ({ slot: s, idx, hasMedia: Boolean(s.url.trim() || s.previewDataUrl) }))
    .filter((x) => x.hasMedia);

  const ordered = populatedIndices.length > 0 ? populatedIndices : slots.map((s, idx) => ({ slot: s, idx, hasMedia: false }));

  const isGifSlot = (s: JanitorMediaSlot) =>
    /\.gif(\?|$)/i.test(s.url) ||
    /^data:image\/gif/i.test(s.previewDataUrl || '') ||
    /\bgif\b/i.test(s.label);

  const gifEntry = ordered.find((x) => isGifSlot(x.slot));
  const heroEntry = ordered.find((x) => x.idx !== gifEntry?.idx) || ordered[0];
  const galleryEntries = ordered.filter(
    (x) => x.idx !== heroEntry?.idx && x.idx !== gifEntry?.idx
  );

  // Extract up to 2 short card highlights from personality
  const personalitySections = personalityText
    .split(/\n\s*---+\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const cardOneText = escapeHtml(
    summarizeLines(
      personalitySections[0] || bioText || 'Custom character profile crafted with interactive sections.',
      190
    )
  );
  const cardTwoText = escapeHtml(
    summarizeLines(
      personalitySections[1] || scenarioText || 'Explore every collapsible drawer below for lore, dynamics, and opening hooks.',
      190
    )
  );

  const palettes = {
    'editorial-dark': {
      outerBg: 'linear-gradient(160deg,#0f172a 0%,#111827 55%,#1e1b4b 100%)',
      outerBorder: '#334155',
      cardBg: 'rgba(15,23,42,0.88)',
      cardBorder: 'rgba(148,163,184,0.28)',
      text: '#f1f5f9',
      muted: '#94a3b8',
      accent: '#38bdf8',
      accentSoft: 'rgba(56,189,248,0.14)',
      tagText: '#7dd3fc',
      stripe: 'repeating-linear-gradient(135deg,#38bdf8 0px,#38bdf8 8px,transparent 8px,transparent 18px)',
    },
    'tactical-metal': {
      outerBg: 'repeating-linear-gradient(90deg,rgba(255,255,255,0.015) 0px,rgba(255,255,255,0.015) 1px,transparent 1px,transparent 3px),linear-gradient(165deg,#171b22 0%,#0b0d11 55%,#141013 100%)',
      outerBorder: 'rgba(239,68,68,0.52)',
      cardBg: 'rgba(18,22,28,0.92)',
      cardBorder: 'rgba(255,255,255,0.12)',
      text: '#f1f5f9',
      muted: '#94a3b8',
      accent: '#ef4444',
      accentSoft: 'rgba(220,38,38,0.16)',
      tagText: '#fca5a5',
      stripe: 'linear-gradient(90deg,transparent 0%,rgba(239,68,68,0.9) 50%,transparent 100%)',
    },
    'dossier-cream': {
      outerBg: 'linear-gradient(180deg,#5c0d0d 0%,#260707 100%)',
      outerBorder: '#8c2424',
      cardBg: '#f5efe0',
      cardBorder: '#1f4d36',
      text: '#231f20',
      muted: '#57534e',
      accent: '#7a1c1c',
      accentSoft: 'rgba(31,77,54,0.12)',
      tagText: '#1f4d36',
      stripe: 'repeating-linear-gradient(135deg,#8c1d1d 0px,#8c1d1d 10px,#f5efe0 10px,#f5efe0 20px,#1f5137 20px,#1f5137 30px)',
    },
    'neon-cyber': {
      outerBg: 'linear-gradient(155deg,#070913 0%,#120a24 100%)',
      outerBorder: '#22d3ee',
      cardBg: 'rgba(15,23,42,0.86)',
      cardBorder: 'rgba(34,211,238,0.42)',
      text: '#e2e8f0',
      muted: '#94a3b8',
      accent: '#ec4899',
      accentSoft: 'rgba(236,72,153,0.16)',
      tagText: '#67e8f9',
      stripe: 'repeating-linear-gradient(90deg,#22d3ee 0px,#22d3ee 14px,#ec4899 14px,#ec4899 28px)',
    },
    'soft-rose': {
      outerBg: '#fff8f3',
      outerBorder: '#e7c6b8',
      cardBg: '#ffffff',
      cardBorder: '#e2b5a8',
      text: '#4a372f',
      muted: '#8c6d62',
      accent: '#9d4e4e',
      accentSoft: 'rgba(244,162,158,0.22)',
      tagText: '#9d4e4e',
      stripe: 'repeating-linear-gradient(135deg,#f4a29e 0px,#f4a29e 8px,#fff8f3 8px,#fff8f3 16px)',
    },
  };

  const p = palettes[themeId];
  const heroHtml = heroEntry
    ? `<img src="{{SLOT_${heroEntry.idx + 1}}}" alt="${escapeHtml(heroEntry.slot.label || title)}" style="width:100%;max-height:280px;object-fit:cover;border-radius:12px;border:1.5px solid ${p.accent};display:block;margin:0 auto 12px auto;" />`
    : '';

  const tagsHtml = concepts.length
    ? `<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:10px 0 4px 0;">${concepts
        .map(
          (t) =>
            `<span style="display:inline-block;padding:3px 9px;border-radius:99px;background:${p.accentSoft};color:${p.tagText};border:1px solid ${p.cardBorder};font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;">${escapeHtml(t)}</span>`
        )
        .join('')}</div>`
    : '';

  const gifHtml = gifEntry
    ? `<div style="margin:12px 0;background:${p.cardBg};border:1.5px dashed ${p.accent};border-radius:12px;padding:10px;text-align:center;">
    <div style="font-size:10px;font-weight:800;letter-spacing:1.6px;color:${p.accent};text-transform:uppercase;margin-bottom:6px;">ANIMATED HIGHLIGHT</div>
    <img src="{{SLOT_${gifEntry.idx + 1}}}" alt="${escapeHtml(gifEntry.slot.label || 'GIF')}" style="width:100%;max-height:240px;object-fit:cover;border-radius:8px;display:block;margin:0 auto;" />
  </div>`
    : '';

  const galleryHtml = galleryEntries.length
    ? `<details open style="margin-top:10px;background:${p.cardBg};border:1px solid ${p.cardBorder};border-radius:12px;padding:10px 12px;">
    <summary style="cursor:pointer;font-weight:700;font-size:12px;letter-spacing:0.8px;color:${p.tagText};text-transform:uppercase;">GALLERY (${galleryEntries.length})</summary>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;justify-content:center;">
      ${galleryEntries
        .map(
          (g) =>
            `<div style="flex:1 1 135px;max-width:220px;border-radius:10px;overflow:hidden;border:1px solid ${p.cardBorder};">
        <img src="{{SLOT_${g.idx + 1}}}" alt="${escapeHtml(g.slot.label)}" style="width:100%;height:130px;object-fit:cover;display:block;" />
        <div style="padding:5px 7px;font-size:10px;font-weight:600;color:${p.muted};text-align:center;">${escapeHtml(g.slot.label.replace(/^SLOT_\d+\s*·?\s*/i, '') || `Photo ${g.idx + 1}`)}</div>
      </div>`
        )
        .join('\n      ')}
    </div>
  </details>`
    : '';

  const bioDrawer = bioText
    ? `<details style="margin-top:8px;background:${p.cardBg};border:1px solid ${p.cardBorder};border-radius:12px;padding:10px 12px;">
    <summary style="cursor:pointer;font-weight:700;font-size:12px;letter-spacing:0.8px;color:${p.tagText};text-transform:uppercase;">FULL PREMISE &amp; HOOK</summary>
    <p style="margin:8px 0 0 0;font-size:13px;line-height:1.55;color:${p.text};white-space:pre-wrap;">${escapeHtml(bioText.slice(0, 1200))}</p>
  </details>`
    : '';

  const scenarioDrawer = scenarioText
    ? `<details style="margin-top:8px;background:${p.cardBg};border:1px solid ${p.cardBorder};border-radius:12px;padding:10px 12px;">
    <summary style="cursor:pointer;font-weight:700;font-size:12px;letter-spacing:0.8px;color:${p.tagText};text-transform:uppercase;">OPENING RULES &amp; SCENARIO</summary>
    <p style="margin:8px 0 0 0;font-size:12px;line-height:1.5;color:${p.muted};white-space:pre-wrap;">${escapeHtml(scenarioText.slice(0, 900))}</p>
  </details>`
    : '';

  const introSummary = escapeHtml(
    summarizeLines(bioText || 'Interactive character showcase neatly arranged with images, highlights, and collapsible drawers.', 240)
  );

  const html = `<div class="jai-auto-card" style="max-width:520px;margin:0 auto;padding:14px;background:${p.outerBg};border:2px solid ${p.outerBorder};border-radius:16px;font-family:system-ui,-apple-system,sans-serif;color:${p.text};">
  <div style="background:${p.cardBg};border:1.5px solid ${p.cardBorder};border-radius:12px;padding:14px;text-align:center;">
    ${heroHtml}
    <div style="display:inline-block;padding:5px 14px;border-radius:99px;background:${p.accentSoft};border:1px solid ${p.accent};color:${p.tagText};font-size:10px;font-weight:800;letter-spacing:1.8px;text-transform:uppercase;">${chatName}</div>
    <h2 style="margin:8px 0 6px 0;font-size:20px;line-height:1.25;font-weight:800;color:${p.text};">${title}</h2>
    <p style="margin:0;font-size:13px;line-height:1.55;color:${p.muted};">${introSummary}</p>
    ${tagsHtml}
  </div>

  <div style="height:6px;margin:12px 0;border-radius:99px;background:${p.stripe};"></div>

  ${gifHtml}

  <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:8px;">
    <div style="flex:1 1 200px;background:${p.cardBg};border:1px solid ${p.cardBorder};border-radius:10px;padding:11px;">
      <div style="font-size:10px;font-weight:800;letter-spacing:1.2px;color:${p.accent};margin-bottom:4px;text-transform:uppercase;">PROFILE SNAPSHOT</div>
      <div style="font-size:12px;line-height:1.48;color:${p.text};">${cardOneText}</div>
    </div>
    <div style="flex:1 1 200px;background:${p.cardBg};border:1px solid ${p.cardBorder};border-radius:10px;padding:11px;">
      <div style="font-size:10px;font-weight:800;letter-spacing:1.2px;color:${p.tagText};margin-bottom:4px;text-transform:uppercase;">STORY DYNAMICS</div>
      <div style="font-size:12px;line-height:1.48;color:${p.text};">${cardTwoText}</div>
    </div>
  </div>

  ${galleryHtml}
  ${bioDrawer}
  ${scenarioDrawer}
</div>`;

  const css =
    mode === 'profile-css'
      ? themeId === 'tactical-metal'
        ? `@keyframes tacGlideUp {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes tacCrimsonBreath {
  0%, 100% { box-shadow: 0 0 14px rgba(220,38,38,0.22), inset 0 1px 0 rgba(255,255,255,0.08); }
  50% { box-shadow: 0 0 28px rgba(239,68,68,0.44), inset 0 1px 0 rgba(255,255,255,0.14); }
}
.jai-auto-card {
  position: relative;
  overflow: hidden;
  animation: tacGlideUp 380ms cubic-bezier(0.16,1,0.3,1) both, tacCrimsonBreath 3.6s ease-in-out infinite;
}
.jai-auto-card::after {
  content: '';
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 0;
  height: 2px;
  background: linear-gradient(90deg,transparent,#ef4444,#ff6b6b,#ef4444,transparent);
  box-shadow: 0 0 10px rgba(239,68,68,0.85);
  transform: scaleX(0);
  transform-origin: center;
  transition: transform 320ms cubic-bezier(0.16,1,0.3,1);
}
.jai-auto-card:hover::after,
.jai-auto-card:focus-within::after {
  transform: scaleX(1);
}`
        : `@keyframes jaiAutoPulse {
  0%, 100% { box-shadow: 0 0 14px rgba(56,189,248,0.22); }
  50% { box-shadow: 0 0 26px rgba(236,72,153,0.34); }
}
.jai-auto-card {
  animation: jaiAutoPulse 3.6s ease-in-out infinite;
}`
      : '';

  return { html, css };
}
