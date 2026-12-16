import { memo } from 'react'
import { AiPanel } from './ai-panel'
import { AiDirectorPanel } from './ai-director-panel'

/** AI timeline controls alongside the existing audio generation tools. */
export const AiTab = memo(function AiTab() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <AiDirectorPanel />
      <div className="min-h-0 flex-1 overflow-hidden">
        <AiPanel />
      </div>
    </div>
  )
})
