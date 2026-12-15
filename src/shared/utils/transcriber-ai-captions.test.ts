import { describe, expect, it } from 'vitest'
import { parseTranscriberCaptionFile, parseTranscriberCaptionJson } from './transcriber-ai-captions'

describe('parseTranscriberCaptionFile', () => {
  it('parses SRT and VTT cues with their millisecond timestamps', () => {
    const srt = parseTranscriberCaptionFile(
      'captions.srt',
      '1\n00:00:01,040 --> 00:00:02,080\nHello\n',
    )
    const vtt = parseTranscriberCaptionFile(
      'captions.vtt',
      'WEBVTT\n\n00:00:01.040 --> 00:00:02.080\nHello\n',
    )

    expect(srt.captions[0]).toMatchObject({ start: 1.04, end: 2.08, text: 'Hello' })
    expect(vtt.captions[0]).toMatchObject({ start: 1.04, end: 2.08, text: 'Hello' })
  })

  it('parses sorted timestamped JSON and preserves optional word timings', () => {
    const parsed = parseTranscriberCaptionJson([
      { start: 2, end: 3, text: 'later' },
      {
        start: 0.1,
        end: 1.25,
        text: 'hello world',
        words: [
          { start: 0.65, end: 1.25, text: 'world' },
          { start: 0.1, end: 0.6, text: 'hello' },
        ],
      },
    ])

    expect(parsed.captions[0]).toMatchObject({
      start: 0.1,
      end: 1.25,
      words: [
        { start: 0.1, end: 0.6, text: 'hello' },
        { start: 0.65, end: 1.25, text: 'world' },
      ],
    })
    expect(parsed.captions[1]?.text).toBe('later')
  })

  it('reports and skips invalid JSON segments while rejecting unsupported files', () => {
    const parsed = parseTranscriberCaptionJson([
      { start: 1, end: 1, text: 'zero duration' },
      { start: 1, end: 2, text: ' valid ' },
    ])

    expect(parsed.captions).toHaveLength(1)
    expect(parsed.warnings).toHaveLength(1)
    expect(() => parseTranscriberCaptionFile('captions.ass', '')).toThrow(/\.srt, \.vtt/)
    expect(() => parseTranscriberCaptionFile('captions.json', '{')).toThrow()
  })
})
