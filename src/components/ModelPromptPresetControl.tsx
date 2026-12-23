import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Loader2,
  Pencil,
  Plus,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { AppSettings, PromptPreset } from '../types/chat';
import { copyTextToClipboard } from '../utils/clipboard';
import { getShortModelName } from '../utils/aiClient';
import {
  buildModelPromptConfigPatch,
  PresetTestResult,
  resolveActiveModelPreset,
  runPromptPresetTest,
} from '../utils/promptPresetUtils';
import { AppleSwitch } from './AppleSwitch';

export const PromptStatusDot: React.FC<{
  status?: 'ok' | 'fail';
  enabled?: boolean;
  className?: string;
}> = ({ status, enabled, className = '' }) => {
  const tone =
    status === 'ok'
      ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.9)]'
      : status === 'fail'
      ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)]'
      : enabled
      ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.75)]'
      : 'bg-slate-400/60';
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-2 h-2 rounded-full shrink-0 ${tone} ${className}`}
    />
  );
};

interface ModelPromptPresetControlProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  workspaceLabel: 'Chat' | 'Builder' | 'APK Studio' | 'Model';
  compact?: boolean;
  targetModelId?: string;
  controlledOpen?: boolean;
  onControlledOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

export const ModelPromptPresetControl: React.FC<ModelPromptPresetControlProps> = ({
  settings,
  onUpdateSettings,
  workspaceLabel,
  compact = false,
  targetModelId,
  controlledOpen,
  onControlledOpenChange,
  hideTrigger = false,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (onControlledOpenChange) {
      onControlledOpenChange(next);
    } else {
      setInternalOpen(next);
    }
  };
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftText, setDraftText] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [testPrompt, setTestPrompt] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<PresetTestResult | null>(null);
  const testAbortRef = useRef<AbortController | null>(null);

  const modelId = (targetModelId || settings.model).trim();
  const resolved = resolveActiveModelPreset(settings, modelId);
  const shortModel = getShortModelName(modelId || 'No model');

  useEffect(() => {
    if (!open) {
      testAbortRef.current?.abort();
      testAbortRef.current = null;
      setTesting(false);
    }
  }, [open]);

  useEffect(() => {
    // Clear stale test results when switching models so results always reflect the active model
    setTestResult(null);
  }, [modelId]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? '' : prev));
    }, 2400);
  };

  const handleToggleEnabled = (nextEnabled: boolean) => {
    let targetPresetId = resolved.config.presetId;
    if (nextEnabled && !targetPresetId) {
      // Pick first preset or match current global systemPrompt so toggling ON works right away
      const matched = settings.promptPresets.find(
        (p) => p.systemPrompt.trim() === settings.systemPrompt.trim()
      );
      targetPresetId = matched?.id || settings.promptPresets[0]?.id || null;
    }
    onUpdateSettings(
      buildModelPromptConfigPatch(settings, modelId, {
        enabled: nextEnabled,
        presetId: targetPresetId,
      })
    );
  };

  const handleSelectPreset = (preset: PromptPreset) => {
    onUpdateSettings(
      buildModelPromptConfigPatch(settings, modelId, {
        enabled: true,
        presetId: preset.id,
        lastTestStatus: undefined,
        lastTestedAt: undefined,
        lastTestLatencyMs: undefined,
        lastTestError: undefined,
      })
    );
    setTestResult(null);
    showNotice(`Activated "${preset.name}" for ${shortModel}`);
  };

  const handleStartNew = () => {
    setEditingPresetId(null);
    setDraftName('');
    setDraftText('');
    setEditorOpen(true);
  };

  const handleStartEdit = (preset: PromptPreset) => {
    setEditingPresetId(preset.id);
    setDraftName(preset.name);
    setDraftText(preset.systemPrompt);
    setEditorOpen(true);
  };

  const handlePasteDraft = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        showNotice('Clipboard is empty.');
        return;
      }
      setDraftText((prev) => (prev.trim() ? `${prev}\n${clip}` : clip));
      showNotice('Pasted from clipboard.');
    } catch {
      showNotice('Clipboard read blocked — paste directly in the box.');
    }
  };

  const handleCopyText = async (text: string, id: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    }
  };

  const handleSavePreset = () => {
    const cleanName = draftName.trim();
    const cleanText = draftText.trim();
    if (!cleanName || !cleanText) {
      showNotice('Enter both a preset name and instructions.');
      return;
    }

    if (editingPresetId) {
      const updatedPresets = settings.promptPresets.map((p) =>
        p.id === editingPresetId
          ? { ...p, name: cleanName, systemPrompt: cleanText }
          : p
      );
      onUpdateSettings({
        promptPresets: updatedPresets,
        ...buildModelPromptConfigPatch(settings, modelId, {
          enabled: true,
          presetId: editingPresetId,
          lastTestStatus: undefined,
          lastTestedAt: undefined,
          lastTestLatencyMs: undefined,
          lastTestError: undefined,
        }),
      });
      showNotice(`Updated "${cleanName}".`);
    } else {
      const newPreset: PromptPreset = {
        id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        systemPrompt: cleanText,
      };
      onUpdateSettings({
        promptPresets: [...settings.promptPresets, newPreset],
        ...buildModelPromptConfigPatch(settings, modelId, {
          enabled: true,
          presetId: newPreset.id,
          lastTestStatus: undefined,
          lastTestedAt: undefined,
          lastTestLatencyMs: undefined,
          lastTestError: undefined,
        }),
      });
      showNotice(`Saved & enabled "${cleanName}".`);
    }

    setEditorOpen(false);
    setEditingPresetId(null);
    setDraftName('');
    setDraftText('');
    setTestResult(null);
  };

  const handleDeletePreset = (presetId: string) => {
    if (settings.promptPresets.length <= 1) {
      showNotice('Keep at least one preset.');
      return;
    }
    const nextPresets = settings.promptPresets.filter((p) => p.id !== presetId);
    const nextConfigs = { ...(settings.modelPromptConfigs || {}) };
    for (const key of Object.keys(nextConfigs)) {
      if (nextConfigs[key]?.presetId === presetId) {
        nextConfigs[key] = { enabled: false, presetId: null };
      }
    }
    onUpdateSettings({
      promptPresets: nextPresets,
      modelPromptConfigs: nextConfigs,
    });
    setTestResult(null);
    showNotice('Preset deleted.');
  };

  const handleRunTest = async () => {
    if (testing) {
      testAbortRef.current?.abort();
      testAbortRef.current = null;
      setTesting(false);
      return;
    }
    const textToTest =
      editorOpen && draftText.trim()
        ? draftText.trim()
        : resolved.text || settings.systemPrompt;
    const controller = new AbortController();
    testAbortRef.current = controller;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await runPromptPresetTest(
        { ...settings, model: modelId || settings.model },
        textToTest,
        {
          signal: controller.signal,
          customPrompt: testPrompt.trim() || undefined,
        }
      );
      if (!controller.signal.aborted) {
        setTestResult(result);
        onUpdateSettings(
          buildModelPromptConfigPatch(settings, modelId, {
            lastTestStatus: result.ok ? 'ok' : 'fail',
            lastTestedAt: Date.now(),
            lastTestLatencyMs: result.latencyMs,
            lastTestError: result.ok ? undefined : result.error,
          })
        );
      }
    } finally {
      if (testAbortRef.current === controller) {
        testAbortRef.current = null;
        setTesting(false);
      }
    }
  };

  const triggerStatusTitle =
    resolved.config.lastTestStatus === 'ok'
      ? `Prompt test PASSED for ${shortModel}${
          resolved.config.lastTestLatencyMs ? ` (${resolved.config.lastTestLatencyMs} ms)` : ''
        }`
      : resolved.config.lastTestStatus === 'fail'
      ? `Prompt test FAILED for ${shortModel} — tap to inspect & fix`
      : resolved.enabled
      ? `Model preset ON: ${resolved.preset?.name || 'Custom'} (${shortModel}) — not tested yet`
      : `Model prompt preset OFF for ${shortModel} — tap to configure`;

  return (
    <>
      {!hideTrigger && (
        <button
          type="button"
          data-spark="true"
          onClick={() => setOpen(true)}
          title={triggerStatusTitle}
          aria-label="Configure per-model prompt preset"
          className={`min-h-[38px] sm:min-h-[40px] ${
            compact ? 'px-2.5' : 'px-3'
          } rounded-xl border text-[11px] sm:text-xs font-medium flex items-center gap-1.5 transition-all active:scale-95 shrink-0 apple-card ${
            resolved.config.lastTestStatus === 'ok'
              ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : resolved.config.lastTestStatus === 'fail'
              ? 'bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300'
              : resolved.enabled
              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
              : 'bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border-slate-200/90 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
          }`}
        >
          <PromptStatusDot status={resolved.config.lastTestStatus} enabled={resolved.enabled} />
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline max-w-[110px] truncate">
            {resolved.enabled ? resolved.preset?.name || 'Preset On' : 'Preset'}
          </span>
        </button>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4 pt-safe">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setOpen(false)}
                  className="fixed inset-0 bg-black/55 dark:bg-black/75"
                />

                <motion.div
                  initial={{ y: '100%', opacity: 0.7 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: '100%', opacity: 0 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="relative z-10 w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] shadow-2xl max-h-[82dvh] sm:max-h-[86dvh] flex flex-col overflow-hidden apple-card"
                >
              <div className="px-5 pt-4 pb-3 border-b border-slate-200/80 dark:border-white/[0.08] shrink-0">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-3 sm:hidden" />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>Model Prompt Presets</span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.07] text-[10px] font-mono text-slate-500 dark:text-slate-300 font-medium">
                        {workspaceLabel}
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                      Model: {modelId || 'None selected'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close preset manager"
                    className="min-h-[38px] min-w-[38px] rounded-full bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.12] flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 pb-safe">
                {/* Per-model auto-remember switch */}
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      Auto-apply preset for this model
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {resolved.enabled
                        ? `Remembered ON for ${shortModel} across Chat, Builder & APK Studio.`
                        : `OFF for ${shortModel}. Uses each workspace's default instructions.`}
                    </div>
                  </div>
                  <AppleSwitch
                    checked={resolved.enabled}
                    onChange={handleToggleEnabled}
                    ariaLabel="Toggle custom system prompt preset for current model"
                  />
                </div>

                {workspaceLabel !== 'Chat' && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-2 px-1">
                    In {workspaceLabel}, active preset rules are appended alongside required output formatting rules so generated code and APK patches stay valid.
                  </p>
                )}

                {notice && (
                  <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3 py-2 text-xs text-[var(--accent-text)] font-medium">
                    {notice}
                  </div>
                )}

                {/* Preset List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Saved Custom Presets ({settings.promptPresets.length})
                    </span>
                    <button
                      type="button"
                      data-spark="true"
                      onClick={handleStartNew}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New / Paste</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {settings.promptPresets.map((preset) => {
                      const isSelected = resolved.config.presetId === preset.id;
                      const isActive = isSelected && resolved.enabled;
                      return (
                        <div
                          key={preset.id}
                          className={`rounded-2xl border p-3 transition-colors ${
                            isActive
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                              : isSelected
                              ? 'bg-slate-50 dark:bg-[#1A2129] border-slate-300 dark:border-white/[0.15]'
                              : 'bg-white dark:bg-[#0B0E11]/70 border-slate-200/80 dark:border-white/[0.07]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => handleSelectPreset(preset)}
                              className="flex-1 min-w-0 text-left"
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                  {preset.name}
                                </span>
                                {isActive && (
                                  <span className="px-1.5 py-0.5 rounded bg-[var(--accent-solid)] text-white text-[9px] font-bold uppercase tracking-wide shrink-0">
                                    Active
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">
                                {preset.systemPrompt}
                              </p>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleCopyText(preset.systemPrompt, preset.id)}
                                title="Copy preset text"
                                className="min-h-[32px] min-w-[32px] rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.12] flex items-center justify-center text-slate-500 dark:text-slate-300"
                              >
                                {copiedId === preset.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartEdit(preset)}
                                title="Edit preset"
                                className="min-h-[32px] min-w-[32px] rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.12] flex items-center justify-center text-slate-500 dark:text-slate-300"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePreset(preset.id)}
                                title="Delete preset"
                                className="min-h-[32px] min-w-[32px] rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-rose-500/15 flex items-center justify-center text-slate-500 dark:text-slate-300 hover:text-rose-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Copy/Paste Editor */}
                {editorOpen && (
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0E11] border border-[var(--accent-border)] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        {editingPresetId ? 'Edit Preset' : 'New Custom Preset'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditorOpen(false)}
                        className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>

                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder="Preset name (e.g. Concise TS Coder)"
                      className="w-full min-h-[40px] rounded-xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                    />

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          System instructions
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handlePasteDraft()}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.1] text-[10px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
                          >
                            <ClipboardPaste className="w-3 h-3" />
                            Paste
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(draftText, 'draft')}
                            disabled={!draftText.trim()}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.1] text-[10px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 disabled:opacity-40"
                          >
                            {copiedId === 'draft' ? (
                              <Check className="w-3 h-3 text-emerald-500" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraftText('')}
                            disabled={!draftText}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.1] text-[10px] font-semibold text-slate-500 hover:text-rose-500 disabled:opacity-40"
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                      <textarea
                        rows={4}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        placeholder="Paste or type tone, formatting, or coding preferences..."
                        className="w-full rounded-xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] p-3 text-xs leading-relaxed text-slate-900 dark:text-white focus:outline-none focus:border-[var(--accent-border)]"
                      />
                    </div>

                    <button
                      type="button"
                      data-spark="true"
                      onClick={handleSavePreset}
                      className="w-full min-h-[40px] rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold transition-colors"
                    >
                      {editingPresetId ? 'Save & Apply to Model' : 'Save & Enable for Model'}
                    </button>
                  </div>
                )}

                {/* Live Endpoint & Preset Test */}
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.08] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Test Preset Conditions
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Sends a short live check to {shortModel} with this preset applied.
                      </div>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={testPrompt}
                    onChange={(e) => setTestPrompt(e.target.value)}
                    placeholder="Optional test prompt (leave blank for default check)"
                    className="w-full min-h-[38px] rounded-xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.1] px-3 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[var(--accent-border)]"
                  />

                  <button
                    type="button"
                    data-spark="true"
                    onClick={() => void handleRunTest()}
                    className={`w-full min-h-[40px] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                      testing
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-slate-900 dark:bg-white/[0.1] hover:bg-slate-800 dark:hover:bg-white/[0.16] text-white border border-slate-800 dark:border-white/[0.1]'
                    }`}
                  >
                    {testing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Testing… Tap to Stop</span>
                        <Square className="w-3 h-3 fill-current" />
                      </>
                    ) : (
                      <>
                        <Zap className="w-3.5 h-3.5 text-[var(--accent-solid)]" />
                        <span>Test Preset on {shortModel}</span>
                      </>
                    )}
                  </button>

                  {testResult ? (
                    <div
                      className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                        testResult.ok
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span className="flex items-center gap-1.5">
                          {testResult.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                          )}
                          <span>{testResult.ok ? 'Working' : 'Failed'}</span>
                        </span>
                        {testResult.latencyMs > 0 && (
                          <span className="font-mono text-[11px] tabular-nums opacity-80">
                            {testResult.latencyMs} ms
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] leading-relaxed whitespace-pre-wrap break-words opacity-95">
                        {testResult.ok ? testResult.preview : testResult.error}
                      </p>
                    </div>
                  ) : resolved.config.lastTestStatus ? (
                    <div
                      className={`rounded-xl border px-3 py-2 text-[11px] flex items-center justify-between gap-2 ${
                        resolved.config.lastTestStatus === 'ok'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-medium truncate">
                        <PromptStatusDot status={resolved.config.lastTestStatus} />
                        <span className="truncate">
                          {resolved.config.lastTestStatus === 'ok'
                            ? 'Last test: Working'
                            : `Last test: Failed${
                                resolved.config.lastTestError
                                  ? ` — ${resolved.config.lastTestError}`
                                  : ''
                              }`}
                        </span>
                      </span>
                      {resolved.config.lastTestLatencyMs ? (
                        <span className="font-mono tabular-nums opacity-80 shrink-0">
                          {resolved.config.lastTestLatencyMs} ms
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            </motion.div>
          </div>
        )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
