import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Highlight } from 'prism-react-renderer';
import {
  Activity,
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardPaste,
  Code2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Fingerprint,
  Github,
  ImagePlus,
  Layers,
  Loader2,
  Lock,
  MessageSquareHeart,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Smartphone,
  Snowflake,
  Sparkles,
  Sun,
  Ticket,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AccentColorId,
  ApiFormat,
  ApiProfile,
  AppSettings,
  Conversation,
  ModelCapabilityId,
  PromptPreset,
  SyntaxThemeId,
  ThemeMode,
  ThinkingEffort,
} from '../types/chat';
import {
  DEFAULT_CHIBI_BUDDY_CONFIG,
  DEFAULT_CHIBI_CONFIG,
  extractDomain,
  loadBuilderProjects,
  loadJanitorDrafts,
  ParsedBackupSummary,
  parseFullBackupJson,
  PROVIDER_PRESETS,
} from '../utils/storage';
import { SYNTAX_THEMES } from '../utils/syntaxThemes';
import {
  ApiTestResult,
  estimateTokens,
  formatModelDisplay,
  generateChatMemorySummary,
  getShortModelName,
  isModelFree,
  MODEL_CAPABILITY_LABELS,
  normalizeModelOption,
  testApiEndpoint,
} from '../utils/aiClient';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  exportAllConversationsAsJson,
  getDefaultAllChatsJsonName,
  getDefaultFullBackupJsonName,
  sanitizeJsonFilename,
  SavedBackupResult,
  saveFullAppBackupWithFallbacks,
  shareBackupJsonFile,
  stripJsonExtension,
} from '../utils/exportUtils';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  ApiDiscoveryModal,
  DiscoveredProviderTemplate,
  DiscoveryTab,
} from './ApiDiscoveryModal';
import { AppleSwitch } from './AppleSwitch';
import { ChibiCharacterSvg } from './ChibiCharacterSvg';
import { FrostSkatersOverlay } from './FrostSkatersOverlay';
import { JsonRenameModal } from './JsonRenameModal';

type SettingsSubTab = 'settings' | 'memory' | 'customize';

interface SettingsTabProps {
  settings: AppSettings;
  activeConversation: Conversation | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSelectProfile: (profileId: string) => void;
  onSaveProfile: (profile: ApiProfile) => void;
  onDeleteProfile: (profileId: string) => void;
  onUpdateChatMemory: (convId: string, memory: string) => void;
  onOpenModels: () => void;
  onScanModels: () => void;
  isScanningModels: boolean;
  scanError: string;
  onOpenAndroidModal: () => void;
  conversations: Conversation[];
  onClearAllChats: () => void;
  onRestoreFullBackup: (
    backup: ParsedBackupSummary,
    mode: 'merge' | 'replace'
  ) => Promise<{
    profileCount: number;
    chatCount: number;
    janitorCount: number;
    builderCount: number;
    hasGithubToken: boolean;
  }>;
  onOpenChibiSetup?: () => void;
  onLaunchLockScreen?: () => void;
}

const SAMPLE_PREVIEW_CODE = `async function verifyWebhook(payload: Record<string, unknown>) {
  const id = payload?.data?.customer?.id ?? null;
  return { ok: Boolean(id), customerId: id };
}`;

const THINKING_LEVELS: Array<{ id: ThinkingEffort; label: string; hint: string }> = [
  { id: 'minimal', label: 'Minimal', hint: 'Fastest, minimal or no reasoning tokens' },
  { id: 'low', label: 'Low', hint: 'Quick lightweight reasoning' },
  { id: 'normal', label: 'Normal', hint: 'Balanced reasoning & latency' },
  { id: 'high', label: 'High', hint: 'Maximum deep reasoning effort' },
];

const ACCENT_OPTIONS: Array<{ id: AccentColorId; label: string; swatch: string }> = [
  { id: 'emerald', label: 'Emerald', swatch: '#0F764A' },
  { id: 'blue', label: 'Apple Blue', swatch: '#007AFF' },
  { id: 'indigo', label: 'Indigo', swatch: '#5856D6' },
  { id: 'violet', label: 'Violet', swatch: '#7C3AED' },
  { id: 'cyberpunk', label: 'Cyberpunk', swatch: 'linear-gradient(135deg, #06B6D4 0%, #EC4899 100%)' },
  {
    id: 'doom',
    label: 'Dr. Doom',
    swatch: 'linear-gradient(135deg, #16A34A 0%, #64748B 55%, #090D0B 100%)',
  },
  { id: 'aurora', label: 'Aurora', swatch: '#0284C7' },
  { id: 'rose', label: 'Rose', swatch: '#E11D48' },
  { id: 'sunset', label: 'Sunset', swatch: '#EA580C' },
  { id: 'amber', label: 'Amber', swatch: '#D97706' },
  { id: 'graphite', label: 'Graphite', swatch: '#1E293B' },
];

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
  activeConversation,
  onUpdateSettings,
  onSelectProfile,
  onSaveProfile,
  onDeleteProfile,
  onUpdateChatMemory,
  onOpenModels,
  onScanModels,
  isScanningModels,
  scanError,
  onOpenAndroidModal,
  conversations,
  onClearAllChats,
  onRestoreFullBackup,
  onOpenChibiSetup,
  onLaunchLockScreen,
}) => {
  const [subTab, setSubTab] = useState<SettingsSubTab>('settings');
  const [editingProfile, setEditingProfile] = useState<ApiProfile | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [showGhToken, setShowGhToken] = useState(false);
  const [copiedGhToken, setCopiedGhToken] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [freeModelsOnly, setFreeModelsOnly] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [pasteNotice, setPasteNotice] = useState('');
  const [copiedEditorKey, setCopiedEditorKey] = useState(false);
  const [copiedProfileKeyId, setCopiedProfileKeyId] = useState<string | null>(null);
  const [summarizingMemory, setSummarizingMemory] = useState(false);

  const [pendingBackup, setPendingBackup] = useState<ParsedBackupSummary | null>(null);
  const [backupError, setBackupError] = useState('');
  const [backupStatus, setBackupStatus] = useState('');
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [isSavingBackup, setIsSavingBackup] = useState(false);
  const [lastSavedBackup, setLastSavedBackup] = useState<SavedBackupResult | null>(null);
  const [copiedBackupJson, setCopiedBackupJson] = useState(false);
  const [pasteRestoreOpen, setPasteRestoreOpen] = useState(false);
  const [pasteRestoreText, setPasteRestoreText] = useState('');
  const [customBackupName, setCustomBackupName] = useState(() =>
    stripJsonExtension(getDefaultFullBackupJsonName())
  );
  const [jsonExportMode, setJsonExportMode] = useState<'full' | 'chats' | null>(null);
  const backupFileRef = React.useRef<HTMLInputElement>(null);

  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetSystem, setNewPresetSystem] = useState('');
  const [showNewPreset, setShowNewPreset] = useState(false);

  const [discoveryOpen, setDiscoveryOpen] = useState(false);
  const [discoveryTab, setDiscoveryTab] = useState<DiscoveryTab>('directory');
  const [testingEditing, setTestingEditing] = useState(false);
  const [editingTestResult, setEditingTestResult] = useState<ApiTestResult | null>(null);
  const [testingProfileId, setTestingProfileId] = useState<string | null>(null);
  const [profileTestResults, setProfileTestResults] = useState<Record<string, ApiTestResult>>({});

  const { isInstallable, isInstalled, install } = usePWAInstall();

  const handleTestEditingProfile = async () => {
    if (!editingProfile) return;
    setTestingEditing(true);
    setEditingTestResult(null);
    try {
      const result = await testApiEndpoint({
        baseUrl: editingProfile.baseUrl,
        apiFormat: editingProfile.apiFormat,
        apiKey: editingProfile.apiKey,
        model: editingProfile.model,
      });
      setEditingTestResult(result);
    } finally {
      setTestingEditing(false);
    }
  };

  const handleTestSavedProfile = async (profile: ApiProfile) => {
    setTestingProfileId(profile.id);
    try {
      const result = await testApiEndpoint({
        baseUrl: profile.baseUrl,
        apiFormat: profile.apiFormat,
        apiKey: profile.apiKey,
        model: profile.model,
      });
      setProfileTestResults((prev) => ({ ...prev, [profile.id]: result }));
    } finally {
      setTestingProfileId((prev) => (prev === profile.id ? null : prev));
    }
  };

  const handlePickDiscoveredProvider = (tpl: DiscoveredProviderTemplate) => {
    setEditingTestResult(null);
    setEditingProfile({
      id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: tpl.name,
      apiKey: '',
      baseUrl: tpl.baseUrl,
      apiFormat: tpl.apiFormat,
      model: tpl.defaultModel,
      updatedAt: Date.now(),
    });
  };

  const handlePasteToProfile = async (field: 'apiKey' | 'baseUrl') => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim() && editingProfile) {
        setEditingProfile({ ...editingProfile, [field]: text.trim() });
        setPasteNotice(field === 'apiKey' ? 'API key pasted.' : 'Base URL pasted.');
        setTimeout(() => setPasteNotice(''), 1800);
      }
    } catch {
      setPasteNotice('Clipboard permission denied—tap field and paste manually.');
      setTimeout(() => setPasteNotice(''), 2200);
    }
  };

  const handleCopyText = async (text: string, label: string, profileId?: string) => {
    if (!text.trim()) return;
    const ok = await copyTextToClipboard(text.trim());
    if (ok) {
      if (profileId) {
        setCopiedProfileKeyId(profileId);
        setTimeout(() => setCopiedProfileKeyId((p) => (p === profileId ? null : p)), 1800);
      } else {
        setCopiedEditorKey(true);
        setTimeout(() => setCopiedEditorKey(false), 1800);
      }
      setPasteNotice(`${label} copied.`);
      setTimeout(() => setPasteNotice(''), 1800);
    } else {
      setShowKey(true);
      setPasteNotice('Tap the eye icon to view and select the key manually.');
      setTimeout(() => setPasteNotice(''), 2400);
    }
  };

  const startNewProfile = () => {
    setEditingTestResult(null);
    setEditingProfile({
      id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Profile ${settings.profiles.length + 1}`,
      apiKey: '',
      baseUrl: settings.baseUrl || 'https://api.openai.com/v1',
      apiFormat: settings.apiFormat || 'openai',
      model: settings.model || 'gpt-4.1',
      updatedAt: Date.now(),
    });
  };

  const applyPresetToEditing = (presetId: string) => {
    if (!editingProfile) return;
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setEditingTestResult(null);
    setEditingProfile({
      ...editingProfile,
      baseUrl: preset.baseUrl,
      apiFormat: preset.apiFormat,
      model: preset.defaultModel,
    });
  };

  const handleSaveEditingProfile = () => {
    if (!editingProfile) return;
    const cleaned: ApiProfile = {
      ...editingProfile,
      name: editingProfile.name.trim() || extractDomain(editingProfile.baseUrl) || 'API Profile',
      updatedAt: Date.now(),
    };
    onSaveProfile(cleaned);
    setEditingProfile(null);
    setEditingTestResult(null);
  };

  const handleSummarizeChatMemory = async () => {
    if (!activeConversation) return;
    setSummarizingMemory(true);
    try {
      const summary = await generateChatMemorySummary(activeConversation, settings);
      onUpdateChatMemory(activeConversation.id, summary);
    } finally {
      setSummarizingMemory(false);
    }
  };

  const handleAddPromptPreset = () => {
    if (!newPresetName.trim() || !newPresetSystem.trim()) return;
    const created: PromptPreset = {
      id: `preset-${Date.now()}`,
      name: newPresetName.trim(),
      systemPrompt: newPresetSystem.trim(),
    };
    onUpdateSettings({
      promptPresets: [...settings.promptPresets, created],
      systemPrompt: created.systemPrompt,
    });
    setNewPresetName('');
    setNewPresetSystem('');
    setShowNewPreset(false);
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupError('');
    setBackupStatus('');
    try {
      const text = await file.text();
      const parsed = parseFullBackupJson(text);
      setPendingBackup(parsed);
    } catch (err) {
      setPendingBackup(null);
      setBackupError(err instanceof Error ? err.message : 'Invalid backup JSON file.');
    }
  };

  const handleConfirmRestore = async (mode: 'merge' | 'replace') => {
    if (!pendingBackup || isRestoringBackup) return;
    setIsRestoringBackup(true);
    setBackupError('');
    try {
      const res = await onRestoreFullBackup(pendingBackup, mode);
      setPendingBackup(null);
      setBackupStatus(
        `Restored ${res.profileCount} API profiles, ${res.chatCount} chats, ${res.janitorCount} bots, and ${res.builderCount} builder apps${
          res.hasGithubToken ? ' + GitHub token' : ''
        }.`
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to restore backup.');
    } finally {
      setIsRestoringBackup(false);
    }
  };

  const handleCopyGithubToken = async () => {
    const tok = (settings.githubToken || '').trim();
    if (!tok) return;
    const ok = await copyTextToClipboard(tok);
    if (ok) {
      setCopiedGhToken(true);
      setTimeout(() => setCopiedGhToken(false), 1800);
      setPasteNotice('GitHub token copied.');
      setTimeout(() => setPasteNotice(''), 1800);
    } else {
      setShowGhToken(true);
      setPasteNotice('Clipboard blocked — tap the eye icon to view & copy manually.');
      setTimeout(() => setPasteNotice(''), 2400);
    }
  };

  const handlePasteGithubToken = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        onUpdateSettings({ githubToken: text.trim() });
        setPasteNotice('GitHub token pasted.');
        setTimeout(() => setPasteNotice(''), 1800);
      }
    } catch {
      setPasteNotice('Clipboard permission denied — tap field and paste manually.');
      setTimeout(() => setPasteNotice(''), 2200);
    }
  };

  const normalizedScanned = useMemo(
    () =>
      settings.scannedModels.map(normalizeModelOption).sort((a, b) => {
        const aFree = isModelFree(a);
        const bFree = isModelFree(b);
        if (aFree !== bFree) return aFree ? -1 : 1;
        return 0;
      }),
    [settings.scannedModels]
  );

  const freeScannedCount = useMemo(
    () => normalizedScanned.reduce((acc, m) => acc + (isModelFree(m) ? 1 : 0), 0),
    [normalizedScanned]
  );

  const filteredScanned = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return normalizedScanned.filter((m) => {
      if (freeModelsOnly && !isModelFree(m)) return false;
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        (m.bestFor || '').toLowerCase().includes(q) ||
        (m.capabilitySummary || '').toLowerCase().includes(q)
      );
    });
  }, [normalizedScanned, freeModelsOnly, modelSearch]);

  const activeThemeObj = SYNTAX_THEMES[settings.syntaxTheme] || SYNTAX_THEMES.oneDark;
  const activeEffortMeta =
    THINKING_LEVELS.find((l) => l.id === settings.thinkingEffort) || THINKING_LEVELS[2];

  const botCount = useMemo(() => loadJanitorDrafts().length, [subTab, backupStatus]);
  const builderCount = useMemo(() => loadBuilderProjects().length, [subTab, backupStatus]);

  const renderFullBackupCard = () => (
    <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3.5 apple-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Full App Backup &amp; Restore
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
            Save all API profiles, chats, bots, builder apps, settings, memory &amp; GitHub token into one file—then upload it in any new APK to restore everything.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-mono">
        <div className="tactical-stat-tile rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/70 dark:border-white/[0.06] px-2.5 py-2">
          <div className="text-slate-500 dark:text-slate-400 text-[10px]">API Profiles</div>
          <div className="font-bold text-slate-900 dark:text-white tabular-nums">
            {settings.profiles.length}
          </div>
        </div>
        <div className="tactical-stat-tile rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/70 dark:border-white/[0.06] px-2.5 py-2">
          <div className="text-slate-500 dark:text-slate-400 text-[10px]">Chats</div>
          <div className="font-bold text-slate-900 dark:text-white tabular-nums">
            {conversations.length}
          </div>
        </div>
        <div className="tactical-stat-tile rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/70 dark:border-white/[0.06] px-2.5 py-2">
          <div className="text-slate-500 dark:text-slate-400 text-[10px]">Bots &amp; Apps</div>
          <div className="font-bold text-slate-900 dark:text-white tabular-nums">
            {botCount} · {builderCount}
          </div>
        </div>
        <div className="tactical-stat-tile rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/70 dark:border-white/[0.06] px-2.5 py-2">
          <div className="text-slate-500 dark:text-slate-400 text-[10px]">GitHub Token</div>
          <div
            className={`font-bold ${
              settings.githubToken?.trim()
                ? 'text-[var(--accent-text)]'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {settings.githubToken?.trim() ? 'Included' : 'Empty'}
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <label
            htmlFor="full-backup-filename-input"
            className="font-medium text-slate-600 dark:text-slate-300"
          >
            Backup filename
          </label>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const stamp = `${String(now.getHours()).padStart(2, '0')}${String(
                  now.getMinutes()
                ).padStart(2, '0')}`;
                const base = (customBackupName.trim() || stripJsonExtension(getDefaultFullBackupJsonName()))
                  .replace(/-\d{4}$/, '');
                setCustomBackupName(`${base}-${stamp}`);
              }}
              className="text-[10.5px] font-semibold text-[var(--accent-text)] hover:underline whitespace-nowrap"
            >
              + Time
            </button>
            <button
              type="button"
              onClick={() => setCustomBackupName(stripJsonExtension(getDefaultFullBackupJsonName()))}
              className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white whitespace-nowrap"
            >
              Reset
            </button>
          </div>
        </div>
        <div className="tactical-focus-line relative flex items-center rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/90 dark:border-white/[0.1] focus-within:border-[var(--accent-border)] overflow-hidden">
          <input
            id="full-backup-filename-input"
            type="text"
            value={customBackupName}
            onChange={(e) => setCustomBackupName(e.target.value)}
            placeholder={stripJsonExtension(getDefaultFullBackupJsonName())}
            className="flex-1 min-w-0 min-h-[42px] bg-transparent px-3 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          {customBackupName && (
            <button
              type="button"
              aria-label="Clear backup filename"
              onClick={() => setCustomBackupName('')}
              className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <span className="pr-3 text-[11px] font-mono font-semibold text-slate-400 dark:text-slate-500 shrink-0 select-none">
            .json
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
          Will save as:{' '}
          <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
            {sanitizeJsonFilename(customBackupName, getDefaultFullBackupJsonName())}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          disabled={isSavingBackup}
          data-spark="true"
          onClick={() => {
            const finalFilename = sanitizeJsonFilename(
              customBackupName,
              getDefaultFullBackupJsonName()
            );
            void (async () => {
              setIsSavingBackup(true);
              setBackupError('');
              setBackupStatus('');
              try {
                const res = await saveFullAppBackupWithFallbacks(
                  conversations,
                  settings,
                  finalFilename
                );
                if (res.status === 'cancelled') {
                  setIsSavingBackup(false);
                  return;
                }
                setLastSavedBackup(res);
                setBackupStatus(
                  `${res.filename} (${res.sizeLabel}) — ${res.locationHint} Keep this file private; it includes your API keys & tokens.`
                );
              } catch (err) {
                setBackupError(
                  err instanceof Error ? err.message : 'Could not build full backup JSON.'
                );
              } finally {
                setIsSavingBackup(false);
              }
            })();
          }}
          className="min-h-[44px] px-3.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
        >
          {isSavingBackup ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Download className="w-4 h-4 shrink-0" />}
          <span>Save Full Backup (.json)</span>
        </button>

        <button
          type="button"
          onClick={() => backupFileRef.current?.click()}
          className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/90 dark:border-white/[0.1] text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
        >
          <Upload className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
          <span>Restore from File</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPasteRestoreOpen((v) => !v);
            setBackupError('');
          }}
          className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/90 dark:border-white/[0.1] text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
        >
          <ClipboardPaste className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
          <span>Paste Backup JSON</span>
        </button>
      </div>

      {pasteRestoreOpen && (
        <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] p-3 space-y-2">
          <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
            Paste copied backup JSON text below if your device file picker cannot locate the file:
          </div>
          <textarea
            rows={4}
            value={pasteRestoreText}
            onChange={(e) => setPasteRestoreText(e.target.value)}
            placeholder='{"app":"ArevirVan Ai App","backupType":"full-backup",...}'
            className="w-full rounded-lg bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.08] p-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent-border)]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPasteRestoreOpen(false);
                setPasteRestoreText('');
              }}
              className="min-h-[34px] px-3 rounded-lg bg-slate-200 dark:bg-white/[0.08] text-xs text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!pasteRestoreText.trim()}
              onClick={() => {
                setBackupError('');
                try {
                  const parsed = parseFullBackupJson(pasteRestoreText.trim());
                  setPendingBackup(parsed);
                  setPasteRestoreOpen(false);
                  setPasteRestoreText('');
                } catch (err) {
                  setBackupError(err instanceof Error ? err.message : 'Invalid backup JSON text.');
                }
              }}
              className="min-h-[34px] px-3.5 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-xs font-semibold text-white"
            >
              Verify JSON
            </button>
          </div>
        </div>
      )}

      {backupError && (
        <div className="rounded-xl bg-rose-500/12 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          <span>{backupError}</span>
        </div>
      )}

      {backupStatus && (
        <div
          className={`rounded-xl border px-3 py-2.5 text-xs space-y-2.5 ${
            lastSavedBackup?.status === 'needs-share-or-copy'
              ? 'bg-amber-500/12 border-amber-500/35 text-amber-800 dark:text-amber-200'
              : 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {lastSavedBackup?.status === 'needs-share-or-copy' ? (
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{backupStatus}</span>
          </div>

          {lastSavedBackup && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <a
                href={lastSavedBackup.downloadUrl}
                download={lastSavedBackup.filename}
                className="min-h-[34px] px-3 rounded-lg bg-white/90 dark:bg-[#13181E] border border-slate-300/80 dark:border-white/[0.14] text-slate-900 dark:text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Save File Link</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    const shareOutcome = await shareBackupJsonFile(
                      lastSavedBackup.jsonText,
                      lastSavedBackup.filename
                    );
                    if (shareOutcome === 'unsupported') {
                      const ok = await copyTextToClipboard(lastSavedBackup.jsonText);
                      if (ok) {
                        setCopiedBackupJson(true);
                        setTimeout(() => setCopiedBackupJson(false), 2000);
                      }
                      setBackupStatus(
                        'Android Share Sheet unavailable here — backup JSON copied to clipboard instead.'
                      );
                    }
                  })();
                }}
                className="min-h-[34px] px-3 rounded-lg bg-[var(--accent-solid)] text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share / Save to Files</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    const ok = await copyTextToClipboard(lastSavedBackup.jsonText);
                    if (ok) {
                      setCopiedBackupJson(true);
                      setTimeout(() => setCopiedBackupJson(false), 2000);
                    }
                  })();
                }}
                className="min-h-[34px] px-3 rounded-lg bg-white/90 dark:bg-[#13181E] border border-slate-300/80 dark:border-white/[0.14] text-slate-900 dark:text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
              >
                {copiedBackupJson ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                )}
                <span>{copiedBackupJson ? 'Copied JSON' : 'Copy JSON'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {pendingBackup && (
        <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] p-3.5 space-y-3">
          <div className="space-y-1">
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              Ready to Restore Backup
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
              {pendingBackup.profileCount} API profiles · {pendingBackup.conversations.length} chats ·{' '}
              {pendingBackup.janitorDrafts.length} bots · {pendingBackup.builderProjects.length} apps
              {pendingBackup.hasGithubToken ? ' · GitHub token' : ''}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isRestoringBackup}
              onClick={() => void handleConfirmRestore('merge')}
              className="flex-1 min-h-[38px] px-3 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {isRestoringBackup ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>Restore &amp; Merge</span>
            </button>
            <button
              type="button"
              disabled={isRestoringBackup}
              onClick={() => void handleConfirmRestore('replace')}
              className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] text-xs font-semibold text-rose-600 dark:text-rose-300 disabled:opacity-50"
            >
              Replace All
            </button>
            <button
              type="button"
              disabled={isRestoringBackup}
              onClick={() => setPendingBackup(null)}
              className="min-h-[38px] px-3 rounded-xl bg-slate-200/80 dark:bg-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );

  const renderAppearanceCard = (scope: 'settings' | 'customize') => (
    <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-4 apple-card">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
            <Palette className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
              Layout &amp; Color Options
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {settings.themeMode === 'light'
                ? 'Apple Light Layout'
                : settings.accentColor === 'doom'
                ? 'Dr. Doom Armor Layout'
                : 'Dark Slate Layout'}{' '}
              · {ACCENT_OPTIONS.find((a) => a.id === settings.accentColor)?.label || 'Emerald'}
            </p>
          </div>
        </div>
        <AppleSwitch
          checked={settings.themeMode === 'light'}
          onChange={(checked) =>
            onUpdateSettings({ themeMode: checked ? 'light' : 'dark' })
          }
          ariaLabel="Toggle Apple Light Layout"
        />
      </div>

      {/* RASTER/27 Editorial White + Dynamic Tab Color Shift + Border Loading */}
      <div
        className={`rounded-xl border p-3 flex items-center justify-between gap-3 transition-colors ${
          settings.rasterWhiteMode
            ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
            : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200/80 dark:border-white/[0.08]'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white border border-slate-900/20 text-slate-900 flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-900 dark:text-white raster-brand">
                RASTER / White Editorial
              </span>
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#155DFC]" />
                <span className="w-2.5 h-2.5 rounded-xs bg-[#7C3AED]" />
                <span className="w-2.5 h-2.5 rounded-xs bg-[#059669]" />
                <span className="w-2.5 h-2.5 rounded-xs bg-[#FACC15]" />
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
              Crisp architectural white + 1px hairlines, animated border-loading sweep, and auto-shifting Blue · Purple · Emerald · Yellow colors per tab.
            </p>
          </div>
        </div>
        <AppleSwitch
          checked={Boolean(settings.rasterWhiteMode)}
          onChange={(checked) => onUpdateSettings({ rasterWhiteMode: checked })}
          ariaLabel="Toggle Raster White Editorial Mode"
        />
      </div>

      {/* Winter Frost & Pixel Ice Skaters on Search & Type Bars */}
      <div
        className={`rounded-xl border p-3 flex items-center justify-between gap-3 transition-colors ${
          settings.frostSkatersMode
            ? 'bg-sky-500/10 border-sky-400/45'
            : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200/80 dark:border-white/[0.08]'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-500 dark:text-sky-300 flex items-center justify-center shrink-0">
            <Snowflake className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              Winter Frost &amp; Ice Skaters
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
              Slowly freezes icy frost crystals onto search &amp; type bars while tiny pixel skaters glide and carve trails across them.
            </p>
          </div>
        </div>
        <AppleSwitch
          checked={Boolean(settings.frostSkatersMode)}
          onChange={(checked) => onUpdateSettings({ frostSkatersMode: checked })}
          ariaLabel="Toggle Winter Frost and Ice Skaters on search and type bars"
        />
      </div>

      {/* Tactical Protocol (Brushed Gunmetal + Crimson Motion) */}
      <div
        className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
          settings.tacticalMetalMode
            ? 'bg-red-500/10 border-red-500/45'
            : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200/80 dark:border-white/[0.08]'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-red-500/15 border border-red-500/40 text-red-500 dark:text-red-400 flex items-center justify-center shrink-0">
              <Fingerprint className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Tactical Protocol (Crimson Metal)
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                Brushed dark gunmetal chatbar, center-out crimson focus glow line, diamond send pulse ring, and 12px bubble glide-up.
              </p>
            </div>
          </div>
          <AppleSwitch
            checked={Boolean(settings.tacticalMetalMode)}
            onChange={(checked) =>
              onUpdateSettings(
                checked
                  ? { tacticalMetalMode: true, themeMode: 'dark', rasterWhiteMode: false }
                  : { tacticalMetalMode: false }
              )
            }
            ariaLabel="Toggle Tactical Protocol Crimson Metal UI"
          />
        </div>
        {onLaunchLockScreen && (
          <div className="flex items-center gap-2 pl-[42px]">
            <button
              type="button"
              onClick={onLaunchLockScreen}
              className="min-h-[34px] px-3 rounded-lg bg-red-600/90 hover:bg-red-500 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 transition-all active:scale-95 shadow-[0_0_16px_rgba(220,38,38,0.28)]"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Preview Biometric Lock Screen</span>
            </button>
          </div>
        )}
      </div>

      {/* Apple-style Segmented Layout Switch */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08]">
        {(
          [
            {
              id: 'dark',
              label: settings.accentColor === 'doom' ? 'Doom Armor' : 'Dark Slate',
              icon: Moon,
            },
            { id: 'light', label: 'Apple Light', icon: Sun },
          ] as Array<{ id: ThemeMode; label: string; icon: typeof Moon }>
        ).map((opt) => {
          const active = settings.themeMode === opt.id;
          const Icon = opt.icon;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onUpdateSettings({ themeMode: opt.id })}
              className={`relative min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors z-10 ${
                active
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {active && (
                <motion.span
                  layoutId={`theme-pill-${scope}`}
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-xl bg-white dark:bg-[#1F2937] shadow-sm border border-slate-200/70 dark:border-white/[0.08] -z-10"
                />
              )}
              <Icon className="w-3.5 h-3.5" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* Color Swatches */}
      <div>
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
          Theme &amp; Accent Color
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {ACCENT_OPTIONS.map((opt) => {
            const active = settings.accentColor === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateSettings({ accentColor: opt.id })}
                className={`min-h-[44px] px-1.5 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                  active
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-slate-900 dark:text-white'
                    : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200/80 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-white/[0.16]'
                }`}
              >
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center shadow-sm ring-2 ring-white/80 dark:ring-black/40"
                  style={{ background: opt.swatch }}
                >
                  {active && <Check className="w-3 h-3 text-white stroke-[3]" />}
                </span>
                <span className="text-[10px] font-semibold truncate max-w-full">
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );

  const chibiCfg = settings.chibi || DEFAULT_CHIBI_CONFIG;
  const buddyCfg = chibiCfg.buddy || DEFAULT_CHIBI_BUDDY_CONFIG;
  const anyChibiEnabled = chibiCfg.enabled || buddyCfg.enabled;

  const renderChibiCard = () => (
    <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3 apple-card">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-11 h-10 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0 overflow-hidden -space-x-2">
            <ChibiCharacterSvg
              characterId="mika"
              pose={chibiCfg.enabled ? 'smile' : 'sleep'}
              palette={chibiCfg.palette}
              size={28}
              customAvatarDataUrl={chibiCfg.customAvatarDataUrl}
            />
            <ChibiCharacterSvg
              characterId="yuki"
              pose={buddyCfg.enabled ? 'smile' : 'sleep'}
              palette={buddyCfg.palette || 'cyber'}
              facing="left"
              size={28}
              customAvatarDataUrl={buddyCfg.customAvatarDataUrl}
            />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
              Chibi Duo ({chibiCfg.name} &amp; {buddyCfg.name})
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {anyChibiEnabled
                ? 'Active across app · Tap either girl to talk, clash, or edit her info'
                : 'Hidden · Toggle back on to let both girls roam your screen'}
            </p>
          </div>
        </div>
        <AppleSwitch
          checked={anyChibiEnabled}
          onChange={(checked) =>
            onUpdateSettings({
              chibi: {
                ...chibiCfg,
                enabled: checked,
                buddy: { ...buddyCfg, enabled: checked },
              },
            })
          }
          ariaLabel="Toggle Chibi Companions"
        />
      </div>

      {onOpenChibiSetup && (
        <button
          type="button"
          onClick={onOpenChibiSetup}
          className="w-full min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0E11] hover:bg-slate-100 dark:hover:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] text-xs font-semibold text-[var(--accent-text)] flex items-center justify-between"
        >
          <span>Edit Each Girl&apos;s Name, Behavior, Memory &amp; Shared API</span>
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
      )}
    </section>
  );

  return (
    <div className="tactical-transparent-bg flex flex-col h-full bg-[#F5F6F8] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 overflow-y-auto transition-colors duration-200">
      {/* Top Segmented Tabs: Settings | Memory | Customize */}
      <div className="tactical-sticky-bar sticky top-0 z-20 px-4 pt-3 pb-3 pt-safe bg-white/88 dark:bg-[#0B0E11]/95 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/[0.06]">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <div className="tactical-seg-track flex items-center gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-[#13181E] border border-slate-200/80 dark:border-white/[0.08] w-full">
            {(
              [
                { id: 'settings', label: 'Settings' },
                { id: 'memory', label: 'Memory' },
                { id: 'customize', label: 'Customize' },
              ] as Array<{ id: SettingsSubTab; label: string }>
            ).map((tab) => {
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-spark="true"
                  onClick={() => setSubTab(tab.id)}
                  className={`relative flex-1 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap z-10 ${
                    active
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="settings-subtab-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="tactical-seg-pill absolute inset-0 rounded-xl bg-white dark:bg-[#1F2937] shadow-sm border border-slate-200/70 dark:border-white/[0.08] -z-10"
                    />
                  )}
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <input
        ref={backupFileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleSelectBackupFile(e)}
      />

      <div className="px-4 py-5 space-y-5 max-w-2xl w-full mx-auto pb-12">
        {pasteNotice && (
          <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3.5 py-2 text-xs font-medium text-[var(--accent-text)]">
            {pasteNotice}
          </div>
        )}

        {/* ==================== SUB-TAB 1: SETTINGS (SAVED API PROFILES) ==================== */}
        {subTab === 'settings' && (
          <>
            <button
              type="button"
              onClick={() => setSubTab('customize')}
              className="w-full rounded-2xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors apple-card"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                  <Palette className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    Theme ({ACCENT_OPTIONS.find((a) => a.id === settings.accentColor)?.label || 'Emerald'}) &amp; Chibi Duo
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Switch to Dr. Doom / Cyberpunk themes, personas, or companion settings
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>

            {/* Info Notice Box */}
            <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] px-4 py-3.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300 apple-card">
              Switch between saved API profiles anytime—even mid-chat if one API key runs out of quota. Your current conversation history and{' '}
              <button
                type="button"
                onClick={() => setSubTab('memory')}
                className="text-[var(--accent-text)] underline underline-offset-2 font-semibold"
              >
                Memory
              </button>{' '}
              stay preserved for the new API.
            </div>

            {editingProfile ? (
              /* Profile Editor Card */
              <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] p-4 space-y-4 apple-card">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {settings.profiles.some((p) => p.id === editingProfile.id)
                      ? 'Edit API Profile'
                      : 'New API Profile'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingProfile(null)}
                    className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1.5">
                    Profile Name
                  </label>
                  <input
                    type="text"
                    value={editingProfile.name}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, name: e.target.value })
                    }
                    placeholder="e.g. OpenAI Main, DeepSeek Backup"
                    className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                <div>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1.5">
                    Quick Provider Preset
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {PROVIDER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPresetToEditing(preset.id)}
                        className="min-h-[34px] px-3 rounded-full bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-800 dark:text-slate-200 whitespace-nowrap transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">API Key</label>
                    <div className="flex items-center gap-2">
                      {editingProfile.apiKey.trim() && (
                        <button
                          type="button"
                          onClick={() => void handleCopyText(editingProfile.apiKey, 'API key')}
                          className="min-h-[28px] px-2 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-medium text-[var(--accent-text)] flex items-center gap-1"
                        >
                          {copiedEditorKey ? (
                            <>
                              <Check className="w-3 h-3 text-[var(--accent-text)]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Key</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handlePasteToProfile('apiKey')}
                        className="min-h-[28px] px-2 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/80 dark:border-white/[0.08] text-[11px] text-slate-700 dark:text-slate-200 flex items-center gap-1"
                      >
                        <ClipboardPaste className="w-3 h-3" />
                        <span>Paste</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 min-h-[46px]">
                    <Lock className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={editingProfile.apiKey}
                      onChange={(e) =>
                        setEditingProfile({ ...editingProfile, apiKey: e.target.value })
                      }
                      placeholder="sk-..., AIza..."
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      className="flex-1 bg-transparent text-xs font-mono text-slate-900 dark:text-white focus:outline-none min-w-0 select-text"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      title={showKey ? 'Hide API key' : 'Show API key so you can select/copy it'}
                      aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      className="min-h-[36px] min-w-[36px] text-slate-400 hover:text-slate-800 dark:hover:text-white flex items-center justify-center shrink-0"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Base URL</label>
                    <button
                      type="button"
                      onClick={() => handlePasteToProfile('baseUrl')}
                      className="text-xs font-medium text-[var(--accent-text)]"
                    >
                      Paste URL
                    </button>
                  </div>
                  <input
                    type="url"
                    value={editingProfile.baseUrl}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, baseUrl: e.target.value })
                    }
                    placeholder="https://api.openai.com/v1"
                    className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                <div>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1.5">
                    Protocol Format
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08]">
                    {(
                      [
                        { id: 'openai', label: 'OpenAI Compat' },
                        { id: 'gemini-native', label: 'Gemini Native' },
                        { id: 'anthropic', label: 'Anthropic' },
                      ] as Array<{ id: ApiFormat; label: string }>
                    ).map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() =>
                          setEditingProfile({ ...editingProfile, apiFormat: fmt.id })
                        }
                        className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                          editingProfile.apiFormat === fmt.id
                            ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1.5">
                    Model ID
                  </label>
                  <input
                    type="text"
                    value={editingProfile.model}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, model: e.target.value })
                    }
                    placeholder="gpt-4.1, gemini-2.5-pro, deepseek-r1"
                    className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                {editingTestResult && (
                  <div
                    className={`rounded-xl px-3 py-2 text-xs border ${
                      editingTestResult.status === 'working'
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                        : editingTestResult.status === 'needs-key'
                        ? 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {editingTestResult.summary}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleTestEditingProfile()}
                    disabled={testingEditing || !editingProfile.baseUrl.trim()}
                    className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-white/[0.08] border border-slate-200 dark:border-white/[0.1] text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {testingEditing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Activity className="w-4 h-4" />
                    )}
                    <span>{testingEditing ? 'Testing...' : 'Test API'}</span>
                  </button>
                  {settings.profiles.some((p) => p.id === editingProfile.id) && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteProfile(editingProfile.id);
                        setEditingProfile(null);
                      }}
                      className="min-h-[44px] px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-medium"
                    >
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveEditingProfile}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    Save &amp; Activate
                  </button>
                </div>
              </div>
            ) : (
              /* Saved Profiles List */
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Saved API Profiles ({settings.profiles.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDiscoveryTab('promos');
                        setDiscoveryOpen(true);
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-amber-500/35 text-amber-700 dark:text-amber-300 text-xs font-semibold flex items-center gap-1.5 apple-card"
                    >
                      <Ticket className="w-3.5 h-3.5" />
                      <span>Promo Codes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscoveryTab('directory');
                        setDiscoveryOpen(true);
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.1] text-[var(--accent-text)] text-xs font-semibold flex items-center gap-1.5 apple-card"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Find Free APIs</span>
                    </button>
                    <button
                      type="button"
                      onClick={startNewProfile}
                      className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Profile</span>
                    </button>
                  </div>
                </div>

                {settings.profiles.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-6 text-center apple-card">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-200 mb-1">
                      No API profiles saved yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                      Add your own API key or search free global &amp; Chinese trial APIs to get started.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDiscoveryTab('promos');
                          setDiscoveryOpen(true);
                        }}
                        className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-amber-500/35 text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5"
                      >
                        <Ticket className="w-4 h-4" />
                        <span>Promo Codes</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDiscoveryTab('directory');
                          setDiscoveryOpen(true);
                        }}
                        className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200 dark:border-white/[0.1] text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1.5"
                      >
                        <Compass className="w-4 h-4" />
                        <span>Find Free &amp; Trial APIs</span>
                      </button>
                      <button
                        type="button"
                        onClick={startNewProfile}
                        className="min-h-[42px] px-5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white"
                      >
                        Create API Profile
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden apple-card">
                    {settings.profiles.map((profile) => {
                      const isActive = profile.id === settings.activeProfileId;
                      const testRes = profileTestResults[profile.id];
                      const isTestingThis = testingProfileId === profile.id;
                      return (
                        <div key={profile.id} className={isActive ? 'bg-[var(--accent-soft)]' : ''}>
                          <div
                            onClick={() => onSelectProfile(profile.id)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectProfile(profile.id);
                              }
                            }}
                            className="px-4 py-3.5 flex items-center justify-between gap-2 cursor-pointer transition-colors hover:bg-slate-50/80 dark:hover:bg-white/[0.03]"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-3 flex items-center justify-center shrink-0">
                                {isActive && (
                                  <span className="w-2 h-2 rounded-full bg-[var(--accent-solid)]" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-[15px] font-semibold text-slate-900 dark:text-white truncate">
                                  {profile.name}
                                </div>
                                <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {getShortModelName(profile.model)} · {extractDomain(profile.baseUrl)}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {profile.apiKey.trim() && (
                                <button
                                  type="button"
                                  title="Copy API key"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleCopyText(profile.apiKey, `${profile.name} key`, profile.id);
                                  }}
                                  className="min-h-[36px] px-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08] flex items-center gap-1"
                                >
                                  {copiedProfileKeyId === profile.id ? (
                                    <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleTestSavedProfile(profile);
                                }}
                                disabled={isTestingThis}
                                className="min-h-[36px] px-2.5 rounded-xl text-xs font-semibold text-[var(--accent-text)] hover:bg-slate-200/60 dark:hover:bg-white/[0.08] flex items-center gap-1 disabled:opacity-50"
                              >
                                {isTestingThis ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Activity className="w-3.5 h-3.5" />
                                )}
                                <span>{isTestingThis ? '...' : 'Test'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingTestResult(null);
                                  setEditingProfile({ ...profile });
                                }}
                                className="min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08]"
                              >
                                Edit
                              </button>
                            </div>
                          </div>

                          {testRes && (
                            <div
                              className={`mx-4 mb-3 rounded-xl px-3 py-1.5 text-[11px] border ${
                                testRes.status === 'working'
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                                  : testRes.status === 'needs-key'
                                  ? 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300'
                                  : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {testRes.summary}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Active Model Scanner & Selector */}
                <section className="pt-2">
                  <div className="flex items-center justify-between mb-2 gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate min-w-0">
                      Active Model ({getShortModelName(settings.model)})
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={onScanModels}
                        disabled={isScanningModels}
                        className="text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1 min-h-[34px] disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isScanningModels ? 'animate-spin' : ''}`}
                        />
                        <span>{isScanningModels ? 'Scanning...' : 'Scan Models'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenModels}
                        className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-0.5 min-h-[34px]"
                      >
                        <span>All models</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {scanError && (
                    <div className="mb-3 rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                      {scanError}
                    </div>
                  )}

                  {settings.scannedModels.length > 0 && (
                    <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] overflow-hidden apple-card">
                      <div className="px-3.5 py-2.5 border-b border-slate-200/80 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-white/[0.02]">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-[var(--accent-text)]">
                            {settings.scannedModels.length} models scanned
                          </span>
                          {freeScannedCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setFreeModelsOnly((v) => !v)}
                              className={`min-h-[28px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                                freeModelsOnly
                                  ? 'bg-[var(--accent-solid)] border-[var(--accent-border)] text-white'
                                  : 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)] hover:opacity-85'
                              }`}
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>Free Only ({freeScannedCount})</span>
                            </button>
                          )}
                        </div>
                        {settings.scannedModels.length > 5 && (
                          <div className="frost-input-shell flex items-center gap-1.5 rounded-lg bg-white dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-2.5 h-8 w-36 sm:w-44">
                            <FrostSkatersOverlay compact />
                            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                            <input
                              type="text"
                              value={modelSearch}
                              onChange={(e) => setModelSearch(e.target.value)}
                              placeholder="Filter..."
                              className="w-full bg-transparent text-xs font-mono text-slate-900 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                      <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.06]">
                        {filteredScanned.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                            No scanned models matched your filter.
                          </div>
                        ) : (
                          filteredScanned.map((m, idx) => {
                            const active = m.id === settings.model;
                            const mFree = isModelFree(m);
                            const prevFree = idx > 0 ? isModelFree(filteredScanned[idx - 1]) : mFree;
                            const showFreeHeader = idx === 0 && mFree && freeScannedCount < normalizedScanned.length;
                            const showPaidHeader = idx > 0 && !mFree && prevFree;
                            const caps = (m.capabilities || []).filter(
                              (c): c is Exclude<ModelCapabilityId, 'fast'> => c !== 'fast'
                            );
                            const display = formatModelDisplay(m.id, m.isFree);
                            return (
                              <React.Fragment key={m.id}>
                                {showFreeHeader && (
                                  <div className="px-3.5 py-1.5 bg-[var(--accent-soft)] text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-text)] flex items-center gap-1.5">
                                    <Sparkles className="w-3 h-3" />
                                    <span>Free Models ({freeScannedCount})</span>
                                  </div>
                                )}
                                {showPaidHeader && (
                                  <div className="px-3.5 py-1.5 bg-slate-50 dark:bg-white/[0.03] text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Other / Paid Models
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onUpdateSettings({ model: m.id })}
                                  className={`w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04] ${
                                    active ? 'bg-[var(--accent-soft)]' : ''
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                                          {display.shortName}
                                        </span>
                                        {(mFree || display.isFree) && (
                                          <span className="px-1.5 py-0.5 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[9px] font-bold uppercase text-[var(--accent-text)] shrink-0">
                                            free
                                          </span>
                                        )}
                                      </div>
                                      {m.contextLabel && (
                                        <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                                          {m.contextLabel}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                      {display.namespace ? (
                                        <>
                                          <span className="text-slate-500">{display.namespace}</span>
                                          <span className="text-slate-400 dark:text-slate-600"> · </span>
                                        </>
                                      ) : null}
                                      {m.bestFor || m.description}
                                    </div>
                                    {caps.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1">
                                        {caps.map((capId) => (
                                          <span
                                            key={capId}
                                            className={`inline-flex items-center gap-1 text-[10px] font-medium ${
                                              capId === 'vision'
                                                ? 'text-[var(--accent-text)]'
                                                : capId === 'image-gen'
                                                ? 'text-amber-600 dark:text-amber-300'
                                                : capId === 'reasoning'
                                                ? 'text-sky-600 dark:text-sky-300'
                                                : capId === 'roleplay'
                                                ? 'text-rose-600 dark:text-rose-300'
                                                : capId === 'coding'
                                                ? 'text-teal-600 dark:text-teal-300'
                                                : 'text-slate-600 dark:text-slate-300'
                                            }`}
                                          >
                                            {capId === 'vision' && <Eye className="w-3 h-3" />}
                                            {capId === 'image-gen' && <ImagePlus className="w-3 h-3" />}
                                            {capId === 'docs' && <FileSpreadsheet className="w-3 h-3" />}
                                            {capId === 'reasoning' && <Brain className="w-3 h-3" />}
                                            {capId === 'roleplay' && <MessageSquareHeart className="w-3 h-3" />}
                                            {capId === 'coding' && <Code2 className="w-3 h-3" />}
                                            <span>{MODEL_CAPABILITY_LABELS[capId].short}</span>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                  {active && <Check className="w-4 h-4 text-[var(--accent-text)] shrink-0" />}
                                </button>
                              </React.Fragment>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {renderFullBackupCard()}
              </>
            )}
          </>
        )}

        {/* ==================== SUB-TAB 2: MEMORY (PER-CHAT + GLOBAL) ==================== */}
        {subTab === 'memory' && (
          <div className="space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3 apple-card">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Brain className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                    This Chat&apos;s Memory
                  </h2>
                </div>
                {activeConversation && (
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    ~{estimateTokens(activeConversation.memory || '')} tokens
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Stored per conversation on your device. Even if your current API key runs out and you switch to another API profile mid-chat, this memory and the chat messages stay preserved for the next API.
              </p>

              {activeConversation ? (
                <>
                  <div className="text-xs font-semibold text-[var(--accent-text)] truncate">
                    Chat: {activeConversation.title}
                  </div>
                  <textarea
                    rows={6}
                    value={activeConversation.memory || ''}
                    onChange={(e) =>
                      onUpdateChatMemory(activeConversation.id, e.target.value)
                    }
                    placeholder="Key facts, JSON schemas, goals, and decisions from this chat..."
                    className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-[var(--accent-border)]"
                  />
                  <button
                    type="button"
                    onClick={handleSummarizeChatMemory}
                    disabled={summarizingMemory || activeConversation.messages.length === 0}
                    className="w-full min-h-[44px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${summarizingMemory ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {summarizingMemory
                        ? 'Summarizing Chat Memory...'
                        : 'Update Memory from Current Chat'}
                    </span>
                  </button>
                </>
              ) : (
                <p className="text-xs text-slate-500 py-2">
                  Start or select a chat first to edit its dedicated memory.
                </p>
              )}
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-2.5 apple-card">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Global User Memory
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  ~{estimateTokens(settings.globalMemory)} tokens
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Always included across every chat and API profile (e.g., your device specs, preferred coding language, response style).
              </p>
              <textarea
                rows={4}
                value={settings.globalMemory}
                onChange={(e) => onUpdateSettings({ globalMemory: e.target.value })}
                placeholder="e.g. I use a Xiaomi Poco X6 Pro (Android 15/16). Prefer TypeScript & concise Markdown..."
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-[var(--accent-border)]"
              />
            </div>
          </div>
        )}

        {/* ==================== SUB-TAB 3: CUSTOMIZE ==================== */}
        {subTab === 'customize' && (
          <div className="space-y-6">
            {renderAppearanceCard('customize')}
            {renderChibiCard()}

            {/* Prompt Library & Custom Personas */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Prompt Library &amp; Personas
                </h2>
                <button
                  type="button"
                  onClick={() => setShowNewPreset((s) => !s)}
                  className="text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Persona</span>
                </button>
              </div>

              {showNewPreset && (
                <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] p-3.5 space-y-2.5 apple-card">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="Persona name (e.g. JSON Auditor)"
                    className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                  />
                  <textarea
                    rows={3}
                    value={newPresetSystem}
                    onChange={(e) => setNewPresetSystem(e.target.value)}
                    placeholder="System instructions for this persona..."
                    className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] p-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                  />
                  <button
                    type="button"
                    onClick={handleAddPromptPreset}
                    className="w-full min-h-[40px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white transition-colors"
                  >
                    Save &amp; Apply Persona
                  </button>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {settings.promptPresets.map((preset) => {
                  const active = settings.systemPrompt === preset.systemPrompt;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ systemPrompt: preset.systemPrompt })
                      }
                      className={`min-h-[38px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[var(--accent-solid)] text-white shadow-sm'
                          : 'bg-white dark:bg-[#13181E] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] apple-card'
                      }`}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>

              <textarea
                rows={3}
                value={settings.systemPrompt}
                onChange={(e) => onUpdateSettings({ systemPrompt: e.target.value })}
                className="w-full rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent-border)] apple-card"
              />
            </section>

            {/* Thinking Effort & Visibility */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Thinking &amp; Reasoning</h2>

              <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 apple-card">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Thinking Effort Level
                  </span>
                  <span className="text-xs font-mono font-semibold text-[var(--accent-text)] capitalize">
                    {settings.thinkingEffort}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] mb-2">
                  {THINKING_LEVELS.map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => onUpdateSettings({ thinkingEffort: lvl.id })}
                      className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        settings.thinkingEffort === lvl.id
                          ? 'bg-[var(--accent-solid)] text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{activeEffortMeta.hint}</p>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] apple-card">
                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Show thinking by default
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Expand reasoning drawers automatically on new replies
                    </div>
                  </div>
                  <AppleSwitch
                    checked={settings.showThinkingByDefault && !settings.hideThinkingCompletely}
                    onChange={(checked) =>
                      onUpdateSettings({
                        showThinkingByDefault: checked,
                        hideThinkingCompletely: false,
                      })
                    }
                    ariaLabel="Show thinking by default"
                  />
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Hide thinking mode
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Hide all reasoning drawers and thinking traces in chat
                    </div>
                  </div>
                  <AppleSwitch
                    checked={settings.hideThinkingCompletely}
                    onChange={(checked) =>
                      onUpdateSettings({
                        hideThinkingCompletely: checked,
                      })
                    }
                    ariaLabel="Hide thinking mode"
                  />
                </div>
              </div>
            </section>

            {/* Large JSON & Context Window Settings */}
            <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-4 apple-card">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Large JSON Send Limit
                  </span>
                  <span className="text-xs font-mono font-semibold text-[var(--accent-text)] tabular-nums">
                    {(settings.maxJsonChars / 1000).toFixed(0)}K chars
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08]">
                  {[
                    { val: 60000, label: '60K (~2K lines)' },
                    { val: 250000, label: '250K (~8K lines)' },
                    { val: 500000, label: '500K (16K+ lines)' },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => onUpdateSettings({ maxJsonChars: opt.val })}
                      className={`min-h-[38px] px-2 rounded-lg text-[11px] font-medium transition-colors ${
                        settings.maxJsonChars === opt.val
                          ? 'bg-[var(--accent-solid)] text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Context Window Meter Target
                  </span>
                  <span className="text-xs font-mono font-semibold text-[var(--accent-text)] tabular-nums">
                    {settings.contextWindowTokens >= 1000000
                      ? '1M'
                      : `${settings.contextWindowTokens / 1000}K`}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08]">
                  {[
                    { val: 32000, label: '32K' },
                    { val: 128000, label: '128K' },
                    { val: 200000, label: '200K' },
                    { val: 1000000, label: '1M' },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => onUpdateSettings({ contextWindowTokens: opt.val })}
                      className={`min-h-[36px] rounded-lg text-xs font-mono transition-colors ${
                        settings.contextWindowTokens === opt.val
                          ? 'bg-white dark:bg-[#1F2937] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Syntax Theme */}
            <section>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                Code Highlighting Syntax Theme
              </h2>
              <div className="flex flex-wrap gap-2 mb-3">
                {(Object.keys(SYNTAX_THEMES) as SyntaxThemeId[]).map((themeId) => (
                  <button
                    key={themeId}
                    type="button"
                    onClick={() => onUpdateSettings({ syntaxTheme: themeId })}
                    className={`min-h-[38px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                      settings.syntaxTheme === themeId
                        ? 'bg-[var(--accent-solid)] text-white shadow-sm'
                        : 'bg-white dark:bg-[#13181E] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] apple-card'
                    }`}
                  >
                    {SYNTAX_THEMES[themeId].name}
                  </button>
                ))}
              </div>

              <div
                className="rounded-xl border p-3 overflow-x-auto text-xs font-mono"
                style={{
                  backgroundColor: activeThemeObj.bg,
                  borderColor: activeThemeObj.border,
                }}
              >
                <Highlight
                  theme={activeThemeObj.theme}
                  code={SAMPLE_PREVIEW_CODE}
                  language="typescript"
                >
                  {({ className, style, tokens, getLineProps, getTokenProps }) => (
                    <pre
                      className={`${className} m-0 bg-transparent! p-0!`}
                      style={{ ...style, backgroundColor: 'transparent' }}
                    >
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
            </section>

            {/* Network & Link toggles */}
            <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] apple-card">
              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Read links &amp; pictures in messages
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Fetch webpage content &amp; photos automatically for URLs you paste
                  </div>
                </div>
                <AppleSwitch
                  checked={settings.autoInspectLinks}
                  onChange={(checked) => onUpdateSettings({ autoInspectLinks: checked })}
                  ariaLabel="Read links and pictures in messages"
                />
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Use built-in CORS relay
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Routes HTTPS requests through app server to prevent browser blocks
                  </div>
                </div>
                <AppleSwitch
                  checked={settings.useCorsProxy}
                  onChange={(checked) => onUpdateSettings({ useCorsProxy: checked })}
                  ariaLabel="Use built-in CORS relay"
                />
              </div>

              <div className="px-4 py-3 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0B0E11]/60">
                <strong className="font-semibold text-slate-700 dark:text-slate-300">Privacy note:</strong>{' '}
                Your API keys, GitHub token, and chats stay stored locally on this device. When enabled, Web Search queries DuckDuckGo and pasted Link previews read pages via <span className="font-mono">r.jina.ai</span>.
              </div>
            </section>

            {/* GitHub Token for App Builder Push */}
            <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3 apple-card">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                    <Github className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      GitHub Push Token (Builder &amp; APK Studio)
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      Saved locally on device · Use <span className="font-mono">repo</span> &amp;{' '}
                      <span className="font-mono">workflow</span> scopes
                    </div>
                  </div>
                </div>
                <a
                  href="https://github.com/settings/tokens"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  <span>Get Token</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Token Value
                </span>
                <div className="flex items-center gap-1.5">
                  {(settings.githubToken || '').trim() && (
                    <button
                      type="button"
                      onClick={() => void handleCopyGithubToken()}
                      className="min-h-[28px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/80 dark:border-white/[0.08] text-[11px] font-medium text-[var(--accent-text)] flex items-center gap-1"
                    >
                      {copiedGhToken ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedGhToken ? 'Copied' : 'Copy Token'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handlePasteGithubToken()}
                    className="min-h-[28px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200/80 dark:border-white/[0.08] text-[11px] text-slate-700 dark:text-slate-200 flex items-center gap-1"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    <span>Paste</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 min-h-[44px]">
                <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type={showGhToken ? 'text' : 'password'}
                  value={settings.githubToken || ''}
                  onChange={(e) => onUpdateSettings({ githubToken: e.target.value })}
                  placeholder="ghp_... or github_pat_..."
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="flex-1 bg-transparent text-xs font-mono text-slate-900 dark:text-white focus:outline-none min-w-0 select-text"
                />
                <button
                  type="button"
                  onClick={() => setShowGhToken((s) => !s)}
                  aria-label={showGhToken ? 'Hide GitHub token' : 'Show GitHub token'}
                  className="min-h-[34px] min-w-[34px] text-slate-400 hover:text-slate-800 dark:hover:text-white flex items-center justify-center"
                >
                  {showGhToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </section>

            {/* Android 15-16 APK & Install */}
            <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3 apple-card">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      Android 15–16 &amp; APK Export
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      Poco X6 Pro / Xiaomi HyperOS install &amp; APK builder
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenAndroidModal}
                  className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#242D38] border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-900 dark:text-white shrink-0 whitespace-nowrap"
                >
                  Open Guide
                </button>
              </div>

              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="w-full min-h-[44px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Install App on Home Screen</span>
                </button>
              )}
            </section>

            {renderFullBackupCard()}

            {/* Chats Export & Clear */}
            <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden apple-card">
              <button
                type="button"
                data-spark="true"
                onClick={() => setJsonExportMode('chats')}
                disabled={conversations.length === 0}
                className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.03] disabled:opacity-40"
              >
                <span className="flex items-center gap-2.5">
                  <Download className="w-4 h-4 text-[var(--accent-text)]" />
                  <span>Export chats only (.json)</span>
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {conversations.length} chats
                </span>
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  <span className="flex items-center gap-2.5">
                    <Trash2 className="w-4 h-4" />
                    <span>Clear all chats</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-rose-400/70" />
                </button>
              ) : (
                <div className="px-4 py-3 flex items-center justify-between gap-3 bg-rose-500/10">
                  <span className="text-xs text-rose-800 dark:text-rose-200 font-medium">
                    Delete all {conversations.length} saved chats?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="min-h-[36px] px-3 rounded-lg bg-slate-200 dark:bg-white/[0.08] text-xs text-slate-800 dark:text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClearAllChats();
                        setConfirmClear(false);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white"
                    >
                      Delete all
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      <ApiDiscoveryModal
        open={discoveryOpen}
        initialTab={discoveryTab}
        onClose={() => setDiscoveryOpen(false)}
        onPickProvider={handlePickDiscoveredProvider}
      />

      <JsonRenameModal
        open={jsonExportMode !== null}
        title={jsonExportMode === 'full' ? 'Save Full Backup As' : 'Export All Chats As'}
        description={
          jsonExportMode === 'full'
            ? 'Rename your full app backup JSON before saving.'
            : 'Rename your chats export JSON before saving.'
        }
        defaultFilename={
          jsonExportMode === 'full'
            ? getDefaultFullBackupJsonName()
            : getDefaultAllChatsJsonName()
        }
        confirmLabel={jsonExportMode === 'full' ? 'Save Backup' : 'Export Chats'}
        onCancel={() => setJsonExportMode(null)}
        onConfirm={(finalFilename) => {
          const mode = jsonExportMode;
          setJsonExportMode(null);
          if (mode === 'chats') {
            exportAllConversationsAsJson(conversations, finalFilename);
            return;
          }
          if (mode === 'full') {
            void (async () => {
              setIsSavingBackup(true);
              setBackupError('');
              setBackupStatus('');
              try {
                const res = await saveFullAppBackupWithFallbacks(
                  conversations,
                  settings,
                  finalFilename
                );
                if (res.status === 'cancelled') {
                  setIsSavingBackup(false);
                  return;
                }
                setLastSavedBackup(res);
                setBackupStatus(
                  `${res.filename} (${res.sizeLabel}) — ${res.locationHint} Keep this file private; it includes your API keys & tokens.`
                );
              } catch (err) {
                setBackupError(
                  err instanceof Error ? err.message : 'Could not build full backup JSON.'
                );
              } finally {
                setIsSavingBackup(false);
              }
            })();
          }
        }}
      />
    </div>
  );
};
