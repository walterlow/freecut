import { describe, expect, it } from 'vite-plus/test'
import { parseAiDirectorCommand } from './ai-director-service'

describe('parseAiDirectorCommand', () => {
  it('accepts a valid deterministic arrange command', () => {
    expect(
      parseAiDirectorCommand(
        '{"action":"batchArrangeMedia","clipDurationSec":4,"transitionType":"crossfade","zoomEffect":true,"shakeEffect":false}',
      ),
    ).toEqual({
      action: 'batchArrangeMedia',
      clipDurationSec: 4,
      transitionType: 'crossfade',
      zoomEffect: true,
      shakeEffect: false,
    })
  })

  it('rejects non-JSON, extra command keys, and invalid clip references', () => {
    expect(() => parseAiDirectorCommand('```json\n{"action":"batchAddCaptions"}\n```')).toThrow()
    expect(() =>
      parseAiDirectorCommand(
        '{"action":"batchArrangeMedia","clipDurationSec":4,"transitionType":"none","zoomEffect":false,"shakeEffect":false,"deleteAll":true}',
      ),
    ).toThrow('Invalid batchArrangeMedia command.')
    expect(() =>
      parseAiDirectorCommand(
        '{"action":"applyEffectToClips","clipIds":[4],"zoomIntensity":0.5,"shakeIntensity":0}',
      ),
    ).toThrow('Invalid applyEffectToClips command.')
  })

  it('accepts caption lines only from the supported style presets', () => {
    expect(
      parseAiDirectorCommand(
        '{"action":"batchAddCaptions","lines":["First line","Second line"],"stylePreset":"bold"}',
      ),
    ).toMatchObject({ action: 'batchAddCaptions', lines: ['First line', 'Second line'] })
    expect(() =>
      parseAiDirectorCommand(
        '{"action":"batchAddCaptions","lines":["Line"],"stylePreset":"custom"}',
      ),
    ).toThrow('Invalid batchAddCaptions command.')
  })
})
