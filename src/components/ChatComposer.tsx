import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  BookOpen,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Globe,
  Mic,
  MicOff,
  Package,
  Plus,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { MessageAttachment, PromptPreset } from '../types/chat';
import {
  compressImageFile,
  detectJsonString,
  estimateTokens,
  getShortModelName,
} from '../utils/aiClient';
import { FrostSkatersOverlay } from './FrostSkatersOverlay';
import { PromptStatusDot } from './ModelPromptPresetControl';

export interface ExternalDraft {
  text: string;
  nonce: number;
}

interface ChatComposerProps {
  model: string;
  isStreaming: boolean;
  webSearchEnabled: boolean;
  systemPrompt: string;
  promptPresets: PromptPreset[];
  pendingAttachments: MessageAttachment[];
  externalDraft: ExternalDraft | null;
  onRemovePendingAttachment: (id: string) => void;
  onAddPendingAttachment: (att: MessageAttachment) => void;
  onSendMessage: (text: string) => void;
  onStopStreaming: () => void;
  onToggleWebSearch: () => void;
  onSelectSystemPrompt: (systemPrompt: string) => void;
  onOpenAttachSheet: () => void;
  presetEnabled?: boolean;
  presetTestStatus?: 'ok' | 'fail';
  presetName?: string;
  onOpenPresetTester?: () => void;
}

const EXCEL_QUICK_TASKS = [
  {
    label: "What's inside & summarize",
    prompt:
      'Explain clearly what is inside this Excel workbook, describe each sheet and its columns, and summarize the main totals and findings.',
  },
  {
    label: 'Check blanks & duplicates',
    prompt:
      'Inspect every sheet for missing values, duplicate rows, formatting inconsistencies, or outliers and list exact row numbers.',
  },
  {
    label: 'Generate Excel formulas',
    prompt:
      'Suggest useful Excel formulas (SUMIFS, XLOOKUP, INDEX/MATCH, pivot summaries) tailored to these exact column headers.',
  },
  {
    label: 'Convert to clean JSON',
    prompt:
      'Clean and convert the main sheet data into well-structured JSON objects matching the detected column types.',
  },
];

const PASTE_AS_FILE_KEY = 'arevirvan_paste_as_file_v1';
const TEXTAREA_MIN_H = 42;
const TEXTAREA_MAX_H = 116;

function makeSmartTextFilename(text: string): string {
  const firstLine =
    text
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length >= 3) || '';
  const slug = firstLine
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return slug ? `${slug}.txt` : 'pasted-text.txt';
}

export const ChatComposer: React.FC<ChatComposerProps> = memo(
  ({
    model,
    isStreaming,
    webSearchEnabled,
    systemPrompt,
    promptPresets,
    pendingAttachments,
    externalDraft,
    onRemovePendingAttachment,
    onAddPendingAttachment,
    onSendMessage,
    onStopStreaming,
    onToggleWebSearch,
    onSelectSystemPrompt,
    onOpenAttachSheet,
    presetEnabled,
    presetTestStatus,
    presetName,
    onOpenPresetTester,
  }) => {
    const [input, setInput] = useState('');
    const [showPromptMenu, setShowPromptMenu] = useState(false);
    const [isListening, setIsListening] = useState(false);
    const [voiceError, setVoiceError] = useState('');
    const [previewAttId, setPreviewAttId] = useState<string | null>(null);
    const [pasteAsFile, setPasteAsFile] = useState<boolean>(() => {
      try {
        const saved = localStorage.getItem(PASTE_AS_FILE_KEY);
        return saved === 'true';
      } catch {
        return false;
      }
    });
    const [sendPulseNonce, setSendPulseNonce] = useState(0);

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const recognitionRef = useRef<{ stop: () => void } | null>(null);
    const rafResizeRef = useRef<number | null>(null);
    const sendPulseTimerRef = useRef<number | null>(null);
    const lastHeightRef = useRef<number>(TEXTAREA_MIN_H);
    const prevLenRef = useRef<number>(0);
    const justPastedAtRef = useRef<number>(0);

    const hasPendingExcel = useMemo(
      () => pendingAttachments.some((a) => a.kind === 'excel'),
      [pendingAttachments]
    );

    const previewAttachment = useMemo(
      () => pendingAttachments.find((a) => a.id === previewAttId) || null,
      [pendingAttachments, previewAttId]
    );

    const handleTogglePasteAsFile = () => {
      setPasteAsFile((prev) => {
        const next = !prev;
        try {
          localStorage.setItem(PASTE_AS_FILE_KEY, String(next));
        } catch {
          // ignore
        }
        return next;
      });
    };

    const convertTextToAttachment = useCallback(
      (rawText: string) => {
        const detected = detectJsonString(rawText);
        const bytes = new Blob([detected.formatted]).size;
        onAddPendingAttachment({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind: detected.isJson ? 'json' : 'code',
          name: detected.isJson ? 'pasted-payload.json' : makeSmartTextFilename(rawText),
          content: detected.formatted,
          sizeBytes: bytes,
          lineCount: detected.lineCount,
          isPasted: true,
        });
      },
      [onAddPendingAttachment]
    );

    // Jump-free auto-sizing: never collapses textarea to height='auto' while typing at max height
    const scheduleTextareaResize = useCallback((nextText?: string) => {
      if (rafResizeRef.current !== null) return;
      rafResizeRef.current = requestAnimationFrame(() => {
        rafResizeRef.current = null;
        const el = textareaRef.current;
        if (!el) return;
        const val = nextText !== undefined ? nextText : el.value;
        const len = val.length;
        const grewOrSame = len >= prevLenRef.current;
        prevLenRef.current = len;

        if (len === 0) {
          lastHeightRef.current = TEXTAREA_MIN_H;
          el.style.height = `${TEXTAREA_MIN_H}px`;
          return;
        }

        if (grewOrSame && lastHeightRef.current >= TEXTAREA_MAX_H) {
          return;
        }

        if (grewOrSame) {
          const measured = Math.min(Math.max(el.scrollHeight, TEXTAREA_MIN_H), TEXTAREA_MAX_H);
          if (measured !== lastHeightRef.current) {
            lastHeightRef.current = measured;
            el.style.height = `${measured}px`;
          }
          return;
        }

        // Only recalculate downward when deleting characters
        const prevScrollTop = el.scrollTop;
        el.style.height = `${TEXTAREA_MIN_H}px`;
        const measured = Math.min(Math.max(el.scrollHeight, TEXTAREA_MIN_H), TEXTAREA_MAX_H);
        lastHeightRef.current = measured;
        el.style.height = `${measured}px`;
        if (prevScrollTop > 0) {
          el.scrollTop = prevScrollTop;
        }
      });
    }, []);

    useEffect(() => {
      if (!externalDraft) return;
      setInput(externalDraft.text);
      scheduleTextareaResize(externalDraft.text);
      textareaRef.current?.focus();
    }, [externalDraft, scheduleTextareaResize]);

    useEffect(() => {
      return () => {
        if (rafResizeRef.current !== null) {
          cancelAnimationFrame(rafResizeRef.current);
        }
        recognitionRef.current?.stop();
      };
    }, []);

    const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      justPastedAtRef.current = Date.now();
      const items = Array.from(e.clipboardData.items || []);
      const imgItem = items.find((item) => item.type.startsWith('image/'));
      const directFile = Array.from(e.clipboardData.files || []).find((f) =>
        f.type.startsWith('image/')
      );
      const imageFile = imgItem?.getAsFile() || directFile || null;

      if (imageFile) {
        e.preventDefault();
        try {
          const compressed = await compressImageFile(imageFile);
          onAddPendingAttachment({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            kind: 'image',
            name: imageFile.name || `pasted-image-${Date.now()}.jpg`,
            mimeType: compressed.mimeType,
            dataUrl: compressed.dataUrl,
            sizeBytes: compressed.sizeBytes,
            isPasted: true,
          });
        } catch {
          // ignore invalid clipboard image
        } finally {
          requestAnimationFrame(() => {
            textareaRef.current?.focus({ preventScroll: true });
          });
        }
        return;
      }

      const pasted = e.clipboardData.getData('text');
      if (!pasted) return;

      const pastedLines = pasted.split('\n').length;
      const detected = pasted.length >= 240 ? detectJsonString(pasted) : null;
      const shouldMakeFile =
        pasteAsFile &&
        (Boolean(detected?.isJson) || pasted.length >= 420 || pastedLines >= 10);

      if (shouldMakeFile) {
        e.preventDefault();
        convertTextToAttachment(pasted);
        requestAnimationFrame(() => {
          textareaRef.current?.focus({ preventScroll: true });
        });
        return;
      }

      // Allow normal editable text paste and smoothly resize after browser inserts text
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          scheduleTextareaResize(el.value);
          el.focus({ preventScroll: true });
        }
      });
    };

    const handleSubmit = () => {
      if (isStreaming) {
        onStopStreaming();
        return;
      }
      if (!input.trim() && pendingAttachments.length === 0) return;
      const text = input;
      setInput('');
      setPreviewAttId(null);
      prevLenRef.current = 0;
      lastHeightRef.current = TEXTAREA_MIN_H;
      if (rafResizeRef.current !== null) {
        cancelAnimationFrame(rafResizeRef.current);
        rafResizeRef.current = null;
      }
      if (textareaRef.current) {
        textareaRef.current.style.height = `${TEXTAREA_MIN_H}px`;
      }
      if (document.documentElement.dataset.tactical === 'on') {
        setSendPulseNonce((n) => n + 1);
        if (sendPulseTimerRef.current !== null) {
          window.clearTimeout(sendPulseTimerRef.current);
        }
        sendPulseTimerRef.current = window.setTimeout(() => {
          setSendPulseNonce(0);
          sendPulseTimerRef.current = null;
        }, 480);
      }
      onSendMessage(text);
    };

    const handlePackInputAsFile = () => {
      const text = input.trim();
      if (!text) return;
      convertTextToAttachment(input);
      setInput('');
      prevLenRef.current = 0;
      lastHeightRef.current = TEXTAREA_MIN_H;
      if (textareaRef.current) {
        textareaRef.current.style.height = `${TEXTAREA_MIN_H}px`;
      }
    };

    const handleToggleVoiceInput = () => {
      setVoiceError('');
      if (isListening) {
        recognitionRef.current?.stop();
        setIsListening(false);
        return;
      }

      const win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: ((ev: { error: string }) => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: ((ev: { error: string }) => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
      };

      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechCtor) {
        setVoiceError('Voice recognition requires Chrome, Android WebView, or Edge.');
        return;
      }

      try {
        const recognition = new SpeechCtor();
        recognition.lang = 'en-US';
        recognition.interimResults = false;
        recognition.continuous = false;

        recognition.onresult = (event) => {
          let transcript = '';
          for (let i = 0; i < event.results.length; i++) {
            transcript += event.results[i][0]?.transcript || '';
          }
          if (transcript.trim()) {
            setInput((prev) => `${prev ? `${prev.trim()} ` : ''}${transcript.trim()}`);
            scheduleTextareaResize();
          }
        };

        recognition.onerror = (ev) => {
          setIsListening(false);
          if (ev.error !== 'aborted') {
            setVoiceError(`Mic error: ${ev.error}`);
          }
        };

        recognition.onend = () => {
          setIsListening(false);
        };

        recognitionRef.current = recognition;
        setIsListening(true);
        recognition.start();
      } catch {
        setIsListening(false);
        setVoiceError('Could not start microphone.');
      }
    };

    const handleApplyPreset = (preset: PromptPreset, insertQuick: boolean) => {
      onSelectSystemPrompt(preset.systemPrompt);
      if (insertQuick && preset.quickPrompt) {
        setInput((prev) =>
          prev.trim() ? `${prev.trim()}\n\n${preset.quickPrompt}` : preset.quickPrompt || ''
        );
        scheduleTextareaResize();
      }
      setShowPromptMenu(false);
    };

    return (
      <div className="px-3 sm:px-6 pb-3 pt-4 pb-safe bg-gradient-to-t from-[#F5F6F8] via-[#F5F6F8]/95 to-transparent dark:from-[#0B0E11] dark:via-[#0B0E11]/95 relative shrink-0">
        <div className="max-w-3xl mx-auto">
          {voiceError && (
            <div className="mb-2 flex items-center justify-between rounded-xl bg-amber-500/15 border border-amber-500/30 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
              <span>{voiceError}</span>
              <button type="button" onClick={() => setVoiceError('')} className="ml-2">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Prompt Library Popover */}
          {showPromptMenu && (
            <div className="mb-2.5 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.12] p-2.5 shadow-xl apple-card">
              <div className="flex items-center justify-between px-1.5 pb-2 border-b border-slate-200/80 dark:border-white/[0.06]">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Prompt Library & Personas
                </span>
                <div className="flex items-center gap-1.5">
                  {onOpenPresetTester && (
                    <button
                      type="button"
                      data-spark="true"
                      onClick={() => {
                        setShowPromptMenu(false);
                        onOpenPresetTester();
                      }}
                      className="min-h-[28px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-[var(--accent-soft)] border border-slate-200/80 dark:border-white/[0.1] text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors"
                    >
                      <PromptStatusDot status={presetTestStatus} enabled={presetEnabled} />
                      <SlidersHorizontal className="w-3 h-3" />
                      <span>Test / Edit</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPromptMenu(false)}
                    className="text-slate-400 hover:text-slate-800 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.05] mt-1">
                {promptPresets.map((preset) => {
                  const isActive = systemPrompt === preset.systemPrompt;
                  return (
                    <div
                      key={preset.id}
                      className="py-2 px-1.5 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(preset, false)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <span className="truncate">{preset.name}</span>
                          {isActive && (
                            <span className="text-[10px] font-semibold text-[var(--accent-text)]">Active</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {preset.systemPrompt}
                        </div>
                      </button>
                      {preset.quickPrompt && (
                        <button
                          type="button"
                          onClick={() => handleApplyPreset(preset, true)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-[var(--accent-soft)] text-[11px] font-medium text-[var(--accent-text)] whitespace-nowrap shrink-0 transition-colors"
                        >
                          Insert
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Scrollable Preview Drawer for Pending Text/Code/JSON/PDF Attachment */}
          {previewAttachment && previewAttachment.content && (
            <div className="mb-2.5 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.12] overflow-hidden shadow-xl apple-card">
              <div className="px-3 py-2 border-b border-slate-200/80 dark:border-white/[0.06] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                    {previewAttachment.name}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {(previewAttachment.lineCount || previewAttachment.content.split('\n').length).toLocaleString()} lines ·{' '}
                    ~{estimateTokens(previewAttachment.content).toLocaleString()} tok
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {(previewAttachment.kind === 'code' || previewAttachment.kind === 'json') && (
                    <button
                      type="button"
                      onClick={() => {
                        const txt = previewAttachment.content || '';
                        onRemovePendingAttachment(previewAttachment.id);
                        setPreviewAttId(null);
                        setInput((prev) => (prev.trim() ? `${prev}\n\n${txt}` : txt));
                        scheduleTextareaResize(txt);
                        textareaRef.current?.focus();
                      }}
                      className="min-h-[28px] px-2 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-[11px] font-medium text-[var(--accent-text)] transition-colors"
                    >
                      Edit as Text
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewAttId(null)}
                    aria-label="Close preview"
                    className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <pre className="max-h-44 overflow-y-auto overscroll-contain px-3 py-2.5 text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words font-sans m-0">
                {previewAttachment.content}
              </pre>
            </div>
          )}

          {/* Pending Attachments Bar */}
          {pendingAttachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {pendingAttachments.map((att) => {
                const canPreview = Boolean(att.content);
                const isPreviewOpen = previewAttId === att.id;
                const tokCount = att.content ? estimateTokens(att.content) : 0;
                return (
                  <div
                    key={att.id}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 max-w-[260px] transition-colors apple-card ${
                      isPreviewOpen
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                        : 'bg-white dark:bg-[#13181E] border-slate-200/90 dark:border-white/[0.1]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        canPreview ? setPreviewAttId(isPreviewOpen ? null : att.id) : undefined
                      }
                      className="flex items-center gap-2 min-w-0 text-left"
                    >
                      {att.kind === 'image' && att.dataUrl ? (
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-lg object-cover shrink-0"
                        />
                      ) : att.kind === 'apk' ? (
                        <Package className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                      ) : att.kind === 'excel' ? (
                        <FileSpreadsheet className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                      ) : att.kind === 'pdf' ? (
                        <FileText className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                      ) : att.kind === 'link' ? (
                        <Globe className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                      ) : att.kind === 'json' ? (
                        <FileJson className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                      ) : (
                        <FileCode2 className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs text-slate-800 dark:text-slate-200 truncate font-mono">
                          {att.name}
                        </div>
                        {att.kind === 'apk' && att.apkMeta ? (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                            {att.apkMeta.packageName || att.apkMeta.framework} · v{att.apkMeta.versionName || '?'} · {att.apkMeta.fileCount} files
                          </div>
                        ) : att.kind === 'excel' && att.excelMeta ? (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                            {att.excelMeta.sheetCount} sheets · {att.excelMeta.totalRows} rows
                          </div>
                        ) : canPreview ? (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate tabular-nums">
                            {att.lineCount || 1} lines · ~{tokCount} tok · tap to scroll
                          </div>
                        ) : null}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (previewAttId === att.id) setPreviewAttId(null);
                        onRemovePendingAttachment(att.id);
                      }}
                      aria-label={`Remove ${att.name}`}
                      className="p-1 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-white shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Quick Excel Task Chips */}
          {hasPendingExcel && (
            <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {EXCEL_QUICK_TASKS.map((task) => (
                <button
                  key={task.label}
                  type="button"
                  onClick={() => {
                    setInput(task.prompt);
                    scheduleTextareaResize(task.prompt);
                    textareaRef.current?.focus();
                  }}
                  className="min-h-[32px] px-2.5 rounded-full bg-[var(--accent-soft)] hover:opacity-85 border border-[var(--accent-border)] text-[11px] font-medium text-[var(--accent-text)] whitespace-nowrap shrink-0 transition-opacity"
                >
                  {task.label}
                </button>
              ))}
            </div>
          )}

          {/* Toolbar Strip above Input */}
          <div className="mb-2 flex items-center justify-between gap-1.5 px-0.5 sm:px-1">
            <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar min-w-0">
              <button
                type="button"
                onClick={onToggleWebSearch}
                className={`min-h-[30px] sm:min-h-[32px] px-2 sm:px-2.5 rounded-full border text-[10.5px] sm:text-[11px] font-medium flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                  webSearchEnabled
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                    : 'bg-white dark:bg-[#13181E] border-slate-200/90 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 apple-card'
                }`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Web<span className="hidden sm:inline"> Search</span>
                  {webSearchEnabled ? ' ON' : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowPromptMenu((s) => !s)}
                title={
                  presetTestStatus === 'ok'
                    ? `Prompt test working${presetName ? ` (${presetName})` : ''}`
                    : presetTestStatus === 'fail'
                    ? `Prompt test failed${presetName ? ` (${presetName})` : ''} — tap Prompts to inspect`
                    : presetEnabled
                    ? `Preset ON${presetName ? `: ${presetName}` : ''}`
                    : 'Prompt Library & Personas'
                }
                className={`min-h-[30px] sm:min-h-[32px] px-2 sm:px-2.5 rounded-full border text-[10.5px] sm:text-[11px] font-medium flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                  showPromptMenu
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                    : presetTestStatus === 'ok'
                    ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : presetTestStatus === 'fail'
                    ? 'bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300'
                    : 'bg-white dark:bg-[#13181E] border-slate-200/90 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 apple-card'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Prompts</span>
                <PromptStatusDot status={presetTestStatus} enabled={presetEnabled} />
              </button>

              <button
                type="button"
                onClick={handleTogglePasteAsFile}
                title="Automatically convert long pasted text into a compact scrollable file attachment"
                className={`min-h-[30px] sm:min-h-[32px] px-2 sm:px-2.5 rounded-full border text-[10.5px] sm:text-[11px] font-medium flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                  pasteAsFile
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                    : 'bg-white dark:bg-[#13181E] border-slate-200/90 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 apple-card'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>
                  <span className="hidden sm:inline">Paste: </span>
                  {pasteAsFile ? 'File' : 'Text'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {input.trim() && (
                <>
                  {(input.length >= 180 || input.split('\n').length >= 5) && (
                    <button
                      type="button"
                      onClick={handlePackInputAsFile}
                      className="min-h-[28px] px-2 rounded-lg bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-[var(--accent-border)] text-[11px] font-medium text-[var(--accent-text)] whitespace-nowrap apple-card"
                    >
                      Make File
                    </button>
                  )}
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                    ~{estimateTokens(input)} tok
                  </span>
                </>
              )}

              {onOpenPresetTester && (
                <button
                  type="button"
                  data-spark="true"
                  onClick={onOpenPresetTester}
                  aria-label="Open prompt preset tester"
                  title={
                    presetTestStatus === 'ok'
                      ? `Prompt working${presetName ? ` (${presetName})` : ''} — tap to re-test`
                      : presetTestStatus === 'fail'
                      ? `Prompt not working${presetName ? ` (${presetName})` : ''} — tap to inspect`
                      : presetEnabled
                      ? `Preset ON${presetName ? ` (${presetName})` : ''} — tap to test`
                      : 'No prompt test yet — tap to configure & test'
                  }
                  className={`min-h-[30px] px-2 rounded-full border flex items-center gap-1.5 text-[10px] font-semibold transition-all active:scale-95 ${
                    presetTestStatus === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                      : presetTestStatus === 'fail'
                      ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                      : 'bg-white dark:bg-[#13181E] border-slate-200/90 dark:border-white/[0.1] text-slate-500 dark:text-slate-400 apple-card'
                  }`}
                >
                  <PromptStatusDot status={presetTestStatus} enabled={presetEnabled} />
                  {presetTestStatus === 'ok'
                    ? 'OK'
                    : presetTestStatus === 'fail'
                    ? 'FAIL'
                    : 'TEST'}
                </button>
              )}
            </div>
          </div>

          {/* Input Pill Bar */}
          <div className="frost-input-shell tactical-composer-shell flex items-end gap-1.5 rounded-[26px] bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] p-1.5 shadow-[0_8px_28px_rgba(15,23,42,0.08)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.42)] focus-within:border-[var(--accent-border)] transition-all apple-card">
            <FrostSkatersOverlay />
            <span aria-hidden="true" data-frost-layer="tactical" className="tactical-focus-line" />
            <button
              type="button"
              onClick={onOpenAttachSheet}
              aria-label="Attach photo, Excel, PDF, JSON, or link"
              className="min-h-[44px] min-w-[44px] rounded-full bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 transition-all active:scale-95"
            >
              <Plus className="w-5 h-5" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                const nextVal = e.target.value;
                setInput(nextVal);
                scheduleTextareaResize(nextVal);
              }}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  Date.now() - justPastedAtRef.current > 400
                ) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={
                hasPendingExcel
                  ? 'Tell me what to do with this Excel file...'
                  : `Message ${getShortModelName(model)}...`
              }
              style={{ height: `${TEXTAREA_MIN_H}px` }}
              className="flex-1 bg-transparent py-2 px-1 text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none max-h-[116px] overflow-y-auto overscroll-contain leading-snug"
            />

            <button
              type="button"
              onClick={handleToggleVoiceInput}
              aria-label={isListening ? 'Stop voice input' : 'Voice input'}
              className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                isListening
                  ? 'bg-rose-500/15 text-rose-500 dark:text-rose-400 border border-rose-500/40'
                  : 'text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleSubmit}
              disabled={!isStreaming && !input.trim() && pendingAttachments.length === 0}
              aria-label={isStreaming ? 'Stop generating' : 'Send message'}
              className="tactical-send-btn min-h-[44px] min-w-[44px] rounded-full bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 text-white flex items-center justify-center shrink-0 transition-all active:scale-95"
            >
              {sendPulseNonce > 0 && (
                <span key={sendPulseNonce} aria-hidden="true" className="tactical-send-pulse-ring" />
              )}
              {isStreaming ? (
                <Square className="w-4 h-4 fill-current" />
              ) : (
                <ArrowUp className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }
);

ChatComposer.displayName = 'ChatComposer';
