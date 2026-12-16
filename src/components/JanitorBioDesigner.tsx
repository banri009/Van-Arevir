import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Highlight } from 'prism-react-renderer';
import {
  ArrowUp,
  Check,
  ClipboardPaste,
  Code2,
  Copy,
  Eye,
  ImagePlus,
  LayoutTemplate,
  Moon,
  Palette,
  Pencil,
  Plus,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  ChatMessage,
  JanitorBioDesignMode,
  JanitorBotDraft,
  JanitorMediaSlot,
  MessageAttachment,
} from '../types/chat';
import { compressImageFile, getShortModelName, sendChatRequest } from '../utils/aiClient';
import { copyTextToClipboard } from '../utils/clipboard';
import { SYNTAX_THEMES } from '../utils/syntaxThemes';
import { ArevirSmileyAvatar } from './ArevirSmileyAvatar';

interface JanitorBioDesignerProps {
  draft: JanitorBotDraft;
  settings: AppSettings;
  onPatchDraft: (patch: Partial<JanitorBotDraft>) => void;
  onOpenSettings: () => void;
}

type DesignerMobilePane = 'chat' | 'preview' | 'pics' | 'code';
type PreviewBgMode = 'janitor-dark' | 'light';

interface DesignerChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageUrl?: string;
  appliedCode?: boolean;
  error?: string;
}

const DEFAULT_MEDIA_SLOTS: JanitorMediaSlot[] = [
  { id: 'slot-1', label: 'SLOT_1 · Main Banner / Cover', url: '' },
  { id: 'slot-2', label: 'SLOT_2 · Character / ID Photo', url: '' },
  { id: 'slot-3', label: 'SLOT_3 · Extra Character / Art', url: '' },
];

function makeSlotPlaceholderSvg(label: string): string {
  const safe = label.replace(/[<>&"']/g, '').slice(0, 26) || 'Image Slot';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340" viewBox="0 0 600 340"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient></defs><rect width="600" height="340" rx="16" fill="url(#g)"/><rect x="14" y="14" width="572" height="312" rx="12" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2" stroke-dasharray="8 6"/><text x="300" y="162" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="22" font-weight="700">${safe}</text><text x="300" y="196" text-anchor="middle" fill="#64748b" font-family="monospace" font-size="14">Upload a photo or paste URL in Pics tab</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildStarterTemplates(draft: JanitorBotDraft): Array<{
  id: string;
  name: string;
  subtitle: string;
  mode: JanitorBioDesignMode;
  html: string;
  css: string;
}> {
  const title = (draft.title || 'Character Dossier').replace(/[<>]/g, '');
  const chatName = (draft.chatName || 'Narrator').replace(/[<>]/g, '');
  const hook =
    (draft.bio || draft.idea || 'Custom interactive Janitor AI character card with collapsible lore drawers.')
      .replace(/[<>]/g, '')
      .slice(0, 220);

  return [
    {
      id: 'dossier',
      name: 'Personnel Dossier & Toggles',
      subtitle: 'Framed cards, tilted ID badge & <details> tabs',
      mode: 'bio-html',
      css: '',
      html: `<div style="max-width:520px;margin:0 auto;padding:14px;background:linear-gradient(180deg,#5c0d0d 0%,#260707 100%);border:2px solid #8c2424;border-radius:16px;font-family:Georgia,serif;color:#f5efe6;">
  <div style="background:#f5efe0;color:#231f20;border-radius:12px;padding:14px;border:2px dashed #1f4d36;text-align:center;">
    <img src="{{SLOT_1}}" alt="${title}" style="width:100%;max-height:280px;object-fit:cover;border-radius:10px;border:2px solid #7a1c1c;display:block;margin:0 auto 12px auto;" />
    <div style="display:inline-block;background:#f5efe0;border:2px solid #1f4d36;border-radius:10px;padding:10px 18px;transform:rotate(-2deg);box-shadow:0 6px 14px rgba(0,0,0,0.22);margin:6px auto 12px auto;">
      <div style="font-size:10px;letter-spacing:2px;font-weight:700;color:#1f4d36;text-transform:uppercase;">OFFICIAL FILE</div>
      <div style="font-size:20px;font-weight:800;color:#111827;margin:2px 0;">${chatName}</div>
      <div style="font-size:11px;letter-spacing:1.2px;color:#7a1c1c;font-weight:700;">${title}</div>
    </div>
    <p style="font-size:14px;line-height:1.55;color:#2c2520;margin:8px 0 0 0;font-family:system-ui,sans-serif;">${hook}</p>
  </div>

  <div style="height:10px;margin:14px 0;border-radius:99px;background:repeating-linear-gradient(135deg,#8c1d1d 0px,#8c1d1d 10px,#f5efe0 10px,#f5efe0 20px,#1f5137 20px,#1f5137 30px);"></div>

  <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
    <div style="flex:1 1 200px;background:#f5efe0;color:#231f20;border-radius:10px;padding:12px;border:1px solid #d6cbb8;">
      <div style="font-size:11px;font-weight:800;letter-spacing:1.2px;color:#7a1c1c;margin-bottom:4px;">WEAKNESSES</div>
      <div style="font-size:13px;line-height:1.45;font-family:system-ui,sans-serif;">Overthinks small details, gets flustered when praised directly, refuses to admit when tired.</div>
    </div>
    <div style="flex:1 1 200px;background:#f5efe0;color:#231f20;border-radius:10px;padding:12px;border:1px solid #d6cbb8;">
      <div style="font-size:11px;font-weight:800;letter-spacing:1.2px;color:#1f4d36;margin-bottom:4px;">AROUND SOMEONE THEY LIKE</div>
      <div style="font-size:13px;line-height:1.45;font-family:system-ui,sans-serif;">Finds excuses to stay nearby, pretends to inspect shelves, speaks a little too fast.</div>
    </div>
  </div>

  <details style="margin-bottom:8px;background:#1f4d36;border:1.5px dashed #d7e3d4;border-radius:10px;padding:10px 12px;color:#f5efe6;font-family:monospace;">
    <summary style="cursor:pointer;font-weight:700;letter-spacing:1px;font-size:13px;">FILE ADDENDUM: FIRST SCENARIO</summary>
    <div style="margin-top:8px;padding:10px;background:#f5efe0;color:#1f2937;border-radius:8px;font-family:system-ui,sans-serif;font-size:13px;line-height:1.5;">
      Late shift begins in a snowstorm. Tap any section above or ask the Design AI to customize every line for your story!
    </div>
  </details>

  <details style="margin-bottom:8px;background:#6b1414;border:1.5px dashed #f3d5d5;border-radius:10px;padding:10px 12px;color:#f5efe6;font-family:monospace;">
    <summary style="cursor:pointer;font-weight:700;letter-spacing:1px;font-size:13px;">SIDE CHARACTERS &amp; GALLERY</summary>
    <div style="margin-top:8px;padding:10px;background:#f5efe0;color:#1f2937;border-radius:8px;font-family:system-ui,sans-serif;font-size:13px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
      <img src="{{SLOT_2}}" alt="Side Character" style="width:84px;height:84px;object-fit:cover;border-radius:8px;border:2px solid #1f4d36;" />
      <div style="flex:1 1 180px;">
        <div style="font-weight:800;color:#7a1c1c;">CO-STAR CARD</div>
        <div style="font-size:12px;margin-top:2px;">Add alternate appearances, crew members, or story notes inside toggle drawers.</div>
      </div>
    </div>
  </details>
</div>`,
    },
    {
      id: 'cyberpunk',
      name: 'Neon Cyber Profile (Animated)',
      subtitle: 'Moving glowing border & HUD toggle drawers',
      mode: 'profile-css',
      css: `@keyframes pulseGlow {
  0%, 100% { box-shadow: 0 0 14px rgba(34,211,238,0.32), 0 0 28px rgba(236,72,153,0.18); }
  50% { box-shadow: 0 0 24px rgba(34,211,238,0.62), 0 0 42px rgba(236,72,153,0.36); }
}
@keyframes floatBadge {
  0%, 100% { transform: translateY(0px) rotate(-1.5deg); }
  50% { transform: translateY(-4px) rotate(1.5deg); }
}
.jai-cyber-wrap {
  max-width: 520px;
  margin: 0 auto;
  padding: 16px;
  border-radius: 18px;
  background: linear-gradient(155deg, #070913 0%, #110a1f 100%);
  border: 1.5px solid #22d3ee;
  color: #e2e8f0;
  font-family: system-ui, -apple-system, sans-serif;
  animation: pulseGlow 3.2s ease-in-out infinite;
}
.jai-cyber-badge {
  display: inline-block;
  padding: 6px 14px;
  border-radius: 10px;
  border: 1px solid #ec4899;
  background: rgba(236,72,153,0.14);
  color: #f9a8d4;
  font-family: monospace;
  font-size: 12px;
  font-weight: 700;
  animation: floatBadge 4s ease-in-out infinite;
}`,
      html: `<div class="jai-cyber-wrap">
  <img src="{{SLOT_1}}" alt="${title}" style="width:100%;max-height:260px;object-fit:cover;border-radius:12px;border:1px solid rgba(34,211,238,0.45);display:block;margin-bottom:12px;" />
  <div style="text-align:center;margin-bottom:12px;">
    <span class="jai-cyber-badge">${chatName}</span>
    <h2 style="margin:10px 0 4px 0;font-size:20px;color:#67e8f9;letter-spacing:0.5px;">${title}</h2>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#cbd5e1;">${hook}</p>
  </div>
  <details style="margin-top:10px;background:rgba(15,23,42,0.85);border:1px solid rgba(34,211,238,0.35);border-radius:12px;padding:10px 12px;">
    <summary style="cursor:pointer;font-weight:700;color:#22d3ee;font-size:13px;font-family:monospace;">▶ CHARACTER DATA &amp; TRIGGERS</summary>
    <p style="margin:8px 0 0 0;font-size:13px;line-height:1.5;color:#e2e8f0;">Animated Profile CSS works great on your Janitor Creator Profile or CSS preview. Switch to Bio HTML mode anytime for strict inline Bio compatibility.</p>
  </details>
  <details style="margin-top:8px;background:rgba(15,23,42,0.85);border:1px solid rgba(236,72,153,0.4);border-radius:12px;padding:10px 12px;">
    <summary style="cursor:pointer;font-weight:700;color:#f472b6;font-size:13px;font-family:monospace;">▶ GALLERY &amp; ALT SCENES</summary>
    <div style="display:flex;gap:10px;margin-top:8px;align-items:center;">
      <img src="{{SLOT_2}}" alt="Alt" style="width:76px;height:76px;object-fit:cover;border-radius:10px;border:1px solid #ec4899;" />
      <div style="font-size:12px;color:#cbd5e1;">Swap SLOT_2 and SLOT_3 in Pics tab to preview your own artwork!</div>
    </div>
  </details>
</div>`,
    },
    {
      id: 'pastel',
      name: 'Soft Scrapbook Card',
      subtitle: 'Cozy diary paper with ribbon tape & checklists',
      mode: 'bio-html',
      css: '',
      html: `<div style="max-width:500px;margin:0 auto;padding:16px;background:#fff8f3;border:2px solid #e7c6b8;border-radius:18px;color:#4a372f;font-family:system-ui,sans-serif;">
  <div style="width:110px;height:18px;background:rgba(244,162,158,0.55);margin:-24px auto 10px auto;border-radius:4px;transform:rotate(-2deg);"></div>
  <img src="{{SLOT_1}}" alt="${title}" style="width:100%;max-height:240px;object-fit:cover;border-radius:14px;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(74,55,47,0.12);display:block;margin-bottom:12px;" />
  <div style="text-align:center;">
    <div style="font-size:19px;font-weight:800;color:#9d4e4e;">${title}</div>
    <div style="font-size:12px;color:#8c6d62;margin-top:2px;">Featuring ${chatName}</div>
    <p style="font-size:13px;line-height:1.55;margin:10px 0 12px 0;">${hook}</p>
  </div>
  <details style="background:#ffffff;border:1.5px dashed #e2b5a8;border-radius:12px;padding:10px 12px;margin-bottom:8px;">
    <summary style="cursor:pointer;font-weight:700;font-size:13px;color:#9d4e4e;">Open Secret Notes</summary>
    <p style="margin:8px 0 0 0;font-size:13px;line-height:1.5;">Pure inline HTML + &lt;details&gt; toggles—ready to copy directly into Janitor AI Bio → HTML.</p>
  </details>
</div>`,
    },
  ];
}

function stripUnsafeScripts(raw: string): string {
  return raw.replace(/<script\b[\s\S]*?(?:<\/script>|$)/gi, '').trim();
}

function extractBioCode(raw: string): { html: string; css: string } | null {
  const htmlMatch = raw.match(/```(?:html|htm)\s*\n([\s\S]*?)```/i);
  const cssMatch = raw.match(/```css\s*\n([\s\S]*?)```/i);

  if (htmlMatch?.[1] || cssMatch?.[1]) {
    let html = stripUnsafeScripts(htmlMatch?.[1] || '');
    let css = cssMatch?.[1]?.trim() || '';

    // If user didn't output a separate css block but embedded <style> inside HTML, split cleanly
    if (!css && html) {
      const styleTagMatch = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/i);
      if (styleTagMatch) {
        css = styleTagMatch[1].trim();
        html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').trim();
      }
    }

    return { html, css };
  }

  // Fallback raw HTML snippet
  const tagIdx = raw.search(/<(?:div|section|details|p|table|article)\b/i);
  if (tagIdx !== -1) {
    return { html: stripUnsafeScripts(raw.slice(tagIdx)), css: '' };
  }

  return null;
}

function resolveSlots(
  html: string,
  slots: JanitorMediaSlot[],
  forCopy: boolean
): { resolved: string; missingWebUrlLabels: string[] } {
  let out = html;
  const missingWebUrlLabels: string[] = [];

  slots.forEach((slot, idx) => {
    const token = `{{SLOT_${idx + 1}}}`;
    const hasToken = out.includes(token);
    const webUrl = slot.url.trim();
    const previewUrl = slot.previewDataUrl || '';

    if (forCopy) {
      if (hasToken && !webUrl) {
        missingWebUrlLabels.push(`SLOT_${idx + 1}`);
      }
      const replacement = webUrl || `https://ella.janitorai.com/REPLACE_WITH_SLOT_${idx + 1}.webp`;
      out = out.split(token).join(replacement);
    } else {
      const replacement = webUrl || previewUrl || makeSlotPlaceholderSvg(`SLOT_${idx + 1}`);
      out = out.split(token).join(replacement);
    }
  });

  return { resolved: out, missingWebUrlLabels };
}

function buildDesignSystemPrompt(
  mode: JanitorBioDesignMode,
  slots: JanitorMediaSlot[],
  draft: JanitorBotDraft,
  includeBotLore: boolean
): string {
  const slotSummary = slots
    .map(
      (s, i) =>
        `- \`{{SLOT_${i + 1}}}\` (${s.label})${s.url.trim() ? ` -> use exact URL: ${s.url.trim()}` : ' -> placeholder token {{SLOT_' + (i + 1) + '}}'}`
    )
    .join('\n');

  const loreContext = includeBotLore
    ? `\nACTIVE BOT LORE TO DESIGN AROUND:
- Title: ${draft.title || '(Untitled Bot)'}
- Chat Name: ${draft.chatName || '(Narrator)'}
- Premise / Idea: ${draft.idea || '(None)'}
- Bio Summary: ${draft.bio ? draft.bio.slice(0, 600) : '(None)'}
- Personality Highlights: ${draft.personality ? draft.personality.slice(0, 700) : '(None)'}
- Scenario: ${draft.scenario ? draft.scenario.slice(0, 500) : '(None)'}`
    : '';

  const modeRules =
    mode === 'bio-html'
      ? `TARGET FORMAT: JANITOR AI BOT BIO HTML (STRICT):
1. Return ONE fenced \`\`\`html code block containing ONLY the bio body fragment (NO <!DOCTYPE>, <html>, <head>, <body>, and NEVER any <script> tags!).
2. Use INLINE \`style="..."\` attributes on tags rather than a \`<style>\` block, because Janitor AI's Bio HTML box strips \`<style>\` and \`<script>\`.
3. For toggle-down / collapsible sections, ALWAYS use pure HTML \`<details>\` and \`<summary style="...">\` tags!
4. Design mobile-first (max-width: 520px; margin: 0 auto) with rich visual touches: framed borders (dashed/solid), striped CSS \`repeating-linear-gradient\` dividers, tilted badge cards (\`transform: rotate(-2deg)\`), flexbox multi-column info cards (\`display:flex;flex-wrap:wrap;gap:10px\`), character roster cards with thumbnails, and clean contrast.`
      : `TARGET FORMAT: JANITOR PROFILE / ANIMATED CSS + HTML:
1. Return a \`\`\`html code block (fragment ONLY, NO <!DOCTYPE>, NO <script>) AND a \`\`\`css code block containing animations (\`@keyframes\`, glowing/floating cards, hover tilts, striped borders, custom scrollbars).
2. Always use \`<details>\` and \`<summary>\` tags for collapsible toggle-down drawers (never JavaScript).
3. Keep layout mobile-friendly (max-width: 520px; margin: 0 auto).`;

  return `You are an elite Janitor AI Character Bio & CSS Page Designer.
${modeRules}

IMAGE SLOTS AVAILABLE (embed these exact tokens or URLs inside <img src="..."> tags):
${slotSummary}
${loreContext}

When updating an existing design, ALWAYS output the COMPLETE updated \`\`\`html (and \`\`\`css if in Profile CSS mode) so the Live Preview renders the whole card immediately. Keep explanations brief (1-3 sentences).`;
}

export const JanitorBioDesigner: React.FC<JanitorBioDesignerProps> = ({
  draft,
  settings,
  onPatchDraft,
  onOpenSettings,
}) => {
  const [pane, setPane] = useState<DesignerMobilePane>('chat');
  const [designMode, setDesignMode] = useState<JanitorBioDesignMode>(
    draft.bioDesignMode || 'bio-html'
  );
  const [previewBg, setPreviewBg] = useState<PreviewBgMode>('janitor-dark');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [includeBotLore, setIncludeBotLore] = useState(true);

  const slots: JanitorMediaSlot[] = useMemo(
    () =>
      draft.bioMediaSlots && draft.bioMediaSlots.length > 0
        ? draft.bioMediaSlots
        : DEFAULT_MEDIA_SLOTS,
    [draft.bioMediaSlots]
  );

  const htmlCode = draft.bioDesignHtml || '';
  const cssCode = draft.bioDesignCss || '';

  const [messages, setMessages] = useState<DesignerChatMessage[]>([]);
  const [promptInput, setPromptInput] = useState('');
  const [refImage, setRefImage] = useState<{ dataUrl: string; mimeType: string; name: string } | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingText, setStreamingText] = useState('');

  const [isEditingCode, setIsEditingCode] = useState(false);
  const [htmlDraft, setHtmlDraft] = useState(htmlCode);
  const [cssDraft, setCssDraft] = useState(cssCode);

  const [copiedHtml, setCopiedHtml] = useState(false);
  const [copiedCss, setCopiedCss] = useState(false);
  const [syncedBioToast, setSyncedBioToast] = useState(false);
  const [notice, setNotice] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const refImgInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ w: 360, h: 520 });

  useEffect(() => {
    setHtmlDraft(draft.bioDesignHtml || '');
    setCssDraft(draft.bioDesignCss || '');
    setDesignMode(draft.bioDesignMode || 'bio-html');
    setIsEditingCode(false);
  }, [draft.id]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setStageSize({ w: Math.max(220, Math.floor(r.width - 16)), h: Math.max(240, Math.floor(r.height - 16)) });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pane, htmlCode]);

  const starterTemplates = useMemo(() => buildStarterTemplates(draft), [draft.title, draft.chatName, draft.bio, draft.idea]);

  const updateSlots = (nextSlots: JanitorMediaSlot[]) => {
    onPatchDraft({ bioMediaSlots: nextSlots });
  };

  const handleLoadStarter = (tplId: string) => {
    const found = starterTemplates.find((t) => t.id === tplId);
    if (!found) return;
    onPatchDraft({
      bioDesignHtml: found.html,
      bioDesignCss: found.css,
      bioDesignMode: found.mode,
    });
    setDesignMode(found.mode);
    setHtmlDraft(found.html);
    setCssDraft(found.css);
    setPane('preview');
  };

  const handleAttachRefPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 1024);
      setRefImage({ dataUrl: compressed.dataUrl, mimeType: compressed.mimeType, name: file.name });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not read image.');
      setTimeout(() => setNotice(''), 2500);
    }
  };

  const handleSlotUploadPhoto = async (slotId: string, file: File) => {
    try {
      const compressed = await compressImageFile(file, 960);
      updateSlots(
        slots.map((s) => (s.id === slotId ? { ...s, previewDataUrl: compressed.dataUrl } : s))
      );
      setNotice('Photo loaded for Live Preview.');
      setTimeout(() => setNotice(''), 2000);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not load image.');
      setTimeout(() => setNotice(''), 2500);
    }
  };

  const handleSendDesignPrompt = async (customText?: string) => {
    const text = (customText ?? promptInput).trim();
    if ((!text && !refImage) || isGenerating) return;

    if (!settings.apiKey.trim()) {
      onOpenSettings();
      return;
    }

    const attachedImg = refImage;
    if (!customText) setPromptInput('');
    setRefImage(null);
    setStreamingText('');

    const userMsg: DesignerChatMessage = {
      id: `jdes-${Date.now()}-u`,
      role: 'user',
      content: text || 'Design a Janitor AI Bio layout matching this reference style.',
      imageUrl: attachedImg?.dataUrl,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);

    setIsGenerating(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const apiMessages: ChatMessage[] = nextHistory.slice(-8).map((m, idx, arr) => {
      const isLast = idx === arr.length - 1 && m.role === 'user';
      let content = m.content;
      if (isLast && htmlCode.trim()) {
        content = `CURRENT DESIGN CODE:\n\`\`\`html\n${htmlCode}\n\`\`\`\n${
          cssCode.trim() ? `\n\`\`\`css\n${cssCode}\n\`\`\`\n` : ''
        }\nUSER REQUEST: ${m.content}`;
      }
      const attachments: MessageAttachment[] | undefined =
        isLast && m.imageUrl
          ? [
              {
                id: 'ref-img',
                kind: 'image',
                name: attachedImg?.name || 'reference.jpg',
                mimeType: attachedImg?.mimeType || 'image/jpeg',
                dataUrl: m.imageUrl,
              },
            ]
          : undefined;
      return {
        id: m.id,
        role: m.role,
        content,
        attachments,
        timestamp: Date.now(),
      };
    });

    const designerSettings: AppSettings = {
      ...settings,
      systemPrompt: buildDesignSystemPrompt(designMode, slots, draft, includeBotLore),
      webSearchEnabled: false,
    };

    try {
      const result = await sendChatRequest(
        apiMessages,
        designerSettings,
        {
          signal: controller.signal,
          onUpdate: (p) => setStreamingText(p.content),
        },
        ''
      );

      const extracted = extractBioCode(result.content);
      if (extracted) {
        onPatchDraft({
          bioDesignHtml: extracted.html || htmlCode,
          bioDesignCss: designMode === 'profile-css' ? extracted.css : '',
          bioDesignMode: designMode,
        });
        setHtmlDraft(extracted.html || htmlCode);
        setCssDraft(designMode === 'profile-css' ? extracted.css : '');
      }

      const cleanText =
        result.content.replace(/```[\s\S]*?```/g, '').trim() ||
        (extracted ? 'Updated your Janitor Bio layout in Live Preview.' : result.content);

      setMessages((prev) => [
        ...prev,
        {
          id: `jdes-${Date.now()}-a`,
          role: 'assistant',
          content: cleanText,
          appliedCode: Boolean(extracted),
        },
      ]);

      if (extracted) {
        setPane('preview');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setMessages((prev) => [
          ...prev,
          {
            id: `jdes-${Date.now()}-e`,
            role: 'assistant',
            content: '',
            error: err instanceof Error ? err.message : 'Design request failed.',
          },
        ]);
      }
    } finally {
      setIsGenerating(false);
      setStreamingText('');
      abortRef.current = null;
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  const previewResolution = useMemo(
    () => resolveSlots(htmlCode, slots, false),
    [htmlCode, slots]
  );

  const copyResolution = useMemo(
    () => resolveSlots(htmlCode, slots, true),
    [htmlCode, slots]
  );

  const previewSrcDoc = useMemo(() => {
    const safeHtml = stripUnsafeScripts(previewResolution.resolved);
    const bg = previewBg === 'janitor-dark' ? '#18191d' : '#f8fafc';
    const fg = previewBg === 'janitor-dark' ? '#f1f5f9' : '#0f172a';
    const safeCss = cssCode.replace(/<\/style/gi, '');
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 12px;
    background: ${bg};
    color: ${fg};
    font-family: system-ui, -apple-system, sans-serif;
    overflow-x: hidden;
  }
  img { max-width: 100%; }
  details summary { cursor: pointer; }
  ${safeCss}
</style>
</head>
<body>${safeHtml}</body>
</html>`;
  }, [previewResolution.resolved, previewBg, cssCode]);

  const copyFinalBioHtml = async () => {
    if (!htmlCode.trim()) return;
    const body = stripUnsafeScripts(copyResolution.resolved);
    const payload =
      designMode === 'profile-css' && cssCode.trim()
        ? `<style>\n${cssCode.trim()}\n</style>\n${body}`
        : body;
    const ok = await copyTextToClipboard(payload);
    if (ok) {
      setCopiedHtml(true);
      setTimeout(() => setCopiedHtml(false), 1800);
      if (copyResolution.missingWebUrlLabels.length > 0) {
        setNotice(
          `Copied! Note: ${copyResolution.missingWebUrlLabels.join(', ')} still need web URLs in Pics before pasting on Janitor.`
        );
        setTimeout(() => setNotice(''), 3800);
      } else {
        setNotice('Janitor Bio HTML copied! Ready to paste into Bio → HTML.');
        setTimeout(() => setNotice(''), 2200);
      }
    }
  };

  const copyCssOnly = async () => {
    if (!cssCode.trim()) return;
    const ok = await copyTextToClipboard(cssCode.trim());
    if (ok) {
      setCopiedCss(true);
      setTimeout(() => setCopiedCss(false), 1800);
    }
  };

  const handleApplyToBotBioField = () => {
    if (!htmlCode.trim()) return;
    const body = stripUnsafeScripts(copyResolution.resolved);
    onPatchDraft({ bio: body });
    setSyncedBioToast(true);
    setTimeout(() => setSyncedBioToast(false), 1800);
  };

  const activeThemeObj = SYNTAX_THEMES[settings.syntaxTheme] || SYNTAX_THEMES.oneDark;
  const landscapeTargetW = 740;
  const landscapeScale =
    orientation === 'landscape' ? Math.min(1, stageSize.w / landscapeTargetW) : 1;

  const renderChatPane = () => (
    <div className="flex flex-col h-full min-h-0 min-w-0 w-full max-w-full overflow-hidden">
      <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-3.5 py-3 space-y-3">
        {messages.length === 0 && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2 apple-card">
              <div className="flex items-center gap-2.5">
                <ArevirSmileyAvatar mode="idle" size="sm" />
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Janitor Bio &amp; CSS Designer
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pick a starter template or describe any aesthetic, attach a reference screenshot, add pics in Pics, and copy into Janitor AI.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBotLore}
                    onChange={(e) => setIncludeBotLore(e.target.checked)}
                    className="rounded accent-[var(--accent-solid)]"
                  />
                  <span>Use lore from active Bot draft ({draft.title.trim() || 'Untitled'})</span>
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 px-1">
                Starter Templates (Tap to Preview Instantly)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {starterTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleLoadStarter(tpl.id)}
                    className="rounded-2xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-3 text-left transition-all active:scale-[0.985] apple-card"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-between gap-1.5">
                      <span className="truncate">{tpl.name}</span>
                      <LayoutTemplate className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      {tpl.subtitle}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                'Design a custom layout from my bot with 3 toggle-down tabs & quote box',
                'Add character roster cards & employee handbook checklist',
                'Make borders glow & add floating badge animations',
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void handleSendDesignPrompt(chip)}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-[var(--accent-border)] text-left"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end min-w-0">
              <div className="max-w-[88%] min-w-0 rounded-[18px] rounded-tr-md bg-[var(--accent-bubble)] border border-[var(--accent-border)] px-3.5 py-2.5 text-xs sm:text-sm text-white space-y-2 break-words [overflow-wrap:anywhere]">
                {m.imageUrl && (
                  <img
                    src={m.imageUrl}
                    alt="Reference"
                    className="max-h-36 rounded-lg border border-white/20 object-cover"
                  />
                )}
                <div className="whitespace-pre-wrap">{m.content}</div>
              </div>
            </div>
          ) : (
            <div key={m.id} className="space-y-1.5 min-w-0">
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {getShortModelName(settings.model)}
              </div>
              {m.error ? (
                <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                  {m.error}
                </div>
              ) : (
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3 text-xs sm:text-sm text-slate-800 dark:text-slate-200 space-y-2 apple-card">
                  <p className="whitespace-pre-wrap break-words leading-relaxed">{m.content}</p>
                  {m.appliedCode && (
                    <button
                      type="button"
                      onClick={() => setPane('preview')}
                      className="min-h-[34px] px-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-xs font-semibold text-[var(--accent-text)] inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Open Live Preview</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        )}

        {isGenerating && (
          <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-[var(--accent-border)] p-3 space-y-2 apple-card">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent-text)]">
              <ArevirSmileyAvatar mode="thinking" size="xs" />
              <span>Designing Janitor Bio HTML...</span>
            </div>
            {streamingText && (
              <pre className="max-h-28 overflow-y-auto text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-pre-wrap break-all [overflow-wrap:anywhere] m-0">
                {streamingText.slice(-450)}
              </pre>
            )}
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Design Chat Composer */}
      <div className="p-2.5 border-t border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#0B0E11]/92 shrink-0 space-y-2">
        {refImage && (
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08]">
            <img
              src={refImage.dataUrl}
              alt="Inspiration"
              className="w-9 h-9 rounded-lg object-cover shrink-0"
            />
            <span className="text-xs text-slate-600 dark:text-slate-300 truncate flex-1">
              Reference: {refImage.name}
            </span>
            <button
              type="button"
              onClick={() => setRefImage(null)}
              className="p-1 text-slate-400 hover:text-rose-500"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <input
          ref={refImgInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleAttachRefPhoto(e)}
        />

        <div className="flex items-end gap-1.5 rounded-2xl bg-slate-50 dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] p-1.5 focus-within:border-[var(--accent-border)]">
          <button
            type="button"
            onClick={() => refImgInputRef.current?.click()}
            title="Attach inspiration screenshot or pic"
            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-[var(--accent-text)] hover:bg-slate-200/60 dark:hover:bg-white/[0.06] flex items-center justify-center shrink-0"
          >
            <ImagePlus className="w-4 h-4" />
          </button>
          <textarea
            rows={2}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSendDesignPrompt();
              }
            }}
            placeholder="Describe style, colors, toggle-down sections, or attach a screenshot..."
            className="flex-1 min-w-0 bg-transparent px-1.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none leading-snug"
          />
          <button
            type="button"
            onClick={() => (isGenerating ? abortRef.current?.abort() : void handleSendDesignPrompt())}
            disabled={!isGenerating && !promptInput.trim() && !refImage}
            aria-label={isGenerating ? 'Stop designing' : 'Send design prompt'}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white flex items-center justify-center shrink-0"
          >
            {isGenerating ? <Square className="w-4 h-4 fill-current" /> : <ArrowUp className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </div>
  );

  const renderPreviewPane = () => (
    <div className="flex flex-col h-full min-h-0 min-w-0 w-full max-w-full overflow-hidden">
      {/* Preview Toolbar */}
      <div className="px-2.5 py-2 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#13181E]/90 flex items-center justify-between gap-1.5 flex-wrap shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setPreviewBg((b) => (b === 'janitor-dark' ? 'light' : 'janitor-dark'))
            }
            className="min-h-[32px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
          >
            {previewBg === 'janitor-dark' ? (
              <Moon className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            )}
            <span>{previewBg === 'janitor-dark' ? 'Janitor Dark' : 'Light'}</span>
          </button>

          <button
            type="button"
            onClick={() => setOrientation((o) => (o === 'portrait' ? 'landscape' : 'portrait'))}
            className="min-h-[32px] px-2.5 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
          >
            <RotateCw
              className={`w-3.5 h-3.5 transition-transform ${
                orientation === 'landscape' ? 'rotate-90' : ''
              }`}
            />
            <span>{orientation === 'landscape' ? 'Wide' : 'Vertical'}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!htmlCode.trim()}
            onClick={handleApplyToBotBioField}
            className="min-h-[32px] px-2.5 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-[11px] font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
          >
            {syncedBioToast ? 'Saved to Bio!' : 'Save to Bot Bio'}
          </button>

          <button
            type="button"
            disabled={!htmlCode.trim()}
            onClick={() => void copyFinalBioHtml()}
            className="min-h-[32px] px-2.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-[11px] font-semibold flex items-center gap-1"
          >
            {copiedHtml ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedHtml ? 'Copied' : 'Copy HTML'}</span>
          </button>
        </div>
      </div>

      {/* Sandboxed Live Preview Stage (NO allow-scripts, pure HTML + CSS) */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 min-w-0 p-2 sm:p-3 flex flex-col items-center justify-center overflow-hidden bg-slate-200/70 dark:bg-[#07090C]"
      >
        {htmlCode.trim() ? (
          orientation === 'portrait' ? (
            <div className="w-full max-w-[420px] h-full rounded-2xl border border-slate-300 dark:border-white/[0.12] overflow-hidden shadow-lg bg-[#18191d]">
              <iframe
                title="Janitor Bio Live Preview"
                srcDoc={previewSrcDoc}
                sandbox=""
                className="w-full h-full border-0 block"
              />
            </div>
          ) : (
            <div
              style={{
                width: `${Math.round(landscapeTargetW * landscapeScale)}px`,
                height: `${Math.max(240, stageSize.h)}px`,
              }}
              className="rounded-2xl border border-slate-300 dark:border-white/[0.12] overflow-hidden shadow-lg bg-[#18191d]"
            >
              <div
                style={{
                  width: `${landscapeTargetW}px`,
                  height: `${Math.round(Math.max(240, stageSize.h) / landscapeScale)}px`,
                  transform: `scale(${landscapeScale})`,
                  transformOrigin: 'top left',
                }}
              >
                <iframe
                  title="Janitor Bio Wide Live Preview"
                  srcDoc={previewSrcDoc}
                  sandbox=""
                  className="w-full h-full border-0 block"
                />
              </div>
            </div>
          )
        ) : (
          <div className="max-w-sm text-center p-6 rounded-3xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] space-y-3 apple-card">
            <Palette className="w-8 h-8 mx-auto text-[var(--accent-text)]" />
            <div className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Preview Empty
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pick a Starter Template or ask the Design AI in chat to generate your first Janitor AI layout.
            </p>
            <button
              type="button"
              onClick={() => handleLoadStarter('dossier')}
              className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] text-white text-xs font-semibold"
            >
              Load Dossier Starter
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const renderPicsPane = () => (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-4 space-y-3">
      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-1.5 apple-card">
        <div className="text-xs font-bold text-slate-900 dark:text-white">
          Image Slots (Upload Phone Photo or Paste Janitor URL)
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Upload any photo from your phone to preview how it looks right now. When you&apos;re ready to copy HTML into Janitor AI&apos;s Bio, paste your <span className="font-mono">ella.janitorai.com/...</span> or image host link below so Janitor displays it!
        </p>
      </div>

      {slots.map((slot, idx) => (
        <div
          key={slot.id}
          className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2.5 apple-card"
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-[11px] font-mono font-bold text-[var(--accent-text)] shrink-0">
                {`{{SLOT_${idx + 1}}}`}
              </span>
              <input
                type="text"
                value={slot.label}
                onChange={(e) =>
                  updateSlots(
                    slots.map((s) => (s.id === slot.id ? { ...s, label: e.target.value } : s))
                  )
                }
                className="flex-1 text-xs font-semibold text-slate-900 dark:text-white bg-transparent border-b border-transparent focus:border-[var(--accent-border)] focus:outline-none min-w-0"
              />
            </div>
            {slots.length > 1 && (
              <button
                type="button"
                onClick={() => updateSlots(slots.filter((s) => s.id !== slot.id))}
                aria-label="Remove slot"
                className="p-1 text-slate-400 hover:text-rose-500"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <img
              src={slot.url.trim() || slot.previewDataUrl || makeSlotPlaceholderSvg(`SLOT_${idx + 1}`)}
              alt={slot.label}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-white/[0.1] shrink-0 bg-slate-900"
            />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center gap-1 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-2.5 min-h-[38px]">
                <input
                  type="url"
                  value={slot.url}
                  onChange={(e) =>
                    updateSlots(
                      slots.map((s) => (s.id === slot.id ? { ...s, url: e.target.value } : s))
                    )
                  }
                  placeholder="https://ella.janitorai.com/media-approved/..."
                  className="flex-1 bg-transparent text-[11px] font-mono text-slate-900 dark:text-white focus:outline-none min-w-0"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const txt = await navigator.clipboard.readText();
                      if (txt.trim()) {
                        updateSlots(
                          slots.map((s) => (s.id === slot.id ? { ...s, url: txt.trim() } : s))
                        );
                      }
                    } catch {
                      setNotice('Clipboard paste blocked—tap URL box to paste manually.');
                      setTimeout(() => setNotice(''), 2200);
                    }
                  }}
                  title="Paste image URL"
                  className="p-1 text-slate-400 hover:text-[var(--accent-text)]"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <label className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer">
                  <Upload className="w-3 h-3 text-[var(--accent-text)]" />
                  <span>Upload Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleSlotUploadPhoto(slot.id, f);
                    }}
                  />
                </label>

                {slot.previewDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSlots(
                        slots.map((s) => (s.id === slot.id ? { ...s, previewDataUrl: undefined } : s))
                      )
                    }
                    className="text-[11px] text-slate-500 hover:text-rose-500"
                  >
                    Clear Upload
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={() =>
          updateSlots([
            ...slots,
            {
              id: `slot-${Date.now()}`,
              label: `SLOT_${slots.length + 1} · Extra Picture`,
              url: '',
            },
          ])
        }
        className="w-full min-h-[42px] rounded-2xl bg-white dark:bg-[#13181E] border border-dashed border-slate-300 dark:border-white/[0.15] text-xs font-semibold text-[var(--accent-text)] flex items-center justify-center gap-1.5"
      >
        <Plus className="w-4 h-4" />
        <span>Add Image Slot</span>
      </button>
    </div>
  );

  const renderCodePane = () => (
    <div className="flex flex-col h-full min-h-0 min-w-0 w-full overflow-hidden">
      <div className="px-3 py-2.5 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#13181E]/90 flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Janitor-Safe · No JS Scripts</span>
        </div>

        <div className="flex items-center gap-1.5">
          {isEditingCode ? (
            <>
              <button
                type="button"
                onClick={() => setIsEditingCode(false)}
                className="min-h-[32px] px-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.08] text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onPatchDraft({
                    bioDesignHtml: stripUnsafeScripts(htmlDraft),
                    bioDesignCss: cssDraft,
                  });
                  setIsEditingCode(false);
                  setPane('preview');
                }}
                className="min-h-[32px] px-3 rounded-xl bg-[var(--accent-solid)] text-white text-xs font-semibold"
              >
                Apply
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setHtmlDraft(htmlCode);
                  setCssDraft(cssCode);
                  setIsEditingCode(true);
                }}
                className="min-h-[32px] px-2.5 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium flex items-center gap-1"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              {cssCode.trim() && (
                <button
                  type="button"
                  onClick={() => void copyCssOnly()}
                  className="min-h-[32px] px-2.5 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-[var(--accent-text)]"
                >
                  {copiedCss ? 'Copied CSS' : 'Copy CSS'}
                </button>
              )}
              <button
                type="button"
                disabled={!htmlCode.trim()}
                onClick={() => void copyFinalBioHtml()}
                className="min-h-[32px] px-3 rounded-xl bg-[var(--accent-solid)] text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-40"
              >
                {copiedHtml ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedHtml ? 'Copied!' : 'Copy Bio HTML'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 min-w-0 overflow-y-auto p-3 space-y-3">
        {isEditingCode ? (
          <div className="space-y-3">
            <div>
              <div className="text-[11px] font-mono font-semibold text-slate-500 mb-1">
                Janitor Bio HTML
              </div>
              <textarea
                rows={12}
                value={htmlDraft}
                onChange={(e) => setHtmlDraft(e.target.value)}
                spellCheck={false}
                className="w-full rounded-2xl bg-white dark:bg-[#13181E] border border-[var(--accent-border)] p-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
              />
            </div>
            {designMode === 'profile-css' && (
              <div>
                <div className="text-[11px] font-mono font-semibold text-slate-500 mb-1">
                  Profile / Animation CSS
                </div>
                <textarea
                  rows={8}
                  value={cssDraft}
                  onChange={(e) => setCssDraft(e.target.value)}
                  spellCheck={false}
                  className="w-full rounded-2xl bg-white dark:bg-[#13181E] border border-[var(--accent-border)] p-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>
            )}
          </div>
        ) : htmlCode.trim() ? (
          <>
            <div
              className="rounded-2xl border p-2.5 overflow-x-auto text-[11px] font-mono"
              style={{ backgroundColor: activeThemeObj.bg, borderColor: activeThemeObj.border }}
            >
              <Highlight theme={activeThemeObj.theme} code={copyResolution.resolved} language="markup">
                {({ className, style, tokens, getLineProps, getTokenProps }) => (
                  <pre className={`${className} m-0 bg-transparent! p-0! min-w-max`} style={{ ...style, backgroundColor: 'transparent' }}>
                    {tokens.map((line, i) => (
                      <div key={i} {...getLineProps({ line })} className="flex">
                        <span className="select-none w-8 pr-2 text-right text-slate-500/70 tabular-nums shrink-0">
                          {i + 1}
                        </span>
                        <span>
                          {line.map((token, key) => (
                            <span key={key} {...getTokenProps({ token })} />
                          ))}
                        </span>
                      </div>
                    ))}
                  </pre>
                )}
              </Highlight>
            </div>
            {cssCode.trim() && (
              <div
                className="rounded-2xl border p-2.5 overflow-x-auto text-[11px] font-mono"
                style={{ backgroundColor: activeThemeObj.bg, borderColor: activeThemeObj.border }}
              >
                <Highlight theme={activeThemeObj.theme} code={cssCode} language="css">
                  {({ className, style, tokens, getLineProps, getTokenProps }) => (
                    <pre className={`${className} m-0 bg-transparent! p-0! min-w-max`} style={{ ...style, backgroundColor: 'transparent' }}>
                      {tokens.map((line, i) => (
                        <div key={i} {...getLineProps({ line })}>
                          {line.map((token, key) => (
                            <span key={key} {...getTokenProps({ token })} />
                          ))}
                        </div>
                      ))}
                    </pre>
                  )}
                </Highlight>
              </div>
            )}
          </>
        ) : (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No Bio HTML generated yet. Use Design AI or pick a starter template!
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 min-w-0 w-full max-w-full overflow-hidden">
      {/* Mode + Mobile Pane Bar */}
      <div className="px-3 sm:px-6 py-2 bg-white/80 dark:bg-[#0B0E11]/90 border-b border-slate-200/80 dark:border-white/[0.06] shrink-0">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          {/* Output Style Mode */}
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08]">
            {(
              [
                { id: 'bio-html', label: 'Bio HTML (Toggles)' },
                { id: 'profile-css', label: 'Profile CSS + Anim' },
              ] as Array<{ id: JanitorBioDesignMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setDesignMode(m.id);
                  onPatchDraft({ bioDesignMode: m.id });
                }}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  designMode === m.id
                    ? 'bg-white dark:bg-[#1F2937] text-[var(--accent-text)] shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Mobile Sub-Pane Tabs */}
          <div className="grid grid-cols-4 gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08] w-full sm:w-auto">
            {(
              [
                { id: 'chat', label: 'Design', icon: Wand2 },
                { id: 'preview', label: 'Preview', icon: Eye },
                { id: 'pics', label: 'Pics', icon: ImagePlus },
                { id: 'code', label: 'Code', icon: Code2 },
              ] as Array<{ id: DesignerMobilePane; label: string; icon: typeof Sparkles }>
            ).map((tab) => {
              const Icon = tab.icon;
              const active = pane === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPane(tab.id)}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {notice && (
          <div className="max-w-5xl mx-auto mt-2 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3 py-1.5 text-xs font-medium text-[var(--accent-text)]">
            {notice}
          </div>
        )}
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 min-w-0 max-w-5xl w-full mx-auto flex flex-col overflow-hidden">
        {pane === 'chat' && renderChatPane()}
        {pane === 'preview' && renderPreviewPane()}
        {pane === 'pics' && renderPicsPane()}
        {pane === 'code' && renderCodePane()}
      </div>
    </div>
  );
};
