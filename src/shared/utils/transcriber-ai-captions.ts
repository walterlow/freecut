import { inferSubtitleFormat, parseSrt, parseVtt, type SubtitleCue } from './subtitles'

export interface TranscriberCaptionWord {
  start: number
  end: number
  text: string
}

export interface TranscriberCaption {
  id: string
  start: number
  end: number
  text: string
  words?: TranscriberCaptionWord[]
}

export interface TranscriberCaptionParseResult {
  captions: TranscriberCaption[]
  warnings: string[]
}

export function parseTranscriberCaptionFile(
  fileName: string,
  content: string,
): TranscriberCaptionParseResult {
  const format = inferSubtitleFormat(fileName)
  if (format) {
    const parsed = format === 'srt' ? parseSrt(content) : parseVtt(content)
    return {
      captions: parsed.cues.map(cueToCaption),
      warnings: parsed.warnings,
    }
  }

  if (!fileName.toLowerCase().endsWith('.json')) {
    throw new Error('Choose an .srt, .vtt, or timestamped .json file.')
  }

  return parseTranscriberCaptionJson(JSON.parse(content) as unknown)
}

export function parseTranscriberCaptionJson(value: unknown): TranscriberCaptionParseResult {
  const entries = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.segments)
      ? value.segments
      : null
  if (!entries) {
    throw new Error('Caption JSON must be an array or an object with a segments array.')
  }

  const warnings: string[] = []
  const captions: TranscriberCaption[] = []
  for (const [index, entry] of entries.entries()) {
    if (!isRecord(entry)) {
      warnings.push(`Skipped caption ${index + 1}: expected an object.`)
      continue
    }
    const start = entry.start
    const end = entry.end
    const text = typeof entry.text === 'string' ? entry.text.trim() : ''
    if (
      typeof start !== 'number' ||
      !Number.isFinite(start) ||
      typeof end !== 'number' ||
      !Number.isFinite(end) ||
      end <= Math.max(0, start) ||
      text.length === 0
    ) {
      warnings.push(`Skipped caption ${index + 1}: start, end, and text are invalid.`)
      continue
    }

    const words = Array.isArray(entry.words)
      ? entry.words.flatMap((word, wordIndex) => {
          if (!isRecord(word)) return []
          if (
            typeof word.start !== 'number' ||
            !Number.isFinite(word.start) ||
            typeof word.end !== 'number' ||
            !Number.isFinite(word.end) ||
            word.end <= word.start ||
            typeof word.text !== 'string' ||
            word.text.trim().length === 0
          ) {
            warnings.push(`Skipped invalid word ${wordIndex + 1} in caption ${index + 1}.`)
            return []
          }
          return [{ start: word.start, end: word.end, text: word.text.trim() }]
        })
      : undefined

    captions.push({
      id: `caption-${index + 1}`,
      start: Math.max(0, start),
      end,
      text,
      ...(words && words.length > 0
        ? { words: words.toSorted((left, right) => left.start - right.start) }
        : {}),
    })
  }

  captions.sort((left, right) => left.start - right.start)
  if (captions.length === 0 && entries.length > 0) {
    warnings.push('No valid caption segments were found.')
  }
  return { captions, warnings }
}

function cueToCaption(cue: SubtitleCue): TranscriberCaption {
  return {
    id: cue.id,
    start: cue.startSeconds,
    end: cue.endSeconds,
    text: cue.text,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
