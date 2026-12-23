import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Highlight } from 'prism-react-renderer';
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileArchive,
  FileCode2,
  FileText,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Github,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  Wrench,
} from 'lucide-react';
import { AppSettings, ChatMessage } from '../types/chat';
import {
  ApkFileCategory,
  ApkFileEntry,
  buildWebAppPreviewHtml,
  formatBytes,
  getImageDimensionsFromBytes,
  parseApkFile,
  ParsedApkBundle,
  readApkEntryContent,
  repackApkToBlob,
  resizeImageFileToPngBytes,
  sanitizeZipPath,
  uint8ToBase64,
} from '../utils/apkParser';
import { getShortModelName, sendChatRequest } from '../utils/aiClient';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  buildApkSignGithubFiles,
  buildCapacitorRebuildGithubFiles,
  createGithubRepo,
  GithubAndroidBuildTweaks,
  GithubRepoFile,
  GithubRepoSummary,
  GithubUser,
  GithubWorkflowRunSummary,
  listGithubRepos,
  listGithubWorkflowRuns,
  pushFilesToGithubRepo,
  verifyGithubToken,
} from '../utils/githubClient';
import { SYNTAX_THEMES } from '../utils/syntaxThemes';
import { applyModelPresetToSystemPrompt } from '../utils/promptPresetUtils';
import { ModelPromptPresetControl } from './ModelPromptPresetControl';
import {
  clearApkStudioSession,
  loadApkStudioSession,
  saveApkStudioSession,
} from '../utils/storage';
import { AppleSwitch } from './AppleSwitch';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ApkStudioTabProps {
  settings: AppSettings;
  pendingFile: File | null;
  onConsumePendingFile: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenSettings: () => void;
  onOpenModelSheet: () => void;
  onSendWebBundleToBuilder: (projectName: string, htmlCode: string) => void;
}

type StudioSubView = 'overview' | 'editor' | 'preview' | 'github' | 'audit';
type MobilePane = 'files' | 'workspace';
type GithubApkBuildMode = 'sign' | 'capacitor';

const CATEGORY_OPTIONS: Array<{ id: 'all' | ApkFileCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'web', label: 'Web' },
  { id: 'image', label: 'Images' },
  { id: 'xml', label: 'XML' },
  { id: 'config', label: 'Config' },
  { id: 'dex', label: 'DEX' },
  { id: 'native', label: 'Native' },
  { id: 'signature', label: 'Sign' },
];

const QUICK_AUDIT_PROMPTS = [
  {
    label: 'Overall Audit & Improvements',
    prompt:
      'Review this APK structure, manifest, permissions, and SDK targets. Give concrete, practical steps to make this app cleaner, faster, safer, and better for Android 15–16 devices.',
  },
  {
    label: 'Android 15/16 Readiness',
    prompt:
      'Check targetSdkVersion, native 64-bit ABIs, edge-to-edge/cleartext flags, and manifest configuration for Android 15 & 16 compatibility. List exact fixes needed.',
  },
  {
    label: 'Permissions & Privacy Check',
    prompt:
      'Inspect every declared permission and manifest security flag (debuggable, allowBackup, usesCleartextTraffic, exported components) and tell me what should be tightened.',
  },
  {
    label: 'Capacitor / WebView Tweak Ideas',
    prompt:
      'Analyze how this APK packages its assets/config and suggest high-impact UI, icon, splash, and performance tweaks I can apply right here before repacking.',
  },
];

function guessPrismLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  if (ext === 'xml' || ext === 'html' || ext === 'htm' || ext === 'svg') return 'markup';
  if (ext === 'json') return 'json';
  if (ext === 'css' || ext === 'scss') return 'css';
  if (ext === 'ts' || ext === 'tsx') return 'tsx';
  return 'javascript';
}

function isHugeOrMinifiedText(text: string): boolean {
  if (!text) return false;
  if (text.length > 35000) return true;
  let lineStart = 0;
  let lineChecks = 0;
  for (let i = 0; i <= text.length && lineChecks < 25; i++) {
    if (i === text.length || text.charCodeAt(i) === 10) {
      if (i - lineStart > 2000) return true;
      lineStart = i + 1;
      lineChecks++;
    }
  }
  return false;
}

export const ApkStudioTab: React.FC<ApkStudioTabProps> = ({
  settings,
  pendingFile,
  onConsumePendingFile,
  onUpdateSettings,
  onOpenSettings,
  onOpenModelSheet,
  onSendWebBundleToBuilder,
}) => {
  const apkInputRef = useRef<HTMLInputElement>(null);
  const replaceImageInputRef = useRef<HTMLInputElement>(null);
  const replaceAllIconsInputRef = useRef<HTMLInputElement>(null);
  const addAssetInputRef = useRef<HTMLInputElement>(null);
  const activeApkBlobRef = useRef<{ blob: Blob; fileName: string; fileType: string } | null>(null);
  const didRestoreSessionRef = useRef(false);

  const [bundle, setBundle] = useState<ParsedApkBundle | null>(null);
  const [isLoadingApk, setIsLoadingApk] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  const [subView, setSubView] = useState<StudioSubView>('overview');
  const [mobilePane, setMobilePane] = useState<MobilePane>('workspace');
  const [fileSearch, setFileSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ApkFileCategory>('all');
  const [selectedPath, setSelectedPath] = useState<string>('AndroidManifest.xml');

  // Edits tracked in memory until repacked/downloaded
  const [editedTextFiles, setEditedTextFiles] = useState<Record<string, string>>({});
  const [editedBinaryFiles, setEditedBinaryFiles] = useState<Record<string, Uint8Array>>({});
  const [deletedPaths, setDeletedPaths] = useState<Set<string>>(new Set());
  const [customIconPreviewUrl, setCustomIconPreviewUrl] = useState<string | null>(null);

  // Selected entry preview/editor state
  const [entryLoading, setEntryLoading] = useState(false);
  const [entryText, setEntryText] = useState('');
  const [entryImageUrl, setEntryImageUrl] = useState<string | null>(null);
  const [entryImageDims, setEntryImageDims] = useState<{ width: number; height: number } | null>(null);
  const [entryWarning, setEntryWarning] = useState('');
  const [entryIsDecodedBinaryXml, setEntryIsDecodedBinaryXml] = useState(false);
  const [forceLargeTextEdit, setForceLargeTextEdit] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Live WebView preview
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState(0);
  const [previewBusy, setPreviewBusy] = useState(false);

  // AI File Tweaker
  const [aiTweakPrompt, setAiTweakPrompt] = useState('');
  const [aiTweakLoading, setAiTweakLoading] = useState(false);
  const [aiTweakError, setAiTweakError] = useState('');
  const [aiTweakNote, setAiTweakNote] = useState('');
  const [lastTweakPrompt, setLastTweakPrompt] = useState('');

  // AI Full APK Audit & One-Click Improvements
  const [auditPrompt, setAuditPrompt] = useState(QUICK_AUDIT_PROMPTS[0].prompt);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditResult, setAuditResult] = useState('');
  const [auditError, setAuditError] = useState('');
  const [lastAuditPrompt, setLastAuditPrompt] = useState('');
  const [applyingImprovements, setApplyingImprovements] = useState(false);
  const [applyImprovementsError, setApplyImprovementsError] = useState('');
  const [appliedAndroidTweaks, setAppliedAndroidTweaks] = useState<GithubAndroidBuildTweaks | null>(
    null
  );
  const [appliedImprovementsList, setAppliedImprovementsList] = useState<
    Array<{ label: string; target?: string; type: 'file' | 'android' }>
  >([]);

  // Repack / export state
  const [stripOldSignature, setStripOldSignature] = useState(true);
  const [repacking, setRepacking] = useState(false);
  const [exportBanner, setExportBanner] = useState('');
  const [addFileTargetDir, setAddFileTargetDir] = useState('assets/public/');

  // GitHub APK Build / Sign state
  const [ghBuildMode, setGhBuildMode] = useState<GithubApkBuildMode>('sign');
  const [ghTokenInput, setGhTokenInput] = useState(() => settings.githubToken || '');
  const [ghShowToken, setGhShowToken] = useState(false);
  const [ghUser, setGhUser] = useState<GithubUser | null>(null);
  const [ghRepos, setGhRepos] = useState<GithubRepoSummary[]>([]);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState('');
  const [ghRepoMode, setGhRepoMode] = useState<'new' | 'existing'>('new');
  const [ghNewRepoName, setGhNewRepoName] = useState('');
  const [ghNewRepoPrivate, setGhNewRepoPrivate] = useState(true);
  const [ghSelectedRepoFull, setGhSelectedRepoFull] = useState('');
  const [ghCommitMsg, setGhCommitMsg] = useState('Build & sign tweaked APK via ArevirVan AI');
  const [ghPushing, setGhPushing] = useState(false);
  const [ghPushStatus, setGhPushStatus] = useState('');
  const [ghPushResult, setGhPushResult] = useState<{
    repoUrl: string;
    actionsUrl: string;
    pushedCount: number;
    owner: string;
    repo: string;
  } | null>(null);
  const [ghRuns, setGhRuns] = useState<GithubWorkflowRunSummary[]>([]);
  const [ghLoadingRuns, setGhLoadingRuns] = useState(false);

  useEffect(() => {
    if (settings.githubToken && !ghTokenInput) {
      setGhTokenInput(settings.githubToken);
    }
  }, [settings.githubToken, ghTokenInput]);

  const syntaxTheme = useMemo(
    () => SYNTAX_THEMES[settings.syntaxTheme] || SYNTAX_THEMES.oneDark,
    [settings.syntaxTheme]
  );

  const loadApkFromFile = useCallback(async (file: File) => {
    setIsLoadingApk(true);
    setLoadError('');
    setExportBanner('');
    setAuditResult('');
    setAuditError('');
    setApplyImprovementsError('');
    setAppliedAndroidTweaks(null);
    setAppliedImprovementsList([]);
    setForceLargeTextEdit(false);
    setAiTweakError('');
    setAiTweakNote('');
    setGhError('');
    setGhPushResult(null);
    setGhRuns([]);
    try {
      const parsed = await parseApkFile(file, file.name);
      activeApkBlobRef.current = {
        blob: file,
        fileName: file.name,
        fileType: file.type || 'application/vnd.android.package-archive',
      };
      setBundle(parsed);
      setEditedTextFiles({});
      setEditedBinaryFiles({});
      setDeletedPaths(new Set());
      setCustomIconPreviewUrl(null);
      setPreviewHtml(null);
      setSelectedPath(parsed.webIndexPath || 'AndroidManifest.xml');
      setSubView('overview');
      setMobilePane('workspace');
      if (parsed.webRootDir) {
        setAddFileTargetDir(`${parsed.webRootDir}/`);
      } else {
        setAddFileTargetDir('assets/');
      }
      setGhBuildMode(parsed.webRootDir ? 'capacitor' : 'sign');
      const suggestedSlug = (parsed.manifest.appLabel || parsed.fileName.replace(/\.(apk|zip|xapk|apkm)$/i, ''))
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 28);
      setGhNewRepoName(suggestedSlug ? `${suggestedSlug}-apk` : 'tweaked-android-apk');
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Could not open this APK. Make sure it is a valid Android .apk or ZIP archive.'
      );
    } finally {
      setIsLoadingApk(false);
    }
  }, []);

  useEffect(() => {
    if (pendingFile) {
      didRestoreSessionRef.current = true;
      void loadApkFromFile(pendingFile);
      onConsumePendingFile();
    }
  }, [pendingFile, loadApkFromFile, onConsumePendingFile]);

  // Restore saved APK file, edits, and AI improvements on initial mount if no new file was passed
  useEffect(() => {
    if (didRestoreSessionRef.current || pendingFile || bundle) return;
    didRestoreSessionRef.current = true;
    let cancelled = false;
    void (async () => {
      const saved = await loadApkStudioSession();
      if (cancelled || !saved || !saved.fileBlob) return;
      setIsLoadingApk(true);
      try {
        const restoredFile = new File([saved.fileBlob], saved.fileName, {
          type: saved.fileType || 'application/vnd.android.package-archive',
        });
        const parsed = await parseApkFile(restoredFile, saved.fileName);
        if (cancelled) return;
        activeApkBlobRef.current = {
          blob: saved.fileBlob,
          fileName: saved.fileName,
          fileType: saved.fileType || 'application/vnd.android.package-archive',
        };
        setBundle(parsed);
        setEditedTextFiles(saved.editedTextFiles || {});
        if (saved.auditPrompt) setAuditPrompt(saved.auditPrompt);
        if (saved.auditResult) setAuditResult(saved.auditResult);
        if (saved.lastAuditPrompt) setLastAuditPrompt(saved.lastAuditPrompt);
        if (Array.isArray(saved.appliedImprovementsList)) {
          setAppliedImprovementsList(saved.appliedImprovementsList);
        }
        if (saved.appliedAndroidTweaks) {
          setAppliedAndroidTweaks(saved.appliedAndroidTweaks as GithubAndroidBuildTweaks);
        }
        setSelectedPath(parsed.webIndexPath || 'AndroidManifest.xml');
        if (parsed.webRootDir) {
          setAddFileTargetDir(`${parsed.webRootDir}/`);
        }
        setGhBuildMode(parsed.webRootDir ? 'capacitor' : 'sign');
        const suggestedSlug = (parsed.manifest.appLabel || parsed.fileName.replace(/\.(apk|zip|xapk|apkm)$/i, ''))
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 28);
        setGhNewRepoName(suggestedSlug ? `${suggestedSlug}-apk` : 'tweaked-android-apk');
      } catch {
        // ignore corrupt saved blob
      } finally {
        if (!cancelled) setIsLoadingApk(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingFile, bundle]);

  // Auto-save active APK session, text tweaks, audit results, and applied improvements
  useEffect(() => {
    if (!bundle || !activeApkBlobRef.current) return;
    const blobInfo = activeApkBlobRef.current;
    const timer = setTimeout(() => {
      void saveApkStudioSession({
        fileName: blobInfo.fileName,
        fileType: blobInfo.fileType,
        fileBlob: blobInfo.blob,
        editedTextFiles,
        auditPrompt,
        auditResult,
        lastAuditPrompt,
        appliedImprovementsList,
        appliedAndroidTweaks: appliedAndroidTweaks as Record<string, unknown> | null,
      });
    }, 450);
    return () => clearTimeout(timer);
  }, [
    bundle,
    editedTextFiles,
    auditPrompt,
    auditResult,
    lastAuditPrompt,
    appliedImprovementsList,
    appliedAndroidTweaks,
  ]);

  const handleClearApkSession = () => {
    activeApkBlobRef.current = null;
    setBundle(null);
    setEditedTextFiles({});
    setEditedBinaryFiles({});
    setDeletedPaths(new Set());
    setAuditResult('');
    setAuditError('');
    setApplyImprovementsError('');
    setAppliedAndroidTweaks(null);
    setAppliedImprovementsList([]);
    setGhPushResult(null);
    setExportBanner('');
    void clearApkStudioSession();
  };

  const allEntries = useMemo(() => {
    if (!bundle) return [];
    const basePaths = new Set(bundle.entries.map((e) => e.path));
    const addedEntries: ApkFileEntry[] = [];

    for (const [path, text] of Object.entries(editedTextFiles)) {
      if (!basePaths.has(path)) {
        const ext = path.includes('.') ? path.split('.').pop()?.toLowerCase() || '' : '';
        addedEntries.push({
          path,
          name: path.split('/').pop() || path,
          compressedSize: text.length,
          uncompressedSize: text.length,
          category: path.startsWith('assets/') ? 'web' : 'other',
          isTextEditable: true,
          isImage: false,
          isBinaryXml: false,
          extension: ext,
        });
      }
    }

    for (const [path, bytes] of Object.entries(editedBinaryFiles)) {
      if (!basePaths.has(path)) {
        const ext = path.includes('.') ? path.split('.').pop()?.toLowerCase() || '' : '';
        const isImg = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
        addedEntries.push({
          path,
          name: path.split('/').pop() || path,
          compressedSize: bytes.byteLength,
          uncompressedSize: bytes.byteLength,
          category: isImg ? 'image' : 'other',
          isTextEditable: false,
          isImage: isImg,
          isBinaryXml: false,
          extension: ext,
        });
      }
    }

    return [...addedEntries, ...bundle.entries].filter((e) => !deletedPaths.has(e.path));
  }, [bundle, editedTextFiles, editedBinaryFiles, deletedPaths]);

  const filteredEntries = useMemo(() => {
    const q = fileSearch.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (q && !entry.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allEntries, categoryFilter, fileSearch]);

  const selectedEntry = useMemo(
    () => allEntries.find((e) => e.path === selectedPath) || null,
    [allEntries, selectedPath]
  );

  const editCount = useMemo(() => {
    const modifiedKeys = new Set([
      ...Object.keys(editedTextFiles),
      ...Object.keys(editedBinaryFiles),
      ...Array.from(deletedPaths),
    ]);
    return modifiedKeys.size;
  }, [editedTextFiles, editedBinaryFiles, deletedPaths]);

  // Load selected file content whenever selection or stored binary changes
  useEffect(() => {
    if (!bundle || !selectedEntry) {
      setEntryText('');
      setEntryImageUrl(null);
      setEntryImageDims(null);
      setEntryWarning('');
      setEntryIsDecodedBinaryXml(false);
      return;
    }

    let cancelled = false;
    setEntryLoading(true);
    setEntryWarning('');
    setForceLargeTextEdit(false);
    setAiTweakError('');
    setAiTweakNote('');

    readApkEntryContent(bundle, selectedEntry, editedTextFiles, editedBinaryFiles)
      .then(async (res) => {
        if (cancelled) return;
        setEntryText(res.text ?? '');
        setEntryImageUrl(res.imageDataUrl ?? null);
        setEntryWarning(res.warning ?? '');
        setEntryIsDecodedBinaryXml(Boolean(res.isDecodedBinaryXml));

        if (selectedEntry.isImage) {
          const overrideBytes = editedBinaryFiles[selectedEntry.path];
          const bytes =
            overrideBytes ||
            (await bundle.zip.file(selectedEntry.path)?.async('uint8array')) ||
            null;
          if (!cancelled && bytes) {
            const dims = await getImageDimensionsFromBytes(bytes, selectedEntry.extension);
            if (!cancelled) setEntryImageDims(dims);
          }
        } else {
          setEntryImageDims(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setEntryWarning(err instanceof Error ? err.message : 'Unable to read archive entry.');
        }
      })
      .finally(() => {
        if (!cancelled) setEntryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bundle, selectedEntry, editedBinaryFiles]); // intentionally omit editedTextFiles so typing doesn't reload

  // Sync entryText when user clicks Reset File or AI applies edit
  const refreshEntryFromState = useCallback(
    async (path: string, nextTextMap: Record<string, string>) => {
      if (!bundle) return;
      const target = allEntries.find((e) => e.path === path);
      if (!target) return;
      const res = await readApkEntryContent(bundle, target, nextTextMap, editedBinaryFiles);
      setEntryText(res.text ?? '');
      setEntryImageUrl(res.imageDataUrl ?? null);
      setEntryWarning(res.warning ?? '');
    },
    [allEntries, bundle, editedBinaryFiles]
  );

  const handleCopy = async (id: string, text: string) => {
    if (!text) return;
    await copyTextToClipboard(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  };

  const handleSelectEntry = (entry: ApkFileEntry) => {
    setSelectedPath(entry.path);
    setSubView('editor');
    setMobilePane('workspace');
  };

  const handleTextEditChange = (nextVal: string) => {
    setEntryText(nextVal);
    if (!selectedEntry || !selectedEntry.isTextEditable) return;
    setEditedTextFiles((prev) => ({
      ...prev,
      [selectedEntry.path]: nextVal,
    }));
  };

  const handleResetSelectedFile = async () => {
    if (!selectedEntry) return;
    const nextText = { ...editedTextFiles };
    delete nextText[selectedEntry.path];
    setEditedTextFiles(nextText);

    setEditedBinaryFiles((prev) => {
      const next = { ...prev };
      delete next[selectedEntry.path];
      return next;
    });
    setAiTweakNote('');
    await refreshEntryFromState(selectedEntry.path, nextText);
  };

  const handleDeleteEntry = (path: string) => {
    setDeletedPaths((prev) => {
      const next = new Set(prev);
      next.add(path);
      return next;
    });
    if (selectedPath === path) {
      setSelectedPath('AndroidManifest.xml');
      setSubView('overview');
    }
  };

  const handleReplaceSingleImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedEntry) return;

    try {
      let bytes: Uint8Array;
      if (selectedEntry.extension === 'png' && entryImageDims) {
        bytes = await resizeImageFileToPngBytes(file, entryImageDims.width, entryImageDims.height);
      } else {
        bytes = new Uint8Array(await file.arrayBuffer());
      }
      setEditedBinaryFiles((prev) => ({
        ...prev,
        [selectedEntry.path]: bytes,
      }));
      if (bundle?.appIconPath === selectedEntry.path) {
        const reader = new FileReader();
        reader.onload = () => setCustomIconPreviewUrl(String(reader.result || ''));
        reader.readAsDataURL(file);
      }
      setExportBanner(`Replaced ${selectedEntry.name}. Ready to repack .apk.`);
    } catch (err) {
      setEntryWarning(err instanceof Error ? err.message : 'Failed to replace image.');
    }
  };

  const handleReplaceAllLauncherIcons = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !bundle) return;

    const launcherEntries = allEntries.filter(
      (entry) =>
        entry.isImage &&
        /ic_launcher/i.test(entry.name) &&
        !/(foreground|background|monochrome)/i.test(entry.name)
    );

    if (launcherEntries.length === 0) {
      setExportBanner('No standard ic_launcher.* image entries found to auto-replace.');
      return;
    }

    try {
      const updates: Record<string, Uint8Array> = {};
      for (const entry of launcherEntries) {
        const origBytes = await bundle.zip.file(entry.path)?.async('uint8array');
        const dims = origBytes
          ? await getImageDimensionsFromBytes(origBytes, entry.extension)
          : null;
        const size = dims?.width || (entry.path.includes('xxxhdpi') ? 192 : entry.path.includes('xxhdpi') ? 144 : entry.path.includes('xhdpi') ? 96 : 72);
        updates[entry.path] = await resizeImageFileToPngBytes(file, size, dims?.height || size);
      }

      setEditedBinaryFiles((prev) => ({ ...prev, ...updates }));
      const reader = new FileReader();
      reader.onload = () => setCustomIconPreviewUrl(String(reader.result || ''));
      reader.readAsDataURL(file);
      setExportBanner(
        `Updated ${launcherEntries.length} launcher icon file${launcherEntries.length > 1 ? 's' : ''}. Export .apk when ready.`
      );
    } catch (err) {
      setExportBanner(err instanceof Error ? err.message : 'Failed to update launcher icons.');
    }
  };

  const handleAddAssetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !bundle) return;

    const prefix = addFileTargetDir.trim().replace(/^\/+/, '');
    const normalizedPrefix = prefix && !prefix.endsWith('/') ? `${prefix}/` : prefix;
    const rawTarget = `${normalizedPrefix}${file.name}`;
    const safePath = sanitizeZipPath(rawTarget);
    if (!safePath) {
      setExportBanner('Invalid target folder path.');
      return;
    }

    const lower = file.name.toLowerCase();
    const isText = /\.(html?|css|js|mjs|json|txt|md|svg|xml|yaml|yml)$/i.test(lower);
    if (isText) {
      const text = await file.text();
      setEditedTextFiles((prev) => ({ ...prev, [safePath]: text }));
    } else {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setEditedBinaryFiles((prev) => ({ ...prev, [safePath]: bytes }));
    }

    setDeletedPaths((prev) => {
      const next = new Set(prev);
      next.delete(safePath);
      return next;
    });
    setSelectedPath(safePath);
    setSubView('editor');
    setExportBanner(`Added ${safePath} to APK archive.`);
  };

  const handleOpenWebPreview = async () => {
    if (!bundle?.webIndexPath) return;
    setPreviewBusy(true);
    try {
      const html = await buildWebAppPreviewHtml(bundle, editedTextFiles);
      setPreviewHtml(html);
      setPreviewKey((k) => k + 1);
      setSubView('preview');
      setMobilePane('workspace');
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleSendToBuilder = async () => {
    if (!bundle?.webIndexPath) return;
    const html = await buildWebAppPreviewHtml(bundle, editedTextFiles);
    if (!html) return;
    const title = bundle.manifest.appLabel || bundle.fileName.replace(/\.apk$/i, '') || 'APK Web App';
    onSendWebBundleToBuilder(title, html);
  };

  const handleExportRepackedApk = async () => {
    if (!bundle) return;
    setRepacking(true);
    setExportBanner('');
    try {
      const blob = await repackApkToBlob(bundle, {
        editedTextFiles,
        editedBinaryFiles,
        deletedPaths,
        stripOldSignature,
      });
      const baseName = bundle.fileName.replace(/\.(apk|zip|xapk|apkm)$/i, '');
      const outName =
        editCount > 0 || stripOldSignature
          ? `${baseName}-tweaked-unsigned.apk`
          : `${baseName}-copy.apk`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      setExportBanner(
        stripOldSignature && editCount > 0
          ? `Downloaded ${outName}. Because Android requires cryptographic verification for modified packages, sign it with apksigner / uber-apk-signer (PC) or an Android APK Signer app before installing.`
          : `Downloaded ${outName} (${formatBytes(blob.size)}).`
      );
    } catch (err) {
      setExportBanner(err instanceof Error ? err.message : 'Failed to repack APK.');
    } finally {
      setRepacking(false);
    }
  };

  const handleRunAiFileTweak = async (instructionOverride?: string) => {
    if (!selectedEntry || !selectedEntry.isTextEditable) return;
    const instruction = (instructionOverride ?? aiTweakPrompt).trim();
    if (!instruction || aiTweakLoading) return;

    if (!settings.apiKey.trim() && !settings.baseUrl.includes('localhost')) {
      setAiTweakError('Add your API key in Settings before using AI tweaks.');
      return;
    }

    setLastTweakPrompt(instruction);
    setAiTweakLoading(true);
    setAiTweakError('');
    setAiTweakNote('');

    const systemMsg: ChatMessage = {
      id: 'apk-sys-tweak',
      role: 'system',
      timestamp: Date.now(),
      content: applyModelPresetToSystemPrompt(
        `You are an expert Android & WebView APK code editor.
The user wants to tweak or improve a file inside an APK (${bundle?.fileName || 'app.apk'}, framework: ${bundle?.framework || 'Android'}).
Return ONLY the complete updated file content inside a single fenced code block (no extra prose outside unless a 1-line note before it). Preserve valid syntax and existing behavior while cleanly applying the requested improvement.`,
        settings
      ),
    };

    const userMsg: ChatMessage = {
      id: 'apk-usr-tweak',
      role: 'user',
      timestamp: Date.now(),
      content: `Target file: ${selectedEntry.path}

Current file contents:
\`\`\`
${entryText.slice(0, 65000)}
\`\`\`

Requested tweak / improvement:
${instruction}`,
    };

    try {
      const res = await sendChatRequest([systemMsg, userMsg], settings, {
        onUpdate: () => {},
      });
      const raw = res.content.trim();
      const fenceMatch = raw.match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/);
      const updatedCode = (fenceMatch ? fenceMatch[1] : raw).trimEnd();
      if (!updatedCode) {
        throw new Error('AI returned an empty file response.');
      }
      handleTextEditChange(updatedCode);
      setAiTweakPrompt('');
      setAiTweakNote(`Applied AI tweak to ${selectedEntry.name}. Review changes or repack APK.`);
    } catch (err) {
      setAiTweakError(err instanceof Error ? err.message : 'AI tweak request failed.');
    } finally {
      setAiTweakLoading(false);
    }
  };

  const handleRunAiAudit = async (promptOverride?: string) => {
    if (!bundle || auditLoading) return;
    const prompt = (promptOverride ?? auditPrompt).trim();
    if (!prompt) return;

    if (!settings.apiKey.trim() && !settings.baseUrl.includes('localhost')) {
      setAuditError('Add your API key in Settings before running AI APK Analysis.');
      return;
    }

    setLastAuditPrompt(prompt);
    setAuditLoading(true);
    setAuditError('');

    const sampleFiles = allEntries
      .slice(0, 80)
      .map((e) => `${e.path} (${formatBytes(e.uncompressedSize)})`)
      .join('\n');

    const capConfigSnippet = bundle.capacitorConfigJson
      ? `\nCapacitor Config:\n${JSON.stringify(bundle.capacitorConfigJson, null, 2).slice(0, 2000)}`
      : '';

    const systemMsg: ChatMessage = {
      id: 'apk-sys-audit',
      role: 'system',
      timestamp: Date.now(),
      content: applyModelPresetToSystemPrompt(
        'You are a senior Android & Capacitor/WebView APK engineer. Give concise, practical, actionable recommendations tailored specifically to this inspected APK package.',
        settings
      ),
    };

    const userMsg: ChatMessage = {
      id: 'apk-usr-audit',
      role: 'user',
      timestamp: Date.now(),
      content: `${bundle.summaryText}${capConfigSnippet}\n\nSample Archive Entries (${allEntries.length} total):\n${sampleFiles}\n\nUser Question:\n${prompt}`,
    };

    try {
      const res = await sendChatRequest([systemMsg, userMsg], settings, {
        onUpdate: () => {},
      });
      setAuditResult(res.content.trim());
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Failed to analyze APK.');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleApplyAllAiImprovements = async () => {
    if (!bundle || applyingImprovements) return;
    if (!settings.apiKey.trim() && !settings.baseUrl.includes('localhost')) {
      setApplyImprovementsError('Add your API key in Settings before applying AI improvements.');
      return;
    }

    setApplyingImprovements(true);
    setApplyImprovementsError('');

    try {
      // Collect editable small/medium config & HTML shell files (never huge compiled JS blobs)
      const candidatePaths = new Set<string>();
      if (bundle.webIndexPath) candidatePaths.add(bundle.webIndexPath);
      if (bundle.capacitorConfigPath) candidatePaths.add(bundle.capacitorConfigPath);
      for (const e of allEntries) {
        if (candidatePaths.size >= 5) break;
        if (
          e.isTextEditable &&
          e.uncompressedSize <= 30000 &&
          /\.(html?|json|css|properties|xml)$/i.test(e.path) &&
          !e.path.startsWith('META-INF/')
        ) {
          candidatePaths.add(e.path);
        }
      }

      const fileSnapshots: string[] = [];
      for (const path of candidatePaths) {
        const entry = allEntries.find((e) => e.path === path);
        if (!entry) continue;
        const content =
          editedTextFiles[path] !== undefined
            ? editedTextFiles[path]
            : await bundle.zip.file(path)?.async('string');
        if (content && content.length <= 28000) {
          fileSnapshots.push(`--- FILE: ${path} ---\n${content}`);
        }
      }

      const systemMsg: ChatMessage = {
        id: 'apk-sys-apply-all',
        role: 'system',
        timestamp: Date.now(),
        content: applyModelPresetToSystemPrompt(
          `You are an automated Android & Capacitor/WebView APK patch generator.
Apply every practical, safe improvement recommended for this APK.
Return ONLY a single valid JSON object (no markdown commentary outside JSON) with this exact shape:
{
  "summaryNotes": ["Short bullet explaining each applied improvement"],
  "androidTweaks": {
    "targetSdkVersion": 35,
    "minSdkVersion": 24,
    "allowBackup": false,
    "usesCleartextTraffic": false,
    "debuggable": false,
    "permissionsToRemove": []
  },
  "fileUpdates": [
    {
      "path": "exact existing path from snapshots",
      "content": "complete updated valid file content",
      "reason": "what was improved"
    }
  ]
}
Rules:
1. Only include files from the provided snapshots in "fileUpdates". Preserve all script/link module references and app functionality—improve viewport/safe-area/theme/CSP meta tags or Capacitor security config cleanly.
2. Omit any field in "androidTweaks" you don't want changed. Never break required INTERNET permission.
3. Ensure "content" is complete, valid HTML or JSON.`,
          settings
        ),
      };

      const userMsg: ChatMessage = {
        id: 'apk-usr-apply-all',
        role: 'user',
        timestamp: Date.now(),
        content: `APK Summary:\n${bundle.summaryText}\n\n${
          auditResult ? `AI Audit Recommendations to Apply:\n${auditResult.slice(0, 6000)}\n\n` : ''
        }Editable APK Files:\n${fileSnapshots.join('\n\n') || '(No small text files; return androidTweaks only)'}`,
      };

      const res = await sendChatRequest([systemMsg, userMsg], settings, {
        onUpdate: () => {},
      });

      const raw = res.content.trim();
      const fenceMatch = raw.match(/```(?:json)?\s*\n([\s\S]*?)```/i);
      const jsonCandidate = (fenceMatch ? fenceMatch[1] : raw).trim();
      const firstBrace = jsonCandidate.indexOf('{');
      const lastBrace = jsonCandidate.lastIndexOf('}');
      if (firstBrace === -1 || lastBrace <= firstBrace) {
        throw new Error('AI did not return a valid JSON patch plan. Try tapping Apply again.');
      }

      const parsed = JSON.parse(jsonCandidate.slice(firstBrace, lastBrace + 1)) as {
        summaryNotes?: unknown[];
        androidTweaks?: GithubAndroidBuildTweaks;
        fileUpdates?: Array<{ path?: string; content?: string; reason?: string }>;
      };

      const nextTextMap: Record<string, string> = { ...editedTextFiles };
      const appliedItems: Array<{ label: string; target?: string; type: 'file' | 'android' }> = [];

      if (Array.isArray(parsed.fileUpdates)) {
        for (const upd of parsed.fileUpdates) {
          if (!upd?.path || typeof upd.content !== 'string' || !upd.content.trim()) continue;
          const safePath = sanitizeZipPath(upd.path);
          if (!safePath) continue;
          const matchingEntry = allEntries.find((e) => e.path === safePath && e.isTextEditable);
          if (!matchingEntry) continue;
          nextTextMap[safePath] = upd.content;
          appliedItems.push({
            type: 'file',
            target: safePath,
            label: upd.reason ? `${safePath}: ${upd.reason}` : `Updated ${safePath}`,
          });
        }
      }

      const cleanTweaks: GithubAndroidBuildTweaks = {};
      if (parsed.androidTweaks && typeof parsed.androidTweaks === 'object') {
        const t = parsed.androidTweaks;
        if (typeof t.targetSdkVersion === 'number' && t.targetSdkVersion >= 26 && t.targetSdkVersion <= 37) {
          cleanTweaks.targetSdkVersion = Math.round(t.targetSdkVersion);
          appliedItems.push({ type: 'android', label: `targetSdkVersion → ${cleanTweaks.targetSdkVersion}` });
        }
        if (typeof t.minSdkVersion === 'number' && t.minSdkVersion >= 21 && t.minSdkVersion <= 35) {
          cleanTweaks.minSdkVersion = Math.round(t.minSdkVersion);
          appliedItems.push({ type: 'android', label: `minSdkVersion → ${cleanTweaks.minSdkVersion}` });
        }
        if (typeof t.allowBackup === 'boolean') {
          cleanTweaks.allowBackup = t.allowBackup;
          appliedItems.push({ type: 'android', label: `android:allowBackup="${t.allowBackup}"` });
        }
        if (typeof t.usesCleartextTraffic === 'boolean') {
          cleanTweaks.usesCleartextTraffic = t.usesCleartextTraffic;
          appliedItems.push({
            type: 'android',
            label: `android:usesCleartextTraffic="${t.usesCleartextTraffic}"`,
          });
        }
        if (typeof t.debuggable === 'boolean') {
          cleanTweaks.debuggable = t.debuggable;
          appliedItems.push({ type: 'android', label: `android:debuggable="${t.debuggable}"` });
        }
        if (Array.isArray(t.permissionsToRemove) && t.permissionsToRemove.length > 0) {
          cleanTweaks.permissionsToRemove = t.permissionsToRemove.filter(
            (p): p is string => typeof p === 'string' && p.trim().length > 0
          );
          if (cleanTweaks.permissionsToRemove.length > 0) {
            appliedItems.push({
              type: 'android',
              label: `Pruned ${cleanTweaks.permissionsToRemove.length} unneeded permission(s)`,
            });
          }
        }
      }

      if (Array.isArray(parsed.summaryNotes)) {
        cleanTweaks.summaryNotes = parsed.summaryNotes
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 12);
      }

      setEditedTextFiles(nextTextMap);
      setAppliedAndroidTweaks(cleanTweaks);
      setAppliedImprovementsList(appliedItems);

      if (selectedEntry && nextTextMap[selectedEntry.path] !== undefined) {
        await refreshEntryFromState(selectedEntry.path, nextTextMap);
      }

      if (bundle.webRootDir) {
        setGhBuildMode('capacitor');
      }
      setGhCommitMsg('Apply AI APK security, SDK & web improvements');
      setExportBanner(
        `Applied ${appliedItems.length || cleanTweaks.summaryNotes?.length || 1} AI improvement(s). Ready to push directly to GitHub Actions!`
      );
    } catch (err) {
      setApplyImprovementsError(
        err instanceof Error ? err.message : 'Failed to apply AI improvements.'
      );
    } finally {
      setApplyingImprovements(false);
    }
  };

  const handleOpenGithubWithImprovements = (autoPushIfReady = false) => {
    if (!bundle) return;
    if (bundle.webRootDir) {
      setGhBuildMode('capacitor');
    }
    setSubView('github');
    setMobilePane('workspace');
    if (autoPushIfReady) {
      setTimeout(() => {
        void handlePushApkToGithub();
      }, 80);
    }
  };

  const handleConnectGithub = async () => {
    const clean = ghTokenInput.trim();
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
      if (repos.length > 0 && !ghSelectedRepoFull) {
        setGhSelectedRepoFull(repos[0].fullName);
      }
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'GitHub connection failed.');
    } finally {
      setGhLoading(false);
    }
  };

  const handleCheckGithubRuns = async (ownerOverride?: string, repoOverride?: string) => {
    const token = ghTokenInput.trim() || settings.githubToken?.trim() || '';
    const owner = ownerOverride || ghPushResult?.owner;
    const repo = repoOverride || ghPushResult?.repo;
    if (!token || !owner || !repo) return;

    setGhLoadingRuns(true);
    try {
      const runs = await listGithubWorkflowRuns(token, owner, repo);
      setGhRuns(runs);
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Could not fetch GitHub Actions runs.');
    } finally {
      setGhLoadingRuns(false);
    }
  };

  const handlePushApkToGithub = async () => {
    if (!bundle || ghPushing) return;
    const token = ghTokenInput.trim() || settings.githubToken?.trim() || '';
    if (!token) {
      setGhError('Save and connect your GitHub token first.');
      return;
    }
    if (ghBuildMode === 'capacitor' && !bundle.webRootDir) {
      setGhError('This APK has no web bundle folder — switch to Sign & Align Repacked APK mode.');
      return;
    }

    setGhPushing(true);
    setGhError('');
    setGhPushResult(null);
    setGhRuns([]);
    setGhPushStatus('Preparing APK package for GitHub...');

    try {
      let targetOwner = '';
      let targetRepo = '';
      let branch = 'main';

      if (ghRepoMode === 'new') {
        const desiredName = (ghNewRepoName || 'tweaked-android-apk').trim();
        try {
          const created = await createGithubRepo(
            token,
            desiredName,
            ghNewRepoPrivate,
            `${bundle.manifest.appLabel || bundle.fileName} — APK Studio build`
          );
          targetOwner = created.owner;
          targetRepo = created.name;
          branch = created.defaultBranch || 'main';
          setGhRepos((prev) => [created, ...prev.filter((r) => r.fullName !== created.fullName)]);
          setGhSelectedRepoFull(created.fullName);
          setGhRepoMode('existing');
        } catch (createErr) {
          const msg = createErr instanceof Error ? createErr.message : '';
          if (msg.includes('422') || /already exists/i.test(msg)) {
            const user = ghUser || (await verifyGithubToken(token));
            const repos = ghRepos.length > 0 ? ghRepos : await listGithubRepos(token);
            setGhUser(user);
            setGhRepos(repos);
            const matched = repos.find(
              (r) => r.name.toLowerCase() === desiredName.toLowerCase()
            );
            targetOwner = matched?.owner || user.login;
            targetRepo = matched?.name || desiredName;
            branch = matched?.defaultBranch || 'main';
            setGhSelectedRepoFull(`${targetOwner}/${targetRepo}`);
            setGhRepoMode('existing');
          } else {
            throw createErr;
          }
        }
      } else {
        const found = ghRepos.find((r) => r.fullName === ghSelectedRepoFull);
        if (!found) {
          throw new Error('Select a repository or switch to Create New Repo.');
        }
        targetOwner = found.owner;
        targetRepo = found.name;
        branch = found.defaultBranch || 'main';
      }

      const appName =
        bundle.manifest.appLabel || bundle.fileName.replace(/\.(apk|zip|xapk|apkm)$/i, '');
      let filesToPush: GithubRepoFile[] = [];

      if (ghBuildMode === 'sign') {
        setGhPushStatus('Repacking APK archive...');
        const blob = await repackApkToBlob(bundle, {
          editedTextFiles,
          editedBinaryFiles,
          deletedPaths,
          stripOldSignature: true,
        });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.byteLength > 24 * 1024 * 1024) {
          throw new Error(
            `Repacked APK is ${formatBytes(bytes.byteLength)}, which exceeds GitHub browser upload limits (~24 MB).${
              bundle.webRootDir
                ? ' Switch to "Rebuild Web/Capacitor APK" mode above so GitHub compiles a fresh APK from source instead.'
                : ' Export the unsigned .apk locally and sign it on PC or push via git CLI.'
            }`
          );
        }
        setGhPushStatus('Encoding APK and signing workflow...');
        filesToPush = buildApkSignGithubFiles({
          appName,
          packageName: bundle.manifest.packageName,
          unsignedApkBase64: uint8ToBase64(bytes),
        });
      } else {
        const rootPrefix = `${bundle.webRootDir!.replace(/\/+$/, '')}/`;
        const webEntries = allEntries.filter((entry) => entry.path.startsWith(rootPrefix));
        if (webEntries.length === 0) {
          throw new Error(`No files found inside ${rootPrefix}.`);
        }
        setGhPushStatus(`Packing ${webEntries.length} web bundle files...`);
        const webFiles: GithubRepoFile[] = [];

        for (const entry of webEntries) {
          const relPath = entry.path.slice(rootPrefix.length);
          const safeOutPath = sanitizeZipPath(`www/${relPath}`);
          if (!safeOutPath) continue;

          if (entry.isTextEditable) {
            const text =
              editedTextFiles[entry.path] !== undefined
                ? editedTextFiles[entry.path]
                : await bundle.zip.file(entry.path)?.async('string');
            if (text !== undefined) {
              webFiles.push({ path: safeOutPath, content: text });
            }
          } else {
            const bytes =
              editedBinaryFiles[entry.path] !== undefined
                ? editedBinaryFiles[entry.path]
                : await bundle.zip.file(entry.path)?.async('uint8array');
            if (bytes && bytes.byteLength <= 15 * 1024 * 1024) {
              webFiles.push({ path: safeOutPath, contentBase64: uint8ToBase64(bytes) });
            }
          }
        }

        let iconPngBase64: string | null = null;
        const editedLauncherPath = Object.keys(editedBinaryFiles).find(
          (p) => /ic_launcher/i.test(p) && /\.png$/i.test(p)
        );
        const iconSourcePath =
          editedLauncherPath ||
          (bundle.appIconPath && /\.png$/i.test(bundle.appIconPath) ? bundle.appIconPath : null);
        if (iconSourcePath) {
          const iconBytes =
            editedBinaryFiles[iconSourcePath] ??
            (await bundle.zip.file(iconSourcePath)?.async('uint8array'));
          if (iconBytes) {
            iconPngBase64 = uint8ToBase64(iconBytes);
          }
        }

        filesToPush = buildCapacitorRebuildGithubFiles({
          appName,
          appId: bundle.manifest.packageName || 'com.arevirvan.app',
          webFiles,
          iconPngBase64,
          androidTweaks: appliedAndroidTweaks,
        });
      }

      const res = await pushFilesToGithubRepo({
        token,
        owner: targetOwner,
        repo: targetRepo,
        branch,
        commitMessage:
          ghCommitMsg.trim() ||
          (ghBuildMode === 'sign'
            ? 'Push tweaked APK for GitHub Actions signing'
            : 'Push rebuilt Capacitor APK bundle via ArevirVan AI'),
        files: filesToPush,
        onProgress: (status) => setGhPushStatus(status),
      });

      setGhPushResult({
        ...res,
        owner: targetOwner,
        repo: targetRepo,
      });
      setGhPushStatus('');
      setTimeout(() => {
        void handleCheckGithubRuns(targetOwner, targetRepo);
      }, 1500);
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'GitHub APK push failed.');
      setGhPushStatus('');
    } finally {
      setGhPushing(false);
    }
  };

  const handleDropApk = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void loadApkFromFile(file);
    }
  };

  const effectiveAppIcon = customIconPreviewUrl || bundle?.appIconDataUrl || null;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDropApk}
      className="h-full flex flex-col bg-[#F5F6F8] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 overflow-hidden relative"
    >
      {/* Hidden File Inputs */}
      <input
        ref={apkInputRef}
        type="file"
        accept=".apk,.xapk,.apkm,.zip,application/vnd.android.package-archive"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void loadApkFromFile(f);
        }}
      />
      <input
        ref={replaceImageInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg,image/gif"
        className="hidden"
        onChange={handleReplaceSingleImage}
      />
      <input
        ref={replaceAllIconsInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        className="hidden"
        onChange={handleReplaceAllLauncherIcons}
      />
      <input
        ref={addAssetInputRef}
        type="file"
        className="hidden"
        onChange={handleAddAssetFile}
      />

      {/* Drag Overlay */}
      {isDragOver && (
        <div className="absolute inset-0 z-40 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-6 pointer-events-none">
          <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-[var(--accent-border)] px-6 py-5 text-center shadow-xl max-w-sm">
            <Package className="w-8 h-8 text-[var(--accent-text)] mx-auto mb-2" />
            <div className="font-display text-base font-semibold">Drop APK to Inspect &amp; Edit</div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Reads AndroidManifest.xml, DEX headers, icons, and web assets locally.
            </p>
          </div>
        </div>
      )}

      {/* Workspace Top Bar */}
      <header className="shrink-0 bg-white dark:bg-[#13181E] border-b border-slate-200/90 dark:border-white/[0.08] px-4 py-3 pt-safe">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {effectiveAppIcon ? (
              <img
                src={effectiveAppIcon}
                alt="APK icon"
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-white/[0.1] shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                <Package className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                {bundle ? bundle.manifest.appLabel || bundle.fileName : 'APK Viewer & Editor'}
              </h1>
              {bundle ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                  <span className="truncate">{bundle.manifest.packageName || 'Unknown package'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">v{bundle.manifest.versionName || '?'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{bundle.framework}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatBytes(bundle.fileSize)}</span>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Inspect manifests, swap icons, tweak web/config assets, and repack APKs locally
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <ModelPromptPresetControl
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              workspaceLabel="APK Studio"
              compact
            />

            <button
              type="button"
              onClick={() => apkInputRef.current?.click()}
              disabled={isLoadingApk}
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              {isLoadingApk ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              )}
              <span>{bundle ? 'Load Another .APK' : 'Attach .APK'}</span>
            </button>

            {bundle && (
              <button
                type="button"
                onClick={handleClearApkSession}
                title="Unload this APK and clear saved edits"
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-rose-50 dark:hover:bg-rose-500/15 border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}

            {bundle?.webIndexPath && (
              <button
                type="button"
                onClick={handleSendToBuilder}
                className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Wrench className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Open in Builder</span>
              </button>
            )}

            {bundle && (
              <button
                type="button"
                onClick={handleExportRepackedApk}
                disabled={repacking}
                className="min-h-[40px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-on-solid)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                {repacking ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>
                  {editCount > 0 ? `Export .APK (${editCount} edits)` : 'Export .APK'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-view Bar & Mobile Files/Workspace Switcher when loaded */}
        {bundle && (
          <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => {
                  setSubView('overview');
                  setMobilePane('workspace');
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  subView === 'overview' && mobilePane === 'workspace'
                    ? 'bg-white dark:bg-[#1A2129] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Overview &amp; Manifest
              </button>

              <button
                type="button"
                onClick={() => setMobilePane('files')}
                className={`lg:hidden min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  mobilePane === 'files'
                    ? 'bg-white dark:bg-[#1A2129] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Files ({allEntries.length})
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubView('editor');
                  setMobilePane('workspace');
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  subView === 'editor' && mobilePane === 'workspace'
                    ? 'bg-white dark:bg-[#1A2129] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                File Editor
              </button>

              {bundle.webIndexPath && (
                <button
                  type="button"
                  onClick={handleOpenWebPreview}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    subView === 'preview' && mobilePane === 'workspace'
                      ? 'bg-white dark:bg-[#1A2129] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Live Preview</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSubView('github');
                  setMobilePane('workspace');
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  subView === 'github' && mobilePane === 'workspace'
                    ? 'bg-white dark:bg-[#1A2129] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Github className="w-3.5 h-3.5" />
                <span>GitHub APK</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubView('audit');
                  setMobilePane('workspace');
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  subView === 'audit' && mobilePane === 'workspace'
                    ? 'bg-white dark:bg-[#1A2129] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>AI Improve</span>
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={onOpenModelSheet}
                className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] border border-slate-200/80 dark:border-white/[0.08] text-xs font-mono text-slate-700 dark:text-slate-200 hover:border-[var(--accent-border)] whitespace-nowrap shrink-0"
              >
                {getShortModelName(settings.model)}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Alerts */}
      {(loadError || exportBanner) && (
        <div className="shrink-0 px-4 pt-3 space-y-2">
          {loadError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="flex-1">{loadError}</span>
            </div>
          )}
          {exportBanner && (
            <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-100 flex items-center justify-between gap-3">
              <span>{exportBanner}</span>
              <button
                type="button"
                onClick={() => setExportBanner('')}
                className="text-xs font-medium text-[var(--accent-text)] shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      {/* Empty State */}
      {!bundle ? (
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex items-center justify-center">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                <FileArchive className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  Attach an Android APK to Inspect &amp; Tweak
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Drop an <span className="font-mono text-slate-800 dark:text-slate-200">.apk</span> file here or browse from your phone or PC. Everything parses directly in your browser.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => apkInputRef.current?.click()}
              disabled={isLoadingApk}
              className="w-full min-h-[124px] rounded-xl border-2 border-dashed border-slate-300 dark:border-white/[0.14] hover:border-[var(--accent-border)] bg-slate-50 dark:bg-[#0B0E11] flex flex-col items-center justify-center gap-2 px-4 py-6 transition-colors"
            >
              {isLoadingApk ? (
                <>
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)]" />
                  <span className="text-sm font-medium">Unpacking APK &amp; decoding manifest...</span>
                </>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-[var(--accent-text)]" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    Choose .APK File or Drag &amp; Drop Here
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Supports .apk, .zip, .xapk, .apkm
                  </span>
                </>
              )}
            </button>

            <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200/80 dark:border-white/[0.06] text-xs">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-white">
                  What You Can View &amp; Edit Here
                </div>
                <ul className="space-y-1 text-slate-600 dark:text-slate-400 leading-relaxed">
                  <li>Decode binary AndroidManifest.xml, permissions, activities, and SDK targets</li>
                  <li>Replace launcher icons across mipmaps or swap image assets</li>
                  <li>Edit HTML, CSS, JS, JSON, and Capacitor configs with AI tweaks &amp; live preview</li>
                  <li>Inspect DEX class/method counts and native arm64/x86 libraries</li>
                </ul>
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Honest Packaging Notes
                </div>
                <ul className="space-y-1 text-slate-600 dark:text-slate-400 leading-relaxed">
                  <li>Repacked .apk files strip stale signatures and need re-signing before installing on Android</li>
                  <li>Compiled bytecode (.dex / .so) is inspectable as metadata rather than decompiled Kotlin/Java source</li>
                  <li>Capacitor / WebView APKs can jump straight into App Builder for full redesigns</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Loaded APK Two-Pane Workspace */
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left File Explorer Sidebar */}
          <aside
            className={`${
              mobilePane === 'files' ? 'flex w-full' : 'hidden'
            } lg:flex lg:w-80 shrink-0 flex-col border-r border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#13181E] overflow-hidden`}
          >
            <div className="p-3 border-b border-slate-200/80 dark:border-white/[0.06] space-y-2.5">
              <div className="flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] px-2.5 min-h-[38px]">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={fileSearch}
                  onChange={(e) => setFileSearch(e.target.value)}
                  placeholder="Filter files by path..."
                  className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {CATEGORY_OPTIONS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      categoryFilter === cat.id
                        ? 'bg-[var(--accent-solid)] text-[var(--accent-on-solid)]'
                        : 'bg-slate-100 dark:bg-[#1A2129] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200/60 dark:divide-white/[0.05]">
              {filteredEntries.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No files match that filter.
                </div>
              ) : (
                filteredEntries.slice(0, 500).map((entry) => {
                  const isActive = selectedPath === entry.path && subView === 'editor';
                  const isModified =
                    editedTextFiles[entry.path] !== undefined ||
                    editedBinaryFiles[entry.path] !== undefined;
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => handleSelectEntry(entry)}
                      className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                        isActive
                          ? 'bg-[var(--accent-soft)] text-slate-900 dark:text-white'
                          : 'hover:bg-slate-50 dark:hover:bg-[#1A2129]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {entry.isImage ? (
                          <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                        ) : entry.isTextEditable ? (
                          <FileCode2 className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-mono truncate">
                            {entry.name}
                            {isModified ? ' *' : ''}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {entry.path}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {formatBytes(entry.uncompressedSize)}
                      </span>
                    </button>
                  );
                })
              )}
              {filteredEntries.length > 500 && (
                <div className="p-3 text-center text-[11px] text-slate-500 font-mono">
                  Showing first 500 of {filteredEntries.length} matching files — narrow with search.
                </div>
              )}
            </div>

            {/* Add Asset + Signing Toggle Footer */}
            <div className="p-3 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2 bg-slate-50 dark:bg-[#0B0E11]">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={addFileTargetDir}
                  onChange={(e) => setAddFileTargetDir(e.target.value)}
                  aria-label="Target folder inside APK"
                  placeholder="assets/public/"
                  className="flex-1 min-w-0 rounded-lg bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] px-2.5 py-1.5 text-[11px] font-mono text-slate-800 dark:text-slate-200 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => addAssetInputRef.current?.click()}
                  className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] text-[11px] font-medium text-slate-800 dark:text-slate-100 hover:border-[var(--accent-border)] whitespace-nowrap shrink-0"
                >
                  + Add File
                </button>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={stripOldSignature}
                  onChange={(e) => setStripOldSignature(e.target.checked)}
                  className="rounded border-slate-300 dark:border-white/20"
                />
                <span>Strip stale META-INF signature on export</span>
              </label>
            </div>
          </aside>

          {/* Right Main Workspace */}
          <section
            className={`${
              mobilePane === 'workspace' ? 'flex' : 'hidden'
            } lg:flex flex-1 min-w-0 flex-col overflow-y-auto p-4 sm:p-6 space-y-6`}
          >
            {subView === 'overview' && (
              <div className="max-w-5xl space-y-6">
                {/* Identity & Quick Actions */}
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    {effectiveAppIcon ? (
                      <img
                        src={effectiveAppIcon}
                        alt="App launcher icon"
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-white/[0.1] shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-[#1A2129] flex items-center justify-center text-slate-400 shrink-0">
                        <Smartphone className="w-7 h-7" />
                      </div>
                    )}
                    <div className="min-w-0 space-y-1">
                      <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                        {bundle.manifest.appLabel || bundle.fileName}
                      </h2>
                      <div className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate">
                        {bundle.manifest.packageName || 'Package ID unavailable'}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        Version {bundle.manifest.versionName || '?'} · Code{' '}
                        {bundle.manifest.versionCode || '?'} · Target SDK{' '}
                        {bundle.manifest.targetSdkVersion || '?'} · Min SDK{' '}
                        {bundle.manifest.minSdkVersion || '?'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => replaceAllIconsInputRef.current?.click()}
                      className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>Swap App Icon</span>
                    </button>

                    {bundle.webIndexPath && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPath(bundle.webIndexPath!);
                          setSubView('editor');
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[var(--accent-on-solid)] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>Edit Web App</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Framework</div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {bundle.framework}
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {bundle.webRootDir || 'Standard Android'}
                    </div>
                  </div>

                  <div className="rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Archive Entries</div>
                    <div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {allEntries.length.toLocaleString()} files
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatBytes(bundle.totalUncompressedBytes)} unpacked
                    </div>
                  </div>

                  <div className="rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Native ABIs</div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {bundle.nativeAbis.length > 0 ? bundle.nativeAbis.join(', ') : 'Universal / No .so'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {bundle.nativeAbis.length === 0 || bundle.nativeAbis.includes('arm64-v8a')
                        ? '64-bit Android compatible'
                        : 'Missing arm64-v8a'}
                    </div>
                  </div>

                  <div className="rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Signature Status</div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                      {editCount > 0
                        ? 'Modified (Needs Sign)'
                        : bundle.signatureFiles.length > 0 || bundle.hasV2OrV3BlockHint
                        ? 'Signed Archive'
                        : 'Unsigned Archive'}
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {bundle.signatureFiles.length} META-INF file{bundle.signatureFiles.length === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>

                {/* Manifest Flags & Permissions */}
                <div className="grid lg:grid-cols-2 gap-4">
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[var(--accent-text)]" />
                        <span>Permissions ({bundle.manifest.permissions.length})</span>
                      </h3>
                    </div>
                    {bundle.manifest.permissions.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No explicit uses-permission entries decoded.
                      </p>
                    ) : (
                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                        {bundle.manifest.permissions.map((perm) => (
                          <div
                            key={perm}
                            className="py-2 text-xs font-mono text-slate-700 dark:text-slate-200 break-all"
                          >
                            {perm}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-3">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[var(--accent-text)]" />
                      <span>Components &amp; Manifest Flags</span>
                    </h3>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-lg bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] p-2.5">
                        <div className="text-slate-500 dark:text-slate-400">Debuggable</div>
                        <div className="font-mono font-medium mt-0.5">
                          {bundle.manifest.debuggable === null
                            ? 'default (false)'
                            : String(bundle.manifest.debuggable)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] p-2.5">
                        <div className="text-slate-500 dark:text-slate-400">Allow Backup</div>
                        <div className="font-mono font-medium mt-0.5">
                          {bundle.manifest.allowBackup === null
                            ? 'default'
                            : String(bundle.manifest.allowBackup)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] p-2.5">
                        <div className="text-slate-500 dark:text-slate-400">Cleartext HTTP</div>
                        <div className="font-mono font-medium mt-0.5">
                          {bundle.manifest.usesCleartextTraffic === null
                            ? 'default'
                            : String(bundle.manifest.usesCleartextTraffic)}
                        </div>
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 max-h-40 overflow-y-auto font-mono">
                      <div>
                        Activities ({bundle.manifest.activities.length}):{' '}
                        <span className="text-slate-500 dark:text-slate-400">
                          {bundle.manifest.activities.slice(0, 6).join(', ') || 'None'}
                        </span>
                      </div>
                      <div>
                        Services ({bundle.manifest.services.length}):{' '}
                        <span className="text-slate-500 dark:text-slate-400">
                          {bundle.manifest.services.slice(0, 4).join(', ') || 'None'}
                        </span>
                      </div>
                      <div>
                        Receivers ({bundle.manifest.receivers.length}):{' '}
                        <span className="text-slate-500 dark:text-slate-400">
                          {bundle.manifest.receivers.slice(0, 4).join(', ') || 'None'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* DEX Bytecode Summary Table */}
                {bundle.dexFiles.length > 0 && (
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.06] flex items-center justify-between">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        DEX Bytecode Containers
                      </h3>
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {bundle.dexFiles.length} dex file{bundle.dexFiles.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-[#0B0E11] text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">File</th>
                            <th className="px-4 py-2.5 font-medium">Format</th>
                            <th className="px-4 py-2.5 font-medium text-right">Classes</th>
                            <th className="px-4 py-2.5 font-medium text-right">Methods</th>
                            <th className="px-4 py-2.5 font-medium text-right">Strings</th>
                            <th className="px-4 py-2.5 font-medium text-right">Size</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06] font-mono tabular-nums">
                          {bundle.dexFiles.map((dex) => (
                            <tr key={dex.path}>
                              <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200">
                                {dex.path}
                              </td>
                              <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                                {dex.version}
                              </td>
                              <td className="px-4 py-2.5 text-right">{dex.classCount.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right">{dex.methodCount.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right">{dex.stringCount.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right">{formatBytes(dex.fileSize)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Decoded AndroidManifest.xml */}
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.06] flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      Decoded AndroidManifest.xml
                    </h3>
                    <button
                      type="button"
                      onClick={() => handleCopy('manifest-xml', bundle.manifest.decodedXml)}
                      className="min-h-[32px] px-3 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                    >
                      {copiedId === 'manifest-xml' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === 'manifest-xml' ? 'Copied' : 'Copy XML'}</span>
                    </button>
                  </div>
                  <div className="max-h-96 overflow-auto text-xs">
                    <Highlight
                      theme={syntaxTheme.theme}
                      code={bundle.manifest.decodedXml || '<!-- Manifest unavailable -->'}
                      language="markup"
                    >
                      {({ className, style, tokens, getLineProps, getTokenProps }) => (
                        <pre
                          className={`${className} p-4 m-0 overflow-x-auto font-mono leading-relaxed`}
                          style={style}
                        >
                          {tokens.map((line, i) => (
                            <div key={i} {...getLineProps({ line })}>
                              <span className="inline-block w-8 select-none text-slate-500/60 text-right mr-3 tabular-nums">
                                {i + 1}
                              </span>
                              {line.map((token, key) => (
                                <span key={key} {...getTokenProps({ token })} />
                              ))}
                            </div>
                          ))}
                        </pre>
                      )}
                    </Highlight>
                  </div>
                </div>
              </div>
            )}

            {subView === 'editor' && (
              <div className="max-w-5xl space-y-4">
                {!selectedEntry ? (
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-8 text-center">
                    <FolderOpen className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                    <p className="text-sm font-medium">Select any file from the left explorer to inspect or edit it.</p>
                  </div>
                ) : (
                  <>
                    {/* Entry Toolbar */}
                    <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold font-mono text-slate-900 dark:text-white truncate">
                          {selectedEntry.path}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatBytes(selectedEntry.uncompressedSize)} · {selectedEntry.category}
                          {entryIsDecodedBinaryXml ? ' · Decoded binary XML (read-only)' : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {(entryText || selectedEntry.isTextEditable) && (
                          <button
                            type="button"
                            onClick={() => handleCopy('entry-text', entryText)}
                            className="min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                          >
                            {copiedId === 'entry-text' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedId === 'entry-text' ? 'Copied' : 'Copy'}</span>
                          </button>
                        )}

                        {selectedEntry.isImage && (
                          <button
                            type="button"
                            onClick={() => replaceImageInputRef.current?.click()}
                            className="min-h-[36px] px-3 rounded-lg bg-[var(--accent-solid)] text-[var(--accent-on-solid)] text-xs font-medium flex items-center gap-1.5"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Replace Image</span>
                          </button>
                        )}

                        {(editedTextFiles[selectedEntry.path] !== undefined ||
                          editedBinaryFiles[selectedEntry.path] !== undefined) && (
                          <button
                            type="button"
                            onClick={handleResetSelectedFile}
                            className="min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Revert</span>
                          </button>
                        )}

                        {selectedEntry.path !== 'AndroidManifest.xml' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteEntry(selectedEntry.path)}
                            className="min-h-[36px] px-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-center gap-1.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* AI File Tweaker Bar for Editable Files */}
                    {selectedEntry.isTextEditable && (
                      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            <span>AI Tweak This File</span>
                          </span>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Model: {getShortModelName(settings.model)}
                          </span>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={aiTweakPrompt}
                            onChange={(e) => setAiTweakPrompt(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleRunAiFileTweak();
                              }
                            }}
                            placeholder="Tell AI how to improve this file (e.g. Better mobile layout, fix bug, restyle colors)..."
                            className="flex-1 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent-border)]"
                          />
                          <button
                            type="button"
                            onClick={() => handleRunAiFileTweak()}
                            disabled={aiTweakLoading || !aiTweakPrompt.trim()}
                            className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-on-solid)] text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            {aiTweakLoading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            <span>{aiTweakLoading ? 'Applying...' : 'Apply AI Edit'}</span>
                          </button>
                        </div>

                        {aiTweakError && (
                          <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2">
                            <span>{aiTweakError}</span>
                            <div className="flex items-center gap-1.5">
                              {lastTweakPrompt && (
                                <button
                                  type="button"
                                  onClick={() => handleRunAiFileTweak(lastTweakPrompt)}
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-medium flex items-center gap-1"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>Retry</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={onOpenSettings}
                                className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#13181E] border border-rose-200 dark:border-rose-500/30 text-[11px] font-medium"
                              >
                                API Settings
                              </button>
                            </div>
                          </div>
                        )}
                        {aiTweakNote && (
                          <div className="text-xs text-[var(--accent-text)] font-medium">
                            {aiTweakNote}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Entry Content Area */}
                    {entryLoading ? (
                      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Reading file...</span>
                      </div>
                    ) : entryImageUrl ? (
                      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-6 flex flex-col items-center gap-4">
                        <div className="p-6 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06]">
                          <img
                            src={entryImageUrl}
                            alt={selectedEntry.name}
                            referrerPolicy="no-referrer"
                            className="max-h-72 w-auto object-contain"
                          />
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {entryImageDims
                            ? `${entryImageDims.width} × ${entryImageDims.height} px`
                            : 'Image loaded'}{' '}
                          · {formatBytes(selectedEntry.uncompressedSize)}
                        </div>
                      </div>
                    ) : selectedEntry.isTextEditable ? (
                      entryText.length > 90000 && !forceLargeTextEdit ? (
                        <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                                Large / Minified File ({formatBytes(entryText.length)})
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Showing safe excerpt so mobile editing stays fast and responsive.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setForceLargeTextEdit(true)}
                              className="min-h-[32px] px-3 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-xs font-medium text-slate-700 dark:text-slate-200"
                            >
                              Force Open Editor
                            </button>
                          </div>
                          <pre className="max-h-72 overflow-auto rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] p-3 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-all">
                            {entryText.slice(0, 6000)}
                            {entryText.length > 6000 ? '\n\n… (truncated preview — use Copy or Export)' : ''}
                          </pre>
                        </div>
                      ) : (
                        <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
                          <textarea
                            value={entryText}
                            onChange={(e) => handleTextEditChange(e.target.value)}
                            spellCheck={false}
                            rows={22}
                            className="w-full p-4 bg-white dark:bg-[#0B0E11] text-xs font-mono leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none resize-y"
                          />
                        </div>
                      )
                    ) : entryText ? (
                      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] overflow-hidden">
                        {entryWarning && (
                          <div className="px-4 py-2 bg-amber-50 dark:bg-amber-500/10 border-b border-amber-200 dark:border-amber-500/20 text-xs text-amber-800 dark:text-amber-200">
                            {entryWarning}
                          </div>
                        )}
                        <div className="max-h-[560px] overflow-auto text-xs">
                          {isHugeOrMinifiedText(entryText) ? (
                            <pre className="p-4 m-0 font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-all">
                              {entryText.slice(0, 25000)}
                              {entryText.length > 25000 ? '\n\n… (truncated large file for performance)' : ''}
                            </pre>
                          ) : (
                            <Highlight
                              theme={syntaxTheme.theme}
                              code={entryText}
                              language={guessPrismLanguage(selectedEntry.path)}
                            >
                              {({ className, style, tokens, getLineProps, getTokenProps }) => (
                                <pre
                                  className={`${className} p-4 m-0 overflow-x-auto font-mono leading-relaxed`}
                                  style={style}
                                >
                                  {tokens.map((line, i) => (
                                    <div key={i} {...getLineProps({ line })}>
                                      <span className="inline-block w-8 select-none text-slate-500/60 text-right mr-3 tabular-nums">
                                        {i + 1}
                                      </span>
                                      {line.map((token, key) => (
                                        <span key={key} {...getTokenProps({ token })} />
                                      ))}
                                    </div>
                                  ))}
                                </pre>
                              )}
                            </Highlight>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-6 text-xs text-slate-600 dark:text-slate-300 space-y-2">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          Compiled / Binary Resource
                        </div>
                        <p>{entryWarning || 'This binary entry cannot be edited directly as plain text.'}</p>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {subView === 'preview' && bundle.webIndexPath && (
              <div className="max-w-5xl flex-1 flex flex-col gap-3 min-h-[540px]">
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    Sandboxed preview of <span className="font-mono">{bundle.webIndexPath}</span>{' '}
                    (includes your live file edits)
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleOpenWebPreview}
                      disabled={previewBusy}
                      className="min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-xs font-medium flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${previewBusy ? 'animate-spin' : ''}`} />
                      <span>Refresh Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSendToBuilder}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--accent-solid)] text-[var(--accent-on-solid)] text-xs font-medium flex items-center gap-1.5"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>Tweak in App Builder</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 rounded-2xl bg-white border border-slate-200/90 dark:border-white/[0.08] overflow-hidden min-h-[480px] flex items-center justify-center p-3">
                  {previewHtml ? (
                    <iframe
                      key={previewKey}
                      title="APK Web App Preview"
                      sandbox="allow-scripts"
                      srcDoc={previewHtml}
                      className="w-full max-w-[420px] h-[640px] rounded-2xl border border-slate-200 bg-white shadow-sm"
                    />
                  ) : (
                    <div className="text-xs text-slate-500">Loading preview...</div>
                  )}
                </div>
              </div>
            )}

            {subView === 'github' && (
              <div className="max-w-3xl space-y-4">
                {/* Workflow Mode Selector */}
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                      <Github className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Build &amp; Sign APK via GitHub Actions
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        Push your tweaked files straight to a GitHub repository. GitHub runs Android build tools in the cloud so you can download a signed, installable <span className="font-mono">.apk</span> artifact.
                      </p>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setGhBuildMode('sign')}
                      className={`p-3.5 rounded-xl border text-left transition-colors ${
                        ghBuildMode === 'sign'
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                          : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200/85 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Sign &amp; Align Repacked APK
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        Uploads your repacked archive (up to 24 MB) and signs it automatically with <span className="font-mono">zipalign</span> + <span className="font-mono">apksigner</span>. Works for any Android APK.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={!bundle.webRootDir}
                      onClick={() => setGhBuildMode('capacitor')}
                      className={`p-3.5 rounded-xl border text-left transition-colors disabled:opacity-45 ${
                        ghBuildMode === 'capacitor'
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                          : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200/85 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Rebuild Web / Capacitor APK
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        {bundle.webRootDir
                          ? `Compiles a fresh app-debug.apk from your edited ${bundle.webRootDir} bundle and launcher icon.`
                          : 'Unavailable: no web bundle folder detected inside this APK.'}
                      </p>
                    </button>
                  </div>
                </div>

                {/* GitHub Token Card */}
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      GitHub Personal Access Token
                    </div>
                    <div className="flex items-center gap-2">
                      {ghUser && (
                        <span className="text-[11px] font-mono font-medium text-[var(--accent-text)] flex items-center gap-1.5">
                          {ghUser.avatarUrl && (
                            <img
                              src={ghUser.avatarUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-4 h-4 rounded-full"
                            />
                          )}
                          @{ghUser.login}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const text = await navigator.clipboard.readText();
                            if (text.trim()) {
                              setGhTokenInput(text.trim());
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

                  <div className="flex items-center gap-1.5 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 min-h-[44px]">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type={ghShowToken ? 'text' : 'password'}
                      value={ghTokenInput}
                      onChange={(e) => setGhTokenInput(e.target.value)}
                      placeholder="ghp_... or github_pat_..."
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      className="flex-1 bg-transparent text-xs font-mono text-slate-900 dark:text-white focus:outline-none min-w-0 select-text"
                    />
                    <button
                      type="button"
                      onClick={() => setGhShowToken((s) => !s)}
                      aria-label={ghShowToken ? 'Hide token' : 'Show token'}
                      className="min-h-[34px] min-w-[34px] text-slate-400 hover:text-slate-800 dark:hover:text-white flex items-center justify-center"
                    >
                      {ghShowToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <a
                      href="https://github.com/settings/tokens"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                    >
                      <span>Create token (repo + workflow scopes)</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>

                    <button
                      type="button"
                      onClick={() => void handleConnectGithub()}
                      disabled={ghLoading || !ghTokenInput.trim()}
                      className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      {ghLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>{ghUser ? 'Refresh Repos' : 'Verify & Connect'}</span>
                    </button>
                  </div>
                </div>

                {ghError && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200 break-words flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{ghError}</span>
                  </div>
                )}

                {/* Target Repository & Push Card */}
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-4">
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => setGhRepoMode('new')}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                        ghRepoMode === 'new'
                          ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Create New Repo
                    </button>
                    <button
                      type="button"
                      onClick={() => setGhRepoMode('existing')}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                        ghRepoMode === 'existing'
                          ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Existing Repo ({ghRepos.length})
                    </button>
                  </div>

                  {ghRepoMode === 'new' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">
                          New Repository Name
                        </label>
                        <input
                          type="text"
                          value={ghNewRepoName}
                          onChange={(e) => setGhNewRepoName(e.target.value)}
                          placeholder="tweaked-android-apk"
                          className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-slate-700 dark:text-slate-300">
                          Private repository
                        </span>
                        <AppleSwitch
                          checked={ghNewRepoPrivate}
                          onChange={setGhNewRepoPrivate}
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
                          value={ghSelectedRepoFull}
                          onChange={(e) => setGhSelectedRepoFull(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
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
                      value={ghCommitMsg}
                      onChange={(e) => setGhCommitMsg(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                    />
                  </div>

                  {appliedAndroidTweaks && ghBuildMode === 'capacitor' && (
                    <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                      <span>
                        AI Android &amp; Manifest improvements queued — GitHub Actions will patch{' '}
                        <span className="font-mono">variables.gradle</span> &amp;{' '}
                        <span className="font-mono">AndroidManifest.xml</span> automatically during build.
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void handlePushApkToGithub()}
                    disabled={ghPushing || (!ghTokenInput.trim() && !settings.githubToken)}
                    className="w-full min-h-[44px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                  >
                    {ghPushing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span className="truncate">{ghPushStatus || 'Pushing to GitHub...'}</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        <span>
                          {ghBuildMode === 'sign'
                            ? 'Push & Sign APK on GitHub'
                            : 'Push & Rebuild APK on GitHub'}
                        </span>
                      </>
                    )}
                  </button>

                  {ghPushResult && (
                    <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] p-4 space-y-3 text-xs">
                      <div className="font-semibold text-[var(--accent-text)]">
                        Pushed {ghPushResult.pushedCount} files to GitHub!
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <a
                          href={ghPushResult.repoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] text-slate-900 dark:text-white font-medium inline-flex items-center gap-1.5"
                        >
                          <FolderGit2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          <span>Open Repo</span>
                        </a>
                        <a
                          href={ghPushResult.actionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3 rounded-lg bg-[var(--accent-solid)] text-white font-medium inline-flex items-center gap-1.5"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          <span>Open Actions</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCheckGithubRuns()}
                          disabled={ghLoadingRuns}
                          className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] text-slate-900 dark:text-white font-medium inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${ghLoadingRuns ? 'animate-spin' : ''}`} />
                          <span>Check Build Status</span>
                        </button>
                      </div>

                      {ghRuns.length > 0 && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.1] space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                            Recent GitHub Actions Runs
                          </div>
                          {ghRuns.map((run) => (
                            <a
                              key={run.id}
                              href={run.htmlUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center justify-between gap-2 rounded-lg bg-white/90 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08] px-3 py-2 hover:border-[var(--accent-border)] transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 dark:text-white truncate">
                                  {run.name}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {run.conclusion || run.status}
                                </div>
                              </div>
                              <ExternalLink className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {subView === 'audit' && (
              <div className="max-w-4xl space-y-4">
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        AI Improvement &amp; Readiness Review
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Ask your connected AI model how to upgrade, optimize, or harden this APK.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {QUICK_AUDIT_PROMPTS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setAuditPrompt(item.prompt);
                          void handleRunAiAudit(item.prompt);
                        }}
                        className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <textarea
                      value={auditPrompt}
                      onChange={(e) => setAuditPrompt(e.target.value)}
                      rows={3}
                      placeholder="Ask what you want to inspect, fix, or make better in this APK..."
                      className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] p-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent-border)]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy('audit-prompt', auditPrompt)}
                        className="min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                      >
                        {copiedId === 'audit-prompt' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedId === 'audit-prompt' ? 'Copied' : 'Copy Prompt'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRunAiAudit()}
                        disabled={auditLoading || !auditPrompt.trim()}
                        className="min-h-[40px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-on-solid)] text-xs font-semibold flex items-center gap-1.5"
                      >
                        {auditLoading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Sparkles className="w-4 h-4" />
                        )}
                        <span>{auditLoading ? 'Analyzing APK...' : 'Analyze APK'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {auditError && (
                  <div className="rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 p-4 space-y-2.5 text-xs text-rose-700 dark:text-rose-200">
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>Analysis Request Failed</span>
                    </div>
                    <p>{auditError}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {lastAuditPrompt && (
                        <button
                          type="button"
                          onClick={() => handleRunAiAudit(lastAuditPrompt)}
                          className="min-h-[34px] px-3 rounded-lg bg-rose-600 text-white font-medium flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopy('audit-err', auditError)}
                        className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-[#13181E] border border-rose-200 dark:border-rose-500/30 font-medium flex items-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Error</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-[#13181E] border border-rose-200 dark:border-rose-500/30 font-medium"
                      >
                        Switch API Key
                      </button>
                    </div>
                  </div>
                )}

                {auditResult && (
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-white/[0.06]">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        AI Recommendations
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleApplyAllAiImprovements()}
                          disabled={applyingImprovements}
                          className="min-h-[34px] px-3.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-on-solid)] text-xs font-semibold flex items-center gap-1.5"
                        >
                          {applyingImprovements ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Wand2 className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {applyingImprovements ? 'Applying Fixes...' : 'Apply All AI Improvements'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy('audit-result', auditResult)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-xs font-medium flex items-center gap-1"
                        >
                          {copiedId === 'audit-result' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === 'audit-result' ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRunAiAudit(lastAuditPrompt || auditPrompt)}
                          disabled={auditLoading}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] text-xs font-medium flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Regenerate</span>
                        </button>
                      </div>
                    </div>

                    {applyImprovementsError && (
                      <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{applyImprovementsError}</span>
                      </div>
                    )}

                    {(appliedImprovementsList.length > 0 || appliedAndroidTweaks) && (
                      <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1.5">
                            <ShieldCheck className="w-4 h-4" />
                            <span>Improvements Applied &amp; Queued for GitHub Actions</span>
                          </div>
                        </div>

                        {appliedImprovementsList.length > 0 && (
                          <ul className="space-y-1 text-xs text-slate-800 dark:text-slate-100">
                            {appliedImprovementsList.map((item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                                <span className="font-mono text-[11px] break-all">{item.label}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenGithubWithImprovements(
                                Boolean((ghTokenInput.trim() || settings.githubToken) && (ghRepoMode === 'new' || ghSelectedRepoFull))
                              )
                            }
                            disabled={ghPushing}
                            className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[var(--accent-on-solid)] text-xs font-semibold flex items-center gap-1.5"
                          >
                            <Github className="w-4 h-4" />
                            <span>
                              {(ghTokenInput.trim() || settings.githubToken) &&
                              (ghRepoMode === 'new' || ghSelectedRepoFull)
                                ? 'Send Directly to GitHub Actions'
                                : 'Configure & Build on GitHub APK'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenGithubWithImprovements(false)}
                            className="min-h-[38px] px-3.5 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5"
                          >
                            <GitBranch className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            <span>Review in GitHub Tab</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <MarkdownRenderer content={auditResult} syntaxTheme={settings.syntaxTheme} />
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
