import '@fontsource/barlow-condensed/latin-800.css'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-600.css'
import '@fontsource/dm-sans/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import 'lenis/dist/lenis.css'
import './styles.css'
import { createPourScroll } from './scroll'
import { createStudio } from './studio'

const chapters = [
  {
    start: 0,
    kicker: 'THE ORIGINAL COLD BREW',
    title: ['COLD', 'BREW'],
    copy: 'A deep roast, a slow steep, and a bright finish. Made to pour over ice and take your time with.',
    action: 'Start the pour',
    next: .35,
  },
  {
    start: .24,
    kicker: '01 / OVER ICE',
    title: ['THE', 'POUR'],
    copy: 'Dark roast meets crystal ice. Watch the amber catch the light as the glass fills.',
    action: 'Add oat cream',
    next: .65,
  },
  {
    start: .44,
    kicker: '02 / WITH A SPLASH',
    title: ['THE', 'SWIRL'],
    copy: 'A splash of oat cream folds into the cold brew. Give it a moment to make its own pattern.',
    action: 'See the finish',
    next: 1,
  },
  {
    start: .77,
    kicker: '03 / THE BRIGHT FINISH',
    title: ['SIP', 'SLOW'],
    copy: 'The ice settles, the cream mellows, and the glass is yours. A little time well spent.',
    action: 'Replay the pour',
    next: 0,
  },
] as const

const runway = document.querySelector<HTMLElement>('#experience')!
const viewport = document.querySelector<HTMLElement>('#viewport')!
const canvas = document.querySelector<HTMLCanvasElement>('#pour-canvas')!
const stage = document.querySelector<HTMLElement>('#stage')!
const kicker = document.querySelector('#chapter-kicker')!
const title = document.querySelector('#chapter-title')!
const copy = document.querySelector('#chapter-copy')!
const action = document.querySelector<HTMLButtonElement>('#pour-button')!
const actionLabel = document.querySelector('#button-label')!
const stageIndex = document.querySelector('#stage-index')!
const progressBar = document.querySelector('.progress')!
const progressFill = document.querySelector<HTMLElement>('#progress-fill')!
const percentage = document.querySelector('#progress-value')!
const nav = [...document.querySelectorAll<HTMLButtonElement>('[data-go]')]
let active = 0
let displayedPercent = -1
let studio: Awaited<ReturnType<typeof createStudio>> = null
let disposed = false

function showChapter(index: number) {
  const chapter = chapters[index]
  viewport.dataset.chapter = String(index)
  kicker.textContent = chapter.kicker
  const first = document.createElement('span')
  const second = document.createElement('span')
  const period = document.createElement('span')
  first.textContent = chapter.title[0]
  first.append(' ')
  second.textContent = chapter.title[1]
  period.className = 'headline-dot'
  period.textContent = '.'
  second.append(period)
  title.replaceChildren(first, second)
  copy.textContent = chapter.copy
  actionLabel.textContent = chapter.action
  stageIndex.textContent = `0${index + 1} / 04`
  nav.forEach((button, navIndex) => {
    if (index === navIndex) button.setAttribute('aria-current', 'step')
    else button.removeAttribute('aria-current')
  })
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const scroll = createPourScroll(runway, reducedMotion, frame => {
  studio?.render(frame)
  const index = chapters.findLastIndex(chapter => frame.progress >= chapter.start)
  if (index !== active) {
    active = index
    showChapter(index)
  }
  const percent = Math.round(frame.progress * 100)
  if (percent !== displayedPercent) {
    displayedPercent = percent
    percentage.textContent = `${String(percent).padStart(2, '0')}%`
    progressBar.setAttribute('aria-valuenow', String(percent))
    progressFill.style.transform = `scaleX(${frame.progress})`
  }
})

const controls = new AbortController()
const options = { signal: controls.signal }
for (const button of nav) {
  button.addEventListener('click', () => scroll.goTo(Number(button.dataset.go)), options)
}
action.addEventListener('click', () => scroll.goTo(chapters[active].next), options)
document.querySelector('.wordmark')!.addEventListener('click', event => {
  event.preventDefault()
  scroll.goTo(0)
}, options)

void createStudio(canvas, stage).then(result => {
  if (disposed) result?.dispose()
  else studio = result
}).catch((error: unknown) => {
  canvas.dataset.state = 'fallback'
  console.error('BRIGHTSIDE studio could not start.', error)
})

function dispose() {
  disposed = true
  controls.abort()
  scroll.destroy()
  studio?.dispose()
}

window.addEventListener('pagehide', event => {
  if (!event.persisted) dispose()
}, options)
if (import.meta.hot) import.meta.hot.dispose(dispose)
