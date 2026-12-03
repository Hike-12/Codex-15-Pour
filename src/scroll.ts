import Lenis from 'lenis'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

export interface ScrollFrame {
  progress: number
  velocity: number
  time: number
}

export function createPourScroll(
  runway: HTMLElement,
  reducedMotion: boolean,
  onFrame: (frame: ScrollFrame) => void,
) {
  const lenis = reducedMotion ? null : new Lenis({
    lerp: 0.06,
    wheelMultiplier: 0.75,
    autoRaf: false,
    syncTouch: false,
  })
  lenis?.on('scroll', ScrollTrigger.update)
  gsap.ticker.lagSmoothing(0)

  const trigger = ScrollTrigger.create({
    trigger: runway,
    start: 'top top',
    end: 'bottom bottom',
  })
  let velocity = 0
  let lastScroll = window.scrollY

  const tick = (time: number, deltaMs: number) => {
    lenis?.raf(time * 1000)
    // Sample the document position so native touch, wheel, and keyboard scroll share one signal.
    const currentScroll = window.scrollY
    const elapsed = Math.max(1, deltaMs)
    const pxPerSecond = (currentScroll - lastScroll) * 1000 / elapsed
    lastScroll = currentScroll
    const targetVelocity = reducedMotion ? 0 : gsap.utils.clamp(-1.15, 1.15, pxPerSecond / 2200)
    const response = Math.abs(targetVelocity) > Math.abs(velocity) ? 64 : 150
    velocity += (targetVelocity - velocity) * (1 - Math.exp(-Math.min(elapsed, 64) / response))
    onFrame({ progress: trigger.progress, velocity, time: reducedMotion ? 0 : time })
  }
  gsap.ticker.add(tick)

  return {
    goTo(progress: number) {
      const target = trigger.start + (trigger.end - trigger.start) * progress
      if (lenis) lenis.scrollTo(target, { lock: false })
      else window.scrollTo({ top: target, behavior: 'instant' })
    },
    destroy() {
      gsap.ticker.remove(tick)
      trigger.kill()
      lenis?.destroy()
    },
  }
}
