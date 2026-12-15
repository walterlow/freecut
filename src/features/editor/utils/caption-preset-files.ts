import { sanitizeAnimationPresets } from '@/infrastructure/storage'
import { sanitizeTextMotion } from '@/shared/projects/migrations/sanitize-text-motion'
import type { CaptionStylePatch } from '@/shared/typography/caption-style-presets'
import type { TextMotionSpec } from '@/types/text-motion'
import type { VisualEffect } from '@/types/effects'
import type { AnimationPreset } from '@/infrastructure/storage'
import type { Transition, TransitionTiming } from '@/types/transition'

export interface PortableTextStylePreset {
  name: string
  style: Partial<CaptionStylePatch>
  textMotion?: TextMotionSpec
}

export interface PortableEffectPreset {
  name: string
  effects: VisualEffect[]
  animation?: AnimationPreset
}

export interface PortableTransitionPreset {
  name: string
  transition: Pick<
    Transition,
    'presentation' | 'timing' | 'direction' | 'alignment' | 'bezierPoints' | 'properties'
  >
}

const STYLE_FIELDS = new Set([
  'fontSize',
  'fontFamily',
  'fontWeight',
  'fontStyle',
  'underline',
  'color',
  'backgroundColor',
  'backgroundRadius',
  'textAlign',
  'verticalAlign',
  'lineHeight',
  'letterSpacing',
  'textPadding',
  'textShadow',
  'stroke',
  'transform',
])

export function parseTextStylePresetPack(value: unknown): PortableTextStylePreset[] {
  if (!isRecord(value)) throw new Error('Text style JSON must contain a preset or preset pack.')

  const entries = Array.isArray(value.presets) ? value.presets : [value.preset ?? value]
  const presets = entries.flatMap((entry, index) => {
    if (!isRecord(entry)) return []
    const styleCandidate = isRecord(entry.style) ? entry.style : entry
    const style = sanitizeStyle(styleCandidate)
    if (!style || Object.keys(style).length === 0) return []

    const textMotion = sanitizeTextMotion(entry.textMotion)
    return [
      {
        name:
          typeof entry.name === 'string' && entry.name.trim()
            ? entry.name.trim()
            : `Imported style ${index + 1}`,
        style,
        ...(textMotion && { textMotion }),
      },
    ]
  })

  if (presets.length === 0) {
    throw new Error('No valid text styles were found in this JSON file.')
  }
  return presets
}

export function parseEffectPresetFile(value: unknown): PortableEffectPreset {
  if (!isRecord(value)) throw new Error('Effect preset JSON must be an object.')
  const candidate = isRecord(value.preset) ? value.preset : value
  const effects = Array.isArray(candidate.effects)
    ? candidate.effects.filter(isVisualEffect).map(cloneVisualEffect)
    : []
  let animation: AnimationPreset | undefined

  if (candidate.animation !== undefined) {
    const sanitized = sanitizeAnimationPresets({
      version: 4,
      presets: [candidate.animation],
    })[0]
    if (!sanitized) throw new Error('The keyframe animation in this preset is invalid.')
    animation = sanitized
  } else if (isAnimationPresetCandidate(candidate)) {
    const sanitized = sanitizeAnimationPresets({ version: 4, presets: [candidate] })[0]
    if (!sanitized) throw new Error('The keyframe animation in this preset is invalid.')
    animation = sanitized
  }

  if (effects.length === 0 && !animation) {
    throw new Error('No valid effects or keyframe animation were found in this JSON file.')
  }

  return {
    name:
      typeof candidate.name === 'string' && candidate.name.trim()
        ? candidate.name.trim()
        : 'Imported effect preset',
    effects,
    ...(animation && { animation }),
  }
}

export function parseTransitionPresetFile(value: unknown): PortableTransitionPreset {
  if (!isRecord(value)) throw new Error('Transition preset JSON must be an object.')
  const candidate = isRecord(value.transition) ? value.transition : value
  if (typeof candidate.presentation !== 'string' || candidate.presentation.length === 0) {
    throw new Error('The transition preset is missing its presentation ID.')
  }
  const timing = candidate.timing ?? 'linear'
  if (!isTransitionTiming(timing)) throw new Error('The transition timing value is invalid.')

  const direction = candidate.direction
  if (
    direction !== undefined &&
    direction !== 'from-left' &&
    direction !== 'from-right' &&
    direction !== 'from-top' &&
    direction !== 'from-bottom'
  ) {
    throw new Error('The transition direction value is invalid.')
  }

  const alignment = candidate.alignment
  if (
    alignment !== undefined &&
    (typeof alignment !== 'number' || !Number.isFinite(alignment) || alignment < 0 || alignment > 1)
  ) {
    throw new Error('The transition alignment must be between 0 and 1.')
  }

  const bezierPoints = candidate.bezierPoints
  if (bezierPoints !== undefined && !isBezierPoints(bezierPoints)) {
    throw new Error('The transition Bezier control points are invalid.')
  }

  const properties = candidate.properties
  if (properties !== undefined && !isPortableProperties(properties)) {
    throw new Error('The transition properties contain unsupported values.')
  }

  return {
    name:
      typeof value.name === 'string' && value.name.trim()
        ? value.name.trim()
        : candidate.presentation,
    transition: {
      presentation: candidate.presentation,
      timing,
      ...(direction && { direction }),
      ...(alignment !== undefined && { alignment }),
      ...(bezierPoints && { bezierPoints }),
      ...(properties && { properties }),
    },
  }
}

function sanitizeStyle(candidate: Record<string, unknown>): Partial<CaptionStylePatch> | null {
  const style: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(candidate)) {
    if (!STYLE_FIELDS.has(key)) continue
    if (
      key === 'fontSize' ||
      key === 'backgroundRadius' ||
      key === 'lineHeight' ||
      key === 'letterSpacing' ||
      key === 'textPadding'
    ) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
    } else if (key === 'fontWeight') {
      if (!['normal', 'medium', 'semibold', 'bold'].includes(String(value))) return null
    } else if (key === 'fontStyle') {
      if (value !== 'normal' && value !== 'italic') return null
    } else if (key === 'underline') {
      if (typeof value !== 'boolean') return null
    } else if (key === 'textAlign') {
      if (value !== 'left' && value !== 'center' && value !== 'right') return null
    } else if (key === 'verticalAlign') {
      if (value !== 'top' && value !== 'middle' && value !== 'bottom') return null
    } else if (key === 'textShadow') {
      if (value !== undefined && !isTextShadow(value)) return null
    } else if (key === 'stroke') {
      if (value !== undefined && !isTextStroke(value)) return null
    } else if (key === 'transform') {
      if (value !== undefined && !isTransform(value)) return null
    } else if (value !== undefined && (typeof value !== 'string' || value.length > 200)) {
      return null
    }
    style[key] = value
  }
  return style as Partial<CaptionStylePatch>
}

function isTextShadow(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.offsetX) &&
    isFiniteNumber(value.offsetY) &&
    isFiniteNumber(value.blur) &&
    typeof value.color === 'string'
  )
}

function isTextStroke(value: unknown): boolean {
  return isRecord(value) && isFiniteNumber(value.width) && typeof value.color === 'string'
}

function isTransform(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y) &&
    isFiniteNumber(value.width) &&
    isFiniteNumber(value.height) &&
    isFiniteNumber(value.rotation) &&
    isFiniteNumber(value.opacity)
  )
}

function isVisualEffect(value: unknown): value is VisualEffect {
  if (!isRecord(value) || value.type !== 'gpu-effect' || typeof value.gpuEffectType !== 'string') {
    return false
  }
  if (!isRecord(value.params)) return false
  return Object.values(value.params).every(
    (parameter) =>
      typeof parameter === 'number' ||
      typeof parameter === 'boolean' ||
      typeof parameter === 'string',
  )
}

function cloneVisualEffect(effect: VisualEffect): VisualEffect {
  return { ...effect, params: { ...effect.params } }
}

function isAnimationPresetCandidate(value: Record<string, unknown>): boolean {
  return (
    typeof value.sourceItemType === 'string' &&
    Array.isArray(value.properties) &&
    typeof value.sourceDurationInFrames === 'number'
  )
}

function isTransitionTiming(value: unknown): value is TransitionTiming {
  return (
    value === 'linear' ||
    value === 'ease-in' ||
    value === 'ease-out' ||
    value === 'ease-in-out' ||
    value === 'cubic-bezier'
  )
}

function isBezierPoints(
  value: unknown,
): value is NonNullable<PortableTransitionPreset['transition']['bezierPoints']> {
  return (
    isRecord(value) &&
    isFiniteNumber(value.x1) &&
    isFiniteNumber(value.y1) &&
    isFiniteNumber(value.x2) &&
    isFiniteNumber(value.y2)
  )
}

function isPortableProperties(value: unknown): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (entry) =>
        isFiniteNumber(entry) ||
        typeof entry === 'string' ||
        typeof entry === 'boolean' ||
        (Array.isArray(entry) && entry.every(isFiniteNumber)),
    )
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
