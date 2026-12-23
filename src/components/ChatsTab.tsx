import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { Conversation } from '../types/chat';
import {
  exportConversationAsJson,
  exportConversationAsPng,
  exportConversationAsText,
  getDefaultConversationJsonName,
} from '../utils/exportUtils';
import { ArevirSmileyAvatar } from './ArevirSmileyAvatar';
import { FrostSkatersOverlay } from './FrostSkatersOverlay';
import { JsonRenameModal } from './JsonRenameModal';

interface ChatsTabProps {
  conversations: Conversation[];
  activeChatId: string | null;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  onDeleteChat: (id: string) => void;
  onImportConversations: (imported: Conversation[]) => void;
}

function formatChatTime(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;

  if (ts >= startOfToday) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (ts >= startOfYesterday) {
    return 'Yesterday';
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getBucket(ts: number): 'Today' | 'Yesterday' | 'Earlier' {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfYesterday) return 'Yesterday';
  return 'Earlier';
}

export const ChatsTab: React.FC<ChatsTabProps> = ({
  conversations,
  activeChatId,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  onImportConversations,
}) => {
  const [query, setQuery] = useState('');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState('');
  const [renameTargetConv, setRenameTargetConv] = useState<Conversation | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) => {
      if (conv.title.toLowerCase().includes(q)) return true;
      if (conv.model.toLowerCase().includes(q)) return true;
      return conv.messages.some(
        (m) =>
          m.content.toLowerCase().includes(q) ||
          (m.attachments || []).some(
            (a) =>
              a.name.toLowerCase().includes(q) ||
              (a.content || '').toLowerCase().includes(q)
          )
      );
    });
  }, [conversations, query]);

  const grouped = useMemo(() => {
    const groups: Record<'Today' | 'Yesterday' | 'Earlier', Conversation[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const c of filtered) {
      groups[getBucket(c.updatedAt)].push(c);
    }
    return groups;
  }, [filtered]);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list: Conversation[] = [];
      if (parsed?.conversation?.id && Array.isArray(parsed?.conversation?.messages)) {
        list.push(parsed.conversation);
      } else if (Array.isArray(parsed?.conversations)) {
        for (const item of parsed.conversations) {
          if (item?.id && Array.isArray(item?.messages)) list.push(item);
        }
      } else if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item?.id && Array.isArray(item?.messages)) list.push(item);
        }
      } else if (parsed?.id && Array.isArray(parsed?.messages)) {
        list.push(parsed);
      }

      if (list.length === 0) {
        setImportStatus('No valid conversation data found in JSON.');
        return;
      }
      onImportConversations(list);
      setImportStatus(`Imported ${list.length} conversation${list.length > 1 ? 's' : ''}.`);
      setTimeout(() => setImportStatus(''), 3000);
    } catch {
      setImportStatus('Invalid JSON file.');
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#F5F6F8] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100">
      {/* Header */}
      <div className="px-4 pt-4 pb-3 pt-safe flex items-center justify-between gap-3 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/80 dark:bg-[#0B0E11]/90 backdrop-blur-xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <ArevirSmileyAvatar size="sm" className="lg:hidden" />
          <div className="min-w-0">
            <div className="lg:hidden text-[11px] font-display font-bold tracking-wide text-[var(--accent-text)] truncate">
              ArevirVan AI
            </div>
            <h1 className="font-display text-xl lg:text-2xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              Chats
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            title="Import JSON conversation"
            className="min-h-[40px] px-3 rounded-full bg-white dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#212A34] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap apple-card"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import</span>
          </button>
          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleImportFile}
          />

          <button
            type="button"
            onClick={onNewChat}
            className="min-h-[40px] px-4 rounded-full bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap shrink-0 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>New chat</span>
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="px-4 pt-3 pb-2">
        <div className="frost-input-shell flex items-center gap-2.5 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] px-3.5 min-h-[46px] focus-within:border-[var(--accent-border)] transition-colors apple-card">
          <FrostSkatersOverlay compact />
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats, code, or models..."
            className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
        </div>
        {importStatus && (
          <p className="mt-2 text-xs text-[var(--accent-text)] px-1">{importStatus}</p>
        )}
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-4 pb-6 relative">
        {menuOpenId && (
          <div
            onClick={() => setMenuOpenId(null)}
            className="fixed inset-0 z-20"
            aria-hidden="true"
          />
        )}
        {filtered.length === 0 ? (
          <div className="py-16 text-center px-4">
            <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.08] flex items-center justify-center mx-auto mb-3 text-slate-400 apple-card">
              <MessageSquare className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {query ? 'No matching conversations' : 'No saved chats yet'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {query
                ? 'Try a different keyword, model name, or code snippet.'
                : 'Start a new conversation or import a previous JSON export.'}
            </p>
          </div>
        ) : (
          (['Today', 'Yesterday', 'Earlier'] as const).map((bucket) => {
            const items = grouped[bucket];
            if (items.length === 0) return null;
            return (
              <div key={bucket} className="mt-4 first:mt-2">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-500 px-1 mb-1.5">
                  {bucket}
                </div>
                <div className="divide-y divide-slate-200/75 dark:divide-white/[0.06] rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.07] overflow-visible apple-card">
                  {items.map((conv) => {
                    const lastMsg = conv.messages[conv.messages.length - 1];
                    const preview =
                      lastMsg?.content?.trim() ||
                      (lastMsg?.attachments?.[0]?.name
                        ? `Attached: ${lastMsg.attachments[0].name}`
                        : 'Empty conversation');
                    const isActive = conv.id === activeChatId;
                    const isMenuOpen = menuOpenId === conv.id;

                    return (
                      <div key={conv.id} className="relative first:rounded-t-2xl last:rounded-b-2xl">
                        <div
                          onClick={() => {
                            setMenuOpenId(null);
                            onSelectChat(conv.id);
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectChat(conv.id);
                            }
                          }}
                          className={`w-full px-4 py-3.5 flex items-start justify-between gap-3 cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03] first:rounded-t-2xl last:rounded-b-2xl ${
                            isActive ? 'bg-[var(--accent-soft)]' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {conv.title}
                              </h3>
                              <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                                {formatChatTime(conv.updatedAt)}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-1">
                              {preview}
                            </p>
                            <div className="mt-2 flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-[var(--accent-text)] font-medium">
                                {conv.model}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {conv.messages.length} msgs
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuOpenId(isMenuOpen ? null : conv.id);
                            }}
                            aria-label="Conversation options"
                            className="min-h-[38px] min-w-[38px] -mr-1 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] flex items-center justify-center shrink-0 transition-colors"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                        </div>

                        {isMenuOpen && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-3 top-12 z-30 w-48 rounded-2xl bg-white dark:bg-[#1A2129] border border-slate-200 dark:border-white/[0.12] shadow-xl py-1.5 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setRenameTargetConv(conv);
                                setMenuOpenId(null);
                              }}
                              className="w-full min-h-[40px] px-3.5 flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                            >
                              <Download className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                              <span>Export JSON</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                exportConversationAsText(conv);
                                setMenuOpenId(null);
                              }}
                              className="w-full min-h-[40px] px-3.5 flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                            >
                              <Download className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                              <span>Export Text (.txt)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                exportConversationAsPng(conv);
                                setMenuOpenId(null);
                              }}
                              className="w-full min-h-[40px] px-3.5 flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                            >
                              <Download className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                              <span>Export Photo (.png)</span>
                            </button>
                            <div className="my-1 border-t border-slate-200/80 dark:border-white/[0.08]" />
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpenId(null);
                                onDeleteChat(conv.id);
                              }}
                              className="w-full min-h-[40px] px-3.5 flex items-center gap-2.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete chat</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      <JsonRenameModal
        open={Boolean(renameTargetConv)}
        title="Export Chat as JSON"
        description="Rename this conversation backup before saving."
        defaultFilename={
          renameTargetConv ? getDefaultConversationJsonName(renameTargetConv) : 'conversation.json'
        }
        confirmLabel="Export JSON"
        onCancel={() => setRenameTargetConv(null)}
        onConfirm={(finalFilename) => {
          if (renameTargetConv) {
            const savedAs = exportConversationAsJson(renameTargetConv, finalFilename);
            setImportStatus(`Saved ${savedAs}`);
          }
          setRenameTargetConv(null);
        }}
      />
    </div>
  );
};
