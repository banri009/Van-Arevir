import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Check,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Star,
  Ticket,
  X,
} from 'lucide-react';
import { ApiFormat } from '../types/chat';
import {
  ApiTestResult,
  checkPromoLive,
  discoverPromoCodes,
  DiscoveryTrustLevel,
  PromoCheckResult,
  PromoDiscoveryItem,
  testApiEndpoint,
} from '../utils/aiClient';
import { isStandaloneNative, standaloneDiscoverApis } from '../utils/standaloneClient';
import { copyTextToClipboard } from '../utils/clipboard';

export interface DiscoveredProviderTemplate {
  name: string;
  baseUrl: string;
  apiFormat: ApiFormat;
  defaultModel: string;
}

interface CuratedProvider {
  id: string;
  name: string;
  country: string;
  region: 'china' | 'russia' | 'global' | 'community';
  verifiedBadge: 'official' | 'community-tested';
  trialOffer: string;
  baseUrl: string;
  apiFormat: ApiFormat;
  defaultModel: string;
  signupUrl: string;
  strengths: string;
  tags: Array<'china' | 'russia' | 'global' | 'community' | 'vision' | 'image-gen' | 'roleplay'>;
}

const CURATED_PROVIDERS: CuratedProvider[] = [
  {
    id: 'gemini-ai-studio',
    name: 'Google Gemini (AI Studio)',
    country: 'USA / Global',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Permanent free tier · 1M context · no credit card',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiFormat: 'gemini-native',
    defaultModel: 'gemini-2.5-flash',
    signupUrl: 'https://aistudio.google.com/apikey',
    strengths: 'See pictures · PDF/Excel/JSON · Deep thinking · Fast',
    tags: ['global', 'vision', 'image-gen'],
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    country: 'USA',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Permanent free daily quota · ultra-fast LPUs',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiFormat: 'openai',
    defaultModel: 'llama-3.3-70b-versatile',
    signupUrl: 'https://console.groq.com/keys',
    strengths: 'Llama 3.3 / 4 · DeepSeek · Qwen · Fast responses',
    tags: ['global', 'vision', 'roleplay'],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (:free models)',
    country: 'Global',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Dozens of permanent $0 ":free" models',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiFormat: 'openai',
    defaultModel: 'deepseek/deepseek-chat-v3-0324:free',
    signupUrl: 'https://openrouter.ai/keys',
    strengths: 'Huge model variety · Roleplay · Vision · Image Gen',
    tags: ['global', 'community', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'github-models',
    name: 'GitHub Models',
    country: 'Global',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Free daily inference & playground with any GitHub PAT',
    baseUrl: 'https://models.github.ai/inference',
    apiFormat: 'openai',
    defaultModel: 'openai/gpt-4o',
    signupUrl: 'https://github.com/marketplace/models',
    strengths: 'GPT-4o · DeepSeek R1 · Llama · Vision & coding',
    tags: ['global', 'vision'],
  },
  {
    id: 'nvidia-nim',
    name: 'NVIDIA NIM',
    country: 'USA / Global',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: '1,000–5,000 free developer API credits',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    apiFormat: 'openai',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    signupUrl: 'https://build.nvidia.com/',
    strengths: 'DeepSeek · Nemotron · Llama · Vision & Flux models',
    tags: ['global', 'vision', 'image-gen'],
  },
  {
    id: 'cerebras',
    name: 'Cerebras Inference',
    country: 'USA',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Free developer tier · ~2,000 tokens/sec speed',
    baseUrl: 'https://api.cerebras.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'llama-3.3-70b',
    signupUrl: 'https://cloud.cerebras.ai/',
    strengths: 'Ultra-fast chat, coding & JSON',
    tags: ['global', 'roleplay'],
  },
  {
    id: 'sambanova',
    name: 'SambaNova Cloud',
    country: 'USA',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Free developer tier + $5 trial credit · ultra-fast RDUs',
    baseUrl: 'https://api.sambanova.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    signupUrl: 'https://cloud.sambanova.ai/',
    strengths: 'Fast Llama 3.3 / 405B · DeepSeek R1 · Qwen',
    tags: ['global', 'roleplay'],
  },
  {
    id: 'mistral',
    name: 'Mistral AI (La Plateforme)',
    country: 'France / EU',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Free Experiment tier (requires phone verify)',
    baseUrl: 'https://api.mistral.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'mistral-small-latest',
    signupUrl: 'https://console.mistral.ai/',
    strengths: 'Pixtral vision · Codestral · Natural EU roleplay & writing',
    tags: ['global', 'vision', 'roleplay'],
  },
  {
    id: 'cohere',
    name: 'Cohere (OpenAI Compatibility)',
    country: 'Canada / Global',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Permanent free trial API key (rate-limited non-commercial)',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    apiFormat: 'openai',
    defaultModel: 'command-a-03-2025',
    signupUrl: 'https://dashboard.cohere.com/api-keys',
    strengths: 'Command A/R · Strong RAG, JSON & multilingual documents',
    tags: ['global'],
  },
  {
    id: 'huggingface',
    name: 'Hugging Face Router',
    country: 'Global / EU',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Free monthly inference credits on open models',
    baseUrl: 'https://router.huggingface.co/v1',
    apiFormat: 'openai',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    signupUrl: 'https://huggingface.co/settings/tokens',
    strengths: 'Thousands of open & roleplay models + FLUX images',
    tags: ['global', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'together',
    name: 'Together AI',
    country: 'USA',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Free $1–$5 starter trial credits + free open models',
    baseUrl: 'https://api.together.xyz/v1',
    apiFormat: 'openai',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo-Free',
    signupUrl: 'https://api.together.ai/',
    strengths: 'Fast Llama · DeepSeek · Qwen · FLUX image models',
    tags: ['global', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    country: 'USA',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: '$1 free starter trial credit on signup',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    apiFormat: 'openai',
    defaultModel: 'accounts/fireworks/models/deepseek-v3',
    signupUrl: 'https://fireworks.ai/',
    strengths: 'High-speed DeepSeek · Llama · Qwen · Flux',
    tags: ['global', 'vision', 'image-gen'],
  },
  {
    id: 'deepinfra',
    name: 'DeepInfra',
    country: 'USA / Global',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Low-cost open-weights + periodic free trial promos',
    baseUrl: 'https://api.deepinfra.com/v1/openai',
    apiFormat: 'openai',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    signupUrl: 'https://deepinfra.com/',
    strengths: 'DeepSeek · Qwen · Llama · Vision & Flux',
    tags: ['global', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'hyperbolic',
    name: 'Hyperbolic Inference',
    country: 'USA',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Free $1–$10 developer trial credits on signup',
    baseUrl: 'https://api.hyperbolic.xyz/v1',
    apiFormat: 'openai',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    signupUrl: 'https://app.hyperbolic.xyz/',
    strengths: 'DeepSeek R1/V3 · Qwen · Flux image gen',
    tags: ['global', 'image-gen', 'roleplay'],
  },
  {
    id: 'nebius',
    name: 'Nebius Token Factory',
    country: 'EU / Netherlands',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Onboarding trial credit (~$1) + startup grants',
    baseUrl: 'https://api.studio.nebius.com/v1',
    apiFormat: 'openai',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    signupUrl: 'https://studio.nebius.com/',
    strengths: 'EU-hosted open weights · DeepSeek · Qwen · Vision',
    tags: ['global', 'vision'],
  },
  {
    id: 'regolo',
    name: 'Regolo.ai (EU Zero Retention)',
    country: 'Italy / EU',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: '30-day free trial · 1M tokens/day · no credit card',
    baseUrl: 'https://api.regolo.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'Llama-3.3-70B-Instruct',
    signupUrl: 'https://regolo.ai/',
    strengths: 'Zero data retention · Llama · Qwen · Mistral · Fast EU nodes',
    tags: ['global', 'community', 'vision', 'roleplay'],
  },
  {
    id: 'novita',
    name: 'Novita AI',
    country: 'USA / Singapore',
    region: 'global',
    verifiedBadge: 'official',
    trialOffer: 'Signup trial credit + low-cost open-weights & roleplay',
    baseUrl: 'https://api.novita.ai/v3/openai',
    apiFormat: 'openai',
    defaultModel: 'deepseek/deepseek-v3-0324',
    signupUrl: 'https://novita.ai/',
    strengths: 'DeepSeek · Qwen · Uncensored MythoMax/L3 · Image Gen',
    tags: ['global', 'china', 'image-gen', 'roleplay'],
  },
  {
    id: 'requesty',
    name: 'Requesty Router',
    country: 'Global / EU',
    region: 'community',
    verifiedBadge: 'community-tested',
    trialOffer: 'Free tier · 200 requests/day on open models · no card',
    baseUrl: 'https://router.requesty.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'openai/gpt-4o-mini',
    signupUrl: 'https://app.requesty.ai/',
    strengths: '800+ routed models · Coding · Reasoning · Multi-provider',
    tags: ['global', 'community', 'vision', 'roleplay'],
  },
  {
    id: 'chutes',
    name: 'Chutes AI (Serverless)',
    country: 'Global / Bittensor',
    region: 'community',
    verifiedBadge: 'community-tested',
    trialOffer: 'Community serverless tier on open-weights models',
    baseUrl: 'https://llm.chutes.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    signupUrl: 'https://chutes.ai/',
    strengths: 'Popular on r/SillyTavernAI · DeepSeek · Qwen · Uncensored',
    tags: ['community', 'global', 'roleplay'],
  },
  {
    id: 'pollinations',
    name: 'Pollinations.ai',
    country: 'Global / EU',
    region: 'community',
    verifiedBadge: 'community-tested',
    trialOffer: 'Quest / Pollen trial credits + open community endpoints',
    baseUrl: 'https://gen.pollinations.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'openai',
    signupUrl: 'https://enter.pollinations.ai/',
    strengths: 'Text & Flux image endpoints · Open-source community project',
    tags: ['community', 'global', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'orcarouter',
    name: 'OrcaRouter (Free Meta-Router)',
    country: 'Global',
    region: 'community',
    verifiedBadge: 'community-tested',
    trialOffer: 'Dedicated free routed tier via "orcarouter/free" alias',
    baseUrl: 'https://api.orcarouter.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'orcarouter/free',
    signupUrl: 'https://orcarouter.ai/',
    strengths: '150+ routed models · Smart difficulty auto-routing · No balance drain on free alias',
    tags: ['community', 'global', 'vision', 'roleplay'],
  },
  {
    id: 'agentrouter',
    name: 'AgentRouter Gateway',
    country: 'Global',
    region: 'community',
    verifiedBadge: 'community-tested',
    trialOffer: 'OpenAI-compatible routing & MCP gateway (often shared on PHCorner/GitHub)',
    baseUrl: 'https://api.agentrouter.to/v1',
    apiFormat: 'openai',
    defaultModel: 'gpt-4o-mini',
    signupUrl: 'https://agentrouter.to/',
    strengths: 'Multi-provider failover routing · Compatible with coding & chat clients',
    tags: ['community', 'global'],
  },
  {
    id: 'llm7',
    name: 'LLM7.io Gateway',
    country: 'Global',
    region: 'community',
    verifiedBadge: 'community-tested',
    trialOffer: 'Limited free turbo/daily models + low-cost pay-as-you-go catalog',
    baseUrl: 'https://api.llm7.io/v1',
    apiFormat: 'openai',
    defaultModel: 'gpt-4o-mini',
    signupUrl: 'https://llm7.io/',
    strengths: 'OpenAI-compatible aggregator · Fast quantized & commercial models',
    tags: ['community', 'global', 'roleplay'],
  },
  // --- CHINA & ASIA ---
  {
    id: 'siliconflow-intl',
    name: 'SiliconFlow Global (硅基流动)',
    country: 'China / Global',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Starter bonus + permanently free open models (Qwen/GLM/DeepSeek)',
    baseUrl: 'https://api.siliconflow.com/v1',
    apiFormat: 'openai',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    signupUrl: 'https://cloud.siliconflow.com/',
    strengths: 'Qwen · DeepSeek · GLM · Flux image generation',
    tags: ['china', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'siliconflow-cn',
    name: 'SiliconFlow China (.cn)',
    country: 'China',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Free ¥14–¥20 starter credit + free 7B/9B models',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiFormat: 'openai',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    signupUrl: 'https://cloud.siliconflow.cn/',
    strengths: 'DeepSeek R1/V3 · Qwen VL · Flux / Kolors image gen',
    tags: ['china', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'modelscope',
    name: 'ModelScope (魔搭社区)',
    country: 'China / Alibaba',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Generous free daily inference calls on open Qwen/DeepSeek models',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    apiFormat: 'openai',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    signupUrl: 'https://modelscope.cn/my/myaccesstoken',
    strengths: '40+ open models · Qwen · DeepSeek · Coding & Vision',
    tags: ['china', 'vision', 'roleplay'],
  },
  {
    id: 'dashscope-intl',
    name: 'Alibaba Qwen (Model Studio Global)',
    country: 'China / Singapore',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: '1M free trial tokens per model (90 days)',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    apiFormat: 'openai',
    defaultModel: 'qwen-plus',
    signupUrl: 'https://modelstudio.console.alibabacloud.com/',
    strengths: 'Qwen Max/Plus/Coder · Qwen-VL vision · Wanx image gen',
    tags: ['china', 'vision', 'image-gen'],
  },
  {
    id: 'zhipu-bigmodel',
    name: 'Zhipu AI / BigModel (GLM CN)',
    country: 'China',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Permanent free glm-4-flash tier + starter trial tokens',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiFormat: 'openai',
    defaultModel: 'glm-4-flash',
    signupUrl: 'https://open.bigmodel.cn/',
    strengths: 'GLM-4 / GLM-4.5 · GLM-4V vision · CogView image gen',
    tags: ['china', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'z-ai-intl',
    name: 'Z.ai International (Zhipu Global)',
    country: 'China / Global',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Official global GLM API + free glm-4.5-flash tier',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    apiFormat: 'openai',
    defaultModel: 'glm-4.5-flash',
    signupUrl: 'https://z.ai/manage-apikey/apikey-list',
    strengths: 'Global English docs · GLM-4.5 · Coding & reasoning',
    tags: ['china', 'global', 'vision', 'roleplay'],
  },
  {
    id: 'volcengine-ark',
    name: 'Volcano Engine Ark (ByteDance Doubao)',
    country: 'China',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Free 500K–1M starter trial tokens per model',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiFormat: 'openai',
    defaultModel: 'doubao-1-5-pro-32k',
    signupUrl: 'https://console.volcengine.com/ark',
    strengths: 'Doubao · DeepSeek · Seedream image gen · Ultra-fast CN',
    tags: ['china', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'baidu-qianfan',
    name: 'Baidu Qianfan (千帆 ERNIE)',
    country: 'China',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Free ERNIE-Speed / Lite tier + starter balance on Qianfan V2',
    baseUrl: 'https://qianfan.baidubce.com/v2',
    apiFormat: 'openai',
    defaultModel: 'ernie-speed-128k',
    signupUrl: 'https://console.bce.baidu.com/qianfan/',
    strengths: 'OpenAI V2 compatible · ERNIE 4.5 · DeepSeek hosted CN',
    tags: ['china'],
  },
  {
    id: 'tencent-hunyuan',
    name: 'Tencent Hunyuan (腾讯混元)',
    country: 'China',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Free hunyuan-lite permanent quota + 1M starter tokens',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    apiFormat: 'openai',
    defaultModel: 'hunyuan-lite',
    signupUrl: 'https://console.cloud.tencent.com/hunyuan',
    strengths: 'Hunyuan-Lite permanent free · Chinese/English writing & vision',
    tags: ['china', 'vision'],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek Official',
    country: 'China',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Promotional starter balance + ultra-low cost',
    baseUrl: 'https://api.deepseek.com/v1',
    apiFormat: 'openai',
    defaultModel: 'deepseek-chat',
    signupUrl: 'https://platform.deepseek.com/',
    strengths: 'DeepSeek R1 thinking · DeepSeek V3 coding & roleplay',
    tags: ['china', 'roleplay'],
  },
  {
    id: 'moonshot',
    name: 'Moonshot AI (Kimi)',
    country: 'China',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Starter trial credit (~¥15) on signup',
    baseUrl: 'https://api.moonshot.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'moonshot-v1-128k',
    signupUrl: 'https://platform.moonshot.ai/',
    strengths: 'Long PDF/Excel context · Kimi-VL vision · Smooth Chinese/English',
    tags: ['china', 'vision', 'roleplay'],
  },
  {
    id: 'stepfun',
    name: 'StepFun (阶跃星辰)',
    country: 'China',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Free trial credits for new developers',
    baseUrl: 'https://api.stepfun.com/v1',
    apiFormat: 'openai',
    defaultModel: 'step-2-16k',
    signupUrl: 'https://platform.stepfun.com/',
    strengths: 'Step-1V vision · Step-1X image gen · Roleplay dialogue',
    tags: ['china', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'minimax',
    name: 'MiniMax Open Platform',
    country: 'China / Global',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Starter trial credits upon registration',
    baseUrl: 'https://api.minimaxi.com/v1',
    apiFormat: 'openai',
    defaultModel: 'MiniMax-Text-01',
    signupUrl: 'https://www.minimaxi.com/platform',
    strengths: 'Huge context · Expressive character roleplay & storytelling',
    tags: ['china', 'roleplay'],
  },
  {
    id: 'fptcloud',
    name: 'FPT AI Marketplace (FPTCloud)',
    country: 'Vietnam / Japan',
    region: 'china',
    verifiedBadge: 'official',
    trialOffer: 'Up to $100 bonus trial credits for new users',
    baseUrl: 'https://mkp-api.fptcloud.com/v1',
    apiFormat: 'openai',
    defaultModel: 'Qwen3-32B',
    signupUrl: 'https://marketplace.fptcloud.com/',
    strengths: 'Qwen3 · Llama · DeepSeek · Fast SEA/Asia latency',
    tags: ['china', 'community', 'roleplay'],
  },
  // --- RUSSIA & CIS ---
  {
    id: 'yandex-ai',
    name: 'Yandex Cloud AI Studio (YandexGPT)',
    country: 'Russia / CIS',
    region: 'russia',
    verifiedBadge: 'official',
    trialOffer: '₽4,000 Cloud grant for new accounts · OpenAI compatible',
    baseUrl: 'https://llm.api.cloud.yandex.net/v1',
    apiFormat: 'openai',
    defaultModel: 'yandexgpt-lite/latest',
    signupUrl: 'https://yandex.cloud/ru/services/yandexgpt',
    strengths: 'Official Russian LLM · YandexGPT / Qwen / Llama · Vision & coding',
    tags: ['russia', 'roleplay'],
  },
  {
    id: 'vsegpt-ru',
    name: 'VseGPT (Russia Multi-Model)',
    country: 'Russia / CIS',
    region: 'russia',
    verifiedBadge: 'community-tested',
    trialOffer: 'Starter ruble bonus for new users · local RU cards & SBP',
    baseUrl: 'https://api.vsegpt.ru/v1',
    apiFormat: 'openai',
    defaultModel: 'openai/gpt-4o-mini',
    signupUrl: 'https://vsegpt.ru/',
    strengths: 'Well-known RU developer aggregator · GPT / Claude / DeepSeek / Flux',
    tags: ['russia', 'community', 'vision', 'image-gen', 'roleplay'],
  },
  {
    id: 'proxyapi-ru',
    name: 'ProxyAPI (RU Developer Gateway)',
    country: 'Russia / CIS',
    region: 'russia',
    verifiedBadge: 'community-tested',
    trialOffer: 'Established RU gateway · OpenAI/Claude/Gemini compatible',
    baseUrl: 'https://api.proxyapi.ru/openai/v1',
    apiFormat: 'openai',
    defaultModel: 'gpt-4o-mini',
    signupUrl: 'https://proxyapi.ru/',
    strengths: 'Popular on Habr / VC.ru · Direct RU access without VPN',
    tags: ['russia', 'community', 'vision', 'image-gen'],
  },
  {
    id: 'aitunnel-ru',
    name: 'AiTunnel (Russia Gateway)',
    country: 'Russia / CIS',
    region: 'russia',
    verifiedBadge: 'community-tested',
    trialOffer: 'Starter trial balance · local Russian access',
    baseUrl: 'https://api.aitunnel.ru/v1',
    apiFormat: 'openai',
    defaultModel: 'gpt-4o-mini',
    signupUrl: 'https://aitunnel.ru/',
    strengths: 'Russian OpenAI-compatible router · Chat, coding & vision',
    tags: ['russia', 'community', 'vision'],
  },
];

type LiveSearchScope = 'all' | 'global' | 'china' | 'russia' | 'discord' | 'telegram' | 'reddit' | 'github';

const QUICK_SEARCH_TOPICS: Array<{ label: string; scope: LiveSearchScope; query: string }> = [
  {
    label: 'All Proven Trials',
    scope: 'all',
    query: 'free LLM API trial credits official OpenAI compatible base_url 2026',
  },
  {
    label: 'Discord Channels',
    scope: 'discord',
    query: 'official AI Discord free LLM API trial credits OpenAI base_url',
  },
  {
    label: 'Telegram Channels',
    scope: 'telegram',
    query: 'telegram free AI API trial SiliconFlow OpenRouter base_url',
  },
  {
    label: 'China / 中文 (Linux.do / V2EX)',
    scope: 'china',
    query: '免费 LLM API 额度 公益站 SiliconFlow ModelScope BigModel base_url',
  },
  {
    label: 'Russia / RU (Habr / TG)',
    scope: 'russia',
    query: 'бесплатный LLM API токен YandexGPT GigaChat VseGPT Habr base_url',
  },
  {
    label: 'Reddit (LocalLLaMA)',
    scope: 'reddit',
    query: 'free LLM API trial tier OpenAI compatible LocalLLaMA SillyTavern',
  },
  {
    label: 'GitHub Free Lists',
    scope: 'github',
    query: 'awesome-free-llm-apis OR free-llm-api-resources',
  },
  {
    label: 'Free Image Gen APIs',
    scope: 'global',
    query: 'free image generation API trial flux openai compatible endpoint',
  },
  {
    label: 'Routers / PHCorner',
    scope: 'global',
    query: 'OrcaRouter AgentRouter TurboRouter GoRouter free AI API router OpenAI base_url phcorner github',
  },
];

interface LiveDiscoveryResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
  platform?: 'X' | 'Telegram' | 'Discord' | 'Reddit' | 'GitHub' | 'Web';
  language?: 'ZH' | 'RU' | 'VI' | 'EN';
  trustLevel?: DiscoveryTrustLevel;
  trustNote?: string;
  detectedBaseUrls: string[];
  stars?: number;
  updatedAt?: string;
}

export type DiscoveryTab = 'directory' | 'live' | 'promos';

interface ApiDiscoveryModalProps {
  open: boolean;
  initialTab?: DiscoveryTab;
  onClose: () => void;
  onPickProvider: (template: DiscoveredProviderTemplate) => void;
}

type DirectoryFilter = 'all' | 'global' | 'china' | 'russia' | 'community' | 'vision' | 'image-gen' | 'roleplay';
type PromoScope = 'all' | 'x' | 'telegram' | 'discord' | 'reddit' | 'github';
type PromoLangFilter = 'all' | 'en' | 'zh' | 'ru';

export const ApiDiscoveryModal: React.FC<ApiDiscoveryModalProps> = ({
  open,
  initialTab = 'directory',
  onClose,
  onPickProvider,
}) => {
  const [tab, setTab] = useState<DiscoveryTab>(initialTab);
  const [filter, setFilter] = useState<DirectoryFilter>('all');
  const [dirSearch, setDirSearch] = useState('');
  const [copiedUrl, setCopiedUrl] = useState('');

  const [liveQuery, setLiveQuery] = useState('free LLM API trial credits official OpenAI compatible base_url 2026');
  const [liveScope, setLiveScope] = useState<LiveSearchScope>('all');
  const [isSearching, setIsSearching] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [liveResults, setLiveResults] = useState<LiveDiscoveryResult[]>([]);
  const [hasSearchedOnce, setHasSearchedOnce] = useState(false);
  const [testingUrl, setTestingUrl] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ApiTestResult>>({});
  const [customTestUrl, setCustomTestUrl] = useState('');
  const [customTestKey, setCustomTestKey] = useState('');
  const [showCustomKeys, setShowCustomKeys] = useState(false);

  // Promo & Voucher Codes state
  const [promoQuery, setPromoQuery] = useState('');
  const [promoScope, setPromoScope] = useState<PromoScope>('all');
  const [promoLang, setPromoLang] = useState<PromoLangFilter>('all');
  const [autoLiveCheck, setAutoLiveCheck] = useState(true);
  const [isPromoSearching, setIsPromoSearching] = useState(false);
  const [promoError, setPromoError] = useState('');
  const [promoResults, setPromoResults] = useState<PromoDiscoveryItem[]>([]);
  const [hasSearchedPromos, setHasSearchedPromos] = useState(false);
  const [checkingPromoId, setCheckingPromoId] = useState<string | null>(null);
  const [isCheckingAllPromos, setIsCheckingAllPromos] = useState(false);
  const [promoChecks, setPromoChecks] = useState<Record<string, PromoCheckResult>>({});
  const [pastePromoInput, setPastePromoInput] = useState('');
  const [pastePromoKey, setPastePromoKey] = useState('');
  const [isCheckingPasted, setIsCheckingPasted] = useState(false);
  const [pastedCheckResult, setPastedCheckResult] = useState<PromoCheckResult | null>(null);

  const runPromoSearch = async (
    overrideQuery?: string,
    overrideScope?: PromoScope,
    overrideLang?: PromoLangFilter
  ) => {
    const q = (overrideQuery ?? promoQuery).trim();
    const sc = overrideScope ?? promoScope;
    const lg = overrideLang ?? promoLang;
    setIsPromoSearching(true);
    setPromoError('');
    setHasSearchedPromos(true);
    try {
      const data = await discoverPromoCodes({ query: q, scope: sc, lang: lg });
      setPromoResults(data.results);

      if (autoLiveCheck && data.results.length > 0) {
        const top = data.results.slice(0, 5);
        await Promise.all(
          top.map(async (item) => {
            try {
              const check = await checkPromoLive({
                pageUrl: item.url,
                baseUrl: item.detectedBaseUrls[0],
                promoCode: item.promoCodes[0],
              });
              setPromoChecks((prev) => ({ ...prev, [item.id]: check }));
            } catch {
              // ignore individual auto-check error
            }
          })
        );
      }
    } catch (err) {
      setPromoError(err instanceof Error ? err.message : 'Promo code scan failed.');
    } finally {
      setIsPromoSearching(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    if (initialTab === 'promos' && !hasSearchedPromos && !isPromoSearching) {
      void runPromoSearch();
    } else if (initialTab === 'live' && !hasSearchedOnce && !isSearching) {
      void runLiveSearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab]);

  const handleLiveCheckItem = async (item: PromoDiscoveryItem) => {
    setCheckingPromoId(item.id);
    try {
      const result = await checkPromoLive({
        pageUrl: item.url,
        baseUrl: item.detectedBaseUrls[0],
        promoCode: item.promoCodes[0],
      });
      setPromoChecks((prev) => ({ ...prev, [item.id]: result }));
      if (result.foundCodes.length > 0 || result.foundBaseUrls.length > 0) {
        setPromoResults((prev) =>
          prev.map((row) =>
            row.id === item.id
              ? {
                  ...row,
                  promoCodes: Array.from(new Set([...row.promoCodes, ...result.foundCodes])).slice(0, 6),
                  detectedBaseUrls: Array.from(
                    new Set([...row.detectedBaseUrls, ...result.foundBaseUrls])
                  ).slice(0, 6),
                }
              : row
          )
        );
      }
    } finally {
      setCheckingPromoId((prev) => (prev === item.id ? null : prev));
    }
  };

  const handleCheckAllPromos = async () => {
    if (promoResults.length === 0 || isCheckingAllPromos) return;
    setIsCheckingAllPromos(true);
    try {
      const targets = promoResults.slice(0, 10);
      for (let i = 0; i < targets.length; i += 3) {
        const batch = targets.slice(i, i + 3);
        await Promise.all(batch.map((item) => handleLiveCheckItem(item)));
      }
    } finally {
      setIsCheckingAllPromos(false);
    }
  };

  const handleCheckPastedPromo = async () => {
    const raw = pastePromoInput.trim();
    if (!raw) return;
    setIsCheckingPasted(true);
    setPastedCheckResult(null);
    try {
      const isUrl = /^https?:\/\/|^www\./i.test(raw);
      const looksLikeApiBase =
        isUrl && /\/(?:v\d+|v1beta|openai|compatibility|compatible-mode|inference)(?:\/|$)/i.test(raw);
      const res = await checkPromoLive({
        pageUrl: isUrl && !looksLikeApiBase ? raw : undefined,
        baseUrl: looksLikeApiBase ? raw : undefined,
        promoCode: !isUrl ? raw : undefined,
        apiKey: pastePromoKey.trim() || undefined,
      });
      setPastedCheckResult(res);
    } finally {
      setIsCheckingPasted(false);
    }
  };

  const handleTestUrl = async (baseUrl: string, apiFormat: ApiFormat = 'openai', apiKey?: string) => {
    const clean = baseUrl.trim();
    if (!clean) return;
    setTestingUrl(clean);
    try {
      const result = await testApiEndpoint({ baseUrl: clean, apiFormat, apiKey });
      setTestResults((prev) => ({ ...prev, [clean]: result }));
    } finally {
      setTestingUrl((prev) => (prev === clean ? null : prev));
    }
  };

  const filteredDirectory = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return CURATED_PROVIDERS.filter((p) => {
      if (filter !== 'all' && !p.tags.includes(filter)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.country.toLowerCase().includes(q) ||
        p.trialOffer.toLowerCase().includes(q) ||
        p.strengths.toLowerCase().includes(q) ||
        p.baseUrl.toLowerCase().includes(q)
      );
    });
  }, [filter, dirSearch]);

  const handleCopyUrl = async (url: string) => {
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl(''), 1800);
    }
  };

  const runLiveSearch = async (overrideQuery?: string, overrideScope?: LiveSearchScope) => {
    const q = (overrideQuery ?? liveQuery).trim();
    const sc = overrideScope ?? liveScope;
    if (!q) return;
    if (overrideQuery) setLiveQuery(overrideQuery);
    if (overrideScope) setLiveScope(overrideScope);
    setIsSearching(true);
    setLiveError('');
    setHasSearchedOnce(true);

    try {
      if (isStandaloneNative()) {
        const data = await standaloneDiscoverApis(q, sc);
        setLiveResults(Array.isArray(data.results) ? data.results : []);
        return;
      }
      try {
        const res = await fetch('/api/discover-apis', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, scope: sc }),
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.status === 404 || res.status === 405 || ct.includes('text/html')) {
          const data = await standaloneDiscoverApis(q, sc);
          setLiveResults(Array.isArray(data.results) ? data.results : []);
          return;
        }
        const json = (await res.json()) as {
          results?: LiveDiscoveryResult[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'Live API search failed.');
        }
        setLiveResults(Array.isArray(json.results) ? json.results : []);
      } catch {
        const data = await standaloneDiscoverApis(q, sc);
        setLiveResults(Array.isArray(data.results) ? data.results : []);
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Failed to search live APIs.');
    } finally {
      setIsSearching(false);
    }
  };

  const guessNameFromUrl = (url: string): string => {
    try {
      const host = new URL(url).hostname.replace(/^api\./i, '');
      const main = host.split('.')[0] || host;
      return `${main.charAt(0).toUpperCase() + main.slice(1)} API`;
    } catch {
      return 'Discovered API';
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
            className="fixed inset-0 bg-black/45 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-xl rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#13181E] border border-slate-200/90 dark:border-white/[0.1] shadow-2xl p-5 pb-safe max-h-[92dvh] flex flex-col"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-3 sm:hidden shrink-0" />

            {/* Header */}
            <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
              <div className="flex items-center gap-2">
                <Compass className="w-5 h-5 text-[var(--accent-text)] shrink-0" />
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Free &amp; Trial API Finder
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Proven Global, China, Russia &amp; community sources · anti-scam filtered
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 3-Way Segmented Switcher */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] mb-3 shrink-0">
              <button
                type="button"
                onClick={() => setTab('directory')}
                className={`relative min-h-[38px] px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors flex items-center justify-center gap-1 whitespace-nowrap ${
                  tab === 'directory'
                    ? 'text-[var(--accent-on-solid)]'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab === 'directory' && (
                  <motion.span
                    layoutId="discovery-tab-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                    className="absolute inset-0 rounded-lg bg-[var(--accent-solid)] shadow-xs"
                  />
                )}
                <Globe className="w-3.5 h-3.5 shrink-0 relative z-10" />
                <span className="relative z-10">Directory ({CURATED_PROVIDERS.length})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('live');
                  if (!hasSearchedOnce && !isSearching) {
                    void runLiveSearch();
                  }
                }}
                className={`relative min-h-[38px] px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors flex items-center justify-center gap-1 whitespace-nowrap ${
                  tab === 'live'
                    ? 'text-[var(--accent-on-solid)]'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab === 'live' && (
                  <motion.span
                    layoutId="discovery-tab-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                    className="absolute inset-0 rounded-lg bg-[var(--accent-solid)] shadow-xs"
                  />
                )}
                <Search className="w-3.5 h-3.5 shrink-0 relative z-10" />
                <span className="relative z-10">API Search</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('promos');
                  if (!hasSearchedPromos && !isPromoSearching) {
                    void runPromoSearch();
                  }
                }}
                className={`relative min-h-[38px] px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors flex items-center justify-center gap-1 whitespace-nowrap ${
                  tab === 'promos'
                    ? 'text-[var(--accent-on-solid)]'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab === 'promos' && (
                  <motion.span
                    layoutId="discovery-tab-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                    className="absolute inset-0 rounded-lg bg-[var(--accent-solid)] shadow-xs"
                  />
                )}
                <Ticket className="w-3.5 h-3.5 shrink-0 relative z-10" />
                <span className="relative z-10">Promo Codes</span>
              </button>
            </div>

            {/* TAB 1: VERIFIED GLOBAL & CHINA DIRECTORY */}
            {tab === 'directory' && (
              <>
                <div className="flex items-center gap-2 rounded-xl bg-slate-100/80 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 min-h-[40px] mb-2.5 shrink-0">
                  <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                  <input
                    type="text"
                    value={dirSearch}
                    onChange={(e) => setDirSearch(e.target.value)}
                    placeholder="Filter by provider, China, Vision, Flux..."
                    className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                  />
                  {dirSearch && (
                    <button
                      type="button"
                      onClick={() => setDirSearch('')}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-1.5 shrink-0 no-scrollbar">
                  {(
                    [
                      { id: 'all', label: 'All Regions' },
                      { id: 'global', label: 'Global / US / EU' },
                      { id: 'china', label: 'China / Asia' },
                      { id: 'russia', label: 'Russia / CIS' },
                      { id: 'community', label: 'Tested Routers' },
                      { id: 'vision', label: 'See Pics' },
                      { id: 'image-gen', label: 'Gen Pics' },
                      { id: 'roleplay', label: 'Roleplay' },
                    ] as Array<{ id: DirectoryFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilter(f.id)}
                      className={`min-h-[32px] px-3 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        filter === f.id
                          ? 'bg-[var(--accent-solid)] border-transparent text-[var(--accent-on-solid)]'
                          : 'bg-slate-50 dark:bg-[#1A2129] border-slate-200/85 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 min-h-[200px] overflow-y-auto space-y-2.5 pr-0.5">
                  {filteredDirectory.map((provider) => (
                    <div
                      key={provider.id}
                      className="rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {provider.name}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${
                                provider.verifiedBadge === 'official'
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                                  : 'bg-sky-50 dark:bg-sky-500/15 border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300'
                              }`}
                            >
                              <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                              <span>
                                {provider.verifiedBadge === 'official'
                                  ? 'Proven Official'
                                  : 'Tested Community'}
                              </span>
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--accent-text)] font-medium mt-0.5">
                            {provider.country} · {provider.trialOffer}
                          </div>
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {provider.strengths}
                      </div>

                      <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.06] px-2.5 py-1.5">
                        <span className="text-[11px] font-mono text-slate-700 dark:text-slate-300 truncate">
                          {provider.baseUrl}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyUrl(provider.baseUrl)}
                          className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 shrink-0"
                        >
                          {copiedUrl === provider.baseUrl ? (
                            <>
                              <Check className="w-3 h-3 text-[var(--accent-text)]" />
                              <span className="text-[var(--accent-text)] font-medium">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      {testResults[provider.baseUrl] && (
                        <div
                          className={`rounded-xl px-2.5 py-1.5 text-[11px] border ${
                            testResults[provider.baseUrl].status === 'working'
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                              : testResults[provider.baseUrl].status === 'needs-key'
                              ? 'bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/30 text-sky-700 dark:text-sky-300'
                              : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {testResults[provider.baseUrl].summary}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void handleTestUrl(provider.baseUrl, provider.apiFormat)}
                          disabled={testingUrl === provider.baseUrl}
                          className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#0B0E11] hover:bg-slate-100 dark:hover:bg-white/[0.08] border border-slate-200/85 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                        >
                          {testingUrl === provider.baseUrl ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-text)]" />
                          ) : (
                            <Activity className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          )}
                          <span>{testingUrl === provider.baseUrl ? 'Testing' : 'Test'}</span>
                        </button>
                        <a
                          href={provider.signupUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-white/[0.06] hover:bg-slate-100 dark:hover:bg-white/[0.1] border border-slate-200/85 dark:border-transparent text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Get Free Key</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            onPickProvider({
                              name: provider.name,
                              baseUrl: provider.baseUrl,
                              apiFormat: provider.apiFormat,
                              defaultModel: provider.defaultModel,
                            });
                            onClose();
                          }}
                          className="flex-1 min-h-[38px] px-3 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-[var(--accent-on-solid)] flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Use in Profile</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* TAB 2: LIVE WEB + GITHUB AUTO-SEARCHER */}
            {tab === 'live' && (
              <>
                <div className="flex items-center gap-2 mb-2 shrink-0">
                  <div className="flex-1 flex items-center gap-2 rounded-xl bg-slate-100/80 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 min-h-[42px]">
                    <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                    <input
                      type="text"
                      value={liveQuery}
                      onChange={(e) => setLiveQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void runLiveSearch();
                        }
                      }}
                      placeholder="Search new trial APIs worldwide..."
                      className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void runLiveSearch()}
                    disabled={isSearching || !liveQuery.trim()}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--accent-on-solid)] flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    {isSearching ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    <span>{isSearching ? 'Searching' : 'Search'}</span>
                  </button>
                </div>

                {/* Source & Region Scope Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 shrink-0 no-scrollbar">
                  {(
                    [
                      { id: 'all', label: 'All Sources' },
                      { id: 'global', label: 'Global' },
                      { id: 'china', label: 'China / 中文' },
                      { id: 'russia', label: 'Russia / RU' },
                      { id: 'discord', label: 'Discord' },
                      { id: 'telegram', label: 'Telegram' },
                      { id: 'reddit', label: 'Reddit' },
                      { id: 'github', label: 'GitHub' },
                    ] as Array<{ id: LiveSearchScope; label: string }>
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void runLiveSearch(liveQuery, s.id)}
                      disabled={isSearching}
                      className={`min-h-[30px] px-2.5 rounded-xl border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                        liveScope === s.id
                          ? 'bg-[var(--accent-solid)] border-transparent text-[var(--accent-on-solid)]'
                          : 'bg-slate-50 dark:bg-[#1A2129] border-slate-200/85 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {/* One-tap discovery presets */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 mb-1 shrink-0 no-scrollbar">
                  {QUICK_SEARCH_TOPICS.map((topic) => (
                    <button
                      key={topic.label}
                      type="button"
                      onClick={() => void runLiveSearch(topic.query, topic.scope)}
                      disabled={isSearching}
                      className="min-h-[30px] px-2.5 rounded-xl bg-slate-50 dark:bg-[#1A2129] hover:bg-slate-100 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-[11px] font-medium text-[var(--accent-text)] whitespace-nowrap shrink-0 transition-colors"
                    >
                      {topic.label}
                    </button>
                  ))}
                </div>

                {/* Anti-Scam Shield Notice */}
                <div className="mb-2 flex items-center gap-1.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-2.5 py-1.5 text-[11px] text-[var(--accent-text)] shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Anti-Scam Shield active: leaked keys, shorteners, raw IPs &amp; sketchy relays are automatically blocked.
                  </span>
                </div>

                {liveError && (
                  <div className="mb-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 shrink-0">
                    {liveError}
                  </div>
                )}

                {/* Direct Paste & Test Bar for URLs found on Reddit / Telegram / Discord */}
                <div className="mb-2.5 rounded-2xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] p-2.5 space-y-2 shrink-0">
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Found a link on Reddit / Telegram / Discord? Paste &amp; Test it
                  </div>
                  <div className="flex flex-col sm:flex-row gap-1.5">
                    <input
                      type="url"
                      value={customTestUrl}
                      onChange={(e) => setCustomTestUrl(e.target.value)}
                      placeholder="https://api.example.com/v1"
                      className="flex-1 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent-border)]"
                    />
                    <div className="sm:w-36 flex items-center rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] px-2.5">
                      <input
                        type={showCustomKeys ? 'text' : 'password'}
                        value={customTestKey}
                        onChange={(e) => setCustomTestKey(e.target.value)}
                        placeholder="Optional key"
                        className="w-full py-2 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none select-text"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCustomKeys((v) => !v)}
                        aria-label={showCustomKeys ? 'Hide key' : 'Show key'}
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-white pl-1 shrink-0"
                      >
                        {showCustomKeys ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTestUrl(customTestUrl, 'openai', customTestKey || undefined)}
                        disabled={!customTestUrl.trim() || testingUrl === customTestUrl.trim()}
                        className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-white/[0.07] hover:bg-slate-100 dark:hover:bg-white/[0.12] border border-slate-200/85 dark:border-transparent disabled:opacity-40 text-xs font-medium text-[var(--accent-text)] flex items-center gap-1.5"
                      >
                        {testingUrl === customTestUrl.trim() ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Activity className="w-3.5 h-3.5" />
                        )}
                        <span>Test</span>
                      </button>
                      <button
                        type="button"
                        disabled={!customTestUrl.trim()}
                        onClick={() => {
                          const clean = customTestUrl.trim();
                          if (!clean) return;
                          onPickProvider({
                            name: guessNameFromUrl(clean),
                            baseUrl: clean,
                            apiFormat: clean.includes('generativelanguage.googleapis.com')
                              ? 'gemini-native'
                              : 'openai',
                            defaultModel: 'gpt-4.1',
                          });
                          onClose();
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-xs font-semibold text-[var(--accent-on-solid)]"
                      >
                        Use
                      </button>
                    </div>
                  </div>
                  {customTestUrl.trim() && testResults[customTestUrl.trim()] && (
                    <div
                      className={`rounded-xl px-2.5 py-1.5 text-[11px] border ${
                        testResults[customTestUrl.trim()].status === 'working'
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                          : testResults[customTestUrl.trim()].status === 'needs-key'
                          ? 'bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/30 text-sky-700 dark:text-sky-300'
                          : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {testResults[customTestUrl.trim()].summary}
                    </div>
                  )}
                </div>

                <div className="flex-1 min-h-[200px] overflow-y-auto space-y-2.5 pr-0.5">
                  {isSearching ? (
                    <div className="py-12 flex flex-col items-center justify-center text-xs text-slate-500 dark:text-slate-400 gap-2">
                      <Loader2 className="w-5 h-5 text-[var(--accent-text)] animate-spin" />
                      <span>Searching live web &amp; GitHub API directories for Base URLs...</span>
                    </div>
                  ) : liveResults.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      Tap Search or pick a topic above to scan live web &amp; GitHub API lists.
                    </div>
                  ) : (
                    liveResults.map((item, idx) => {
                      const trustBadge =
                        item.trustLevel === 'verified-official'
                          ? {
                              label: 'Verified Official',
                              cls: 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]',
                              Icon: ShieldCheck,
                            }
                          : item.trustLevel === 'trusted-community'
                          ? {
                              label: 'Trusted Community',
                              cls: 'bg-sky-50 dark:bg-sky-500/15 border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300',
                              Icon: ShieldCheck,
                            }
                          : {
                              label: 'Verify Carefully',
                              cls: 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/35 text-amber-700 dark:text-amber-300',
                              Icon: Shield,
                            };
                      const TrustIcon = trustBadge.Icon;
                      return (
                      <div
                        key={`${item.url}-${idx}`}
                        className="rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${trustBadge.cls}`}
                              >
                                <TrustIcon className="w-2.5 h-2.5 shrink-0" />
                                <span>{trustBadge.label}</span>
                              </span>
                              {item.platform && (
                                <span className="px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/[0.07] text-[10px] font-mono text-slate-700 dark:text-slate-300">
                                  {item.platform}
                                </span>
                              )}
                              {item.language && (
                                <span className="px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/[0.07] text-[10px] font-mono text-slate-700 dark:text-slate-300">
                                  {item.language}
                                </span>
                              )}
                            </div>
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs sm:text-sm font-semibold text-[var(--accent-text)] hover:underline flex items-center gap-1.5"
                            >
                              <span className="truncate">{item.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                              <span>{item.source}</span>
                              {typeof item.stars === 'number' && (
                                <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300">
                                  <Star className="w-2.5 h-2.5 fill-current" />
                                  {item.stars.toLocaleString()}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {item.trustNote && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {item.trustNote}
                          </div>
                        )}

                        {item.snippet && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed">
                            {item.snippet}
                          </p>
                        )}

                        {item.detectedBaseUrls.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            <div className="text-[10px] font-medium text-[var(--accent-text)] uppercase tracking-wider">
                              Auto-Extracted Base URLs
                            </div>
                            {item.detectedBaseUrls.map((baseUrl) => {
                              const tr = testResults[baseUrl];
                              return (
                                <div key={baseUrl} className="space-y-1">
                                  <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.06] px-2.5 py-1.5">
                                    <span className="text-[11px] font-mono text-slate-700 dark:text-slate-200 truncate">
                                      {baseUrl}
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => void handleTestUrl(baseUrl)}
                                        disabled={testingUrl === baseUrl}
                                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-[10px] text-[var(--accent-text)] hover:opacity-80 flex items-center gap-1 disabled:opacity-50"
                                      >
                                        {testingUrl === baseUrl ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Activity className="w-3 h-3" />
                                        )}
                                        <span>Test</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyUrl(baseUrl)}
                                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-[10px] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                      >
                                        {copiedUrl === baseUrl ? 'Copied' : 'Copy'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onPickProvider({
                                            name: guessNameFromUrl(baseUrl),
                                            baseUrl,
                                            apiFormat: baseUrl.includes('generativelanguage.googleapis.com')
                                              ? 'gemini-native'
                                              : 'openai',
                                            defaultModel: 'gpt-4.1',
                                          });
                                          onClose();
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[10px] font-semibold text-[var(--accent-on-solid)]"
                                      >
                                        Use
                                      </button>
                                    </div>
                                  </div>
                                  {tr && (
                                    <div
                                      className={`rounded-lg px-2.5 py-1 text-[10px] border ${
                                        tr.status === 'working'
                                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                                          : tr.status === 'needs-key'
                                          ? 'bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/30 text-sky-700 dark:text-sky-300'
                                          : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                                      }`}
                                    >
                                      {tr.summary}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {/* TAB 3: MULTILINGUAL PROMO, VOUCHER & BONUS CODE SCOURER + LIVE CHECKER */}
            {tab === 'promos' && (
              <>
                <div className="flex items-center gap-2 mb-2 shrink-0">
                  <div className="flex-1 flex items-center gap-2 rounded-xl bg-slate-100/80 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] px-3 min-h-[42px]">
                    <Ticket className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    <input
                      type="text"
                      value={promoQuery}
                      onChange={(e) => setPromoQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void runPromoSearch();
                        }
                      }}
                      placeholder="Provider or keyword (OpenRouter, DeepSeek, 优惠码, промокод...)"
                      className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void runPromoSearch()}
                    disabled={isPromoSearching}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--accent-on-solid)] flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    {isPromoSearching ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    <span>{isPromoSearching ? 'Scouring' : 'Scour'}</span>
                  </button>
                </div>

                {/* Source Channel Filter */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 shrink-0 no-scrollbar">
                  {(
                    [
                      { id: 'all', label: 'All Sources' },
                      { id: 'x', label: 'X (Twitter)' },
                      { id: 'telegram', label: 'Telegram' },
                      { id: 'discord', label: 'Discord' },
                      { id: 'reddit', label: 'Reddit' },
                      { id: 'github', label: 'GitHub' },
                    ] as Array<{ id: PromoScope; label: string }>
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setPromoScope(s.id);
                        void runPromoSearch(promoQuery, s.id, promoLang);
                      }}
                      className={`min-h-[30px] px-2.5 rounded-xl border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                        promoScope === s.id
                          ? 'bg-[var(--accent-solid)] border-transparent text-[var(--accent-on-solid)]'
                          : 'bg-slate-50 dark:bg-[#1A2129] border-slate-200/85 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {/* Language Filter + Auto Live-Check Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-1.5 border-b border-slate-200/80 dark:border-white/[0.06] shrink-0">
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {(
                      [
                        { id: 'all', label: 'Any Lang' },
                        { id: 'en', label: 'English' },
                        { id: 'zh', label: '中文' },
                        { id: 'ru', label: 'Русский' },
                      ] as Array<{ id: PromoLangFilter; label: string }>
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          setPromoLang(l.id);
                          void runPromoSearch(promoQuery, promoScope, l.id);
                        }}
                        className={`min-h-[28px] px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                          promoLang === l.id
                            ? 'bg-slate-800 dark:bg-white/[0.14] border-slate-800 dark:border-white/[0.25] text-white'
                            : 'bg-slate-100 dark:bg-[#0B0E11] border-slate-200/85 dark:border-white/[0.08] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setAutoLiveCheck((v) => !v)}
                      className={`min-h-[28px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                        autoLiveCheck
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                          : 'bg-slate-100 dark:bg-[#0B0E11] border-slate-200/85 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Auto-Check {autoLiveCheck ? 'ON' : 'OFF'}</span>
                    </button>

                    {promoResults.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleCheckAllPromos()}
                        disabled={isCheckingAllPromos}
                        className="min-h-[28px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1A2129] hover:bg-slate-200/80 dark:hover:bg-[#232D38] border border-slate-200/85 dark:border-white/[0.08] text-[11px] font-medium text-[var(--accent-text)] flex items-center gap-1 disabled:opacity-50"
                      >
                        {isCheckingAllPromos ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Activity className="w-3 h-3" />
                        )}
                        <span>Check All</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="mb-2 flex items-center gap-1.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-2.5 py-1.5 text-[11px] text-[var(--accent-text)] shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Anti-Scam Shield active: suspicious shorteners, leaked/cracked key traps &amp; unverified hosts are filtered out.
                  </span>
                </div>

                {promoError && (
                  <div className="mb-2 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 shrink-0">
                    {promoError}
                  </div>
                )}

                {/* Paste & Live Check any Code, Link, or API Endpoint */}
                <div className="mb-2.5 rounded-2xl bg-slate-50 dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.08] p-2.5 space-y-2 shrink-0">
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Live Checker · Paste promo code, X/Telegram/Discord link, or API URL
                  </div>
                  <div className="flex flex-col sm:flex-row gap-1.5">
                    <input
                      type="text"
                      value={pastePromoInput}
                      onChange={(e) => setPastePromoInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleCheckPastedPromo();
                        }
                      }}
                      placeholder="Code (e.g. WELCOME20) or https://t.me/... / https://api..."
                      className="flex-1 rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent-border)]"
                    />
                    <div className="sm:w-36 flex items-center rounded-xl bg-white dark:bg-[#13181E] border border-slate-200/85 dark:border-white/[0.08] px-2.5">
                      <input
                        type={showCustomKeys ? 'text' : 'password'}
                        value={pastePromoKey}
                        onChange={(e) => setPastePromoKey(e.target.value)}
                        placeholder="Optional API key"
                        className="w-full py-2 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none select-text"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCustomKeys((v) => !v)}
                        aria-label={showCustomKeys ? 'Hide key' : 'Show key'}
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-white pl-1 shrink-0"
                      >
                        {showCustomKeys ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCheckPastedPromo()}
                      disabled={!pastePromoInput.trim() || isCheckingPasted}
                      className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-xs font-semibold text-[var(--accent-on-solid)] flex items-center justify-center gap-1.5 shrink-0"
                    >
                      {isCheckingPasted ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Activity className="w-3.5 h-3.5" />
                      )}
                      <span>Live Check</span>
                    </button>
                  </div>

                  {pastedCheckResult && (
                    <div
                      className={`rounded-xl px-2.5 py-2 text-[11px] border space-y-1.5 ${
                        pastedCheckResult.verdict === 'live'
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                          : pastedCheckResult.verdict === 'needs-key'
                          ? 'bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/30 text-sky-700 dark:text-sky-300'
                          : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      <div>{pastedCheckResult.summary}</div>
                      {pastedCheckResult.foundCodes.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {pastedCheckResult.foundCodes.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => handleCopyUrl(c)}
                              className="px-2 py-0.5 rounded-md bg-white dark:bg-black/30 border border-slate-200 dark:border-white/15 font-mono text-[10px] text-slate-900 dark:text-white flex items-center gap-1"
                            >
                              <span>{c}</span>
                              <Copy className="w-2.5 h-2.5" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Discovered Promo & Voucher Results */}
                <div className="flex-1 min-h-[200px] overflow-y-auto space-y-2.5 pr-0.5">
                  {isPromoSearching ? (
                    <div className="py-12 flex flex-col items-center justify-center text-xs text-slate-500 dark:text-slate-400 gap-2 text-center px-4">
                      <Loader2 className="w-5 h-5 text-[var(--accent-text)] animate-spin" />
                      <span>
                        Scouring X, Telegram, Discord, Reddit &amp; GitHub across languages and checking live status...
                      </span>
                    </div>
                  ) : promoResults.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      Tap Scour or pick a source/language above to hunt fresh API promo &amp; voucher codes.
                    </div>
                  ) : (
                    promoResults.map((item) => {
                      const liveCheck = promoChecks[item.id];
                      const effectiveStatus = liveCheck
                        ? liveCheck.verdict
                        : item.freshnessStatus === 'active'
                        ? 'live'
                        : item.freshnessStatus === 'expired'
                        ? 'expired'
                        : 'unchecked';

                      const badgeClass =
                        effectiveStatus === 'live'
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                          : effectiveStatus === 'needs-key'
                          ? 'bg-sky-50 dark:bg-sky-500/15 border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300'
                          : effectiveStatus === 'expired'
                          ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/35 text-amber-700 dark:text-amber-300';

                      const badgeLabel =
                        effectiveStatus === 'live'
                          ? 'LIVE / ACTIVE'
                          : effectiveStatus === 'needs-key'
                          ? 'ONLINE · CHECK CODE'
                          : effectiveStatus === 'expired'
                          ? 'EXPIRED / DOWN'
                          : 'UNCHECKED';

                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl bg-slate-50 dark:bg-[#1A2129] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold tracking-wide ${badgeClass}`}
                                >
                                  {badgeLabel}
                                </span>
                                {item.trustLevel && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${
                                      item.trustLevel === 'verified-official'
                                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                                        : item.trustLevel === 'trusted-community'
                                        ? 'bg-sky-50 dark:bg-sky-500/15 border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300'
                                        : 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/35 text-amber-700 dark:text-amber-300'
                                    }`}
                                  >
                                    <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                                    <span>
                                      {item.trustLevel === 'verified-official'
                                        ? 'Verified Official'
                                        : item.trustLevel === 'trusted-community'
                                        ? 'Trusted Community'
                                        : 'Verify Carefully'}
                                    </span>
                                  </span>
                                )}
                                <span className="px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/[0.07] text-[10px] font-mono text-slate-700 dark:text-slate-300">
                                  {item.platform}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/[0.07] text-[10px] font-mono text-slate-700 dark:text-slate-300">
                                  {item.language}
                                </span>
                                {item.postedHint && (
                                  <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                                    {item.postedHint}
                                  </span>
                                )}
                              </div>

                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs sm:text-sm font-semibold text-[var(--accent-text)] hover:underline flex items-center gap-1.5"
                              >
                                <span className="truncate">{item.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {item.source}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleLiveCheckItem(item)}
                              disabled={checkingPromoId === item.id}
                              className="min-h-[32px] px-2.5 rounded-xl bg-white dark:bg-[#0B0E11] hover:bg-slate-100 dark:hover:bg-white/[0.08] border border-slate-200/85 dark:border-white/[0.08] text-[11px] font-medium text-[var(--accent-text)] flex items-center gap-1 shrink-0 disabled:opacity-50"
                            >
                              {checkingPromoId === item.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Activity className="w-3 h-3" />
                              )}
                              <span>Live Check</span>
                            </button>
                          </div>

                          {item.snippet && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed">
                              {item.snippet}
                            </p>
                          )}

                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {liveCheck ? liveCheck.summary : item.statusReason}
                            {item.trustNote ? ` · ${item.trustNote}` : ''}
                          </div>

                          {item.promoCodes.length > 0 && (
                            <div className="space-y-1 pt-0.5">
                              <div className="text-[10px] font-medium text-[var(--accent-text)] uppercase tracking-wider">
                                Spotted Promo / Voucher Codes
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {item.promoCodes.map((code) => (
                                  <button
                                    key={code}
                                    type="button"
                                    onClick={() => handleCopyUrl(code)}
                                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0B0E11] hover:bg-slate-100 dark:hover:bg-white/[0.08] border border-[var(--accent-border)] text-xs font-mono text-[var(--accent-text)] flex items-center gap-1.5"
                                  >
                                    <span>{code}</span>
                                    {copiedUrl === code ? (
                                      <Check className="w-3 h-3 text-[var(--accent-text)]" />
                                    ) : (
                                      <Copy className="w-3 h-3 text-slate-400" />
                                    )}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {item.detectedBaseUrls.length > 0 && (
                            <div className="space-y-1 pt-0.5">
                              <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                Detected API Base URLs
                              </div>
                              {item.detectedBaseUrls.map((baseUrl) => (
                                <div
                                  key={baseUrl}
                                  className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#0B0E11] border border-slate-200/85 dark:border-white/[0.06] px-2.5 py-1.5"
                                >
                                  <span className="text-[11px] font-mono text-slate-700 dark:text-slate-200 truncate">
                                    {baseUrl}
                                  </span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => void handleTestUrl(baseUrl)}
                                      disabled={testingUrl === baseUrl}
                                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-[10px] text-[var(--accent-text)] hover:opacity-80 flex items-center gap-1 disabled:opacity-50"
                                    >
                                      {testingUrl === baseUrl ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Activity className="w-3 h-3" />
                                      )}
                                      <span>Test</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onPickProvider({
                                          name: guessNameFromUrl(baseUrl),
                                          baseUrl,
                                          apiFormat: baseUrl.includes('generativelanguage.googleapis.com')
                                            ? 'gemini-native'
                                            : 'openai',
                                          defaultModel: 'gpt-4.1',
                                        });
                                        onClose();
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-[10px] font-semibold text-[var(--accent-on-solid)]"
                                    >
                                      Use
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {item.redeemUrls.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {item.redeemUrls.slice(0, 3).map((rUrl) => (
                                <a
                                  key={rUrl}
                                  href={rUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-white/[0.05] hover:bg-slate-100 dark:hover:bg-white/[0.1] border border-slate-200/85 dark:border-white/[0.08] text-[10px] font-mono text-sky-600 dark:text-sky-300 flex items-center gap-1 max-w-full truncate"
                                >
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{rUrl}</span>
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
