import {
  AppSettings,
  ChatMessage,
  JanitorBotDepth,
  JanitorBotDraft,
  JanitorBotMode,
  JanitorFieldKey,
  JanitorIdeaCard,
  JanitorPov,
  JanitorReviewCategory,
  JanitorReviewFinding,
  JanitorReviewReport,
  JanitorReviewSeverity,
  MessageAttachment,
} from '../types/chat';
import { performWebSearch, sendChatRequest } from './aiClient';

export const RP_SCENARIO_FORMAT_TEMPLATE = `Format your responses:
- Use "" for all spoken dialogue and verbal communication.
- Use *...* for all actions, narration, scene descriptions, character movements, expressions, and environmental details. Every non-dialogue paragraph should be enclosed in *.
- Use \`...\` for internal thoughts, private reflections, or unspoken monologue.
- Never mix dialogue and narration in the same formatting. Keep dialogue in "" and surrounding actions in *.`;

export const JANITOR_CONCEPT_TAGS: Array<{ label: string; group: 'source' | 'tone' | 'genre' }> = [
  { label: 'Original Content', group: 'source' },
  { label: 'Anime / Fandom', group: 'source' },
  { label: 'History', group: 'source' },
  { label: 'Fantasy', group: 'source' },
  { label: 'Sci-Fi', group: 'source' },
  { label: 'Modern AU', group: 'source' },
  { label: '18+ / Lewd', group: 'tone' },
  { label: 'NTR (Netorare)', group: 'tone' },
  { label: 'Netori', group: 'tone' },
  { label: 'Betrayal', group: 'tone' },
  { label: 'Unforgiving', group: 'tone' },
  { label: 'Brutal World', group: 'tone' },
  { label: 'Angst', group: 'tone' },
  { label: 'Dark Romance', group: 'tone' },
  { label: 'Romance', group: 'genre' },
  { label: 'Fluff', group: 'genre' },
  { label: 'Slice of Life', group: 'genre' },
  { label: 'Comedy', group: 'genre' },
  { label: 'Mystery', group: 'genre' },
  { label: 'Horror', group: 'genre' },
  { label: 'Game', group: 'genre' },
];

export const JANITOR_AGE_SAFEGUARD_RULE = `MANDATORY 18+ / 19+ AGE SAFEGUARD (NON-NEGOTIABLE):
- ZERO underage, minor, or child characters are permitted anywhere in the bot (never under 18, no children, no toddlers, no middle/high school minors).
- ALL characters—including {{user}} and any canonically younger anime, game, or historical characters—MUST be explicitly consenting adults aged 19+ (e.g., 19, 20, 21, 22, 24+ in university, workplace, or adult settings).
- Explicitly state ages (19+) in Character Directory headers and include an explicit AU/Adult note confirming all characters and {{user}} are 19+ adults.
- Even in dark, brutal, horror, betrayal, NTR, netori, or 18+ lewd stories, every single character must remain strictly 19+ adult with zero child/minor elements.`;

export interface SafeguardCheckResult {
  safe: boolean;
  warnings: string[];
  matches: string[];
}

export function scanBotUnderageSafeguard(draft: Pick<
  JanitorBotDraft,
  'title' | 'bio' | 'personality' | 'scenario' | 'initialMessage'
>): SafeguardCheckResult {
  const combined = [
    draft.title,
    draft.bio,
    draft.personality,
    draft.scenario,
    draft.initialMessage,
  ]
    .filter(Boolean)
    .join('\n');

  if (!combined.trim()) {
    return { safe: true, warnings: [], matches: [] };
  }

  // Strip explicit safeguard / disclaimer / negation / backstory-aged-up phrases
  const sanitized = combined
    .replace(
      /\b(?:no|zero|not|never|avoid|without|non[-\s]?|free\s+of|strictly\s+no)\s+(?:any\s+)?(?:middle\s*\/?\s*high\s+school(?:ers?)?|high[-\s]+school(?:ers?)?|minors?|children|child|kids?|underage|toddlers?|infants?|loli|shota)\b/gi,
      ''
    )
    .replace(
      /\b(?:aged\s+up\s+(?:from|out\s+of)|graduated(?:\s+from)?|post[-\s]+|former(?:ly)?|ex[-\s]+|used\s+to\s+be(?:\s+in)?)\s+(?:high[-\s]+school(?:ers?)?|middle\s+school|teenagers?|teens?|minors?)\b/gi,
      ''
    )
    .replace(
      /\b(?:high\s+school|middle\s+school|teen)\s+(?:grad(?:uate)?s?|alumni|reunion)\b/gi,
      ''
    );

  // Detect whether the bot explicitly establishes 19+ / adult / college framing
  const hasExplicitAdultFraming =
    /\b(?:19\+|19\s*plus|20\+|20\s*plus|21\+|22\+|aged\s+(?:up\s+)?to\s+(?:19|2\d)|de[-\s]?aged\s+(?:up\s+)?to\s+(?:19|2\d)|aged[-\s]?up|all\s+characters\s+(?:are|is)\s+(?:1[89]|2\d)|consenting\s+adults?|college\s+au|university\s+au|adult\s+au|university\s+students?|college\s+students?)\b/i.test(
      combined
    );

  const warnings: string[] = [];
  const matches: string[] = [];

  const hardChecks: Array<{ re: RegExp; label: string }> = [
    { re: /\b(?:loli|shota|preteen|pre-teen)\b/gi, label: 'Explicit underage term detected' },
    {
      re: /\b(?:underage)\b/gi,
      label: 'Underage wording detected',
    },
    {
      re: /\b(?:toddler|infant|elementary\s+school(?:er)?|middle\s+school(?:er)?)\b/gi,
      label: 'Child or middle/elementary school minor detected',
    },
    {
      re: /\b(?:child|children|kid|kids|schoolgirl|schoolboy)\b(?!\s*(?:hood|like|ish))/gi,
      label: 'Child / school-minor wording detected',
    },
    {
      re: /\b(?:1[0-7])\s*(?:years?\s*old|y\/o|yo)\b/gi,
      label: 'Age under 18 ("years old" / "yo") detected',
    },
    {
      re: /(?:—\s*|\b(?:age|aged)\s*[:—-]?\s*)(?:1[0-7])\b(?!\s*\+|\s*(?:years?\s*ago|am|pm|%|px|days|hours|minutes|months|st|nd|rd|th))/gi,
      label: 'Explicit character age under 18 detected',
    },
  ];

  // Only flag "high school" when NOT accompanied by explicit 19+ / aged-up / university framing
  if (!hasExplicitAdultFraming) {
    hardChecks.push({
      re: /\bhigh[-\s]+school(?:er)?\b/gi,
      label: 'High-school setting without explicit 19+ / aged-up note',
    });
  }

  for (const c of hardChecks) {
    const found = sanitized.match(c.re);
    if (found && found.length > 0) {
      warnings.push(c.label);
      for (const f of found.slice(0, 3)) {
        matches.push(f.trim());
      }
    }
  }

  return {
    safe: warnings.length === 0,
    warnings: Array.from(new Set(warnings)),
    matches: Array.from(new Set(matches)).slice(0, 5),
  };
}

export interface ParsedJanitorSections {
  title?: string;
  chatName?: string;
  bio?: string;
  personality?: string;
  scenario?: string;
  initialMessage?: string;
}

const SECTION_TAGS: Array<{ tag: string; key: keyof ParsedJanitorSections }> = [
  { tag: '<<<TITLE>>>', key: 'title' },
  { tag: '<<<CHAT_NAME>>>', key: 'chatName' },
  { tag: '<<<BIO>>>', key: 'bio' },
  { tag: '<<<PERSONALITY>>>', key: 'personality' },
  { tag: '<<<SCENARIO>>>', key: 'scenario' },
  { tag: '<<<INITIAL_MESSAGE>>>', key: 'initialMessage' },
];

export function parseJanitorStreamSections(rawText: string): ParsedJanitorSections {
  const cleaned = rawText.replace(/\r\n/g, '\n');
  const found: Array<{ index: number; tagLen: number; key: keyof ParsedJanitorSections }> = [];

  for (const item of SECTION_TAGS) {
    const idx = cleaned.indexOf(item.tag);
    if (idx !== -1) {
      found.push({ index: idx, tagLen: item.tag.length, key: item.key });
    }
  }

  if (found.length === 0) {
    const fallbackMap: Array<{ re: RegExp; key: keyof ParsedJanitorSections }> = [
      { re: /^(?:#+\s*)?(?:\*\*)?Title\s*:\s*(?:\*\*)?(.*)$/im, key: 'title' },
      { re: /^(?:#+\s*)?(?:\*\*)?Chat\s*Name\s*:\s*(?:\*\*)?(.*)$/im, key: 'chatName' },
    ];
    const out: ParsedJanitorSections = {};
    for (const f of fallbackMap) {
      const m = cleaned.match(f.re);
      if (m?.[1]?.trim()) out[f.key] = m[1].trim();
    }
    return out;
  }

  found.sort((a, b) => a.index - b.index);
  const result: ParsedJanitorSections = {};

  for (let i = 0; i < found.length; i++) {
    const curr = found[i];
    const start = curr.index + curr.tagLen;
    const end = i + 1 < found.length ? found[i + 1].index : cleaned.length;
    let slice = cleaned.slice(start, end);
    slice = slice.replace(/<<<\/?[A-Z_]+>>>/g, '').trim();
    if (curr.key === 'title' || curr.key === 'chatName') {
      slice = slice.split('\n')[0].replace(/^["'`*]+|["'`*]+$/g, '').trim();
    }
    result[curr.key] = slice;
  }

  return result;
}

function formatConceptGuidance(concepts: string[], pov: JanitorPov): string {
  const povLine =
    pov === 'male'
      ? 'POV Requirement: Male POV ({{user}} is addressed/framed naturally for a male roleplayer perspective, while still leaving appearance/personality open unless needed).'
      : pov === 'female'
      ? 'POV Requirement: Female POV ({{user}} is addressed/framed naturally for a female roleplayer perspective, while still leaving appearance/personality open unless needed).'
      : 'POV Requirement: Any POV (keep {{user}}\'s gender, pronouns, appearance, and personality open and flexible).';

  const tagsLine =
    concepts.length > 0
      ? `Selected Themes / Concepts: ${concepts.join(', ')}. Weave ALL selected themes authentically into the premise, dynamics, conflict, and opening scene (if NTR/Netorare, Netori, Betrayal, Unforgiving, Brutal World, or 18+ Lewd is selected, commit to intense mature dramatic/adult tension while staying 100% 19+ consenting adults).`
      : 'Themes: Match the user prompt tone naturally.';

  return `${povLine}\n${tagsLine}`;
}

function buildJanitorArchitectSystemPrompt(
  mode: JanitorBotMode,
  depth: JanitorBotDepth,
  concepts: string[],
  pov: JanitorPov
): string {
  const isMulti = mode === 'multi-narrator';
  const depthGuide =
    depth === 'rich'
      ? 'Write with rich, atmospheric character directories and vivid dynamics—BUT keep the Initial Message as ONE single continuous scene (~260–420 words max), zero time-skips or scene jumping.'
      : 'Write with tight, punchy pacing, clear concise character entries, and ONE short continuous opening scene (~200–320 words max).';

  return `You are an expert JanitorAI character & RPG scenario architect.
Your job is to transform the user's idea into a complete, copy-paste-ready JanitorAI bot card following their exact structural blueprint.

${JANITOR_AGE_SAFEGUARD_RULE}

${formatConceptGuidance(concepts, pov)}

CRITICAL STYLE & STRUCTURE RULES:
1. Mode: ${
    isMulti
      ? 'Multi-character RPG / Ensemble AU. Chat Name MUST be "Narrator" (unless the user explicitly asks for another narrator name).'
      : 'Single-character focused bot. Chat Name MUST be that main character\'s name.'
  }
2. Depth: ${depthGuide}
3. NEVER write dialogue, actions, appearance, personality, or thoughts for {{user}} (the roleplayer). Keep {{user}}'s choices, appearance, and personality open-ended.
4. BIO style:
   - Start with an evocative uppercase title hook line matching the bot's title.
   - Hook the reader in crisp, atmospheric 2nd-person ("You...") prose explaining their role, the setting, key characters/tensions they will deal with, and finish with an intriguing open-ended invitation leaving {{user}}'s identity/choices free.
5. PERSONALITY FIELD style:
   - ${
     isMulti
       ? 'Start with a clean header & setting/19+ adult age line, followed by grouped Character Directory entries (each formatted with: Name / Alias — Age (19+), "• Appearance: ...", "• Personality: ...").'
       : 'Provide a rich, structured adult (19+) character profile (Name — Age (19+), "• Appearance: ...", "• Personality: ...", background, quirks, speech style, likes/dislikes).'
   }
   - Include ` + '`---`' + ` dividers between sections:
     * IMPORTANT AU / ADULT NOTES (explicitly confirming all characters and {{user}} are 19+ adults, boundaries, and reminder that characters have independent lives and never control {{user}})
     * THE PREMISE (clear narrative setup, stakes, and why {{user}} interacts with the cast)
     * POTENTIAL DYNAMICS (specific reactions and friction/chemistry from key characters toward {{user}})
     * THE INTERESTING CONFLICT (bulleted organic conflicts, slow-burn tension, betrayal/rivalries/secrets matching the selected tags)
     * CENTRAL THEME (short, memorable closing thesis)
6. SCENARIO style:
   - Always include this exact formatting instruction block verbatim:
${RP_SCENARIO_FORMAT_TEMPLATE}
   - You may optionally add 1-2 short sentences below it summarizing the immediate starting situation/location.
7. INITIAL MESSAGE style (STRICT SINGLE-SCENE PACING — NO SCENE JUMPING):
   - Keep it to ONE continuous real-time scene in ONE location (~220–420 words max). NEVER use ⸻ scene breaks, NEVER jump from morning to afternoon to night, and NEVER teleport between rooms.
   - Start Line 1 with ONE concise location + timestamp header in italics, like:
     *U.A. University — Hero Course, Class 1-A. Monday, 8:30 AM.*
   - Write crisp, punchy alternating beats separated by blank lines:
     *Short 1–3 sentence action/atmosphere beat.*

     "Direct spoken dialogue on its own line."

     *Short reaction or movement beat.*
   - STRICT FORMATTING:
     * Spoken dialogue ONLY in "double quotes".
     * Every narration/action/expression/environment beat MUST be enclosed in *asterisks*.
     * Unspoken thoughts/internal monologue (sparingly) in \`backticks\`.
     * NEVER mix spoken dialogue and narration inside the same *...* or "..." span.
   - End on a crisp hand-off / entrance cue right before {{user}} acts or speaks, leaving {{user}}'s words and actions completely open.

OUTPUT FORMAT (STRICT — NO EXTRA PREAMBLE OR CODE FENCES OUTSIDE TAGS):
Output ONLY these six exact markers in order, followed immediately by the raw copy-paste content for each section:
<<<TITLE>>>
<<<CHAT_NAME>>>
<<<BIO>>>
<<<PERSONALITY>>>
<<<SCENARIO>>>
<<<INITIAL_MESSAGE>>>`;
}

async function maybeFetchLoreAttachment(
  idea: string,
  useWebLore: boolean
): Promise<MessageAttachment[]> {
  if (!useWebLore || !idea.trim()) return [];
  try {
    const query = `${idea.trim().slice(0, 140)} characters lore personalities`;
    const results = await performWebSearch(query);
    if (results.length === 0) return [];
    return [
      {
        id: `att-lore-${Date.now()}`,
        kind: 'websearch',
        name: `Lore Search: ${idea.slice(0, 50)}`,
        searchResults: results.slice(0, 5),
      },
    ];
  } catch {
    return [];
  }
}

export function parseIdeaCardsFromText(rawText: string, fallbackTags: string[]): JanitorIdeaCard[] {
  const blocks = rawText
    .replace(/\r\n/g, '\n')
    .split(/<<<IDEA>>>/i)
    .map((b) => b.trim())
    .filter(Boolean);

  const cards: JanitorIdeaCard[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const titleMatch = block.match(/TITLE:\s*(.+)/i);
    const taglineMatch = block.match(/TAGLINE:\s*(.+)/i);
    const pitchMatch = block.match(/PITCH:\s*([\s\S]*?)(?=\nTAGS:|$)/i);
    const tagsMatch = block.match(/TAGS:\s*(.+)/i);

    const title = (titleMatch?.[1] || `Concept ${i + 1}`).replace(/^["'*]+|["'*]+$/g, '').trim();
    const tagline = (taglineMatch?.[1] || '').trim();
    const pitch = (pitchMatch?.[1] || block).trim();
    const tags = tagsMatch?.[1]
      ? tagsMatch[1]
          .split(/[,|·]/)
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 6)
      : fallbackTags.slice(0, 6);

    if (pitch) {
      cards.push({
        id: `idea-${Date.now()}-${i}`,
        title,
        tagline,
        pitch,
        tags,
      });
    }
  }
  return cards;
}

export async function generateBotIdeas(params: {
  seedIdea: string;
  concepts: string[];
  pov: JanitorPov;
  mode: JanitorBotMode;
  useWebLore: boolean;
  settings: AppSettings;
  signal?: AbortSignal;
}): Promise<JanitorIdeaCard[]> {
  const loreAtts =
    params.useWebLore && params.seedIdea.trim()
      ? await maybeFetchLoreAttachment(params.seedIdea, true)
      : [];

  const systemPrompt = `You are a creative JanitorAI bot concept generator.
Generate 4 distinct, compelling, high-hook JanitorAI bot concepts tailored to the user's selected themes, POV, and optional seed topic.

${JANITOR_AGE_SAFEGUARD_RULE}

${formatConceptGuidance(params.concepts, params.pov)}

Bot Mode: ${
    params.mode === 'multi-narrator'
      ? 'Multi-character RPG / Ensemble (Narrator)'
      : 'Single-character focused bot'
  }

OUTPUT FORMAT (STRICT — output 4 blocks starting with <<<IDEA>>>, no intro/outro):
<<<IDEA>>>
TITLE: <Catchy Bot Title>
TAGLINE: <1-sentence hook summarizing the stakes/dynamic>
PITCH: <3-5 sentences describing the 19+ adult setting, key characters/ages (19+), {{user}}'s role, emotional/dramatic/adult conflict, and why it's addicting to roleplay>
TAGS: <comma-separated tags>`;

  const userMsg: ChatMessage = {
    id: `jideas-${Date.now()}`,
    role: 'user',
    content: params.seedIdea.trim()
      ? `Generate 4 bot concepts around this seed: "${params.seedIdea.trim()}". Combine it with my selected concepts (${params.concepts.join(', ') || 'any'}) and ${params.pov.toUpperCase()} POV. Remember: strictly 19+ adults only.`
      : `Generate 4 original or fandom-inspired bot concepts purely matching my selected concepts: ${params.concepts.join(', ') || 'Dramatic RPG / Dark Romance / Mystery'} with ${params.pov.toUpperCase()} POV. Remember: strictly 19+ adults only.`,
    attachments: loreAtts.length > 0 ? loreAtts : undefined,
    timestamp: Date.now(),
  };

  const res = await sendChatRequest(
    [userMsg],
    { ...params.settings, systemPrompt, globalMemory: '' },
    { signal: params.signal, onUpdate: () => {} }
  );

  return parseIdeaCardsFromText(res.content, params.concepts);
}

export async function generateFullJanitorBot(params: {
  idea: string;
  mode: JanitorBotMode;
  depth: JanitorBotDepth;
  pov: JanitorPov;
  concepts: string[];
  useWebLore: boolean;
  settings: AppSettings;
  signal?: AbortSignal;
  onStreamSections: (sections: ParsedJanitorSections) => void;
}): Promise<ParsedJanitorSections> {
  const loreAtts = await maybeFetchLoreAttachment(params.idea, params.useWebLore);
  const makerSettings: AppSettings = {
    ...params.settings,
    systemPrompt: buildJanitorArchitectSystemPrompt(
      params.mode,
      params.depth,
      params.concepts,
      params.pov
    ),
    globalMemory: '',
  };

  const userPrompt = [
    `Build a complete, 18+/19+ adult-only JanitorAI bot based on this concept/idea:`,
    params.idea.trim() || `Concepts: ${params.concepts.join(', ')} (${params.pov} POV)`,
    '',
    `Mode: ${params.mode === 'multi-narrator' ? 'Multi-character RPG (Narrator)' : 'Single-character bot'}`,
    `Detail level: ${params.depth === 'rich' ? 'Rich & Detailed' : 'Balanced'}`,
    `Remember: Output all 6 markers (<<<TITLE>>>, <<<CHAT_NAME>>>, <<<BIO>>>, <<<PERSONALITY>>>, <<<SCENARIO>>>, <<<INITIAL_MESSAGE>>>). Every character MUST be explicitly 19+ with zero minors/children.`,
  ].join('\n');

  const msg: ChatMessage = {
    id: `jmaker-req-${Date.now()}`,
    role: 'user',
    content: userPrompt,
    attachments: loreAtts.length > 0 ? loreAtts : undefined,
    timestamp: Date.now(),
  };

  const finalRes = await sendChatRequest([msg], makerSettings, {
    signal: params.signal,
    onUpdate: (partial) => {
      if (partial.content) {
        params.onStreamSections(parseJanitorStreamSections(partial.content));
      }
    },
  });

  const parsed = parseJanitorStreamSections(finalRes.content);
  params.onStreamSections(parsed);
  return parsed;
}

export async function generateSingleJanitorField(params: {
  field: JanitorFieldKey;
  action: 'generate' | 'expand' | 'polish';
  draft: JanitorBotDraft;
  useWebLore: boolean;
  settings: AppSettings;
  signal?: AbortSignal;
  onStreamText: (text: string) => void;
}): Promise<string> {
  const fieldLabels: Record<JanitorFieldKey, string> = {
    title: 'Title',
    chatName: 'Chat Name',
    bio: 'Bio',
    personality: 'Personality Field',
    scenario: 'Scenario',
    initialMessage: 'Initial Message',
  };

  const loreAtts =
    params.action === 'generate'
      ? await maybeFetchLoreAttachment(params.draft.idea || params.draft.title, params.useWebLore)
      : [];

  const fieldSpecificRules: Record<JanitorFieldKey, string> = {
    title: 'Output ONLY a concise, evocative bot title on one line.',
    chatName:
      params.draft.mode === 'multi-narrator'
        ? 'Output ONLY the Chat Name (typically "Narrator" for multi-character RPG bots).'
        : 'Output ONLY the single character Chat Name.',
    bio: 'Write ONLY the Bio section: uppercase hook title, atmospheric 2nd-person ("You...") hook, setting & cast tease (all 19+ adults), and an explicit open-ended closing leaving {{user}}\'s personality/appearance/history up to them. Do not include labels like "Bio:".',
    personality:
      'Write ONLY the Personality Field section: Character Directory (or full character sheet with explicit 19+ adult ages), --- dividers, IMPORTANT AU / ADULT NOTES (confirming all characters 19+), THE PREMISE, POTENTIAL DYNAMICS, THE INTERESTING CONFLICT, and CENTRAL THEME. Do not include labels like "Personality:".',
    scenario: `Write ONLY the Scenario section. Include these exact formatting rules verbatim:\n${RP_SCENARIO_FORMAT_TEMPLATE}\nOptionally add 1-2 brief scene-context sentences below them. Do not include labels like "Scenario:".`,
    initialMessage:
      'Write ONLY the Initial Message section as ONE continuous single scene (~220–420 words max) — NO scene jumping, NO time-skips, NO ⸻ dividers. Line 1 MUST be a single italicized header (*Location — Sub-location. Day, Time.*). Alternate short 1–3 sentence *italicized action beats* and standalone "quoted dialogue" lines separated by blank lines. Internal thoughts sparingly in `backticks`. Never mix dialogue and narration in the same span. End cleanly on an entrance/cue right before {{user}} acts or speaks. Never speak or act for {{user}}. Do not include labels like "Initial Message:".',
  };

  const systemPrompt = `You are an expert JanitorAI bot writer.
You are updating ONLY the "${fieldLabels[params.field]}" field of a JanitorAI bot card.
Output ONLY the final raw text for that single field — no preamble, no explanations, no outer markdown code blocks, and no section title prefix.

${JANITOR_AGE_SAFEGUARD_RULE}

${formatConceptGuidance(params.draft.concepts || [], params.draft.pov || 'any')}

Rule for this field:
${fieldSpecificRules[params.field]}`;

  const actionInstruction =
    params.action === 'expand'
      ? `Expand and enrich the existing ${fieldLabels[params.field]} with deeper sensory detail, stronger character voices, and better pacing while keeping all core ideas intact and keeping all characters 19+ adult.`
      : params.action === 'polish'
      ? `Polish and fix formatting of the existing ${fieldLabels[params.field]} (tighten prose, enforce *...* narration / "..." dialogue / \`...\` thoughts rules where applicable, ensure all characters are 19+, and remove any godmodding for {{user}}).`
      : `Write a fresh ${fieldLabels[params.field]} that fits seamlessly with the bot idea, selected themes, and existing fields below.`;

  const currentVal = params.draft[params.field].trim();
  const contextLines = [
    `Bot Idea: ${params.draft.idea.trim() || '(derived from existing fields)'}`,
    `Mode: ${params.draft.mode === 'multi-narrator' ? 'Multi-character RPG (Narrator)' : 'Single-character bot'}`,
    params.draft.title.trim() ? `Title: ${params.draft.title.trim()}` : '',
    params.draft.chatName.trim() ? `Chat Name: ${params.draft.chatName.trim()}` : '',
    params.field !== 'bio' && params.draft.bio.trim()
      ? `Bio:\n${params.draft.bio.trim().slice(0, 2800)}`
      : '',
    params.field !== 'personality' && params.draft.personality.trim()
      ? `Personality Field:\n${params.draft.personality.trim().slice(0, 6000)}`
      : '',
    params.field !== 'scenario' && params.draft.scenario.trim()
      ? `Scenario:\n${params.draft.scenario.trim().slice(0, 1200)}`
      : '',
    currentVal ? `Current ${fieldLabels[params.field]}:\n${currentVal}` : '',
    '',
    `Task: ${actionInstruction}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const makerSettings: AppSettings = {
    ...params.settings,
    systemPrompt,
    globalMemory: '',
  };

  const msg: ChatMessage = {
    id: `jmaker-field-${Date.now()}`,
    role: 'user',
    content: contextLines,
    attachments: loreAtts.length > 0 ? loreAtts : undefined,
    timestamp: Date.now(),
  };

  const res = await sendChatRequest([msg], makerSettings, {
    signal: params.signal,
    onUpdate: (partial) => {
      if (partial.content) {
        params.onStreamText(partial.content.trimStart());
      }
    },
  });

  const finalCleaned = res.content.trim();
  params.onStreamText(finalCleaned);
  return finalCleaned;
}

export async function generateAlternateInitialMessage(params: {
  draft: JanitorBotDraft;
  scenarioAngle: string;
  settings: AppSettings;
  signal?: AbortSignal;
  onStreamText: (text: string) => void;
}): Promise<string> {
  const existingSummaries = params.draft.greetings
    .filter((g) => g.content.trim())
    .map((g) => `- ${g.label}${g.angle ? ` (${g.angle})` : ''}: ${g.content.trim().slice(0, 260)}...`)
    .join('\n');

  const systemPrompt = `You are an expert JanitorAI bot writer creating an ALTERNATE Initial Message (greeting scenario) for an existing bot card.
Stay 100% faithful to the bot's Title, Bio, Personality Directory, Scenario, POV, and themes — but set up a FRESH, distinct opening situation/scene so the roleplayer can replay the same bot in a new way.

${JANITOR_AGE_SAFEGUARD_RULE}

${formatConceptGuidance(params.draft.concepts || [], params.draft.pov || 'any')}

STRICT INITIAL MESSAGE FORMAT (ONE CONTINUOUS SCENE — NO SCENE JUMPING):
- Output ONLY the raw Initial Message text (no preamble, no labels).
- Keep it tight and punchy (~220–420 words max) in ONE continuous moment and ONE location. NEVER use ⸻ breaks, time-skips, or teleport between scenes.
- Line 1: ONE italicized header like *Location — Sub-location. Day, Time.*
- Alternate short 1–3 sentence *italicized action beats* and standalone "double-quoted dialogue" lines separated by blank lines.
- Internal thoughts sparingly in \`backticks\`.
- NEVER mix spoken dialogue and narration in the same span.
- Stop cleanly on a cue/entrance right before {{user}} enters or speaks. NEVER speak, act, or decide thoughts for {{user}}.`;

  const userPrompt = [
    `Title: ${params.draft.title || 'Untitled Bot'}`,
    `Chat Name: ${params.draft.chatName || 'Narrator'}`,
    params.draft.idea ? `Core Idea: ${params.draft.idea}` : '',
    params.draft.bio ? `Bio:\n${params.draft.bio.slice(0, 2200)}` : '',
    params.draft.personality ? `Personality Field:\n${params.draft.personality.slice(0, 6500)}` : '',
    params.draft.scenario ? `Scenario:\n${params.draft.scenario.slice(0, 1200)}` : '',
    existingSummaries ? `Existing Openings (DO NOT repeat these exact scenes):\n${existingSummaries}` : '',
    params.scenarioAngle.trim()
      ? `Requested New Scenario Angle / Twist: ${params.scenarioAngle.trim()}`
      : `Task: Invent a fresh, gripping alternate opening scenario that naturally showcases the cast, stakes, and themes of this bot.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const msg: ChatMessage = {
    id: `jmaker-alt-${Date.now()}`,
    role: 'user',
    content: userPrompt,
    timestamp: Date.now(),
  };

  const res = await sendChatRequest(
    [msg],
    { ...params.settings, systemPrompt, globalMemory: '' },
    {
      signal: params.signal,
      onUpdate: (partial) => {
        if (partial.content) {
          params.onStreamText(partial.content.trimStart());
        }
      },
    }
  );

  const cleaned = res.content.trim();
  params.onStreamText(cleaned);
  return cleaned;
}

export async function reviseJanitorBot(params: {
  instruction: string;
  draft: JanitorBotDraft;
  settings: AppSettings;
  signal?: AbortSignal;
  onStreamSections: (sections: ParsedJanitorSections) => void;
}): Promise<ParsedJanitorSections> {
  const makerSettings: AppSettings = {
    ...params.settings,
    systemPrompt: `${buildJanitorArchitectSystemPrompt(
      params.draft.mode,
      params.draft.depth,
      params.draft.concepts || [],
      params.draft.pov || 'any'
    )}

REVISION TASK:
The user wants specific changes applied to their existing JanitorAI bot card.
Preserve everything that doesn't conflict with their revision request, enforce the 19+ adult-only safeguard across every character, apply their edits cleanly, and output ALL 6 sections with the exact <<<TAG>>> markers.`,
    globalMemory: '',
  };

  const prompt = [
    `REVISION INSTRUCTION:`,
    params.instruction.trim(),
    '',
    `CURRENT BOT CARD:`,
    `Idea: ${params.draft.idea}`,
    `Title: ${params.draft.title}`,
    `Chat Name: ${params.draft.chatName}`,
    `Bio:\n${params.draft.bio}`,
    `Personality Field:\n${params.draft.personality}`,
    `Scenario:\n${params.draft.scenario}`,
    `Initial Message:\n${params.draft.initialMessage}`,
  ].join('\n\n');

  const msg: ChatMessage = {
    id: `jmaker-revise-${Date.now()}`,
    role: 'user',
    content: prompt,
    timestamp: Date.now(),
  };

  const res = await sendChatRequest([msg], makerSettings, {
    signal: params.signal,
    onUpdate: (partial) => {
      if (partial.content) {
        params.onStreamSections(parseJanitorStreamSections(partial.content));
      }
    },
  });

  const parsed = parseJanitorStreamSections(res.content);
  params.onStreamSections(parsed);
  return parsed;
}

export interface RpFormatCheckResult {
  hasDialogue: boolean;
  hasNarration: boolean;
  hasThoughts: boolean;
  mixedWarning: boolean;
}

export function checkRpFormatCompliance(text: string): RpFormatCheckResult {
  const hasDialogue = /"[^"\n]{2,}"/.test(text);
  const hasNarration = /\*[^*\n]{3,}\*/.test(text);
  const hasThoughts = /`[^`\n]{2,}`/.test(text);
  // Check if dialogue quotes sit inside *...* italics on the same span
  const mixedWarning = /\*[^*\n]*"[^"\n]{2,}"[^*\n]*\*/.test(text);
  return { hasDialogue, hasNarration, hasThoughts, mixedWarning };
}

export async function runBotTesterTurn(params: {
  draft: JanitorBotDraft;
  testUserName: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  settings: AppSettings;
  signal?: AbortSignal;
  onUpdate: (partial: { content: string; thinking: string }) => void;
}): Promise<{ content: string; thinking: string }> {
  const userName = params.testUserName.trim() || 'User';
  const replaceUserToken = (txt: string) =>
    txt.replace(/\{\{user\}\}/gi, userName).replace(/\{\{char\}\}/gi, params.draft.chatName || 'Narrator');

  const systemPrompt = `You are roleplaying LIVE as "${params.draft.chatName || 'Narrator'}" to test a JanitorAI bot card.
Stay strictly in character/narrator voice according to the Character Personality and Scenario below.
NEVER speak, act, think, or make decisions for ${userName}.

${JANITOR_AGE_SAFEGUARD_RULE}

[BOT PERSONALITY]
${replaceUserToken(params.draft.personality || '(No personality defined yet)')}

[SCENARIO & FORMATTING RULES]
${replaceUserToken(params.draft.scenario || RP_SCENARIO_FORMAT_TEMPLATE)}`;

  const messages: ChatMessage[] = params.history.map((m, idx) => ({
    id: `tester-${idx}-${Date.now()}`,
    role: m.role,
    content: replaceUserToken(m.content),
    timestamp: Date.now(),
  }));

  const res = await sendChatRequest(
    messages,
    { ...params.settings, systemPrompt, globalMemory: '' },
    {
      signal: params.signal,
      onUpdate: (partial) => {
        params.onUpdate({ content: partial.content, thinking: partial.thinking });
      },
    }
  );

  return { content: res.content, thinking: res.thinking };
}

export function formatFullBotForClipboard(draft: JanitorBotDraft): string {
  const greetingsBlock =
    draft.greetings && draft.greetings.length > 1
      ? draft.greetings
          .map(
            (g, i) =>
              `--- ${g.label || `Scenario ${i + 1}`}${g.angle ? ` (${g.angle})` : ''} ---\n${g.content.trim()}`
          )
          .join('\n\n')
      : draft.initialMessage.trim();

  return [
    `Title: ${draft.title.trim()}`,
    `Chat name: ${draft.chatName.trim()}`,
    draft.concepts?.length ? `Tags: ${draft.concepts.join(', ')} | POV: ${draft.pov}` : '',
    '',
    `=== BIO ===`,
    draft.bio.trim(),
    '',
    `=== PERSONALITY ===`,
    draft.personality.trim(),
    '',
    `=== SCENARIO ===`,
    draft.scenario.trim(),
    '',
    `=== INITIAL MESSAGE ===`,
    greetingsBlock,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

function normalizeReviewField(raw: string): JanitorFieldKey {
  const cleaned = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (cleaned.includes('chatname') || cleaned === 'name') return 'chatName';
  if (cleaned.includes('title')) return 'title';
  if (cleaned.includes('bio')) return 'bio';
  if (cleaned.includes('personality')) return 'personality';
  if (cleaned.includes('scenario')) return 'scenario';
  if (cleaned.includes('initial') || cleaned.includes('greeting') || cleaned.includes('opening')) {
    return 'initialMessage';
  }
  return 'personality';
}

function normalizeReviewCategory(raw: string): JanitorReviewCategory {
  const c = raw.trim().toLowerCase();
  if (c.includes('safeguard') || c.includes('age') || c.includes('18+') || c.includes('19+')) {
    return 'Safeguard';
  }
  if (c.includes('format')) return 'Formatting';
  if (c.includes('continuity') || c.includes('lore') || c.includes('consistency')) {
    return 'Continuity';
  }
  if (c.includes('lapse') || c.includes('bug') || c.includes('error') || c.includes('issue') || c.includes('gap')) {
    return 'Lapse';
  }
  return 'Improvement';
}

function normalizeReviewSeverity(raw: string): JanitorReviewSeverity {
  const s = raw.trim().toLowerCase();
  if (s.includes('high') || s.includes('critical') || s.includes('major')) return 'high';
  if (s.includes('low') || s.includes('minor')) return 'low';
  return 'medium';
}

export function parseBotReviewReport(
  rawText: string,
  draftId: string,
  reviewerModel: string
): JanitorReviewReport {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const now = Date.now();

  const overallMatch = normalized.match(
    /<<<OVERALL>>>([\s\S]*?)(?=<<<STRENGTHS>>>|<<<FINDING>>>|$)/i
  );
  const strengthsMatch = normalized.match(
    /<<<STRENGTHS>>>([\s\S]*?)(?=<<<FINDING>>>|$)/i
  );

  const overallObservation = (overallMatch?.[1] || '')
    .replace(/<<<\/?[A-Z_]+>>>/g, '')
    .trim();

  const strengths = (strengthsMatch?.[1] || '')
    .split('\n')
    .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 6);

  const findingBlocks = normalized
    .split(/<<<FINDING>>>/i)
    .slice(1)
    .map((b) => b.trim())
    .filter(Boolean);

  const findings: JanitorReviewFinding[] = [];
  for (let i = 0; i < findingBlocks.length; i++) {
    const block = findingBlocks[i];
    const targetMatch = block.match(/TARGET:\s*(.+)/i);
    const categoryMatch = block.match(/CATEGORY:\s*(.+)/i);
    const severityMatch = block.match(/SEVERITY:\s*(.+)/i);
    const titleMatch = block.match(/TITLE:\s*(.+)/i);
    const obsMatch = block.match(
      /OBSERVATION:\s*([\s\S]*?)(?=\nSUGGESTION:|\nFIX_INSTRUCTION:|$)/i
    );
    const sugMatch = block.match(
      /SUGGESTION:\s*([\s\S]*?)(?=\nFIX_INSTRUCTION:|$)/i
    );
    const fixMatch = block.match(/FIX_INSTRUCTION:\s*([\s\S]*?)$/i);

    const targetField = normalizeReviewField(targetMatch?.[1] || 'personality');
    const title = (titleMatch?.[1] || `Finding ${i + 1}`).replace(/^["'*]+|["'*]+$/g, '').trim();
    const observation = (obsMatch?.[1] || '').trim();
    const suggestion = (sugMatch?.[1] || '').trim();
    const editInstruction = (fixMatch?.[1] || suggestion || observation).trim();

    if (observation || suggestion || editInstruction) {
      findings.push({
        id: `rev-${now}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        targetField,
        category: normalizeReviewCategory(categoryMatch?.[1] || 'Improvement'),
        severity: normalizeReviewSeverity(severityMatch?.[1] || 'medium'),
        title,
        observation,
        suggestion,
        editInstruction,
        status: 'pending',
      });
    }
  }

  return {
    id: `report-${now}`,
    draftId,
    createdAt: now,
    reviewerModel,
    overallObservation:
      overallObservation ||
      (findings.length > 0
        ? 'Review completed across all bot fields.'
        : normalized.slice(0, 1200)),
    strengths,
    findings,
  };
}

export async function runBotManagerReview(params: {
  draft: JanitorBotDraft;
  testerTranscript?: Array<{ role: 'user' | 'assistant'; content: string; isOpening?: boolean }>;
  focusNote?: string;
  reviewerSettings: AppSettings;
  signal?: AbortSignal;
  onRawStream?: (text: string) => void;
}): Promise<JanitorReviewReport> {
  const systemPrompt = `You are the "Last Boss" QA Manager & Independent Bot Reviewer for JanitorAI character cards.
You are a SEPARATE reviewing entity inspecting what another writer/bot created (including the bot card itself AND any live Bot Tester conversation turns).
Your job is NOT to rewrite the whole bot—your job is to critically observe lapses, continuity gaps, weak pacing, formatting mistakes, {{user}} godmodding, missed themes/POV alignment, and 18+/19+ age-safeguard risks, then produce crisp, targeted, single-field fix instructions that the human owner can choose to authorize individually.

INSPECTION CHECKLIST:
1. 18+ / 19+ Safeguard: Confirm ZERO minors, children, or under-18 cues anywhere; canonically younger characters & {{user}} must be explicitly 19+ adults.
2. Mode & Chat Name alignment: Multi-character RPG should normally use "Narrator" (unless intentional); single-char uses that character's name.
3. Bio vs. Personality vs. Scenario vs. Initial Message consistency: Check if ages, locations, stakes, POV (${params.draft.pov.toUpperCase()}), and selected themes (${params.draft.concepts.join(', ') || 'none specified'}) are actually delivered or dropped.
4. RP Formatting Discipline:
   - Spoken dialogue ONLY in "double quotes"
   - Non-dialogue narration/action in *asterisks*
   - Internal thoughts in \`backticks\`
   - NEVER mix dialogue quotes inside *...* italics on the same span
   - Initial Message must hand control cleanly to {{user}} WITHOUT acting, speaking, or deciding thoughts for {{user}}.
5. Test Chat Lapses (if transcript provided): Identify where the bot broke character, godmodded {{user}}, ignored Scenario rules, forgot personality traits, or fell into repetitive AI-isms.

OUTPUT FORMAT (STRICT — use these exact markers so the UI can link directly to each field):
<<<OVERALL>>>
<2-4 clear sentences giving your honest Manager / Last Boss overall observation on quality, cohesion, safeguard compliance, and test-chat behavior.>

<<<STRENGTHS>>>
- <Strength 1>
- <Strength 2>
- <Strength 3>

Output 3 to 7 concrete, high-impact <<<FINDING>>> blocks ordered from highest priority to lowest (each targeting ONE specific field from: title, chatName, bio, personality, scenario, initialMessage):

<<<FINDING>>>
TARGET: <one of: title | chatName | bio | personality | scenario | initialMessage>
CATEGORY: <one of: Lapse | Improvement | Formatting | Safeguard | Continuity>
SEVERITY: <one of: high | medium | low>
TITLE: <Short 4-8 word issue headline>
OBSERVATION: <Exact lapse, weakness, or contradiction observed in that field or test conversation>
SUGGESTION: <What should be changed and why it will noticeably improve roleplay>
FIX_INSTRUCTION: <Direct, self-contained edit instruction telling the AI editor exactly what to fix/replace in ONLY that single field while keeping the rest consistent>`;

  const transcriptBlock =
    params.testerTranscript && params.testerTranscript.length > 0
      ? params.testerTranscript
          .slice(-10)
          .map(
            (m, i) =>
              `[${i + 1}. ${m.role === 'user' ? 'TEST USER' : m.isOpening ? 'OPENING GREETING' : 'BOT REPLY'}]\n${m.content.slice(0, 1600)}`
          )
          .join('\n\n')
      : '(No live Bot Tester conversation yet — review the bot card fields directly.)';

  const userPrompt = [
    `[BOT CONFIGURATION]`,
    `Mode: ${params.draft.mode} | Depth: ${params.draft.depth} | POV: ${params.draft.pov.toUpperCase()}`,
    `Selected Concept Tags: ${params.draft.concepts.join(', ') || '(none)'}`,
    `Original Idea Seed: ${params.draft.idea.trim() || '(none)'}`,
    params.focusNote?.trim() ? `Owner's Specific Review Focus: ${params.focusNote.trim()}` : '',
    '',
    `[TITLE]\n${params.draft.title.trim() || '(empty)'}`,
    '',
    `[CHAT NAME]\n${params.draft.chatName.trim() || '(empty)'}`,
    '',
    `[BIO]\n${params.draft.bio.trim() || '(empty)'}`,
    '',
    `[PERSONALITY FIELD]\n${params.draft.personality.trim() || '(empty)'}`,
    '',
    `[SCENARIO]\n${params.draft.scenario.trim() || '(empty)'}`,
    '',
    `[INITIAL MESSAGE (${params.draft.greetings.find((g) => g.id === params.draft.activeGreetingId)?.label || 'Scenario 1'})]\n${params.draft.initialMessage.trim() || '(empty)'}`,
    '',
    `[RECENT BOT TESTER CONVERSATION]\n${transcriptBlock}`,
  ]
    .filter(Boolean)
    .join('\n');

  const msg: ChatMessage = {
    id: `jmaker-review-${Date.now()}`,
    role: 'user',
    content: userPrompt,
    timestamp: Date.now(),
  };

  const res = await sendChatRequest(
    [msg],
    { ...params.reviewerSettings, systemPrompt, globalMemory: '' },
    {
      signal: params.signal,
      onUpdate: (partial) => {
        if (partial.content) {
          params.onRawStream?.(partial.content);
        }
      },
    }
  );

  return parseBotReviewReport(
    res.content,
    params.draft.id,
    params.reviewerSettings.model
  );
}

export async function applyAuthorizedFieldEdit(params: {
  draft: JanitorBotDraft;
  targetField: JanitorFieldKey;
  instruction: string;
  settings: AppSettings;
  signal?: AbortSignal;
  onStreamText: (text: string) => void;
}): Promise<string> {
  const fieldLabels: Record<JanitorFieldKey, string> = {
    title: 'Title',
    chatName: 'Chat Name',
    bio: 'Bio',
    personality: 'Personality Field',
    scenario: 'Scenario',
    initialMessage: 'Initial Message',
  };

  const systemPrompt = `You are a surgical JanitorAI bot editor executing an owner-authorized fix.
Update ONLY the "${fieldLabels[params.targetField]}" field according to the authorized change instruction below.
Preserve every good detail, character name, and established lore in this field that does NOT conflict with the instruction.
Output ONLY the final updated raw text for "${fieldLabels[params.targetField]}" — no commentary, no preamble, no labels, no code fences.

${JANITOR_AGE_SAFEGUARD_RULE}

${formatConceptGuidance(params.draft.concepts || [], params.draft.pov || 'any')}

Formatting Reminders:
- Never speak, act, or decide thoughts for {{user}}.
- If editing Scenario: keep the exact formatting instruction block ("...", *...*, \`...\`).
- If editing Initial Message: keep it ONE continuous single scene (~220–420 words, NO ⸻ jumps or time-skips), starting with *Location — Sub-location. Day, Time.*, alternating short *action beats* and "dialogue" lines separated by blank lines, ending right before {{user}} acts.`;

  const currentFieldValue = params.draft[params.targetField].trim();
  const prompt = [
    `AUTHORIZED CHANGE INSTRUCTION FOR ${fieldLabels[params.targetField].toUpperCase()}:`,
    params.instruction.trim(),
    '',
    `BOT CONTEXT:`,
    `Title: ${params.draft.title || '(empty)'}`,
    `Chat Name: ${params.draft.chatName || '(empty)'}`,
    params.targetField !== 'bio' && params.draft.bio ? `Bio:\n${params.draft.bio.slice(0, 2200)}` : '',
    params.targetField !== 'personality' && params.draft.personality
      ? `Personality:\n${params.draft.personality.slice(0, 5000)}`
      : '',
    params.targetField !== 'scenario' && params.draft.scenario
      ? `Scenario:\n${params.draft.scenario.slice(0, 1200)}`
      : '',
    params.targetField !== 'initialMessage' && params.draft.initialMessage
      ? `Initial Message:\n${params.draft.initialMessage.slice(0, 2200)}`
      : '',
    '',
    `CURRENT ${fieldLabels[params.targetField].toUpperCase()} TO UPDATE/REPLACE:`,
    currentFieldValue || '(currently empty — write this field cleanly following the instruction)',
  ]
    .filter(Boolean)
    .join('\n\n');

  const msg: ChatMessage = {
    id: `jmaker-authfix-${Date.now()}`,
    role: 'user',
    content: prompt,
    timestamp: Date.now(),
  };

  const res = await sendChatRequest(
    [msg],
    { ...params.settings, systemPrompt, globalMemory: '' },
    {
      signal: params.signal,
      onUpdate: (partial) => {
        if (partial.content) {
          params.onStreamText(partial.content.trimStart());
        }
      },
    }
  );

  const finalCleaned = res.content.trim();
  params.onStreamText(finalCleaned);
  return finalCleaned;
}

