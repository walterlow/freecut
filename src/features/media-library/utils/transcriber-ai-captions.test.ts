import { describe, expect, it } from 'vitest'
import { buildTranscriberCaptionItems } from './transcriber-ai-captions'

describe('buildTranscriberCaptionItems', () => {
  it('converts caption and word timestamps to exact project frames', () => {
    const items = buildTranscriberCaptionItems({
      captions: [
        {
          id: 'caption-a',
          start: 1.01,
          end: 2.02,
          text: 'hello world',
          words: [
            { start: 1.01, end: 1.5, text: 'hello' },
            { start: 1.5, end: 2.02, text: 'world' },
          ],
        },
      ],
      trackId: 'captions',
      fps: 30,
      canvasWidth: 1920,
      canvasHeight: 1080,
    })

    expect(items[0]).toMatchObject({
      trackId: 'captions',
      from: 30,
      durationInFrames: 31,
      captionWords: [
        { startFrame: 0, endFrame: 15, text: 'hello' },
        { startFrame: 15, endFrame: 30, text: 'world' },
      ],
    })
  })
})
