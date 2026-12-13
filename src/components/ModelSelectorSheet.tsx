import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Eye,
  FileSpreadsheet,
  ImagePlus,
  Info,
  MessageSquareHeart,
  Plus,
  RefreshCw,
  Search,
  Settings,
  X,
  Zap,
} from 'lucide-react';
import {
  ApiProfile,
  ModelCapabilityId,
  ModelOption,
  ThinkingEffort,
} from '../types/chat';
import { extractDomain } from '../utils/storage';
import {
  formatModelDisplay,
  getShortModelName,
  MODEL_CAPABILITY_LABELS,
  normalizeModelOption,
} from '../utils/aiClient';

interface ModelSelectorSheetProps {
  open: boolean;
  onClose: () => void;
  activeModel: string;
  models: ModelOption[];
  scannedModels: ModelOption[];
  profiles: ApiProfile[];
  activeProfileId: string | null;
  onSelectProfile: (profileId: string) => void;
  maskedKey: string;
  hasApiKey: boolean;
  isScanning: boolean;
  scanError: string;
  thinkingEffort: ThinkingEffort;
  onChangeThinkingEffort: (effort: ThinkingEffort) => void;
  onScanModels: () => void;
  onSelectModel: (modelId: string) => void;
  onAddCustomModel: (modelId: string) => void;
  onOpenSettings: () => void;
}

type CapabilityFilter = 'all' | ModelCapabilityId;

const CAPABILITY_FILTERS: Array<{
  id: CapabilityFilter;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'all', label: 'All', icon: Info },
  { id: 'vision', label: 'See Pics', icon: Eye },
  { id: 'image-gen', label: 'Gen Pics', icon: ImagePlus },
  { id: 'docs', label: 'PDF & Excel', icon: FileSpreadsheet },
  { id: 'reasoning', label: 'Thinking', icon: Brain },
  { id: 'roleplay', label: 'Roleplay', icon: MessageSquareHeart },
  { id: 'coding', label: 'Code & JSON', icon: Code2 },
];

const THINKING_LEVELS: Array<{ id: ThinkingEffort; label: string }> = [
  { id: 'minimal', label: 'Minimal' },
  { id: 'low', label: 'Low' },
  { id: 'normal', label: 'Normal' },
  { id: 'high', label: 'High' },
];

function CapabilityIcon({ id, className }: { id: ModelCapabilityId; className?: string }) {
  switch (id) {
    case 'vision':
      return <Eye className={className} />;
    case 'image-gen':
      return <ImagePlus className={className} />;
    case 'docs':
      return <FileSpreadsheet className={className} />;
    case 'reasoning':
      return <Brain className={className} />;
    case 'coding':
      return <Code2 className={className} />;
    case 'roleplay':
      return <MessageSquareHeart className={className} />;
    case 'fast':
      return <Zap className={className} />;
  }
}

function getCapabilityTextColor(id: ModelCapabilityId): string {
  switch (id) {
    case 'vision':
      return 'text-emerald-400';
    case 'image-gen':
      return 'text-amber-300';
    case 'docs':
      return 'text-slate-300';
    case 'reasoning':
      return 'text-sky-300';
    case 'roleplay':
      return 'text-rose-300';
    case 'coding':
      return 'text-teal-300';
    case 'fast':
      return 'text-slate-400';
  }
}

export const ModelSelectorSheet: React.FC<ModelSelectorSheetProps> = ({
  open,
  onClose,
  activeModel,
  models,
  scannedModels,
  profiles,
  activeProfileId,
  onSelectProfile,
  maskedKey,
  hasApiKey,
  isScanning,
  scanError,
  thinkingEffort,
  onChangeThinkingEffort,
  onScanModels,
  onSelectModel,
  onAddCustomModel,
  onOpenSettings,
}) => {
  const [newModel, setNewModel] = useState('');
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<CapabilityFilter>('all');
  const [inspectedModelId, setInspectedModelId] = useState<string | null>(null);
  const [showActiveDetails, setShowActiveDetails] = useState(false);

  useEffect(() => {
    if (open && hasApiKey && scannedModels.length === 0 && !isScanning && !scanError) {
      onScanModels();
    }
  }, [open, hasApiKey, scannedModels.length, isScanning, scanError, onScanModels]);

  const normalizedAll = useMemo(() => {
    const map = new Map<string, ModelOption>();
    for (const m of scannedModels) {
      map.set(m.id, normalizeModelOption(m));
    }
    for (const m of models) {
      if (!map.has(m.id)) {
        map.set(m.id, normalizeModelOption(m));
      }
    }
    return Array.from(map.values());
  }, [scannedModels, models]);

  const filterCounts = useMemo(() => {
    const counts: Record<CapabilityFilter, number> = {
      all: normalizedAll.length,
      vision: 0,
      'image-gen': 0,
      docs: 0,
      reasoning: 0,
      coding: 0,
      roleplay: 0,
      fast: 0,
    };
    for (const m of normalizedAll) {
      for (const cap of m.capabilities || []) {
        counts[cap] = (counts[cap] || 0) + 1;
      }
    }
    return counts;
  }, [normalizedAll]);

  const combinedModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return normalizedAll.filter((m) => {
      if (activeFilter !== 'all') {
        if (!(m.capabilities || []).includes(activeFilter)) return false;
      }
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        (m.bestFor || '').toLowerCase().includes(q) ||
        (m.capabilitySummary || '').toLowerCase().includes(q)
      );
    });
  }, [normalizedAll, activeFilter, search]);

  const inspectedModel = useMemo(() => {
    const targetId = inspectedModelId || activeModel;
    const found = normalizedAll.find((m) => m.id === targetId);
    if (found) return found;
    return normalizeModelOption({
      id: targetId,
      label: targetId,
      description: 'Custom model',
    });
  }, [inspectedModelId, activeModel, normalizedAll]);

  const handleAdd = () => {
    const trimmed = newModel.trim();
    if (!trimmed) return;
    onAddCustomModel(trimmed);
    onSelectModel(trimmed);
    setNewModel('');
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#13181E] border border-white/[0.1] p-5 pb-safe max-h-[92dvh] flex flex-col"
          >
            <div className="w-10 h-1 rounded-full bg-slate-700 mx-auto mb-3 sm:hidden shrink-0" />

            <div className="flex items-center justify-between mb-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-2 text-sm font-medium text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
              >
                <X className="w-4 h-4" />
                <span>Close</span>
              </button>
              <h2 className="font-display text-base font-semibold text-white">
                API Profile & Model
              </h2>
              <button
                type="button"
                onClick={onScanModels}
                disabled={isScanning}
                className="min-h-[40px] px-3 rounded-xl bg-[#1A2129] hover:bg-[#232D38] border border-white/[0.08] text-xs font-medium text-emerald-400 flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                <span>{isScanning ? 'Scanning' : 'Scan'}</span>
              </button>
            </div>

            {profiles.length > 0 && (
              <div className="mb-3 shrink-0">
                <div className="text-[11px] font-medium text-slate-400 mb-1.5 px-1">
                  Switch Saved API Profile (preserves chat memory)
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {profiles.map((p) => {
                    const isActive = p.id === activeProfileId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onSelectProfile(p.id)}
                        className={`min-h-[38px] px-3 rounded-xl border text-left transition-colors shrink-0 ${
                          isActive
                            ? 'bg-emerald-600/20 border-emerald-500/45 text-emerald-300'
                            : 'bg-[#1A2129] border-white/[0.08] text-slate-300 hover:text-white'
                        }`}
                      >
                        <div className="text-xs font-medium flex items-center gap-1.5 whitespace-nowrap">
                          {isActive && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          )}
                          <span>{p.name}</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate max-w-[160px]">
                          {getShortModelName(p.model)} · {extractDomain(p.baseUrl)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-xs text-slate-400 mb-2 px-1 shrink-0">
              <span>
                {scannedModels.length > 0
                  ? `${scannedModels.length} API models detected`
                  : 'Configured models'}
              </span>
              <span className="font-mono text-slate-500">{maskedKey || 'No key set'}</span>
            </div>

            {scanError && (
              <div className="mb-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200 shrink-0">
                {scanError}
              </div>
            )}

            {/* Search Filter */}
            <div className="flex items-center gap-2 rounded-xl bg-[#1A2129] border border-white/[0.08] px-3 min-h-[42px] mb-2.5 shrink-0">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search models, vision, roleplay, pdf..."
                className="w-full bg-transparent text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Interactive Capability Filter Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-1.5 shrink-0">
              {CAPABILITY_FILTERS.map((f) => {
                const Icon = f.icon;
                const count = filterCounts[f.id] || 0;
                const selected = activeFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActiveFilter(f.id)}
                    className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      selected
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-[#1A2129] border-white/[0.08] text-slate-300 hover:text-white hover:bg-[#222B35]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{f.label}</span>
                    <span
                      className={`text-[10px] font-mono tabular-nums ${
                        selected ? 'text-emerald-100' : 'text-slate-500'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Scrollable Model List with Capability Details */}
            <div
              className={`flex-1 min-h-[180px] overflow-y-auto rounded-2xl bg-[#1A2129] border border-white/[0.08] divide-y divide-white/[0.06] mb-3 ${
                showActiveDetails ? 'max-h-[26dvh]' : 'max-h-[44dvh]'
              }`}
            >
              {combinedModels.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No models matched {search ? `"${search}"` : 'this capability filter'}.
                </div>
              ) : (
                combinedModels.map((m) => {
                  const isActive = m.id === activeModel;
                  const caps = (m.capabilities || []).filter((c) => c !== 'fast');
                  const display = formatModelDisplay(m.id);
                  return (
                    <div
                      key={m.id}
                      className={`flex items-stretch transition-colors hover:bg-white/[0.04] ${
                        isActive ? 'bg-emerald-500/[0.08]' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectModel(m.id);
                          onClose();
                        }}
                        className="flex-1 min-w-0 px-3.5 py-2.5 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-sm font-semibold text-white truncate">
                              {display.shortName}
                            </span>
                            {display.isFree && (
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400 shrink-0">
                                free
                              </span>
                            )}
                            {isActive && (
                              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                          </div>
                          {m.contextLabel && (
                            <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
                              {m.contextLabel}
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                          {display.namespace ? (
                            <>
                              <span className="text-slate-500">{display.namespace}</span>
                              <span className="text-slate-600"> · </span>
                            </>
                          ) : null}
                          {m.bestFor || m.description}
                        </p>

                        {caps.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1.5">
                            {caps.map((capId) => (
                              <span
                                key={capId}
                                className={`inline-flex items-center gap-1 text-[10px] font-medium ${getCapabilityTextColor(
                                  capId
                                )}`}
                              >
                                <CapabilityIcon id={capId} className="w-3 h-3 shrink-0" />
                                <span>{MODEL_CAPABILITY_LABELS[capId].short}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        aria-label={`Inspect ${display.shortName} capabilities`}
                        onClick={() => {
                          setInspectedModelId(m.id);
                          setShowActiveDetails(true);
                        }}
                        className="px-3 flex items-center justify-center text-slate-500 hover:text-emerald-400 border-l border-white/[0.05] shrink-0"
                      >
                        <Info className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Expandable Capability Guide for Active / Inspected Model */}
            <div className="mb-3 rounded-2xl bg-[#1A2129] border border-white/[0.08] overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => setShowActiveDetails((prev) => !prev)}
                className="w-full min-h-[40px] px-3.5 py-2 flex items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-xs font-medium text-slate-200 truncate">
                    Capabilities:{' '}
                    <span className="font-mono font-semibold text-emerald-300">
                      {getShortModelName(inspectedModel.id)}
                    </span>
                  </span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                    showActiveDetails ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showActiveDetails && (
                <div className="px-3.5 pb-3 pt-1 border-t border-white/[0.06] space-y-1.5 text-[11px] max-h-[26dvh] overflow-y-auto">
                  {inspectedModel.id !== formatModelDisplay(inspectedModel.id).shortName && (
                    <div className="text-[10px] font-mono text-slate-500 break-all">
                      ID: {inspectedModel.id}
                    </div>
                  )}
                  <div className="text-slate-300 font-medium">
                    Strength: {inspectedModel.bestFor || 'General Chat'}
                    {inspectedModel.contextLabel ? ` (${inspectedModel.contextLabel})` : ''}
                  </div>
                  <div className="space-y-1 text-slate-400">
                    {(inspectedModel.capabilities || []).map((capId) => (
                      <div key={capId} className="flex items-start gap-1.5">
                        <CapabilityIcon
                          id={capId}
                          className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${getCapabilityTextColor(capId)}`}
                        />
                        <span>
                          <strong className="text-slate-200">
                            {MODEL_CAPABILITY_LABELS[capId].short}:
                          </strong>{' '}
                          {MODEL_CAPABILITY_LABELS[capId].detail}
                        </span>
                      </div>
                    ))}
                    {!inspectedModel.supportsVision && (
                      <div className="text-amber-300/90 pt-0.5">
                        Note: Text-only model — cannot see attached photos. Pick a &quot;See Pics&quot; model for images.
                      </div>
                    )}
                    {!inspectedModel.supportsImageGen && (
                      <div className="text-slate-500">
                        Note: Analyzes &amp; rewrites PDF/Excel/Word/JSON text, does not render new images directly.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Thinking Depth Selector */}
            <div className="mb-3 shrink-0">
              <div className="flex items-center justify-between mb-1.5 px-1">
                <span className="text-xs font-medium text-slate-300">Thinking Depth</span>
                <span className="text-[11px] text-slate-400 capitalize">{thinkingEffort}</span>
              </div>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#1A2129] border border-white/[0.08]">
                {THINKING_LEVELS.map((lvl) => (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => onChangeThinkingEffort(lvl.id)}
                    className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      thinkingEffort === lvl.id
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lvl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick custom model entry */}
            <div className="flex items-center gap-2 mb-3 shrink-0">
              <input
                type="text"
                value={newModel}
                onChange={(e) => setNewModel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
                placeholder="Custom model ID..."
                className="flex-1 min-h-[42px] rounded-xl bg-[#1A2129] border border-white/[0.08] px-3 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/50"
              />
              <button
                type="button"
                onClick={handleAdd}
                disabled={!newModel.trim()}
                className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Use</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="w-full min-h-[46px] rounded-2xl bg-[#1A2129] hover:bg-[#212A34] border border-white/[0.08] px-4 flex items-center justify-between text-sm font-medium text-slate-200 transition-colors shrink-0"
            >
              <span className="flex items-center gap-2.5">
                <Settings className="w-4 h-4 text-slate-400" />
                <span>Edit in Settings</span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-500" />
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
