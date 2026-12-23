import React, { memo, useMemo, useState } from 'react';
import { Highlight } from 'prism-react-renderer';
import { Check, Copy, Download, Eye, EyeOff, KeyRound, Maximize2, Minimize2, Search, X } from 'lucide-react';
import { SyntaxThemeId } from '../types/chat';
import { SYNTAX_THEMES } from '../utils/syntaxThemes';
import { exportJsonSnippet, sanitizeJsonFilename } from '../utils/exportUtils';
import { validateJsonDetailed } from '../utils/aiClient';
import { copyTextToClipboard, extractApiKeysFromText } from '../utils/clipboard';
import { JsonRenameModal } from './JsonRenameModal';

interface ScrollableJsonCardProps {
  title: string;
  content: string;
  language?: string;
  isPasted?: boolean;
  pageCount?: number;
  defaultCollapsed?: boolean;
  syntaxTheme: SyntaxThemeId;
}

const CHUNK_SIZE = 350;

export const ScrollableJsonCard: React.FC<ScrollableJsonCardProps> = memo(({
  title,
  content,
  language = 'json',
  isPasted = false,
  pageCount,
  defaultCollapsed = false,
  syntaxTheme,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedKeyVal, setCopiedKeyVal] = useState<string | null>(null);
  const [revealDetectedKeys, setRevealDetectedKeys] = useState(false);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [expanded, setExpanded] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(CHUNK_SIZE);
  const [renameOpen, setRenameOpen] = useState(false);

  const detectedKeys = useMemo(() => extractApiKeysFromText(content), [content]);

  const themeObj = SYNTAX_THEMES[syntaxTheme] || SYNTAX_THEMES.oneDark;
  const isProseText = /^(?:txt|text|md|markdown|log)$/i.test(language);

  const allLines = useMemo(() => content.split('\n'), [content]);

  const stats = useMemo(() => {
    const lines = allLines.length;
    const bytes = new Blob([content]).size;
    const kb = bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
    return { lines, kb };
  }, [allLines.length, content]);

  const jsonCheck = useMemo(() => {
    if (language.toLowerCase() !== 'json') return null;
    return validateJsonDetailed(content);
  }, [content, language]);

  const matchedEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const matches: Array<{ lineNum: number; text: string }> = [];
    for (let i = 0; i < allLines.length; i++) {
      if (allLines[i].toLowerCase().includes(q)) {
        matches.push({ lineNum: i + 1, text: allLines[i] });
      }
    }
    return matches;
  }, [allLines, searchQuery]);

  const displayedCode = useMemo(() => {
    if (matchedEntries) {
      return matchedEntries
        .slice(0, 400)
        .map((m) => m.text)
        .join('\n');
    }
    if (allLines.length <= visibleLimit) {
      return content;
    }
    return allLines.slice(0, visibleLimit).join('\n');
  }, [allLines, content, matchedEntries, visibleLimit]);

  const hasMoreLines = !matchedEntries && allLines.length > visibleLimit;

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(content);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleCopyDetectedKey = async (keyVal: string) => {
    const ok = await copyTextToClipboard(keyVal);
    if (ok) {
      setCopiedKeyVal(keyVal);
      setTimeout(() => setCopiedKeyVal((prev) => (prev === keyVal ? null : prev)), 1800);
    }
  };

  const isJsonLike =
    language.toLowerCase() === 'json' || /\.json$/i.test((title || '').trim());

  const handleDownload = () => {
    if (isJsonLike) {
      setRenameOpen(true);
      return;
    }
    exportJsonSnippet(content, title || 'payload.json');
  };

  return (
    <div
      className="w-full rounded-xl overflow-hidden border text-left transition-colors"
      style={{
        backgroundColor: themeObj.bg,
        borderColor: themeObj.border,
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/[0.07] bg-white/[0.02]">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="flex-1 flex items-center gap-2 min-w-0 text-xs text-slate-400 font-mono text-left"
        >
          <span className="text-slate-100 font-medium truncate">
            {title || language.toUpperCase()}
          </span>
          {isPasted && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--accent-solid)] shrink-0">FILE</span>
            </>
          )}
          {pageCount ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums shrink-0">{pageCount}p</span>
            </>
          ) : null}
          {jsonCheck && (
            <>
              <span aria-hidden="true">·</span>
              <span className={`shrink-0 ${jsonCheck.valid ? 'text-emerald-400' : 'text-rose-400'}`}>
                {jsonCheck.valid
                  ? `VALID (${jsonCheck.summary || 'JSON'})`
                  : `ERROR${jsonCheck.errorLine ? ` L${jsonCheck.errorLine}` : ''}`}
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums truncate">
            {stats.lines.toLocaleString()} lines · {stats.kb}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {!collapsed && (
            <>
              <button
                type="button"
                onClick={() => {
                  setShowSearch((s) => !s);
                  if (showSearch) setSearchQuery('');
                }}
                title="Search inside file"
                className={`min-h-[32px] min-w-[32px] px-2 rounded-lg flex items-center justify-center transition-colors ${
                  showSearch
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-solid)]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>

              {stats.lines > 8 && (
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => !prev)}
                  title={expanded ? 'Compact height' : 'Expand height'}
                  className="min-h-[32px] min-w-[32px] px-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition-colors"
                >
                  {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="min-h-[32px] px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-[11px] font-medium text-slate-200 whitespace-nowrap"
          >
            {collapsed ? 'Open' : 'Hide'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            title="Export file"
            className="min-h-[32px] px-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/[0.06] flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[32px] px-2 rounded-lg text-xs text-slate-200 hover:text-white hover:bg-white/[0.08] flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && jsonCheck && !jsonCheck.valid && jsonCheck.errorMessage && (
        <div className="px-3 py-2 border-b border-rose-500/25 bg-rose-500/10 text-[11px] font-mono text-rose-200">
          JSON Checker: {jsonCheck.errorMessage}
          {jsonCheck.errorLine ? ` (Line ${jsonCheck.errorLine}, Col ${jsonCheck.errorColumn ?? 1})` : ''}
        </div>
      )}

      {!collapsed && showSearch && (
        <div className="px-3 py-2 border-b border-white/[0.07] bg-[#0B0E11]/60 flex items-center gap-2">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search text or keys..."
            className="flex-1 bg-transparent text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {matchedEntries && (
            <span className="text-[11px] font-mono text-emerald-400 tabular-nums shrink-0">
              {matchedEntries.length} matches
            </span>
          )}
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {!collapsed && detectedKeys.length > 0 && (
        <div className="px-3 py-2 border-b border-emerald-500/20 bg-emerald-500/[0.06] space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-emerald-300 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>Detected API Keys ({detectedKeys.length}) · Tap to copy</span>
            </span>
            <button
              type="button"
              onClick={() => setRevealDetectedKeys((v) => !v)}
              className="text-[11px] text-slate-300 hover:text-white flex items-center gap-1"
            >
              {revealDetectedKeys ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              <span>{revealDetectedKeys ? 'Hide' : 'Show'}</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {detectedKeys.map((item) => {
              const isCopied = copiedKeyVal === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => void handleCopyDetectedKey(item.key)}
                  className="px-2.5 py-1 rounded-lg bg-[#0B0E11]/90 hover:bg-[#1A2129] border border-white/[0.1] text-[11px] font-mono text-slate-200 flex items-center gap-1.5 max-w-full"
                >
                  <span className="text-emerald-400 font-sans text-[10px] font-semibold shrink-0">
                    {item.label}
                  </span>
                  <span className="truncate select-text">
                    {revealDetectedKeys ? item.key : item.masked}
                  </span>
                  {isCopied ? (
                    <span className="text-emerald-400 font-sans text-[10px] font-semibold flex items-center gap-0.5 shrink-0">
                      <Check className="w-3 h-3" />
                      Copied
                    </span>
                  ) : (
                    <Copy className="w-3 h-3 text-slate-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!collapsed && (
        <div
          className={`overflow-y-auto overscroll-contain overflow-x-auto px-3 py-2.5 text-[12.5px] leading-relaxed font-mono select-text transition-[max-height] duration-200 ${
            expanded ? 'max-h-[34rem]' : 'max-h-56'
          }`}
        >
          {matchedEntries && matchedEntries.length === 0 ? (
            <div className="py-4 text-center text-xs text-slate-500">
              No lines match "{searchQuery}"
            </div>
          ) : (
            <Highlight
              theme={themeObj.theme}
              code={displayedCode}
              language={language === 'pdf' || language === 'csv' || isProseText ? 'text' : language}
            >
              {({ className, style, tokens, getLineProps, getTokenProps }) => (
                <pre
                  className={`${className} m-0 bg-transparent! p-0! select-text`}
                  style={{
                    ...style,
                    backgroundColor: 'transparent',
                    WebkitUserSelect: 'text',
                    userSelect: 'text',
                  }}
                >
                  {tokens.map((line, i) => {
                    const displayLineNum = matchedEntries
                      ? matchedEntries[i]?.lineNum ?? i + 1
                      : i + 1;
                    return (
                      <div
                        key={i}
                        {...getLineProps({ line })}
                        data-line={displayLineNum}
                        className={`relative pl-9 before:content-[attr(data-line)] before:absolute before:left-0 before:w-7 before:text-right before:text-slate-600 before:text-[11px] before:pointer-events-none ${
                          isProseText ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                        }`}
                      >
                        {line.map((token, key) => (
                          <span key={key} {...getTokenProps({ token })} />
                        ))}
                      </div>
                    );
                  })}
                </pre>
              )}
            </Highlight>
          )}

        {hasMoreLines && (
          <div className="mt-3 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400 tabular-nums">
              Showing {visibleLimit.toLocaleString()} of {allLines.length.toLocaleString()} lines
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((v) => v + 600)}
                className="px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[11px] text-slate-200"
              >
                Load +600
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(allLines.length)}
                className="px-2.5 py-1 rounded-lg bg-white/[0.1] hover:bg-white/[0.16] text-[11px] text-slate-100"
              >
                Show all
              </button>
            </div>
          </div>
        )}
      </div>
      )}

      <JsonRenameModal
        open={renameOpen}
        title="Save JSON Snippet As"
        description="Choose a filename for this JSON export."
        defaultFilename={sanitizeJsonFilename(title || 'payload.json', 'payload.json')}
        confirmLabel="Export JSON"
        onCancel={() => setRenameOpen(false)}
        onConfirm={(finalFilename) => {
          exportJsonSnippet(content, finalFilename);
          setRenameOpen(false);
        }}
      />
    </div>
  );
});

ScrollableJsonCard.displayName = 'ScrollableJsonCard';
