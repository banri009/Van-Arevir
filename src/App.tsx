import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bot,
  List,
  MessageCircle,
  Settings as SettingsIcon,
  Smartphone,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import {
  ApiProfile,
  AppSettings,
  AppTab,
  ChatMessage,
  Conversation,
  MessageAttachment,
} from './types/chat';
import {
  clearAllConversations,
  deleteConversationById,
  loadAllConversations,
  loadSettings,
  ParsedBackupSummary,
  restoreFullAppBackup,
  saveConversation,
  saveSettings,
} from './utils/storage';
import {
  extractUrlsFromText,
  inspectLink,
  performWebSearch,
  resolveWebSearchIntent,
  scanAvailableModels,
  sendChatRequest,
} from './utils/aiClient';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { ChatTab } from './components/ChatTab';
import { ChatsTab } from './components/ChatsTab';
import { SettingsTab } from './components/SettingsTab';
import { AttachSheet } from './components/AttachSheet';
import { ModelSelectorSheet } from './components/ModelSelectorSheet';
import { ExportModal } from './components/ExportModal';
import { AndroidApkModal } from './components/AndroidApkModal';
import { JanitorMakerTab } from './components/JanitorMakerTab';
import { AppBuilderTab } from './components/AppBuilderTab';
import { ArevirSmileyAvatar } from './components/ArevirSmileyAvatar';
import { ChibiAppContext, ChibiCompanion } from './components/ChibiCompanion';

function makeTitleFromText(text: string, attachments: MessageAttachment[]): string {
  const cleaned = text.replace(/https?:\/\/\S+/g, '').trim();
  if (cleaned) {
    return cleaned.length > 44 ? `${cleaned.slice(0, 44)}...` : cleaned;
  }
  if (attachments.length > 0) {
    return attachments[0].name;
  }
  return 'New Chat';
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('chat');
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const [isScanningModels, setIsScanningModels] = useState(false);
  const [scanError, setScanError] = useState('');

  const [attachOpen, setAttachOpen] = useState(false);
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [androidModalOpen, setAndroidModalOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [restoreNonce, setRestoreNonce] = useState(0);
  const [screenPrankEffect, setScreenPrankEffect] = useState<'none' | 'shake' | 'tilt'>('none');
  const [chibiSetupNonce, setChibiSetupNonce] = useState(0);
  const [chibiActivity, setChibiActivity] = useState<{
    activityLabel: string;
    recentQuery: string;
    eventNonce: number;
  }>({
    activityLabel: 'Browsing home',
    recentQuery: '',
    eventNonce: 0,
  });

  const abortRef = useRef<AbortController | null>(null);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled } = usePWAInstall();

  useEffect(() => {
    loadAllConversations().then((list) => {
      setConversations(list);
      if (list.length > 0) {
        setActiveChatId(list[0].id);
      }
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const isLight = settings.themeMode === 'light';
    root.classList.toggle('dark', !isLight);
    root.dataset.accent = settings.accentColor || 'emerald';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        isLight ? '#F5F6F8' : settings.accentColor === 'cyberpunk' ? '#07080F' : '#0B0E11'
      );
    }
  }, [settings.themeMode, settings.accentColor]);

  // Notify Chibi companion when switching screens
  useEffect(() => {
    const tabLabels: Record<AppTab, string> = {
      chat: 'Chatting in main chat',
      chats: 'Browsing conversation list',
      builder: 'Building an app in App Builder',
      janitor: 'Creating bots & Bio designs in Creator Studio',
      settings: 'Inspecting Settings & API keys',
    };
    setChibiActivity((prev) => ({
      activityLabel: tabLabels[activeTab] || activeTab,
      recentQuery: '',
      eventNonce: prev.eventNonce + 1,
    }));
  }, [activeTab]);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      let updatedProfiles = patch.profiles ?? prev.profiles;
      if (patch.model && prev.activeProfileId && !patch.profiles) {
        updatedProfiles = prev.profiles.map((p) =>
          p.id === prev.activeProfileId
            ? { ...p, model: patch.model!, updatedAt: Date.now() }
            : p
        );
      }
      const next: AppSettings = { ...prev, ...patch, profiles: updatedProfiles };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleSelectProfile = useCallback((profileId: string) => {
    setScanError('');
    setSettings((prev) => {
      const target = prev.profiles.find((p) => p.id === profileId);
      if (!target) return prev;
      const next: AppSettings = {
        ...prev,
        activeProfileId: target.id,
        apiKey: target.apiKey,
        baseUrl: target.baseUrl,
        apiFormat: target.apiFormat,
        model: target.model,
        scannedModels: [],
        lastScannedKeyHint: '',
      };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleSaveProfile = useCallback((profile: ApiProfile) => {
    setScanError('');
    setSettings((prev) => {
      const exists = prev.profiles.some((p) => p.id === profile.id);
      const profiles = exists
        ? prev.profiles.map((p) => (p.id === profile.id ? profile : p))
        : [...prev.profiles, profile];

      const shouldActivate =
        !prev.activeProfileId || prev.activeProfileId === profile.id || !exists;

      const next: AppSettings = shouldActivate
        ? {
            ...prev,
            profiles,
            activeProfileId: profile.id,
            apiKey: profile.apiKey,
            baseUrl: profile.baseUrl,
            apiFormat: profile.apiFormat,
            model: profile.model,
            scannedModels: [],
            lastScannedKeyHint: '',
          }
        : {
            ...prev,
            profiles,
          };

      saveSettings(next);
      return next;
    });
  }, []);

  const handleDeleteProfile = useCallback((profileId: string) => {
    setSettings((prev) => {
      const remaining = prev.profiles.filter((p) => p.id !== profileId);
      if (prev.activeProfileId === profileId) {
        const fallback = remaining[0] || null;
        const next: AppSettings = {
          ...prev,
          profiles: remaining,
          activeProfileId: fallback ? fallback.id : null,
          apiKey: fallback ? fallback.apiKey : '',
          baseUrl: fallback ? fallback.baseUrl : prev.baseUrl,
          apiFormat: fallback ? fallback.apiFormat : prev.apiFormat,
          model: fallback ? fallback.model : prev.model,
          scannedModels: [],
          lastScannedKeyHint: '',
        };
        saveSettings(next);
        return next;
      }
      const next: AppSettings = { ...prev, profiles: remaining };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleScanModels = useCallback(async () => {
    setIsScanningModels(true);
    setScanError('');
    try {
      const scanned = await scanAvailableModels(settings);
      const hint = `${settings.baseUrl}|${settings.apiFormat}|${settings.apiKey.slice(-6)}`;
      setSettings((prev) => {
        const nextModel =
          scanned.length > 0 && !scanned.some((m) => m.id === prev.model)
            ? scanned[0].id
            : prev.model;
        const updatedProfiles = prev.activeProfileId
          ? prev.profiles.map((p) =>
              p.id === prev.activeProfileId ? { ...p, model: nextModel } : p
            )
          : prev.profiles;
        const next: AppSettings = {
          ...prev,
          scannedModels: scanned,
          lastScannedKeyHint: hint,
          model: nextModel,
          profiles: updatedProfiles,
        };
        saveSettings(next);
        return next;
      });
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Failed to scan models.');
    } finally {
      setIsScanningModels(false);
    }
  }, [settings]);

  // Auto-scan available models when a new API key + Base URL is detected
  useEffect(() => {
    const trimmedKey = settings.apiKey.trim();
    const isLocal =
      settings.baseUrl.includes('localhost') || settings.baseUrl.includes('127.0.0.1');
    if (trimmedKey.length < 12 && !isLocal) return;

    const hint = `${settings.baseUrl}|${settings.apiFormat}|${trimmedKey.slice(-6)}`;
    if (settings.lastScannedKeyHint === hint && settings.scannedModels.length > 0) {
      return;
    }

    const timer = setTimeout(() => {
      void handleScanModels();
    }, 900);
    return () => clearTimeout(timer);
  }, [
    settings.apiKey,
    settings.baseUrl,
    settings.apiFormat,
    settings.lastScannedKeyHint,
    settings.scannedModels.length,
    handleScanModels,
  ]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeChatId) || null,
    [conversations, activeChatId]
  );

  const recentPhotos = useMemo(() => {
    if (!attachOpen) return [];
    const seen = new Set<string>();
    const photos: MessageAttachment[] = [];
    for (const conv of conversations) {
      for (const msg of conv.messages) {
        for (const att of msg.attachments || []) {
          if (att.kind === 'image' && att.dataUrl && !seen.has(att.dataUrl)) {
            seen.add(att.dataUrl);
            photos.push(att);
          }
        }
      }
    }
    return photos;
  }, [attachOpen, conversations]);

  const upsertConversation = useCallback((conv: Conversation) => {
    setConversations((prev) => {
      const others = prev.filter((c) => c.id !== conv.id);
      const next = [conv, ...others].sort((a, b) => b.updatedAt - a.updatedAt);
      return next;
    });
    void saveConversation(conv);
  }, []);

  const handleUpdateChatMemory = useCallback(
    (convId: string, memory: string) => {
      setConversations((prev) => {
        const target = prev.find((c) => c.id === convId);
        if (!target) return prev;
        const updated: Conversation = {
          ...target,
          memory,
          memoryUpdatedAt: Date.now(),
          updatedAt: Date.now(),
        };
        void saveConversation(updated);
        return prev.map((c) => (c.id === convId ? updated : c));
      });
    },
    []
  );

  const handleNewChat = useCallback(() => {
    const newConv: Conversation = {
      id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: 'New Chat',
      model: settings.model,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    upsertConversation(newConv);
    setActiveChatId(newConv.id);
    setActiveTab('chat');
  }, [settings.model, upsertConversation]);

  const handleSelectChat = useCallback((id: string) => {
    setActiveChatId(id);
    setActiveTab('chat');
  }, []);

  const handleDeleteChat = useCallback(
    (id: string) => {
      setConversations((prev) => {
        const remaining = prev.filter((c) => c.id !== id);
        if (activeChatId === id) {
          setActiveChatId(remaining[0]?.id || null);
        }
        return remaining;
      });
      void deleteConversationById(id);
    },
    [activeChatId]
  );

  const handleClearAllChats = useCallback(() => {
    setConversations([]);
    setActiveChatId(null);
    void clearAllConversations();
  }, []);

  const handleImportConversations = useCallback(
    (imported: Conversation[]) => {
      for (const conv of imported) {
        upsertConversation(conv);
      }
      if (imported[0]) {
        setActiveChatId(imported[0].id);
      }
    },
    [upsertConversation]
  );

  const handleRestoreFullBackup = useCallback(
    async (backup: ParsedBackupSummary, mode: 'merge' | 'replace') => {
      const result = await restoreFullAppBackup(backup, settings, conversations, mode);
      setSettings(result.settings);
      setConversations(result.conversations);
      setActiveChatId(result.conversations[0]?.id || null);
      setRestoreNonce((n) => n + 1);
      return {
        profileCount: result.settings.profiles.length,
        chatCount: result.conversations.length,
        janitorCount: result.janitorCount,
        builderCount: result.builderCount,
        hasGithubToken: Boolean(result.settings.githubToken?.trim()),
      };
    },
    [settings, conversations]
  );

  const runAssistantTurn = useCallback(
    async (
      convSnapshot: Conversation,
      options?: { existingAssistantId?: string; existingController?: AbortController }
    ) => {
      const activeProfile = settings.profiles.find((p) => p.id === settings.activeProfileId);
      const assistantMsgId =
        options?.existingAssistantId ||
        `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const hasExistingPlaceholder = Boolean(
        options?.existingAssistantId &&
          convSnapshot.messages.some((m) => m.id === assistantMsgId)
      );

      const requestMessages = hasExistingPlaceholder
        ? convSnapshot.messages.filter((m) => m.id !== assistantMsgId)
        : convSnapshot.messages;

      let workingConv: Conversation;
      if (hasExistingPlaceholder) {
        workingConv = {
          ...convSnapshot,
          model: settings.model,
          updatedAt: Date.now(),
        };
      } else {
        const placeholderAssistant: ChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          thinking: '',
          timestamp: Date.now(),
          model: settings.model,
          profileName: activeProfile?.name,
        };
        workingConv = {
          ...convSnapshot,
          model: settings.model,
          updatedAt: Date.now(),
          messages: [...convSnapshot.messages, placeholderAssistant],
        };
        upsertConversation(workingConv);
      }

      const controller = options?.existingController || new AbortController();
      abortRef.current = controller;
      setIsStreaming(true);

      let rafPending = false;
      let latestPartial: {
        content: string;
        thinking: string;
        attachments?: MessageAttachment[];
      } | null = null;

      const flushStreamPartial = () => {
        rafPending = false;
        if (!latestPartial) return;
        const snapshot = latestPartial;
        workingConv = {
          ...workingConv,
          updatedAt: Date.now(),
          messages: workingConv.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: snapshot.content,
                  thinking: snapshot.thinking,
                  ...(snapshot.attachments ? { attachments: snapshot.attachments } : {}),
                }
              : m
          ),
        };
        setConversations((prev) =>
          prev.map((c) => (c.id === workingConv.id ? workingConv : c))
        );
      };

      try {
        const finalResult = await sendChatRequest(
          requestMessages,
          settings,
          {
            signal: controller.signal,
            onUpdate: (partial) => {
              latestPartial = partial;
              if (!rafPending) {
                rafPending = true;
                requestAnimationFrame(flushStreamPartial);
              }
            },
          },
          convSnapshot.memory
        );

        latestPartial = null;
        const finalized: Conversation = {
          ...workingConv,
          updatedAt: Date.now(),
          messages: workingConv.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: finalResult.content,
                  thinking: finalResult.thinking,
                  ...(finalResult.attachments
                    ? { attachments: finalResult.attachments }
                    : {}),
                }
              : m
          ),
        };
        upsertConversation(finalized);
      } catch (err) {
        if (latestPartial) flushStreamPartial();
        if (err instanceof Error && err.name === 'AbortError') {
          upsertConversation(workingConv);
        } else {
          const errorText =
            err instanceof Error ? err.message : 'Failed to reach AI provider.';
          const errored: Conversation = {
            ...workingConv,
            updatedAt: Date.now(),
            messages: workingConv.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, error: errorText } : m
            ),
          };
          upsertConversation(errored);
        }
      } finally {
        abortRef.current = null;
        setIsStreaming(false);
      }
    },
    [settings, upsertConversation]
  );

  const handleSendMessage = useCallback(
    async (rawText: string) => {
      if (isStreaming) return;

      const currentPending = [...pendingAttachments];
      setPendingAttachments([]);

      const activeProfile = settings.profiles.find((p) => p.id === settings.activeProfileId);
      const userMsgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const assistantMsgId = `msg-${Date.now() + 1}-${Math.random().toString(36).slice(2, 6)}`;

      const userMsg: ChatMessage = {
        id: userMsgId,
        role: 'user',
        content: rawText.trim(),
        attachments: currentPending.length > 0 ? currentPending : undefined,
        timestamp: Date.now(),
      };

      const placeholderAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        thinking: '',
        timestamp: Date.now(),
        model: settings.model,
        profileName: activeProfile?.name,
      };

      const prevMessages = activeConversation?.messages || [];
      let baseConv: Conversation;
      if (activeConversation) {
        const isFirstUserMsg = prevMessages.length === 0;
        baseConv = {
          ...activeConversation,
          title: isFirstUserMsg
            ? makeTitleFromText(rawText, currentPending)
            : activeConversation.title,
          model: settings.model,
          updatedAt: Date.now(),
          messages: [...prevMessages, userMsg, placeholderAssistant],
        };
      } else {
        baseConv = {
          id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: makeTitleFromText(rawText, currentPending),
          model: settings.model,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [userMsg, placeholderAssistant],
        };
        setActiveChatId(baseConv.id);
      }

      // Render user's message and response indicator IMMEDIATELY on Enter (0ms delay)
      const controller = new AbortController();
      abortRef.current = controller;
      setIsStreaming(true);
      upsertConversation(baseConv);

      // Determine optional background pre-fetch tasks (link inspection & web search)
      let newUrls: string[] = [];
      if (settings.autoInspectLinks && rawText.trim()) {
        const urls = extractUrlsFromText(rawText);
        const alreadyAttached = new Set(
          currentPending
            .filter((a) => a.kind === 'link' && a.linkMeta?.url)
            .map((a) => a.linkMeta!.url)
        );
        newUrls = urls.filter((u) => !alreadyAttached.has(u));
      }

      const isDedicatedImageModel =
        /(?:dall-e|imagen|flux|stable-diffusion|sdxl|sd3|kolors|cogview|wanx|seedream|midjourney|recraft|ideogram|gpt-image|flash-image|pro-image|step-1x)/i.test(
          settings.model
        );
      const searchQuery = isDedicatedImageModel
        ? null
        : resolveWebSearchIntent(rawText, prevMessages, settings.webSearchEnabled, {
            conversationTitle: baseConv.title,
            hasAttachments: currentPending.length > 0 || newUrls.length > 0,
          });

      if (searchQuery || rawText.trim()) {
        setChibiActivity((prev) => ({
          activityLabel: searchQuery ? 'Searching the web' : 'Sending a chat message',
          recentQuery: (searchQuery || rawText.trim()).slice(0, 140),
          eventNonce: prev.eventNonce + 1,
        }));
      }

      let enrichedConv = baseConv;
      if (newUrls.length > 0 || searchQuery) {
        const [linkMetas, searchResults] = await Promise.all([
          newUrls.length > 0
            ? Promise.all(newUrls.map((u) => inspectLink(u))).catch(() => [])
            : Promise.resolve([]),
          searchQuery
            ? performWebSearch(searchQuery).catch(() => [])
            : Promise.resolve([]),
        ]);

        if (controller.signal.aborted) {
          abortRef.current = null;
          setIsStreaming(false);
          return;
        }

        const linkAttachments: MessageAttachment[] = linkMetas.map((meta) =>
          meta.isDirectImage && meta.imageDataUrl
            ? {
                id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                kind: 'image' as const,
                name: meta.title || 'linked-image.jpg',
                mimeType: meta.imageMimeType || 'image/jpeg',
                dataUrl: meta.imageDataUrl,
                sizeBytes: meta.charCount,
              }
            : {
                id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                kind: 'link' as const,
                name: meta.title || meta.url,
                linkMeta: meta,
              }
        );

        const searchAttachments: MessageAttachment[] =
          searchResults.length > 0 && searchQuery
            ? [
                {
                  id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  kind: 'websearch',
                  name: `Web Search: ${searchQuery.slice(0, 64)}`,
                  searchResults,
                },
              ]
            : [];

        const extraAtts = [...linkAttachments, ...searchAttachments];
        if (extraAtts.length > 0) {
          const allAtts = [...currentPending, ...extraAtts];
          enrichedConv = {
            ...baseConv,
            title:
              prevMessages.length === 0
                ? makeTitleFromText(rawText, allAtts)
                : baseConv.title,
            updatedAt: Date.now(),
            messages: baseConv.messages.map((m) =>
              m.id === userMsgId ? { ...m, attachments: allAtts } : m
            ),
          };
          upsertConversation(enrichedConv);
        }
      }

      if (controller.signal.aborted) {
        abortRef.current = null;
        setIsStreaming(false);
        return;
      }

      await runAssistantTurn(enrichedConv, {
        existingAssistantId: assistantMsgId,
        existingController: controller,
      });
    },
    [
      activeConversation,
      isStreaming,
      pendingAttachments,
      runAssistantTurn,
      settings.activeProfileId,
      settings.autoInspectLinks,
      settings.model,
      settings.profiles,
      settings.webSearchEnabled,
      upsertConversation,
    ]
  );

  const handleStopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleRegenerateLast = useCallback(async () => {
    if (!activeConversation || isStreaming) return;
    const msgs = [...activeConversation.messages];
    if (msgs.length === 0) return;
    if (msgs[msgs.length - 1].role === 'assistant') {
      msgs.pop();
    }
    const stripped: Conversation = {
      ...activeConversation,
      messages: msgs,
      updatedAt: Date.now(),
    };
    upsertConversation(stripped);
    await runAssistantTurn(stripped);
  }, [activeConversation, isStreaming, runAssistantTurn, upsertConversation]);

  const handleEditAndResend = useCallback(
    async (messageId: string, newText: string) => {
      if (!activeConversation || isStreaming) return;
      const idx = activeConversation.messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;

      const updatedMsgs = activeConversation.messages
        .slice(0, idx + 1)
        .map((m, i) => (i === idx ? { ...m, content: newText, timestamp: Date.now() } : m));

      const nextConv: Conversation = {
        ...activeConversation,
        messages: updatedMsgs,
        updatedAt: Date.now(),
      };
      upsertConversation(nextConv);
      await runAssistantTurn(nextConv);
    },
    [activeConversation, isStreaming, runAssistantTurn, upsertConversation]
  );

  const handleForkFromMessage = useCallback(
    (messageId: string) => {
      if (!activeConversation) return;
      const idx = activeConversation.messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;

      const clonedMsgs = activeConversation.messages.slice(0, idx + 1).map((m) => ({
        ...m,
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      }));

      const forked: Conversation = {
        id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: `Fork: ${activeConversation.title}`,
        model: settings.model,
        memory: activeConversation.memory,
        memoryUpdatedAt: activeConversation.memoryUpdatedAt,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: clonedMsgs,
      };
      upsertConversation(forked);
      setActiveChatId(forked.id);
      setActiveTab('chat');
    },
    [activeConversation, settings.model, upsertConversation]
  );

  const handleAddCustomModel = useCallback((modelId: string) => {
    setSettings((prev) => {
      if (prev.customModels.some((m) => m.id === modelId)) {
        return prev;
      }
      const next: AppSettings = {
        ...prev,
        customModels: [
          ...prev.customModels,
          {
            id: modelId,
            label: modelId,
            description: 'Custom · User-configured model',
            isReasoning: true,
          },
        ],
      };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleRemovePendingAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleAddPendingAttachment = useCallback((att: MessageAttachment) => {
    setPendingAttachments((prev) => [...prev, att]);
  }, []);

  const handleBackToChats = useCallback(() => setActiveTab('chats'), []);
  const handleOpenModelSheet = useCallback(() => setModelSheetOpen(true), []);
  const handleOpenAttachSheet = useCallback(() => setAttachOpen(true), []);
  const handleOpenExportModal = useCallback(() => setExportModalOpen(true), []);
  const handleOpenBuilderTab = useCallback(() => setActiveTab('builder'), []);
  const handleOpenJanitorTab = useCallback(() => setActiveTab('janitor'), []);
  const handleOpenSettingsTab = useCallback(() => setActiveTab('settings'), []);
  const handleToggleSidebar = useCallback(() => setSidebarCollapsed((c) => !c), []);

  const maskedApiKey = useMemo(() => {
    const k = settings.apiKey.trim();
    if (!k) return 'No API key';
    if (k.length <= 10) return '••••••••';
    return `${k.slice(0, 7)}••••${k.slice(-4)}`;
  }, [settings.apiKey]);

  const chibiContext: ChibiAppContext = useMemo(
    () => ({
      activeTab,
      activityLabel: chibiActivity.activityLabel,
      recentQuery: chibiActivity.recentQuery,
      eventNonce: chibiActivity.eventNonce,
    }),
    [activeTab, chibiActivity]
  );

  return (
    <div
      className={`h-[100dvh] w-full bg-[#F5F6F8] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 flex overflow-hidden transition-colors duration-200 ${
        screenPrankEffect === 'tilt'
          ? 'chibi-prank-tilt'
          : screenPrankEffect === 'shake'
          ? 'chibi-prank-shake'
          : ''
      }`}
    >
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden ${
          sidebarCollapsed ? 'lg:hidden' : 'lg:flex lg:flex-col'
        } w-80 shrink-0 border-r border-slate-200/90 dark:border-white/[0.08] bg-[#F5F6F8] dark:bg-[#0B0E11]`}
      >
        <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/70 dark:bg-transparent backdrop-blur-xl flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ArevirSmileyAvatar mode={isStreaming ? 'thinking' : 'idle'} size="md" />
            <span className="font-display text-base font-bold tracking-tight whitespace-nowrap text-slate-900 dark:text-white">
              ArevirVan <span className="text-[var(--accent-text)]">AI</span>
            </span>
          </div>
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => setAndroidModalOpen(true)}
              className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              Install
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0">
          <ChatsTab
            conversations={conversations}
            activeChatId={activeChatId}
            onSelectChat={handleSelectChat}
            onNewChat={handleNewChat}
            onDeleteChat={handleDeleteChat}
            onImportConversations={handleImportConversations}
          />
        </div>

        <div className="p-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2 bg-white/75 dark:bg-[#0B0E11] backdrop-blur-xl">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'builder' ? 'chat' : 'builder')}
              className={`min-h-[42px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] ${
                activeTab === 'builder'
                  ? 'bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white shadow-sm'
                  : 'bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-[var(--accent-border)] text-[var(--accent-text)] apple-card'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{activeTab === 'builder' ? 'Back to Chat' : 'App Builder'}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'janitor' ? 'chat' : 'janitor')}
              className={`min-h-[42px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] ${
                activeTab === 'janitor'
                  ? 'bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white shadow-sm'
                  : 'bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 apple-card'
              }`}
            >
              <Bot className="w-3.5 h-3.5 shrink-0 text-[var(--accent-text)]" />
              <span className="truncate">{activeTab === 'janitor' ? 'Back to Chat' : 'Creator'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'settings' ? 'chat' : 'settings')}
              className={`min-h-[42px] px-3 rounded-xl text-xs font-medium flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
                activeTab === 'settings'
                  ? 'bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white shadow-sm'
                  : 'bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 apple-card'
              }`}
            >
              <SettingsIcon className="w-4 h-4" />
              <span>{activeTab === 'settings' ? 'Back to Chat' : 'Settings'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAndroidModalOpen(true)}
              className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#13181E] hover:bg-slate-50 dark:hover:bg-[#1A2129] border border-slate-200/90 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 transition-all active:scale-[0.98] apple-card"
            >
              <Smartphone className="w-4 h-4 text-[var(--accent-text)]" />
              <span>Android APK</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 w-full overflow-hidden h-full relative">
        {!isOnline && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-center gap-2">
            <WifiOff className="w-3.5 h-3.5" />
            <span>Offline mode — Local chat history and JSON exports remain available.</span>
          </div>
        )}

        <motion.div
          key={activeTab}
          initial={{ opacity: 0.92, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="flex-1 min-h-0 min-w-0 w-full overflow-hidden"
        >
          {activeTab === 'settings' ? (
            <SettingsTab
              settings={settings}
              activeConversation={activeConversation}
              onUpdateSettings={handleUpdateSettings}
              onSelectProfile={handleSelectProfile}
              onSaveProfile={handleSaveProfile}
              onDeleteProfile={handleDeleteProfile}
              onUpdateChatMemory={handleUpdateChatMemory}
              onOpenModels={() => setModelSheetOpen(true)}
              onScanModels={handleScanModels}
              isScanningModels={isScanningModels}
              scanError={scanError}
              onOpenAndroidModal={() => setAndroidModalOpen(true)}
              conversations={conversations}
              onClearAllChats={handleClearAllChats}
              onRestoreFullBackup={handleRestoreFullBackup}
              onOpenChibiSetup={() => setChibiSetupNonce((n) => n + 1)}
            />
          ) : activeTab === 'builder' ? (
            <AppBuilderTab
              key={`builder-${restoreNonce}`}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onOpenModelSheet={handleOpenModelSheet}
              onOpenSettings={handleOpenSettingsTab}
            />
          ) : activeTab === 'janitor' ? (
            <JanitorMakerTab
              key={`janitor-${restoreNonce}`}
              settings={settings}
              onOpenModelSheet={handleOpenModelSheet}
              onOpenSettings={handleOpenSettingsTab}
            />
          ) : activeTab === 'chats' ? (
            <div className="h-full lg:hidden">
              <ChatsTab
                conversations={conversations}
                activeChatId={activeChatId}
                onSelectChat={handleSelectChat}
                onNewChat={handleNewChat}
                onDeleteChat={handleDeleteChat}
                onImportConversations={handleImportConversations}
              />
            </div>
          ) : (
            <ChatTab
              conversation={activeConversation}
              settings={settings}
              isStreaming={isStreaming}
              pendingAttachments={pendingAttachments}
              sidebarCollapsed={sidebarCollapsed}
              onToggleSidebar={handleToggleSidebar}
              onRemovePendingAttachment={handleRemovePendingAttachment}
              onAddPendingAttachment={handleAddPendingAttachment}
              onSendMessage={handleSendMessage}
              onStopStreaming={handleStopStreaming}
              onRegenerateLast={handleRegenerateLast}
              onEditAndResend={handleEditAndResend}
              onForkFromMessage={handleForkFromMessage}
              onUpdateSettings={handleUpdateSettings}
              onBackToChats={handleBackToChats}
              onOpenModelSheet={handleOpenModelSheet}
              onOpenAttachSheet={handleOpenAttachSheet}
              onOpenExportModal={handleOpenExportModal}
              onOpenBuilder={handleOpenBuilderTab}
              onOpenJanitorMaker={handleOpenJanitorTab}
              onOpenSettings={handleOpenSettingsTab}
            />
          )}

          {activeTab === 'chats' && (
            <div className="hidden lg:block h-full">
              <ChatTab
                conversation={activeConversation}
                settings={settings}
                isStreaming={isStreaming}
                pendingAttachments={pendingAttachments}
                sidebarCollapsed={sidebarCollapsed}
                onToggleSidebar={handleToggleSidebar}
                onRemovePendingAttachment={handleRemovePendingAttachment}
                onAddPendingAttachment={handleAddPendingAttachment}
                onSendMessage={handleSendMessage}
                onStopStreaming={handleStopStreaming}
                onRegenerateLast={handleRegenerateLast}
                onEditAndResend={handleEditAndResend}
                onForkFromMessage={handleForkFromMessage}
                onUpdateSettings={handleUpdateSettings}
                onBackToChats={handleBackToChats}
                onOpenModelSheet={handleOpenModelSheet}
                onOpenAttachSheet={handleOpenAttachSheet}
                onOpenExportModal={handleOpenExportModal}
                onOpenBuilder={handleOpenBuilderTab}
                onOpenJanitorMaker={handleOpenJanitorTab}
                onOpenSettings={handleOpenSettingsTab}
              />
            </div>
          )}
        </motion.div>

        {/* Mobile Bottom Tab Bar — Apple frosted glass style */}
        {activeTab !== 'chat' && (
          <nav
            aria-label="Primary navigation"
            className="lg:hidden bg-white/88 dark:bg-[#13181E]/92 backdrop-blur-xl border-t border-slate-200/85 dark:border-white/[0.08] pb-safe shrink-0"
          >
            <div className="grid grid-cols-5 h-16 items-center">
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className="min-h-[48px] flex flex-col items-center justify-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-all active:scale-95"
              >
                <MessageCircle className="w-5 h-5" />
                <span className="text-[10px] font-medium">Chat</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('chats')}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                  activeTab === 'chats'
                    ? 'text-[var(--accent-text)] font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <List className="w-5 h-5" />
                <span className="text-[10px] font-medium">Chats</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('builder')}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                  activeTab === 'builder'
                    ? 'text-[var(--accent-text)] font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-5 h-5" />
                <span className="text-[10px] font-medium">Builder</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('janitor')}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                  activeTab === 'janitor'
                    ? 'text-[var(--accent-text)] font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Bot className="w-5 h-5" />
                <span className="text-[10px] font-medium">Creator</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                  activeTab === 'settings'
                    ? 'text-[var(--accent-text)] font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <SettingsIcon className="w-5 h-5" />
                <span className="text-[10px] font-medium">Settings</span>
              </button>
            </div>
          </nav>
        )}
      </main>

      {/* Sheets & Modals */}
      <AttachSheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        onAttach={(att) => setPendingAttachments((prev) => [...prev, att])}
        recentPhotos={recentPhotos}
      />

      <ModelSelectorSheet
        open={modelSheetOpen}
        onClose={() => setModelSheetOpen(false)}
        activeModel={settings.model}
        models={settings.customModels}
        scannedModels={settings.scannedModels}
        profiles={settings.profiles}
        activeProfileId={settings.activeProfileId}
        onSelectProfile={handleSelectProfile}
        maskedKey={maskedApiKey}
        hasApiKey={Boolean(settings.apiKey.trim())}
        isScanning={isScanningModels}
        scanError={scanError}
        thinkingEffort={settings.thinkingEffort}
        onChangeThinkingEffort={(effort) => handleUpdateSettings({ thinkingEffort: effort })}
        onScanModels={handleScanModels}
        onSelectModel={(modelId) => handleUpdateSettings({ model: modelId })}
        onAddCustomModel={handleAddCustomModel}
        onOpenSettings={() => setActiveTab('settings')}
      />

      <ExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        conversation={activeConversation}
      />

      <AndroidApkModal
        open={androidModalOpen}
        onClose={() => setAndroidModalOpen(false)}
      />

      <ChibiCompanion
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        appContext={chibiContext}
        onTriggerScreenPrank={setScreenPrankEffect}
        openSetupNonce={chibiSetupNonce}
      />
    </div>
  );
}
