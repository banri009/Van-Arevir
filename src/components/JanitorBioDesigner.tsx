import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Highlight } from 'prism-react-renderer';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ClipboardPaste,
  Code2,
  Copy,
  Download,
  Eye,
  Film,
  Globe,
  ImagePlus,
  LayoutTemplate,
  Loader2,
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
import {
  AUTO_ARRANGE_THEMES,
  AutoArrangeTheme,
  buildAutoArrangedBioHtml,
  createAnimatedGif,
  fetchImageDataUrlProxy,
  GifEncodeResult,
  GifFrameInput,
  scrapeImagesFromWebsite,
  ScrapedWebsiteImage,
} from '../utils/gifMaker';
import { SYNTAX_THEMES } from '../utils/syntaxThemes';
import { ArevirSmileyAvatar } from './ArevirSmileyAvatar';

interface JanitorBioDesignerProps {
  draft: JanitorBotDraft;
  settings: AppSettings;
  onPatchDraft: (patch: Partial<JanitorBotDraft>) => void;
  onOpenSettings: () => void;
}

type DesignerMobilePane = 'chat' | 'preview' | 'pics' | 'gif' | 'code';
type PreviewBgMode = 'janitor-dark' | 'light';

interface DesignerChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageUrls?: string[];
  appliedCode?: boolean;
  error?: string;
}

interface RefImageItem {
  id: string;
  dataUrl: string;
  mimeType: string;
  name: string;
}

const DEFAULT_MEDIA_SLOTS: JanitorMediaSlot[] = [
  { id: 'slot-1', label: 'SLOT_1 · Main Banner / Cover', url: '' },
  { id: 'slot-2', label: 'SLOT_2 · Character / ID Photo', url: '' },
  { id: 'slot-3', label: 'SLOT_3 · Extra Character / Art', url: '' },
];

const GIF_SIZE_PRESETS = [
  { label: 'Banner (420×240)', w: 420, h: 240 },
  { label: 'Card (360×260)', w: 360, h: 260 },
  { label: 'Square (300×300)', w: 300, h: 300 },
  { label: 'Wide (480×270)', w: 480, h: 270 },
];

function makeSlotPlaceholderSvg(label: string): string {
  const safe = label.replace(/[<>&"']/g, '').slice(0, 26) || 'Image Slot';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340" viewBox="0 0 600 340"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient></defs><rect width="600" height="340" rx="16" fill="url(#g)"/><rect x="14" y="14" width="572" height="312" rx="12" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2" stroke-dasharray="8 6"/><text x="300" y="162" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="22" font-weight="700">${safe}</text><text x="300" y="196" text-anchor="middle" fill="#64748b" font-family="monospace" font-size="14">Upload photos or paste URL in Pics tab</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
    {
      id: 'tactical-protocol',
      name: 'Tactical Protocol (Biometric + Metal)',
      subtitle: 'Brushed gunmetal, breathing biometric ring, laser sweep & focus line',
      mode: 'profile-css',
      css: `@keyframes tpBioBreathe {
  0%, 100% { transform: scale(0.97); opacity: 0.72; }
  50% { transform: scale(1.04); opacity: 1; }
}
@keyframes tpTickSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes tpLaser {
  0% { transform: translateY(-28px); opacity: 0; }
  20% { opacity: 1; }
  80% { opacity: 1; }
  100% { transform: translateY(34px); opacity: 0; }
}
@keyframes tpTicker {
  0% { transform: translateX(0); }
  100% { transform: translateX(-50%); }
}
@keyframes tpGlide {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: translateY(0); }
}
.tp-shell {
  max-width: 520px;
  margin: 0 auto;
  padding: 14px;
  border-radius: 16px;
  color: #f1f5f9;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background:
    repeating-linear-gradient(90deg, rgba(255,255,255,0.015) 0px, rgba(255,255,255,0.015) 1px, transparent 1px, transparent 3px),
    radial-gradient(ellipse at 50% 0%, rgba(220,38,38,0.18) 0%, transparent 55%),
    linear-gradient(165deg, #171b22 0%, #0b0d11 52%, #11141a 100%);
  border: 1px solid rgba(255,255,255,0.12);
  box-shadow: 0 18px 46px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.08);
  animation: tpGlide 360ms cubic-bezier(0.16,1,0.3,1) both;
}
.tp-ticker {
  overflow: hidden;
  border-top: 1px solid rgba(239,68,68,0.3);
  border-bottom: 1px solid rgba(239,68,68,0.3);
  background: rgba(127,29,29,0.22);
  padding: 5px 0;
  margin: 10px 0 12px 0;
  white-space: nowrap;
}
.tp-ticker-track {
  display: inline-block;
  padding-left: 8px;
  font-size: 10px;
  letter-spacing: 2px;
  color: #fca5a5;
  animation: tpTicker 14s linear infinite;
}
.tp-card {
  position: relative;
  overflow: hidden;
  background:
    radial-gradient(rgba(239,68,68,0.14) 1px, transparent 1px),
    linear-gradient(145deg, rgba(26,31,40,0.94), rgba(13,16,22,0.94));
  background-size: 9px 9px, 100% 100%;
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 12px;
  padding: 12px;
  transition: transform 280ms cubic-bezier(0.16,1,0.3,1), border-color 220ms ease;
}
.tp-card::after {
  content: '';
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 0;
  height: 2px;
  background: linear-gradient(90deg, transparent, #ef4444, #ff6b6b, #ef4444, transparent);
  box-shadow: 0 0 12px rgba(239,68,68,0.85);
  transform: scaleX(0);
  transform-origin: center;
  transition: transform 320ms cubic-bezier(0.16,1,0.3,1);
}
.tp-card:hover,
.tp-card:focus-within {
  border-color: rgba(239,68,68,0.48);
  transform: translateY(-2px);
}
.tp-card:hover::after,
.tp-card:focus-within::after {
  transform: scaleX(1);
}
.tp-bio-wrap {
  position: relative;
  width: 96px;
  height: 96px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.tp-bio-outer {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  border: 2px dashed rgba(148,163,184,0.48);
  animation: tpTickSpin 24s linear infinite;
  transition: transform 420ms cubic-bezier(0.16,1,0.3,1), border-color 240ms ease;
}
.tp-bio-inner {
  position: absolute;
  inset: 10px;
  border-radius: 999px;
  border: 1.5px solid rgba(239,68,68,0.72);
  box-shadow: 0 0 18px rgba(239,68,68,0.35), inset 0 0 14px rgba(220,38,38,0.28);
  animation: tpBioBreathe 3.2s ease-in-out infinite;
}
.tp-bio-laser {
  position: absolute;
  left: 16px;
  right: 16px;
  height: 2px;
  background: linear-gradient(90deg, transparent, #ff4d4f, transparent);
  box-shadow: 0 0 10px #ef4444;
  opacity: 0;
  pointer-events: none;
}
.tp-bio-wrap:hover .tp-bio-outer,
.tp-bio-wrap:active .tp-bio-outer {
  animation: none;
  transform: rotate(0deg);
  border-color: #ef4444;
}
.tp-bio-wrap:hover .tp-bio-laser,
.tp-bio-wrap:active .tp-bio-laser {
  animation: tpLaser 1.2s cubic-bezier(0.16,1,0.3,1) infinite;
}
.tp-diamond {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  background: linear-gradient(135deg, #ef4444, #991b1b);
  border: 1px solid rgba(254,202,202,0.45);
  box-shadow: 0 0 12px rgba(239,68,68,0.4);
  transform: rotate(45deg);
  transition: transform 150ms cubic-bezier(0.16,1,0.3,1);
}
.tp-diamond > span {
  transform: rotate(-45deg);
  font-size: 11px;
  font-weight: 900;
  color: #fff;
}
.tp-drawer:hover .tp-diamond,
.tp-drawer[open] .tp-diamond {
  transform: rotate(45deg) scale(0.88);
}`,
      html: `<div class="tp-shell">
  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">
    <div>
      <div style="font-size:11px;font-weight:800;letter-spacing:2px;color:#fff;">U.A. HIGH SCHOOL</div>
      <div style="font-size:9px;letter-spacing:2.4px;color:#f87171;">HERO COURSE // SECURE</div>
    </div>
    <div style="font-size:9px;letter-spacing:1.6px;color:#cbd5e1;display:flex;align-items:center;gap:6px;">
      <span style="width:7px;height:7px;border-radius:99px;background:#ef4444;box-shadow:0 0 8px #ef4444;display:inline-block;"></span>
      U.A. NET UPLINK
    </div>
  </div>

  <div class="tp-ticker">
    <div class="tp-ticker-track">RECORD SEALED ◆ PLUS ULTRA ◆ UNDER OBSERVATION ◆ FILE // 3-A → 1-A ◆ &nbsp; RECORD SEALED ◆ PLUS ULTRA ◆ UNDER OBSERVATION ◆ FILE // 3-A → 1-A ◆</div>
  </div>

  <div class="tp-card" style="margin-bottom:12px;">
    <div style="position:relative;margin-bottom:10px;">
      <img src="{{SLOT_1}}" alt="${title}" style="width:100%;max-height:250px;object-fit:cover;border-radius:10px;border:1px solid rgba(239,68,68,0.45);display:block;" />
      <span style="position:absolute;top:10px;left:10px;padding:3px 8px;border-radius:4px;background:#facc15;color:#0b0d11;font-size:9px;font-weight:900;letter-spacing:1.4px;">FILE // 3-A → 1-A</span>
      <span style="position:absolute;bottom:10px;right:10px;padding:3px 8px;border-radius:4px;background:rgba(11,13,17,0.86);border:1px solid rgba(239,68,68,0.5);color:#fca5a5;font-size:9px;letter-spacing:1.4px;">HERO LIC. #0715</span>
    </div>
    <div style="font-size:10px;letter-spacing:2px;color:#f87171;">TRANSFER STUDENT FILE</div>
    <h2 style="margin:4px 0 6px 0;font-size:20px;color:#fff;font-family:system-ui,sans-serif;font-weight:800;">${title}</h2>
    <p style="margin:0;font-size:12.5px;line-height:1.55;color:#cbd5e1;font-family:system-ui,sans-serif;">${hook}</p>
  </div>

  <div class="tp-card" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:12px;">
    <div class="tp-bio-wrap" title="Hover or tap to scan">
      <div class="tp-bio-outer"></div>
      <div class="tp-bio-inner"></div>
      <div class="tp-bio-laser"></div>
      <div style="font-size:9px;font-weight:800;letter-spacing:1.6px;color:#fca5a5;text-align:center;">SCAN<br/>ID</div>
    </div>
    <div style="flex:1 1 180px;">
      <div style="font-size:10px;letter-spacing:2px;color:#f87171;">BIOMETRIC VERIFICATION</div>
      <div style="font-size:15px;font-weight:800;color:#fff;margin:3px 0;font-family:system-ui,sans-serif;">${chatName}</div>
      <div style="font-size:11px;color:#94a3b8;line-height:1.45;font-family:system-ui,sans-serif;">Hover or press the ring to align outer ticks and sweep the crimson laser. Bottom glow line expands from center on focus.</div>
    </div>
  </div>

  <details class="tp-drawer tp-card" style="margin-bottom:8px;">
    <summary style="cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <span style="font-size:11px;font-weight:800;letter-spacing:1.6px;color:#fca5a5;">HERO DOSSIER &amp; NOTES</span>
      <span class="tp-diamond"><span>&gt;</span></span>
    </summary>
    <p style="margin:10px 0 0 0;font-size:12.5px;line-height:1.55;color:#e2e8f0;font-family:system-ui,sans-serif;">Zero-JS collapsible drawer styled with chamfered metal borders and diamond crimson trigger. Edit directly in Bio Design or paste into your JanitorAI Creator Profile CSS.</p>
  </details>

  <details class="tp-drawer tp-card">
    <summary style="cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <span style="font-size:11px;font-weight:800;letter-spacing:1.6px;color:#fca5a5;">SQUAD &amp; ALT ART</span>
      <span class="tp-diamond"><span>&gt;</span></span>
    </summary>
    <div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap;">
      <img src="{{SLOT_2}}" alt="Alt Portrait" style="width:76px;height:76px;object-fit:cover;border-radius:8px;border:1px solid rgba(239,68,68,0.5);" />
      <div style="flex:1 1 160px;font-size:12px;color:#cbd5e1;font-family:system-ui,sans-serif;">Attach multiple photos or GIFs in the Pics tab and swap SLOT_2 anytime.</div>
    </div>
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

    if (!css && html) {
      const styleTagMatch = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/i);
      if (styleTagMatch) {
        css = styleTagMatch[1].trim();
        html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').trim();
      }
    }

    return { html, css };
  }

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
  const [autoTheme, setAutoTheme] = useState<AutoArrangeTheme['id']>('editorial-dark');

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
  const [refImages, setRefImages] = useState<RefImageItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingText, setStreamingText] = useState('');

  const [isEditingCode, setIsEditingCode] = useState(false);
  const [htmlDraft, setHtmlDraft] = useState(htmlCode);
  const [cssDraft, setCssDraft] = useState(cssCode);

  const [copiedHtml, setCopiedHtml] = useState(false);
  const [copiedCss, setCopiedCss] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [syncedBioToast, setSyncedBioToast] = useState(false);
  const [notice, setNotice] = useState('');

  // GIF Maker state
  const [gifSourceUrl, setGifSourceUrl] = useState('');
  const [scrapedImages, setScrapedImages] = useState<ScrapedWebsiteImage[]>([]);
  const [scrapedTitle, setScrapedTitle] = useState('');
  const [isScraping, setIsScraping] = useState(false);
  const [importingUrl, setImportingUrl] = useState<string | null>(null);
  const [gifFrames, setGifFrames] = useState<GifFrameInput[]>([]);
  const [gifDelayMs, setGifDelayMs] = useState(450);
  const [gifSizeIdx, setGifSizeIdx] = useState(0);
  const [gifFitMode, setGifFitMode] = useState<'cover' | 'contain'>('cover');
  const [gifLoop, setGifLoop] = useState(true);
  const [gifPreviewIdx, setGifPreviewIdx] = useState(0);
  const [isEncodingGif, setIsEncodingGif] = useState(false);
  const [gifProgress, setGifProgress] = useState(0);
  const [gifResult, setGifResult] = useState<GifEncodeResult | null>(null);
  const [gifError, setGifError] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const refImgInputRef = useRef<HTMLInputElement>(null);
  const bulkPicsInputRef = useRef<HTMLInputElement>(null);
  const gifFilesInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const justPastedAtRef = useRef<number>(0);
  const [stageSize, setStageSize] = useState({ w: 360, h: 520 });

  const showNotice = (msg: string, ms = 2400) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), ms);
  };

  const flashCopied = async (key: string, text: string, successNotice?: string) => {
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
      if (successNotice) showNotice(successNotice, 1800);
    }
  };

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
        setStageSize({
          w: Math.max(220, Math.floor(r.width - 16)),
          h: Math.max(240, Math.floor(r.height - 16)),
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pane, htmlCode]);

  // Animate frame preview inside GIF maker
  useEffect(() => {
    if (pane !== 'gif' || gifFrames.length <= 1 || gifResult) return;
    const id = window.setInterval(() => {
      setGifPreviewIdx((prev) => (prev + 1) % gifFrames.length);
    }, Math.max(100, gifDelayMs));
    return () => window.clearInterval(id);
  }, [pane, gifFrames.length, gifDelayMs, gifResult]);

  const starterTemplates = useMemo(
    () => buildStarterTemplates(draft),
    [draft.title, draft.chatName, draft.bio, draft.idea]
  );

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

  const handleAutoArrangeLayout = (themeOverride?: AutoArrangeTheme['id']) => {
    const chosen = themeOverride || autoTheme;
    setAutoTheme(chosen);
    const { html, css } = buildAutoArrangedBioHtml(draft, slots, chosen, designMode);
    onPatchDraft({
      bioDesignHtml: html,
      bioDesignCss: css,
      bioDesignMode: designMode,
    });
    setHtmlDraft(html);
    setCssDraft(css);
    setIsEditingCode(false);
    setPane('preview');
    showNotice('Auto-arranged all attached pictures, GIFs & bot info into Bio HTML!', 2600);
  };

  // Multi-photo reference picker in Design chat
  const handleAttachRefPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const added: RefImageItem[] = [];
    for (const file of files) {
      try {
        const compressed = await compressImageFile(file, 960);
        added.push({
          id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: compressed.dataUrl,
          mimeType: compressed.mimeType,
          name: file.name || `photo-${added.length + 1}.jpg`,
        });
      } catch {
        // skip unreadable file
      }
    }

    if (added.length > 0) {
      setRefImages((prev) => [...prev, ...added].slice(0, 12));
      showNotice(`Attached ${added.length} reference image${added.length > 1 ? 's' : ''}.`);
    } else {
      showNotice('Could not read the selected image files.');
    }
  };

  // Multi-photo bulk upload into Pics slots
  const handleBulkSlotUpload = async (files: File[], targetSlotId?: string) => {
    if (files.length === 0) return;
    const next = [...slots];
    let assigned = 0;

    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const file = files[fIdx];
      try {
        const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
        let dataUrl = '';
        if (isGif && file.size <= 3.5 * 1024 * 1024) {
          dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read GIF'));
            reader.readAsDataURL(file);
          });
        } else {
          const compressed = await compressImageFile(file, 960);
          dataUrl = compressed.dataUrl;
        }

        if (fIdx === 0 && targetSlotId) {
          const idx = next.findIndex((s) => s.id === targetSlotId);
          if (idx !== -1) {
            next[idx] = {
              ...next[idx],
              previewDataUrl: dataUrl,
              label: isGif && !/gif/i.test(next[idx].label) ? `${next[idx].label} (GIF)` : next[idx].label,
            };
            assigned++;
            continue;
          }
        }

        // Fill first empty slot if available, otherwise create a new slot
        const emptyIdx = next.findIndex((s) => !s.url.trim() && !s.previewDataUrl);
        if (emptyIdx !== -1) {
          next[emptyIdx] = {
            ...next[emptyIdx],
            previewDataUrl: dataUrl,
            label: isGif && !/gif/i.test(next[emptyIdx].label) ? `SLOT_${emptyIdx + 1} · GIF` : next[emptyIdx].label,
          };
        } else {
          const num = next.length + 1;
          next.push({
            id: `slot-${Date.now()}-${fIdx}-${Math.random().toString(36).slice(2, 5)}`,
            label: `SLOT_${num} · ${isGif ? 'GIF' : file.name.replace(/\.[^.]+$/, '').slice(0, 20) || 'Photo'}`,
            url: '',
            previewDataUrl: dataUrl,
          });
        }
        assigned++;
      } catch {
        // skip unreadable image
      }
    }

    if (assigned > 0) {
      updateSlots(next);
      showNotice(`Added ${assigned} picture${assigned > 1 ? 's' : ''} to Pics slots.`);
    } else {
      showNotice('Could not read any of the selected images.');
    }
  };

  // GIF maker actions
  const handleScrapeWebsite = async () => {
    const clean = gifSourceUrl.trim();
    if (!clean) {
      setGifError('Paste a website URL or direct image/GIF link first.');
      return;
    }
    setGifError('');
    setIsScraping(true);
    try {
      const data = await scrapeImagesFromWebsite(clean);
      setScrapedImages(data.images);
      setScrapedTitle(data.pageTitle);
      if (data.images.length === 0) {
        setGifError('No images or GIFs were found on that webpage.');
      } else {
        showNotice(`Found ${data.images.length} images from website.`);
      }
    } catch (err) {
      setGifError(err instanceof Error ? err.message : 'Failed to scan website images.');
    } finally {
      setIsScraping(false);
    }
  };

  const handleImportScrapedFrame = async (img: ScrapedWebsiteImage) => {
    setImportingUrl(img.url);
    setGifError('');
    try {
      const data = await fetchImageDataUrlProxy(img.url);
      setGifFrames((prev) => [
        ...prev,
        {
          id: `gf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: img.alt || (img.isGif ? 'Website GIF' : 'Website Image'),
          dataUrl: data.dataUrl,
          sourceUrl: img.url,
        },
      ]);
      setGifResult(null);
      showNotice('Imported image frame into GIF Maker.', 1500);
    } catch (err) {
      setGifError(err instanceof Error ? err.message : 'Could not import that image.');
    } finally {
      setImportingUrl(null);
    }
  };

  const handleImportAllScraped = async () => {
    const targets = scrapedImages.slice(0, 8);
    if (targets.length === 0) return;
    setGifError('');
    let count = 0;
    for (const img of targets) {
      setImportingUrl(img.url);
      try {
        const data = await fetchImageDataUrlProxy(img.url);
        setGifFrames((prev) => [
          ...prev,
          {
            id: `gf-${Date.now()}-${count}-${Math.random().toString(36).slice(2, 5)}`,
            name: img.alt || `Frame ${count + 1}`,
            dataUrl: data.dataUrl,
            sourceUrl: img.url,
          },
        ]);
        count++;
      } catch {
        // skip blocked image
      }
    }
    setImportingUrl(null);
    setGifResult(null);
    if (count > 0) showNotice(`Imported ${count} frames from website.`);
    else setGifError('Website blocked direct downloading for those images.');
  };

  const handleAddGifLocalFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setGifError('');
    const added: GifFrameInput[] = [];
    for (const f of files) {
      try {
        const compressed = await compressImageFile(f, 720);
        added.push({
          id: `gf-${Date.now()}-${added.length}-${Math.random().toString(36).slice(2, 5)}`,
          name: f.name || `Frame ${added.length + 1}`,
          dataUrl: compressed.dataUrl,
        });
      } catch {
        // skip
      }
    }
    if (added.length > 0) {
      setGifFrames((prev) => [...prev, ...added]);
      setGifResult(null);
      showNotice(`Added ${added.length} frame${added.length > 1 ? 's' : ''} to GIF Maker.`);
    }
  };

  const handleImportFramesFromSlots = () => {
    const populated = slots.filter((s) => s.previewDataUrl || s.url.trim());
    if (populated.length === 0) {
      setGifError('No photos attached in the Pics tab yet.');
      return;
    }
    setGifError('');
    const added: GifFrameInput[] = populated
      .filter((s) => Boolean(s.previewDataUrl))
      .map((s, idx) => ({
        id: `gf-slot-${Date.now()}-${idx}`,
        name: s.label,
        dataUrl: s.previewDataUrl!,
        sourceUrl: s.url.trim() || undefined,
      }));
    if (added.length === 0) {
      setGifError('Uploaded phone photos can be imported directly. For web URLs, paste the link above to import.');
      return;
    }
    setGifFrames((prev) => [...prev, ...added]);
    setGifResult(null);
    showNotice(`Imported ${added.length} frame${added.length > 1 ? 's' : ''} from Pics.`);
  };

  const moveGifFrame = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= gifFrames.length) return;
    const copy = [...gifFrames];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setGifFrames(copy);
    setGifResult(null);
  };

  const handleGenerateGif = async () => {
    if (gifFrames.length === 0 || isEncodingGif) {
      setGifError('Add at least 1 image frame first.');
      return;
    }
    setGifError('');
    setIsEncodingGif(true);
    setGifProgress(0);
    try {
      const preset = GIF_SIZE_PRESETS[gifSizeIdx] || GIF_SIZE_PRESETS[0];
      const result = await createAnimatedGif(gifFrames, {
        width: preset.w,
        height: preset.h,
        delayMs: gifDelayMs,
        loop: gifLoop,
        fitMode: gifFitMode,
        onProgress: (p) => setGifProgress(p),
      });
      setGifResult(result);
      showNotice(`Created ${result.frameCount}-frame GIF (${formatBytes(result.sizeBytes)})!`);
    } catch (err) {
      setGifError(err instanceof Error ? err.message : 'Failed to build animated GIF.');
    } finally {
      setIsEncodingGif(false);
    }
  };

  const handleApplyDirectUrlToSlot = (url: string, isGif: boolean) => {
    const next = [...slots];
    const num = next.length + 1;
    next.push({
      id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: `SLOT_${num} · ${isGif ? 'Animated GIF' : 'Website Image'}`,
      url,
    });
    updateSlots(next);
    showNotice(`Added ${isGif ? 'GIF' : 'image'} URL as SLOT_${num} in Pics!`);
  };

  const handleApplyGifToHtml = (alsoAutoArrange: boolean) => {
    if (!gifResult) return;
    const next = [...slots];
    const existingGifIdx = next.findIndex((s) => /\bGIF\b/i.test(s.label));
    let slotNumber: number;
    if (existingGifIdx !== -1) {
      next[existingGifIdx] = {
        ...next[existingGifIdx],
        label: `SLOT_${existingGifIdx + 1} · Animated GIF`,
        previewDataUrl: gifResult.dataUrl,
      };
      slotNumber = existingGifIdx + 1;
    } else {
      const emptyIdx = next.findIndex((s) => !s.url.trim() && !s.previewDataUrl);
      if (emptyIdx !== -1) {
        next[emptyIdx] = {
          ...next[emptyIdx],
          label: `SLOT_${emptyIdx + 1} · Animated GIF`,
          previewDataUrl: gifResult.dataUrl,
        };
        slotNumber = emptyIdx + 1;
      } else {
        slotNumber = next.length + 1;
        next.push({
          id: `slot-gif-${Date.now()}`,
          label: `SLOT_${slotNumber} · Animated GIF`,
          url: '',
          previewDataUrl: gifResult.dataUrl,
        });
      }
    }

    const token = `{{SLOT_${slotNumber}}}`;
    if (alsoAutoArrange || !htmlCode.trim()) {
      const { html, css } = buildAutoArrangedBioHtml(draft, next, autoTheme, designMode);
      onPatchDraft({
        bioMediaSlots: next,
        bioDesignHtml: html,
        bioDesignCss: css,
        bioDesignMode: designMode,
      });
      setHtmlDraft(html);
      setCssDraft(css);
    } else {
      let nextHtml = htmlCode;
      if (!nextHtml.includes(token)) {
        const gifSnippet = `\n<div style="max-width:520px;margin:10px auto;text-align:center;"><img src="${token}" alt="Animated GIF" style="width:100%;max-height:260px;object-fit:cover;border-radius:12px;border:1.5px solid #38bdf8;display:block;" /></div>`;
        nextHtml = `${nextHtml.trim()}${gifSnippet}`;
      }
      onPatchDraft({ bioMediaSlots: next, bioDesignHtml: nextHtml });
      setHtmlDraft(nextHtml);
    }
    setPane('preview');
    showNotice(`Applied animated GIF to SLOT_${slotNumber} & Bio HTML preview!`, 2800);
  };

  const handleDownloadGif = () => {
    if (!gifResult) return;
    const url = URL.createObjectURL(gifResult.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(draft.title || 'janitor-bio').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28) || 'bio'}.gif`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleSendDesignPrompt = async (customText?: string) => {
    const text = (customText ?? promptInput).trim();
    if ((!text && refImages.length === 0) || isGenerating) return;

    if (!settings.apiKey.trim()) {
      onOpenSettings();
      return;
    }

    const attachedImgs = [...refImages];
    if (!customText) setPromptInput('');
    setRefImages([]);
    setStreamingText('');

    const userMsg: DesignerChatMessage = {
      id: `jdes-${Date.now()}-u`,
      role: 'user',
      content:
        text ||
        `Design a Janitor AI Bio layout matching ${attachedImgs.length > 1 ? 'these reference images' : 'this reference style'}.`,
      imageUrls: attachedImgs.map((i) => i.dataUrl),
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
        isLast && attachedImgs.length > 0
          ? attachedImgs.map((img) => ({
              id: img.id,
              kind: 'image',
              name: img.name,
              mimeType: img.mimeType,
              dataUrl: img.dataUrl,
            }))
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

      if (extracted) setPane('preview');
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
        showNotice(
          `Copied! Note: ${copyResolution.missingWebUrlLabels.join(', ')} still need web URLs in Pics before pasting on Janitor.`,
          3800
        );
      } else {
        showNotice('Janitor Bio HTML copied! Ready to paste into Bio → HTML.', 2200);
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

  const handleClearBioHtml = () => {
    onPatchDraft({ bioDesignHtml: '', bioDesignCss: '' });
    setHtmlDraft('');
    setCssDraft('');
    setIsEditingCode(false);
    showNotice('Cleared Bio HTML & CSS.');
  };

  const activeThemeObj = SYNTAX_THEMES[settings.syntaxTheme] || SYNTAX_THEMES.oneDark;
  const landscapeTargetW = 740;
  const landscapeScale =
    orientation === 'landscape' ? Math.min(1, stageSize.w / landscapeTargetW) : 1;

  const renderChatPane = () => (
    <div className="flex flex-col h-full min-h-0 min-w-0 w-full max-w-full overflow-hidden">
      <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-3.5 py-3 space-y-3">
        {/* Auto-Arrange Strip (zero API key needed) */}
        <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-[var(--accent-border)] p-3 space-y-2 apple-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Smart Auto-Arrange Layout</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Instantly organizes your bot info, all attached photos &amp; GIFs into clean Bio HTML toggles.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleAutoArrangeLayout()}
              className="min-h-[34px] px-3 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Auto-Arrange</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {AUTO_ARRANGE_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleAutoArrangeLayout(t.id)}
                className={`min-h-[28px] px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${
                  autoTheme === t.id
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                    : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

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
                    Attach multiple reference pics, pick a starter template, create animated GIFs from any website, and copy clean Bio HTML.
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

        {messages.length > 0 && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => setMessages([])}
              className="min-h-[28px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-medium text-slate-500 hover:text-rose-500 flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear Chat</span>
            </button>
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end min-w-0">
              <div className="max-w-[88%] min-w-0 rounded-[18px] rounded-tr-md bg-[var(--accent-bubble)] border border-[var(--accent-border)] px-3.5 py-2.5 text-xs sm:text-sm text-white space-y-2 break-words [overflow-wrap:anywhere]">
                {m.imageUrls && m.imageUrls.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {m.imageUrls.map((url, idx) => (
                      <img
                        key={idx}
                        src={url}
                        alt={`Reference ${idx + 1}`}
                        className="max-h-28 max-w-[120px] rounded-lg border border-white/20 object-cover"
                      />
                    ))}
                  </div>
                )}
                <div className="whitespace-pre-wrap">{m.content}</div>
                <div className="flex items-center justify-end gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void flashCopied(`msg-${m.id}`, m.content, 'Copied message.')}
                    className="text-[10px] text-white/80 hover:text-white inline-flex items-center gap-1"
                  >
                    {copiedKey === `msg-${m.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMessages((prev) => prev.filter((x) => x.id !== m.id))}
                    className="text-[10px] text-white/80 hover:text-rose-200 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div key={m.id} className="space-y-1.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {getShortModelName(settings.model)}
                </span>
                <div className="flex items-center gap-2">
                  {m.content && (
                    <button
                      type="button"
                      onClick={() => void flashCopied(`msg-${m.id}`, m.content, 'Copied reply.')}
                      className="text-[10px] text-slate-400 hover:text-[var(--accent-text)] inline-flex items-center gap-1"
                    >
                      {copiedKey === `msg-${m.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>Copy</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMessages((prev) => prev.filter((x) => x.id !== m.id))}
                    className="text-[10px] text-slate-400 hover:text-rose-500 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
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
        {refImages.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Attached Reference Photos ({refImages.length})
              </span>
              <button
                type="button"
                onClick={() => setRefImages([])}
                className="text-[11px] text-rose-500 hover:underline"
              >
                Clear All
              </button>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {refImages.map((img) => (
                <div
                  key={img.id}
                  className="relative shrink-0 rounded-xl overflow-hidden border border-slate-200 dark:border-white/[0.12] bg-slate-100 dark:bg-[#13181E]"
                >
                  <img
                    src={img.dataUrl}
                    alt={img.name}
                    className="w-14 h-14 object-cover block"
                  />
                  <button
                    type="button"
                    onClick={() => setRefImages((prev) => prev.filter((x) => x.id !== img.id))}
                    aria-label={`Remove ${img.name}`}
                    className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <input
          ref={refImgInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void handleAttachRefPhotos(e)}
        />

        <div className="flex items-end gap-1.5 rounded-2xl bg-slate-50 dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] p-1.5 focus-within:border-[var(--accent-border)]">
          <button
            type="button"
            onClick={() => refImgInputRef.current?.click()}
            title="Attach one or multiple reference photos"
            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-[var(--accent-text)] hover:bg-slate-200/60 dark:hover:bg-white/[0.06] flex items-center justify-center shrink-0"
          >
            <ImagePlus className="w-4 h-4" />
          </button>
          <textarea
            rows={2}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            onPaste={() => {
              justPastedAtRef.current = Date.now();
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                Date.now() - justPastedAtRef.current > 350
              ) {
                e.preventDefault();
                void handleSendDesignPrompt();
              }
            }}
            placeholder="Describe style, colors, toggles, or attach multiple screenshots..."
            className="flex-1 min-w-0 bg-transparent px-1.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none leading-snug"
          />
          {promptInput && (
            <button
              type="button"
              onClick={() => setPromptInput('')}
              aria-label="Clear prompt"
              className="min-h-[36px] min-w-[30px] text-slate-400 hover:text-rose-500 flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => (isGenerating ? abortRef.current?.abort() : void handleSendDesignPrompt())}
            disabled={!isGenerating && !promptInput.trim() && refImages.length === 0}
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
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setPreviewBg((b) => (b === 'janitor-dark' ? 'light' : 'janitor-dark'))}
            className="min-h-[32px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
          >
            {previewBg === 'janitor-dark' ? (
              <Moon className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            )}
            <span>{previewBg === 'janitor-dark' ? 'Dark' : 'Light'}</span>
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

          <button
            type="button"
            onClick={() => handleAutoArrangeLayout()}
            className="min-h-[32px] px-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[11px] font-semibold text-[var(--accent-text)] flex items-center gap-1"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Auto-Arrange</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {htmlCode.trim() && (
            <button
              type="button"
              onClick={handleClearBioHtml}
              className="min-h-[32px] px-2 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-[11px] font-medium text-rose-500"
              title="Clear Bio HTML preview"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={!htmlCode.trim()}
            onClick={handleApplyToBotBioField}
            className="min-h-[32px] px-2.5 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-[11px] font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
          >
            {syncedBioToast ? 'Saved to Bio!' : 'Save to Bio'}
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

      {/* Sandboxed Live Preview Stage */}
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
              Tap Auto-Arrange to instantly place all your attached photos, GIFs &amp; bot details into a clean Bio HTML card.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => handleAutoArrangeLayout()}
                className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] text-white text-xs font-semibold"
              >
                Auto-Arrange Now
              </button>
              <button
                type="button"
                onClick={() => handleLoadStarter('dossier')}
                className="min-h-[38px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.1] text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Load Dossier
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const renderPicsPane = () => (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-4 space-y-3">
      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2.5 apple-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              Multi-Photo &amp; GIF Slots ({slots.length})
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Pick multiple photos at once, paste hosted URLs, copy slot tokens, or auto-arrange everything into Bio HTML.
            </p>
          </div>
        </div>

        <input
          ref={bulkPicsInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            void handleBulkSlotUpload(files);
          }}
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => bulkPicsInputRef.current?.click()}
            className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Attach Multiple Photos</span>
          </button>

          <button
            type="button"
            onClick={() => handleAutoArrangeLayout()}
            className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Auto-Arrange All</span>
          </button>

          <button
            type="button"
            onClick={() => setPane('gif')}
            className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Film className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span>Make GIF</span>
          </button>
        </div>
      </div>

      {slots.map((slot, idx) => {
        const token = `{{SLOT_${idx + 1}}}`;
        return (
          <div
            key={slot.id}
            className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2.5 apple-card"
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="text-[11px] font-mono font-bold text-[var(--accent-text)] shrink-0">
                  {token}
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
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void flashCopied(`tok-${slot.id}`, token, `Copied ${token}`)}
                  title="Copy slot token"
                  className="min-h-[28px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] text-[10px] font-mono text-slate-600 dark:text-slate-300 hover:text-[var(--accent-text)] inline-flex items-center gap-1"
                >
                  {copiedKey === `tok-${slot.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>Token</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (slots.length <= 1) {
                      updateSlots([{ id: `slot-${Date.now()}`, label: 'SLOT_1 · Main Banner', url: '' }]);
                    } else {
                      updateSlots(slots.filter((s) => s.id !== slot.id));
                    }
                  }}
                  aria-label="Delete slot"
                  className="p-1.5 text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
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
                  {slot.url.trim() && (
                    <>
                      <button
                        type="button"
                        onClick={() => void flashCopied(`url-${slot.id}`, slot.url.trim(), 'Copied URL.')}
                        title="Copy URL"
                        className="p-1 text-slate-400 hover:text-[var(--accent-text)]"
                      >
                        {copiedKey === `url-${slot.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSlots(slots.map((s) => (s.id === slot.id ? { ...s, url: '' } : s)))
                        }
                        title="Clear URL"
                        className="p-1 text-slate-400 hover:text-rose-500"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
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
                        showNotice('Clipboard paste blocked—tap URL box to paste manually.', 2200);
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
                    <span>Upload Photo(s)</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        e.target.value = '';
                        void handleBulkSlotUpload(files, slot.id);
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
        );
      })}

      <div className="flex gap-2">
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
          className="flex-1 min-h-[42px] rounded-2xl bg-white dark:bg-[#13181E] border border-dashed border-slate-300 dark:border-white/[0.15] text-xs font-semibold text-[var(--accent-text)] flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>Add Image Slot</span>
        </button>

        {slots.some((s) => s.url.trim() || s.previewDataUrl) && (
          <button
            type="button"
            onClick={() => updateSlots(DEFAULT_MEDIA_SLOTS.map((d) => ({ ...d })))}
            className="min-h-[42px] px-3.5 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] text-xs font-semibold text-rose-500 flex items-center gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </div>
  );

  const renderGifPane = () => {
    const activePreviewFrame = gifFrames[gifPreviewIdx % Math.max(1, gifFrames.length)];
    return (
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-4 space-y-3">
        {/* Source 1: Website URL scraper */}
        <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2.5 apple-card">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Pull Images or GIFs from Any Website</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Paste a webpage link or direct image URL, pick frames below, and turn them into an animated GIF for your Bio HTML.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="url"
              value={gifSourceUrl}
              onChange={(e) => setGifSourceUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleScrapeWebsite();
                }
              }}
              placeholder="https://example.com/gallery or direct .gif/.png link..."
              className="flex-1 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent-border)]"
            />
            {gifSourceUrl && (
              <button
                type="button"
                onClick={() => {
                  setGifSourceUrl('');
                  setScrapedImages([]);
                  setScrapedTitle('');
                }}
                aria-label="Clear URL"
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-white/[0.08] text-slate-400 hover:text-rose-500"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              disabled={isScraping || !gifSourceUrl.trim()}
              onClick={() => void handleScrapeWebsite()}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              {isScraping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              <span>Scan</span>
            </button>
          </div>

          <input
            ref={gifFilesInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void handleAddGifLocalFiles(e)}
          />

          <div className="flex flex-wrap gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => gifFilesInputRef.current?.click()}
              className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span>Upload Frames</span>
            </button>
            <button
              type="button"
              onClick={handleImportFramesFromSlots}
              className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
            >
              <ImagePlus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span>Use Pics Slots</span>
            </button>
          </div>

          {scrapedImages.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                  Found {scrapedImages.length} images{scrapedTitle ? ` · ${scrapedTitle}` : ''}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={Boolean(importingUrl)}
                    onClick={() => void handleImportAllScraped()}
                    className="text-[11px] font-semibold text-[var(--accent-text)] hover:underline disabled:opacity-50"
                  >
                    + Add Top 8
                  </button>
                  <button
                    type="button"
                    onClick={() => setScrapedImages([])}
                    className="text-[11px] text-slate-400 hover:text-rose-500"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
                {scrapedImages.map((img, i) => (
                  <div
                    key={`${img.url}-${i}`}
                    className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#0B0E11] overflow-hidden flex flex-col"
                  >
                    <div className="relative h-20 bg-slate-900">
                      <img
                        src={img.url}
                        alt={img.alt}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      {img.isGif && (
                        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono font-bold text-cyan-300">
                          GIF
                        </span>
                      )}
                    </div>
                    <div className="p-1 flex items-center gap-1">
                      <button
                        type="button"
                        disabled={importingUrl === img.url}
                        onClick={() => void handleImportScrapedFrame(img)}
                        className="flex-1 min-h-[24px] rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)] text-[10px] font-semibold"
                      >
                        {importingUrl === img.url ? '...' : '+ Frame'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyDirectUrlToSlot(img.url, img.isGif)}
                        title="Use URL directly in Pics slot"
                        className="min-h-[24px] px-1.5 rounded-md bg-slate-200 dark:bg-white/[0.08] text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Slot
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {gifError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
              {gifError}
            </div>
          )}
        </div>

        {/* Source 2: Frame Timeline & Controls */}
        <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-3 apple-card">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-white">
              GIF Frames ({gifFrames.length})
            </span>
            {gifFrames.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setGifFrames([]);
                  setGifResult(null);
                }}
                className="text-[11px] text-rose-500 hover:underline flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear All</span>
              </button>
            )}
          </div>

          {gifFrames.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-white/[0.12] rounded-xl">
              Scan a website URL, upload photos, or import from your Pics tab to build a GIF.
            </div>
          ) : (
            <div className="flex items-start gap-2 overflow-x-auto pb-1">
              {gifFrames.map((f, idx) => (
                <div
                  key={f.id}
                  className="shrink-0 w-24 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-[#0B0E11] overflow-hidden"
                >
                  <img src={f.dataUrl} alt={f.name} className="w-24 h-16 object-cover block" />
                  <div className="p-1 flex items-center justify-between gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveGifFrame(idx, -1)}
                      className="p-1 text-slate-500 hover:text-[var(--accent-text)] disabled:opacity-25"
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                    <span className="text-[10px] font-mono text-slate-500">{idx + 1}</span>
                    <button
                      type="button"
                      disabled={idx === gifFrames.length - 1}
                      onClick={() => moveGifFrame(idx, 1)}
                      className="p-1 text-slate-500 hover:text-[var(--accent-text)] disabled:opacity-25"
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGifFrames((prev) => prev.filter((x) => x.id !== f.id));
                        setGifResult(null);
                      }}
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Live Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="space-y-1 block">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
                <span>Frame Speed (Delay)</span>
                <span className="font-mono">{gifDelayMs} ms</span>
              </div>
              <input
                type="range"
                min={100}
                max={1500}
                step={50}
                value={gifDelayMs}
                onChange={(e) => {
                  setGifDelayMs(Number(e.target.value));
                  setGifResult(null);
                }}
                className="w-full accent-[var(--accent-solid)]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 block">
                GIF Dimensions
              </span>
              <select
                value={gifSizeIdx}
                onChange={(e) => {
                  setGifSizeIdx(Number(e.target.value));
                  setGifResult(null);
                }}
                className="w-full min-h-[34px] px-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100"
              >
                {GIF_SIZE_PRESETS.map((p, i) => (
                  <option key={p.label} value={i}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gifLoop}
                  onChange={(e) => {
                    setGifLoop(e.target.checked);
                    setGifResult(null);
                  }}
                  className="rounded accent-[var(--accent-solid)]"
                />
                <span>Loop forever</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setGifFitMode((m) => (m === 'cover' ? 'contain' : 'cover'));
                  setGifResult(null);
                }}
                className="min-h-[28px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium"
              >
                Fit: {gifFitMode === 'cover' ? 'Fill Crop' : 'Whole Image'}
              </button>
            </div>

            <button
              type="button"
              disabled={gifFrames.length === 0 || isEncodingGif}
              onClick={() => void handleGenerateGif()}
              className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              {isEncodingGif ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Encoding {gifProgress}%</span>
                </>
              ) : (
                <>
                  <Film className="w-3.5 h-3.5" />
                  <span>Generate GIF</span>
                </>
              )}
            </button>
          </div>

          {/* Preview Stage */}
          {(gifResult || activePreviewFrame) && (
            <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                <span>{gifResult ? 'FINAL ANIMATED GIF' : `LIVE PREVIEW · Frame ${(gifPreviewIdx % gifFrames.length) + 1}/${gifFrames.length}`}</span>
                {gifResult && (
                  <span>
                    {gifResult.width}×{gifResult.height} · {formatBytes(gifResult.sizeBytes)}
                  </span>
                )}
              </div>
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-white/[0.1] bg-slate-900 flex items-center justify-center max-h-64">
                <img
                  src={gifResult ? gifResult.dataUrl : activePreviewFrame?.dataUrl}
                  alt="GIF preview"
                  className="max-h-64 w-auto object-contain block"
                />
              </div>

              {gifResult && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleApplyGifToHtml(false)}
                    className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-solid)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Apply GIF to HTML</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyGifToHtml(true)}
                    className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Apply &amp; Auto-Arrange</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadGif}
                    className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .GIF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void flashCopied('gif-data', gifResult.dataUrl, 'Copied GIF data URL.')}
                    className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiedKey === 'gif-data' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copy Data</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderCodePane = () => (
    <div className="flex flex-col h-full min-h-0 min-w-0 w-full overflow-hidden">
      <div className="px-3 py-2.5 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#13181E]/90 flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Janitor-Safe · No JS Scripts</span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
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
                <>
                  <button
                    type="button"
                    onClick={() => void copyCssOnly()}
                    className="min-h-[32px] px-2.5 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-[var(--accent-text)]"
                  >
                    {copiedCss ? 'Copied CSS' : 'Copy CSS'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onPatchDraft({ bioDesignCss: '' });
                      setCssDraft('');
                      showNotice('Cleared CSS.');
                    }}
                    className="min-h-[32px] px-2 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-rose-500"
                    title="Clear CSS"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              {htmlCode.trim() && (
                <button
                  type="button"
                  onClick={handleClearBioHtml}
                  className="min-h-[32px] px-2.5 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-rose-500 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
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
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-semibold text-slate-500">
                  Janitor Bio HTML
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void flashCopied('edit-html', htmlDraft, 'Copied HTML draft.')}
                    className="text-[11px] text-[var(--accent-text)] inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => setHtmlDraft('')}
                    className="text-[11px] text-rose-500 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" /> Clear
                  </button>
                </div>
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
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono font-semibold text-slate-500">
                    Profile / Animation CSS
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void flashCopied('edit-css', cssDraft, 'Copied CSS draft.')}
                      className="text-[11px] text-[var(--accent-text)] inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => setCssDraft('')}
                      className="text-[11px] text-rose-500 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> Clear
                    </button>
                  </div>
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
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
            <div>No Bio HTML generated yet. Use Auto-Arrange, Design AI, or a starter template!</div>
            <button
              type="button"
              onClick={() => handleAutoArrangeLayout()}
              className="min-h-[34px] px-3.5 rounded-xl bg-[var(--accent-solid)] text-white text-xs font-semibold"
            >
              Auto-Arrange Layout
            </button>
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

          {/* 5 Sub-Pane Tabs (including GIF Maker) */}
          <div className="grid grid-cols-5 gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08] w-full sm:w-auto">
            {(
              [
                { id: 'chat', label: 'Design', icon: Wand2 },
                { id: 'preview', label: 'Preview', icon: Eye },
                { id: 'pics', label: 'Pics', icon: ImagePlus },
                { id: 'gif', label: 'GIF', icon: Film },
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
                  className={`min-h-[32px] px-1.5 sm:px-2.5 rounded-lg text-[10px] sm:text-[11px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap ${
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
        {pane === 'gif' && renderGifPane()}
        {pane === 'code' && renderCodePane()}
      </div>
    </div>
  );
};
