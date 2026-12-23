import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Fingerprint,
  GitBranch,
  Globe,
  History,
  Layers,
  Lock,
  MoreHorizontal,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  RotateCcw,
  Settings,
  Share,
  Smartphone,
  Snowflake,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AppSettings,
  ChatMessage,
  Conversation,
  MessageAttachment,
  SyntaxThemeId,
} from '../types/chat';
import { estimateConversationTokens, getShortModelName } from '../utils/aiClient';
import { copyTextToClipboard } from '../utils/clipboard';
import { exportImageAttachment } from '../utils/exportUtils';
import { resolveActiveModelPreset } from '../utils/promptPresetUtils';
import { AnimatePresence, motion } from 'motion/react';
import { ArevirSmileyAvatar } from './ArevirSmileyAvatar';
import { ChatComposer, ExternalDraft } from './ChatComposer';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ModelPromptPresetControl } from './ModelPromptPresetControl';
import { ScrollableJsonCard } from './ScrollableJsonCard';
import { ThinkingDrawer } from './ThinkingDrawer';

interface ChatTabProps {
  conversation: Conversation | null;
  settings: AppSettings;
  isStreaming: boolean;
  pendingAttachments: MessageAttachment[];
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onRemovePendingAttachment: (id: string) => void;
  onAddPendingAttachment: (att: MessageAttachment) => void;
  onSendMessage: (text: string) => void;
  onStopStreaming: () => void;
  onRegenerateLast: () => void;
  onEditAndResend: (messageId: string, newText: string) => void;
  onForkFromMessage: (messageId: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onBackToChats: () => void;
  onOpenModelSheet: () => void;
  onOpenAttachSheet: () => void;
  onOpenExportModal: () => void;
  onOpenBuilder: () => void;
  onOpenApkStudio: () => void;
  onOpenJanitorMaker: () => void;
  onOpenEntertainment: () => void;
  onOpenSettings: () => void;
  onLaunchLockScreen?: () => void;
}

const INITIAL_VISIBLE_MESSAGES = 60;

const STARTER_PROMPTS = [
  {
    icon: FileSpreadsheet,
    title: 'Inspect an Excel workbook',
    prompt:
      'Attach any .xlsx/.xls file and ask me to summarize sheets, check totals, find blanks, or convert rows to JSON.',
  },
  {
    icon: Code2,
    title: 'Inspect a JSON payload',
    prompt:
      'Validate this JSON payload, summarize its structure, and generate TypeScript types for it.',
  },
  {
    icon: Globe,
    title: 'Read & summarize a link or PDF',
    prompt:
      'Paste any https:// URL or attach a PDF document and ask me to extract key facts and numbers.',
  },
  {
    icon: Smartphone,
    title: 'Android 15 & Kotlin code',
    prompt:
      'Write a clean Jetpack Compose Edge-to-Edge screen for Android 15 with Material 3 theme.',
  },
];

function stripMarkdownForSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' code block omitted ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatCompactTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K` : String(n);
}

interface MessageRowProps {
  msg: ChatMessage;
  isLastAssistant: boolean;
  isStreamingMsg: boolean;
  isGlobalStreaming: boolean;
  isCopied: boolean;
  isSpeaking: boolean;
  defaultModel: string;
  syntaxTheme: SyntaxThemeId;
  showThinkingByDefault: boolean;
  hideThinkingCompletely: boolean;
  onCopy: (msg: ChatMessage) => void;
  onSpeak: (msg: ChatMessage) => void;
  onEditAndResend: (messageId: string, newText: string) => void;
  onForkFromMessage: (messageId: string) => void;
  onRegenerateLast: () => void;
  onOpenModelSheet: () => void;
  onOpenLightbox: (img: { url: string; name: string }) => void;
}

const MessageRow: React.FC<MessageRowProps> = memo(
  ({
    msg,
    isLastAssistant,
    isStreamingMsg,
    isGlobalStreaming,
    isCopied,
    isSpeaking,
    defaultModel,
    syntaxTheme,
    showThinkingByDefault,
    hideThinkingCompletely,
    onCopy,
    onSpeak,
    onEditAndResend,
    onForkFromMessage,
    onRegenerateLast,
    onOpenModelSheet,
    onOpenLightbox,
  }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [editingText, setEditingText] = useState('');
    const [expandedUserText, setExpandedUserText] = useState(false);
    const [expandedSearchIds, setExpandedSearchIds] = useState<Record<string, boolean>>({});
    const [expandedExcelIds, setExpandedExcelIds] = useState<Record<string, boolean>>({});

    const isUser = msg.role === 'user';
    const rowPerfClass = isStreamingMsg || isEditing ? '' : 'chat-message-item';

    if (isUser) {
      const attachments = msg.attachments || [];
      const images = attachments.filter((a) => a.kind === 'image');
      const codeOrJsonOrPdf = attachments.filter(
        (a) => a.kind === 'json' || a.kind === 'code' || a.kind === 'pdf' || a.kind === 'apk'
      );
      const excels = attachments.filter((a) => a.kind === 'excel');
      const links = attachments.filter((a) => a.kind === 'link');
      const searches = attachments.filter((a) => a.kind === 'websearch');

      return (
        <div className={`flex flex-col items-end gap-2 ${rowPerfClass}`}>
          {images.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2 max-w-[85%]">
              {images.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() =>
                    img.dataUrl && onOpenLightbox({ url: img.dataUrl, name: img.name })
                  }
                  className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#13181E] max-w-[260px] apple-card"
                >
                  <img
                    src={img.dataUrl}
                    alt={img.name}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="max-h-56 w-auto object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          {isEditing ? (
            <div className="w-full max-w-[92%] sm:max-w-[82%] rounded-2xl bg-white dark:bg-[#13181E] border border-[var(--accent-border)] p-3 space-y-2 apple-card">
              <textarea
                value={editingText}
                onChange={(e) => setEditingText(e.target.value)}
                rows={3}
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] p-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent-border)]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="min-h-[36px] px-3 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (editingText.trim()) {
                      onEditAndResend(msg.id, editingText.trim());
                      setIsEditing(false);
                    }
                  }}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-white transition-colors"
                >
                  Save & Resend
                </button>
              </div>
            </div>
          ) : (
            msg.content.trim() && (() => {
              const userTextLines = msg.content.split('\n').length;
              const isLongUserText = msg.content.length > 420 || userTextLines > 8;
              return (
                <div className="tactical-msg-user max-w-[88%] sm:max-w-[78%] rounded-[20px] rounded-tr-md bg-[var(--accent-bubble)] border border-[var(--accent-border)] overflow-hidden text-white shadow-sm">
                  <div
                    className={`px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap break-words ${
                      isLongUserText && !expandedUserText
                        ? 'max-h-44 overflow-y-auto overscroll-contain'
                        : ''
                    }`}
                  >
                    {msg.content}
                  </div>
                  {isLongUserText && (
                    <div className="px-3.5 py-1.5 bg-black/15 border-t border-white/[0.15] flex items-center justify-between gap-3 text-[11px] font-mono text-white/85">
                      <span className="tabular-nums">
                        {userTextLines} lines · {msg.content.length.toLocaleString()} chars
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedUserText((v) => !v)}
                        className="font-sans font-medium text-white hover:opacity-85 flex items-center gap-1"
                      >
                        {expandedUserText ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>Compact</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>Expand</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })()
          )}

          {excels.length > 0 && (
            <div className="w-full max-w-[92%] sm:max-w-[85%] space-y-2">
              {excels.map((att) => {
                const showDetails = Boolean(expandedExcelIds[att.id]);
                return (
                  <div key={att.id} className="space-y-2">
                    {att.excelMeta && (
                      <div className="rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] overflow-hidden apple-card">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedExcelIds((prev) => ({
                              ...prev,
                              [att.id]: !prev[att.id],
                            }))
                          }
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-[#1A2129] transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileSpreadsheet className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                {att.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                {att.excelMeta.sheetCount} sheets ·{' '}
                                {att.excelMeta.totalRows.toLocaleString()} rows detected
                              </div>
                            </div>
                          </div>
                          {showDetails ? (
                            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                        </button>

                        {showDetails && (
                          <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2.5">
                            {att.excelMeta.sheets.map((sheet) => (
                              <div
                                key={sheet.name}
                                className="rounded-lg bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06] p-2.5"
                              >
                                <div className="flex items-center justify-between text-xs font-mono text-[var(--accent-text)] mb-1.5">
                                  <span className="font-semibold truncate">{sheet.name}</span>
                                  <span className="text-slate-500 tabular-nums">
                                    {sheet.rows} rows × {sheet.cols} cols
                                  </span>
                                </div>
                                <div className="space-y-1">
                                  {sheet.columnProfiles.slice(0, 14).map((col) => (
                                    <div
                                      key={col.name}
                                      className="flex items-baseline justify-between gap-2 text-[11px] font-mono"
                                    >
                                      <span className="text-slate-700 dark:text-slate-200 truncate">
                                        {col.name}{' '}
                                        <span className="text-slate-400 dark:text-slate-500">[{col.type}]</span>
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400 truncate text-right">
                                        {col.stats ||
                                          (col.sample
                                            ? `e.g. ${col.sample}`
                                            : `${col.nonEmpty} filled`)}
                                      </span>
                                    </div>
                                  ))}
                                  {sheet.columnProfiles.length > 14 && (
                                    <div className="text-[10px] text-slate-500 font-mono">
                                      +{sheet.columnProfiles.length - 14} more columns
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <ScrollableJsonCard
                      title={att.name}
                      content={att.content || ''}
                      language="csv"
                      syntaxTheme={syntaxTheme}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {codeOrJsonOrPdf.length > 0 && (
            <div className="w-full max-w-[92%] sm:max-w-[85%] space-y-2">
              {codeOrJsonOrPdf.map((att) => (
                <ScrollableJsonCard
                  key={att.id}
                  title={att.name}
                  content={att.content || ''}
                  language={
                    att.kind === 'apk'
                      ? 'xml'
                      : att.kind === 'pdf'
                      ? 'pdf'
                      : att.kind === 'json'
                      ? 'json'
                      : att.name.split('.').pop() || 'text'
                  }
                  isPasted={att.isPasted}
                  pageCount={att.pageCount}
                  defaultCollapsed={true}
                  syntaxTheme={syntaxTheme}
                />
              ))}
            </div>
          )}

          {searches.length > 0 && (
            <div className="w-full max-w-[92%] sm:max-w-[80%] space-y-2">
              {searches.map((att) => {
                const openSearch = Boolean(expandedSearchIds[att.id]);
                const count = att.searchResults?.length || 0;
                return (
                  <div
                    key={att.id}
                    className="rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] overflow-hidden apple-card"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSearchIds((prev) => ({
                          ...prev,
                          [att.id]: !prev[att.id],
                        }))
                      }
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-[#1A2129] transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Globe className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                          {att.name.startsWith('Web Search: ')
                            ? `Searched "${att.name.slice('Web Search: '.length)}" · ${count} sources`
                            : `Live Web Search · ${count} sources`}
                        </span>
                      </div>
                      {openSearch ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      )}
                    </button>
                    {openSearch && att.searchResults && (
                      <div className="divide-y divide-slate-200/80 dark:divide-white/[0.06] border-t border-slate-200/80 dark:border-white/[0.06]">
                        {att.searchResults.map((r, i) => (
                          <a
                            key={i}
                            href={r.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                          >
                            <div className="text-xs font-medium text-[var(--accent-text)] truncate">
                              {r.title}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 truncate">
                              {r.source}
                            </div>
                            {r.snippet && (
                              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">
                                {r.snippet}
                              </p>
                            )}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {links.length > 0 && (
            <div className="w-full max-w-[92%] sm:max-w-[80%] space-y-2">
              {links.map((att) => (
                <div
                  key={att.id}
                  className="rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] overflow-hidden apple-card"
                >
                  <a
                    href={att.linkMeta?.finalUrl || att.linkMeta?.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-[#1A2129] transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Globe className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {att.linkMeta?.title || att.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
                          {att.linkMeta?.siteName}
                          {att.linkMeta?.error
                            ? ` · ${att.linkMeta.error}`
                            : att.linkMeta?.charCount
                            ? ` · ${att.linkMeta.charCount.toLocaleString()} chars read`
                            : ''}
                        </div>
                      </div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </a>

                  {att.linkMeta?.images && att.linkMeta.images.length > 0 && (
                    <div className="px-3 pb-2.5 pt-1 flex gap-2 overflow-x-auto border-t border-slate-200/80 dark:border-white/[0.06]">
                      {att.linkMeta.images.map((img, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() =>
                            onOpenLightbox({ url: img.url, name: img.alt || 'Web image' })
                          }
                          className="w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-[#0B0E11] shrink-0"
                        >
                          <img
                            src={img.url}
                            alt={img.alt}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.currentTarget.parentElement as HTMLElement).style.display = 'none';
                            }}
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 px-1 text-[11px] text-slate-500">
            <span className="tabular-nums">{formatTime(msg.timestamp)}</span>
            {!isGlobalStreaming && !isEditing && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditingText(msg.content);
                    setIsEditing(true);
                  }}
                  title="Edit & resend"
                  className="p-1 rounded text-slate-400 hover:text-slate-900 dark:text-slate-500 dark:hover:text-slate-200 transition-colors"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onForkFromMessage(msg.id)}
                  title="Fork conversation from here"
                  className="p-1 rounded text-slate-400 hover:text-slate-900 dark:text-slate-500 dark:hover:text-slate-200 transition-colors"
                >
                  <GitBranch className="w-3 h-3" />
                </button>
              </>
            )}
          </div>
        </div>
      );
    }

    // Assistant Message
    const assistantImages = (msg.attachments || []).filter(
      (a) => a.kind === 'image' && a.dataUrl
    );
    const activeModelId = msg.model || defaultModel;

    return (
      <div className={`flex flex-col items-start ${rowPerfClass}`}>
        <div className="flex flex-wrap items-center gap-2 mb-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono font-medium text-slate-800 dark:text-slate-200" title={activeModelId}>
            {getShortModelName(activeModelId)}
          </span>
          {msg.profileName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500 dark:text-slate-400">{msg.profileName}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{formatTime(msg.timestamp)}</span>
        </div>

        <div className="w-full space-y-3">
          {msg.thinking && (
            <ThinkingDrawer
              thinking={msg.thinking}
              isStreaming={isStreamingMsg}
              defaultOpen={showThinkingByDefault}
              hideCompletely={hideThinkingCompletely}
            />
          )}

          {assistantImages.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {assistantImages.map((img) => (
                <div
                  key={img.id}
                  className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#13181E] max-w-full sm:max-w-[360px] apple-card"
                >
                  <button
                    type="button"
                    onClick={() =>
                      img.dataUrl && onOpenLightbox({ url: img.dataUrl, name: img.name })
                    }
                    className="block w-full bg-slate-100 dark:bg-[#0B0E11]"
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.name}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="max-h-96 w-auto max-w-full object-contain mx-auto"
                    />
                  </button>
                  <div className="px-3 py-2 border-t border-slate-200/80 dark:border-white/[0.06] flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {img.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        img.dataUrl && exportImageAttachment(img.dataUrl, img.name)
                      }
                      className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] text-xs font-medium text-[var(--accent-text)] flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {msg.error ? (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-4 py-3 text-sm text-rose-800 dark:text-rose-200 space-y-2.5">
              <div>{msg.error}</div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenModelSheet}
                  className="min-h-[34px] px-3 rounded-lg bg-slate-900/10 dark:bg-white/10 hover:bg-slate-900/15 dark:hover:bg-white/15 text-xs font-medium text-slate-900 dark:text-white transition-colors"
                >
                  Switch API Profile
                </button>
                {isLastAssistant && !isGlobalStreaming && (
                  <button
                    type="button"
                    onClick={onRegenerateLast}
                    className="min-h-[34px] px-3 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry Here</span>
                  </button>
                )}
              </div>
            </div>
          ) : msg.content ? (
            <div className="tactical-msg-assistant w-full">
              <MarkdownRenderer
                content={msg.content}
                syntaxTheme={syntaxTheme}
                isStreaming={isStreamingMsg}
              />
            </div>
          ) : assistantImages.length > 0 ? null : isStreamingMsg ? (
            <div
              className="inline-flex items-center gap-2.5 rounded-2xl bg-white dark:bg-[#13181E]/90 border border-[var(--accent-border)] px-3.5 py-2.5 text-xs text-[var(--accent-text)] apple-card"
              style={{ boxShadow: '0 0 20px var(--accent-glow)' }}
            >
              <ArevirSmileyAvatar mode="thinking" size="xs" />
              <span className="font-medium tracking-wide">Thinking</span>
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                <motion.span
                  animate={{ y: [0, -3, 0], opacity: [0.35, 1, 0.35] }}
                  transition={{ duration: 0.9, repeat: Infinity, delay: 0 }}
                  className="w-1.5 h-1.5 rounded-full bg-[var(--accent-solid)]"
                />
                <motion.span
                  animate={{ y: [0, -3, 0], opacity: [0.35, 1, 0.35] }}
                  transition={{ duration: 0.9, repeat: Infinity, delay: 0.2 }}
                  className="w-1.5 h-1.5 rounded-full bg-[var(--accent-text)]"
                />
                <motion.span
                  animate={{ y: [0, -3, 0], opacity: [0.35, 1, 0.35] }}
                  transition={{ duration: 0.9, repeat: Infinity, delay: 0.4 }}
                  className="w-1.5 h-1.5 rounded-full bg-[var(--accent-solid)] opacity-75"
                />
              </span>
            </div>
          ) : (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 space-y-2">
              <div>
                No response text received from{' '}
                <span className="font-mono">{getShortModelName(activeModelId)}</span>. If you
                attached a picture, this model may not be able to see images.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenModelSheet}
                  className="min-h-[32px] px-3 rounded-lg bg-slate-900/10 dark:bg-white/10 hover:bg-slate-900/15 dark:hover:bg-white/15 text-xs font-medium text-slate-900 dark:text-white"
                >
                  Switch API / Picture Model
                </button>
                {isLastAssistant && !isGlobalStreaming && (
                  <button
                    type="button"
                    onClick={onRegenerateLast}
                    className="min-h-[32px] px-3 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-white flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {(msg.content || assistantImages.length > 0) && !isStreamingMsg && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => onCopy(msg)}
                className="min-h-[36px] px-2.5 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06] flex items-center gap-1.5 transition-colors"
              >
                {isCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span className="text-[var(--accent-text)] font-medium">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onSpeak(msg)}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs flex items-center gap-1.5 transition-colors ${
                  isSpeaking
                    ? 'text-[var(--accent-text)] bg-[var(--accent-soft)]'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06]'
                }`}
              >
                {isSpeaking ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Read</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onForkFromMessage(msg.id)}
                className="min-h-[36px] px-2.5 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06] flex items-center gap-1.5 transition-colors"
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>Fork</span>
              </button>

              {isLastAssistant && (
                <button
                  type="button"
                  onClick={onRegenerateLast}
                  className="min-h-[36px] px-2.5 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06] flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Regenerate</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

MessageRow.displayName = 'MessageRow';

export const ChatTab: React.FC<ChatTabProps> = memo(
  ({
    conversation,
    settings,
    isStreaming,
    pendingAttachments,
    sidebarCollapsed = false,
    onToggleSidebar,
    onRemovePendingAttachment,
    onAddPendingAttachment,
    onSendMessage,
    onStopStreaming,
    onRegenerateLast,
    onEditAndResend,
    onForkFromMessage,
    onUpdateSettings,
    onBackToChats,
    onOpenModelSheet,
    onOpenAttachSheet,
    onOpenExportModal,
    onOpenBuilder,
    onOpenApkStudio,
    onOpenJanitorMaker,
    onOpenEntertainment,
    onOpenSettings,
    onLaunchLockScreen,
  }) => {
    const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
    const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
    const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
    const [externalDraft, setExternalDraft] = useState<ExternalDraft | null>(null);
    const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_MESSAGES);
    const [showScrollDown, setShowScrollDown] = useState(false);
    const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
    const [presetModalOpen, setPresetModalOpen] = useState(false);

    const activeModelPreset = useMemo(
      () => resolveActiveModelPreset(settings, settings.model),
      [settings]
    );

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const streamContentRef = useRef<HTMLDivElement>(null);
    const scrollEndRef = useRef<HTMLDivElement>(null);
    const headerMenuRef = useRef<HTMLDivElement>(null);
    const isNearBottomRef = useRef(true);

    const messages = useMemo(() => conversation?.messages || [], [conversation?.messages]);

    // Reset visible message window when switching conversations
    useEffect(() => {
      setVisibleCount(INITIAL_VISIBLE_MESSAGES);
      isNearBottomRef.current = true;
      setShowScrollDown(false);
      setHeaderMenuOpen(false);
    }, [conversation?.id]);

    useEffect(() => {
      if (!headerMenuOpen) return;
      const handleOutside = (e: MouseEvent) => {
        if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
          setHeaderMenuOpen(false);
        }
      };
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }, [headerMenuOpen]);

    const hiddenCount = Math.max(0, messages.length - visibleCount);
    const visibleMessages = useMemo(
      () => (hiddenCount > 0 ? messages.slice(hiddenCount) : messages),
      [messages, hiddenCount]
    );

    const activeProfile = useMemo(
      () => settings.profiles.find((p) => p.id === settings.activeProfileId) || null,
      [settings.profiles, settings.activeProfileId]
    );

    const lastMessage = messages[messages.length - 1];

    // Compute full conversation token count only when settled or message count changes;
    // during active streaming, estimate incrementally in O(1) so frames stay 60fps.
    const baselineConvTokens = useMemo(() => {
      if (!conversation) return 0;
      if (isStreaming && messages.length > 0) {
        const withoutLast = { ...conversation, messages: messages.slice(0, -1) };
        return estimateConversationTokens(withoutLast, settings, '');
      }
      return estimateConversationTokens(conversation, settings, '');
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [conversation?.id, messages.length, isStreaming, settings]);

    const estimatedUsedTokens = isStreaming
      ? baselineConvTokens + Math.ceil((lastMessage?.content?.length || 0) / 3.8)
      : baselineConvTokens;

    const contextLimit = settings.contextWindowTokens || 128000;
    const contextPercent = Math.min(100, Math.round((estimatedUsedTokens / contextLimit) * 100));

    const handleScroll = useCallback(() => {
      const el = scrollContainerRef.current;
      if (!el) return;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      const near = distFromBottom < 140;
      isNearBottomRef.current = near;
      setShowScrollDown(!near && el.scrollHeight - el.clientHeight > 220);
    }, []);

    const handleJumpToBottom = useCallback(() => {
      isNearBottomRef.current = true;
      setShowScrollDown(false);
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, []);

    // Scroll smoothly as new messages arrive or ResizeObserver detects smooth streaming growth
    useEffect(() => {
      const scrollEl = scrollContainerRef.current;
      const contentEl = streamContentRef.current;
      if (!scrollEl || !contentEl || !isStreaming || typeof ResizeObserver === 'undefined') {
        return;
      }
      const ro = new ResizeObserver(() => {
        if (isNearBottomRef.current) {
          scrollEl.scrollTop = scrollEl.scrollHeight;
        }
      });
      ro.observe(contentEl);
      return () => ro.disconnect();
    }, [isStreaming, conversation?.id]);

    useEffect(() => {
      if (!isNearBottomRef.current) return;
      if (isStreaming) {
        const scrollEl = scrollContainerRef.current;
        if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
      } else {
        scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }, [messages.length, isStreaming]);

    useEffect(() => {
      return () => {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      };
    }, []);

    const handleCopyMessage = useCallback(async (msg: ChatMessage) => {
      const ok = await copyTextToClipboard(msg.content);
      if (ok) {
        setCopiedMsgId(msg.id);
        setTimeout(() => setCopiedMsgId(null), 1800);
      }
    }, []);

    const handleSpeakMessage = useCallback(
      (msg: ChatMessage) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          return;
        }
        window.speechSynthesis.cancel();
        if (speakingMsgId === msg.id) {
          setSpeakingMsgId(null);
          return;
        }
        const clean = stripMarkdownForSpeech(msg.content);
        if (!clean) return;
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.onend = () => setSpeakingMsgId(null);
        utterance.onerror = () => setSpeakingMsgId(null);
        setSpeakingMsgId(msg.id);
        window.speechSynthesis.speak(utterance);
      },
      [speakingMsgId]
    );

    const handleToggleWebSearch = useCallback(() => {
      onUpdateSettings({ webSearchEnabled: !settings.webSearchEnabled });
    }, [onUpdateSettings, settings.webSearchEnabled]);

    const handleSelectSystemPrompt = useCallback(
      (systemPrompt: string) => {
        onUpdateSettings({ systemPrompt });
      },
      [onUpdateSettings]
    );

    const handleSendFromComposer = useCallback(
      (text: string) => {
        isNearBottomRef.current = true;
        onSendMessage(text);
      },
      [onSendMessage]
    );

    const hasActiveMemory = Boolean(conversation?.memory || settings.globalMemory);

    return (
      <div className="tactical-transparent-bg flex flex-col h-full bg-[#F5F6F8] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 transition-colors duration-200 relative">
        {/* Top Bar — Decluttered & Apple-crisp */}
        <header className="sticky top-0 z-20 px-3 sm:px-4 pt-safe bg-white/85 dark:bg-[#0B0E11]/88 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/[0.06] shrink-0">
          <div className="min-h-[56px] py-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onBackToChats}
                className="lg:hidden min-h-[42px] px-1.5 -ml-1 rounded-xl text-sm font-medium text-[var(--accent-text)] hover:opacity-80 flex items-center gap-0.5 whitespace-nowrap shrink-0 transition-opacity"
              >
                <ChevronLeft className="w-5 h-5" />
                <span>Chats</span>
              </button>

              {onToggleSidebar && (
                <button
                  type="button"
                  onClick={onToggleSidebar}
                  aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
                  title={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
                  className="hidden lg:flex min-h-[38px] min-w-[38px] rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 items-center justify-center transition-colors apple-card"
                >
                  {sidebarCollapsed ? (
                    <PanelLeftOpen className="w-4 h-4" />
                  ) : (
                    <PanelLeftClose className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            <div className="flex-1 min-w-0 flex items-center justify-center md:flex-col md:items-start">
              <div className="flex items-center gap-2 max-w-full">
                <ArevirSmileyAvatar
                  mode={isStreaming ? 'thinking' : 'idle'}
                  size="xs"
                  className="shrink-0"
                />
                <span className="hidden md:inline font-display raster-brand text-sm sm:text-base font-bold tracking-tight whitespace-nowrap text-slate-900 dark:text-white">
                  ArevirVan <span className="text-[var(--accent-text)]">AI</span>
                </span>
                {settings.tacticalMetalMode && (
                  <span className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/40 text-[9px] font-mono font-bold tracking-widest text-red-400">
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-red-500 shadow-[0_0_6px_#ef4444]"
                      style={{ animation: 'tactical-live-dot 1.4s ease-in-out infinite' }}
                    />
                    LIVE
                  </span>
                )}
              </div>
              <div className="hidden md:flex items-center gap-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap max-w-full overflow-hidden mt-0.5">
                {conversation && conversation.messages.length > 0 && (
                  <>
                    <span className="truncate max-w-[140px] lg:max-w-[220px] text-slate-700 dark:text-slate-300 font-sans font-medium">
                      {conversation.title}
                    </span>
                    <span aria-hidden="true" className="shrink-0">
                      ·
                    </span>
                  </>
                )}
                <span className="truncate max-w-[100px] lg:max-w-[130px]">
                  {activeProfile ? activeProfile.name : 'Default API'}
                </span>
                <span aria-hidden="true" className="shrink-0">
                  ·
                </span>
                <span
                  className={`tabular-nums shrink-0 ${
                    contextPercent >= 80
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {formatCompactTokens(estimatedUsedTokens)}/{formatCompactTokens(contextLimit)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = !settings.tacticalMetalMode;
                  onUpdateSettings(
                    next
                      ? { tacticalMetalMode: true, themeMode: 'dark', rasterWhiteMode: false }
                      : { tacticalMetalMode: false }
                  );
                }}
                aria-label="Toggle Tactical Metal HUD"
                title={
                  settings.tacticalMetalMode
                    ? 'Tactical Metal HUD: ON (tap to disable)'
                    : 'Turn ON Tactical Metal HUD across whole app'
                }
                className={`min-h-[38px] min-w-[38px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl border flex items-center justify-center transition-all active:scale-95 apple-card ${
                  settings.tacticalMetalMode
                    ? 'bg-red-500/20 border-red-500/60 text-red-400 shadow-[0_0_14px_rgba(239,68,68,0.35)]'
                    : 'bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border-slate-200/90 dark:border-white/[0.08] text-slate-500 dark:text-slate-300'
                }`}
              >
                <Fingerprint className="w-4 h-4" />
              </button>

              <ModelPromptPresetControl
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                workspaceLabel="Chat"
                compact
                controlledOpen={presetModalOpen}
                onControlledOpenChange={setPresetModalOpen}
              />

              <button
                type="button"
                onClick={onOpenModelSheet}
                title={settings.model}
                className="min-h-[38px] sm:min-h-[40px] px-3 rounded-full bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-[11px] sm:text-xs font-mono font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 max-w-[130px] sm:max-w-[220px] transition-colors apple-card"
              >
                <span className="truncate">{getShortModelName(settings.model)}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              <div className="relative" ref={headerMenuRef}>
                <button
                  type="button"
                  onClick={() => setHeaderMenuOpen((v) => !v)}
                  aria-label="More actions"
                  title="App Builder, Creator, Export & Memory"
                  className={`min-h-[38px] min-w-[38px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl border flex items-center justify-center transition-colors apple-card ${
                    headerMenuOpen
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                      : 'bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border-slate-200/90 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                <AnimatePresence>
                  {headerMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -4 }}
                      transition={{ duration: 0.14 }}
                      className="absolute right-0 mt-2 w-56 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] shadow-xl p-1.5 z-40 apple-card"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          onOpenBuilder();
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2.5 transition-colors"
                      >
                        <Sparkles className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                        <span className="flex-1">App Builder &amp; Preview</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          onOpenApkStudio();
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2.5 transition-colors"
                      >
                        <Package className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                        <span className="flex-1">APK Viewer &amp; Editor</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          onOpenJanitorMaker();
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2.5 transition-colors"
                      >
                        <Bot className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                        <span className="flex-1">Creator Studio</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          onOpenEntertainment();
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2.5 transition-colors"
                      >
                        <Clapperboard className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                        <span className="flex-1">Entertainment Radar</span>
                      </button>

                      {conversation && conversation.messages.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            onOpenExportModal();
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2.5 transition-colors"
                        >
                          <Share className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                          <span className="flex-1">Export Chat</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSettings({
                            rasterWhiteMode: !settings.rasterWhiteMode,
                          });
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          <Layers className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                          <span>Raster White UI</span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {settings.rasterWhiteMode ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSettings({
                            frostSkatersMode: !settings.frostSkatersMode,
                          });
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          <Snowflake className="w-4 h-4 text-sky-500 dark:text-sky-300 shrink-0" />
                          <span>Frost &amp; Skaters</span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {settings.frostSkatersMode ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const next = !settings.tacticalMetalMode;
                          onUpdateSettings(
                            next
                              ? { tacticalMetalMode: true, themeMode: 'dark', rasterWhiteMode: false }
                              : { tacticalMetalMode: false }
                          );
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          <Fingerprint className="w-4 h-4 text-red-500 dark:text-red-400 shrink-0" />
                          <span>Tactical Metal</span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {settings.tacticalMetalMode ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      {onLaunchLockScreen && (
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            onLaunchLockScreen();
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2.5 transition-colors"
                        >
                          <span className="flex items-center gap-2.5">
                            <Lock className="w-4 h-4 text-red-500 dark:text-red-400 shrink-0" />
                            <span>Lock Screen</span>
                          </span>
                          <span className="text-[10px] font-mono text-red-400">
                            OPEN
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          onOpenSettings();
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          <Brain className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                          <span>Memory &amp; API</span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {hasActiveMemory ? 'Active' : 'Off'}
                        </span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Open Settings"
                className="lg:hidden min-h-[38px] min-w-[38px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors apple-card"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Context window thin progress bar */}
          <div className="h-[2px] w-full bg-slate-200/80 dark:bg-white/[0.04] overflow-hidden -mx-3 sm:-mx-4 px-3 sm:px-4">
            <div
              className={`h-full transition-all duration-300 ${
                contextPercent >= 80 ? 'bg-amber-400' : 'bg-[var(--accent-solid)] opacity-80'
              }`}
              style={{ width: `${contextPercent}%` }}
            />
          </div>
        </header>

        {/* Message Stream */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto px-3 sm:px-6 py-4"
        >
          {messages.length === 0 ? (
            <div className="relative max-w-xl mx-auto py-8 sm:py-12 flex flex-col items-center text-center">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full ambient-hero-glow opacity-55 blur-2xl"
              />
              <ArevirSmileyAvatar mode="hero" size="lg" className="mb-4 relative z-10" />
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight relative z-10">
                <span className="text-slate-900 dark:text-white">ArevirVan </span>
                <span className="text-[var(--accent-text)]">AI</span>
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-md">
                <span className="font-mono text-[var(--accent-text)] font-medium" title={settings.model}>
                  {getShortModelName(settings.model)}
                </span>
                <span className="text-slate-400 dark:text-slate-500"> · </span>
                <span className="capitalize text-slate-700 dark:text-slate-300">{settings.thinkingEffort} thinking</span>
                {activeProfile && (
                  <>
                    <span className="text-slate-400 dark:text-slate-500"> · </span>
                    <span className="text-slate-700 dark:text-slate-300">{activeProfile.name}</span>
                  </>
                )}
                {!settings.apiKey && (
                  <>
                    {' '}
                    ·{' '}
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="text-amber-600 dark:text-amber-400 hover:underline underline-offset-2 font-medium"
                    >
                      Add API Key in Settings
                    </button>
                  </>
                )}
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onOpenAttachSheet}
                  className="min-h-[38px] px-3.5 rounded-full bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-semibold text-[var(--accent-text)] transition-all active:scale-[0.98] apple-card"
                >
                  Attach Excel / PDF / Photo
                </button>
                <button
                  type="button"
                  onClick={onOpenModelSheet}
                  className="min-h-[38px] px-3.5 rounded-full bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 transition-all active:scale-[0.98] apple-card"
                >
                  Switch API / Model
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full mt-7 text-left">
                {STARTER_PROMPTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() =>
                        setExternalDraft({ text: item.prompt, nonce: Date.now() })
                      }
                      className="group rounded-2xl bg-white dark:bg-[#13181E] hover:bg-slate-50/90 dark:hover:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-3.5 transition-all active:scale-[0.985] text-left apple-card flex items-start gap-3"
                    >
                      <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {item.title}
                          </div>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {item.prompt}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div ref={streamContentRef} className="max-w-3xl mx-auto space-y-6">
              {hiddenCount > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 py-1">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 40)}
                    className="min-h-[36px] px-3.5 rounded-full bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-colors apple-card"
                  >
                    <History className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>Show earlier (+{Math.min(40, hiddenCount)} of {hiddenCount} hidden)</span>
                  </button>
                  {hiddenCount > 40 && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount(messages.length)}
                      className="min-h-[36px] px-3 rounded-full bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-[var(--accent-text)] transition-colors apple-card"
                    >
                      Show all
                    </button>
                  )}
                </div>
              )}

              {visibleMessages.map((msg, idx) => {
                const isLastAssistant =
                  msg.role === 'assistant' && idx === visibleMessages.length - 1;
                return (
                  <MessageRow
                    key={msg.id}
                    msg={msg}
                    isLastAssistant={isLastAssistant}
                    isStreamingMsg={isStreaming && isLastAssistant}
                    isGlobalStreaming={isStreaming}
                    isCopied={copiedMsgId === msg.id}
                    isSpeaking={speakingMsgId === msg.id}
                    defaultModel={settings.model}
                    syntaxTheme={settings.syntaxTheme}
                    showThinkingByDefault={settings.showThinkingByDefault}
                    hideThinkingCompletely={settings.hideThinkingCompletely}
                    onCopy={handleCopyMessage}
                    onSpeak={handleSpeakMessage}
                    onEditAndResend={onEditAndResend}
                    onForkFromMessage={onForkFromMessage}
                    onRegenerateLast={onRegenerateLast}
                    onOpenModelSheet={onOpenModelSheet}
                    onOpenLightbox={setLightboxImage}
                  />
                );
              })}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>

        {/* Floating Jump-to-Bottom Button */}
        <AnimatePresence>
          {showScrollDown && messages.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.9 }}
              transition={{ duration: 0.16 }}
              className="pointer-events-none absolute right-4 sm:right-8 bottom-[132px] z-20"
            >
              <button
                type="button"
                onClick={handleJumpToBottom}
                aria-label="Scroll to latest message"
                className="pointer-events-auto min-h-[40px] min-w-[40px] rounded-full bg-white/95 dark:bg-[#1A2129]/95 backdrop-blur-md border border-slate-200/90 dark:border-white/[0.12] text-slate-700 dark:text-slate-200 hover:text-[var(--accent-text)] shadow-lg flex items-center justify-center transition-all active:scale-95"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Isolated Composer — typing never re-renders message history */}
        <ChatComposer
          model={settings.model}
          isStreaming={isStreaming}
          webSearchEnabled={settings.webSearchEnabled}
          systemPrompt={settings.systemPrompt}
          promptPresets={settings.promptPresets}
          pendingAttachments={pendingAttachments}
          externalDraft={externalDraft}
          onRemovePendingAttachment={onRemovePendingAttachment}
          onAddPendingAttachment={onAddPendingAttachment}
          onSendMessage={handleSendFromComposer}
          onStopStreaming={onStopStreaming}
          onToggleWebSearch={handleToggleWebSearch}
          onSelectSystemPrompt={handleSelectSystemPrompt}
          onOpenAttachSheet={onOpenAttachSheet}
          presetEnabled={activeModelPreset.enabled}
          presetTestStatus={activeModelPreset.config.lastTestStatus}
          presetName={activeModelPreset.preset?.name}
          onOpenPresetTester={() => setPresetModalOpen(true)}
        />

        {/* Image Lightbox */}
        {lightboxImage && (
          <div
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          >
            <div className="w-full max-w-3xl flex items-center justify-between mb-3">
              <span className="text-xs font-mono text-slate-300 truncate">
                {lightboxImage.name}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    exportImageAttachment(lightboxImage.url, lightboxImage.name);
                  }}
                  className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-white flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  <span>Save Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              referrerPolicy="no-referrer"
              className="max-h-[80dvh] max-w-full rounded-2xl object-contain"
            />
          </div>
        )}
      </div>
    );
  }
);

ChatTab.displayName = 'ChatTab';
