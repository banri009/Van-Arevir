import { AppSettings, ChatMessage, ModelPromptConfig, PromptPreset } from '../types/chat';
import { sendChatRequest } from './aiClient';

export function getModelPromptConfig(
  settings: AppSettings,
  modelId: string = settings.model
): ModelPromptConfig {
  const key = (modelId || '').trim();
  const existing = key ? settings.modelPromptConfigs?.[key] : undefined;
  if (existing) {
    return {
      enabled: Boolean(existing.enabled),
      presetId: existing.presetId ?? null,
      lastTestStatus: existing.lastTestStatus,
      lastTestedAt: existing.lastTestedAt,
      lastTestLatencyMs: existing.lastTestLatencyMs,
      lastTestError: existing.lastTestError,
    };
  }
  return {
    enabled: false,
    presetId: null,
  };
}

export function resolveActiveModelPreset(
  settings: AppSettings,
  modelId: string = settings.model
): {
  enabled: boolean;
  config: ModelPromptConfig;
  preset: PromptPreset | null;
  text: string;
} {
  const config = getModelPromptConfig(settings, modelId);
  const preset = config.presetId
    ? settings.promptPresets.find((p) => p.id === config.presetId) ?? null
    : null;
  const text = preset?.systemPrompt?.trim() || '';
  return {
    enabled: Boolean(config.enabled && text),
    config,
    preset,
    text,
  };
}

export function buildModelPromptConfigPatch(
  settings: AppSettings,
  modelId: string,
  patch: Partial<ModelPromptConfig>
): Partial<AppSettings> {
  const key = (modelId || settings.model || '').trim();
  if (!key) return {};
  const prevMap = settings.modelPromptConfigs || {};
  const current = prevMap[key] || { enabled: false, presetId: null };
  return {
    modelPromptConfigs: {
      ...prevMap,
      [key]: {
        ...current,
        ...patch,
        enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
        presetId: patch.presetId !== undefined ? patch.presetId : current.presetId,
      },
    },
  };
}

export function applyModelPresetToSystemPrompt(
  baseSystemPrompt: string,
  settings: AppSettings,
  modelId: string = settings.model
): string {
  const resolved = resolveActiveModelPreset(settings, modelId);
  if (!resolved.enabled || !resolved.text) {
    return baseSystemPrompt;
  }
  return `${baseSystemPrompt}\n\nAdditional user style & workflow preferences (${resolved.preset?.name || 'Custom Preset'}):\n${resolved.text}`;
}

export function getEffectiveChatSettings(settings: AppSettings): AppSettings {
  const resolved = resolveActiveModelPreset(settings, settings.model);
  if (!resolved.enabled || !resolved.text) {
    return settings;
  }
  return {
    ...settings,
    systemPrompt: resolved.text,
  };
}

export interface PresetTestResult {
  ok: boolean;
  latencyMs: number;
  modelUsed: string;
  preview: string;
  error?: string;
}

export async function runPromptPresetTest(
  settings: AppSettings,
  presetText: string,
  options?: { signal?: AbortSignal; customPrompt?: string }
): Promise<PresetTestResult> {
  const cleanKey = settings.apiKey.trim();
  const isLocal = /localhost|127\.0\.0\.1/i.test(settings.baseUrl || '');
  if (!cleanKey && !isLocal) {
    return {
      ok: false,
      latencyMs: 0,
      modelUsed: settings.model,
      preview: '',
      error: 'No API key configured. Add a key in Settings or connect a local endpoint first.',
    };
  }
  if (!settings.model.trim()) {
    return {
      ok: false,
      latencyMs: 0,
      modelUsed: '',
      preview: '',
      error: 'No model selected. Pick a model before running the test.',
    };
  }

  const startedAt = Date.now();
  const testSettings: AppSettings = {
    ...settings,
    systemPrompt: presetText.trim() || settings.systemPrompt,
    webSearchEnabled: false,
    thinkingEffort: 'minimal',
    hideThinkingCompletely: true,
  };

  const probePrompt =
    options?.customPrompt?.trim() ||
    'Preset check: reply briefly in 1-2 sentences confirming your active style/instructions and showing the format you will follow.';

  const probeMessages: ChatMessage[] = [
    {
      id: `preset-test-${startedAt}`,
      role: 'user',
      content: probePrompt,
      timestamp: startedAt,
    },
  ];

  try {
    const res = await sendChatRequest(probeMessages, testSettings, {
      signal: options?.signal,
      onUpdate: () => {},
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const preview = (res.content || '').trim().slice(0, 420);
    if (!preview) {
      return {
        ok: false,
        latencyMs,
        modelUsed: settings.model,
        preview: '',
        error: 'The model responded with empty text.',
      };
    }
    return {
      ok: true,
      latencyMs,
      modelUsed: settings.model,
      preview,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      ok: false,
      latencyMs,
      modelUsed: settings.model,
      preview: '',
      error: err instanceof Error ? err.message : 'Request failed.',
    };
  }
}
