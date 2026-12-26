import { prefersReducedMotion } from '@/lib/media'
import { triggerHaptic, type HapticPattern } from './bindings'
import { hasNativeWailsBridge } from './runtime'

let sharedAudioCtx: AudioContext | null = null

export function triggerDetent(pattern: HapticPattern, enabled: boolean): void {
  if (!enabled || prefersReducedMotion() || !hasNativeWailsBridge()) {
    return
  }
  void triggerHaptic(pattern).catch((err: unknown) => {
    console.debug('triggerHaptic skipped', err)
  })
}

export function playSubtleClick(enabled: boolean): void {
  if (!enabled || prefersReducedMotion() || typeof window === 'undefined') {
    return
  }
  const AudioCtx =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) {
    return
  }
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx()
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch((err: unknown) => console.debug('AudioContext resume skipped', err))
    }
    const now = sharedAudioCtx.currentTime
    const osc = sharedAudioCtx.createOscillator()
    const gain = sharedAudioCtx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(1180, now)
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.018)
    gain.gain.setValueAtTime(0.025, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02)
    osc.connect(gain)
    gain.connect(sharedAudioCtx.destination)
    osc.start(now)
    osc.stop(now + 0.022)
  } catch (err) {
    console.debug('subtle click skipped', err)
  }
}
