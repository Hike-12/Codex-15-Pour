import type { ScrollFrame } from './scroll'

const glassStart = .8

function createLiquidAudio(context: AudioContext) {
  const master = context.createGain()
  master.gain.value = 0
  master.connect(context.destination)

  const source = context.createBufferSource()
  const fade = 128
  const length = Math.round(context.sampleRate * 2.4) + fade
  const noise = context.createBuffer(1, length, context.sampleRate)
  const samples = noise.getChannelData(0)
  let current = 0
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1
    current = current * .965 + white * .035
    samples[i] = current * .82 + white * .18
  }
  for (let i = 0; i < fade; i++) {
    const t = (i + 1) / fade
    samples[length - fade + i] = samples[length - fade + i] * (1 - t) + samples[i] * t
  }
  source.buffer = noise
  source.loop = true
  source.loopStart = fade / context.sampleRate

  const filter = context.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 590
  filter.Q.value = .67

  const liquid = context.createGain()
  liquid.gain.value = 0
  source.connect(filter).connect(liquid).connect(master)
  source.start()
  let lastSpeed = -1
  let lastFlowing = false

  return {
    context,
    mute(muted: boolean) {
      master.gain.setTargetAtTime(muted ? 0 : .36, context.currentTime, .022)
    },
    flow(velocity: number, flowing: boolean) {
      const speed = Math.round(Math.min(1, Math.abs(velocity)) * 100) / 100
      if (speed === lastSpeed && flowing === lastFlowing) return
      lastSpeed = speed
      lastFlowing = flowing
      const now = context.currentTime
      filter.frequency.setTargetAtTime(510 + speed * 790, now, .085)
      source.playbackRate.setTargetAtTime(.81 + speed * .57, now, .1)
      liquid.gain.setTargetAtTime((flowing ? .055 : 0) + speed * .15, now, .095)
    },
    clink() {
      const now = context.currentTime
      const partials = [
        { hz: 1311, delay: 0, level: .032, tail: .28 },
        { hz: 2129, delay: .022, level: .019, tail: .24 },
        { hz: 3247, delay: .016, level: .009, tail: .17 },
      ]
      for (const { hz, delay, level, tail } of partials) {
        const note = context.createOscillator()
        const envelope = context.createGain()
        const start = now + delay
        note.frequency.setValueAtTime(hz, start)
        envelope.gain.setValueAtTime(.0001, start)
        envelope.gain.exponentialRampToValueAtTime(level, start + .009)
        envelope.gain.exponentialRampToValueAtTime(.0001, start + tail)
        note.connect(envelope).connect(master)
        note.start(start)
        note.stop(start + tail + .01)
      }
    },
  }
}

export function createPourAudio(toggle: HTMLButtonElement) {
  const label = toggle.querySelector('span')!
  const AudioContextClass = window.AudioContext
    ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  toggle.disabled = !AudioContextClass
  let engine: ReturnType<typeof createLiquidAudio> | undefined
  let requested = false
  let enabled = false
  let revision = 0
  let suspendTimer: number | undefined
  let glassReached = false

  function showState(on: boolean) {
    enabled = on
    toggle.setAttribute('aria-pressed', String(on))
    label.textContent = on ? 'on' : 'off'
  }

  async function changeSound() {
    if (!AudioContextClass) return
    const attempt = ++revision
    window.clearTimeout(suspendTimer)
    requested = !requested
    if (!requested) {
      showState(false)
      engine?.mute(true)
      suspendTimer = window.setTimeout(() => {
        if (attempt === revision) void engine?.context.suspend().catch(() => {})
      }, 115)
      return
    }

    try {
      // Resume inside the click, which is required by mobile autoplay policies.
      engine ??= createLiquidAudio(new AudioContextClass())
      await engine.context.resume()
      if (attempt === revision) {
        engine.mute(document.hidden)
        showState(true)
      }
    } catch {
      if (attempt === revision) {
        requested = false
        showState(false)
      }
    }
  }

  function visibilityChanged() {
    if (!enabled || !engine) return
    engine.mute(document.hidden)
    if (!document.hidden && engine.context.state !== 'running') {
      void engine.context.resume().catch(() => {})
    }
  }

  toggle.addEventListener('click', changeSound)
  document.addEventListener('visibilitychange', visibilityChanged)

  return {
    update({ progress, velocity }: ScrollFrame) {
      if (progress < .72) glassReached = false
      if (progress >= glassStart && !glassReached) {
        glassReached = true
        if (enabled && !document.hidden && engine?.context.state === 'running') engine.clink()
      }
      if (enabled && !document.hidden && engine?.context.state === 'running') {
        const flowing = (progress > .035 && progress < .38) || (progress > .82 && progress < .975)
        engine.flow(velocity, flowing)
      }
    },
    dispose() {
      ++revision
      window.clearTimeout(suspendTimer)
      toggle.removeEventListener('click', changeSound)
      document.removeEventListener('visibilitychange', visibilityChanged)
      if (engine && engine.context.state !== 'closed') void engine.context.close().catch(() => {})
    },
  }
}
