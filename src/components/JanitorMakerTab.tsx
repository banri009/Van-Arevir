import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  Bot,
  Check,
  ChevronDown,
  ClipboardCheck,
  Copy,
  CopyPlus,
  Download,
  FolderOpen,
  Globe,
  Loader2,
  MessageSquare,
  Palette,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  JanitorBotDepth,
  JanitorBotDraft,
  JanitorBotMode,
  JanitorFieldKey,
  JanitorGreeting,
  JanitorIdeaCard,
  JanitorPov,
  JanitorReviewReport,
} from '../types/chat';
import { estimateTokens, getShortModelName } from '../utils/aiClient';
import {
  applyAuthorizedFieldEdit,
  checkRpFormatCompliance,
  formatFullBotForClipboard,
  generateAlternateInitialMessage,
  generateBotIdeas,
  generateFullJanitorBot,
  generateSingleJanitorField,
  JANITOR_CONCEPT_TAGS,
  ParsedJanitorSections,
  reviseJanitorBot,
  RP_SCENARIO_FORMAT_TEMPLATE,
  runBotManagerReview,
  runBotTesterTurn,
  scanBotUnderageSafeguard,
} from '../utils/janitorGenerator';
import {
  createBlankJanitorDraft,
  loadJanitorDrafts,
  saveJanitorDrafts,
} from '../utils/storage';
import { JanitorBioDesigner } from './JanitorBioDesigner';
import { MarkdownRenderer } from './MarkdownRenderer';
import { RunningCatBadge } from './RunningCatBadge';

interface JanitorMakerTabProps {
  settings: AppSettings;
  onOpenModelSheet: () => void;
  onOpenSettings: () => void;
}

type MakerSubTab = 'builder' | 'designer' | 'reviewer' | 'saved' | 'tester';

const FIELD_DOM_ID: Record<JanitorFieldKey, string> = {
  title: 'jbot-title',
  chatName: 'jbot-chatname',
  bio: 'jbot-bio',
  personality: 'jbot-personality',
  scenario: 'jbot-scenario',
  initialMessage: 'jbot-initial',
};

const FIELD_DISPLAY_NAME: Record<JanitorFieldKey, string> = {
  title: 'Title',
  chatName: 'Chat Name',
  bio: 'Bio',
  personality: 'Personality Field',
  scenario: 'Scenario',
  initialMessage: 'Initial Message',
};

interface TesterMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  isOpening?: boolean;
}

function applySectionsToDraft(
  draft: JanitorBotDraft,
  sections: ParsedJanitorSections
): JanitorBotDraft {
  let nextGreetings = draft.greetings;
  let nextInitial = draft.initialMessage;

  if (sections.initialMessage !== undefined) {
    nextInitial = sections.initialMessage;
    nextGreetings = draft.greetings.map((g) =>
      g.id === draft.activeGreetingId ? { ...g, content: sections.initialMessage! } : g
    );
  }

  return {
    ...draft,
    ...(sections.title !== undefined ? { title: sections.title } : {}),
    ...(sections.chatName !== undefined ? { chatName: sections.chatName } : {}),
    ...(sections.bio !== undefined ? { bio: sections.bio } : {}),
    ...(sections.personality !== undefined ? { personality: sections.personality } : {}),
    ...(sections.scenario !== undefined ? { scenario: sections.scenario } : {}),
    initialMessage: nextInitial,
    greetings: nextGreetings,
    updatedAt: Date.now(),
  };
}

export const JanitorMakerTab: React.FC<JanitorMakerTabProps> = ({
  settings,
  onOpenModelSheet,
  onOpenSettings,
}) => {
  const [drafts, setDrafts] = useState<JanitorBotDraft[]>(() => {
    const loaded = loadJanitorDrafts();
    return loaded.length > 0 ? loaded : [createBlankJanitorDraft()];
  });
  const [activeDraftId, setActiveDraftId] = useState<string>(() => {
    const loaded = loadJanitorDrafts();
    return loaded[0]?.id || '';
  });

  const [subTab, setSubTab] = useState<MakerSubTab>('builder');
  const [useWebLore, setUseWebLore] = useState(true);
  const [tweakInput, setTweakInput] = useState('');
  const [draftsMenuOpen, setDraftsMenuOpen] = useState(false);

  // Idea generator state
  const [ideaCards, setIdeaCards] = useState<JanitorIdeaCard[]>([]);
  const [isGeneratingIdeas, setIsGeneratingIdeas] = useState(false);

  // Builder generation state
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [isRevising, setIsRevising] = useState(false);
  const [isGeneratingAltScenario, setIsGeneratingAltScenario] = useState(false);
  const [altScenarioAngle, setAltScenarioAngle] = useState('');
  const [busyField, setBusyField] = useState<JanitorFieldKey | null>(null);
  const [genError, setGenError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [justSavedToast, setJustSavedToast] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<JanitorBotDraft | null>(null);

  // Saved bots search
  const [savedSearch, setSavedSearch] = useState('');

  // Bot Tester state
  const [testerUserName, setTesterUserName] = useState('Alex');
  const [testerGreetingId, setTesterGreetingId] = useState('');
  const [testerMessages, setTesterMessages] = useState<TesterMessage[]>([]);
  const [testerInput, setTesterInput] = useState('');
  const [isTesterStreaming, setIsTesterStreaming] = useState(false);
  const [testerError, setTesterError] = useState('');
  const [expandedThinkingIds, setExpandedThinkingIds] = useState<Record<string, boolean>>({});

  // Independent Manager / Reviewer entity state
  const [reviewerProfileId, setReviewerProfileId] = useState<string>('active');
  const [reviewFocusNote, setReviewFocusNote] = useState('');
  const [includeTesterInReview, setIncludeTesterInReview] = useState(true);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewRawPreview, setReviewRawPreview] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewReportsByDraft, setReviewReportsByDraft] = useState<
    Record<string, JanitorReviewReport>
  >({});
  const [selectedFindingIds, setSelectedFindingIds] = useState<Record<string, boolean>>({});
  const [applyingFindingId, setApplyingFindingId] = useState<string | null>(null);
  const [isBatchApplying, setIsBatchApplying] = useState(false);
  const [highlightedField, setHighlightedField] = useState<JanitorFieldKey | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const reviewerAbortRef = useRef<AbortController | null>(null);
  const testerAbortRef = useRef<AbortController | null>(null);
  const testerScrollRef = useRef<HTMLDivElement | null>(null);

  const activeDraft = useMemo(() => {
    return drafts.find((d) => d.id === activeDraftId) || drafts[0];
  }, [drafts, activeDraftId]);

  useEffect(() => {
    if (activeDraft && activeDraft.id !== activeDraftId) {
      setActiveDraftId(activeDraft.id);
    }
  }, [activeDraft, activeDraftId]);

  useEffect(() => {
    saveJanitorDrafts(drafts);
  }, [drafts]);

  // Keep tester greeting selection valid for the active draft
  useEffect(() => {
    if (!activeDraft) return;
    if (
      !testerGreetingId ||
      !activeDraft.greetings.some((g) => g.id === testerGreetingId)
    ) {
      setTesterGreetingId(activeDraft.activeGreetingId || activeDraft.greetings[0]?.id || '');
    }
  }, [activeDraft, testerGreetingId]);

  // Reset tester conversation cleanly when switching active drafts
  useEffect(() => {
    if (!activeDraft) return;
    const greeting =
      activeDraft.greetings.find((g) => g.id === activeDraft.activeGreetingId) ||
      activeDraft.greetings[0];
    const openingText = (greeting?.content || activeDraft.initialMessage || '').trim();
    if (openingText) {
      setTesterMessages([
        {
          id: `open-${activeDraft.id}-${greeting?.id || '0'}`,
          role: 'assistant',
          content: openingText,
          isOpening: true,
        },
      ]);
    } else {
      setTesterMessages([]);
    }
    setTesterError('');
  }, [activeDraft?.id]);

  useEffect(() => {
    const el = testerScrollRef.current;
    if (!el || !isTesterStreaming || typeof MutationObserver === 'undefined') return;
    const obs = new MutationObserver(() => {
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (dist < 160) {
        el.scrollTop = el.scrollHeight;
      }
    });
    obs.observe(el, { childList: true, subtree: true, characterData: true });
    return () => obs.disconnect();
  }, [isTesterStreaming]);

  const activeProfile = useMemo(
    () => settings.profiles.find((p) => p.id === settings.activeProfileId) || null,
    [settings.profiles, settings.activeProfileId]
  );

  const hasApiConfig = Boolean(
    settings.apiKey.trim() ||
      settings.baseUrl.includes('localhost') ||
      settings.baseUrl.includes('127.0.0.1')
  );

  const savedBots = useMemo(() => {
    return drafts
      .filter((d) => d.isSaved)
      .sort((a, b) => (b.savedAt || b.updatedAt) - (a.savedAt || a.updatedAt));
  }, [drafts]);

  const filteredSavedBots = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    if (!q) return savedBots;
    return savedBots.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.chatName.toLowerCase().includes(q) ||
        b.idea.toLowerCase().includes(q) ||
        b.concepts.some((c) => c.toLowerCase().includes(q))
    );
  }, [savedBots, savedSearch]);

  const [dismissedSafeguardByDraft, setDismissedSafeguardByDraft] = useState<
    Record<string, string>
  >({});

  const safeguardResult = useMemo(() => {
    if (!activeDraft) return { safe: true, warnings: [], matches: [] };
    return scanBotUnderageSafeguard(activeDraft);
  }, [activeDraft]);

  const safeguardSignature = useMemo(
    () => `${safeguardResult.warnings.join('|')}::${safeguardResult.matches.join('|')}`,
    [safeguardResult]
  );

  const hasActiveSafeguardWarning = Boolean(
    activeDraft &&
      !safeguardResult.safe &&
      dismissedSafeguardByDraft[activeDraft.id] !== safeguardSignature
  );

  const patchActiveDraft = (patch: Partial<JanitorBotDraft>) => {
    if (!activeDraft) return;
    const targetId = activeDraft.id;
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.id !== targetId) return d;
        const merged = { ...d, ...patch, updatedAt: Date.now() };
        if (patch.initialMessage !== undefined && patch.greetings === undefined) {
          merged.greetings = merged.greetings.map((g) =>
            g.id === merged.activeGreetingId ? { ...g, content: patch.initialMessage! } : g
          );
        }
        return merged;
      })
    );
  };

  const toggleConceptTag = (tag: string) => {
    if (!activeDraft) return;
    const exists = activeDraft.concepts.includes(tag);
    const next = exists
      ? activeDraft.concepts.filter((t) => t !== tag)
      : [...activeDraft.concepts, tag];
    patchActiveDraft({ concepts: next });
  };

  const handleCopy = async (key: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const handleSaveBot = () => {
    if (!activeDraft) return;
    const now = Date.now();
    patchActiveDraft({ isSaved: true, savedAt: now });
    setJustSavedToast(true);
    setTimeout(() => setJustSavedToast(false), 1800);
  };

  const handleNewBlank = () => {
    if (isAnyBusy) return;
    const blank = createBlankJanitorDraft();
    setDrafts((prev) => [blank, ...prev]);
    setActiveDraftId(blank.id);
    setUndoSnapshot(null);
    setTweakInput('');
    setIdeaCards([]);
    setGenError('');
    setDraftsMenuOpen(false);
    setSubTab('builder');
  };

  const handleDuplicateDraft = (source: JanitorBotDraft) => {
    if (isAnyBusy) return;
    const now = Date.now();
    const copyGreetings = source.greetings.map((g, idx) => ({
      ...g,
      id: `g-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    }));
    const dup: JanitorBotDraft = {
      ...source,
      id: `jbot-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: source.title ? `${source.title} (Copy)` : 'Copied Bot',
      greetings: copyGreetings,
      activeGreetingId: copyGreetings[0]?.id || '',
      initialMessage: copyGreetings[0]?.content ?? source.initialMessage,
      isSaved: true,
      savedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    setDrafts((prev) => [dup, ...prev]);
    setActiveDraftId(dup.id);
    setSubTab('builder');
  };

  const handleDeleteDraft = (id: string) => {
    setDrafts((prev) => {
      const remaining = prev.filter((d) => d.id !== id);
      if (remaining.length === 0) {
        const fresh = createBlankJanitorDraft();
        setActiveDraftId(fresh.id);
        return [fresh];
      }
      if (activeDraftId === id) {
        setActiveDraftId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleGenerateIdeas = async () => {
    if (!activeDraft || isAnyBusy) return;
    if (!activeDraft.idea.trim() && activeDraft.concepts.length === 0) {
      setGenError('Click at least one concept tag above or enter a short topic first.');
      return;
    }
    setGenError('');
    const controller = new AbortController();
    abortRef.current = controller;
    setIsGeneratingIdeas(true);

    try {
      const cards = await generateBotIdeas({
        seedIdea: activeDraft.idea,
        concepts: activeDraft.concepts,
        pov: activeDraft.pov,
        mode: activeDraft.mode,
        useWebLore,
        settings,
        signal: controller.signal,
      });
      if (cards.length === 0) {
        setGenError('Could not parse idea cards from the response. Try again.');
      } else {
        setIdeaCards(cards);
      }
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setGenError(err instanceof Error ? err.message : 'Failed to generate ideas.');
      }
    } finally {
      abortRef.current = null;
      setIsGeneratingIdeas(false);
    }
  };

  const runGenerateFullBot = async (overrideIdea?: string, overrideTitle?: string) => {
    if (!activeDraft || isAnyBusy) return;
    const ideaText = (overrideIdea ?? activeDraft.idea).trim();
    if (!ideaText && activeDraft.concepts.length === 0) {
      setGenError('Enter a bot idea or select concept tags first.');
      return;
    }
    const effectiveIdea =
      ideaText ||
      `Original 19+ adult bot combining ${activeDraft.concepts.join(', ')} (${activeDraft.pov.toUpperCase()} POV).`;

    setGenError('');
    setUndoSnapshot(activeDraft);
    const targetId = activeDraft.id;
    if (overrideIdea !== undefined || overrideTitle !== undefined) {
      setDrafts((prev) =>
        prev.map((d) =>
          d.id === targetId
            ? {
                ...d,
                ...(overrideIdea !== undefined ? { idea: overrideIdea } : {}),
                ...(overrideTitle !== undefined ? { title: overrideTitle } : {}),
                updatedAt: Date.now(),
              }
            : d
        )
      );
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsGeneratingAll(true);

    try {
      await generateFullJanitorBot({
        idea: effectiveIdea,
        mode: activeDraft.mode,
        depth: activeDraft.depth,
        pov: activeDraft.pov,
        concepts: activeDraft.concepts,
        useWebLore,
        settings,
        signal: controller.signal,
        onStreamSections: (sections) => {
          setDrafts((prev) =>
            prev.map((d) => (d.id === targetId ? applySectionsToDraft(d, sections) : d))
          );
        },
      });
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setGenError(err instanceof Error ? err.message : 'Failed to generate bot card.');
      }
    } finally {
      abortRef.current = null;
      setIsGeneratingAll(false);
    }
  };

  const handleFieldAiAction = async (
    field: JanitorFieldKey,
    action: 'generate' | 'expand' | 'polish'
  ) => {
    if (!activeDraft || isAnyBusy) return;
    if (
      !activeDraft.idea.trim() &&
      !activeDraft.title.trim() &&
      !activeDraft[field].trim() &&
      activeDraft.concepts.length === 0
    ) {
      setGenError('Add a bot idea, select concepts, or enter some draft notes first.');
      return;
    }
    setGenError('');
    setUndoSnapshot(activeDraft);
    const targetId = activeDraft.id;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyField(field);

    try {
      await generateSingleJanitorField({
        field,
        action,
        draft: activeDraft,
        useWebLore,
        settings,
        signal: controller.signal,
        onStreamText: (text) => {
          setDrafts((prev) =>
            prev.map((d) => {
              if (d.id !== targetId) return d;
              if (field === 'initialMessage') {
                return {
                  ...d,
                  initialMessage: text,
                  greetings: d.greetings.map((g) =>
                    g.id === d.activeGreetingId ? { ...g, content: text } : g
                  ),
                  updatedAt: Date.now(),
                };
              }
              return { ...d, [field]: text, updatedAt: Date.now() };
            })
          );
        },
      });
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setGenError(err instanceof Error ? err.message : 'Field update failed.');
      }
    } finally {
      abortRef.current = null;
      setBusyField(null);
    }
  };

  const handleSelectGreetingTab = (greetingId: string) => {
    if (!activeDraft || isAnyBusy) return;
    const chosen = activeDraft.greetings.find((g) => g.id === greetingId);
    if (!chosen) return;
    patchActiveDraft({
      activeGreetingId: chosen.id,
      initialMessage: chosen.content,
    });
  };

  const handleAddBlankGreetingTab = () => {
    if (!activeDraft || isAnyBusy) return;
    const idx = activeDraft.greetings.length + 1;
    const newId = `g-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const newTab: JanitorGreeting = {
      id: newId,
      label: `Scenario ${idx}`,
      content: '',
    };
    patchActiveDraft({
      greetings: [...activeDraft.greetings, newTab],
      activeGreetingId: newId,
      initialMessage: '',
    });
  };

  const handleDeleteGreetingTab = (greetingId: string) => {
    if (!activeDraft || isAnyBusy || activeDraft.greetings.length <= 1) return;
    const remaining = activeDraft.greetings.filter((g) => g.id !== greetingId);
    const nextActive =
      activeDraft.activeGreetingId === greetingId
        ? remaining[0]
        : remaining.find((g) => g.id === activeDraft.activeGreetingId) || remaining[0];
    patchActiveDraft({
      greetings: remaining,
      activeGreetingId: nextActive.id,
      initialMessage: nextActive.content,
    });
  };

  const handleGenerateNewScenarioTab = async () => {
    if (!activeDraft || isAnyBusy) return;
    if (
      !activeDraft.title.trim() &&
      !activeDraft.bio.trim() &&
      !activeDraft.personality.trim() &&
      !activeDraft.idea.trim()
    ) {
      setGenError('Generate or write a bot concept/personality first before creating alternate scenarios.');
      return;
    }
    setGenError('');
    setUndoSnapshot(activeDraft);

    const targetId = activeDraft.id;
    const activeTab = activeDraft.greetings.find((g) => g.id === activeDraft.activeGreetingId);
    const reuseCurrentEmptyTab = Boolean(activeTab && !activeTab.content.trim());
    const newTabId = reuseCurrentEmptyTab
      ? activeTab!.id
      : `g-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    const angle = altScenarioAngle.trim();
    const labelIdx = activeDraft.greetings.length + (reuseCurrentEmptyTab ? 0 : 1);

    setDrafts((prev) =>
      prev.map((d) => {
        if (d.id !== targetId) return d;
        if (reuseCurrentEmptyTab) {
          return {
            ...d,
            greetings: d.greetings.map((g) =>
              g.id === newTabId ? { ...g, angle: angle || g.angle } : g
            ),
            updatedAt: Date.now(),
          };
        }
        const added: JanitorGreeting = {
          id: newTabId,
          label: `Scenario ${labelIdx}`,
          angle: angle || undefined,
          content: '',
        };
        return {
          ...d,
          greetings: [...d.greetings, added],
          activeGreetingId: newTabId,
          initialMessage: '',
          updatedAt: Date.now(),
        };
      })
    );

    const controller = new AbortController();
    abortRef.current = controller;
    setIsGeneratingAltScenario(true);

    try {
      await generateAlternateInitialMessage({
        draft: activeDraft,
        scenarioAngle: angle,
        settings,
        signal: controller.signal,
        onStreamText: (text) => {
          setDrafts((prev) =>
            prev.map((d) => {
              if (d.id !== targetId) return d;
              return {
                ...d,
                activeGreetingId: newTabId,
                initialMessage: text,
                greetings: d.greetings.map((g) =>
                  g.id === newTabId ? { ...g, content: text } : g
                ),
                updatedAt: Date.now(),
              };
            })
          );
        },
      });
      setAltScenarioAngle('');
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setGenError(err instanceof Error ? err.message : 'Failed to generate alternate scenario.');
      }
    } finally {
      abortRef.current = null;
      setIsGeneratingAltScenario(false);
    }
  };

  const applyRevisionInstruction = async (instructionText: string, clearTweakBox = false) => {
    if (!activeDraft || !instructionText.trim() || isAnyBusy) return;
    setGenError('');
    setUndoSnapshot(activeDraft);
    const targetId = activeDraft.id;
    const controller = new AbortController();
    abortRef.current = controller;
    setIsRevising(true);

    try {
      await reviseJanitorBot({
        instruction: instructionText,
        draft: activeDraft,
        settings,
        signal: controller.signal,
        onStreamSections: (sections) => {
          setDrafts((prev) =>
            prev.map((d) => (d.id === targetId ? applySectionsToDraft(d, sections) : d))
          );
        },
      });
      if (clearTweakBox) setTweakInput('');
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setGenError(err instanceof Error ? err.message : 'Failed to apply tweaks.');
      }
    } finally {
      abortRef.current = null;
      setIsRevising(false);
    }
  };

  const handleFixUnderageSafeguard = () => {
    void applyRevisionInstruction(
      'STRICT AGE FIX: Replace ALL underage, minor, or sub-18 school references across Title, Bio, Personality, Scenario, and Initial Message with an explicit 19+ adult setting (university, academy-for-adults, workplace, or 19-28+ cast). State ages cleanly as 19+ adults (e.g. "University AU — all characters and {{user}} are consenting adults aged 19–25+") without repeating words like high school, underage, minor, or child even in disclaimers.'
    );
  };

  const handleUndo = () => {
    if (!undoSnapshot || isAnyBusy) return;
    setDrafts((prev) =>
      prev.map((d) => (d.id === undoSnapshot.id ? { ...undoSnapshot, updatedAt: Date.now() } : d))
    );
    setUndoSnapshot(null);
  };

  const handleExportTxt = () => {
    if (!activeDraft) return;
    const content = formatFullBotForClipboard(activeDraft);
    const slug = (activeDraft.title || 'janitor-bot')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || 'janitor-bot'}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // --- Bot Tester Actions ---
  const formatTesterToken = (text: string) => {
    const name = testerUserName.trim() || 'Alex';
    return text
      .replace(/\{\{user\}\}/gi, name)
      .replace(/\{\{char\}\}/gi, activeDraft?.chatName || 'Narrator');
  };

  const handleStartResetTest = (greetingIdOverride?: string) => {
    if (!activeDraft || isTesterStreaming) return;
    const gId = greetingIdOverride || testerGreetingId || activeDraft.activeGreetingId;
    if (greetingIdOverride) setTesterGreetingId(greetingIdOverride);
    const chosen =
      activeDraft.greetings.find((g) => g.id === gId) || activeDraft.greetings[0];
    const opening = (chosen?.content || activeDraft.initialMessage || '').trim();
    setTesterError('');
    if (opening) {
      setTesterMessages([
        {
          id: `open-${Date.now()}`,
          role: 'assistant',
          content: opening,
          isOpening: true,
        },
      ]);
    } else {
      setTesterMessages([]);
    }
  };

  const handleTesterSend = async (regenerateLast = false) => {
    if (!activeDraft || isTesterStreaming) return;
    const trimmed = testerInput.trim();
    if (!regenerateLast && !trimmed) return;

    let baseMessages = [...testerMessages];
    if (regenerateLast) {
      if (baseMessages.length > 0 && baseMessages[baseMessages.length - 1].role === 'assistant' && !baseMessages[baseMessages.length - 1].isOpening) {
        baseMessages = baseMessages.slice(0, -1);
      } else {
        return;
      }
    } else {
      const userMsg: TesterMessage = {
        id: `t-u-${Date.now()}`,
        role: 'user',
        content: trimmed,
      };
      baseMessages.push(userMsg);
      setTesterInput('');
    }

    const assistantId = `t-a-${Date.now()}`;
    const withPlaceholder: TesterMessage[] = [
      ...baseMessages,
      { id: assistantId, role: 'assistant', content: '', thinking: '' },
    ];
    setTesterMessages(withPlaceholder);
    setTesterError('');
    setIsTesterStreaming(true);

    const controller = new AbortController();
    testerAbortRef.current = controller;

    try {
      const historyPayload = baseMessages.map((m) => ({
        role: m.role,
        content: m.content,
      }));
      const res = await runBotTesterTurn({
        draft: activeDraft,
        testUserName: testerUserName,
        history: historyPayload,
        settings,
        signal: controller.signal,
        onUpdate: (partial) => {
          setTesterMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: partial.content, thinking: partial.thinking }
                : m
            )
          );
        },
      });
      setTesterMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, content: res.content, thinking: res.thinking } : m
        )
      );
      setTimeout(() => {
        testerScrollRef.current?.scrollTo({
          top: testerScrollRef.current.scrollHeight,
          behavior: 'smooth',
        });
      }, 40);
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setTesterError(err instanceof Error ? err.message : 'Test reply failed.');
        setTesterMessages((prev) => prev.filter((m) => m.id !== assistantId || m.content.trim().length > 0));
      }
    } finally {
      testerAbortRef.current = null;
      setIsTesterStreaming(false);
    }
  };

  const tokenStats = useMemo(() => {
    if (!activeDraft) {
      return { bio: 0, personality: 0, scenario: 0, initialMessage: 0, permanent: 0, total: 0 };
    }
    const bio = estimateTokens(activeDraft.bio);
    const personality = estimateTokens(activeDraft.personality);
    const scenario = estimateTokens(activeDraft.scenario);
    const initialMessage = estimateTokens(activeDraft.initialMessage);
    const title = estimateTokens(activeDraft.title);
    const chatName = estimateTokens(activeDraft.chatName);
    return {
      bio,
      personality,
      scenario,
      initialMessage,
      permanent: personality + scenario,
      total: title + chatName + bio + personality + scenario + initialMessage,
    };
  }, [activeDraft]);

  const hasAnyCardContent = Boolean(
    activeDraft &&
      (activeDraft.title.trim() ||
        activeDraft.bio.trim() ||
        activeDraft.personality.trim() ||
        activeDraft.scenario.trim() ||
        activeDraft.initialMessage.trim())
  );

  const isAnyBusy =
    isGeneratingAll ||
    isRevising ||
    isGeneratingIdeas ||
    isGeneratingAltScenario ||
    isReviewing ||
    isBatchApplying ||
    applyingFindingId !== null ||
    busyField !== null;

  const activeReviewReport = activeDraft ? reviewReportsByDraft[activeDraft.id] || null : null;

  const reviewerSettings = useMemo((): AppSettings => {
    if (reviewerProfileId === 'active') return settings;
    const picked = settings.profiles.find((p) => p.id === reviewerProfileId);
    if (!picked) return settings;
    return {
      ...settings,
      apiKey: picked.apiKey,
      baseUrl: picked.baseUrl,
      model: picked.model,
      apiFormat: picked.apiFormat,
    };
  }, [reviewerProfileId, settings]);

  const jumpToField = (field: JanitorFieldKey) => {
    setSubTab('builder');
    setHighlightedField(field);
    setTimeout(() => {
      const el = document.getElementById(FIELD_DOM_ID[field]);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
      }
    }, 90);
    setTimeout(() => {
      setHighlightedField((prev) => (prev === field ? null : prev));
    }, 2600);
  };

  const handleRunManagerReview = async () => {
    if (!activeDraft || isAnyBusy) return;
    if (!hasAnyCardContent && testerMessages.length === 0) {
      setReviewError('Write or generate at least one bot section first so the Manager has something to inspect.');
      return;
    }
    setReviewError('');
    setReviewRawPreview('');
    setSelectedFindingIds({});
    const targetDraftId = activeDraft.id;
    const controller = new AbortController();
    reviewerAbortRef.current = controller;
    setIsReviewing(true);

    try {
      const report = await runBotManagerReview({
        draft: activeDraft,
        testerTranscript: includeTesterInReview ? testerMessages : undefined,
        focusNote: reviewFocusNote,
        reviewerSettings,
        signal: controller.signal,
        onRawStream: (txt) => setReviewRawPreview(txt),
      });
      setReviewReportsByDraft((prev) => ({
        ...prev,
        [targetDraftId]: report,
      }));
      // Pre-select nothing — user explicitly chooses & authorizes what to apply
      setSelectedFindingIds({});
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setReviewError(err instanceof Error ? err.message : 'Manager review failed.');
      }
    } finally {
      reviewerAbortRef.current = null;
      setIsReviewing(false);
    }
  };

  const updateFindingField = (
    draftId: string,
    findingId: string,
    patch: { editInstruction?: string; status?: 'pending' | 'applied' | 'dismissed' }
  ) => {
    setReviewReportsByDraft((prev) => {
      const rep = prev[draftId];
      if (!rep) return prev;
      return {
        ...prev,
        [draftId]: {
          ...rep,
          findings: rep.findings.map((f) => (f.id === findingId ? { ...f, ...patch } : f)),
        },
      };
    });
  };

  const applySingleFindingFix = async (findingId: string) => {
    if (!activeDraft || !activeReviewReport || isAnyBusy) return;
    const finding = activeReviewReport.findings.find((f) => f.id === findingId);
    if (!finding || !finding.editInstruction.trim()) return;

    setReviewError('');
    setUndoSnapshot(activeDraft);
    const targetDraftId = activeDraft.id;
    const targetField = finding.targetField;
    const controller = new AbortController();
    abortRef.current = controller;
    setApplyingFindingId(findingId);

    try {
      await applyAuthorizedFieldEdit({
        draft: activeDraft,
        targetField,
        instruction: finding.editInstruction,
        settings,
        signal: controller.signal,
        onStreamText: (text) => {
          setDrafts((prev) =>
            prev.map((d) => {
              if (d.id !== targetDraftId) return d;
              if (targetField === 'initialMessage') {
                return {
                  ...d,
                  initialMessage: text,
                  greetings: d.greetings.map((g) =>
                    g.id === d.activeGreetingId ? { ...g, content: text } : g
                  ),
                  updatedAt: Date.now(),
                };
              }
              return { ...d, [targetField]: text, updatedAt: Date.now() };
            })
          );
        },
      });
      updateFindingField(targetDraftId, findingId, { status: 'applied' });
      setSelectedFindingIds((prev) => {
        const next = { ...prev };
        delete next[findingId];
        return next;
      });
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setReviewError(err instanceof Error ? err.message : 'Failed to apply authorized fix.');
      }
    } finally {
      abortRef.current = null;
      setApplyingFindingId(null);
    }
  };

  const handleAuthorizeSelectedFixes = async () => {
    if (!activeDraft || !activeReviewReport || isAnyBusy) return;
    const approved = activeReviewReport.findings.filter(
      (f) => selectedFindingIds[f.id] && f.status !== 'dismissed' && f.editInstruction.trim()
    );
    if (approved.length === 0) return;

    setReviewError('');
    setUndoSnapshot(activeDraft);
    const targetDraftId = activeDraft.id;
    const controller = new AbortController();
    abortRef.current = controller;
    setIsBatchApplying(true);

    // Maintain latest draft snapshot sequentially as each approved section updates
    let workingDraft: JanitorBotDraft = activeDraft;

    try {
      for (const finding of approved) {
        if (controller.signal.aborted) break;
        setApplyingFindingId(finding.id);
        const updatedText = await applyAuthorizedFieldEdit({
          draft: workingDraft,
          targetField: finding.targetField,
          instruction: finding.editInstruction,
          settings,
          signal: controller.signal,
          onStreamText: (text) => {
            setDrafts((prev) =>
              prev.map((d) => {
                if (d.id !== targetDraftId) return d;
                if (finding.targetField === 'initialMessage') {
                  return {
                    ...d,
                    initialMessage: text,
                    greetings: d.greetings.map((g) =>
                      g.id === d.activeGreetingId ? { ...g, content: text } : g
                    ),
                    updatedAt: Date.now(),
                  };
                }
                return { ...d, [finding.targetField]: text, updatedAt: Date.now() };
              })
            );
          },
        });

        workingDraft =
          finding.targetField === 'initialMessage'
            ? {
                ...workingDraft,
                initialMessage: updatedText,
                greetings: workingDraft.greetings.map((g) =>
                  g.id === workingDraft.activeGreetingId ? { ...g, content: updatedText } : g
                ),
              }
            : { ...workingDraft, [finding.targetField]: updatedText };

        updateFindingField(targetDraftId, finding.id, { status: 'applied' });
        setSelectedFindingIds((prev) => {
          const next = { ...prev };
          delete next[finding.id];
          return next;
        });
      }
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setReviewError(err instanceof Error ? err.message : 'Batch fix stopped with an error.');
      }
    } finally {
      abortRef.current = null;
      setApplyingFindingId(null);
      setIsBatchApplying(false);
    }
  };

  if (!activeDraft) return null;

  return (
    <div className="flex flex-col h-full min-w-0 w-full overflow-hidden bg-[#F5F6F8] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 px-3 sm:px-6 pt-safe bg-white/88 dark:bg-[#0B0E11]/95 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/[0.06] shrink-0">
        <div className="min-h-[56px] py-2 flex items-center justify-between gap-2 max-w-5xl mx-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                  Creator Studio
                </h1>
                <RunningCatBadge variant="compact" className="hidden sm:inline-flex" />
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate">
                <span>18+ Only</span>
                <span aria-hidden="true"> · </span>
                <span>Perm {tokenStats.permanent} tok</span>
                <span aria-hidden="true"> · </span>
                <span>Total {tokenStats.total} tok</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenModelSheet}
              title={settings.model}
              className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-[11px] font-mono text-slate-800 dark:text-slate-200 flex items-center gap-1 max-w-[115px] sm:max-w-[175px] apple-card"
            >
              <span className="truncate">{getShortModelName(settings.model)}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={handleSaveBot}
              title="Save this bot to Saved Bots library"
              className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors apple-card ${
                justSavedToast || activeDraft.isSaved
                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                  : 'bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border-slate-200/90 dark:border-white/[0.08] text-slate-800 dark:text-slate-200'
              }`}
            >
              {justSavedToast ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Saved</span>
                </>
              ) : activeDraft.isSaved ? (
                <>
                  <BookmarkCheck className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span className="hidden sm:inline">Saved</span>
                </>
              ) : (
                <>
                  <Bookmark className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300" />
                  <span className="hidden sm:inline">Save Bot</span>
                </>
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setDraftsMenuOpen((v) => !v)}
                className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 apple-card"
              >
                <FolderOpen className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span className="hidden md:inline">Drafts</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  ({drafts.length})
                </span>
              </button>

              {draftsMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.12] shadow-2xl p-2 z-30 space-y-1 max-h-80 overflow-y-auto apple-card">
                  <div className="flex items-center justify-between px-2 py-1">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Working Drafts</span>
                    <button
                      type="button"
                      onClick={handleNewBlank}
                      className="text-xs text-[var(--accent-text)] font-semibold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Blank</span>
                    </button>
                  </div>
                  {drafts.map((d) => {
                    const isActive = d.id === activeDraft.id;
                    const label =
                      d.title.trim() || d.idea.trim().slice(0, 32) || 'Untitled Blank Bot';
                    return (
                      <div
                        key={d.id}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                          isActive
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium'
                            : 'hover:bg-slate-100 dark:hover:bg-white/[0.05] text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveDraftId(d.id);
                            setDraftsMenuOpen(false);
                          }}
                          className="flex-1 text-left truncate min-h-[28px] flex items-center gap-1.5"
                        >
                          {d.isSaved && (
                            <BookmarkCheck className="w-3 h-3 text-[var(--accent-text)] shrink-0" />
                          )}
                          <span className="truncate">{label}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDraft(d.id)}
                          aria-label="Delete draft"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-200/60 dark:hover:bg-white/[0.06]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleNewBlank}
              disabled={isAnyBusy}
              title="Start a fresh blank bot"
              className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1 disabled:opacity-50 apple-card"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span className="hidden sm:inline">Blank</span>
            </button>
          </div>
        </div>

        {/* Sub-tab Switcher Bar */}
        <div className="max-w-5xl mx-auto pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'builder', label: 'Bot Builder', icon: Pencil },
              { id: 'designer', label: 'Bio Design', icon: Palette },
              {
                id: 'reviewer',
                label: activeReviewReport
                  ? `Bot Reviewer (${activeReviewReport.findings.filter((f) => f.status === 'pending').length})`
                  : 'Bot Reviewer',
                icon: ClipboardCheck,
              },
              {
                id: 'saved',
                label: `Saved Bots (${savedBots.length})`,
                icon: BookmarkCheck,
              },
              { id: 'tester', label: 'Bot Tester', icon: Play },
            ] as Array<{ id: MakerSubTab; label: string; icon: React.ComponentType<{ className?: string }> }>
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)]'
                    : 'bg-white dark:bg-[#13181E] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-slate-200/80 dark:border-white/[0.06] apple-card'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* SUB-TAB 1: BOT BUILDER */}
      {subTab === 'builder' && (
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 pb-24 lg:pb-8">
          <div className="max-w-5xl mx-auto space-y-5">
            <RunningCatBadge variant="card" />

            {!hasApiConfig && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
                <span>Add an API Profile or key in Settings so the generator can write bots for you.</span>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="min-h-[34px] px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-semibold text-amber-900 dark:text-amber-100"
                >
                  Open Settings
                </button>
              </div>
            )}

            {/* 18+ / 19+ Safeguard Banner & Live Scanner */}
            <div
              className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                !hasActiveSafeguardWarning
                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-slate-800 dark:text-slate-100'
                  : 'bg-rose-500/10 border-rose-500/35 text-rose-900 dark:text-rose-100'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                {!hasActiveSafeguardWarning ? (
                  <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="text-xs space-y-0.5 min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {!hasActiveSafeguardWarning
                      ? '18+ Only Safeguard Active — Zero Underage / No Child Characters'
                      : 'Possible Underage / Un-Aged School Wording Detected'}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {!hasActiveSafeguardWarning
                      ? 'All generated bots enforce strict 18+ adult boundaries. Any canonically younger character and {{user}} are automatically aged up to 19+ adults (zero minors, zero children).'
                      : `${safeguardResult.warnings.join(' · ')}${
                          safeguardResult.matches.length > 0
                            ? ` (Found: "${safeguardResult.matches.join('", "')}")`
                            : ''
                        }. Auto-rewrite to 19+ or dismiss if characters are already aged up.`}
                  </p>
                </div>
              </div>

              {hasActiveSafeguardWarning && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setDismissedSafeguardByDraft((prev) => ({
                        ...prev,
                        [activeDraft.id]: safeguardSignature,
                      }))
                    }
                    className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#0B0E11] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.12] text-xs font-medium text-slate-800 dark:text-slate-200"
                  >
                    Verified 19+ (Dismiss)
                  </button>
                  <button
                    type="button"
                    onClick={handleFixUnderageSafeguard}
                    disabled={isAnyBusy}
                    className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isRevising ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    <span>Fix Ages to 19+ via AI</span>
                  </button>
                </div>
              )}
            </div>

            {/* Top Idea & Concept Studio */}
            <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-4 apple-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Idea Generator &amp; Concept Studio
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click concept &amp; POV buttons, generate fresh 18+ bot ideas, or build straight into blank fields below.
                  </p>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activeProfile ? activeProfile.name : 'Default API'}
                </span>
              </div>

              {/* POV Selector */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                  Perspective (POV)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'any', label: 'Any POV' },
                      { id: 'male', label: 'Male POV' },
                      { id: 'female', label: 'Female POV' },
                    ] as Array<{ id: JanitorPov; label: string }>
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => patchActiveDraft({ pov: p.id })}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                        activeDraft.pov === p.id
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                          : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Multi-Select Concept / Theme Buttons */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Concepts &amp; Themes (click any combo — e.g. Horror + Male POV + NTR + Mystery)
                  </span>
                  {activeDraft.concepts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => patchActiveDraft({ concepts: [] })}
                      className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1"
                    >
                      <X className="w-3 h-3" />
                      <span>Clear ({activeDraft.concepts.length})</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {JANITOR_CONCEPT_TAGS.map((tag) => {
                    const selected = activeDraft.concepts.includes(tag.label);
                    const toneAccent =
                      tag.group === 'tone'
                        ? selected
                          ? 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-200'
                          : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:border-rose-500/35'
                        : selected
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                        : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:border-[var(--accent-border)]';

                    return (
                      <button
                        key={tag.label}
                        type="button"
                        onClick={() => toggleConceptTag(tag.label)}
                        aria-pressed={selected}
                        className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium transition-colors ${toneAccent}`}
                      >
                        {tag.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Seed Idea Textarea */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={!activeDraft.idea.trim()}
                    onClick={() => handleCopy('idea', activeDraft.idea)}
                    className="min-h-[28px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1 disabled:opacity-40"
                  >
                    {copiedKey === 'idea' ? <Check className="w-3 h-3 text-[var(--accent-text)]" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'idea' ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!activeDraft.idea}
                    onClick={() => patchActiveDraft({ idea: '' })}
                    className="min-h-[28px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-rose-500 flex items-center gap-1 disabled:opacity-40"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
                <textarea
                  value={activeDraft.idea}
                  onChange={(e) => patchActiveDraft({ idea: e.target.value })}
                  rows={3}
                  placeholder="Optional seed idea (or leave blank and just click concept tags + Generate Ideas)... e.g. Original dark-fantasy betrayal where {{user}} returns as a 23yo disgraced knight, or university anime AU (19+)..."
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent-border)] resize-y"
                />
              </div>

              {/* Mode / Depth / Lore / Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06]">
                    {(
                      [
                        { id: 'multi-narrator', label: 'Multi-Char (Narrator)' },
                        { id: 'single-char', label: 'Single Character' },
                      ] as Array<{ id: JanitorBotMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchActiveDraft({ mode: opt.id })}
                        className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition-colors ${
                          activeDraft.mode === opt.id
                            ? 'bg-white dark:bg-[#1F2731] text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/80 dark:border-white/[0.06]">
                    {(
                      [
                        { id: 'rich', label: 'Rich & Detailed' },
                        { id: 'balanced', label: 'Balanced' },
                      ] as Array<{ id: JanitorBotDepth; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchActiveDraft({ depth: opt.id })}
                        className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition-colors ${
                          activeDraft.depth === opt.id
                            ? 'bg-white dark:bg-[#1F2731] text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setUseWebLore((v) => !v)}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                      useWebLore
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                        : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Lore Search {useWebLore ? 'ON' : 'OFF'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {undoSnapshot && !isAnyBusy && (
                    <button
                      type="button"
                      onClick={handleUndo}
                      className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>Undo AI Edit</span>
                    </button>
                  )}

                  {isAnyBusy ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleGenerateIdeas}
                        className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-[var(--accent-border)] text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Generate Ideas</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void runGenerateFullBot()}
                        className="min-h-[40px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm"
                      >
                        <Bot className="w-4 h-4" />
                        <span>Generate Full Bot</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {isGeneratingIdeas && (
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3.5 py-3 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-text)]" />
                  <span>Brainstorming 4 19+ adult bot concepts tailored to your selected tags...</span>
                </div>
              )}

              {/* Clickable Generated Idea Cards */}
              {ideaCards.length > 0 && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Generated Concepts — pick one to use or build immediately
                    </span>
                    <button
                      type="button"
                      onClick={() => setIdeaCards([])}
                      className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {ideaCards.map((card) => (
                      <div
                        key={card.id}
                        className="rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] p-3.5 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                            {card.title}
                          </h3>
                          {card.tagline && (
                            <p className="text-xs text-[var(--accent-text)] leading-snug font-medium">
                              {card.tagline}
                            </p>
                          )}
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{card.pitch}</p>
                          {card.tags.length > 0 && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                              {card.tags.join(' · ')}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isAnyBusy}
                            onClick={() => {
                              patchActiveDraft({
                                idea: `${card.title}: ${card.tagline}\n${card.pitch}`,
                                title: activeDraft.title.trim() ? activeDraft.title : card.title,
                              });
                            }}
                            className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#13181E] hover:bg-slate-100 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.1] text-xs font-medium text-slate-800 dark:text-slate-200 disabled:opacity-40"
                          >
                            Use Idea
                          </button>
                          <button
                            type="button"
                            disabled={isAnyBusy}
                            onClick={() =>
                              void runGenerateFullBot(
                                `${card.title}: ${card.tagline}\n${card.pitch}`,
                                card.title
                              )
                            }
                            className="min-h-[36px] px-3 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white flex items-center gap-1 disabled:opacity-40"
                          >
                            <Bot className="w-3.5 h-3.5" />
                            <span>Build This Bot</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {genError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                  {genError}
                </div>
              )}

              {/* Live Revision / Tweak Input */}
              {hasAnyCardContent && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.06] flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={tweakInput}
                    onChange={(e) => setTweakInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void applyRevisionInstruction(tweakInput, true);
                      }
                    }}
                    placeholder="Ask AI to tweak this bot (e.g. add another 21+ character, darker betrayal twist, more lewd tension)..."
                    className="flex-1 min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent-border)]"
                  />
                  {tweakInput && (
                    <button
                      type="button"
                      onClick={() => setTweakInput('')}
                      aria-label="Clear tweak instruction"
                      className="min-h-[40px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void applyRevisionInstruction(tweakInput, true)}
                    disabled={isAnyBusy || !tweakInput.trim()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-slate-200 dark:border-white/[0.1] text-xs font-semibold text-[var(--accent-text)] flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    {isRevising ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Pencil className="w-3.5 h-3.5" />
                    )}
                    <span>Apply Tweak</span>
                  </button>
                </div>
              )}
            </section>

            {/* Copy-All, Save, Test & Export Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                JanitorAI Card Fields (starts blank — copy each box straight to JanitorAI)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubTab('reviewer')}
                  disabled={!hasAnyCardContent}
                  className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-amber-500/35 text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5 disabled:opacity-40 apple-card"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>Manager Review</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleStartResetTest();
                    setSubTab('tester');
                  }}
                  disabled={!hasAnyCardContent}
                  className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-[var(--accent-border)] text-xs font-semibold text-[var(--accent-text)] flex items-center gap-1.5 disabled:opacity-40 apple-card"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Test Bot</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('ALL', formatFullBotForClipboard(activeDraft))}
                  disabled={!hasAnyCardContent}
                  className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 disabled:opacity-40 apple-card"
                >
                  {copiedKey === 'ALL' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span className="text-[var(--accent-text)]">Copied All</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                      <span>Copy All</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleExportTxt}
                  disabled={!hasAnyCardContent}
                  className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 disabled:opacity-40 apple-card"
                >
                  <Download className="w-3.5 h-3.5 text-slate-400" />
                  <span>Export .TXT</span>
                </button>
              </div>
            </div>

            {/* 1. Title & 2. Chat Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div
                className={`rounded-2xl bg-white dark:bg-[#13181E] border p-3.5 space-y-2 transition-colors apple-card ${
                  highlightedField === 'title'
                    ? 'border-amber-400 ring-1 ring-amber-400/40'
                    : 'border-slate-200/85 dark:border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="jbot-title" className="text-xs font-semibold text-slate-900 dark:text-white">
                    Title
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleFieldAiAction('title', 'generate')}
                      disabled={isAnyBusy}
                      className="min-h-[30px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] text-slate-700 dark:text-slate-300 flex items-center gap-1 disabled:opacity-40"
                    >
                      {busyField === 'title' ? (
                        <Loader2 className="w-3 h-3 animate-spin text-[var(--accent-text)]" />
                      ) : (
                        <RefreshCw className="w-3 h-3 text-[var(--accent-text)]" />
                      )}
                      <span>AI</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy('title', activeDraft.title)}
                      disabled={!activeDraft.title}
                      className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1 disabled:opacity-40"
                    >
                      {copiedKey === 'title' ? (
                        <>
                          <Check className="w-3 h-3 text-[var(--accent-text)]" />
                          <span className="text-[var(--accent-text)]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-slate-400" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => patchActiveDraft({ title: '' })}
                      disabled={!activeDraft.title}
                      aria-label="Clear title"
                      className="min-h-[30px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-rose-500 flex items-center disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <input
                  id="jbot-title"
                  type="text"
                  value={activeDraft.title}
                  onChange={(e) => patchActiveDraft({ title: e.target.value })}
                  placeholder="Bot Title..."
                  className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-[var(--accent-border)]"
                />
              </div>

              <div
                className={`rounded-2xl bg-white dark:bg-[#13181E] border p-3.5 space-y-2 transition-colors apple-card ${
                  highlightedField === 'chatName'
                    ? 'border-amber-400 ring-1 ring-amber-400/40'
                    : 'border-slate-200/85 dark:border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="jbot-chatname" className="text-xs font-semibold text-slate-900 dark:text-white">
                    Chat Name
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => patchActiveDraft({ chatName: 'Narrator' })}
                      className="min-h-[30px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-[var(--accent-text)]"
                    >
                      Set Narrator
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy('chatName', activeDraft.chatName)}
                      disabled={!activeDraft.chatName}
                      className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1 disabled:opacity-40"
                    >
                      {copiedKey === 'chatName' ? (
                        <>
                          <Check className="w-3 h-3 text-[var(--accent-text)]" />
                          <span className="text-[var(--accent-text)]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-slate-400" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => patchActiveDraft({ chatName: '' })}
                      disabled={!activeDraft.chatName}
                      aria-label="Clear chat name"
                      className="min-h-[30px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-rose-500 flex items-center disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <input
                  id="jbot-chatname"
                  type="text"
                  value={activeDraft.chatName}
                  onChange={(e) => patchActiveDraft({ chatName: e.target.value })}
                  placeholder="e.g. Narrator or Character Name..."
                  className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-[var(--accent-border)]"
                />
              </div>
            </div>

            {/* 3. Bio */}
            <FieldEditorCard
              id="jbot-bio"
              label="Bio"
              hint="Hook, 19+ adult world premise & open invitation for {{user}}"
              tokens={tokenStats.bio}
              value={activeDraft.bio}
              rows={7}
              placeholder="Write or generate the public Bio..."
              isBusy={busyField === 'bio'}
              isHighlighted={highlightedField === 'bio'}
              disableAi={isAnyBusy}
              isCopied={copiedKey === 'bio'}
              onChange={(val) => patchActiveDraft({ bio: val })}
              onCopy={() => handleCopy('bio', activeDraft.bio)}
              onAiGenerate={() => handleFieldAiAction('bio', 'generate')}
              onAiExpand={() => handleFieldAiAction('bio', 'expand')}
              onAiPolish={() => handleFieldAiAction('bio', 'polish')}
            />

            {/* 4. Personality Field */}
            <FieldEditorCard
              id="jbot-personality"
              label="Personality Field"
              hint="19+ Character Directory, AU Notes, Premise, Dynamics, Conflict & Theme"
              tokens={tokenStats.personality}
              value={activeDraft.personality}
              rows={12}
              placeholder="Write or generate the Personality definition..."
              isBusy={busyField === 'personality'}
              isHighlighted={highlightedField === 'personality'}
              disableAi={isAnyBusy}
              isCopied={copiedKey === 'personality'}
              onChange={(val) => patchActiveDraft({ personality: val })}
              onCopy={() => handleCopy('personality', activeDraft.personality)}
              onAiGenerate={() => handleFieldAiAction('personality', 'generate')}
              onAiExpand={() => handleFieldAiAction('personality', 'expand')}
              onAiPolish={() => handleFieldAiAction('personality', 'polish')}
            />

            {/* 5. Scenario */}
            <FieldEditorCard
              id="jbot-scenario"
              label="Scenario"
              hint="Response formatting rules (*actions*, &quot;dialogue&quot;, `thoughts`) & scene setup"
              tokens={tokenStats.scenario}
              value={activeDraft.scenario}
              rows={6}
              placeholder="Write, insert RP format rules, or generate the Scenario..."
              isBusy={busyField === 'scenario'}
              isHighlighted={highlightedField === 'scenario'}
              disableAi={isAnyBusy}
              isCopied={copiedKey === 'scenario'}
              extraAction={
                <button
                  type="button"
                  onClick={() =>
                    patchActiveDraft({
                      scenario: activeDraft.scenario.trim()
                        ? `${RP_SCENARIO_FORMAT_TEMPLATE}\n\n${activeDraft.scenario.trim()}`
                        : RP_SCENARIO_FORMAT_TEMPLATE,
                    })
                  }
                  className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-[var(--accent-text)]"
                >
                  Insert RP Format
                </button>
              }
              onChange={(val) => patchActiveDraft({ scenario: val })}
              onCopy={() => handleCopy('scenario', activeDraft.scenario)}
              onAiGenerate={() => handleFieldAiAction('scenario', 'generate')}
              onAiPolish={() => handleFieldAiAction('scenario', 'polish')}
            />

            {/* 6. Initial Message with Multi-Scenario Tabs */}
            <FieldEditorCard
              id="jbot-initial"
              label="Initial Message"
              hint="One continuous scene (*Location. Day, Time.*), short alternating *action beats* &quot;dialogue&quot;, ending right before {{user}} acts"
              tokens={tokenStats.initialMessage}
              value={activeDraft.initialMessage}
              rows={12}
              placeholder="Write or generate the opening Initial Message..."
              isBusy={busyField === 'initialMessage' || isGeneratingAltScenario}
              isHighlighted={highlightedField === 'initialMessage'}
              disableAi={isAnyBusy}
              isCopied={copiedKey === 'initialMessage'}
              headerSubContent={
                <div className="space-y-2.5 pt-1 pb-1">
                  {/* Scenario Greeting Tabs */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeDraft.greetings.map((g, idx) => {
                      const isTabActive = g.id === activeDraft.activeGreetingId;
                      return (
                        <div
                          key={g.id}
                          className={`inline-flex items-center rounded-lg border text-xs font-medium overflow-hidden ${
                            isTabActive
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                              : 'bg-slate-50 dark:bg-[#0B0E11] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={isAnyBusy}
                            onClick={() => handleSelectGreetingTab(g.id)}
                            className="min-h-[32px] px-2.5 text-left disabled:opacity-50"
                          >
                            {g.label || `Scenario ${idx + 1}`}
                            {g.content.trim() ? '' : ' (empty)'}
                          </button>
                          {activeDraft.greetings.length > 1 && (
                            <button
                              type="button"
                              disabled={isAnyBusy}
                              onClick={() => handleDeleteGreetingTab(g.id)}
                              aria-label={`Remove ${g.label}`}
                              className="min-h-[32px] px-1.5 text-slate-400 hover:text-rose-500 border-l border-slate-200 dark:border-white/[0.06]"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      disabled={isAnyBusy}
                      onClick={handleAddBlankGreetingTab}
                      className="min-h-[32px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0E11] hover:bg-slate-100 dark:hover:bg-[#1A2129] border border-dashed border-slate-300 dark:border-white/[0.15] text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1 disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>Blank Tab</span>
                    </button>
                  </div>

                  {/* Generate New Related Scenario Controls */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={altScenarioAngle}
                      onChange={(e) => setAltScenarioAngle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void handleGenerateNewScenarioTab();
                        }
                      }}
                      placeholder="Optional angle for new scenario (e.g. Late night betrayal reveal, cozy rain-in, or tense ambush)..."
                      className="flex-1 min-h-[36px] rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent-border)]"
                    />
                    <button
                      type="button"
                      disabled={isAnyBusy}
                      onClick={handleGenerateNewScenarioTab}
                      className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200 dark:hover:bg-[#232D38] border border-[var(--accent-border)] text-xs font-semibold text-[var(--accent-text)] flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-40"
                    >
                      {isGeneratingAltScenario ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>+ Generate New Scenario</span>
                    </button>
                  </div>
                </div>
              }
              onChange={(val) => patchActiveDraft({ initialMessage: val })}
              onCopy={() => handleCopy('initialMessage', activeDraft.initialMessage)}
              onAiGenerate={() => handleFieldAiAction('initialMessage', 'generate')}
              onAiExpand={() => handleFieldAiAction('initialMessage', 'expand')}
              onAiPolish={() => handleFieldAiAction('initialMessage', 'polish')}
            />
          </div>
        </div>
      )}

      {/* SUB-TAB 2: INDEPENDENT MANAGER / LAST BOSS BOT REVIEWER */}
      {subTab === 'reviewer' && (
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 pb-24 lg:pb-8">
          <div className="max-w-5xl mx-auto space-y-5">
            {/* Reviewer Control Console */}
            <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-4 apple-card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                    Bot Reviewer &amp; Quality Manager
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-2xl">
                    An independent reviewing entity audits your bot card and test-chat turns for lapses, pacing gaps, 18+/19+ compliance, and formatting bugs. Nothing changes unless you authorize it—jump directly to any field or approve specific fixes only.
                  </p>
                </div>

                {undoSnapshot && !isAnyBusy && (
                  <button
                    type="button"
                    onClick={handleUndo}
                    className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
                  >
                    <Undo2 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-300" />
                    <span>Undo Last Authorized Fix</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="space-y-1.5 block">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                    Reviewer Entity Model / API Profile
                  </span>
                  <select
                    value={reviewerProfileId}
                    onChange={(e) => setReviewerProfileId(e.target.value)}
                    disabled={isReviewing || isBatchApplying}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent-border)]"
                  >
                    <option value="active">
                      Use Current Model ({getShortModelName(settings.model)})
                    </option>
                    {settings.profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {getShortModelName(p.model)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                    What should the Manager check closely? (Optional)
                  </span>
                  <input
                    type="text"
                    value={reviewFocusNote}
                    onChange={(e) => setReviewFocusNote(e.target.value)}
                    placeholder="e.g. Check if betrayal feels harsh enough, verify 19+ ages, check test chat voice..."
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent-border)]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeTesterInReview}
                    onChange={(e) => setIncludeTesterInReview(e.target.checked)}
                    className="w-4 h-4 rounded accent-[var(--accent-solid)]"
                  />
                  <span>
                    Include Bot Tester conversation ({testerMessages.length} message
                    {testerMessages.length === 1 ? '' : 's'}) in review
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  {isReviewing ? (
                    <button
                      type="button"
                      onClick={() => reviewerAbortRef.current?.abort()}
                      className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop Review</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRunManagerReview}
                      disabled={isAnyBusy}
                      className="min-h-[40px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40 shadow-sm"
                    >
                      <ClipboardCheck className="w-4 h-4" />
                      <span>
                        {activeReviewReport ? 'Re-Run Manager Audit' : 'Run Manager Audit'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {reviewError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                  {reviewError}
                </div>
              )}

              {isReviewing && (
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] p-3 space-y-2">
                  <div className="flex items-center gap-2 text-xs text-[var(--accent-text)] font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      Manager entity ({getShortModelName(reviewerSettings.model)}) is inspecting every section and test turn...
                    </span>
                  </div>
                  {reviewRawPreview && (
                    <pre className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-pre-wrap max-h-36 overflow-y-auto">
                      {reviewRawPreview.slice(-900)}
                    </pre>
                  )}
                </div>
              )}
            </section>

            {/* Audit Results */}
            {!activeReviewReport && !isReviewing ? (
              <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-8 text-center space-y-3 apple-card">
                <ClipboardCheck className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">No audit report yet</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Click &ldquo;Run Manager Audit&rdquo; above to get a second-opinion review of lapses, overall cohesion, and targeted single-field fixes you can authorize one by one.
                  </p>
                </div>
              </div>
            ) : (
              activeReviewReport && (
                <div className="space-y-4">
                  {/* Overall Observation & Strengths */}
                  <section className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3 apple-card">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Overall Observation</h3>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        Audited by {getShortModelName(activeReviewReport.reviewerModel)} ·{' '}
                        {new Date(activeReviewReport.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {activeReviewReport.overallObservation}
                    </p>
                    {activeReviewReport.strengths.length > 0 && (
                      <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.06] space-y-1.5">
                        <span className="text-xs font-semibold text-[var(--accent-text)] block">
                          What Works Well
                        </span>
                        <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 list-disc pl-5">
                          {activeReviewReport.strengths.map((s, idx) => (
                            <li key={idx}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>

                  {/* Batch Authorization Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Observed Lapses &amp; Suggested Edits ({activeReviewReport.findings.length})
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {' '}
                        — review each item, jump directly to edit, or authorize only what you approve
                      </span>
                    </div>

                    {Object.values(selectedFindingIds).some(Boolean) && (
                      <button
                        type="button"
                        disabled={isAnyBusy}
                        onClick={handleAuthorizeSelectedFixes}
                        className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40"
                      >
                        {isBatchApplying ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>
                          Authorize Selected Fixes (
                          {
                            activeReviewReport.findings.filter(
                              (f) => selectedFindingIds[f.id] && f.status !== 'dismissed'
                            ).length
                          }
                          )
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Individual Finding Cards */}
                  <div className="space-y-3">
                    {activeReviewReport.findings.map((finding) => {
                      const isApplied = finding.status === 'applied';
                      const isDismissed = finding.status === 'dismissed';
                      const isApplyingThis = applyingFindingId === finding.id;
                      const isChecked = Boolean(selectedFindingIds[finding.id]);
                      const fieldLabel = FIELD_DISPLAY_NAME[finding.targetField];

                      const severityColor =
                        finding.severity === 'high'
                          ? 'text-rose-600 dark:text-rose-300'
                          : finding.severity === 'medium'
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-slate-500 dark:text-slate-400';

                      return (
                        <article
                          key={finding.id}
                          className={`rounded-2xl bg-white dark:bg-[#13181E] border p-4 space-y-3 transition-opacity apple-card ${
                            isDismissed
                              ? 'border-slate-200/50 dark:border-white/[0.04] opacity-50'
                              : isApplied
                              ? 'border-[var(--accent-border)]'
                              : 'border-slate-200/85 dark:border-white/[0.08]'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={isAnyBusy || isDismissed}
                                aria-label={`Select fix for ${finding.title}`}
                                onChange={(e) =>
                                  setSelectedFindingIds((prev) => ({
                                    ...prev,
                                    [finding.id]: e.target.checked,
                                  }))
                                }
                                className="mt-1 w-4 h-4 rounded accent-[var(--accent-solid)] shrink-0 cursor-pointer"
                              />
                              <div className="space-y-0.5 min-w-0">
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                  <span className="text-[var(--accent-text)] font-semibold">
                                    {fieldLabel}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{finding.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className={severityColor}>
                                    {finding.severity.toUpperCase()} priority
                                  </span>
                                  {isApplied && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[var(--accent-text)] font-semibold">
                                        Applied
                                      </span>
                                    </>
                                  )}
                                  {isDismissed && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-slate-500">Dismissed</span>
                                    </>
                                  )}
                                </div>
                                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                                  {finding.title}
                                </h4>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => jumpToField(finding.targetField)}
                              className="min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.1] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1 shrink-0"
                            >
                              <span>Jump to {fieldLabel}</span>
                              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
                            <div className="space-y-1">
                              <span className="font-semibold text-slate-800 dark:text-slate-300 block">
                                Observation / Lapse
                              </span>
                              <p className="text-slate-600 dark:text-slate-300">{finding.observation}</p>
                            </div>
                            <div className="space-y-1">
                              <span className="font-semibold text-[var(--accent-text)] block">
                                Manager Suggestion
                              </span>
                              <p className="text-slate-600 dark:text-slate-300">{finding.suggestion}</p>
                            </div>
                          </div>

                          <div className="space-y-1.5 pt-1">
                            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                              Authorized Edit Instruction (runs ONLY on {fieldLabel} — editable before you approve)
                            </label>
                            <textarea
                              value={finding.editInstruction}
                              onChange={(e) =>
                                updateFindingField(activeDraft.id, finding.id, {
                                  editInstruction: e.target.value,
                                })
                              }
                              rows={2}
                              disabled={isAnyBusy || isDismissed}
                              className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent-border)] resize-y"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isAnyBusy || !finding.editInstruction.trim() || isDismissed}
                                onClick={() => void applySingleFindingFix(finding.id)}
                                className="min-h-[36px] px-3.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40"
                              >
                                {isApplyingThis ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Updating {fieldLabel}...</span>
                                  </>
                                ) : isApplied ? (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    <span>Re-Apply to {fieldLabel}</span>
                                  </>
                                ) : (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Authorize &amp; Replace Only {fieldLabel}</span>
                                  </>
                                )}
                              </button>

                              {isApplied && (
                                <button
                                  type="button"
                                  onClick={() => jumpToField(finding.targetField)}
                                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-[var(--accent-border)] text-xs font-medium text-[var(--accent-text)]"
                                >
                                  Inspect Updated Field
                                </button>
                              )}
                            </div>

                            {!isApplied && (
                              <button
                                type="button"
                                disabled={isAnyBusy}
                                onClick={() =>
                                  updateFindingField(activeDraft.id, finding.id, {
                                    status: isDismissed ? 'pending' : 'dismissed',
                                  })
                                }
                                className="min-h-[34px] px-2.5 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                              >
                                {isDismissed ? 'Restore' : 'Dismiss'}
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: SAVED BOTS LIBRARY */}
      {subTab === 'saved' && (
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 pb-24 lg:pb-8">
          <div className="max-w-5xl mx-auto space-y-4">
            <RunningCatBadge variant="card" />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                  Saved Bots Library
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Your saved JanitorAI bots stay ready here to inspect, copy, revise, or test anytime.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={savedSearch}
                  onChange={(e) => setSavedSearch(e.target.value)}
                  placeholder="Search saved bots or concepts..."
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200 dark:border-white/[0.08] text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent-border)] apple-card"
                />
              </div>
            </div>

            {filteredSavedBots.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-8 text-center space-y-3 apple-card">
                <Bookmark className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {savedBots.length === 0 ? 'No saved bots yet' : 'No matching saved bots'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {savedBots.length === 0
                      ? 'Build or paste a bot in Bot Builder, then click "Save Bot" in the top bar so you can always come back to it.'
                      : 'Try a different search keyword or clear your search filter.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab('builder')}
                  className="min-h-[38px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white"
                >
                  Back to Bot Builder
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredSavedBots.map((bot) => {
                  const totalTok =
                    estimateTokens(bot.title) +
                    estimateTokens(bot.chatName) +
                    estimateTokens(bot.bio) +
                    estimateTokens(bot.personality) +
                    estimateTokens(bot.scenario) +
                    estimateTokens(bot.initialMessage);
                  const savedDate = new Date(bot.savedAt || bot.updatedAt).toLocaleDateString();
                  const isCurrent = bot.id === activeDraft.id;

                  return (
                    <article
                      key={bot.id}
                      className={`rounded-2xl bg-white dark:bg-[#13181E] border p-4 flex flex-col justify-between gap-3 apple-card ${
                        isCurrent ? 'border-[var(--accent-border)]' : 'border-slate-200/85 dark:border-white/[0.08]'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {bot.title.trim() || 'Untitled Bot'}
                            </h3>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                              <span>{bot.chatName.trim() || 'Narrator'}</span>
                              <span aria-hidden="true"> · </span>
                              <span>{bot.pov.toUpperCase()} POV</span>
                              <span aria-hidden="true"> · </span>
                              <span>{bot.greetings.length} scenario{bot.greetings.length === 1 ? '' : 's'}</span>
                              <span aria-hidden="true"> · </span>
                              <span>~{totalTok} tok</span>
                            </p>
                          </div>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">{savedDate}</span>
                        </div>

                        {bot.concepts.length > 0 && (
                          <p className="text-[11px] font-medium text-[var(--accent-text)]">
                            {bot.concepts.join(' · ')}
                          </p>
                        )}

                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed">
                          {bot.bio.trim() || bot.idea.trim() || 'No bio preview yet.'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveDraftId(bot.id);
                            setSubTab('builder');
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white"
                        >
                          Open in Builder
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveDraftId(bot.id);
                            setSubTab('tester');
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-[var(--accent-border)] text-xs font-medium text-[var(--accent-text)] flex items-center gap-1"
                        >
                          <Play className="w-3 h-3" />
                          <span>Test</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy(`saved-${bot.id}`, formatFullBotForClipboard(bot))}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1"
                        >
                          {copiedKey === `saved-${bot.id}` ? (
                            <>
                              <Check className="w-3 h-3 text-[var(--accent-text)]" />
                              <span className="text-[var(--accent-text)]">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-slate-400" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateDraft(bot)}
                          title="Duplicate bot"
                          className="min-h-[34px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-700 dark:text-slate-300"
                        >
                          <CopyPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDraft(bot.id)}
                          title="Delete saved bot"
                          className="min-h-[34px] px-2 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-400 hover:text-rose-500 ml-auto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: LIVE BOT TESTER */}
      {subTab === 'tester' && (
        <div className="flex-1 flex flex-col min-h-0 max-w-5xl w-full mx-auto px-3 sm:px-6 pt-3 pb-2">
          {/* Tester Controls Bar */}
          <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-3 mb-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0 apple-card">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-xs">
                <MessageSquare className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[180px] sm:max-w-[260px]">
                  {activeDraft.title.trim() || 'Untitled Bot'}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  as {activeDraft.chatName.trim() || 'Narrator'}
                </span>
              </div>

              {activeDraft.greetings.length > 0 && (
                <select
                  aria-label="Opening scenario for test chat"
                  value={testerGreetingId}
                  onChange={(e) => handleStartResetTest(e.target.value)}
                  disabled={isTesterStreaming}
                  className="min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[var(--accent-border)]"
                >
                  {activeDraft.greetings.map((g, i) => (
                    <option key={g.id} value={g.id}>
                      {g.label || `Scenario ${i + 1}`}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span>You:</span>
                <input
                  type="text"
                  value={testerUserName}
                  onChange={(e) => setTesterUserName(e.target.value)}
                  placeholder="Alex"
                  className="w-24 min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[var(--accent-border)]"
                />
              </label>

              <button
                type="button"
                onClick={() => setSubTab('reviewer')}
                disabled={!hasAnyCardContent && testerMessages.length === 0}
                className="min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-amber-500/35 text-xs font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1.5 disabled:opacity-40"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Manager Review</span>
              </button>

              <button
                type="button"
                onClick={() => handleStartResetTest()}
                disabled={isTesterStreaming}
                className="min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5 disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Reset Chat</span>
              </button>
            </div>
          </div>

          {hasActiveSafeguardWarning && (
            <div className="mb-3 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200 shrink-0">
              <span>Safeguard warning in draft ({safeguardResult.warnings[0]}). Switch to Builder to fix or verify 19+.</span>
              <button
                type="button"
                onClick={() => setSubTab('builder')}
                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold shrink-0"
              >
                Go Fix
              </button>
            </div>
          )}

          {/* Tester Conversation Scroll Area */}
          <div
            ref={testerScrollRef}
            className="flex-1 overflow-y-auto space-y-4 pr-1 pb-4"
          >
            {testerMessages.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-6 text-center space-y-2.5 my-6 apple-card">
                <Bot className="w-8 h-8 text-[var(--accent-text)] mx-auto" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Ready to Test Your Bot</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {activeDraft.personality.trim()
                    ? 'No Initial Message is written yet, or click Reset Chat after generating one — you can still send a test message below to test Personality & Scenario formatting.'
                    : 'Generate or write a Personality, Scenario, and Initial Message in Bot Builder first, then test live RP conversation here.'}
                </p>
                {!activeDraft.personality.trim() && (
                  <button
                    type="button"
                    onClick={() => setSubTab('builder')}
                    className="min-h-[36px] px-4 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white"
                  >
                    Open Bot Builder
                  </button>
                )}
              </div>
            ) : (
              testerMessages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const rendered = formatTesterToken(msg.content);
                const formatCheck = !isUser && rendered.trim() ? checkRpFormatCompliance(rendered) : null;
                const isLastAssistant =
                  !isUser && !msg.isOpening && idx === testerMessages.length - 1;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    {isUser ? (
                      <div className="max-w-[85%] rounded-2xl bg-[var(--accent-bubble)] text-white px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap shadow-sm">
                        {msg.content}
                      </div>
                    ) : (
                      <div className="w-full rounded-2xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-2.5 apple-card">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--accent-text)]">
                            {activeDraft.chatName.trim() || 'Narrator'}
                            {msg.isOpening ? ' · Opening Greeting' : ''}
                          </span>
                          <div className="flex items-center gap-2">
                            {isLastAssistant && !isTesterStreaming && (
                              <button
                                type="button"
                                onClick={() => void handleTesterSend(true)}
                                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Regenerate</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopy(`tester-${msg.id}`, rendered)}
                              className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1"
                            >
                              {copiedKey === `tester-${msg.id}` ? (
                                <>
                                  <Check className="w-3 h-3 text-[var(--accent-text)]" />
                                  <span className="text-[var(--accent-text)]">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {msg.thinking && (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedThinkingIds((prev) => ({
                                  ...prev,
                                  [msg.id]: !prev[msg.id],
                                }))
                              }
                              className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 underline underline-offset-2"
                            >
                              {expandedThinkingIds[msg.id] ? 'Hide thinking' : 'Show thinking'}
                            </button>
                            {expandedThinkingIds[msg.id] && (
                              <div className="mt-1.5 p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.06] text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
                                {msg.thinking}
                              </div>
                            )}
                          </div>
                        )}

                        {rendered ? (
                          <div className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                            <MarkdownRenderer
                              content={rendered}
                              syntaxTheme={settings.syntaxTheme}
                              isStreaming={isTesterStreaming && isLastAssistant}
                            />
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-1">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-text)]" />
                            <span>Writing roleplay response...</span>
                          </div>
                        )}

                        {formatCheck && (
                          <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-medium text-slate-700 dark:text-slate-300">RP Format Check:</span>
                            <span className={formatCheck.hasDialogue ? 'text-[var(--accent-text)] font-medium' : 'text-slate-400 dark:text-slate-500'}>
                              "Dialogue" {formatCheck.hasDialogue ? '✓' : '—'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={formatCheck.hasNarration ? 'text-[var(--accent-text)] font-medium' : 'text-slate-400 dark:text-slate-500'}>
                              *Narration* {formatCheck.hasNarration ? '✓' : '—'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={formatCheck.hasThoughts ? 'text-[var(--accent-text)] font-medium' : 'text-slate-400 dark:text-slate-500'}>
                              `Thoughts` {formatCheck.hasThoughts ? '✓' : '—'}
                            </span>
                            {formatCheck.mixedWarning && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-600 dark:text-amber-300">
                                  Warning: dialogue quotes detected inside *narration*
                                </span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {testerError && (
            <div className="mb-2 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200 shrink-0">
              {testerError}
            </div>
          )}

          {/* Tester Composer */}
          <div className="shrink-0 pb-16 lg:pb-2 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
            <div className="flex items-end gap-2 bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] rounded-2xl p-2 apple-card">
              <textarea
                value={testerInput}
                onChange={(e) => setTesterInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleTesterSend(false);
                  }
                }}
                rows={2}
                placeholder={`Reply as ${testerUserName.trim() || 'Alex'} to test dialogue, narration & memory...`}
                className="flex-1 bg-transparent px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none max-h-28"
              />
              {isTesterStreaming ? (
                <button
                  type="button"
                  onClick={() => testerAbortRef.current?.abort()}
                  aria-label="Stop test response"
                  className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shrink-0"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleTesterSend(false)}
                  disabled={!testerInput.trim()}
                  aria-label="Send test message"
                  className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white flex items-center justify-center shrink-0 disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 5: BIO & CSS DESIGNER */}
      {subTab === 'designer' && (
        <JanitorBioDesigner
          draft={activeDraft}
          settings={settings}
          onPatchDraft={patchActiveDraft}
          onOpenSettings={onOpenSettings}
        />
      )}
    </div>
  );
};

interface FieldEditorCardProps {
  id: string;
  label: string;
  hint: string;
  tokens: number;
  value: string;
  rows: number;
  placeholder: string;
  isBusy: boolean;
  isHighlighted?: boolean;
  disableAi: boolean;
  isCopied: boolean;
  extraAction?: React.ReactNode;
  headerSubContent?: React.ReactNode;
  onChange: (value: string) => void;
  onCopy: () => void;
  onAiGenerate: () => void;
  onAiExpand?: () => void;
  onAiPolish?: () => void;
}

const FieldEditorCard: React.FC<FieldEditorCardProps> = ({
  id,
  label,
  hint,
  tokens,
  value,
  rows,
  placeholder,
  isBusy,
  isHighlighted,
  disableAi,
  isCopied,
  extraAction,
  headerSubContent,
  onChange,
  onCopy,
  onAiGenerate,
  onAiExpand,
  onAiPolish,
}) => {
  return (
    <section
      className={`rounded-2xl bg-white dark:bg-[#13181E] border p-4 space-y-2.5 transition-colors apple-card ${
        isHighlighted ? 'border-amber-400 ring-1 ring-amber-400/40' : 'border-slate-200/85 dark:border-white/[0.08]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <label htmlFor={id} className="text-sm font-semibold text-slate-900 dark:text-white">
              {label}
            </label>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              · ~{tokens} tok
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {extraAction}
          <button
            type="button"
            onClick={onAiGenerate}
            disabled={disableAi}
            className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1 disabled:opacity-40"
          >
            {isBusy ? (
              <Loader2 className="w-3 h-3 animate-spin text-[var(--accent-text)]" />
            ) : (
              <RefreshCw className="w-3 h-3 text-[var(--accent-text)]" />
            )}
            <span>{value.trim() ? 'Rewrite' : 'Generate'}</span>
          </button>

          {onAiExpand && value.trim() && (
            <button
              type="button"
              onClick={onAiExpand}
              disabled={disableAi}
              className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-slate-700 dark:text-slate-300 disabled:opacity-40"
            >
              Expand
            </button>
          )}

          {onAiPolish && value.trim() && (
            <button
              type="button"
              onClick={onAiPolish}
              disabled={disableAi}
              className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-slate-200 dark:hover:bg-[#1A2129] border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-slate-700 dark:text-slate-300 disabled:opacity-40"
            >
              Polish
            </button>
          )}

          <button
            type="button"
            onClick={onCopy}
            disabled={!value.trim()}
            className="min-h-[32px] px-3 rounded-lg bg-[var(--accent-soft)] hover:opacity-85 border border-[var(--accent-border)] text-[11px] font-semibold text-[var(--accent-text)] flex items-center gap-1 disabled:opacity-40"
          >
            {isCopied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Copied</span>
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
            onClick={() => onChange('')}
            disabled={!value}
            title={`Clear ${label}`}
            className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#0B0E11] hover:bg-rose-500/10 border border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-rose-500 flex items-center gap-1 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>
      </div>

      {headerSubContent}

      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        placeholder={placeholder}
        className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200 dark:border-white/[0.08] px-3.5 py-3 text-[13px] sm:text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-[var(--accent-border)] resize-y font-sans"
      />
    </section>
  );
};
