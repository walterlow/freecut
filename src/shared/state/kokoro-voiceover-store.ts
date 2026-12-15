import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const DEFAULT_KOKORO_ENDPOINT = 'http://127.0.0.1:8880/v1/audio/speech'
export const DEFAULT_KOKORO_VOICE = 'af_heart'
export const KOKORO_VOICEOVER_SPEED_RANGE = { min: 0.5, max: 2 } as const

interface KokoroVoiceoverState {
  endpoint: string
  voice: string
  speed: number
  setEndpoint: (endpoint: string) => void
  setVoice: (voice: string) => void
  setSpeed: (speed: number) => void
}

export const useKokoroVoiceoverStore = create<KokoroVoiceoverState>()(
  persist(
    (set) => ({
      endpoint: DEFAULT_KOKORO_ENDPOINT,
      voice: DEFAULT_KOKORO_VOICE,
      speed: 1,
      setEndpoint: (endpoint) => set({ endpoint }),
      setVoice: (voice) => set({ voice }),
      setSpeed: (speed) =>
        set({
          speed: Number.isFinite(speed)
            ? Math.min(
                KOKORO_VOICEOVER_SPEED_RANGE.max,
                Math.max(KOKORO_VOICEOVER_SPEED_RANGE.min, speed),
              )
            : 1,
        }),
    }),
    {
      name: 'freecut-kokoro-voiceover',
      partialize: ({ endpoint, voice, speed }) => ({ endpoint, voice, speed }),
    },
  ),
)
