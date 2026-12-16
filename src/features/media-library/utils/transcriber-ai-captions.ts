import type { CaptionStylePatch } from '@/shared/typography/caption-style-presets'
import { getCaptionStyleTemplateFromPreset, type CaptionTextItemTemplate } from './caption-items'
import type { TranscriberCaption } from '@/shared/utils/transcriber-ai-captions'
import type { TextMotionSpec } from '@/types/text-motion'
import type { TextItem } from '@/types/timeline'

export type TranscriberCaptionStyle = Partial<CaptionStylePatch> & {
  textMotion?: TextMotionSpec
}

export function buildTranscriberCaptionItems(options: {
  captions: readonly TranscriberCaption[]
  trackId: string
  fps: number
  canvasWidth: number
  canvasHeight: number
  style?: TranscriberCaptionStyle
}): TextItem[] {
  const { captions, trackId, fps, canvasWidth, canvasHeight, style } = options
  if (!Number.isFinite(fps) || fps <= 0) return []

  const defaultStyle = getCaptionStyleTemplateFromPreset('netflix', canvasWidth, canvasHeight)
  const stylePatch = { ...defaultStyle, ...style } as Partial<CaptionTextItemTemplate> &
    Pick<TranscriberCaptionStyle, 'textMotion'>

  return captions.flatMap((caption) => {
    const text = caption.text.trim()
    if (!text || !Number.isFinite(caption.start) || !Number.isFinite(caption.end)) return []

    const from = Math.max(0, Math.round(caption.start * fps))
    const endFrame = Math.max(from + 1, Math.round(caption.end * fps))
    return [
      {
        id: crypto.randomUUID(),
        type: 'text',
        textRole: 'caption',
        trackId,
        from,
        durationInFrames: endFrame - from,
        label: text.slice(0, 48),
        text,
        color: stylePatch.color ?? '#ffffff',
        ...stylePatch,
        ...(caption.words && {
          captionWords: caption.words.flatMap((word) => {
            const durationInFrames = endFrame - from
            const startFrame = Math.max(
              0,
              Math.min(durationInFrames, Math.round((word.start - caption.start) * fps)),
            )
            if (startFrame >= durationInFrames) return []
            const wordEndFrame = Math.max(
              startFrame + 1,
              Math.min(durationInFrames, Math.round((word.end - caption.start) * fps)),
            )
            return word.text.trim()
              ? [{ startFrame, endFrame: wordEndFrame, text: word.text.trim() }]
              : []
          }),
        }),
      } satisfies TextItem,
    ]
  })
}
