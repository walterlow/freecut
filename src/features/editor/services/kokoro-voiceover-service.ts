export interface KokoroVoiceoverOptions {
  endpoint: string
  text: string
  voice: string
  speed: number
}

function getAudioExtension(contentType: string): 'wav' | 'mp3' {
  return contentType.includes('mpeg') || contentType.includes('mp3') ? 'mp3' : 'wav'
}

export async function generateKokoroVoiceover({
  endpoint,
  text,
  voice,
  speed,
}: KokoroVoiceoverOptions): Promise<File> {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new Error('Enter a valid Kokoro endpoint URL.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Kokoro endpoint must use HTTP or HTTPS.')
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'kokoro',
      input: text,
      voice,
      speed,
      response_format: 'wav',
    }),
  })

  if (!response.ok) {
    const detail = (await response.text()).trim()
    throw new Error(
      detail
        ? `Kokoro request failed (${response.status}): ${detail}`
        : `Kokoro request failed with status ${response.status}.`,
    )
  }

  const blob = await response.blob()
  if (blob.size === 0) {
    throw new Error('Kokoro returned an empty audio file.')
  }

  const extension = getAudioExtension(response.headers.get('content-type') ?? blob.type)
  return new File([blob], `kokoro-voiceover-${Date.now()}.${extension}`, {
    type: blob.type || (extension === 'mp3' ? 'audio/mpeg' : 'audio/wav'),
  })
}
