import type {
  AuthStatus,
  CopilotAttachmentPayload,
  CopilotMessage,
  CopilotProvider,
  CopilotWireMessage,
  ModelOption,
} from '../types/nodus';

export const PROVIDER_ORDER: readonly CopilotProvider[] = [
  'chatgpt',
  'openrouter',
  'gemini',
  'claude',
  'openai',
  'ollama',
];

export const PROVIDER_META: Record<
  CopilotProvider,
  { name: string; shortName: string; kind: 'oauth' | 'apikey' | 'local' }
> = {
  chatgpt: { name: 'ChatGPT', shortName: 'ChatGPT', kind: 'oauth' },
  openrouter: { name: 'OpenRouter', shortName: 'OpenRouter', kind: 'oauth' },
  gemini: { name: 'Google Gemini', shortName: 'Gemini', kind: 'apikey' },
  claude: { name: 'Anthropic Claude', shortName: 'Claude', kind: 'apikey' },
  openai: { name: 'OpenAI API', shortName: 'OpenAI', kind: 'apikey' },
  ollama: { name: 'Local Ollama', shortName: 'Ollama', kind: 'local' },
};

export const FALLBACK_MODELS: Record<CopilotProvider, ModelOption[]> = {
  chatgpt: [
    {
      id: 'gpt-5.3-codex',
      label: 'GPT-5.3-Codex',
      provider: 'chatgpt',
      supports_vision: true,
      badge: 'Recommended',
    },
    {
      id: 'gpt-5.2-codex',
      label: 'GPT-5.2-Codex',
      provider: 'chatgpt',
      supports_vision: true,
    },
    {
      id: 'gpt-5.2',
      label: 'GPT-5.2',
      provider: 'chatgpt',
      supports_vision: true,
    },
    {
      id: 'gpt-5.1-codex-mini',
      label: 'GPT-5.1-Codex Mini',
      provider: 'chatgpt',
      supports_vision: true,
    },
  ],
  openrouter: [
    {
      id: 'google/gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      provider: 'openrouter',
      supports_vision: true,
      badge: 'Recommended',
    },
    {
      id: 'anthropic/claude-sonnet-4',
      label: 'Claude Sonnet 4',
      provider: 'openrouter',
      supports_vision: true,
    },
    {
      id: 'openai/gpt-4o',
      label: 'GPT-4o',
      provider: 'openrouter',
      supports_vision: true,
    },
    {
      id: 'google/gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      provider: 'openrouter',
      supports_vision: true,
    },
  ],
  gemini: [
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      provider: 'gemini',
      supports_vision: true,
      badge: 'Recommended',
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      provider: 'gemini',
      supports_vision: true,
    },
  ],
  claude: [
    {
      id: 'claude-sonnet-4-20250514',
      label: 'Claude Sonnet 4',
      provider: 'claude',
      supports_vision: true,
      badge: 'Recommended',
    },
    {
      id: 'claude-3-7-sonnet-latest',
      label: 'Claude 3.7 Sonnet',
      provider: 'claude',
      supports_vision: true,
    },
  ],
  openai: [
    {
      id: 'gpt-4.1',
      label: 'GPT-4.1',
      provider: 'openai',
      supports_vision: true,
      badge: 'Recommended',
    },
    {
      id: 'gpt-4o-mini',
      label: 'GPT-4o Mini',
      provider: 'openai',
      supports_vision: true,
    },
  ],
  ollama: [
    {
      id: 'llama3.2-vision',
      label: 'Llama 3.2 Vision',
      provider: 'ollama',
      supports_vision: true,
      badge: 'Local',
    },
    {
      id: 'qwen2.5-coder',
      label: 'Qwen 2.5 Coder',
      provider: 'ollama',
      supports_vision: false,
      badge: 'Local',
    },
  ],
};

export function isProviderConnected(
  provider: CopilotProvider,
  auth: AuthStatus | null,
): boolean {
  if (provider === 'ollama') return true;
  if (provider === 'chatgpt') return Boolean(auth?.chatgpt.connected);
  if (provider === 'openrouter') return Boolean(auth?.openrouter_connected);
  return Boolean(auth?.has_api_key?.[provider]);
}

export function prettifyClientModelId(id: string): string {
  const bare = id.includes('/') ? id.slice(id.indexOf('/') + 1) : id;
  return bare
    .replace(/-\d{8}$/, '')
    .split('-')
    .map((p) => {
      if (p.toLowerCase() === 'gpt') return 'GPT';
      if (/^\d/.test(p) || p.toLowerCase() === '4o') return p;
      return p.charAt(0).toUpperCase() + p.slice(1);
    })
    .join(' ')
    .replace(/^GPT /, 'GPT-');
}

export function formatModelDisplayName(
  provider: CopilotProvider,
  modelId: string,
  liveModels: Partial<Record<CopilotProvider, ModelOption[]>>,
  autoLabel = 'Auto',
): string {
  const trimmed = modelId.trim();
  const list = liveModels[provider]?.length ? liveModels[provider]! : FALLBACK_MODELS[provider];
  if (!trimmed) {
    return list[0]?.label ?? autoLabel;
  }
  const match = list.find((m) => m.id === trimmed);
  if (match) return match.label;
  return prettifyClientModelId(trimmed);
}

/**
 * Strips UI error bubbles, retains image binaries only on the most recent user
 * attachment turn (within the last 4 turns), compacts older turns, trims history
 * to 14 messages, and merges consecutive user messages cleanly.
 */
export function buildCleanWireMessages(messages: CopilotMessage[]): CopilotWireMessage[] {
  const clean = messages.filter((m) => !m.is_error);

  let lastAttIdx = -1;
  for (let i = clean.length - 1; i >= 0; i--) {
    const m = clean[i]!;
    if (m.role === 'user' && m.attachments && m.attachments.length > 0) {
      lastAttIdx = i;
      break;
    }
  }
  const keepImagesForLastAtt =
    lastAttIdx >= 0 && clean.length - 1 - lastAttIdx <= 3;
  const isVeryLastMessage = lastAttIdx === clean.length - 1;

  const wire: CopilotWireMessage[] = [];

  for (let i = 0; i < clean.length; i++) {
    const m = clean[i]!;
    let content = m.content;
    let attachments: CopilotAttachmentPayload[] | undefined;

    if (m.attachments && m.attachments.length > 0) {
      if (i === lastAttIdx && keepImagesForLastAtt) {
        let keptDiagrams = 0;
        attachments = m.attachments.map((att) => {
          let base64 = att.data_base64;
          if (base64.trim() && !isVeryLastMessage) {
            if (att.is_diagram_page === false || keptDiagrams >= 12) {
              base64 = '';
            } else {
              keptDiagrams += 1;
            }
          }
          return {
            name: att.name,
            mime_type: base64 ? att.mime_type : 'text/plain',
            data_base64: base64,
            extracted_text: att.extracted_text,
            image_detail: base64 ? att.image_detail : undefined,
          };
        });
      } else {
        const groupedNames = Array.from(
          new Set(m.attachments.map((a) => a.source_name || a.name)),
        );
        content = [
          content,
          `[Previously attached: ${groupedNames.join(', ')} (${m.attachments.length} pages) — already analyzed above]`,
        ]
          .filter(Boolean)
          .join('\n\n');
      }
    }

    const prev = wire[wire.length - 1];
    if (prev && prev.role === 'user' && m.role === 'user') {
      prev.content = [prev.content, content].filter((s) => s.trim().length > 0).join('\n\n');
      if (attachments && attachments.length > 0) {
        prev.attachments = [...(prev.attachments ?? []), ...attachments];
      }
    } else {
      wire.push({
        role: m.role,
        content,
        attachments,
      });
    }
  }

  return wire.length > 14 ? wire.slice(-14) : wire;
}
