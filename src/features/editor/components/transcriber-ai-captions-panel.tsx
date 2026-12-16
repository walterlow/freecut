import { useMemo, useRef, useState } from 'react'
import { Captions, Download, FileUp, Loader2, WandSparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  addEffects,
  addItemsOnNewTracks,
  applyAnimationPreset,
  captureAnimationFromItem,
  updateItem,
  updateTransition,
  useItemsStore,
  useKeyframesStore,
  useTimelineSettingsStore,
  useTransitionsStore,
} from '@/features/editor/deps/timeline-store'
import {
  buildCaptionTrack,
  buildTranscriberCaptionItems,
} from '@/features/editor/deps/media-library'
import { useProjectStore } from '@/features/editor/deps/projects'
import {
  importMediaLibraryService,
  useMediaLibraryStore,
} from '@/features/editor/deps/media-library'
import { useSelectionStore } from '@/shared/state/selection'
import { createLogger } from '@/shared/logging/logger'
import { transitionRegistry } from '@/shared/timeline/transitions'
import {
  parseTranscriberCaptionFile,
  parseTranscriberCaptionJson,
} from '@/shared/utils/transcriber-ai-captions'
import type { TranscriberCaption } from '@/shared/utils/transcriber-ai-captions'
import type { TimelineItem } from '@/types/timeline'
import type { AnimationPreset } from '@/infrastructure/storage'
import type {
  PortableEffectPreset,
  PortableTextStylePreset,
  PortableTransitionPreset,
} from '../utils/caption-preset-files'
import {
  parseEffectPresetFile,
  parseTextStylePresetPack,
  parseTransitionPresetFile,
} from '../utils/caption-preset-files'

const ENDPOINT_STORAGE_KEY = 'freecut:transcriber-ai:endpoint'
const TEXT_PRESETS_STORAGE_KEY = 'freecut:transcriber-ai:text-presets'
const EFFECT_PRESETS_STORAGE_KEY = 'freecut:transcriber-ai:effect-presets'
const TRANSITION_PRESETS_STORAGE_KEY = 'freecut:transcriber-ai:transition-presets'
const logger = createLogger('TranscriberAiCaptionsPanel')

const TEXT_STYLE_FIELDS = [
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
] as const

function readEndpoint(): string {
  try {
    return window.localStorage.getItem(ENDPOINT_STORAGE_KEY) ?? ''
  } catch (error) {
    logger.warn('Could not read the Transcriber.Ai endpoint from local storage.', error)
    return ''
  }
}

function readPresetList<T>(key: string, parse: (value: unknown) => T): T[] {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const value = JSON.parse(raw) as unknown
    if (!Array.isArray(value)) throw new Error('Stored preset list is not an array.')
    return value.flatMap((entry) => {
      try {
        return [parse(entry)]
      } catch (error) {
        logger.warn(`Ignoring an invalid stored preset in ${key}.`, error)
        return []
      }
    })
  } catch (error) {
    logger.warn(`Could not read imported presets from ${key}.`, error)
    return []
  }
}

function parseStoredTextPreset(value: unknown): PortableTextStylePreset {
  const preset = parseTextStylePresetPack(value)[0]
  if (!preset) throw new Error('Stored text style preset is empty.')
  return preset
}

function persistPresetList(key: string, presets: readonly unknown[]): void {
  window.localStorage.setItem(key, JSON.stringify(presets))
}

function saveJsonFile(fileName: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function fileStem(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w-]+/g, '-')
      .replace(/^-|-$/g, '') || 'preset'
  )
}

function getTranscribeUrl(endpoint: string): string {
  let url: URL
  try {
    url = new URL(endpoint.trim())
  } catch {
    throw new Error('Enter a valid local HTTP endpoint URL.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('The Transcriber.Ai endpoint must use HTTP or HTTPS.')
  }
  if (!url.pathname.replace(/\/+$/, '').endsWith('/transcribe')) {
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/transcribe`
  }
  return url.toString()
}

function selectedStyleFromItem(item: TimelineItem): PortableTextStylePreset | null {
  if (item.type !== 'text' && item.type !== 'subtitle') return null
  const style = Object.fromEntries(
    TEXT_STYLE_FIELDS.flatMap((field) => {
      const value = item[field]
      return value === undefined ? [] : [[field, value]]
    }),
  )
  const textMotion = item.type === 'text' ? item.textMotion : undefined
  return {
    name: item.label || 'Text style',
    style,
    ...(textMotion && { textMotion }),
  }
}

function makeAnimationPreset(item: TimelineItem): AnimationPreset | undefined {
  const captured = captureAnimationFromItem(
    item,
    useKeyframesStore.getState().keyframesByItemId[item.id],
  )
  if (!captured) return undefined
  return {
    ...captured,
    id: crypto.randomUUID(),
    name: item.label || 'Animation',
    createdAt: Date.now(),
  }
}

function CaptionStyleFileInput({
  onLoad,
}: {
  onLoad: (presets: PortableTextStylePreset[]) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!file) return
          try {
            onLoad(parseTextStylePresetPack(JSON.parse(await file.text()) as unknown))
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not import text styles.')
          }
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1.5"
        onClick={() => inputRef.current?.click()}
      >
        <FileUp className="h-3.5 w-3.5" />
        Import styles
      </Button>
    </>
  )
}

function EffectPresetFileInput({ onLoad }: { onLoad: (preset: PortableEffectPreset) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!file) return
          try {
            onLoad(parseEffectPresetFile(JSON.parse(await file.text()) as unknown))
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not import effect preset.')
          }
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1.5"
        onClick={() => inputRef.current?.click()}
      >
        <FileUp className="h-3.5 w-3.5" />
        Import effects
      </Button>
    </>
  )
}

function TransitionPresetFileInput({
  onLoad,
}: {
  onLoad: (preset: PortableTransitionPreset) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!file) return
          try {
            onLoad(parseTransitionPresetFile(JSON.parse(await file.text()) as unknown))
          } catch (error) {
            toast.error(
              error instanceof Error ? error.message : 'Could not import transition preset.',
            )
          }
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1.5"
        onClick={() => inputRef.current?.click()}
      >
        <FileUp className="h-3.5 w-3.5" />
        Import transition
      </Button>
    </>
  )
}

export function TranscriberAiCaptionsPanel() {
  const captionsInputRef = useRef<HTMLInputElement>(null)
  const [endpoint, setEndpoint] = useState(readEndpoint)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [textPresets, setTextPresets] = useState(() =>
    readPresetList(TEXT_PRESETS_STORAGE_KEY, parseStoredTextPreset),
  )
  const [effectPresets, setEffectPresets] = useState(() =>
    readPresetList(EFFECT_PRESETS_STORAGE_KEY, parseEffectPresetFile),
  )
  const [transitionPresets, setTransitionPresets] = useState(() =>
    readPresetList(TRANSITION_PRESETS_STORAGE_KEY, parseTransitionPresetFile),
  )
  const [captionCount, setCaptionCount] = useState<number | null>(null)
  const items = useItemsStore((state) => state.items)
  const selectedIds = useSelectionStore((state) => state.selectedItemIds)
  const selectedTransitionId = useSelectionStore((state) => state.selectedTransitionId)
  const selectedTransition = useTransitionsStore((state) =>
    state.transitions.find((transition) => transition.id === selectedTransitionId),
  )
  const selectedItems = useMemo(() => {
    const selected = new Set(selectedIds)
    return items.filter((item) => selected.has(item.id))
  }, [items, selectedIds])
  const selectedItem = selectedItems[0]
  const selectedMediaClip = selectedItems.find(
    (item) => (item.type === 'video' || item.type === 'audio') && item.mediaId,
  )

  const importCaptions = (captions: readonly TranscriberCaption[], sourceName: string) => {
    const { fps } = useTimelineSettingsStore.getState()
    const project = useProjectStore.getState().currentProject
    const canvasWidth = project?.metadata.width ?? 1920
    const canvasHeight = project?.metadata.height ?? 1080
    const currentTracks = useItemsStore.getState().tracks
    const captionTrack = {
      ...buildCaptionTrack(currentTracks),
      id: `track-captions-${crypto.randomUUID()}`,
    }
    const captionItems = buildTranscriberCaptionItems({
      captions,
      trackId: captionTrack.id,
      fps,
      canvasWidth,
      canvasHeight,
    })
    if (captionItems.length === 0) {
      toast.error('No valid caption segments were found.')
      return
    }
    addItemsOnNewTracks(captionItems, [...currentTracks, captionTrack])
    useSelectionStore.getState().setActiveTrack(captionTrack.id)
    useSelectionStore.getState().selectItems(captionItems.map((item) => item.id))
    setCaptionCount(captionItems.length)
    toast.success(`${captionItems.length} captions imported from ${sourceName}.`)
  }

  const handleCaptionFile = async (file: File) => {
    try {
      const result = parseTranscriberCaptionFile(file.name, await file.text())
      importCaptions(result.captions, file.name)
      if (result.warnings.length > 0) {
        toast.warning(`${result.warnings.length} caption entries were skipped or need review.`)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not import captions.')
    }
  }

  const transcribeSelectedMedia = async () => {
    if (!selectedMediaClip?.mediaId) {
      toast.error('Select a video or audio clip first.')
      return
    }
    setIsTranscribing(true)
    try {
      const url = getTranscribeUrl(endpoint)
      const { mediaLibraryService } = await importMediaLibraryService()
      const blob = await mediaLibraryService.getMediaFile(selectedMediaClip.mediaId)
      if (!blob) throw new Error('The selected media file is unavailable.')

      const form = new FormData()
      const sourceName =
        useMediaLibraryStore
          .getState()
          .mediaItems.find((media) => media.id === selectedMediaClip.mediaId)?.fileName ??
        selectedMediaClip.label ??
        'media'
      form.append(
        'file',
        new File([blob], sourceName, {
          type: blob.type || 'application/octet-stream',
        }),
      )
      const response = await fetch(url, { method: 'POST', body: form })
      if (!response.ok) {
        throw new Error(`Transcriber.Ai returned HTTP ${response.status}.`)
      }
      const result = parseTranscriberCaptionJson((await response.json()) as unknown)
      if (result.captions.length === 0) {
        throw new Error(result.warnings[0] ?? 'The endpoint returned no valid caption segments.')
      }
      importCaptions(result.captions, 'Transcriber.Ai')
      if (result.warnings.length > 0) {
        toast.warning(`${result.warnings.length} caption entries were skipped or need review.`)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Transcription failed.')
    } finally {
      setIsTranscribing(false)
    }
  }

  const applyTextStyle = (preset: PortableTextStylePreset) => {
    const captionItems = useItemsStore
      .getState()
      .items.filter(
        (item) => item.type === 'subtitle' || (item.type === 'text' && item.textRole === 'caption'),
      )
    if (captionItems.length === 0) {
      toast.error('Import captions before applying a style pack.')
      return
    }
    for (const item of captionItems) {
      updateItem(
        item.id,
        item.type === 'text' ? { ...preset.style, textMotion: preset.textMotion } : preset.style,
      )
    }
    toast.success(`Applied "${preset.name}" to ${captionItems.length} captions.`)
  }

  const applyEffects = (effectPreset: PortableEffectPreset) => {
    const targets = selectedItems.filter((item) => item.type !== 'audio')
    if (targets.length === 0) {
      toast.error('Select a visual layer to apply this preset.')
      return
    }

    if (effectPreset.effects.length > 0) {
      addEffects(
        targets.map((item) => ({
          itemId: item.id,
          effects: effectPreset.effects.map((effect) => ({
            ...effect,
            params: { ...effect.params },
          })),
        })),
      )
    }
    if (effectPreset.animation) {
      for (const item of targets) {
        if (item.type !== effectPreset.animation.sourceItemType) continue
        applyAnimationPreset(item.id, { ...effectPreset.animation, id: crypto.randomUUID() }, 0, {
          retime: true,
        })
      }
    }
    toast.success(`Applied "${effectPreset.name}" to ${targets.length} selected layers.`)
  }

  const exportTextStyle = () => {
    if (!selectedItem) {
      toast.error('Select a text or caption layer to export its style.')
      return
    }
    const preset = selectedStyleFromItem(selectedItem)
    if (!preset) {
      toast.error('Select a text or caption layer to export its style.')
      return
    }
    saveJsonFile(`${fileStem(preset.name)}.json`, {
      type: 'freecut-text-style-pack',
      version: 1,
      presets: [preset],
    })
  }

  const exportEffectPreset = () => {
    if (!selectedItem || selectedItem.type === 'audio') {
      toast.error('Select a visual layer to export effects or keyframes.')
      return
    }
    const animation = makeAnimationPreset(selectedItem)
    const effects = selectedItem.effects?.map((entry) => entry.effect) ?? []
    if (!animation && effects.length === 0) {
      toast.error('The selected layer has no effects or animation to export.')
      return
    }
    saveJsonFile(`${fileStem(selectedItem.label || 'effect-preset')}.json`, {
      type: 'freecut-effect-preset',
      version: 1,
      name: selectedItem.label || 'Effect preset',
      effects,
      ...(animation && { animation }),
    })
  }

  const exportTransitionPreset = () => {
    if (!selectedTransition) {
      toast.error('Select a timeline transition to export its preset.')
      return
    }
    const name = selectedTransition.presentation
    saveJsonFile(`${fileStem(name)}-transition.json`, {
      type: 'freecut-transition-preset',
      version: 1,
      name,
      transition: {
        presentation: selectedTransition.presentation,
        timing: selectedTransition.timing,
        ...(selectedTransition.direction && { direction: selectedTransition.direction }),
        ...(selectedTransition.alignment !== undefined && {
          alignment: selectedTransition.alignment,
        }),
        ...(selectedTransition.bezierPoints && {
          bezierPoints: selectedTransition.bezierPoints,
        }),
        ...(selectedTransition.properties && { properties: selectedTransition.properties }),
      },
    })
  }

  const applyTransitionStyle = (transitionPreset: PortableTransitionPreset) => {
    if (!selectedTransitionId || !selectedTransition) {
      toast.error('Select a timeline transition to apply this preset.')
      return
    }
    const definition = transitionRegistry.getDefinition(transitionPreset.transition.presentation)
    if (!definition) {
      toast.error(`Unknown transition "${transitionPreset.transition.presentation}".`)
      return
    }
    if (!definition.supportedTimings.includes(transitionPreset.transition.timing)) {
      toast.error(`"${transitionPreset.name}" uses unsupported timing for this transition.`)
      return
    }
    if (
      transitionPreset.transition.direction &&
      !definition.directions?.includes(transitionPreset.transition.direction)
    ) {
      toast.error(`"${transitionPreset.name}" uses an unsupported direction for this transition.`)
      return
    }
    updateTransition(selectedTransitionId, transitionPreset.transition)
    toast.success(`Applied "${transitionPreset.name}" to the selected transition.`)
  }

  return (
    <section className="shrink-0 space-y-2 border-b border-border p-3">
      <input
        ref={captionsInputRef}
        type="file"
        accept=".srt,.vtt,.json,application/json,text/vtt"
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void handleCaptionFile(file)
        }}
      />
      <div className="flex items-center gap-2">
        <Captions className="h-4 w-4 text-primary" />
        <h2 className="min-w-0 flex-1 text-sm font-semibold">Transcriber.Ai Captions</h2>
        {captionCount !== null && (
          <span className="text-[10px] text-muted-foreground">{captionCount} added</span>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Import SRT, VTT, or timestamped JSON captions to a dedicated timeline track.
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" className="h-8 gap-1.5" onClick={() => captionsInputRef.current?.click()}>
          <FileUp className="h-3.5 w-3.5" />
          Import captions
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 gap-1.5"
          onClick={() => void transcribeSelectedMedia()}
          disabled={isTranscribing || !selectedMediaClip}
        >
          {isTranscribing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <WandSparkles className="h-3.5 w-3.5" />
          )}
          Transcribe
        </Button>
      </div>
      <Input
        aria-label="Transcriber.Ai local HTTP endpoint"
        value={endpoint}
        onChange={(event) => setEndpoint(event.currentTarget.value)}
        onBlur={() => {
          try {
            window.localStorage.setItem(ENDPOINT_STORAGE_KEY, endpoint.trim())
          } catch {
            toast.error('Could not save the Transcriber.Ai endpoint in local storage.')
          }
        }}
        placeholder="http://127.0.0.1:8000"
        className="h-8 text-xs"
      />
      <p className="text-[10px] text-muted-foreground">
        Optional local endpoint. The active video/audio clip is sent as multipart form data to{' '}
        <code>/transcribe</code>.
      </p>

      <details className="rounded border border-border/70 px-2.5 py-2">
        <summary className="cursor-pointer text-xs font-medium">Text style presets (.json)</summary>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <CaptionStyleFileInput
            onLoad={(presets) => {
              const nextPresets = [...textPresets, ...presets]
              setTextPresets(nextPresets)
              persistPresetList(TEXT_PRESETS_STORAGE_KEY, nextPresets)
              toast.success(
                `Imported ${presets.length} text style${presets.length === 1 ? '' : 's'}.`,
              )
            }}
          />
          <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={exportTextStyle}>
            <Download className="h-3.5 w-3.5" />
            Export selected
          </Button>
          {textPresets.map((preset, index) => (
            <Button
              key={`${preset.name}-${index}`}
              variant="secondary"
              size="sm"
              className="h-8"
              onClick={() => applyTextStyle(preset)}
            >
              Apply {preset.name}
            </Button>
          ))}
        </div>
        <p className="mt-1.5 text-[10px] text-muted-foreground">
          Export the selected text layer, or apply an imported style and animation to every caption.
        </p>
      </details>

      <details className="rounded border border-border/70 px-2.5 py-2">
        <summary className="cursor-pointer text-xs font-medium">
          Effects and keyframe presets (.json)
        </summary>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <EffectPresetFileInput
            onLoad={(preset) => {
              const nextPresets = [...effectPresets, preset]
              setEffectPresets(nextPresets)
              persistPresetList(EFFECT_PRESETS_STORAGE_KEY, nextPresets)
              toast.success(`Imported "${preset.name}".`)
            }}
          />
          <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={exportEffectPreset}>
            <Download className="h-3.5 w-3.5" />
            Export selected
          </Button>
          {effectPresets.map((preset, index) => (
            <Button
              key={`${preset.name}-${index}`}
              size="sm"
              className="h-8"
              onClick={() => applyEffects(preset)}
            >
              Apply {preset.name}
            </Button>
          ))}
        </div>
        <p className="mt-1.5 text-[10px] text-muted-foreground">
          Presets carry GPU effects and reusable keyframe animation for the selected layer type.
        </p>
      </details>

      <details className="rounded border border-border/70 px-2.5 py-2">
        <summary className="cursor-pointer text-xs font-medium">Transition presets (.json)</summary>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <TransitionPresetFileInput
            onLoad={(preset) => {
              const nextPresets = [...transitionPresets, preset]
              setTransitionPresets(nextPresets)
              persistPresetList(TRANSITION_PRESETS_STORAGE_KEY, nextPresets)
              toast.success(`Imported "${preset.name}".`)
            }}
          />
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            onClick={exportTransitionPreset}
          >
            <Download className="h-3.5 w-3.5" />
            Export selected
          </Button>
          {transitionPresets.map((preset, index) => (
            <Button
              key={`${preset.name}-${index}`}
              size="sm"
              className="h-8"
              onClick={() => applyTransitionStyle(preset)}
            >
              Apply {preset.name}
            </Button>
          ))}
        </div>
        <p className="mt-1.5 text-[10px] text-muted-foreground">
          Export or apply presentation, easing, direction, and custom parameters on a selected cut.
        </p>
      </details>
    </section>
  )
}
