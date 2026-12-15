// @vitest-environment node

import { beforeEach, describe, expect, it } from 'vite-plus/test'
import type { TimelineTrack, VideoItem } from '@/types/timeline'
import { useSelectionStore } from '@/shared/state/selection'
import {
  useItemsStore,
  useKeyframesStore,
  useTimelineCommandStore,
  useTimelineSettingsStore,
  useTransitionsStore,
} from '@/features/editor/deps/timeline-store'
import { batchAddCaptions, batchArrangeMedia } from './ai-director-macros'

const mainVideoTrack: TimelineTrack = {
  id: 'video-track',
  name: 'V1',
  kind: 'video',
  height: 80,
  locked: false,
  visible: true,
  muted: false,
  solo: false,
  order: 0,
  items: [],
}

function video(id: string, from: number): VideoItem {
  return {
    id,
    type: 'video',
    trackId: mainVideoTrack.id,
    from,
    durationInFrames: 90,
    label: `${id}.mp4`,
    src: `blob:${id}`,
  }
}

describe('AI Director timeline macros', () => {
  beforeEach(() => {
    useTimelineCommandStore.getState().clearHistory()
    useTimelineSettingsStore.setState({ fps: 30, isDirty: false })
    useItemsStore.getState().setTracks([mainVideoTrack])
    useItemsStore.getState().setItems([])
    useKeyframesStore.getState().setKeyframes([])
    useTransitionsStore.getState().setTransitions([])
    useSelectionStore.getState().selectItems([])
  })

  it('arranges timeline clips at deterministic frame boundaries', async () => {
    useItemsStore.getState().setItems([video('clip-a', 90), video('clip-b', 240)])

    expect(
      await batchArrangeMedia({
        clipDurationSec: 2,
        transitionType: 'none',
        zoomEffect: false,
        shakeEffect: false,
      }),
    ).toBe(2)
    expect(
      useItemsStore.getState().items.map(({ from, durationInFrames }) => [from, durationInFrames]),
    ).toEqual([
      [0, 60],
      [60, 60],
    ])
  })

  it('adds timed captions to a separate video overlay track', () => {
    expect(batchAddCaptions({ lines: ['Opening', 'Closing'], stylePreset: 'clean' })).toBe(2)
    const captions = useItemsStore.getState().items.filter((item) => item.type === 'text')
    expect(captions.map(({ from, durationInFrames }) => [from, durationInFrames])).toEqual([
      [0, 90],
      [90, 90],
    ])
    expect(captions[0]?.trackId).not.toBe(mainVideoTrack.id)
    expect(captions[0]?.textRole).toBe('caption')
  })
})
