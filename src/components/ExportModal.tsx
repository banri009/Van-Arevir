import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileJson, FileText, Image as ImageIcon, X } from 'lucide-react';
import { Conversation } from '../types/chat';
import {
  exportConversationAsJson,
  exportConversationAsPng,
  exportConversationAsText,
  exportImageAttachment,
  getDefaultConversationJsonName,
  sanitizeJsonFilename,
  stripJsonExtension,
} from '../utils/exportUtils';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  conversation: Conversation | null;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  conversation,
}) => {
  const [renderingPng, setRenderingPng] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [customJsonName, setCustomJsonName] = useState('');

  useEffect(() => {
    if (open && conversation) {
      setCustomJsonName(stripJsonExtension(getDefaultConversationJsonName(conversation)));
      setStatusMsg('');
    }
  }, [open, conversation]);

  const imageAttachments = useMemo(() => {
    if (!conversation) return [];
    return conversation.messages.flatMap((m) =>
      (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl)
    );
  }, [conversation]);

  if (!conversation) return null;

  const handleExportPng = async () => {
    setRenderingPng(true);
    setStatusMsg('');
    try {
      await exportConversationAsPng(conversation);
      setStatusMsg('Conversation photo exported.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not render image.');
    } finally {
      setRenderingPng(false);
    }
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
            className="fixed inset-0 bg-black/45 dark:bg-black/70 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] shadow-2xl p-5 pb-safe max-h-[85dvh] overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-4 sm:hidden" />

            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Export Conversation
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close export dialog"
                className="min-h-[44px] min-w-[44px] rounded-full bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 truncate">
              {conversation.title} · {conversation.messages.length} messages
            </p>

            {statusMsg && (
              <div className="mb-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3 py-2 text-xs text-[var(--accent-text)] font-medium">
                {statusMsg}
              </div>
            )}

            <div className="mb-3 space-y-1.5">
              <label
                htmlFor="export-modal-json-name"
                className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center justify-between"
              >
                <span>JSON filename</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {conversation
                    ? sanitizeJsonFilename(customJsonName, getDefaultConversationJsonName(conversation))
                    : ''}
                </span>
              </label>
              <div className="tactical-focus-line relative flex items-center rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] focus-within:border-[var(--accent-border)] overflow-hidden">
                <input
                  id="export-modal-json-name"
                  type="text"
                  value={customJsonName}
                  onChange={(e) => setCustomJsonName(e.target.value)}
                  placeholder="custom-chat-name"
                  className="flex-1 min-w-0 min-h-[40px] bg-transparent px-3 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                />
                <span className="pr-3 text-[11px] font-mono font-semibold text-slate-400 shrink-0">
                  .json
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                data-spark="true"
                onClick={() => {
                  const savedAs = exportConversationAsJson(conversation, customJsonName);
                  setStatusMsg(`JSON saved as ${savedAs}`);
                }}
                className="w-full min-h-[60px] rounded-2xl bg-slate-50 dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#212A34] border border-slate-200/85 dark:border-white/[0.08] px-4 py-3 flex items-center gap-3.5 text-left transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                  <FileJson className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">Export as JSON (.json)</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Full structured history, thinking traces &amp; re-importable
                  </div>
                </div>
                <Download className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  exportConversationAsText(conversation);
                  setStatusMsg('Text file downloaded.');
                }}
                className="w-full min-h-[60px] rounded-2xl bg-slate-50 dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#212A34] border border-slate-200/85 dark:border-white/[0.08] px-4 py-3 flex items-center gap-3.5 text-left transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-500/12 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">Export as Text (.txt)</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Clean readable transcript for notes or sharing
                  </div>
                </div>
                <Download className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleExportPng}
                disabled={renderingPng}
                className="w-full min-h-[60px] rounded-2xl bg-slate-50 dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#212A34] border border-slate-200/85 dark:border-white/[0.08] px-4 py-3 flex items-center gap-3.5 text-left transition-colors disabled:opacity-50"
              >
                <div className="w-10 h-10 rounded-xl bg-amber-500/12 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    {renderingPng ? 'Rendering Photo...' : 'Export as Photo (.png)'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    High-contrast conversation image card
                  </div>
                </div>
                <Download className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            </div>

            {imageAttachments.length > 0 && (
              <div className="mt-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Attached Photos ({imageAttachments.length})
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {imageAttachments.map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => exportImageAttachment(img.dataUrl!, img.name)}
                      className="group relative rounded-xl overflow-hidden border border-slate-200/85 dark:border-white/[0.1] aspect-square bg-slate-100 dark:bg-[#0B0E11]"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Download className="w-5 h-5 text-white" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
