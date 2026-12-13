import React, { useMemo, useState } from 'react';
import { Highlight } from 'prism-react-renderer';
import {
  Activity,
  Brain,
  Check,
  ChevronRight,
  ClipboardPaste,
  Code2,
  Compass,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ImagePlus,
  Loader2,
  Lock,
  MessageSquareHeart,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import {
  ApiFormat,
  ApiProfile,
  AppSettings,
  Conversation,
  ModelCapabilityId,
  PromptPreset,
  SyntaxThemeId,
  ThinkingEffort,
} from '../types/chat';
import { extractDomain, PROVIDER_PRESETS } from '../utils/storage';
import { SYNTAX_THEMES } from '../utils/syntaxThemes';
import {
  ApiTestResult,
  estimateTokens,
  formatModelDisplay,
  generateChatMemorySummary,
  getShortModelName,
  MODEL_CAPABILITY_LABELS,
  normalizeModelOption,
  testApiEndpoint,
} from '../utils/aiClient';
import { exportAllConversationsAsJson } from '../utils/exportUtils';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  ApiDiscoveryModal,
  DiscoveredProviderTemplate,
  DiscoveryTab,
} from './ApiDiscoveryModal';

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
}) => {
  const [subTab, setSubTab] = useState<SettingsSubTab>('settings');
  const [editingProfile, setEditingProfile] = useState<ApiProfile | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [pasteNotice, setPasteNotice] = useState('');
  const [summarizingMemory, setSummarizingMemory] = useState(false);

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
      setPasteNotice('Clipboard permission denied—paste manually.');
      setTimeout(() => setPasteNotice(''), 2200);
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

  const filteredScanned = useMemo(() => {
    const normalized = settings.scannedModels.map(normalizeModelOption);
    const q = modelSearch.trim().toLowerCase();
    if (!q) return normalized;
    return normalized.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        (m.bestFor || '').toLowerCase().includes(q) ||
        (m.capabilitySummary || '').toLowerCase().includes(q)
    );
  }, [settings.scannedModels, modelSearch]);

  const activeThemeObj = SYNTAX_THEMES[settings.syntaxTheme] || SYNTAX_THEMES.oneDark;
  const activeEffortMeta =
    THINKING_LEVELS.find((l) => l.id === settings.thinkingEffort) || THINKING_LEVELS[2];

  return (
    <div className="flex flex-col h-full bg-[#0B0E11] text-slate-100 overflow-y-auto">
      {/* Top Segmented Tabs matching screenshot: Settings | Memory | Customize */}
      <div className="sticky top-0 z-20 px-4 pt-3 pb-3 pt-safe bg-[#0B0E11]/95 backdrop-blur-md border-b border-white/[0.06]">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#13181E] border border-white/[0.08] w-full">
            {(
              [
                { id: 'settings', label: 'Settings' },
                { id: 'memory', label: 'Memory' },
                { id: 'customize', label: 'Customize' },
              ] as Array<{ id: SettingsSubTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`flex-1 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  subTab === tab.id
                    ? 'bg-[#1F2937] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="px-4 py-5 space-y-5 max-w-2xl w-full mx-auto pb-12">
        {pasteNotice && (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2 text-xs text-emerald-300">
            {pasteNotice}
          </div>
        )}

        {/* ==================== SUB-TAB 1: SETTINGS (SAVED API PROFILES) ==================== */}
        {subTab === 'settings' && (
          <>
            {/* Info Notice Box (matching screenshot top card) */}
            <div className="rounded-2xl bg-[#13181E] border border-white/[0.08] px-4 py-3.5 text-xs leading-relaxed text-slate-300">
              Switch between saved API profiles anytime—even mid-chat if one API key runs out of quota. Your current conversation history and{' '}
              <button
                type="button"
                onClick={() => setSubTab('memory')}
                className="text-emerald-400 underline underline-offset-2 font-medium"
              >
                Memory
              </button>{' '}
              stay preserved for the new API.
            </div>

            {editingProfile ? (
              /* Profile Editor Card */
              <div className="rounded-2xl bg-[#13181E] border border-white/[0.1] p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-white">
                    {settings.profiles.some((p) => p.id === editingProfile.id)
                      ? 'Edit API Profile'
                      : 'New API Profile'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingProfile(null)}
                    className="min-h-[36px] min-w-[36px] rounded-xl bg-white/[0.06] text-slate-300 hover:text-white flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-400 block mb-1.5">
                    Profile Name
                  </label>
                  <input
                    type="text"
                    value={editingProfile.name}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, name: e.target.value })
                    }
                    placeholder="e.g. OpenAI Main, DeepSeek Backup"
                    className="w-full min-h-[44px] rounded-xl bg-[#0B0E11] border border-white/[0.08] px-3.5 text-sm text-white focus:outline-none focus:border-emerald-500/40"
                  />
                </div>

                <div>
                  <span className="text-xs font-medium text-slate-400 block mb-1.5">
                    Quick Provider Preset
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {PROVIDER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPresetToEditing(preset.id)}
                        className="min-h-[34px] px-3 rounded-full bg-[#1A2129] hover:bg-[#232D38] border border-white/[0.08] text-xs text-slate-200 whitespace-nowrap"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-400 block mb-1.5">
                    API Key
                  </label>
                  <div className="flex items-center gap-1.5 rounded-xl bg-[#0B0E11] border border-white/[0.08] px-3 min-h-[46px]">
                    <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={editingProfile.apiKey}
                      onChange={(e) =>
                        setEditingProfile({ ...editingProfile, apiKey: e.target.value })
                      }
                      placeholder="sk-..., AIza..."
                      className="flex-1 bg-transparent text-xs font-mono text-white focus:outline-none min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="min-h-[36px] min-w-[36px] text-slate-400 hover:text-white flex items-center justify-center"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePasteToProfile('apiKey')}
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#1A2129] text-xs text-slate-200 flex items-center gap-1"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>Paste</span>
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-400">Base URL</label>
                    <button
                      type="button"
                      onClick={() => handlePasteToProfile('baseUrl')}
                      className="text-xs text-emerald-400"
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
                    className="w-full min-h-[44px] rounded-xl bg-[#0B0E11] border border-white/[0.08] px-3.5 text-xs font-mono text-white focus:outline-none focus:border-emerald-500/40"
                  />
                </div>

                <div>
                  <span className="text-xs font-medium text-slate-400 block mb-1.5">
                    Protocol Format
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0B0E11] border border-white/[0.08]">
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
                        className={`min-h-[36px] rounded-lg text-xs font-medium ${
                          editingProfile.apiFormat === fmt.id
                            ? 'bg-[#1F2937] text-white'
                            : 'text-slate-400'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-400 block mb-1.5">
                    Model ID
                  </label>
                  <input
                    type="text"
                    value={editingProfile.model}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, model: e.target.value })
                    }
                    placeholder="gpt-4.1, gemini-2.5-pro, deepseek-r1"
                    className="w-full min-h-[44px] rounded-xl bg-[#0B0E11] border border-white/[0.08] px-3.5 text-xs font-mono text-white focus:outline-none focus:border-emerald-500/40"
                  />
                </div>

                {editingTestResult && (
                  <div
                    className={`rounded-xl px-3 py-2 text-xs border ${
                      editingTestResult.status === 'working'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : editingTestResult.status === 'needs-key'
                        ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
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
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#0B0E11] hover:bg-white/[0.08] border border-white/[0.1] text-xs font-medium text-emerald-300 flex items-center gap-1.5 disabled:opacity-50"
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
                      className="min-h-[44px] px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-medium"
                    >
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveEditingProfile}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    Save &amp; Activate
                  </button>
                </div>
              </div>
            ) : (
              /* Saved Profiles List (Matches screenshot design!) */
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="text-xs font-medium text-slate-400">
                    Saved API Profiles ({settings.profiles.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDiscoveryTab('promos');
                        setDiscoveryOpen(true);
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-[#13181E] hover:bg-[#1A2129] border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-center gap-1.5"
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
                      className="min-h-[36px] px-3 rounded-xl bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.1] text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Find Free APIs</span>
                    </button>
                    <button
                      type="button"
                      onClick={startNewProfile}
                      className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Profile</span>
                    </button>
                  </div>
                </div>

                {settings.profiles.length === 0 ? (
                  <div className="rounded-2xl bg-[#13181E] border border-white/[0.08] p-6 text-center">
                    <p className="text-sm font-medium text-slate-200 mb-1">
                      No API profiles saved yet
                    </p>
                    <p className="text-xs text-slate-400 mb-4">
                      Add your own API key or search free global &amp; Chinese trial APIs to get started.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDiscoveryTab('promos');
                          setDiscoveryOpen(true);
                        }}
                        className="min-h-[42px] px-4 rounded-xl bg-[#1A2129] hover:bg-[#232D38] border border-amber-500/30 text-xs font-semibold text-amber-300 flex items-center gap-1.5"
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
                        className="min-h-[42px] px-4 rounded-xl bg-[#1A2129] hover:bg-[#232D38] border border-white/[0.1] text-xs font-semibold text-emerald-300 flex items-center gap-1.5"
                      >
                        <Compass className="w-4 h-4" />
                        <span>Find Free &amp; Trial APIs</span>
                      </button>
                      <button
                        type="button"
                        onClick={startNewProfile}
                        className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
                      >
                        Create API Profile
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#13181E] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden">
                    {settings.profiles.map((profile) => {
                      const isActive = profile.id === settings.activeProfileId;
                      const testRes = profileTestResults[profile.id];
                      const isTestingThis = testingProfileId === profile.id;
                      return (
                        <div key={profile.id} className={isActive ? 'bg-white/[0.04]' : ''}>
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
                            className="px-4 py-3.5 flex items-center justify-between gap-2 cursor-pointer transition-colors hover:bg-white/[0.03]"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-3 flex items-center justify-center shrink-0">
                                {isActive && (
                                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-[15px] font-semibold text-white truncate">
                                  {profile.name}
                                </div>
                                <div className="text-xs font-mono text-slate-400 truncate mt-0.5">
                                  {getShortModelName(profile.model)} · {extractDomain(profile.baseUrl)}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleTestSavedProfile(profile);
                                }}
                                disabled={isTestingThis}
                                className="min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-emerald-400 hover:text-emerald-300 hover:bg-white/[0.08] flex items-center gap-1 disabled:opacity-50"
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
                                className="min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.08]"
                              >
                                Edit
                              </button>
                            </div>
                          </div>

                          {testRes && (
                            <div
                              className={`mx-4 mb-3 rounded-xl px-3 py-1.5 text-[11px] border ${
                                testRes.status === 'working'
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                  : testRes.status === 'needs-key'
                                  ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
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
                    <span className="text-sm font-semibold text-white truncate min-w-0">
                      Active Model ({getShortModelName(settings.model)})
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={onScanModels}
                        disabled={isScanningModels}
                        className="text-xs font-medium text-emerald-400 hover:text-emerald-300 flex items-center gap-1 min-h-[34px] disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isScanningModels ? 'animate-spin' : ''}`}
                        />
                        <span>{isScanningModels ? 'Scanning...' : 'Scan Models'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenModels}
                        className="text-xs font-medium text-slate-300 hover:text-white flex items-center gap-0.5 min-h-[34px]"
                      >
                        <span>All models</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {scanError && (
                    <div className="mb-3 rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
                      {scanError}
                    </div>
                  )}

                  {settings.scannedModels.length > 0 && (
                    <div className="rounded-2xl bg-[#13181E] border border-white/[0.08] overflow-hidden">
                      <div className="px-3.5 py-2.5 border-b border-white/[0.06] flex items-center justify-between gap-2 bg-white/[0.02]">
                        <span className="text-xs font-medium text-emerald-400">
                          {settings.scannedModels.length} models scanned
                        </span>
                        {settings.scannedModels.length > 5 && (
                          <div className="flex items-center gap-1.5 rounded-lg bg-[#0B0E11] border border-white/[0.08] px-2.5 h-8 w-40">
                            <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <input
                              type="text"
                              value={modelSearch}
                              onChange={(e) => setModelSearch(e.target.value)}
                              placeholder="Filter..."
                              className="w-full bg-transparent text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                      <div className="max-h-60 overflow-y-auto divide-y divide-white/[0.06]">
                        {filteredScanned.map((m) => {
                          const active = m.id === settings.model;
                          const caps = (m.capabilities || []).filter(
                            (c): c is Exclude<ModelCapabilityId, 'fast'> => c !== 'fast'
                          );
                          const display = formatModelDisplay(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => onUpdateSettings({ model: m.id })}
                              className={`w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] ${
                                active ? 'bg-emerald-500/[0.08]' : ''
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-mono text-xs sm:text-sm font-semibold text-white truncate">
                                      {display.shortName}
                                    </span>
                                    {display.isFree && (
                                      <span className="text-[10px] font-semibold uppercase text-emerald-400 shrink-0">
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
                                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                  {display.namespace ? (
                                    <>
                                      <span className="text-slate-500">{display.namespace}</span>
                                      <span className="text-slate-600"> · </span>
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
                                            ? 'text-emerald-400'
                                            : capId === 'image-gen'
                                            ? 'text-amber-300'
                                            : capId === 'reasoning'
                                            ? 'text-sky-300'
                                            : capId === 'roleplay'
                                            ? 'text-rose-300'
                                            : capId === 'coding'
                                            ? 'text-teal-300'
                                            : 'text-slate-300'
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
                              {active && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )}

        {/* ==================== SUB-TAB 2: MEMORY (PER-CHAT + GLOBAL) ==================== */}
        {subTab === 'memory' && (
          <div className="space-y-5">
            <div className="rounded-2xl bg-[#13181E] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Brain className="w-4 h-4 text-emerald-400 shrink-0" />
                  <h2 className="font-display text-sm font-semibold text-white truncate">
                    This Chat&apos;s Memory
                  </h2>
                </div>
                {activeConversation && (
                  <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                    ~{estimateTokens(activeConversation.memory || '')} tokens
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">
                Stored per conversation on your device. Even if your current API key runs out and you switch to another API profile mid-chat, this memory and the chat messages stay preserved for the next API.
              </p>

              {activeConversation ? (
                <>
                  <div className="text-xs font-medium text-emerald-400 truncate">
                    Chat: {activeConversation.title}
                  </div>
                  <textarea
                    rows={6}
                    value={activeConversation.memory || ''}
                    onChange={(e) =>
                      onUpdateChatMemory(activeConversation.id, e.target.value)
                    }
                    placeholder="Key facts, JSON schemas, goals, and decisions from this chat..."
                    className="w-full rounded-xl bg-[#0B0E11] border border-white/[0.08] p-3 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/40"
                  />
                  <button
                    type="button"
                    onClick={handleSummarizeChatMemory}
                    disabled={summarizingMemory || activeConversation.messages.length === 0}
                    className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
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

            <div className="rounded-2xl bg-[#13181E] border border-white/[0.08] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-white">
                  Global User Memory
                </h2>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  ~{estimateTokens(settings.globalMemory)} tokens
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Always included across every chat and API profile (e.g., your device specs, preferred coding language, response style).
              </p>
              <textarea
                rows={4}
                value={settings.globalMemory}
                onChange={(e) => onUpdateSettings({ globalMemory: e.target.value })}
                placeholder="e.g. I use a Xiaomi Poco X6 Pro (Android 15/16). Prefer TypeScript & concise Markdown..."
                className="w-full rounded-xl bg-[#0B0E11] border border-white/[0.08] p-3 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/40"
              />
            </div>
          </div>
        )}

        {/* ==================== SUB-TAB 3: CUSTOMIZE ==================== */}
        {subTab === 'customize' && (
          <div className="space-y-6">
            {/* Prompt Library & Custom Personas */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">
                  Prompt Library & Personas
                </h2>
                <button
                  type="button"
                  onClick={() => setShowNewPreset((s) => !s)}
                  className="text-xs font-medium text-emerald-400 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Persona</span>
                </button>
              </div>

              {showNewPreset && (
                <div className="rounded-2xl bg-[#13181E] border border-white/[0.1] p-3.5 space-y-2.5">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="Persona name (e.g. JSON Auditor)"
                    className="w-full min-h-[42px] rounded-xl bg-[#0B0E11] border border-white/[0.08] px-3 text-xs text-white focus:outline-none"
                  />
                  <textarea
                    rows={3}
                    value={newPresetSystem}
                    onChange={(e) => setNewPresetSystem(e.target.value)}
                    placeholder="System instructions for this persona..."
                    className="w-full rounded-xl bg-[#0B0E11] border border-white/[0.08] p-3 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddPromptPreset}
                    className="w-full min-h-[40px] rounded-xl bg-emerald-600 text-xs font-semibold text-white"
                  >
                    Save & Apply Persona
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
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#13181E] text-slate-300 hover:bg-[#1A2129] border border-white/[0.08]'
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
                className="w-full rounded-2xl bg-[#13181E] border border-white/[0.08] p-3.5 text-xs leading-relaxed text-slate-100 focus:outline-none focus:border-emerald-500/40"
              />
            </section>

            {/* Thinking Effort & Visibility */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-white">Thinking & Reasoning</h2>

              <div className="rounded-2xl bg-[#13181E] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-slate-100">
                    Thinking Effort Level
                  </span>
                  <span className="text-xs font-mono text-emerald-400 capitalize">
                    {settings.thinkingEffort}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#0B0E11] border border-white/[0.08] mb-2">
                  {THINKING_LEVELS.map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => onUpdateSettings({ thinkingEffort: lvl.id })}
                      className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        settings.thinkingEffort === lvl.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-400">{activeEffortMeta.hint}</p>
              </div>

              <div className="rounded-2xl bg-[#13181E] border border-white/[0.08] divide-y divide-white/[0.06]">
                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-100">
                      Show thinking by default
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Expand reasoning drawers automatically on new replies
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.showThinkingByDefault}
                    onClick={() =>
                      onUpdateSettings({
                        showThinkingByDefault: !settings.showThinkingByDefault,
                        hideThinkingCompletely: false,
                      })
                    }
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                      settings.showThinkingByDefault && !settings.hideThinkingCompletely
                        ? 'bg-emerald-600'
                        : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
                        settings.showThinkingByDefault && !settings.hideThinkingCompletely
                          ? 'translate-x-5'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-100">
                      Hide thinking mode
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Hide all reasoning drawers and thinking traces in chat
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.hideThinkingCompletely}
                    onClick={() =>
                      onUpdateSettings({
                        hideThinkingCompletely: !settings.hideThinkingCompletely,
                      })
                    }
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                      settings.hideThinkingCompletely ? 'bg-emerald-600' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
                        settings.hideThinkingCompletely ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </section>

            {/* Large JSON & Context Window Settings */}
            <section className="rounded-2xl bg-[#13181E] border border-white/[0.08] p-4 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-slate-100">
                    Large JSON Send Limit
                  </span>
                  <span className="text-xs font-mono text-emerald-400 tabular-nums">
                    {(settings.maxJsonChars / 1000).toFixed(0)}K chars
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0B0E11] border border-white/[0.08]">
                  {[
                    { val: 60000, label: '60K (~2K lines)' },
                    { val: 250000, label: '250K (~8K lines)' },
                    { val: 500000, label: '500K (16K+ lines)' },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => onUpdateSettings({ maxJsonChars: opt.val })}
                      className={`min-h-[38px] px-2 rounded-lg text-[11px] font-medium ${
                        settings.maxJsonChars === opt.val
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-slate-100">
                    Context Window Meter Target
                  </span>
                  <span className="text-xs font-mono text-emerald-400 tabular-nums">
                    {settings.contextWindowTokens >= 1000000
                      ? '1M'
                      : `${settings.contextWindowTokens / 1000}K`}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#0B0E11] border border-white/[0.08]">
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
                      className={`min-h-[36px] rounded-lg text-xs font-mono ${
                        settings.contextWindowTokens === opt.val
                          ? 'bg-[#1F2937] text-white'
                          : 'text-slate-400'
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
              <h2 className="text-sm font-semibold text-white mb-2">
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
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#13181E] text-slate-300 hover:bg-[#1A2129] border border-white/[0.08]'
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
            <section className="rounded-2xl bg-[#13181E] border border-white/[0.08] divide-y divide-white/[0.06]">
              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-100">
                    Read links & pictures in messages
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Fetch webpage content & photos automatically for URLs you paste
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoInspectLinks}
                  onClick={() =>
                    onUpdateSettings({ autoInspectLinks: !settings.autoInspectLinks })
                  }
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                    settings.autoInspectLinks ? 'bg-emerald-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
                      settings.autoInspectLinks ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-100">
                    Use built-in CORS relay
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Routes HTTPS requests through app server to prevent browser blocks
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.useCorsProxy}
                  onClick={() =>
                    onUpdateSettings({ useCorsProxy: !settings.useCorsProxy })
                  }
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                    settings.useCorsProxy ? 'bg-emerald-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
                      settings.useCorsProxy ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </section>

            {/* Android 15-16 APK & Install */}
            <section className="rounded-2xl bg-[#13181E] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white">
                      Android 15–16 & APK Export
                    </div>
                    <div className="text-xs text-slate-400 truncate">
                      Poco X6 Pro / Xiaomi HyperOS install & APK builder
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenAndroidModal}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#1A2129] hover:bg-[#242D38] border border-white/[0.08] text-xs font-medium text-white shrink-0 whitespace-nowrap"
                >
                  Open Guide
                </button>
              </div>

              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Install App on Home Screen</span>
                </button>
              )}
            </section>

            {/* Backup & Clear */}
            <section className="rounded-2xl bg-[#13181E] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden">
              <button
                type="button"
                onClick={() => exportAllConversationsAsJson(conversations)}
                disabled={conversations.length === 0}
                className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm font-medium text-slate-200 hover:bg-white/[0.03] disabled:opacity-40"
              >
                <span className="flex items-center gap-2.5">
                  <Download className="w-4 h-4 text-emerald-400" />
                  <span>Export all chat history (.json)</span>
                </span>
                <span className="text-xs text-slate-400 tabular-nums">
                  {conversations.length} chats
                </span>
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="w-full min-h-[52px] px-4 flex items-center justify-between text-sm font-medium text-rose-400 hover:bg-rose-500/10"
                >
                  <span className="flex items-center gap-2.5">
                    <Trash2 className="w-4 h-4" />
                    <span>Clear all chats</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-rose-400/70" />
                </button>
              ) : (
                <div className="px-4 py-3 flex items-center justify-between gap-3 bg-rose-500/10">
                  <span className="text-xs text-rose-200 font-medium">
                    Delete all {conversations.length} saved chats?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="min-h-[36px] px-3 rounded-lg bg-white/[0.08] text-xs text-slate-200"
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
    </div>
  );
};
