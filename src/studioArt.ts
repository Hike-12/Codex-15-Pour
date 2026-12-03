import type { ScrollFrame } from './scroll'

export const artWidth = 480
export const artHeight = 520
export const glassBase = 380
export const glassRim = 220

export function ease(from: number, to: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

export function createStudioArt(stage: HTMLElement) {
  const bottle = stage.querySelector<SVGGElement>('#bottle-art')!
  const cap = stage.querySelector<SVGGElement>('#bottle-cap')!
  const beans = stage.querySelector<SVGGElement>('#bean-art')!
  const glass = stage.querySelector<SVGGElement>('#glass-art')!
  const ice = stage.querySelector<SVGGElement>('#glass-ice')!
  const title = stage.querySelector<SVGTitleElement>('#studio-title')!
  const labels = ['Brightside apothecary cold brew bottle', 'Roasted coffee beans', 'Oat cream swirling through cold brew', 'Cold brew in a rocks glass over ice']
  const spout = { x: artWidth / 2, y: 100 }

  return {
    spout,
    label(chapter: number) { title.textContent = labels[chapter] },
    render({ progress, time }: ScrollFrame) {
      if (progress < .225) {
        const tip = ease(.014, .128, progress)
        const exit = ease(.145, .225, progress)
        const x = artWidth / 2 + tip * 89 + exit * 165
        const y = artHeight / 2 - tip * 50 - exit * 40
        const rotation = 10 - tip * 110
        const radians = rotation * Math.PI / 180
        spout.x = x + Math.sin(radians) * 156
        spout.y = y - Math.cos(radians) * 156
        bottle.setAttribute('transform', `translate(${x} ${y}) rotate(${rotation})`)
        bottle.style.opacity = String(1 - exit)
        const opening = ease(.017, .088, progress)
        cap.setAttribute('transform', `translate(${-opening * 11} ${-opening * 30})`)
        cap.style.opacity = String(1 - opening)
      } else {
        bottle.style.opacity = '0'
      }
      if (progress >= .15 && progress < .45) {
        const arrival = ease(.15, .224, progress)
        const departure = ease(.354, .45, progress)
        beans.setAttribute('transform', `translate(0 ${(1 - arrival) * -24 + Math.sin(time * 1.6) * 3 + departure * 32})`)
        beans.style.opacity = String(arrival * (1 - departure))
      }
      if (progress >= .8) {
        const fill = ease(.805, .985, progress)
        glass.style.opacity = String(ease(.8, .858, progress))
        const float = Math.sin(time * 1.55) * (1 + fill)
        const rotation = Math.sin(time * 1.13) * 1.5
        ice.setAttribute('transform', `translate(0 ${(1 - fill) * 77 + float}) rotate(${rotation} 240 250)`)
      }
    },
  }
}
