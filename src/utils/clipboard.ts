export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to legacy textarea selection copy (essential in Android WebViews / HTTP contexts)
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export interface DetectedApiKeyItem {
  label: string;
  key: string;
  masked: string;
}

function maskKeyPreview(key: string): string {
  if (key.length <= 12) return `${key.slice(0, 4)}••••`;
  return `${key.slice(0, 8)}••••${key.slice(-4)}`;
}

const KNOWN_KEY_PREFIX_RE =
  /\b(sk-(?:or-v1-|ant-|proj-|svcacct-)?[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9_-]{16,}|nvapi-[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9_-]{16,}|csk-[A-Za-z0-9_-]{16,}|ms-[A-Za-z0-9-]{16,})\b/g;

const KEY_ASSIGNMENT_RE =
  /(?:["']?(?:api[_-]?key|apikey|access[_-]?token|auth[_-]?token|secret[_-]?key|bearer|key)["']?\s*[:=]\s*["']?)([A-Za-z0-9_.-]{16,})(?:["']?)/gi;

const PLACEHOLDER_KEY_RE =
  /^(?:your[_-]?(?:api[_-]?)?key(?:[_-]?here)?|replace[_-]?(?:me|with[_-]?key)|example[_-]?key|placeholder|undefined|null|none|changeme|insert[_-]?key|test[_-]?key|sample[_-]?key|x{6,}|\*{6,})$/i;

export function extractApiKeysFromText(content: string): DetectedApiKeyItem[] {
  if (!content || content.length > 500_000) return [];
  const seen = new Set<string>();
  const results: DetectedApiKeyItem[] = [];

  const pushKey = (rawKey: string, labelHint?: string) => {
    const clean = rawKey.trim();
    if (!clean || clean.length < 14 || seen.has(clean) || PLACEHOLDER_KEY_RE.test(clean)) {
      return;
    }
    if (/^https?:\/\//i.test(clean)) return;
    seen.add(clean);

    let label = labelHint || 'API Key';
    if (clean.startsWith('sk-or-')) label = 'OpenRouter';
    else if (clean.startsWith('sk-ant-')) label = 'Anthropic';
    else if (clean.startsWith('AIza')) label = 'Gemini';
    else if (clean.startsWith('gsk_')) label = 'Groq';
    else if (clean.startsWith('xai-')) label = 'xAI';
    else if (clean.startsWith('nvapi-')) label = 'NVIDIA';
    else if (clean.startsWith('hf_')) label = 'HuggingFace';
    else if (clean.startsWith('csk-')) label = 'Cerebras';
    else if (clean.startsWith('sk-')) label = 'API Key';

    results.push({
      label,
      key: clean,
      masked: maskKeyPreview(clean),
    });
  };

  for (const m of content.matchAll(KNOWN_KEY_PREFIX_RE)) {
    if (m[1]) pushKey(m[1]);
  }

  for (const m of content.matchAll(KEY_ASSIGNMENT_RE)) {
    if (m[1]) pushKey(m[1]);
  }

  return results.slice(0, 20);
}
