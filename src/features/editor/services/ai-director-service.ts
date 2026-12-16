import type {
  ApplyEffectToClipsOptions,
  BatchAddCaptionsOptions,
  BatchArrangeMediaOptions,
} from '../utils/ai-director-macros'

export type AiDirectorProvider = 'local' | 'gemini' | 'openai' | 'groq' | 'openrouter'

export interface AiDirectorSettings {
  provider: AiDirectorProvider
  localEndpoint: string
  localModel: string
  cloudBaseUrl: string
  cloudModel: string
  apiKey: string
}

export type AiDirectorCommand =
  | ({ action: 'batchArrangeMedia' } & BatchArrangeMediaOptions)
  | ({ action: 'applyEffectToClips' } & ApplyEffectToClipsOptions)
  | ({ action: 'batchAddCaptions' } & BatchAddCaptionsOptions)

const STORAGE_KEY = 'freecut.ai-director.settings.v1'
export const DEFAULT_AI_DIRECTOR_SETTINGS: AiDirectorSettings = {
  provider: 'local',
  localEndpoint: 'http://127.0.0.1:8080/v1/chat/completions',
  localModel: 'gemma-3-1b-it-Q4',
  cloudBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  cloudModel: 'gemini-2.0-flash',
  apiKey: '',
}

declare global {
  interface Window {
    AndroidLLM?: {
      generate(systemPrompt: string, userPrompt: string): Promise<string> | string
    }
  }
}

export function getAiDirectorSettings(): AiDirectorSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return DEFAULT_AI_DIRECTOR_SETTINGS
    const value: unknown = JSON.parse(stored)
    if (!value || typeof value !== 'object') return DEFAULT_AI_DIRECTOR_SETTINGS
    const candidate = value as Partial<AiDirectorSettings>
    const provider = ['local', 'gemini', 'openai', 'groq', 'openrouter'].includes(
      candidate.provider ?? '',
    )
      ? candidate.provider!
      : DEFAULT_AI_DIRECTOR_SETTINGS.provider
    return {
      provider,
      localEndpoint:
        typeof candidate.localEndpoint === 'string'
          ? candidate.localEndpoint
          : DEFAULT_AI_DIRECTOR_SETTINGS.localEndpoint,
      localModel:
        typeof candidate.localModel === 'string'
          ? candidate.localModel
          : DEFAULT_AI_DIRECTOR_SETTINGS.localModel,
      cloudBaseUrl:
        typeof candidate.cloudBaseUrl === 'string'
          ? candidate.cloudBaseUrl
          : DEFAULT_AI_DIRECTOR_SETTINGS.cloudBaseUrl,
      cloudModel:
        typeof candidate.cloudModel === 'string'
          ? candidate.cloudModel
          : DEFAULT_AI_DIRECTOR_SETTINGS.cloudModel,
      apiKey: typeof candidate.apiKey === 'string' ? candidate.apiKey : '',
    }
  } catch {
    return DEFAULT_AI_DIRECTOR_SETTINGS
  }
}

export function saveAiDirectorSettings(settings: AiDirectorSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => key in value)
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function isCaptionStyle(value: unknown): value is BatchAddCaptionsOptions['stylePreset'] {
  return value === 'clean' || value === 'bold' || value === 'cinematic'
}

export function parseAiDirectorCommand(content: string): AiDirectorCommand {
  const parsed: unknown = JSON.parse(content)
  if (!isRecord(parsed) || typeof parsed.action !== 'string') {
    throw new Error('The model response must be a JSON command object.')
  }

  if (parsed.action === 'batchArrangeMedia') {
    const keys = ['action', 'clipDurationSec', 'transitionType', 'zoomEffect', 'shakeEffect']
    if (
      !hasExactKeys(parsed, keys) ||
      !isFiniteInRange(parsed.clipDurationSec, 0.1, 600) ||
      (parsed.transitionType !== 'none' && parsed.transitionType !== 'crossfade') ||
      typeof parsed.zoomEffect !== 'boolean' ||
      typeof parsed.shakeEffect !== 'boolean'
    ) {
      throw new Error('Invalid batchArrangeMedia command.')
    }
    return {
      action: 'batchArrangeMedia',
      clipDurationSec: parsed.clipDurationSec,
      transitionType: parsed.transitionType,
      zoomEffect: parsed.zoomEffect,
      shakeEffect: parsed.shakeEffect,
    }
  }

  if (parsed.action === 'applyEffectToClips') {
    const keys = ['action', 'clipIds', 'zoomIntensity', 'shakeIntensity']
    const clipIds = Array.isArray(parsed.clipIds)
      ? parsed.clipIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
    if (
      !hasExactKeys(parsed, keys) ||
      !Array.isArray(parsed.clipIds) ||
      parsed.clipIds.length === 0 ||
      parsed.clipIds.length > 200 ||
      clipIds.length !== parsed.clipIds.length ||
      !isFiniteInRange(parsed.zoomIntensity, 0, 1) ||
      !isFiniteInRange(parsed.shakeIntensity, 0, 1)
    ) {
      throw new Error('Invalid applyEffectToClips command.')
    }
    return {
      action: 'applyEffectToClips',
      clipIds,
      zoomIntensity: parsed.zoomIntensity,
      shakeIntensity: parsed.shakeIntensity,
    }
  }

  if (parsed.action === 'batchAddCaptions') {
    const keys = ['action', 'lines', 'stylePreset']
    const lines = Array.isArray(parsed.lines)
      ? parsed.lines.filter(
          (line): line is string => typeof line === 'string' && line.trim().length > 0,
        )
      : []
    if (
      !hasExactKeys(parsed, keys) ||
      !Array.isArray(parsed.lines) ||
      parsed.lines.length < 1 ||
      parsed.lines.length > 100 ||
      lines.length !== parsed.lines.length ||
      !isCaptionStyle(parsed.stylePreset)
    ) {
      throw new Error('Invalid batchAddCaptions command.')
    }
    return {
      action: 'batchAddCaptions',
      lines,
      stylePreset: parsed.stylePreset,
    }
  }

  throw new Error(`Unsupported AI Director action: ${parsed.action}`)
}

async function requestOpenAiCompatible(
  endpoint: string,
  model: string,
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<string> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  })
  if (!response.ok) throw new Error(`LLM request failed (${response.status}).`)
  const payload: unknown = await response.json()
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.choices) ||
    !isRecord(payload.choices[0]) ||
    !isRecord(payload.choices[0].message) ||
    typeof payload.choices[0].message.content !== 'string'
  ) {
    throw new Error('The LLM response did not contain a chat completion.')
  }
  return payload.choices[0].message.content
}

async function requestGemini(
  settings: AiDirectorSettings,
  systemPrompt: string,
  userPrompt: string,
): Promise<string> {
  const baseUrl = settings.cloudBaseUrl.replace(/\/+$/, '')
  const endpoint = `${baseUrl}/models/${encodeURIComponent(settings.cloudModel)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    }),
  })
  if (!response.ok) throw new Error(`Gemini request failed (${response.status}).`)
  const payload: unknown = await response.json()
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.candidates) ||
    !isRecord(payload.candidates[0]) ||
    !isRecord(payload.candidates[0].content) ||
    !Array.isArray(payload.candidates[0].content.parts) ||
    !isRecord(payload.candidates[0].content.parts[0]) ||
    typeof payload.candidates[0].content.parts[0].text !== 'string'
  ) {
    throw new Error('Gemini did not return a command.')
  }
  return payload.candidates[0].content.parts[0].text
}

export async function requestAiDirectorCommand(
  settings: AiDirectorSettings,
  systemPrompt: string,
  userPrompt: string,
): Promise<AiDirectorCommand> {
  if (settings.provider === 'local') {
    const androidBridge = typeof window !== 'undefined' ? window.AndroidLLM : undefined
    const content = androidBridge
      ? await androidBridge.generate(systemPrompt, userPrompt)
      : await requestOpenAiCompatible(
          settings.localEndpoint,
          settings.localModel,
          '',
          systemPrompt,
          userPrompt,
        )
    return parseAiDirectorCommand(content)
  }
  if (!settings.apiKey.trim()) throw new Error('Add an API key in AI Director settings first.')
  const cloudBaseUrl = settings.cloudBaseUrl.replace(/\/+$/, '')
  const cloudEndpoint = cloudBaseUrl.endsWith('/chat/completions')
    ? cloudBaseUrl
    : `${cloudBaseUrl}/chat/completions`
  const content =
    settings.provider === 'gemini'
      ? await requestGemini(settings, systemPrompt, userPrompt)
      : await requestOpenAiCompatible(
          cloudEndpoint,
          settings.cloudModel,
          settings.apiKey,
          systemPrompt,
          userPrompt,
        )
  return parseAiDirectorCommand(content)
}
