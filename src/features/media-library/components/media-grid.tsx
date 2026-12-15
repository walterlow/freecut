import { useState, useMemo, useRef, useEffect, useCallback, memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Upload, AlertTriangle } from 'lucide-react'
import { createLogger } from '@/shared/logging/logger'

const logger = createLogger('MediaGrid')
import { GridMediaCard, ListMediaCard } from './media-card'
import { useMediaLibraryStore, useFilteredMediaItems } from '../stores/media-library-store'
import type { MediaMetadata } from '@/types/storage'
import {
  getMediaDeletionImpact,
  removeProjectItems,
  saveTimeline,
} from '@/features/media-library/deps/timeline-stores'
import { useEditorStore } from '@/shared/state/editor'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

import { GRID_MIN_SIZE_PX, GRID_GAP_BY_SIZE } from './media-grid-constants'
import {
  showMediaFilePicker,
  getSupportedMediaFormatLabels,
  hasMediaFilePickerSupport,
} from '@/features/media-library/utils/media-file-picker'

interface MediaGridProps {
  onMediaSelect?: (mediaId: string) => void
  /** Grid item size (1 = largest, 5 = smallest) */
  itemSize?: number
  /** When provided, renders these items instead of pulling from the store */
  items?: MediaMetadata[]
}

interface MediaGridBaseProps extends MediaGridProps {
  layout: 'grid' | 'list'
}

export const GridMediaGrid = memo(function GridMediaGrid(props: MediaGridProps) {
  return <MediaGridBase {...props} layout="grid" />
})

export const ListMediaGrid = memo(function ListMediaGrid(props: MediaGridProps) {
  return <MediaGridBase {...props} layout="list" />
})

const MediaGridBase = memo(function MediaGridBase({
  onMediaSelect,
  layout,
  itemSize = 3,
  items,
}: MediaGridBaseProps) {
  const { t } = useTranslation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [mediaIdsToDelete, setMediaIdsToDelete] = useState<string[]>([])
  const lastSelectedIdRef = useRef<string | null>(null)

  const allFilteredItems = useFilteredMediaItems()
  const filteredItems = items ?? allFilteredItems
  const filteredItemsRef = useRef(filteredItems)
  const isLoading = useMediaLibraryStore((s) => s.isLoading)
  const selectedMediaIds = useMediaLibraryStore((s) => s.selectedMediaIds)
  const brokenMediaIds = useMediaLibraryStore((s) => s.brokenMediaIds)
  const deleteMedia = useMediaLibraryStore((s) => s.deleteMedia)
  const deleteMediaBatch = useMediaLibraryStore((s) => s.deleteMediaBatch)
  const relinkMedia = useMediaLibraryStore((s) => s.relinkMedia)
  const importMedia = useMediaLibraryStore((s) => s.importMedia)
  const importFiles = useMediaLibraryStore((s) => s.importFiles)
  const setSourcePreviewMediaId = useEditorStore((s) => s.setSourcePreviewMediaId)
  const selectedMediaIdSet = useMemo(() => new Set(selectedMediaIds), [selectedMediaIds])
  const brokenMediaIdSet = useMemo(() => new Set(brokenMediaIds), [brokenMediaIds])

  useEffect(() => {
    filteredItemsRef.current = filteredItems
  }, [filteredItems])

  const affectedMediaImpact = useMemo(
    () =>
      mediaIdsToDelete.length > 0
        ? getMediaDeletionImpact(mediaIdsToDelete)
        : { itemIds: [], rootReferenceCount: 0, nestedReferenceCount: 0, totalReferenceCount: 0 },
    [mediaIdsToDelete],
  )

  const handleCardSelect = useCallback(
    (mediaId: string, event?: React.MouseEvent) => {
      const currentFilteredItems = filteredItemsRef.current
      const mediaStore = useMediaLibraryStore.getState()

      // Shift click: select range from last selected item to this item
      if (event?.shiftKey && lastSelectedIdRef.current) {
        const lastIndex = currentFilteredItems.findIndex(
          (item) => item.id === lastSelectedIdRef.current,
        )
        const currentIndex = currentFilteredItems.findIndex((item) => item.id === mediaId)

        if (lastIndex !== -1 && currentIndex !== -1) {
          const startIndex = Math.min(lastIndex, currentIndex)
          const endIndex = Math.max(lastIndex, currentIndex)
          const rangeIds = currentFilteredItems
            .slice(startIndex, endIndex + 1)
            .map((item) => item.id)

          // If Ctrl/Cmd is also held, add range to existing selection
          if (event.ctrlKey || event.metaKey) {
            const newSelection = [...new Set([...mediaStore.selectedMediaIds, ...rangeIds])]
            mediaStore.setSelection({
              mediaIds: newSelection,
              compositionIds: mediaStore.selectedCompositionIds,
            })
          } else {
            // Replace selection with range
            mediaStore.setSelection({ mediaIds: rangeIds, compositionIds: [] })
          }
        }
      } else if (event?.ctrlKey || event?.metaKey) {
        // Ctrl/Cmd click: toggle selection (add/remove from current selection)
        mediaStore.toggleMediaSelection(mediaId)
        lastSelectedIdRef.current = mediaId
      } else {
        // Normal click: select only this item (clear others)
        mediaStore.setSelection({ mediaIds: [mediaId], compositionIds: [] })
        lastSelectedIdRef.current = mediaId
      }
      onMediaSelect?.(mediaId)
    },
    [onMediaSelect],
  )

  // Show delete confirmation dialog (called from MediaCard)
  const handleCardDelete = useCallback((mediaIds: string[]) => {
    if (mediaIds.length === 0) return
    setMediaIdsToDelete(mediaIds)
    setShowDeleteDialog(true)
  }, [])

  // Actually delete after confirmation
  const handleConfirmDelete = async () => {
    if (mediaIdsToDelete.length === 0) return

    setShowDeleteDialog(false)
    try {
      // First remove timeline items that reference this media
      if (affectedMediaImpact.itemIds.length > 0) {
        const removedTimelineReferences = removeProjectItems(affectedMediaImpact.itemIds)
        const currentProjectId = useMediaLibraryStore.getState().currentProjectId
        if (removedTimelineReferences && currentProjectId) {
          await saveTimeline(currentProjectId)
        }
      }

      // Then delete the media from the library
      if (mediaIdsToDelete.length === 1) {
        await deleteMedia(mediaIdsToDelete[0]!)
      } else {
        await deleteMediaBatch(mediaIdsToDelete)
      }
    } catch (error) {
      logger.error('Failed to delete media:', error)
      // Error is already set in store
    } finally {
      setMediaIdsToDelete([])
    }
  }

  const handleCancelDelete = useCallback(() => {
    setShowDeleteDialog(false)
    setMediaIdsToDelete([])
  }, [])

  // Handle relinking a broken media file
  const handleRelink = useCallback(
    async (mediaId: string) => {
      try {
        const handles = await showMediaFilePicker({ multiple: false })

        const handle = handles[0]
        if (!handle) return

        await relinkMedia(mediaId, handle)
      } catch (error) {
        // User cancelled - ignore AbortError
        if (error instanceof Error && error.name !== 'AbortError') {
          logger.error('Failed to relink media:', error)
        }
      }
    },
    [relinkMedia],
  )

  // Handle click on empty state to open file picker
  const handleEmptyStateClick = useCallback(async () => {
    if (!hasMediaFilePickerSupport()) {
      fileInputRef.current?.click()
      return
    }
    try {
      await importMedia()
    } catch (error) {
      logger.error('Import failed:', error)
    }
  }, [importMedia])

  const cardHandlersById = useMemo(
    () =>
      new Map(
        filteredItems.map((media) => [
          media.id,
          {
            onSelect: (event: React.MouseEvent) => handleCardSelect(media.id, event),
            onDoubleClick: () => setSourcePreviewMediaId(media.id),
            onDelete: (mediaIds: string[]) => handleCardDelete(mediaIds),
            onRelink: () => {
              void handleRelink(media.id)
            },
          },
        ]),
      ),
    [filteredItems, handleCardDelete, handleCardSelect, handleRelink, setSourcePreviewMediaId],
  )

  // Main container with dropzone functionality
  return (
    <div>
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,image/*,.lottie,application/lottie+json"
        multiple
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          void importFiles(files).catch((error) => {
            logger.error('File input import failed:', error)
          })
        }}
      />
      {/* Content */}
      {!items && isLoading ? (
        <div className="flex items-center justify-center py-24">
          <div className="flex flex-col items-center gap-4">
            <div className="relative">
              <Loader2 className="w-12 h-12 animate-spin text-primary" />
              <div className="absolute inset-0 w-12 h-12 rounded-full border-2 border-primary/20 animate-pulse" />
            </div>
            <div className="text-center">
              <p className="text-sm font-mono text-foreground tracking-wider mb-1">
                {t('media.grid.loadingTitle')}
              </p>
              <p className="text-xs text-muted-foreground font-mono">
                {t('media.grid.loadingSubtitle')}
              </p>
            </div>
          </div>
        </div>
      ) : !items && filteredItems.length === 0 ? (
        <div className="flex items-center justify-center py-24">
          <button
            type="button"
            className="text-center max-w-md rounded-xl border border-dashed border-border/80 p-6 transition-colors hover:border-primary/60 hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            onClick={handleEmptyStateClick}
          >
            <div className="w-20 h-20 mx-auto mb-6 rounded-full border-2 border-dashed border-border flex items-center justify-center bg-secondary transition-colors">
              <Upload className="w-10 h-10 text-muted-foreground" />
            </div>
            <p className="text-base font-bold text-foreground mb-2 tracking-wide">
              {t('media.grid.emptyTitle')}
            </p>
            <p className="text-sm text-muted-foreground font-light mb-4">
              {t('media.grid.emptyHint')}
            </p>
            <span className="inline-flex items-center justify-center rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground mb-4">
              {t('media.grid.importButton')}
            </span>
            <div className="flex flex-wrap justify-center gap-2">
              {getSupportedMediaFormatLabels().map((label) => (
                <span
                  key={label}
                  className="px-2 py-0.5 bg-secondary border border-border rounded text-xs font-mono text-muted-foreground"
                >
                  {label}
                </span>
              ))}
            </div>
          </button>
        </div>
      ) : (
        <div
          className={
            layout === 'grid'
              ? `grid ${GRID_GAP_BY_SIZE[itemSize] ?? GRID_GAP_BY_SIZE[3]}`
              : 'space-y-1'
          }
          style={
            layout === 'grid'
              ? {
                  gridTemplateColumns: `repeat(auto-fill, minmax(min(${GRID_MIN_SIZE_PX[itemSize] ?? GRID_MIN_SIZE_PX[3]}px, 100%), 1fr))`,
                }
              : undefined
          }
        >
          {filteredItems.map((media) => {
            const handlers = cardHandlersById.get(media.id)
            const Card = layout === 'grid' ? GridMediaCard : ListMediaCard

            return (
              <div key={media.id} data-media-id={media.id}>
                <Card
                  media={media}
                  selected={selectedMediaIdSet.has(media.id)}
                  isBroken={brokenMediaIdSet.has(media.id)}
                  onSelect={handlers?.onSelect}
                  onDoubleClick={handlers?.onDoubleClick}
                  onDelete={handlers?.onDelete}
                  onRelink={handlers?.onRelink}
                />
              </div>
            )
          })}
        </div>
      )}

      {/* Delete confirmation dialog with timeline warning */}
      <AlertDialog open={showDeleteDialog} onOpenChange={(open) => !open && handleCancelDelete()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {mediaIdsToDelete.length > 1
                ? t('media.deleteDialog.titleMultiple', { count: mediaIdsToDelete.length })
                : t('media.deleteDialog.titleSingle')}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>
                  {mediaIdsToDelete.length > 1
                    ? t('media.deleteDialog.bodyMultiple', { count: mediaIdsToDelete.length })
                    : t('media.deleteDialog.bodySingle', {
                        name:
                          filteredItems.find((m) => m.id === mediaIdsToDelete[0])?.fileName ?? '',
                      })}
                </p>
                {affectedMediaImpact.totalReferenceCount > 0 && (
                  <div className="flex items-start gap-2 p-3 bg-yellow-500/10 border border-yellow-500/30 rounded-md">
                    <AlertTriangle className="w-4 h-4 text-yellow-500 flex-shrink-0 mt-0.5" />
                    <div className="text-sm text-yellow-600 dark:text-yellow-400">
                      <p className="font-medium">{t('media.deleteDialog.timelineClipsRemoved')}</p>
                      <p className="text-xs mt-1 text-yellow-600/80 dark:text-yellow-400/80">
                        {t('media.deleteDialog.timelineClipsDetail', {
                          count: affectedMediaImpact.totalReferenceCount,
                        })}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleCancelDelete}>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {affectedMediaImpact.totalReferenceCount > 0
                ? t('media.deleteDialog.confirmWithClips', {
                    count: affectedMediaImpact.totalReferenceCount,
                  })
                : t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
})
