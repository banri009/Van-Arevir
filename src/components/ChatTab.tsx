import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  GitBranch,
  Globe,
  History,
  Pencil,
  RotateCcw,
  Settings,
  Share,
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
import { exportImageAttachment } from '../utils/exportUtils';
import { ChatComposer, ExternalDraft } from './ChatComposer';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ScrollableJsonCard } from './ScrollableJsonCard';
import { ThinkingDrawer } from './ThinkingDrawer';

interface ChatTabProps {
  conversation: Conversation | null;
  settings: AppSettings;
  isStreaming: boolean;
  pendingAttachments: MessageAttachment[];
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
  onOpenJanitorMaker: () => void;
  onOpenSettings: () => void;
}

const INITIAL_VISIBLE_MESSAGES = 60;

const STARTER_PROMPTS = [
  {
    title: 'Inspect an Excel workbook',
    prompt:
      'Attach any .xlsx/.xls file and ask me to summarize sheets, check totals, find blanks, or convert rows to JSON.',
  },
  {
    title: 'Inspect a JSON payload',
    prompt:
      'Validate this JSON payload, summarize its structure, and generate TypeScript types for it.',
  },
  {
    title: 'Read & summarize a link or PDF',
    prompt:
      'Paste any https:// URL or attach a PDF document and ask me to extract key facts and numbers.',
  },
  {
    title: 'Android 15 & Kotlin code',
    prompt:
      'Write a clean Jetpack Compose Edge-to-Edge screen for Android 15 with Material 3 dark theme.',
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
        (a) => a.kind === 'json' || a.kind === 'code' || a.kind === 'pdf'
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
                  className="rounded-2xl overflow-hidden border border-white/[0.1] bg-[#13181E] max-w-[260px]"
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
            <div className="w-full max-w-[92%] sm:max-w-[82%] rounded-2xl bg-[#13181E] border border-emerald-500/40 p-3 space-y-2">
              <textarea
                value={editingText}
                onChange={(e) => setEditingText(e.target.value)}
                rows={3}
                className="w-full rounded-xl bg-[#0B0E11] border border-white/[0.08] p-2.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-500/50"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="min-h-[36px] px-3 rounded-lg bg-white/[0.06] text-xs text-slate-300 hover:text-white"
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
                  className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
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
                <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl rounded-tr-sm bg-[#0D5C43] border border-emerald-500/25 overflow-hidden text-slate-50">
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
                    <div className="px-3.5 py-1.5 bg-black/20 border-t border-white/[0.1] flex items-center justify-between gap-3 text-[11px] font-mono text-emerald-100/80">
                      <span className="tabular-nums">
                        {userTextLines} lines · {msg.content.length.toLocaleString()} chars
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedUserText((v) => !v)}
                        className="font-sans font-medium text-emerald-200 hover:text-white flex items-center gap-1"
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
                      <div className="rounded-xl bg-[#13181E] border border-white/[0.08] overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedExcelIds((prev) => ({
                              ...prev,
                              [att.id]: !prev[att.id],
                            }))
                          }
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#1A2129] transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-100 truncate">
                                {att.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 truncate">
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
                          <div className="px-3.5 pb-3 pt-1 border-t border-white/[0.06] space-y-2.5">
                            {att.excelMeta.sheets.map((sheet) => (
                              <div
                                key={sheet.name}
                                className="rounded-lg bg-[#0B0E11] border border-white/[0.06] p-2.5"
                              >
                                <div className="flex items-center justify-between text-xs font-mono text-emerald-400 mb-1.5">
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
                                      <span className="text-slate-200 truncate">
                                        {col.name}{' '}
                                        <span className="text-slate-500">[{col.type}]</span>
                                      </span>
                                      <span className="text-slate-400 truncate text-right">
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
                    att.kind === 'pdf'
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
                    className="rounded-xl bg-[#13181E] border border-white/[0.08] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSearchIds((prev) => ({
                          ...prev,
                          [att.id]: !prev[att.id],
                        }))
                      }
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#1A2129] transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="text-xs font-medium text-slate-200 truncate">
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
                      <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                        {att.searchResults.map((r, i) => (
                          <a
                            key={i}
                            href={r.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block px-3.5 py-2 hover:bg-white/[0.04]"
                          >
                            <div className="text-xs font-medium text-emerald-300 truncate">
                              {r.title}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 truncate">
                              {r.source}
                            </div>
                            {r.snippet && (
                              <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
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
                  className="rounded-xl bg-[#13181E] border border-white/[0.08] overflow-hidden"
                >
                  <a
                    href={att.linkMeta?.finalUrl || att.linkMeta?.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-[#1A2129] transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {att.linkMeta?.title || att.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate font-mono">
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
                    <div className="px-3 pb-2.5 pt-1 flex gap-2 overflow-x-auto border-t border-white/[0.06]">
                      {att.linkMeta.images.map((img, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() =>
                            onOpenLightbox({ url: img.url, name: img.alt || 'Web image' })
                          }
                          className="w-16 h-16 rounded-lg overflow-hidden border border-white/[0.1] bg-[#0B0E11] shrink-0"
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
                  className="p-1 rounded text-slate-500 hover:text-slate-200 transition-colors"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onForkFromMessage(msg.id)}
                  title="Fork conversation from here"
                  className="p-1 rounded text-slate-500 hover:text-slate-200 transition-colors"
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
        <div className="flex flex-wrap items-center gap-2 mb-2 text-xs text-slate-400">
          <span className="w-5 h-5 rounded-md bg-emerald-600/20 border border-emerald-500/30 text-emerald-400 font-display font-bold text-[11px] flex items-center justify-center">
            A
          </span>
          <span className="font-mono font-medium text-slate-200" title={activeModelId}>
            {getShortModelName(activeModelId)}
          </span>
          {msg.profileName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-400">{msg.profileName}</span>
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
                  className="rounded-2xl overflow-hidden border border-white/[0.1] bg-[#13181E] max-w-full sm:max-w-[360px]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      img.dataUrl && onOpenLightbox({ url: img.dataUrl, name: img.name })
                    }
                    className="block w-full bg-[#0B0E11]"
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
                  <div className="px-3 py-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-slate-400 truncate">
                      {img.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        img.dataUrl && exportImageAttachment(img.dataUrl, img.name)
                      }
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#1A2129] hover:bg-[#232D38] text-xs font-medium text-emerald-400 flex items-center gap-1.5 shrink-0"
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
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-4 py-3 text-sm text-rose-200 space-y-2.5">
              <div>{msg.error}</div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenModelSheet}
                  className="min-h-[34px] px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors"
                >
                  Switch API Profile
                </button>
                {isLastAssistant && !isGlobalStreaming && (
                  <button
                    type="button"
                    onClick={onRegenerateLast}
                    className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry Here</span>
                  </button>
                )}
              </div>
            </div>
          ) : msg.content ? (
            <MarkdownRenderer
              content={msg.content}
              syntaxTheme={syntaxTheme}
              isStreaming={isStreamingMsg}
            />
          ) : assistantImages.length > 0 ? null : isStreamingMsg ? (
            <div className="flex items-center gap-2 py-2 text-xs text-slate-400">
              <span className="inline-block w-1.5 h-4 bg-emerald-400 animate-pulse rounded-sm" />
              <span>Generating response...</span>
            </div>
          ) : (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 text-xs text-amber-200 space-y-2">
              <div>
                No response text received from{' '}
                <span className="font-mono">{getShortModelName(activeModelId)}</span>. If you
                attached a picture, this model may not be able to see images.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenModelSheet}
                  className="min-h-[32px] px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white"
                >
                  Switch API / Picture Model
                </button>
                {isLastAssistant && !isGlobalStreaming && (
                  <button
                    type="button"
                    onClick={onRegenerateLast}
                    className="min-h-[32px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white flex items-center gap-1"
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
                className="min-h-[36px] px-2.5 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-white/[0.06] flex items-center gap-1.5 transition-colors"
              >
                {isCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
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
                    ? 'text-emerald-400 bg-emerald-500/10'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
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
                className="min-h-[36px] px-2.5 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-white/[0.06] flex items-center gap-1.5 transition-colors"
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>Fork</span>
              </button>

              {isLastAssistant && (
                <button
                  type="button"
                  onClick={onRegenerateLast}
                  className="min-h-[36px] px-2.5 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-white/[0.06] flex items-center gap-1.5 transition-colors"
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
    onOpenJanitorMaker,
    onOpenSettings,
  }) => {
    const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
    const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
    const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
    const [externalDraft, setExternalDraft] = useState<ExternalDraft | null>(null);
    const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_MESSAGES);

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const streamContentRef = useRef<HTMLDivElement>(null);
    const scrollEndRef = useRef<HTMLDivElement>(null);
    const isNearBottomRef = useRef(true);

    const messages = useMemo(() => conversation?.messages || [], [conversation?.messages]);

    // Reset visible message window when switching conversations
    useEffect(() => {
      setVisibleCount(INITIAL_VISIBLE_MESSAGES);
      isNearBottomRef.current = true;
    }, [conversation?.id]);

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
      isNearBottomRef.current = distFromBottom < 140;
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
      try {
        await navigator.clipboard.writeText(msg.content);
        setCopiedMsgId(msg.id);
        setTimeout(() => setCopiedMsgId(null), 1800);
      } catch {
        // ignore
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

    return (
      <div className="flex flex-col h-full bg-[#0B0E11] text-slate-100">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 px-3 sm:px-4 pt-safe bg-[#0B0E11]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
          <div className="h-14 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBackToChats}
              className="lg:hidden min-h-[44px] px-2 -ml-1 rounded-xl text-sm font-medium text-emerald-400 hover:text-emerald-300 flex items-center gap-0.5 whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
              <span>Chats</span>
            </button>

            <div className="flex-1 min-w-0 flex flex-col items-center lg:items-start">
              <h2 className="font-display text-sm sm:text-base font-semibold text-white truncate max-w-full">
                {conversation?.title || 'New Chat'}
              </h2>
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 whitespace-nowrap max-w-full overflow-hidden">
                <span className="truncate max-w-[90px] sm:max-w-[140px]">
                  {activeProfile ? activeProfile.name : 'Default API'}
                </span>
                <span aria-hidden="true" className="shrink-0">
                  ·
                </span>
                <span
                  className={`tabular-nums shrink-0 ${
                    contextPercent >= 80 ? 'text-amber-400' : 'text-slate-400'
                  }`}
                >
                  {formatCompactTokens(estimatedUsedTokens)}/{formatCompactTokens(contextLimit)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {(conversation?.memory || settings.globalMemory) && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  title="Persistent memory active for this chat"
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-400 flex items-center justify-center transition-colors"
                >
                  <Brain className="w-4 h-4" />
                </button>
              )}

              {conversation && conversation.messages.length > 0 && (
                <button
                  type="button"
                  onClick={onOpenExportModal}
                  aria-label="Export conversation"
                  title="Export JSON / Text / Photo"
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] text-slate-300 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Share className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenJanitorMaker}
                aria-label="Janitor Bot Maker"
                title="Janitor Bot Maker"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] text-emerald-400 hover:text-emerald-300 flex items-center justify-center transition-colors"
              >
                <Bot className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenModelSheet}
                title={settings.model}
                className="min-h-[40px] px-2.5 sm:px-3 rounded-full bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] text-[11px] sm:text-xs font-mono font-medium text-slate-200 flex items-center gap-1 sm:gap-1.5 max-w-[122px] sm:max-w-[205px] transition-colors"
              >
                <span className="truncate">{getShortModelName(settings.model)}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Open Settings"
                className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] text-slate-300 hover:text-white flex items-center justify-center transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Context window thin progress bar */}
          <div className="h-[2px] w-full bg-white/[0.04] overflow-hidden -mx-3 sm:-mx-4 px-3 sm:px-4">
            <div
              className={`h-full transition-all duration-300 ${
                contextPercent >= 80 ? 'bg-amber-400' : 'bg-emerald-500/70'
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
            <div className="max-w-xl mx-auto py-8 sm:py-12 flex flex-col items-center text-center">
              <div className="w-14 h-14 rounded-2xl bg-[#13181E] border border-white/[0.08] flex items-center justify-center mb-4">
                <span className="font-display text-2xl font-bold text-white">
                  A<span className="text-emerald-400">.</span>
                </span>
              </div>
              <h1 className="font-display text-2xl font-bold text-white tracking-tight">
                ArevirVan Ai App
              </h1>
              <p className="text-sm text-slate-400 mt-1.5 max-w-md">
                <span className="font-mono text-emerald-400" title={settings.model}>
                  {getShortModelName(settings.model)}
                </span>
                <span className="text-slate-500"> · </span>
                <span className="capitalize text-slate-300">{settings.thinkingEffort} thinking</span>
                {activeProfile && (
                  <>
                    <span className="text-slate-500"> · </span>
                    <span className="text-slate-300">{activeProfile.name}</span>
                  </>
                )}
                {!settings.apiKey && (
                  <>
                    {' '}
                    ·{' '}
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="text-amber-400 hover:text-amber-300 underline underline-offset-2"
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
                  className="min-h-[38px] px-3.5 rounded-full bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] text-xs font-medium text-emerald-400 transition-colors"
                >
                  Attach Excel / PDF / Photo
                </button>
                <button
                  type="button"
                  onClick={onOpenModelSheet}
                  className="min-h-[38px] px-3.5 rounded-full bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors"
                >
                  Switch API / Model
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full mt-8 text-left">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() =>
                      setExternalDraft({ text: item.prompt, nonce: Date.now() })
                    }
                    className="rounded-2xl bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] p-3.5 transition-colors text-left"
                  >
                    <div className="text-xs font-semibold text-slate-100 mb-1">
                      {item.title}
                    </div>
                    <div className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                      {item.prompt}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div ref={streamContentRef} className="max-w-3xl mx-auto space-y-6">
              {hiddenCount > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 py-1">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 40)}
                    className="min-h-[36px] px-3.5 rounded-full bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] text-xs font-medium text-slate-300 flex items-center gap-1.5 transition-colors"
                  >
                    <History className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Show earlier (+{Math.min(40, hiddenCount)} of {hiddenCount} hidden)</span>
                  </button>
                  {hiddenCount > 40 && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount(messages.length)}
                      className="min-h-[36px] px-3 rounded-full bg-[#13181E] hover:bg-[#1A2129] border border-white/[0.08] text-xs font-medium text-emerald-400 transition-colors"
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
