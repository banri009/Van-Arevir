import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Highlight } from 'prism-react-renderer';
import { Check, Copy, Download, ExternalLink, Maximize2, Minimize2 } from 'lucide-react';
import { SyntaxThemeId } from '../types/chat';
import { SYNTAX_THEMES } from '../utils/syntaxThemes';
import { copyTextToClipboard } from '../utils/clipboard';

interface MarkdownRendererProps {
  content: string;
  syntaxTheme: SyntaxThemeId;
  isStreaming?: boolean;
}

const REMARK_PLUGINS = [remarkGfm];

function useSmoothStreamText(targetText: string, isStreaming: boolean): string {
  const [shownLen, setShownLen] = useState<number>(() =>
    isStreaming ? 0 : targetText.length
  );
  const shownLenRef = useRef(shownLen);
  const targetRef = useRef(targetText);
  targetRef.current = targetText;

  useEffect(() => {
    if (!isStreaming) {
      shownLenRef.current = targetText.length;
      setShownLen(targetText.length);
      return;
    }

    // If text reset or regenerated shorter, snap back cleanly
    if (shownLenRef.current > targetText.length) {
      shownLenRef.current = targetText.length;
      setShownLen(targetText.length);
    }
  }, [targetText, isStreaming]);

  useEffect(() => {
    if (!isStreaming) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const targetLen = targetRef.current.length;
      const cur = shownLenRef.current;

      if (cur < targetLen) {
        const dt = Math.min(48, Math.max(8, now - lastTs));
        lastTs = now;
        const backlog = targetLen - cur;
        // Smooth adaptive catch-up: glides word-by-word on bursts, catches up fast on large dumps
        const frameScale = dt / 16.67;
        const rawStep = Math.max(1, Math.ceil((backlog / 7) * frameScale));
        const nextLen = Math.min(targetLen, cur + rawStep);
        if (nextLen !== cur) {
          shownLenRef.current = nextLen;
          setShownLen(nextLen);
        }
      } else {
        lastTs = now;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isStreaming]);

  if (!isStreaming) return targetText;
  return targetText.slice(0, Math.min(shownLen, targetText.length));
}

function splitSettledMarkdownBlocks(text: string): {
  settled: string[];
  activeTail: string;
} {
  if (!text) return { settled: [], activeTail: '' };

  const blocks: string[] = [];
  let blockStart = 0;
  let inFence = false;
  let i = 0;

  while (i < text.length) {
    // Check fence toggle at start of line
    if ((i === 0 || text.charCodeAt(i - 1) === 10) && text.startsWith('```', i)) {
      inFence = !inFence;
      i += 3;
      continue;
    }

    // Split on blank line (\n\n) only outside fenced code blocks
    if (!inFence && text.charCodeAt(i) === 10 && text.charCodeAt(i + 1) === 10) {
      const part = text.slice(blockStart, i);
      if (part.trim().length > 0) {
        blocks.push(part);
      }
      i += 2;
      while (i < text.length && text.charCodeAt(i) === 10) i++;
      blockStart = i;
      continue;
    }

    i++;
  }

  const tail = text.slice(blockStart);
  return { settled: blocks, activeTail: tail };
}

const CodeBlock: React.FC<{
  code: string;
  language: string;
  syntaxTheme: SyntaxThemeId;
}> = memo(({ code, language, syntaxTheme }) => {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const themeObj = SYNTAX_THEMES[syntaxTheme] || SYNTAX_THEMES.oneDark;
  const lineCount = useMemo(() => {
    if (!code) return 1;
    let count = 1;
    for (let i = 0; i < code.length; i++) {
      if (code.charCodeAt(i) === 10) count++;
    }
    return count;
  }, [code]);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    const extMap: Record<string, string> = {
      json: 'json',
      typescript: 'ts',
      ts: 'ts',
      tsx: 'tsx',
      javascript: 'js',
      js: 'js',
      python: 'py',
      py: 'py',
      bash: 'sh',
      sh: 'sh',
      html: 'html',
      css: 'css',
      sql: 'sql',
      kotlin: 'kt',
      java: 'java',
    };
    const ext = extMap[language.toLowerCase()] || 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snippet.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      className="my-3 rounded-xl overflow-hidden border"
      style={{
        backgroundColor: themeObj.bg,
        borderColor: themeObj.border,
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-white/[0.07] bg-white/[0.02]">
        <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
          <span className="text-slate-200 font-medium">{language.toUpperCase()}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{lineCount} lines</span>
        </div>
        <div className="flex items-center gap-1">
          {lineCount > 14 && (
            <button
              type="button"
              onClick={() => setExpanded((p) => !p)}
              title={expanded ? 'Collapse scroll view' : 'Expand code block'}
              className="min-h-[34px] min-w-[34px] px-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition-colors"
            >
              {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            title="Download file"
            className="min-h-[34px] px-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/[0.06] flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[34px] px-2.5 rounded-lg text-xs text-slate-200 hover:text-white hover:bg-white/[0.08] flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copied ? (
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
        </div>
      </div>

      <div
        className={`overflow-x-auto overflow-y-auto px-3.5 py-3 text-[13px] leading-relaxed font-mono select-text ${
          expanded ? 'max-h-[36rem]' : 'max-h-72'
        }`}
      >
        <Highlight theme={themeObj.theme} code={code} language={language}>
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
              {tokens.map((line, i) => (
                <div
                  key={i}
                  {...getLineProps({ line })}
                  data-line={i + 1}
                  className="relative pl-9 whitespace-pre before:content-[attr(data-line)] before:absolute before:left-0 before:w-7 before:text-right before:text-slate-600 before:text-[11px] before:pointer-events-none"
                >
                  {line.map((token, key) => (
                    <span key={key} {...getTokenProps({ token })} />
                  ))}
                </div>
              ))}
            </pre>
          )}
        </Highlight>
      </div>
    </div>
  );
});

CodeBlock.displayName = 'CodeBlock';

const MarkdownBlock: React.FC<{
  content: string;
  components: Components;
}> = memo(({ content, components }) => (
  <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
    {content}
  </ReactMarkdown>
));

MarkdownBlock.displayName = 'MarkdownBlock';

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = memo(({
  content,
  syntaxTheme,
  isStreaming = false,
}) => {
  const displayContent = useSmoothStreamText(content, isStreaming);

  const components = useMemo<Components>(
    () => ({
          h1: ({ children }) => (
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white mt-4 mb-2 first:mt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white mt-4 mb-2 first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 mt-3 mb-1.5 first:mt-0">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="mb-3 last:mb-0 text-slate-800 dark:text-slate-100/95">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 mb-3 space-y-1.5 text-slate-800 dark:text-slate-100/95">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 mb-3 space-y-1.5 text-slate-800 dark:text-slate-100/95">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="my-3 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.08] px-4 py-3 text-slate-700 dark:text-slate-300 text-sm apple-card">
              {children}
            </blockquote>
          ),
          a: ({ href, children }) => {
            const safeHref =
              href && (href.startsWith('http://') || href.startsWith('https://'))
                ? href
                : undefined;
            if (!safeHref) return <span className="text-[var(--accent-text)]">{children}</span>;
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--accent-text)] hover:opacity-80 underline underline-offset-2"
              >
                <span>{children}</span>
                <ExternalLink className="w-3 h-3 inline shrink-0" />
              </a>
            );
          },
          img: ({ src, alt }) => {
            const safeSrc =
              src &&
              (src.startsWith('https://') ||
                src.startsWith('http://') ||
                src.startsWith('data:image/'))
                ? src
                : undefined;
            if (!safeSrc) return null;
            return (
              <span className="block my-3 overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#13181E] max-w-md apple-card">
                <img
                  src={safeSrc}
                  alt={alt || 'Internet picture'}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-72 object-cover"
                  onError={(e) => {
                    (e.currentTarget.parentElement as HTMLElement).style.display = 'none';
                  }}
                />
                {alt && (
                  <span className="block px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-white/[0.06] truncate">
                    {alt}
                  </span>
                )}
              </span>
            );
          },
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#13181E] apple-card">
              <table className="w-full text-left text-sm border-collapse">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-slate-50 dark:bg-white/[0.04] text-slate-900 dark:text-slate-200 border-b border-slate-200 dark:border-white/[0.08]">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 font-semibold text-xs text-slate-900 dark:text-slate-200 whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300 border-t border-slate-200/75 dark:border-white/[0.06] tabular-nums">
              {children}
            </td>
          ),
          hr: () => <hr className="my-4 border-slate-200 dark:border-white/[0.08]" />,
          code: ({ className, children, ...props }) => {
            const match = /language-(\w+)/.exec(className || '');
            const rawText = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || rawText.includes('\n');

            if (!isBlock) {
              return (
                <code
                  className="px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/[0.08] border border-slate-300/80 dark:border-white/[0.08] text-[var(--accent-text)] font-mono text-[13px]"
                  {...props}
                >
                  {children}
                </code>
              );
            }

            return (
              <CodeBlock
                code={rawText}
                language={match ? match[1] : 'text'}
                syntaxTheme={syntaxTheme}
              />
            );
          },
    }),
    [syntaxTheme]
  );

  const { settled, activeTail } = useMemo(
    () => (isStreaming ? splitSettledMarkdownBlocks(displayContent) : { settled: [], activeTail: '' }),
    [isStreaming, displayContent]
  );

  if (isStreaming) {
    return (
      <div className="text-[15px] leading-[1.65] text-slate-800 dark:text-slate-100 break-words space-y-3">
        {settled.map((block, idx) => (
          <MarkdownBlock key={idx} content={block} components={components} />
        ))}
        {activeTail && (
          <div className="min-w-0">
            <MarkdownBlock content={activeTail} components={components} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="text-[15px] leading-[1.65] text-slate-800 dark:text-slate-100 break-words">
      <MarkdownBlock content={displayContent} components={components} />
    </div>
  );
});

MarkdownRenderer.displayName = 'MarkdownRenderer';

