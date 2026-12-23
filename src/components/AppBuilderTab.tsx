import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Highlight } from 'prism-react-renderer';
import JSZip from 'jszip';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowUp,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderGit2,
  GitBranch,
  Github,
  Hand,
  Keyboard,
  Laptop,
  Loader2,
  Lock,
  Monitor,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Smartphone,
  Sparkles,
  Square,
  Tablet,
  Trash2,
  Undo2,
  Upload,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  AppSettings,
  BuilderMessage,
  BuilderProject,
  ChatMessage,
} from '../types/chat';
import { getShortModelName, sendChatRequest } from '../utils/aiClient';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  buildProjectGithubFiles,
  createGithubRepo,
  GithubRepoSummary,
  GithubUser,
  listGithubRepos,
  pushFilesToGithubRepo,
  verifyGithubToken,
} from '../utils/githubClient';
import { loadBuilderProjects, saveBuilderProjects } from '../utils/storage';
import { applyModelPresetToSystemPrompt } from '../utils/promptPresetUtils';
import { SYNTAX_THEMES } from '../utils/syntaxThemes';
import { ArevirSmileyAvatar } from './ArevirSmileyAvatar';
import { AppleSwitch } from './AppleSwitch';
import { ModelPromptPresetControl } from './ModelPromptPresetControl';
import { FrostSkatersOverlay } from './FrostSkatersOverlay';

interface AppBuilderTabProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenModelSheet: () => void;
  onOpenSettings: () => void;
}

type BuilderMobilePane = 'chat' | 'preview' | 'code' | 'github';
type BuilderRightPane = 'preview' | 'code' | 'github';
type PreviewViewport = 'mobile' | 'tablet' | 'full';
type PreviewOrientation = 'portrait' | 'landscape';
type TargetPlatform = 'mobile' | 'desktop' | 'both';

interface CodeIssue {
  line: number;
  severity: 'error' | 'warning';
  message: string;
}

const BUILDER_STARTERS = [
  {
    title: 'Cyberpunk Music Player',
    prompt:
      'Build a sleek cyberpunk neon music synthesizer & playlist player with interactive pads, animated audio visualizer bars, track switcher, and volume slider.',
  },
  {
    title: 'Daily Expense Tracker',
    prompt:
      'Build a clean mobile-first expense & budget tracker with categories, add/delete transactions, localStorage persistence, and a visual spending breakdown chart.',
  },
  {
    title: 'Habit & Focus Timer',
    prompt:
      'Build a Pomodoro focus timer and daily habit streak tracker with custom timer presets, progress ring SVG, and saved completion streaks.',
  },
  {
    title: '2D Neon Space Dodger',
    prompt:
      'Build a smooth 60fps HTML5 canvas 2D arcade game with responsive controls, score counter, high score saving, and restart screen.',
  },
];

function buildSystemPrompt(targetPlatform: TargetPlatform, orientation: PreviewOrientation): string {
  const platformRule =
    targetPlatform === 'mobile'
      ? `TARGET DEVICE & CONTROLS (CRITICAL): The user is building and playing this on a MOBILE PHONE (touchscreen).
- You MUST build touch-first controls: touch/pointer drag, tap zones, or clean on-screen touch buttons (D-pad / fire / action buttons).
- NEVER require a physical keyboard (WASD, Arrow keys, Spacebar) to play or operate the app.
- Fit cleanly inside mobile viewports (360px-430px) using \`100dvh\`, \`overflow-x: hidden\`, \`touch-action: none\` on game canvases, and >=44px touch targets.`
      : targetPlatform === 'desktop'
      ? `TARGET DEVICE & CONTROLS: The user is building this for PC / DESKTOP (keyboard & mouse).
- Include crisp keyboard controls (e.g., WASD / Arrow keys / Spacebar / shortcuts) and mouse interactions, with an on-screen control legend.`
      : `TARGET DEVICE & CONTROLS: Build for BOTH MOBILE TOUCH & PC KEYBOARD.
- Support full touch/drag or responsive on-screen touch controls on mobile/touchscreens AND full keyboard/mouse controls on desktop.`;

  const orientationHint =
    orientation === 'landscape'
      ? 'Preferred initial layout orientation: LANDSCAPE (widescreen).'
      : 'Preferred initial layout orientation: PORTRAIT (vertical, mobile-friendly).';

  return `You are an elite frontend web app builder inside ArevirVan AI.
When the user asks you to create or update an app:
1. Return a COMPLETE, self-contained, immediately runnable single-file HTML5 app inside ONE fenced \`\`\`html code block.
2. You may use Tailwind CSS CDN (<script src="https://cdn.tailwindcss.com"></script>) and clean modern CSS + vanilla JavaScript (or React 18 UMD + Babel standalone if requested), with zero build step required.
3. Make the UI genuinely polished, responsive, accessible, with real interactive state and localStorage persistence where helpful.
4. CRITICAL JAVASCRIPT HYGIENE: Never declare the same top-level \`const\`, \`let\`, \`function\`, or \`class\` identifier twice. Verify every brace \`{}\`, parenthesis \`()\`, bracket \`[]\`, and \`</script>\` tag closes cleanly before finishing.
5. ${platformRule}
6. ${orientationHint}
7. When modifying an existing app, ALWAYS output the FULL updated \`\`\`html document (never partial snippets or "// rest unchanged").
8. Keep your explanation brief (1-3 sentences) outside the code block.`;
}

function createNewProject(name = 'New App Project'): BuilderProject {
  return {
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    htmlCode: '',
    history: [],
    messages: [],
    repoOwner: '',
    repoName: '',
    updatedAt: Date.now(),
  };
}

function extractAppCodeFromResponse(raw: string): string | null {
  const htmlMatch = raw.match(/```(?:html|htm)\s*\n([\s\S]*?)```/i);
  if (htmlMatch && htmlMatch[1].trim().length > 40) {
    return htmlMatch[1].trim();
  }

  // Fallback: combine separate html/css/js blocks if model split them
  const cssMatch = raw.match(/```css\s*\n([\s\S]*?)```/i);
  const jsMatch = raw.match(/```(?:js|javascript)\s*\n([\s\S]*?)```/i);
  if (htmlMatch?.[1] || (cssMatch?.[1] && jsMatch?.[1])) {
    const bodyContent = htmlMatch?.[1]?.trim() || '<div id="app"></div>';
    const css = cssMatch?.[1]?.trim() || '';
    const js = jsMatch?.[1]?.trim() || '';
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>App Preview</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>${css}</style>
</head>
<body>
${bodyContent}
<script>${js}</script>
</body>
</html>`;
  }

  // Raw HTML document without fences
  const docIdx = raw.search(/<!doctype\s+html|<html[\s>]/i);
  if (docIdx !== -1) {
    const slice = raw.slice(docIdx).trim();
    if (slice.length > 60) return slice;
  }

  return null;
}

function inspectCodeSize(code: string): {
  bytes: number;
  lineCount: number;
  isLargeOrMinified: boolean;
} {
  if (!code) return { bytes: 0, lineCount: 0, isLargeOrMinified: false };
  const bytes = code.length;
  let lineCount = 1;
  let lineStart = 0;
  let hasLongLine = false;
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) {
      if (i - lineStart > 2000) {
        hasLongLine = true;
      }
      lineStart = i + 1;
      lineCount++;
    }
  }
  if (code.length - lineStart > 2000) {
    hasLongLine = true;
  }
  return {
    bytes,
    lineCount,
    isLargeOrMinified: bytes > 35000 || lineCount > 1200 || hasLongLine,
  };
}

function isMinifiedJsBlock(body: string): boolean {
  if (body.length > 30000) return true;
  let lineStart = 0;
  for (let i = 0; i < body.length; i++) {
    if (body.charCodeAt(i) === 10) {
      if (i - lineStart > 1800) return true;
      lineStart = i + 1;
    }
  }
  return body.length - lineStart > 1800;
}

function injectEnhancementIntoBundle(baseHtml: string, aiSnippet: string): string {
  const cleanSnippet = aiSnippet.trim();
  if (!cleanSnippet) return baseHtml;
  const markerBlock = `\n<!-- ArevirVan AI Enhancement -->\n${cleanSnippet}\n<!-- /ArevirVan AI Enhancement -->\n`;
  if (/<\/body>/i.test(baseHtml)) {
    return baseHtml.replace(/<\/body>/i, `${markerBlock}</body>`);
  }
  if (/<\/html>/i.test(baseHtml)) {
    return baseHtml.replace(/<\/html>/i, `${markerBlock}</html>`);
  }
  return `${baseHtml}${markerBlock}`;
}

/**
 * Pure static analyzer (zero eval/new Function) that locates common HTML/JS errors
 * with exact line numbers, while safely skipping minified/compiled APK bundles.
 */
function analyzeHtmlCode(
  htmlCode: string,
  targetPlatform: TargetPlatform
): { issues: CodeIssue[]; flaggedLines: Set<number>; skippedMinifiedScripts: boolean } {
  const issues: CodeIssue[] = [];
  const flaggedLines = new Set<number>();
  let skippedMinifiedScripts = false;

  if (!htmlCode.trim()) {
    return { issues, flaggedLines, skippedMinifiedScripts };
  }

  const pushIssue = (line: number, severity: 'error' | 'warning', message: string) => {
    const safeLine = Math.max(1, line);
    issues.push({ line: safeLine, severity, message });
    flaggedLines.add(safeLine);
  };

  const getLineAt = (index: number): number => {
    let line = 1;
    for (let i = 0; i < index && i < htmlCode.length; i++) {
      if (htmlCode.charCodeAt(i) === 10) line++;
    }
    return line;
  };

  // 1. Check basic HTML tag closures (detect truncated responses)
  const openStyleCount = (htmlCode.match(/<style\b[^>]*>/gi) || []).length;
  const closeStyleCount = (htmlCode.match(/<\/style>/gi) || []).length;
  if (openStyleCount > closeStyleCount) {
    const idx = htmlCode.search(/<style\b[^>]*>/i);
    pushIssue(getLineAt(idx >= 0 ? idx : 0), 'error', 'Unclosed <style> tag (output may be cut off).');
  }

  if (/<html\b/i.test(htmlCode) && !/<\/html>/i.test(htmlCode)) {
    const lines = htmlCode.split('\n').length;
    pushIssue(lines, 'error', 'Missing closing </html> tag (app code looks incomplete).');
  }

  // 2. Extract inline <script> blocks with line offsets
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)(<\/script>|$)/gi;
  let match: RegExpExecArray | null;
  const topLevelDecls = new Map<string, number>();
  let combinedInlineJs = '';

  while ((match = scriptRegex.exec(htmlCode)) !== null) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    const closeTag = match[3] || '';
    const openTagLine = getLineAt(match.index);

    // Skip external CDN script tags unless they lack closing tag
    if (/\bsrc\s*=/i.test(attrs) && closeTag) {
      continue;
    }

    // Skip non-JS data blocks (importmap, application/json, ld+json)
    if (/\btype\s*=\s*["'](?:application\/(?:json|ld\+json)|importmap)["']/i.test(attrs)) {
      continue;
    }

    if (!closeTag) {
      pushIssue(openTagLine, 'error', 'Unclosed <script> tag — missing </script>.');
    }

    if (!body.trim()) continue;

    // Never run the naive character scanner on compiled/minified JS bundles (e.g. Vite/Capacitor APKs)
    if (isMinifiedJsBlock(body)) {
      skippedMinifiedScripts = true;
      continue;
    }

    combinedInlineJs += '\n' + body;

    const bodyStartIndex = match.index + match[0].indexOf('>') + 1;
    let currentLine = getLineAt(bodyStartIndex);

    // Character-by-character JS lexical scanner
    type Mode = 'code' | 'sq' | 'dq' | 'tpl' | 'sl_comment' | 'ml_comment' | 'regex';
    let mode: Mode = 'code';
    let modeStartLine = currentLine;
    const stack: Array<{ ch: '{' | '(' | '['; line: number }> = [];
    let escaped = false;
    let lastSigToken = ';'; // used to disambiguate '/' division vs regex literal
    let identBuf = '';
    let lineTextAtDepth0 = '';

    const recordTopLevelDecl = (stmt: string, stmtLine: number) => {
      const fnMatch = stmt.match(/^\s*(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/);
      if (fnMatch) {
        const name = fnMatch[1];
        const prevLine = topLevelDecls.get(name);
        if (prevLine !== undefined) {
          pushIssue(
            stmtLine,
            'error',
            `Duplicate function '${name}' (already declared on line ${prevLine}).`
          );
        } else {
          topLevelDecls.set(name, stmtLine);
        }
        return;
      }

      const varMatch = stmt.match(/^\s*(const|let|class)\s+([A-Za-z_$][\w$]*)\b/);
      if (varMatch) {
        const name = varMatch[2];
        const prevLine = topLevelDecls.get(name);
        if (prevLine !== undefined) {
          pushIssue(
            stmtLine,
            'error',
            `Identifier '${name}' is already declared (first declared on line ${prevLine}).`
          );
        } else {
          topLevelDecls.set(name, stmtLine);
        }
      }
    };

    const regexPreTokens = new Set([
      ';', '=', '(', '[', '{', ',', ':', '?', '!', '&', '|', '^', '~', '+', '-', '*', '/', '%', '<', '>',
      'return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'else', 'do', 'yield', 'await',
    ]);

    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      const next = body[i + 1] || '';

      if (ch === '\n') {
        if (mode === 'code' && stack.length === 0 && lineTextAtDepth0.trim()) {
          recordTopLevelDecl(lineTextAtDepth0, currentLine);
        }
        lineTextAtDepth0 = '';
        identBuf = '';
        if (mode === 'sl_comment' || mode === 'regex') {
          mode = 'code';
        }
        currentLine++;
        escaped = false;
        continue;
      }

      if (mode === 'sl_comment') continue;

      if (mode === 'ml_comment') {
        if (ch === '*' && next === '/') {
          mode = 'code';
          i++;
        }
        continue;
      }

      if (mode === 'sq' || mode === 'dq' || mode === 'tpl' || mode === 'regex') {
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          continue;
        }
        if (
          (mode === 'sq' && ch === "'") ||
          (mode === 'dq' && ch === '"') ||
          (mode === 'tpl' && ch === '`') ||
          (mode === 'regex' && ch === '/')
        ) {
          lastSigToken = mode === 'regex' ? 'regex' : 'str';
          mode = 'code';
        }
        continue;
      }

      // mode === 'code'
      if (ch === '/' && next === '/') {
        mode = 'sl_comment';
        identBuf = '';
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        mode = 'ml_comment';
        modeStartLine = currentLine;
        identBuf = '';
        i++;
        continue;
      }
      if (ch === "'") {
        mode = 'sq';
        modeStartLine = currentLine;
        identBuf = '';
        continue;
      }
      if (ch === '"') {
        mode = 'dq';
        modeStartLine = currentLine;
        identBuf = '';
        continue;
      }
      if (ch === '`') {
        mode = 'tpl';
        modeStartLine = currentLine;
        identBuf = '';
        continue;
      }
      if (ch === '/') {
        if (regexPreTokens.has(lastSigToken)) {
          mode = 'regex';
          modeStartLine = currentLine;
          identBuf = '';
          continue;
        }
      }

      if (stack.length === 0) {
        lineTextAtDepth0 += ch;
        if (ch === ';') {
          recordTopLevelDecl(lineTextAtDepth0, currentLine);
          lineTextAtDepth0 = '';
        }
      }

      if (/[A-Za-z0-9_$]/.test(ch)) {
        identBuf += ch;
      } else {
        if (identBuf) {
          lastSigToken = identBuf;
          identBuf = '';
        }
        if (!/\s/.test(ch)) {
          lastSigToken = ch;
        }
      }

      if (ch === '{' || ch === '(' || ch === '[') {
        stack.push({ ch, line: currentLine });
      } else if (ch === '}' || ch === ')' || ch === ']') {
        const expected = ch === '}' ? '{' : ch === ')' ? '(' : '[';
        const top = stack[stack.length - 1];
        if (!top) {
          pushIssue(currentLine, 'error', `Unexpected closing '${ch}' with no matching '${expected}'.`);
        } else if (top.ch !== expected) {
          pushIssue(
            currentLine,
            'error',
            `Mismatched '${ch}' (expected closing for '${top.ch}' opened on line ${top.line}).`
          );
          stack.pop();
        } else {
          stack.pop();
        }
      }
    }

    if (mode === 'code' && stack.length === 0 && lineTextAtDepth0.trim()) {
      recordTopLevelDecl(lineTextAtDepth0, currentLine);
    }

    if (mode === 'sq' || mode === 'dq' || mode === 'tpl') {
      pushIssue(modeStartLine, 'error', 'Unclosed string or template literal in <script>.');
    } else if (mode === 'ml_comment') {
      pushIssue(modeStartLine, 'error', 'Unclosed /* comment */ in <script>.');
    }

    if (stack.length > 0) {
      const lastOpen = stack[stack.length - 1];
      pushIssue(
        lastOpen.line,
        'error',
        `Unclosed '${lastOpen.ch}' inside <script> (opened on line ${lastOpen.line}).`
      );
    }
  }

  // 3. Warn if built for Phone Touch but script only uses keyboard controls
  if (!skippedMinifiedScripts && targetPlatform === 'mobile' && combinedInlineJs) {
    const hasKeyboard =
      /\b(keydown|keyup|keypress)\b|['"](ArrowUp|ArrowDown|ArrowLeft|ArrowRight|KeyW|KeyA|KeyS|KeyD)['"]/.test(
        combinedInlineJs
      );
    const hasTouch =
      /\b(touchstart|touchmove|touchend|pointerdown|pointermove|pointerup|ontouchstart)\b/.test(
        combinedInlineJs
      );
    if (hasKeyboard && !hasTouch) {
      const kbMatch = htmlCode.match(/\b(keydown|keyup|ArrowUp|KeyW)\b/);
      const kbLine = kbMatch?.index !== undefined ? getLineAt(kbMatch.index) : 1;
      pushIssue(
        kbLine,
        'warning',
        'Keyboard-only controls detected while Target Controls is Phone · Touch. Tap "Fix with AI" to add touch controls.'
      );
    }
  }

  return { issues: issues.slice(0, 12), flaggedLines, skippedMinifiedScripts };
}

function buildSandboxedPreviewHtml(htmlCode: string): string {
  const errorTrapScript = `<script>
(function(){
  function sendErr(msg){
    try{
      parent.postMessage({ source: 'arevirvan-preview', type: 'error', message: String(msg || 'Unknown preview error') }, '*');
    }catch(_){}
  }
  window.addEventListener('error', function(e){
    sendErr(e && e.message ? e.message : 'Script runtime error');
  });
  window.addEventListener('unhandledrejection', function(e){
    var reason = e && e.reason ? (e.reason.message || String(e.reason)) : 'Unhandled promise rejection';
    sendErr(reason);
  });
})();
<\/script>`;

  if (/<head[^>]*>/i.test(htmlCode)) {
    return htmlCode.replace(/<head([^>]*)>/i, `<head$1>${errorTrapScript}`);
  }
  if (/<html[^>]*>/i.test(htmlCode)) {
    return htmlCode.replace(/<html([^>]*)>/i, `<html$1><head>${errorTrapScript}</head>`);
  }
  return `<!DOCTYPE html><html><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />${errorTrapScript}</head><body>${htmlCode}</body></html>`;
}

export const AppBuilderTab: React.FC<AppBuilderTabProps> = ({
  settings,
  onUpdateSettings,
  onOpenModelSheet,
  onOpenSettings,
}) => {
  const [projects, setProjects] = useState<BuilderProject[]>(() => {
    const loaded = loadBuilderProjects();
    return loaded.length > 0 ? loaded : [createNewProject('My First App')];
  });
  const [activeProjectId, setActiveProjectId] = useState<string>(() => {
    const loaded = loadBuilderProjects();
    return loaded[0]?.id || '';
  });

  const [mobilePane, setMobilePane] = useState<BuilderMobilePane>('chat');
  const [rightPane, setRightPane] = useState<BuilderRightPane>('preview');
  const [viewport, setViewport] = useState<PreviewViewport>('mobile');
  const [orientation, setOrientation] = useState<PreviewOrientation>('portrait');
  const [targetPlatform, setTargetPlatform] = useState<TargetPlatform>('mobile');
  const [previewKey, setPreviewKey] = useState(0);
  const [previewError, setPreviewError] = useState('');

  const [promptInput, setPromptInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [streamingThinking, setStreamingThinking] = useState('');
  const [buildStage, setBuildStage] = useState<'connecting' | 'thinking' | 'coding' | 'finalizing'>('connecting');
  const [buildStartedAt, setBuildStartedAt] = useState<number | null>(null);
  const [firstTokenAt, setFirstTokenAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [buildPayloadMeta, setBuildPayloadMeta] = useState<{
    contextKb: number;
    historyCount: number;
    overlayMode: boolean;
  } | null>(null);
  const [expandedMsgThinkingId, setExpandedMsgThinkingId] = useState<string | null>(null);

  const [showLiveMonitor, setShowLiveMonitor] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('arevirvan_builder_live_monitor');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [showLiveThinking, setShowLiveThinking] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('arevirvan_builder_live_thinking');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [showLiveCodeStream, setShowLiveCodeStream] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('arevirvan_builder_live_stream');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [fastBuildMode, setFastBuildMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('arevirvan_builder_fast_mode');
      return saved === '1';
    } catch {
      return false;
    }
  });

  const [projectPickerOpen, setProjectPickerOpen] = useState(false);

  const [isEditingCode, setIsEditingCode] = useState(false);
  const [forceRawLargeEdit, setForceRawLargeEdit] = useState(false);
  const [viewerCharLimit, setViewerCharLimit] = useState(16000);
  const [codeDraft, setCodeDraft] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState('');

  const thinkingStreamRef = useRef<HTMLPreElement>(null);
  const codeStreamRef = useRef<HTMLPreElement>(null);

  // Preview stage size measurement for auto-scale fit on phones
  const previewStageRef = useRef<HTMLDivElement>(null);
  const [previewStageSize, setPreviewStageSize] = useState<{ w: number; h: number }>({
    w: 360,
    h: 560,
  });

  // GitHub state
  const [tokenInput, setTokenInput] = useState(() => settings.githubToken || '');
  const [showToken, setShowToken] = useState(false);
  const [copiedGhToken, setCopiedGhToken] = useState(false);
  const [ghUser, setGhUser] = useState<GithubUser | null>(null);
  const [ghRepos, setGhRepos] = useState<GithubRepoSummary[]>([]);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState('');
  const [repoMode, setRepoMode] = useState<'existing' | 'new'>('new');
  const [selectedRepoFull, setSelectedRepoFull] = useState('');
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const codeHealthRef = useRef<HTMLDivElement>(null);
  const [commitMessage, setCommitMessage] = useState('Update app from ArevirVan AI Builder');
  const [includeApkWorkflow, setIncludeApkWorkflow] = useState(true);
  const [pushingGh, setPushingGh] = useState(false);
  const [pushStatus, setPushStatus] = useState('');
  const [pushResult, setPushResult] = useState<{
    repoUrl: string;
    actionsUrl: string;
    pushedCount: number;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  useEffect(() => {
    saveBuilderProjects(projects);
  }, [projects]);

  useEffect(() => {
    try {
      localStorage.setItem('arevirvan_builder_live_monitor', showLiveMonitor ? '1' : '0');
      localStorage.setItem('arevirvan_builder_live_thinking', showLiveThinking ? '1' : '0');
      localStorage.setItem('arevirvan_builder_live_stream', showLiveCodeStream ? '1' : '0');
      localStorage.setItem('arevirvan_builder_fast_mode', fastBuildMode ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [showLiveMonitor, showLiveThinking, showLiveCodeStream, fastBuildMode]);

  useEffect(() => {
    if (!isGenerating || !buildStartedAt) return;
    setElapsedMs(Date.now() - buildStartedAt);
    const timer = setInterval(() => {
      setElapsedMs(Date.now() - buildStartedAt);
    }, 250);
    return () => clearInterval(timer);
  }, [isGenerating, buildStartedAt]);

  useEffect(() => {
    if (thinkingStreamRef.current) {
      thinkingStreamRef.current.scrollTop = thinkingStreamRef.current.scrollHeight;
    }
  }, [streamingThinking]);

  useEffect(() => {
    if (codeStreamRef.current) {
      codeStreamRef.current.scrollTop = codeStreamRef.current.scrollHeight;
    }
  }, [streamingReply]);

  useEffect(() => {
    setTokenInput(settings.githubToken || '');
  }, [settings.githubToken]);

  useEffect(() => {
    setCodeDraft(activeProject?.htmlCode || '');
    setIsEditingCode(false);
    setForceRawLargeEdit(false);
    setViewerCharLimit(16000);
    setPreviewError('');
    setPushResult(null);
    if (activeProject && !newRepoName) {
      const slug = activeProject.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 28);
      if (slug) setNewRepoName(slug);
    }
  }, [activeProject?.id]);

  // Measure preview container so Landscape & PC layouts scale cleanly inside phone screens
  useEffect(() => {
    const el = previewStageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setPreviewStageSize({
          w: Math.max(200, Math.floor(rect.width - 16)),
          h: Math.max(200, Math.floor(rect.height - 16)),
        });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mobilePane, rightPane, activeProject?.htmlCode]);

  // Listen strictly to our own sandboxed preview iframe for runtime errors
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { source?: unknown; type?: unknown; message?: unknown } | null;
      if (
        data &&
        data.source === 'arevirvan-preview' &&
        data.type === 'error' &&
        typeof data.message === 'string'
      ) {
        setPreviewError(data.message.slice(0, 240));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const updateActiveProject = useCallback(
    (updater: (prev: BuilderProject) => BuilderProject) => {
      setProjects((prevList) =>
        prevList.map((p) => (p.id === activeProject.id ? updater(p) : p))
      );
    },
    [activeProject.id]
  );

  const previewSrcDoc = useMemo(() => {
    if (!activeProject?.htmlCode) return '';
    return buildSandboxedPreviewHtml(activeProject.htmlCode);
  }, [activeProject?.htmlCode]);

  const codeMeta = useMemo(
    () => inspectCodeSize(activeProject?.htmlCode || ''),
    [activeProject?.htmlCode]
  );

  const codeDiagnostics = useMemo(
    () => analyzeHtmlCode(activeProject?.htmlCode || '', targetPlatform),
    [activeProject?.htmlCode, targetPlatform]
  );

  const totalIssueCount = codeDiagnostics.issues.length + (previewError ? 1 : 0);

  const previewGeometry = useMemo(() => {
    const availW = previewStageSize.w;
    const availH = previewStageSize.h;

    if (viewport === 'mobile' && orientation === 'portrait') {
      return {
        responsiveFill: true,
        maxWidthClass: 'max-w-[390px]',
        targetW: Math.min(390, availW),
        targetH: availH,
        scale: 1,
        label: '390×Auto',
      };
    }

    if (viewport === 'full' && orientation === 'portrait' && availW >= 820) {
      return {
        responsiveFill: true,
        maxWidthClass: 'max-w-none',
        targetW: availW,
        targetH: availH,
        scale: 1,
        label: 'Full',
      };
    }

    let targetW = 760;
    let targetH = 390;
    if (viewport === 'mobile' && orientation === 'landscape') {
      targetW = 760;
      targetH = 390;
    } else if (viewport === 'tablet' && orientation === 'portrait') {
      targetW = 768;
      targetH = 1024;
    } else if (viewport === 'tablet' && orientation === 'landscape') {
      targetW = 1024;
      targetH = 680;
    } else if (viewport === 'full' && orientation === 'landscape') {
      targetW = 1280;
      targetH = 720;
    } else {
      // viewport === 'full' & portrait on narrow mobile screen -> show scaled PC frame cleanly
      targetW = 960;
      targetH = 680;
    }

    const scale = Math.min(1, availW / targetW, availH / targetH);
    return {
      responsiveFill: false,
      maxWidthClass: '',
      targetW,
      targetH,
      scale,
      label: `${targetW}×${targetH} (${Math.round(scale * 100)}%)`,
    };
  }, [viewport, orientation, previewStageSize]);

  const handleCreateProject = () => {
    const next = createNewProject(`App ${projects.length + 1}`);
    setProjects((prev) => [next, ...prev]);
    setActiveProjectId(next.id);
    setProjectPickerOpen(false);
    setMobilePane('chat');
  };

  const handleDeleteProject = (id: string) => {
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (remaining.length === 0) {
        const fresh = createNewProject('My App');
        setActiveProjectId(fresh.id);
        return [fresh];
      }
      if (activeProjectId === id) {
        setActiveProjectId(remaining[0].id);
      }
      return remaining;
    });
  };

  const runBuilderRequest = async (
    historySnapshot: BuilderMessage[],
    currentHtmlCode: string
  ) => {
    if (!settings.apiKey.trim()) {
      onOpenSettings();
      return;
    }

    const startTime = Date.now();
    let recordedFirstTokenAt: number | null = null;

    setPreviewError('');
    setStreamingReply('');
    setStreamingThinking('');
    setBuildStage('connecting');
    setBuildStartedAt(startTime);
    setFirstTokenAt(null);
    setElapsedMs(0);
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);

    setIsGenerating(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const isHugeCompiledBundle = currentHtmlCode.length > 85000;

    // Build message context for sendChatRequest, guarding huge compiled APK bundles from overflowing context
    const recentSlice = historySnapshot.slice(-8);
    const apiMessages: ChatMessage[] = recentSlice.map((m, idx, arr) => {
      const isLatestUser = idx === arr.length - 1 && m.role === 'user';
      let contentWithCode = m.content;
      if (isLatestUser && currentHtmlCode) {
        if (isHugeCompiledBundle) {
          const headMatch = currentHtmlCode.match(/<head[^>]*>([\s\S]{0,3000})<\/head>/i);
          const headSnippet = headMatch ? headMatch[1] : currentHtmlCode.slice(0, 2500);
          contentWithCode = `The active project is a large compiled APK web bundle (${Math.round(
            currentHtmlCode.length / 1024
          )} KB). DO NOT try to rewrite the entire minified bundle.
Instead, return ONLY a clean enhancement snippet inside \`\`\`html containing <style>...</style> overrides and/or a small <script>...</script> enhancer to inject into the page.

<head> excerpt:
\`\`\`html
${headSnippet}
\`\`\`

User request: ${m.content}`;
        } else {
          contentWithCode = `Current index.html code:\n\`\`\`html\n${currentHtmlCode}\n\`\`\`\n\nUser request: ${m.content}`;
        }
      }
      return {
        id: m.id,
        role: m.role,
        content: contentWithCode,
        timestamp: m.timestamp,
      };
    });

    const totalPayloadChars = apiMessages.reduce((acc, m) => acc + m.content.length, 0);
    setBuildPayloadMeta({
      contextKb: Math.max(1, Math.round(totalPayloadChars / 1024)),
      historyCount: apiMessages.length,
      overlayMode: isHugeCompiledBundle,
    });

    const builderSettings: AppSettings = {
      ...settings,
      systemPrompt: applyModelPresetToSystemPrompt(
        buildSystemPrompt(targetPlatform, orientation),
        settings
      ),
      webSearchEnabled: false,
      ...(fastBuildMode
        ? {
            thinkingEffort: 'minimal',
            hideThinkingCompletely: true,
          }
        : showLiveThinking
        ? {
            hideThinkingCompletely: false,
          }
        : {}),
    };

    try {
      const result = await sendChatRequest(
        apiMessages,
        builderSettings,
        {
          signal: controller.signal,
          onUpdate: (partial) => {
            const hasContent = Boolean(partial.content && partial.content.length > 0);
            const hasThinking = Boolean(partial.thinking && partial.thinking.length > 0);
            if (!recordedFirstTokenAt && (hasContent || hasThinking)) {
              recordedFirstTokenAt = Date.now();
              setFirstTokenAt(recordedFirstTokenAt);
            }
            if (hasContent) {
              setBuildStage('coding');
            } else if (hasThinking) {
              setBuildStage('thinking');
            }
            setStreamingReply(partial.content);
            setStreamingThinking(partial.thinking);
          },
        },
        ''
      );

      setBuildStage('finalizing');
      const durationMs = Date.now() - startTime;
      let extracted = extractAppCodeFromResponse(result.content);
      if (extracted && isHugeCompiledBundle) {
        const looksFullDoc = /<!doctype\s+html|<html[\s>]/i.test(extracted) && extracted.length > 40000;
        if (!looksFullDoc) {
          extracted = injectEnhancementIntoBundle(currentHtmlCode, extracted);
        }
      }
      const assistantMsg: BuilderMessage = {
        id: `bmsg-${Date.now()}-a`,
        role: 'assistant',
        content: extracted
          ? result.content.replace(/```[\s\S]*?```/g, '').trim() ||
            (isHugeCompiledBundle
              ? 'Applied enhancement layer onto your APK web bundle.'
              : 'App updated and rendered in Live Preview.')
          : result.content,
        thinking: result.thinking?.trim() ? result.thinking.trim() : undefined,
        buildDurationMs: durationMs,
        timestamp: Date.now(),
        model: settings.model,
        hasCode: Boolean(extracted),
      };

      updateActiveProject((p) => ({
        ...p,
        htmlCode: extracted || p.htmlCode,
        history:
          extracted && p.htmlCode && p.htmlCode !== extracted
            ? [...p.history.slice(-8), p.htmlCode]
            : p.history,
        messages: [...historySnapshot, assistantMsg],
        updatedAt: Date.now(),
      }));

      if (extracted) {
        setCodeDraft(extracted);
        setPreviewKey((k) => k + 1);
        setRightPane('preview');
        setMobilePane('preview');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        const errMsg = err instanceof Error ? err.message : 'Generation failed.';
        const failMsg: BuilderMessage = {
          id: `bmsg-${Date.now()}-err`,
          role: 'assistant',
          content: '',
          error: errMsg,
          buildDurationMs: Date.now() - startTime,
          timestamp: Date.now(),
          model: settings.model,
        };
        updateActiveProject((p) => ({
          ...p,
          messages: [...historySnapshot, failMsg],
          updatedAt: Date.now(),
        }));
      }
    } finally {
      setIsGenerating(false);
      setStreamingReply('');
      setStreamingThinking('');
      setBuildStartedAt(null);
      setFirstTokenAt(null);
      setBuildPayloadMeta(null);
      abortRef.current = null;
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  const handleSendBuildPrompt = async (customText?: string) => {
    const text = (customText ?? promptInput).trim();
    if (!text || isGenerating) return;

    if (!settings.apiKey.trim()) {
      onOpenSettings();
      return;
    }

    if (!customText) {
      setPromptInput('');
    }

    const userMsg: BuilderMessage = {
      id: `bmsg-${Date.now()}-u`,
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };

    const nextName =
      activeProject.messages.length === 0
        ? text.replace(/[^a-zA-Z0-9\s-]/g, '').trim().slice(0, 34) || activeProject.name
        : activeProject.name;

    const historySnapshot = [...activeProject.messages, userMsg];
    updateActiveProject((p) => ({
      ...p,
      name: nextName,
      messages: historySnapshot,
      updatedAt: Date.now(),
    }));

    await runBuilderRequest(historySnapshot, activeProject.htmlCode);
  };

  const handleRetryOrRegenerate = async (messageId: string) => {
    if (isGenerating) return;
    const msgs = activeProject.messages;
    const idx = msgs.findIndex((m) => m.id === messageId);
    if (idx === -1) return;

    let userIdx = idx;
    if (msgs[idx].role !== 'user') {
      userIdx = -1;
      for (let i = idx - 1; i >= 0; i--) {
        if (msgs[i].role === 'user') {
          userIdx = i;
          break;
        }
      }
    }
    if (userIdx === -1) return;

    const trimmedHistory = msgs.slice(0, userIdx + 1);
    updateActiveProject((p) => ({
      ...p,
      messages: trimmedHistory,
      updatedAt: Date.now(),
    }));

    await runBuilderRequest(trimmedHistory, activeProject.htmlCode);
  };

  const handleCopyBuilderMessage = async (msgId: string, text: string) => {
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId((curr) => (curr === msgId ? null : curr)), 1600);
    }
  };

  const handleFixIssuesWithAi = () => {
    const parts: string[] = [];
    if (previewError) {
      parts.push(`Runtime error: ${previewError}`);
    }
    if (codeDiagnostics.issues.length > 0) {
      parts.push(
        'Static code issues found:\n' +
          codeDiagnostics.issues.map((i) => `- Line ${i.line}: ${i.message}`).join('\n')
      );
    }
    const controlHint =
      targetPlatform === 'mobile'
        ? 'Also ensure full touchscreen / mobile touch button controls (do not require physical keyboard).'
        : targetPlatform === 'desktop'
        ? 'Ensure smooth keyboard & mouse controls.'
        : 'Support both mobile touch controls and PC keyboard controls.';

    setMobilePane('chat');
    void handleSendBuildPrompt(
      `Fix the following issue(s) in index.html and return the COMPLETE, clean, working HTML document:\n\n${parts.join(
        '\n\n'
      )}\n\n${controlHint}`
    );
  };

  const handleStopGenerating = () => {
    abortRef.current?.abort();
  };

  const handleUndoCode = () => {
    if (!activeProject.history.length) return;
    const prevCode = activeProject.history[activeProject.history.length - 1];
    updateActiveProject((p) => ({
      ...p,
      htmlCode: prevCode,
      history: p.history.slice(0, -1),
      updatedAt: Date.now(),
    }));
    setCodeDraft(prevCode);
    setPreviewError('');
    setPreviewKey((k) => k + 1);
  };

  const handleApplyManualCode = () => {
    updateActiveProject((p) => ({
      ...p,
      htmlCode: codeDraft,
      history: p.htmlCode && p.htmlCode !== codeDraft ? [...p.history.slice(-8), p.htmlCode] : p.history,
      updatedAt: Date.now(),
    }));
    setIsEditingCode(false);
    setPreviewError('');
    setPreviewKey((k) => k + 1);
    setRightPane('preview');
    setMobilePane('preview');
  };

  const handleDownloadHtml = () => {
    if (!activeProject.htmlCode) return;
    const blob = new Blob([activeProject.htmlCode], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug =
      activeProject.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'arevirvan-app';
    a.download = `${slug}.html`;
    a.click();
    URL.revokeObjectURL(url);
    setExportNotice('Downloaded HTML file.');
    setTimeout(() => setExportNotice(''), 2000);
  };

  const handleDownloadProjectZip = async () => {
    if (!activeProject.htmlCode) return;
    const zip = new JSZip();
    const files = buildProjectGithubFiles(activeProject.name, activeProject.htmlCode, true);
    for (const f of files) {
      if (f.contentBase64 !== undefined) {
        zip.file(f.path, f.contentBase64, { base64: true });
      } else {
        zip.file(f.path, f.content ?? '');
      }
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug =
      activeProject.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'arevirvan-app';
    a.download = `${slug}-apk-ready.zip`;
    a.click();
    URL.revokeObjectURL(url);
    setExportNotice('Downloaded APK-ready project ZIP.');
    setTimeout(() => setExportNotice(''), 2200);
  };

  const handleCopyCode = async () => {
    if (!activeProject.htmlCode) return;
    const ok = await copyTextToClipboard(activeProject.htmlCode);
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  const handleConnectGithub = async () => {
    const clean = tokenInput.trim();
    if (!clean) {
      setGhError('Paste your GitHub Personal Access Token first.');
      return;
    }
    setGhLoading(true);
    setGhError('');
    try {
      const user = await verifyGithubToken(clean);
      const repos = await listGithubRepos(clean);
      setGhUser(user);
      setGhRepos(repos);
      onUpdateSettings({ githubToken: clean });
      if (repos.length > 0 && !selectedRepoFull) {
        setSelectedRepoFull(repos[0].fullName);
      }
      if (!newRepoName) {
        const slug = activeProject.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 28);
        setNewRepoName(slug || 'arevirvan-app');
      }
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'GitHub connection failed.');
    } finally {
      setGhLoading(false);
    }
  };

  const handlePushToGithub = async () => {
    if (!activeProject.htmlCode) {
      setGhError('Generate or add app code first before pushing to GitHub.');
      return;
    }
    const token = tokenInput.trim() || settings.githubToken?.trim() || '';
    if (!token) {
      setGhError('Save and connect your GitHub token first.');
      return;
    }

    setPushingGh(true);
    setGhError('');
    setPushResult(null);
    setPushStatus('Connecting to GitHub...');

    try {
      let targetOwner = '';
      let targetRepo = '';
      let branch = 'main';

      if (repoMode === 'new') {
        const created = await createGithubRepo(
          token,
          newRepoName || 'arevirvan-app',
          newRepoPrivate,
          `${activeProject.name} — built with ArevirVan AI`
        );
        targetOwner = created.owner;
        targetRepo = created.name;
        branch = created.defaultBranch || 'main';
        setGhRepos((prev) => [created, ...prev.filter((r) => r.fullName !== created.fullName)]);
        setSelectedRepoFull(created.fullName);
        setRepoMode('existing');
      } else {
        const found = ghRepos.find((r) => r.fullName === selectedRepoFull);
        if (!found) {
          throw new Error('Select a repository or switch to Create New Repo.');
        }
        targetOwner = found.owner;
        targetRepo = found.name;
        branch = found.defaultBranch || 'main';
      }

      const files = buildProjectGithubFiles(
        activeProject.name,
        activeProject.htmlCode,
        includeApkWorkflow
      );

      const res = await pushFilesToGithubRepo({
        token,
        owner: targetOwner,
        repo: targetRepo,
        branch,
        commitMessage: commitMessage.trim() || 'Update app via ArevirVan AI',
        files,
        onProgress: (status) => setPushStatus(status),
      });

      setPushResult(res);
      setPushStatus('');
      updateActiveProject((p) => ({
        ...p,
        repoOwner: targetOwner,
        repoName: targetRepo,
        updatedAt: Date.now(),
      }));
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Push to GitHub failed.');
      setPushStatus('');
    } finally {
      setPushingGh(false);
    }
  };

  const activeThemeObj = SYNTAX_THEMES[settings.syntaxTheme] || SYNTAX_THEMES.oneDark;
  const lineCount = codeMeta.lineCount;

  // Target Controls & Live Monitor Toggle Strip
  const renderTargetControlsBar = () => (
    <div className="px-3 pt-2 pb-1.5 border-t border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#0B0E11]/92 space-y-1.5 shrink-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Made for:
        </span>
        <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08]">
          {(
            [
              { id: 'mobile', label: 'Phone · Touch', shortLabel: 'Touch', icon: Hand },
              { id: 'desktop', label: 'PC · Keys', shortLabel: 'PC', icon: Keyboard },
              { id: 'both', label: 'Both', shortLabel: 'Both', icon: Laptop },
            ] as Array<{
              id: TargetPlatform;
              label: string;
              shortLabel: string;
              icon: typeof Hand;
            }>
          ).map((item) => {
            const Icon = item.icon;
            const active = targetPlatform === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTargetPlatform(item.id);
                  if (item.id === 'mobile') setViewport('mobile');
                  if (item.id === 'desktop') setViewport('full');
                }}
                className={`min-h-[28px] px-2 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#1F2937] text-[var(--accent-text)] shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span className="sm:hidden">{item.shortLabel}</span>
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Progress & Speed Toggles */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => setShowLiveMonitor((v) => !v)}
          className={`min-h-[26px] px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
            showLiveMonitor
              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
              : 'bg-slate-100 dark:bg-[#13181E] border-slate-200/80 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
          }`}
        >
          <Activity className="w-3 h-3" />
          <span>Live View {showLiveMonitor ? 'ON' : 'OFF'}</span>
        </button>

        {showLiveMonitor && (
          <>
            <button
              type="button"
              onClick={() => setShowLiveThinking((v) => !v)}
              className={`min-h-[26px] px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                showLiveThinking
                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                  : 'bg-slate-100 dark:bg-[#13181E] border-slate-200/80 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
              }`}
            >
              <Brain className="w-3 h-3" />
              <span>Thoughts {showLiveThinking ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowLiveCodeStream((v) => !v)}
              className={`min-h-[26px] px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                showLiveCodeStream
                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                  : 'bg-slate-100 dark:bg-[#13181E] border-slate-200/80 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
              }`}
            >
              <Code2 className="w-3 h-3" />
              <span>Stream {showLiveCodeStream ? 'ON' : 'OFF'}</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setFastBuildMode((v) => !v)}
          title="Skip heavy reasoning for faster HTML code generation"
          className={`min-h-[26px] px-2 rounded-lg border text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
            fastBuildMode
              ? 'bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-300'
              : 'bg-slate-100 dark:bg-[#13181E] border-slate-200/80 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
          }`}
        >
          <Zap className="w-3 h-3" />
          <span>Fast Build {fastBuildMode ? 'ON' : 'OFF'}</span>
        </button>
      </div>
    </div>
  );

  // Reusable Sub-Views
  const renderChatPane = () => (
    <div className="flex flex-col h-full min-h-0 min-w-0 w-full max-w-full overflow-hidden bg-[#F5F6F8] dark:bg-[#0B0E11]">
      <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-3.5 py-4 space-y-4">
        {activeProject.messages.length === 0 ? (
          <div className="py-4 space-y-4 min-w-0">
            <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-2 apple-card min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <ArevirSmileyAvatar mode="idle" size="sm" />
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    App Builder Studio
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Choose Phone Touch or PC controls below, build your app, and watch live AI progress.
                  </p>
                </div>
              </div>
              {!settings.apiKey.trim() && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs font-semibold text-amber-700 dark:text-amber-300"
                >
                  Add an API Key in Settings to start building
                </button>
              )}
            </div>

            <div className="space-y-2 min-w-0">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 px-1">
                Starter App Ideas
              </div>
              <div className="grid grid-cols-1 gap-2 min-w-0">
                {BUILDER_STARTERS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => void handleSendBuildPrompt(item.prompt)}
                    className="min-w-0 w-full rounded-2xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-3 text-left transition-all active:scale-[0.985] apple-card"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                      <span className="truncate">{item.title}</span>
                      <Play className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2 break-words">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          activeProject.messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex flex-col items-end gap-1 min-w-0">
                  <div className="max-w-[88%] min-w-0 rounded-[18px] rounded-tr-md bg-[var(--accent-bubble)] border border-[var(--accent-border)] px-3.5 py-2.5 text-xs sm:text-sm text-white whitespace-pre-wrap break-words [overflow-wrap:anywhere] shadow-sm">
                    {msg.content}
                  </div>
                  <div className="flex items-center gap-1 px-1">
                    <button
                      type="button"
                      onClick={() => void handleCopyBuilderMessage(msg.id, msg.content)}
                      className="min-h-[26px] px-2 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] inline-flex items-center gap-1"
                    >
                      {copiedMsgId === msg.id ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => void handleRetryOrRegenerate(msg.id)}
                      className="min-h-[26px] px-2 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  </div>
                </div>
              );
            }
            return (
              <div key={msg.id} className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {msg.model ? getShortModelName(msg.model) : getShortModelName(settings.model)}
                  </div>
                  {typeof msg.buildDurationMs === 'number' && msg.buildDurationMs > 0 && (
                    <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                      {(msg.buildDurationMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>
                {msg.error ? (
                  <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200 space-y-2 break-words [overflow-wrap:anywhere]">
                    <div>{msg.error}</div>
                    <div className="flex items-center gap-2 flex-wrap pt-0.5">
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => void handleRetryOrRegenerate(msg.id)}
                        className="min-h-[32px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span>Retry Request</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyBuilderMessage(msg.id, msg.error || '')}
                        className="min-h-[32px] px-2.5 rounded-xl bg-white/80 dark:bg-[#13181E] border border-rose-500/30 text-[11px] font-semibold text-rose-700 dark:text-rose-200 inline-flex items-center gap-1"
                      >
                        {copiedMsgId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy Error'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="min-h-[32px] px-2.5 rounded-xl bg-white/80 dark:bg-[#13181E] border border-slate-300 dark:border-white/[0.1] text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Switch API Key
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3 text-xs sm:text-sm text-slate-800 dark:text-slate-200 space-y-2 apple-card min-w-0">
                    {msg.thinking && (
                      <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.07] p-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMsgThinkingId((curr) => (curr === msg.id ? null : msg.id))
                          }
                          className="w-full flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--accent-text)]"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Brain className="w-3.5 h-3.5" />
                            <span>AI Thinking Process ({msg.thinking.length.toLocaleString()} chars)</span>
                          </span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform ${
                              expandedMsgThinkingId === msg.id ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {expandedMsgThinkingId === msg.id && (
                          <pre className="mt-2 max-h-48 overflow-y-auto text-[11px] font-mono text-slate-600 dark:text-slate-400 whitespace-pre-wrap break-words leading-relaxed m-0">
                            {msg.thinking}
                          </pre>
                        )}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                      {msg.content}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      {msg.hasCode && (
                        <button
                          type="button"
                          onClick={() => {
                            setRightPane('preview');
                            setMobilePane('preview');
                          }}
                          className="min-h-[32px] px-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Open Live Preview</span>
                        </button>
                      )}
                      {msg.hasCode && totalIssueCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRightPane('code');
                            setMobilePane('code');
                            setTimeout(() => {
                              codeHealthRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }, 80);
                          }}
                          title="Tap to view all detected code issues"
                          className="min-h-[32px] px-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5"
                        >
                          <AlertCircle className="w-3.5 h-3.5" />
                          <span>
                            {totalIssueCount} {totalIssueCount === 1 ? 'Issue' : 'Issues'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyBuilderMessage(
                            msg.id,
                            msg.hasCode && activeProject.htmlCode ? activeProject.htmlCode : msg.content
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
                      >
                        {copiedMsgId === msg.id ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedMsgId === msg.id ? 'Copied' : msg.hasCode ? 'Copy HTML' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => void handleRetryOrRegenerate(msg.id)}
                        className="min-h-[32px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Regenerate</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}

        {isGenerating && (
          <div className="min-w-0 w-full rounded-2xl bg-white dark:bg-[#13181E] border border-[var(--accent-border)] p-3.5 space-y-2.5 apple-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent-text)] min-w-0">
                <ArevirSmileyAvatar mode="thinking" size="xs" />
                <span className="truncate">
                  {buildStage === 'connecting'
                    ? 'Connecting & sending prompt…'
                    : buildStage === 'thinking'
                    ? 'AI is thinking & planning…'
                    : buildStage === 'coding'
                    ? 'Writing HTML5 app code…'
                    : 'Finalizing Live Preview…'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-mono text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3 text-[var(--accent-text)]" />
                  {(elapsedMs / 1000).toFixed(1)}s
                </span>
                {firstTokenAt && buildStartedAt && (
                  <span className="px-1.5 py-0.5 rounded-lg bg-[var(--accent-soft)] text-[10px] font-mono text-[var(--accent-text)] tabular-nums">
                    TTFT {((firstTokenAt - buildStartedAt) / 1000).toFixed(1)}s
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowLiveMonitor((v) => !v)}
                  className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-[10px] font-semibold text-slate-600 dark:text-slate-300"
                >
                  {showLiveMonitor ? 'Compact' : 'Details'}
                </button>
              </div>
            </div>

            {showLiveMonitor && (
              <>
                {/* 4-Stage Live Pipeline */}
                <div className="grid grid-cols-4 gap-1 text-[10px] font-semibold">
                  {(
                    [
                      { id: 'connecting', label: buildPayloadMeta ? `Send ${buildPayloadMeta.contextKb}KB` : 'Send' },
                      { id: 'thinking', label: 'Think' },
                      { id: 'coding', label: 'Code' },
                      { id: 'finalizing', label: 'Preview' },
                    ] as Array<{ id: typeof buildStage; label: string }>
                  ).map((step, idx) => {
                    const order = ['connecting', 'thinking', 'coding', 'finalizing'];
                    const currIdx = order.indexOf(buildStage);
                    const reached = idx <= currIdx;
                    const active = idx === currIdx;
                    return (
                      <div
                        key={step.id}
                        className={`px-1.5 py-1 rounded-lg text-center truncate border transition-colors ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                            : reached
                            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200/70 dark:border-white/[0.06] text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {step.label}
                      </div>
                    );
                  })}
                </div>

                {/* Payload & Live Byte/Line Counters */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span>
                    {buildPayloadMeta
                      ? `Context: ${buildPayloadMeta.contextKb} KB (${buildPayloadMeta.historyCount} msgs${
                          buildPayloadMeta.overlayMode ? ' · overlay' : ''
                        })`
                      : 'Preparing request…'}
                  </span>
                  <span className="tabular-nums">
                    {streamingThinking ? `Thought: ${streamingThinking.length.toLocaleString()} ch · ` : ''}
                    {streamingReply
                      ? `Code: ${streamingReply.length.toLocaleString()} ch · ${streamingReply.split('\n').length} lines`
                      : 'Waiting for stream…'}
                  </span>
                </div>

                {/* Helpful Wait Diagnosis if Upstream Model Takes >7s Before First Token */}
                {!firstTokenAt && elapsedMs > 7000 && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                    Still waiting on <span className="font-mono">{getShortModelName(settings.model)}</span> to start streaming
                    {buildPayloadMeta && buildPayloadMeta.contextKb > 25
                      ? ` (large ${buildPayloadMeta.contextKb} KB prompt takes longer to read)`
                      : ''}
                    .{' '}
                    {!fastBuildMode &&
                      'Tip: reasoning models often think silently before coding — turn on Fast Build below for quicker replies next time.'}
                  </div>
                )}

                {/* Live AI Thinking Stream */}
                {showLiveThinking && streamingThinking && (
                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] p-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                      <span className="inline-flex items-center gap-1">
                        <Brain className="w-3 h-3" />
                        <span>Live AI Thinking</span>
                      </span>
                      <span className="font-mono tabular-nums">{streamingThinking.length.toLocaleString()} chars</span>
                    </div>
                    <pre
                      ref={thinkingStreamRef}
                      className="max-h-36 w-full overflow-y-auto overflow-x-hidden text-[11px] font-mono text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words m-0 leading-relaxed"
                    >
                      {streamingThinking.slice(-1800)}
                    </pre>
                  </div>
                )}

                {/* Live HTML / Reply Stream */}
                {showLiveCodeStream && streamingReply && (
                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] p-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Code2 className="w-3 h-3 text-[var(--accent-text)]" />
                        <span>Live Output Stream</span>
                      </span>
                      <span className="font-mono tabular-nums">{streamingReply.split('\n').length} lines</span>
                    </div>
                    <pre
                      ref={codeStreamRef}
                      className="max-h-44 w-full overflow-y-auto overflow-x-hidden text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all [overflow-wrap:anywhere] m-0 leading-relaxed"
                    >
                      {streamingReply.slice(-2200)}
                    </pre>
                  </div>
                )}
              </>
            )}
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {renderTargetControlsBar()}

      {/* Prompt Input */}
      <div className="px-3 pb-3 pt-1 pb-safe bg-white/85 dark:bg-[#0B0E11]/92 backdrop-blur-xl shrink-0">
        <div className="frost-input-shell flex items-end gap-2 rounded-2xl bg-slate-50 dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] p-1.5 focus-within:border-[var(--accent-border)] transition-colors">
          <FrostSkatersOverlay />
          <textarea
            rows={2}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSendBuildPrompt();
              }
            }}
            placeholder={
              activeProject.htmlCode
                ? 'Describe a change (e.g. "Make buttons bigger for touch")...'
                : targetPlatform === 'mobile'
                ? 'Describe a mobile touch app or game to build...'
                : 'Describe the app you want to build...'
            }
            className="flex-1 min-w-0 bg-transparent px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none leading-snug"
          />
          <button
            type="button"
            onClick={isGenerating ? handleStopGenerating : () => void handleSendBuildPrompt()}
            disabled={!isGenerating && !promptInput.trim()}
            aria-label={isGenerating ? 'Stop building' : 'Build app'}
            className="min-h-[42px] min-w-[42px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white flex items-center justify-center shrink-0 transition-all active:scale-95"
          >
            {isGenerating ? (
              <Square className="w-4 h-4 fill-current" />
            ) : (
              <ArrowUp className="w-5 h-5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  const renderPreviewPane = () => (
    <div className="flex flex-col h-full min-h-0 min-w-0 w-full max-w-full overflow-hidden bg-slate-100 dark:bg-[#080B0E]">
      {/* Preview Toolbar — flex-wrap prevents right-edge clipping on phones */}
      <div className="px-2.5 sm:px-3 py-2 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/88 dark:bg-[#13181E]/92 flex items-center justify-between gap-1.5 flex-wrap shrink-0 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08]">
            {(
              [
                { id: 'mobile', label: 'Phone', icon: Smartphone },
                { id: 'tablet', label: 'Tablet', icon: Tablet },
                { id: 'full', label: 'PC', icon: Monitor },
              ] as Array<{ id: PreviewViewport; label: string; icon: typeof Smartphone }>
            ).map((vp) => {
              const Icon = vp.icon;
              const active = viewport === vp.id;
              return (
                <button
                  key={vp.id}
                  type="button"
                  onClick={() => setViewport(vp.id)}
                  title={vp.label}
                  className={`min-h-[30px] px-2 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{vp.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setOrientation((o) => (o === 'portrait' ? 'landscape' : 'portrait'))}
            title="Switch between Vertical and Landscape preview"
            className={`min-h-[32px] px-2.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              orientation === 'landscape'
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                : 'bg-white dark:bg-[#1A2129] border-slate-200/90 dark:border-white/[0.08] text-slate-700 dark:text-slate-200'
            }`}
          >
            <RotateCw
              className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                orientation === 'landscape' ? 'rotate-90' : ''
              }`}
            />
            <span>{orientation === 'landscape' ? 'Landscape' : 'Vertical'}</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {activeProject.history.length > 0 && (
            <button
              type="button"
              onClick={handleUndoCode}
              title="Undo last code change"
              className="min-h-[32px] px-2 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Undo</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setPreviewError('');
              setPreviewKey((k) => k + 1);
            }}
            disabled={!activeProject.htmlCode}
            title="Reload preview"
            className="min-h-[32px] min-w-[32px] rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 disabled:opacity-40 flex items-center justify-center"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDownloadHtml}
            disabled={!activeProject.htmlCode}
            title="Download single HTML file"
            className="min-h-[32px] px-2 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span>HTML</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadProjectZip()}
            disabled={!activeProject.htmlCode}
            title="Download ZIP with Capacitor APK workflow"
            className="min-h-[32px] px-2.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[11px] font-semibold text-white flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ZIP</span>
          </button>
        </div>
      </div>

      {exportNotice && (
        <div className="mx-3 mt-2 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3 py-1.5 text-xs font-medium text-[var(--accent-text)]">
          {exportNotice}
        </div>
      )}

      {(previewError || codeDiagnostics.issues.some((i) => i.severity === 'error')) && (
        <div className="mx-2.5 sm:mx-3 mt-2 rounded-2xl bg-rose-500/12 border border-rose-500/30 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200 min-w-0">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-mono text-[11px] break-words [overflow-wrap:anywhere]">
                {previewError || codeDiagnostics.issues.find((i) => i.severity === 'error')?.message}
              </div>
              {codeDiagnostics.issues.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMobilePane('code');
                    setRightPane('code');
                  }}
                  className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 underline"
                >
                  Inspect Line {codeDiagnostics.issues[0].line} in Code ({codeDiagnostics.issues.length} found)
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleFixIssuesWithAi}
            className="min-h-[34px] w-full sm:w-auto px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Fix with AI</span>
          </button>
        </div>
      )}

      {/* Sandboxed Interactive Frame with Auto-Scale Fit */}
      <div
        ref={previewStageRef}
        className="flex-1 min-h-0 min-w-0 w-full p-2 sm:p-3 flex flex-col items-center justify-center overflow-hidden relative"
      >
        {activeProject.htmlCode ? (
          <>
            {previewGeometry.responsiveFill ? (
              <div
                className={`h-full w-full ${previewGeometry.maxWidthClass} bg-white rounded-2xl border border-slate-200 dark:border-white/[0.12] shadow-lg overflow-hidden transition-all duration-200`}
              >
                <iframe
                  key={`${activeProject.id}-${previewKey}`}
                  ref={iframeRef}
                  title={`${activeProject.name} Live Preview`}
                  srcDoc={previewSrcDoc}
                  sandbox="allow-scripts allow-forms allow-modals"
                  className="w-full h-full border-0 bg-white block"
                />
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center max-w-full max-h-full">
                <div
                  style={{
                    width: `${Math.round(previewGeometry.targetW * previewGeometry.scale)}px`,
                    height: `${Math.round(previewGeometry.targetH * previewGeometry.scale)}px`,
                  }}
                  className="relative bg-white rounded-2xl border border-slate-200 dark:border-white/[0.14] shadow-lg overflow-hidden shrink-0"
                >
                  <div
                    style={{
                      width: `${previewGeometry.targetW}px`,
                      height: `${previewGeometry.targetH}px`,
                      transform: `scale(${previewGeometry.scale})`,
                      transformOrigin: 'top left',
                    }}
                  >
                    <iframe
                      key={`${activeProject.id}-${previewKey}`}
                      ref={iframeRef}
                      title={`${activeProject.name} Live Preview`}
                      srcDoc={previewSrcDoc}
                      sandbox="allow-scripts allow-forms allow-modals"
                      className="w-full h-full border-0 bg-white block"
                    />
                  </div>
                </div>
                <div className="mt-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  {previewGeometry.label} · {orientation === 'landscape' ? 'Landscape' : 'Vertical'}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="max-w-sm text-center space-y-3 p-6 rounded-3xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] apple-card">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center">
              <Laptop className="w-6 h-6" />
            </div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Live Preview Ready
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Ask your AI in Build to create any app or game. Switch between Vertical &amp; Landscape anytime.
            </p>
            <button
              type="button"
              onClick={() => setMobilePane('chat')}
              className="lg:hidden min-h-[40px] px-4 rounded-xl bg-[var(--accent-solid)] text-white text-xs font-semibold"
            >
              Write App Prompt
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const renderCodePane = () => {
    const htmlCode = activeProject.htmlCode || '';
    const isLargeBundle = codeMeta.isLargeOrMinified;
    const isHugeForTextarea = htmlCode.length > 90000;
    const sizeKb = Math.max(1, Math.round(codeMeta.bytes / 1024));
    const lightweightPreviewText = isLargeBundle
      ? htmlCode.slice(0, viewerCharLimit)
      : '';

    return (
      <div className="flex flex-col h-full min-h-0 min-w-0 w-full max-w-full overflow-hidden bg-[#F5F6F8] dark:bg-[#0B0E11]">
        <div className="px-3 py-2.5 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#13181E]/90 flex items-center justify-between gap-2 flex-wrap shrink-0 min-w-0">
          <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums truncate">
            index.html · {lineCount.toLocaleString()} lines · {sizeKb.toLocaleString()} KB
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isEditingCode ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setCodeDraft(htmlCode);
                    setIsEditingCode(false);
                    setForceRawLargeEdit(false);
                  }}
                  className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                {(!isHugeForTextarea || forceRawLargeEdit) && (
                  <button
                    type="button"
                    onClick={handleApplyManualCode}
                    className="min-h-[34px] px-3 rounded-xl bg-[var(--accent-solid)] text-xs font-semibold text-white"
                  >
                    Apply &amp; Preview
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setCodeDraft(htmlCode);
                    setForceRawLargeEdit(false);
                    setIsEditingCode(true);
                  }}
                  className="min-h-[34px] px-3 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  disabled={!htmlCode}
                  className="min-h-[34px] px-3 rounded-xl bg-white dark:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-[var(--accent-text)] disabled:opacity-40 flex items-center gap-1.5"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Code Health & Error Detection Banner */}
        {htmlCode && (
          <div ref={codeHealthRef} className="px-3 pt-2.5 shrink-0 min-w-0 space-y-2">
            {totalIssueCount > 0 ? (
              <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-3 space-y-2 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-200">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>
                      Detected {totalIssueCount} {totalIssueCount === 1 ? 'issue' : 'issues'} in code
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleFixIssuesWithAi}
                    className="min-h-[32px] w-full sm:w-auto px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Fix with AI</span>
                  </button>
                </div>
                <ul className="space-y-1 text-[11px] font-mono text-rose-800 dark:text-rose-200/95">
                  {previewError && (
                    <li className="break-words [overflow-wrap:anywhere]">
                      • Runtime: {previewError}
                    </li>
                  )}
                  {codeDiagnostics.issues.map((issue, idx) => (
                    <li
                      key={`${issue.line}-${idx}`}
                      className={`break-words [overflow-wrap:anywhere] ${
                        issue.severity === 'warning'
                          ? 'text-amber-700 dark:text-amber-300'
                          : ''
                      }`}
                    >
                      • Line {issue.line}: {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {codeDiagnostics.skippedMinifiedScripts
                    ? 'Compiled APK web bundle loaded cleanly (lightweight viewer active).'
                    : 'Code check passed — no syntax or duplicate declaration errors detected.'}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden p-3">
          {isEditingCode ? (
            isHugeForTextarea && !forceRawLargeEdit ? (
              <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      Large Compiled Web Bundle ({sizeKb.toLocaleString()} KB)
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      Opening a {sizeKb.toLocaleString()} KB minified bundle in a mobile text editor can make the screen sluggish. For edits, ask the AI in <strong>Build</strong> (it injects clean style/script overlays automatically), or download the HTML file.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingCode(false);
                      setMobilePane('chat');
                    }}
                    className="min-h-[34px] px-3 rounded-xl bg-[var(--accent-solid)] text-white text-xs font-semibold"
                  >
                    Ask AI in Build
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadHtml}
                    className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] text-xs font-medium text-slate-800 dark:text-slate-100"
                  >
                    Download HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => setForceRawLargeEdit(true)}
                    className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Force Raw Editor
                  </button>
                </div>
              </div>
            ) : (
              <textarea
                value={codeDraft}
                onChange={(e) => setCodeDraft(e.target.value)}
                spellCheck={false}
                placeholder="Paste or edit your HTML5 app code here..."
                className="w-full h-full min-h-[320px] rounded-2xl bg-white dark:bg-[#13181E] border border-[var(--accent-border)] p-3.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none resize-none"
              />
            )
          ) : htmlCode ? (
            isLargeBundle ? (
              <div className="space-y-2.5">
                <div className="rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <span>
                    Showing {Math.min(viewerCharLimit, htmlCode.length).toLocaleString()} of{' '}
                    {htmlCode.length.toLocaleString()} chars (fast mode prevents mobile freeze)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {viewerCharLimit < htmlCode.length && (
                      <button
                        type="button"
                        onClick={() => setViewerCharLimit((v) => Math.min(htmlCode.length, v + 24000))}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold"
                      >
                        Load +24 KB
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleDownloadHtml}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1A2129] font-medium"
                    >
                      Download
                    </button>
                  </div>
                </div>
                <div
                  className="w-full max-w-full rounded-2xl border p-3 overflow-x-auto text-[11px] font-mono"
                  style={{
                    backgroundColor: activeThemeObj.bg,
                    borderColor: activeThemeObj.border,
                  }}
                >
                  <pre className="m-0 bg-transparent! p-0! text-slate-200 whitespace-pre-wrap break-all leading-relaxed">
                    {lightweightPreviewText}
                    {viewerCharLimit < htmlCode.length
                      ? '\n\n… (Remaining minified bundle hidden for speed — tap "Load +24 KB" or Copy/Download)'
                      : ''}
                  </pre>
                </div>
              </div>
            ) : (
              <div
                className="w-full max-w-full rounded-2xl border p-2.5 sm:p-3 overflow-x-auto text-[11px] sm:text-xs font-mono"
                style={{
                  backgroundColor: activeThemeObj.bg,
                  borderColor: activeThemeObj.border,
                }}
              >
                <Highlight theme={activeThemeObj.theme} code={htmlCode} language="markup">
                  {({ className, style, tokens, getLineProps, getTokenProps }) => (
                    <pre
                      className={`${className} m-0 bg-transparent! p-0! min-w-max`}
                      style={{ ...style, backgroundColor: 'transparent' }}
                    >
                      {tokens.map((line, i) => {
                        const lineNumber = i + 1;
                        const isFlagged = codeDiagnostics.flaggedLines.has(lineNumber);
                        const lineProps = getLineProps({ line });
                        return (
                          <div
                            key={i}
                            {...lineProps}
                            className={`${lineProps.className || ''} flex items-start px-1.5 rounded ${
                              isFlagged ? 'bg-rose-500/25 border-l-2 border-rose-500' : ''
                            }`}
                          >
                            <span
                              className={`select-none w-9 pr-2.5 text-right shrink-0 tabular-nums ${
                                isFlagged ? 'text-rose-400 font-bold' : 'text-slate-500/75'
                              }`}
                            >
                              {lineNumber}
                            </span>
                            <span className="flex-1">
                              {line.map((token, key) => (
                                <span key={key} {...getTokenProps({ token })} />
                              ))}
                            </span>
                          </div>
                        );
                      })}
                    </pre>
                  )}
                </Highlight>
              </div>
            )
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center px-4">
              No code generated yet. Use Build to create your app or tap Edit to paste HTML.
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderGithubPane = () => (
    <div className="flex-1 min-w-0 w-full max-w-full overflow-y-auto overflow-x-hidden p-4 space-y-4 bg-[#F5F6F8] dark:bg-[#0B0E11]">
      {/* Token Setup Card */}
      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3 apple-card min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <Github className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Connect GitHub Token
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Stored locally on your device · Needs <span className="font-mono">repo</span> &amp;{' '}
                <span className="font-mono">workflow</span> scopes
              </p>
            </div>
          </div>
          {ghUser && (
            <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--accent-text)]">
              {ghUser.avatarUrl && (
                <img
                  src={ghUser.avatarUrl}
                  alt={ghUser.login}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full"
                />
              )}
              <span>@{ghUser.login}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Personal Access Token
          </span>
          <div className="flex items-center gap-1.5">
            {tokenInput.trim() && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextToClipboard(tokenInput.trim());
                  if (ok) {
                    setCopiedGhToken(true);
                    setTimeout(() => setCopiedGhToken(false), 1800);
                  } else {
                    setShowToken(true);
                    setGhError('Clipboard blocked — tap the eye icon to reveal and copy manually.');
                  }
                }}
                className="min-h-[28px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-medium text-[var(--accent-text)] flex items-center gap-1"
              >
                {copiedGhToken ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedGhToken ? 'Copied' : 'Copy'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                try {
                  const text = await navigator.clipboard.readText();
                  if (text.trim()) {
                    setTokenInput(text.trim());
                    setGhError('');
                  }
                } catch {
                  setGhError('Clipboard paste blocked — tap the token field and paste manually.');
                }
              }}
              className="min-h-[28px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1"
            >
              <ClipboardPaste className="w-3 h-3" />
              <span>Paste</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 min-h-[44px]">
          <Lock className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type={showToken ? 'text' : 'password'}
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="ghp_... or github_pat_..."
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="flex-1 bg-transparent text-xs font-mono text-slate-900 dark:text-white focus:outline-none min-w-0 select-text"
          />
          <button
            type="button"
            onClick={() => setShowToken((s) => !s)}
            aria-label={showToken ? 'Hide token' : 'Show token'}
            className="min-h-[34px] min-w-[34px] text-slate-400 hover:text-slate-800 dark:hover:text-white flex items-center justify-center"
          >
            {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <a
            href="https://github.com/settings/tokens"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
          >
            <span>Get token on GitHub</span>
            <ExternalLink className="w-3 h-3" />
          </a>

          <button
            type="button"
            onClick={() => void handleConnectGithub()}
            disabled={ghLoading || !tokenInput.trim()}
            className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            {ghLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            <span>{ghUser ? 'Refresh Repos' : 'Verify & Connect'}</span>
          </button>
        </div>
      </div>

      {ghError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200 break-words">
          {ghError}
        </div>
      )}

      {/* Push Target Card */}
      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3.5 apple-card min-w-0">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => setRepoMode('new')}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
              repoMode === 'new'
                ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Create New Repo
          </button>
          <button
            type="button"
            onClick={() => setRepoMode('existing')}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
              repoMode === 'existing'
                ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Existing Repo ({ghRepos.length})
          </button>
        </div>

        {repoMode === 'new' ? (
          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">
                New Repository Name
              </label>
              <input
                type="text"
                value={newRepoName}
                onChange={(e) => setNewRepoName(e.target.value)}
                placeholder="my-awesome-app"
                className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">Private repository</span>
              <AppleSwitch
                checked={newRepoPrivate}
                onChange={setNewRepoPrivate}
                ariaLabel="Private repository"
              />
            </div>
          </div>
        ) : (
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">
              Select Repository
            </label>
            {ghRepos.length > 0 ? (
              <select
                value={selectedRepoFull}
                onChange={(e) => setSelectedRepoFull(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
              >
                {ghRepos.map((r) => (
                  <option key={r.id} value={r.fullName}>
                    {r.fullName} ({r.private ? 'Private' : 'Public'} · {r.defaultBranch})
                  </option>
                ))}
              </select>
            ) : (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-2">
                Tap &ldquo;Verify &amp; Connect&rdquo; above to load your repositories.
              </div>
            )}
          </div>
        )}

        <div>
          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">
            Commit Message
          </label>
          <input
            type="text"
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
          />
        </div>

        <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              Include Android APK Builder Workflow
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Pushes Capacitor config + GitHub Action so GitHub builds an .apk automatically
            </div>
          </div>
          <AppleSwitch
            checked={includeApkWorkflow}
            onChange={setIncludeApkWorkflow}
            ariaLabel="Include Android APK Builder Workflow"
          />
        </div>

        <button
          type="button"
          onClick={() => void handlePushToGithub()}
          disabled={pushingGh || !activeProject.htmlCode}
          className="w-full min-h-[44px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
        >
          {pushingGh ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="truncate">{pushStatus || 'Pushing to GitHub...'}</span>
            </>
          ) : (
            <>
              <Upload className="w-4 h-4" />
              <span>Push App to GitHub</span>
            </>
          )}
        </button>

        {pushResult && (
          <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] p-3 space-y-2 text-xs">
            <div className="font-semibold text-[var(--accent-text)]">
              Pushed {pushResult.pushedCount} files to GitHub!
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={pushResult.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] text-slate-900 dark:text-white font-medium inline-flex items-center gap-1.5"
              >
                <FolderGit2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Open Repository</span>
              </a>
              <a
                href={pushResult.actionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-3 rounded-lg bg-[var(--accent-solid)] text-white font-medium inline-flex items-center gap-1.5"
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>Open APK Actions</span>
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full w-full max-w-full min-w-0 overflow-hidden bg-[#F5F6F8] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100">
      {/* Builder Top Header */}
      <header className="sticky top-0 z-20 px-3 sm:px-4 pt-safe bg-white/88 dark:bg-[#0B0E11]/92 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/[0.06] shrink-0">
        <div className="min-h-[56px] py-1.5 flex items-center justify-between gap-2 min-w-0">
          <div className="relative flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setProjectPickerOpen((v) => !v)}
              className="min-h-[38px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#13181E] hover:bg-slate-200/80 dark:hover:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] flex items-center gap-2 min-w-0 max-w-[180px] sm:max-w-[260px]"
            >
              <Sparkles className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
              <span className="font-display text-xs sm:text-sm font-bold truncate">
                {activeProject.name}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={handleCreateProject}
              title="New App Project"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] text-[var(--accent-text)] flex items-center justify-center shrink-0 apple-card"
            >
              <Plus className="w-4 h-4" />
            </button>

            {projectPickerOpen && (
              <div className="absolute left-0 top-12 w-72 max-w-[calc(100vw-24px)] rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] shadow-xl p-1.5 z-40 apple-card">
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                  <span>Saved App Projects ({projects.length})</span>
                  <button
                    type="button"
                    onClick={handleCreateProject}
                    className="text-[var(--accent-text)] hover:underline"
                  >
                    + New
                  </button>
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.05]">
                  {projects.map((proj) => (
                    <div
                      key={proj.id}
                      className="flex items-center justify-between gap-1 py-1 px-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProjectId(proj.id);
                          setProjectPickerOpen(false);
                        }}
                        className={`flex-1 min-w-0 text-left px-2 py-1.5 rounded-xl text-xs font-medium truncate ${
                          proj.id === activeProject.id
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        {proj.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProject(proj.id)}
                        aria-label={`Delete ${proj.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <ModelPromptPresetControl
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              workspaceLabel="Builder"
              compact
            />

            <button
              type="button"
              onClick={onOpenModelSheet}
              className="min-h-[38px] px-2.5 sm:px-3 rounded-full bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] text-[11px] sm:text-xs font-mono font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 max-w-[130px] sm:max-w-[200px] apple-card"
            >
              <span className="truncate">{getShortModelName(settings.model)}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
          </div>
        </div>

        {/* Mobile Segmented Pane Bar */}
        <div className="lg:hidden pb-2">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08]">
            {(
              [
                { id: 'chat', label: 'Build', icon: Sparkles },
                { id: 'preview', label: 'Preview', icon: Eye },
                { id: 'code', label: 'Code', icon: Code2, badge: totalIssueCount },
                { id: 'github', label: 'GitHub', icon: Github },
              ] as Array<{
                id: BuilderMobilePane;
                label: string;
                icon: typeof Sparkles;
                badge?: number;
              }>
            ).map((tab) => {
              const Icon = tab.icon;
              const active = mobilePane === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMobilePane(tab.id)}
                  className={`min-h-[36px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors whitespace-nowrap px-1 ${
                    active
                      ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.badge && tab.badge > 0 ? (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-4">
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <div className="flex-1 min-h-0 min-w-0 w-full flex overflow-hidden">
        {/* Mobile Single-Pane */}
        <div className="lg:hidden flex-1 min-h-0 min-w-0 w-full max-w-full flex flex-col overflow-hidden">
          {mobilePane === 'chat' && renderChatPane()}
          {mobilePane === 'preview' && renderPreviewPane()}
          {mobilePane === 'code' && renderCodePane()}
          {mobilePane === 'github' && renderGithubPane()}
        </div>

        {/* Desktop Split-Pane (Prompt Chat Left | Preview/Code/GitHub Right) */}
        <div className="hidden lg:flex flex-1 min-h-0 min-w-0 w-full overflow-hidden">
          <div className="w-[40%] max-w-[460px] min-w-[340px] border-r border-slate-200/85 dark:border-white/[0.08] flex flex-col min-h-0 overflow-hidden">
            {renderChatPane()}
          </div>

          <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/75 dark:bg-[#0B0E11] flex items-center justify-between gap-3 shrink-0">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08]">
                {(
                  [
                    { id: 'preview', label: 'Live Preview', icon: Eye },
                    { id: 'code', label: 'Code', icon: Code2, badge: totalIssueCount },
                    { id: 'github', label: 'Push to GitHub', icon: Github },
                  ] as Array<{
                    id: BuilderRightPane;
                    label: string;
                    icon: typeof Eye;
                    badge?: number;
                  }>
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = rightPane === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRightPane(tab.id)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                      {tab.badge && tab.badge > 0 ? (
                        <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-4">
                          {tab.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {activeProject.repoOwner && activeProject.repoName && (
                <a
                  href={`https://github.com/${activeProject.repoOwner}/${activeProject.repoName}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-mono text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                >
                  <Github className="w-3.5 h-3.5" />
                  <span>
                    {activeProject.repoOwner}/{activeProject.repoName}
                  </span>
                </a>
              )}
            </div>

            {rightPane === 'preview' && renderPreviewPane()}
            {rightPane === 'code' && renderCodePane()}
            {rightPane === 'github' && renderGithubPane()}
          </div>
        </div>
      </div>
    </div>
  );
};
