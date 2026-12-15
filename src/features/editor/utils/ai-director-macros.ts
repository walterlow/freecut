import type { ImageItem, TimelineItem, TextItem, VideoItem } from '@/types/timeline'
import { DEFAULT_PROJECT_HEIGHT, DEFAULT_PROJECT_WIDTH } from '@/shared/projects/defaults'
import {
  addItems,
  addKeyframes,
  addTransition,
  moveItems,
  setTracks,
  updateItem,
  useItemsStore,
  useTimelineSettingsStore,
} from '@/features/editor/deps/timeline-store'
import { resolveMediaUrl, useMediaLibraryStore } from '@/features/editor/deps/media-library'
import {
  createDefaultTextItem,
  createOverlayLayerTrack,
} from '@/features/editor/deps/timeline-utils'
import { useSelectionStore } from '@/shared/state/selection'

export interface BatchArrangeMediaOptions {
  clipDurationSec: number
  transitionType: 'none' | 'crossfade'
  zoomEffect: boolean
  shakeEffect: boolean
}

export interface ApplyEffectToClipsOptions {
  clipIds: string[]
  zoomIntensity: number
  shakeIntensity: number
}

export interface BatchAddCaptionsOptions {
  lines: string[]
  stylePreset: 'clean' | 'bold' | 'cinematic'
}

function isVisualClip(
  item: TimelineItem,
): item is Extract<TimelineItem, { type: 'video' | 'image' }> {
  return item.type === 'video' || item.type === 'image'
}

function clampIntensity(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function applyEffectToClips({
  clipIds,
  zoomIntensity,
  shakeIntensity,
}: ApplyEffectToClipsOptions): number {
  const { items } = useItemsStore.getState()
  const fps = useTimelineSettingsStore.getState().fps
  const idSet = new Set(clipIds)
  const clips = items.filter((item) => idSet.has(item.id) && isVisualClip(item))
  const zoom = clampIntensity(zoomIntensity)
  const shake = clampIntensity(shakeIntensity)
  if (clips.length === 0) throw new Error('Select at least one video or image clip for effects.')
  const keyframes: Parameters<typeof addKeyframes>[0] = []

  for (const clip of clips) {
    const start = clip.from
    const end = Math.max(start, start + clip.durationInFrames - 1)
    if (zoom > 0) {
      const baseWidth = clip.transform?.width ?? DEFAULT_PROJECT_WIDTH
      const baseHeight = clip.transform?.height ?? DEFAULT_PROJECT_HEIGHT
      const scale = 1 + zoom * 0.12
      const zoomKeyframes =
        end - start > 1
          ? [
              { frame: start, value: 1 },
              { frame: start + Math.floor((end - start) / 2), value: scale },
              { frame: end, value: 1 },
            ]
          : [
              { frame: start, value: 1 },
              { frame: end, value: scale },
            ]
      keyframes.push(
        ...zoomKeyframes.flatMap(({ frame, value }) => [
          {
            itemId: clip.id,
            property: 'width' as const,
            frame,
            value: baseWidth * value,
            easing: 'ease-in-out' as const,
          },
          {
            itemId: clip.id,
            property: 'height' as const,
            frame,
            value: baseHeight * value,
            easing: 'ease-in-out' as const,
          },
        ]),
      )
    }

    if (shake > 0 && clip.durationInFrames > 2) {
      const originX = clip.transform?.x ?? 0
      const originY = clip.transform?.y ?? 0
      const amplitude = shake * 10
      const step = Math.max(1, Math.round(fps / 8))
      keyframes.push(
        { itemId: clip.id, property: 'x', frame: start, value: originX, easing: 'linear' },
        { itemId: clip.id, property: 'y', frame: start, value: originY, easing: 'linear' },
      )
      for (let frame = start + step; frame < end; frame += step) {
        const offset = (Math.floor((frame - start) / step) % 2 === 0 ? 1 : -1) * amplitude
        keyframes.push(
          { itemId: clip.id, property: 'x', frame, value: originX + offset, easing: 'linear' },
          { itemId: clip.id, property: 'y', frame, value: originY - offset, easing: 'linear' },
        )
      }
      keyframes.push(
        { itemId: clip.id, property: 'x', frame: end, value: originX, easing: 'ease-in-out' },
        { itemId: clip.id, property: 'y', frame: end, value: originY, easing: 'ease-in-out' },
      )
    }
  }

  addKeyframes(keyframes)
  return clips.length
}

export async function batchArrangeMedia({
  clipDurationSec,
  transitionType,
  zoomEffect,
  shakeEffect,
}: BatchArrangeMediaOptions): Promise<number> {
  if (!Number.isFinite(clipDurationSec) || clipDurationSec <= 0) {
    throw new Error('Clip duration must be greater than zero.')
  }
  const state = useItemsStore.getState()
  const selection = new Set(useSelectionStore.getState().selectedItemIds)
  const selectedClips = state.items.filter(
    (item): item is VideoItem | ImageItem => selection.has(item.id) && isVisualClip(item),
  )
  const mainTrack = state.tracks
    .filter((track) => track.kind === 'video' && !track.isGroup)
    .sort((left, right) => left.order - right.order)[0]
  if (!mainTrack) {
    throw new Error('The timeline does not have a video track.')
  }

  const fps = useTimelineSettingsStore.getState().fps
  const durationInFrames = Math.max(1, Math.round(clipDurationSec * fps))
  let clips: Array<VideoItem | ImageItem> =
    selectedClips.length > 0
      ? selectedClips
      : state.items.filter((item): item is VideoItem | ImageItem => isVisualClip(item))
  let createdFromLibrary = false
  if (clips.length === 0) {
    const library = useMediaLibraryStore.getState()
    const selectedMediaIds = new Set(library.selectedMediaIds)
    const availableMedia = library.mediaItems.filter(
      (media) => media.mimeType.startsWith('video/') || media.mimeType.startsWith('image/'),
    )
    const selectedMedia = availableMedia.filter((media) => selectedMediaIds.has(media.id))
    const sourceMedia = selectedMedia.length > 0 ? selectedMedia : availableMedia
    if (sourceMedia.length === 0) {
      throw new Error('Import video or image media before arranging the timeline.')
    }

    clips = await Promise.all(
      sourceMedia.map(async (media): Promise<VideoItem | ImageItem> => {
        const src = await resolveMediaUrl(media.id)
        if (!src) throw new Error(`Could not load imported media "${media.fileName}".`)
        const base = {
          id: crypto.randomUUID(),
          trackId: mainTrack.id,
          from: 0,
          durationInFrames,
          label: media.fileName,
          src,
          mediaId: media.id,
          sourceWidth: media.width,
          sourceHeight: media.height,
        }
        if (media.mimeType.startsWith('video/')) {
          const sourceFps = media.fps > 0 ? media.fps : fps
          const sourceDuration = Math.max(
            1,
            Math.round((media.duration || clipDurationSec) * sourceFps),
          )
          return {
            ...base,
            type: 'video',
            sourceStart: 0,
            sourceEnd: sourceDuration,
            sourceDuration,
            sourceFps,
          }
        }
        return { ...base, type: 'image' }
      }),
    )
    createdFromLibrary = true
  }
  clips = clips
    .slice()
    .sort((left, right) => left.from - right.from || left.id.localeCompare(right.id))
  const updates = clips.map((clip, index) => ({
    id: clip.id,
    from: index * durationInFrames,
    trackId: mainTrack.id,
  }))
  if (createdFromLibrary) addItems(clips)
  else for (const clip of clips) updateItem(clip.id, { durationInFrames })
  moveItems(updates)

  if (zoomEffect || shakeEffect) {
    applyEffectToClips({
      clipIds: clips.map((clip) => clip.id),
      zoomIntensity: zoomEffect ? 0.5 : 0,
      shakeIntensity: shakeEffect ? 0.25 : 0,
    })
  }
  if (transitionType === 'crossfade') {
    for (let index = 0; index < clips.length - 1; index += 1) {
      addTransition(
        clips[index]!.id,
        clips[index + 1]!.id,
        'crossfade',
        Math.max(1, Math.round(fps / 2)),
      )
    }
  }
  return clips.length
}

export function batchAddCaptions({ lines, stylePreset }: BatchAddCaptionsOptions): number {
  const cleanLines = lines.map((line) => line.trim()).filter(Boolean)
  if (cleanLines.length === 0) throw new Error('Provide at least one caption line.')

  const state = useItemsStore.getState()
  const tracks = state.tracks
  const mainTrack = tracks
    .filter((candidate) => candidate.kind === 'video' && !candidate.isGroup)
    .sort((left, right) => left.order - right.order)[0]
  if (!mainTrack) throw new Error('The timeline does not have a video track for captions.')
  const overlay = createOverlayLayerTrack({ tracks, activeTrackId: mainTrack.id })
  if (!overlay) throw new Error('Could not create a caption track.')
  setTracks(overlay.tracks)

  const fps = useTimelineSettingsStore.getState().fps
  const captions: TextItem[] = cleanLines.map((text, index) => {
    const item = createDefaultTextItem({
      trackId: overlay.trackId,
      from: index * fps * 3,
      durationInFrames: fps * 3,
      canvasWidth: DEFAULT_PROJECT_WIDTH,
      canvasHeight: DEFAULT_PROJECT_HEIGHT,
      fps,
      text,
      label: 'AI Caption',
    })
    const presetStyle =
      stylePreset === 'cinematic'
        ? { fontFamily: 'Georgia', fontSize: 64, color: '#fff3d6' }
        : stylePreset === 'bold'
          ? { fontWeight: 'bold' as const, fontSize: 68, color: '#ffffff' }
          : { fontWeight: 'bold' as const, fontSize: 58, color: '#ffffff' }
    return {
      ...item,
      ...presetStyle,
      textRole: 'caption',
      transform: {
        ...item.transform,
        y: DEFAULT_PROJECT_HEIGHT * 0.32,
      },
    }
  })
  addItems(captions)
  return captions.length
}
