import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateKokoroVoiceover } from './kokoro-voiceover-service'

describe('generateKokoroVoiceover', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends an OpenAI-compatible request and returns the audio file', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Blob(['audio'], { type: 'audio/wav' }), {
        headers: { 'Content-Type': 'audio/wav' },
      }),
    )

    const file = await generateKokoroVoiceover({
      endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
      text: 'Hello there',
      voice: 'af_heart',
      speed: 1.25,
    })

    expect(fetchMock).toHaveBeenCalledWith(
      new URL('http://127.0.0.1:8880/v1/audio/speech'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          model: 'kokoro',
          input: 'Hello there',
          voice: 'af_heart',
          speed: 1.25,
          response_format: 'wav',
        }),
      }),
    )
    expect(file.type).toBe('audio/wav')
    expect(file.name).toMatch(/\.wav$/)
  })

  it('rejects endpoints that do not use HTTP or HTTPS', async () => {
    await expect(
      generateKokoroVoiceover({
        endpoint: 'javascript:alert(1)',
        text: 'Hello',
        voice: 'af_heart',
        speed: 1,
      }),
    ).rejects.toThrow('HTTP or HTTPS')
  })

  it('returns an mp3 file when the endpoint responds with MPEG audio', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Blob(['audio'], { type: 'audio/mpeg' }), {
        headers: { 'Content-Type': 'audio/mpeg' },
      }),
    )
    const mp3 = await generateKokoroVoiceover({
      endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
      text: 'Hello',
      voice: 'af_heart',
      speed: 1,
    })
    expect(mp3.name).toMatch(/\.mp3$/)
    expect(mp3.type).toBe('audio/mpeg')
  })

  it('rejects empty audio', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array()))
    await expect(
      generateKokoroVoiceover({
        endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
        text: 'Hello',
        voice: 'af_heart',
        speed: 1,
      }),
    ).rejects.toThrow('empty audio')
  })

  it('includes the server status in failed request errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 500 }))
    await expect(
      generateKokoroVoiceover({
        endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
        text: 'Hello',
        voice: 'af_heart',
        speed: 1,
      }),
    ).rejects.toThrow('500')
  })
})
