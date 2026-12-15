import { describe, expect, it } from 'vitest'
import {
  parseEffectPresetFile,
  parseTextStylePresetPack,
  parseTransitionPresetFile,
} from './caption-preset-files'

describe('parseTextStylePresetPack', () => {
  it('accepts a style pack and ignores unsafe or malformed entries', () => {
    const presets = parseTextStylePresetPack({
      type: 'freecut-text-style-pack',
      version: 1,
      presets: [
        { name: 'Bold', style: { fontWeight: 'bold', color: '#ffcc00' } },
        { name: 'Invalid', style: { fontSize: 'large' } },
      ],
    })

    expect(presets).toEqual([{ name: 'Bold', style: { fontWeight: 'bold', color: '#ffcc00' } }])
    expect(() => parseTextStylePresetPack({ presets: [] })).toThrow(/No valid text styles/)
  })
})

describe('parseEffectPresetFile', () => {
  it('accepts effect-only files and rejects invalid effect definitions', () => {
    const preset = parseEffectPresetFile({
      type: 'freecut-effect-preset',
      version: 1,
      name: 'Soft blur',
      effects: [
        { type: 'gpu-effect', gpuEffectType: 'gpu-blur', params: { amount: 0.4 } },
        { type: 'gpu-effect', gpuEffectType: 'gpu-invalid', params: { amount: {} } },
      ],
    })

    expect(preset).toMatchObject({
      name: 'Soft blur',
      effects: [{ gpuEffectType: 'gpu-blur', params: { amount: 0.4 } }],
    })
    expect(() => parseEffectPresetFile({ effects: [] })).toThrow(/No valid effects/)
  })
})

describe('parseTransitionPresetFile', () => {
  it('imports a portable transition presentation without clip-specific IDs', () => {
    const preset = parseTransitionPresetFile({
      type: 'freecut-transition-preset',
      version: 1,
      name: 'Blurred cut',
      transition: {
        presentation: 'blurDissolve',
        timing: 'ease-in-out',
        direction: 'from-left',
        alignment: 0.4,
        properties: { blur: 0.7, tint: [0.2, 0.3, 0.4] },
      },
    })

    expect(preset).toEqual({
      name: 'Blurred cut',
      transition: {
        presentation: 'blurDissolve',
        timing: 'ease-in-out',
        direction: 'from-left',
        alignment: 0.4,
        properties: { blur: 0.7, tint: [0.2, 0.3, 0.4] },
      },
    })
    expect(() =>
      parseTransitionPresetFile({
        presentation: 'fade',
        timing: 'spring',
      }),
    ).toThrow(/timing value is invalid/)
  })
})
