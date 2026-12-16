import { useMemo, useState, type FormEvent } from 'react'
import { ChevronDown, Settings2, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useItemsStore, useTimelineSettingsStore } from '@/features/editor/deps/timeline-store'
import { useMediaLibraryStore } from '@/features/editor/deps/media-library'
import {
  getAiDirectorSettings,
  requestAiDirectorCommand,
  saveAiDirectorSettings,
  type AiDirectorProvider,
  type AiDirectorSettings,
} from '../services/ai-director-service'
import {
  applyEffectToClips,
  batchAddCaptions,
  batchArrangeMedia,
} from '../utils/ai-director-macros'

interface ChatMessage {
  role: 'user' | 'assistant'
  text: string
}

const CLOUD_DEFAULTS: Record<
  Exclude<AiDirectorProvider, 'local'>,
  { baseUrl: string; model: string }
> = {
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.0-flash',
  },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.1-8b-instant',
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.0-flash-001',
  },
}

function providerName(provider: AiDirectorProvider): string {
  return {
    local: 'Local OpenAI-compatible',
    gemini: 'Gemini',
    openai: 'OpenAI-compatible',
    groq: 'Groq',
    openrouter: 'OpenRouter',
  }[provider]
}

async function applyCommand(
  command: Awaited<ReturnType<typeof requestAiDirectorCommand>>,
  clipIds: string[],
): Promise<string> {
  if (command.action === 'batchArrangeMedia') {
    const count = await batchArrangeMedia(command)
    return `Arranged ${count} clip${count === 1 ? '' : 's'} sequentially on the main video track.`
  }
  if (command.action === 'applyEffectToClips') {
    const unknownIds = command.clipIds.filter((id) => !clipIds.includes(id))
    if (unknownIds.length > 0)
      throw new Error('The command referenced clips that are not on this timeline.')
    const count = applyEffectToClips(command)
    return `Applied effects to ${count} clip${count === 1 ? '' : 's'}.`
  }
  const count = batchAddCaptions(command)
  return `Added ${count} caption${count === 1 ? '' : 's'} to a new caption track.`
}

export function AiDirectorPanel() {
  const items = useItemsStore((state) => state.items)
  const fps = useTimelineSettingsStore((state) => state.fps)
  const mediaItems = useMediaLibraryStore((state) => state.mediaItems)
  const [open, setOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState<AiDirectorSettings>(() => getAiDirectorSettings())
  const [draftSettings, setDraftSettings] = useState<AiDirectorSettings>(settings)
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('Ready. Describe a timeline edit to begin.')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const clips = useMemo(
    () => items.filter((item) => item.type === 'video' || item.type === 'image'),
    [items],
  )
  const importedMedia = useMemo(
    () =>
      mediaItems.filter(
        (media) => media.mimeType.startsWith('video/') || media.mimeType.startsWith('image/'),
      ),
    [mediaItems],
  )
  const durationSec = useMemo(
    () => clips.reduce((end, item) => Math.max(end, (item.from + item.durationInFrames) / fps), 0),
    [clips, fps],
  )

  const openSettings = () => {
    setDraftSettings(settings)
    setSettingsOpen(true)
  }

  const saveSettings = () => {
    try {
      saveAiDirectorSettings(draftSettings)
      setSettings(draftSettings)
      setSettingsOpen(false)
      setStatus(`Using ${providerName(draftSettings.provider)}.`)
    } catch (error) {
      setStatus(
        error instanceof Error
          ? `Settings could not be saved: ${error.message}`
          : 'Settings could not be saved.',
      )
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const userPrompt = prompt.trim()
    if (!userPrompt || busy) return
    const clipSummary = clips.map((clip) => `${clip.id} (${clip.label})`).join(', ')
    const systemPrompt = [
      'You are an AI Director for a video timeline.',
      `Current timeline: ${clips.length} video/image clips, approximately ${durationSec.toFixed(1)} seconds. Imported video/image assets: ${importedMedia.length}.`,
      'Return exactly one JSON object with no markdown and no additional keys.',
      'Allowed actions:',
      '{"action":"batchArrangeMedia","clipDurationSec":number,"transitionType":"none"|"crossfade","zoomEffect":boolean,"shakeEffect":boolean}',
      '{"action":"applyEffectToClips","clipIds":string[],"zoomIntensity":number 0..1,"shakeIntensity":number 0..1}',
      '{"action":"batchAddCaptions","lines":string[],"stylePreset":"clean"|"bold"|"cinematic"}',
    ].join('\n')
    const mediaSummary = importedMedia.map((media) => media.fileName).join(', ')
    const completeUserPrompt = `${userPrompt}\nAvailable timeline clips: ${clipSummary || '(none)'}. Imported media: ${mediaSummary || '(none)'}.`
    setMessages((current) => [...current, { role: 'user', text: userPrompt }])
    setPrompt('')
    setBusy(true)
    setStatus(`Sending request to ${providerName(settings.provider)}…`)
    try {
      const command = await requestAiDirectorCommand(settings, systemPrompt, completeUserPrompt)
      const result = await applyCommand(
        command,
        clips.map((clip) => clip.id),
      )
      setMessages((current) => [...current, { role: 'assistant', text: result }])
      setStatus(result)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI Director request failed.'
      setMessages((current) => [
        ...current,
        { role: 'assistant', text: `Could not apply edit: ${message}` },
      ])
      setStatus(`Could not apply edit: ${message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="shrink-0 border-b border-border">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center gap-1 px-3 py-2">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md text-left text-sm font-semibold hover:text-foreground"
              aria-expanded={open}
            >
              <Sparkles className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">AI Director</span>
              <ChevronDown
                className={`ml-auto h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
              />
            </button>
          </CollapsibleTrigger>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-10 w-10 shrink-0"
            aria-label="AI Director settings"
            onClick={openSettings}
          >
            <Settings2 className="h-4 w-4" />
          </Button>
        </div>
        <CollapsibleContent>
          <div className="flex max-h-[45vh] min-h-0 flex-col gap-2 px-3 pb-3">
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto rounded-md bg-muted/30 p-2 text-xs">
              {messages.length === 0 ? (
                <p className="text-muted-foreground">
                  Control clips, effects, and captions with a local model or your own API key.
                </p>
              ) : (
                messages.map((message, index) => (
                  <p
                    key={`${index}-${message.role}`}
                    className={message.role === 'user' ? 'text-foreground' : 'text-primary'}
                  >
                    <span className="font-semibold">
                      {message.role === 'user' ? 'You' : 'AI Director'}:
                    </span>{' '}
                    {message.text}
                  </p>
                ))
              )}
            </div>
            <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
              {status}
            </p>
            <form onSubmit={handleSubmit} className="flex flex-col gap-2">
              <Textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Arrange my clips with a gentle zoom…"
                rows={2}
                className="min-h-16 resize-y text-sm"
                aria-label="Describe a timeline edit"
              />
              <Button type="submit" disabled={busy || !prompt.trim()} className="min-h-10 w-full">
                {busy ? 'Working…' : 'Apply timeline edit'}
              </Button>
            </form>
          </div>
        </CollapsibleContent>
      </Collapsible>

      <AiDirectorSettingsDialog
        open={settingsOpen}
        settings={draftSettings}
        onOpenChange={setSettingsOpen}
        onSettingsChange={setDraftSettings}
        onSave={saveSettings}
      />
    </section>
  )
}

function AiDirectorSettingsDialog({
  open,
  settings,
  onOpenChange,
  onSettingsChange,
  onSave,
}: {
  open: boolean
  settings: AiDirectorSettings
  onOpenChange: (open: boolean) => void
  onSettingsChange: (settings: AiDirectorSettings) => void
  onSave: () => void
}) {
  const set = <K extends keyof AiDirectorSettings>(key: K, value: AiDirectorSettings[K]) =>
    onSettingsChange({ ...settings, [key]: value })

  const changeProvider = (provider: AiDirectorProvider) => {
    if (provider === 'local') {
      onSettingsChange({ ...settings, provider })
      return
    }
    const defaults = CLOUD_DEFAULTS[provider]
    onSettingsChange({
      ...settings,
      provider,
      cloudBaseUrl: defaults.baseUrl,
      cloudModel: defaults.model,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>AI Director settings</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Provider</span>
            <select
              className="h-10 w-full rounded-md border border-input bg-background px-3"
              value={settings.provider}
              onChange={(event) => changeProvider(event.target.value as AiDirectorProvider)}
            >
              <option value="local">Local LLM</option>
              <option value="gemini">Gemini</option>
              <option value="openai">OpenAI-compatible</option>
              <option value="groq">Groq</option>
              <option value="openrouter">OpenRouter</option>
            </select>
          </label>

          {settings.provider === 'local' ? (
            <>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">OpenAI-compatible endpoint</span>
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3"
                  type="url"
                  value={settings.localEndpoint}
                  onChange={(event) => set('localEndpoint', event.target.value)}
                  placeholder="http://127.0.0.1:8080/v1/chat/completions"
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Model name</span>
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3"
                  value={settings.localModel}
                  onChange={(event) => set('localModel', event.target.value)}
                  placeholder="gemma-3-1b-it-Q4"
                />
              </label>
              <p className="text-xs text-muted-foreground">
                An injected Android WebView bridge (AndroidLLM.generate) is used automatically when
                available.
              </p>
            </>
          ) : (
            <>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Base URL</span>
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3"
                  type="url"
                  value={settings.cloudBaseUrl}
                  onChange={(event) => set('cloudBaseUrl', event.target.value)}
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Model ID</span>
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3"
                  value={settings.cloudModel}
                  onChange={(event) => set('cloudModel', event.target.value)}
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">API key</span>
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3"
                  type="password"
                  autoComplete="off"
                  value={settings.apiKey}
                  onChange={(event) => set('apiKey', event.target.value)}
                />
              </label>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="button" className="min-h-10" onClick={onSave}>
              Save settings
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
