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
        const x = artWidth / 2 + tip * 112 + exit * 165
        const y = artHeight / 2 - tip * 56 - exit * 40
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
        beans.setAttribute('transform', `translate(0 ${Math.sin(time * 1.8) * 5 + ease(.29, .45, progress) * 55})`)
        beans.style.opacity = String(1 - ease(.36, .45, progress))
      }
      if (progress >= .8) {
        const fill = ease(.805, .985, progress)
        ice.setAttribute('transform', `translate(0 ${(1 - fill) * 77 + Math.sin(time * 1.66) * 2})`)
      }
    },
  }
}
