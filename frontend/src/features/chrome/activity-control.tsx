import { Check, CircleX } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack, type Accessor } from 'solid-js'
import { css, cx } from 'styled-system/css'
import { useAppLocale, useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import { Button, Popover, PopoverContent, PopoverTrigger, ProgressBar, ProgressRing } from '@/ui'
import { deriveActivityModel, formatTaskCount, type ActivityTask } from './activity-model'

const SCAN_CHROME_DELAY_MS = 180
const SETTLED_DURATION_MS = 1200

const triggerEnterClass = css({
  opacity: 1,
  transitionProperty: 'opacity, background-color, border-color, color, transform',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  _starting: {
    opacity: 0,
  },
  _motionReduce: {
    transitionProperty: 'opacity, background-color, border-color, color',
  },
})

const pillClass = css({
  h: 'chip',
  px: '2',
  gap: '1.5',
  borderRadius: 'full',
  bg: 'bg.fill',
  borderColor: 'border.hairline',
  color: 'fg.default',
  textStyle: 'meta',
  fontWeight: 'medium',
  _hover: {
    bg: 'bg.raised',
    borderColor: 'border.floatTop',
    color: 'fg.default',
  },
  "&[data-expanded], &[aria-expanded='true']": {
    bg: 'bg.raised',
    borderColor: 'border.floatTop',
    color: 'fg.default',
  },
})

const pillCountClass = css({
  textStyle: 'mono',
  fontVariantNumeric: 'tabular-nums',
  color: 'fg.secondary',
})

const panelHeaderClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  pb: '2',
  mb: '2.5',
  borderBottom: 'hairline',
})

const taskListClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2.5',
})

const taskRowClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1.5',
})

const taskRowHeaderClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  minH: 'swatch',
})

const taskRowMetaClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  flexShrink: 0,
})

const cancelButtonClass = css({
  color: 'fg.muted',
  _hover: {
    color: 'status.reject',
    bg: 'status.rejectSoft',
  },
})

export function ActivityControl() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const locale = useAppLocale()
  const m = useMessages()

  const [open, setOpen] = createSignal(false)
  const [scanIndicatorReady, setScanIndicatorReady] = createSignal(false)
  const [settled, setSettled] = createSignal(false)
  const [settledAsPill, setSettledAsPill] = createSignal(false)

  let settledTimer: ReturnType<typeof setTimeout> | undefined

  const clearSettledTimer = () => {
    if (settledTimer !== undefined) {
      clearTimeout(settledTimer)
      settledTimer = undefined
    }
  }

  onSettled(() => () => clearSettledTimer())

  const scanChromeTrigger = createMemo(
    () => ({ scanning: library.isScanning(), hasTotal: library.scanProgress().total > 0 }),
    {
      equals: (a, b) => a.scanning === b.scanning && a.hasTotal === b.hasTotal,
    },
  )

  createEffect(
    () => scanChromeTrigger(),
    ({ scanning, hasTotal }) => {
      if (!scanning) {
        setScanIndicatorReady(false)
        return
      }
      if (hasTotal) {
        setScanIndicatorReady(true)
        return
      }
      const timer = setTimeout(() => {
        setScanIndicatorReady(true)
      }, SCAN_CHROME_DELAY_MS)
      return () => clearTimeout(timer)
    },
  )

  const scanVisible = () => library.isScanning() && (library.scanProgress().total > 0 || scanIndicatorReady())

  const scanningRootLabels = createMemo(() =>
    library
      .activeRoots()
      .filter((r) => r.scanning)
      .map((r) => r.label.trim())
      .filter((label) => label.length > 0),
  )

  const model = createMemo(() => {
    const exp = library.exportProgress()
    const act = m().activity
    const exportLabel =
      exp.active && exp.queuedJobs > 0
        ? act.exportingQueued(exp.label || act.exportingPhotos, exp.queuedJobs)
        : exp.label
    return deriveActivityModel({
      scanVisible: scanVisible(),
      scanProgress: library.scanProgress(),
      scanningRootLabels: scanningRootLabels(),
      prewarm: library.prewarm(),
      thumbhashProgress: library.thumbhashProgress(),
      isCompact: workspace.isCompact(),
      locale: locale(),
      exportTask: exp.active
        ? {
            active: true,
            completed: exp.completed,
            total: exp.total,
            label: exportLabel,
          }
        : null,
    })
  })

  let prevLibUUID = untrack(() => library.activeLibraryUUID())
  let prevHadForeground = false
  let prevScanActive = false
  let prevManualPrewarmActive = false
  let prevExportActive = false
  let baselineCancelSeq = untrack(() => library.prewarmCancelSeq())
  let baselineExportCancelSeq = untrack(() => library.exportCancelSeq())
  let baselineScanOutcomeSeq = untrack(() => library.lastScanOutcome().seq)
  let baselineExportOutcomeSeq = untrack(() => library.lastExportOutcome().seq)

  createEffect(
    () => ({
      libUUID: library.activeLibraryUUID(),
      hasForeground: model().hasForeground,
      hasBackground: model().hasBackground,
      rawScanning: library.isScanning(),
      scanActive: scanVisible(),
      manualPrewarmActive: library.prewarm().active && library.prewarm().manual,
      exportActive: library.exportProgress().active,
      isCompact: workspace.isCompact(),
      isOpen: open(),
      cancelSeq: library.prewarmCancelSeq(),
      exportCancelSeq: library.exportCancelSeq(),
      scanOutcome: library.lastScanOutcome(),
      exportOutcome: library.lastExportOutcome(),
    }),
    (cur) => {
      if (cur.libUUID !== prevLibUUID) {
        clearSettledTimer()
        setSettled(false)
        prevLibUUID = cur.libUUID
        prevHadForeground = cur.hasForeground
        prevScanActive = cur.scanActive
        prevManualPrewarmActive = cur.manualPrewarmActive
        prevExportActive = cur.exportActive
        baselineCancelSeq = cur.cancelSeq
        baselineExportCancelSeq = cur.exportCancelSeq
        baselineScanOutcomeSeq = cur.scanOutcome.seq
        baselineExportOutcomeSeq = cur.exportOutcome.seq
        return
      }

      if (cur.hasForeground) {
        clearSettledTimer()
        setSettled(false)
        if (prevScanActive && !cur.scanActive) {
          baselineScanOutcomeSeq = cur.scanOutcome.seq
        }
        if (prevManualPrewarmActive && !cur.manualPrewarmActive) {
          baselineCancelSeq = cur.cancelSeq
        }
        if (prevExportActive && !cur.exportActive) {
          baselineExportOutcomeSeq = cur.exportOutcome.seq
          baselineExportCancelSeq = cur.exportCancelSeq
        }
        prevHadForeground = true
        prevScanActive = cur.scanActive
        prevManualPrewarmActive = cur.manualPrewarmActive
        prevExportActive = cur.exportActive
        return
      }

      if (cur.isOpen || cur.hasBackground || cur.rawScanning) {
        clearSettledTimer()
        setSettled(false)
      }

      if (prevHadForeground) {
        const prewarmCanceled = prevManualPrewarmActive && cur.cancelSeq !== baselineCancelSeq
        const scanErroredOrCanceled =
          prevScanActive && cur.scanOutcome.seq !== baselineScanOutcomeSeq && !cur.scanOutcome.ok
        const exportErroredOrCanceled =
          prevExportActive &&
          (cur.exportCancelSeq !== baselineExportCancelSeq ||
            (cur.exportOutcome.seq !== baselineExportOutcomeSeq && !cur.exportOutcome.ok))

        baselineCancelSeq = cur.cancelSeq
        baselineExportCancelSeq = cur.exportCancelSeq
        baselineScanOutcomeSeq = cur.scanOutcome.seq
        baselineExportOutcomeSeq = cur.exportOutcome.seq
        prevHadForeground = false
        prevScanActive = false
        prevManualPrewarmActive = false
        prevExportActive = false

        if (
          !prewarmCanceled &&
          !scanErroredOrCanceled &&
          !exportErroredOrCanceled &&
          !cur.hasBackground &&
          !cur.isOpen
        ) {
          clearSettledTimer()
          setSettledAsPill(!cur.isCompact)
          setSettled(true)
          settledTimer = setTimeout(() => {
            settledTimer = undefined
            setSettled(false)
          }, SETTLED_DURATION_MS)
        }
        return
      }

      baselineCancelSeq = cur.cancelSeq
      baselineExportCancelSeq = cur.exportCancelSeq
      baselineScanOutcomeSeq = cur.scanOutcome.seq
      baselineExportOutcomeSeq = cur.exportOutcome.seq
      prevScanActive = false
      prevManualPrewarmActive = false
      prevExportActive = false
    },
  )

  const visible = () => model().hasActive || settled() || open()

  const isPillMode = () => {
    if (settled()) {
      return settledAsPill()
    }
    if (model().hasActive) {
      return model().triggerMode === 'pill'
    }
    return false
  }

  const activityMode = () => {
    if (settled()) {
      return settledAsPill() ? 'settled-pill' : 'settled-ring'
    }
    if (model().hasActive) {
      return model().triggerMode
    }
    return 'ring'
  }

  const renderTaskCount = (task: ActivityTask) => {
    if (task.indeterminate) {
      return task.id === 'scan' ? m().activity.indeterminateScan : m().activity.indeterminatePrepare
    }
    return formatTaskCount(task.completed, task.total, locale())
  }

  const renderTaskRow = (task: Accessor<ActivityTask>, isBackground: boolean) => (
    <div class={taskRowClass} data-task-id={task().id} data-task-tier={task().tier}>
      <div class={taskRowHeaderClass}>
        <span
          title={task().label}
          class={css({
            textStyle: isBackground ? 'meta' : 'control',
            color: isBackground ? 'fg.secondary' : 'fg.default',
            minW: '0',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          })}
        >
          {task().label}
        </span>
        <div class={taskRowMetaClass}>
          <span
            class={css({
              textStyle: 'mono',
              color: isBackground ? 'fg.muted' : 'fg.secondary',
              whiteSpace: 'nowrap',
            })}
          >
            {renderTaskCount(task())}
          </span>
          <Show when={task().cancellable}>
            <Button
              variant="ghost"
              size="iconXs"
              class={cancelButtonClass}
              aria-label={task().id === 'export' ? m().activity.cancelExport : m().activity.cancelThumbs}
              title={task().id === 'export' ? m().activity.cancelExport : m().activity.cancelThumbs}
              onClick={() => {
                if (task().id === 'export') {
                  library.cancelExport()
                } else if (task().id === 'prewarm') {
                  library.cancelPrewarm()
                }
              }}
            >
              <CircleX size={13} />
            </Button>
          </Show>
        </div>
      </div>
      <ProgressBar
        tone={task().tone}
        size={isBackground ? 'sm' : 'md'}
        indeterminate={task().indeterminate}
        value={task().completed}
        maxValue={task().total}
        aria-label={m().activity.progressAria(task().label)}
      />
    </div>
  )

  return (
    <Show when={visible()}>
      <Popover open={open()} onOpenChange={setOpen} placement="bottom-end" gutter={6}>
        <PopoverTrigger
          as={Button}
          variant="ghost"
          size={isPillMode() ? 'sm' : 'iconSm'}
          aria-label={m().activity.title}
          data-activity-mode={activityMode()}
          class={cx(triggerEnterClass, isPillMode() && pillClass)}
        >
          <Show
            when={isPillMode()}
            fallback={
              <Show
                when={settled() || !model().hasActive}
                fallback={
                  <ProgressRing
                    size={15}
                    tone={model().ringTone}
                    value={model().ringRatio * 100}
                    maxValue={100}
                    indeterminate={model().ringIndeterminate}
                  />
                }
              >
                <Check size={14} class={css({ color: 'status.pick' })} />
              </Show>
            }
          >
            <Show
              when={!settled()}
              fallback={
                <>
                  <Check size={13} class={css({ color: 'status.pick', flexShrink: 0 })} />
                  <span>{m().activity.done}</span>
                </>
              }
            >
              <Show when={model().primaryForeground}>
                {(primary) => (
                  <>
                    <ProgressRing
                      size={14}
                      tone={primary().tone}
                      value={primary().completed}
                      maxValue={primary().total}
                      indeterminate={primary().indeterminate}
                    />
                    <span>{primary().indeterminate ? `${primary().shortLabel}…` : primary().shortLabel}</span>
                    <Show when={!primary().indeterminate}>
                      <span class={pillCountClass}>
                        {formatTaskCount(primary().completed, primary().total, locale())}
                      </span>
                    </Show>
                    <Show when={model().extraForegroundCount > 0}>
                      <span class={pillCountClass}>· +{model().extraForegroundCount}</span>
                    </Show>
                  </>
                )}
              </Show>
            </Show>
          </Show>
        </PopoverTrigger>

        <PopoverContent>
          <div class={panelHeaderClass}>
            <span class={css({ textStyle: 'meta', fontWeight: 'medium', color: 'fg.muted' })}>
              {m().activity.title}
            </span>
          </div>

          <Show
            when={model().hasActive}
            fallback={
              <div class={css({ display: 'flex', alignItems: 'center', gap: '2' })}>
                <Check size={14} class={css({ color: 'status.pick', flexShrink: 0 })} />
                <span class={css({ textStyle: 'meta', color: 'fg.muted' })}>{m().activity.allFinished}</span>
              </div>
            }
          >
            <div class={css({ display: 'flex', flexDirection: 'column', gap: '3' })}>
              <Show when={model().foreground.length > 0}>
                <div class={taskListClass}>
                  <For each={model().foreground} keyed={(task) => task.id}>
                    {(task) => renderTaskRow(task, false)}
                  </For>
                </div>
              </Show>

              <Show when={model().background.length > 0}>
                <div
                  class={
                    model().foreground.length > 0
                      ? css({
                          borderTop: 'hairline',
                          pt: '2.5',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '2',
                        })
                      : css({ display: 'flex', flexDirection: 'column', gap: '2' })
                  }
                >
                  <Show when={model().foreground.length > 0}>
                    <span class={css({ textStyle: 'badge', color: 'fg.muted' })}>{m().activity.background}</span>
                  </Show>
                  <div class={taskListClass}>
                    <For each={model().background} keyed={(task) => task.id}>
                      {(task) => renderTaskRow(task, true)}
                    </For>
                  </div>
                </div>
              </Show>
            </div>
          </Show>
        </PopoverContent>
      </Popover>
    </Show>
  )
}
