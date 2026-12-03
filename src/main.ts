import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-700.css'
import 'lenis/dist/lenis.css'
import './styles.css'
import { createPourAudio } from './audio'
import { createPourScroll } from './scroll'
import { createStudioArt } from './studioArt'
import type { createScene } from './scene'

const chapters = [
  {
    start: 0,
    kicker: '01 / EXTRACTION',
    title: ['Brightside', ''],
    copy: '18-hour cold extraction. Poured slow.',
    action: 'Begin the pour',
    next: .16,
  },
  {
    start: .15,
    kicker: '02 / ORIGIN',
    title: ['Single', 'Origin'],
    copy: 'Huila, Colombia · Washed · 1,850m',
    action: 'Add oat cream',
    next: .62,
  },
  {
    start: .45,
    kicker: '03 / THE SWIRL',
    title: ['Oat', '& Nitro'],
    copy: 'Velvet texture, zero bitterness.',
    action: 'Fill the glass',
    next: .93,
  },
  {
    start: .8,
    kicker: '04 / FINISH',
    title: ['Over', 'Ice'],
    copy: 'Serve at 4°C.',
    action: 'Replay the pour',
    next: 0,
  },
] as const

const runway = document.querySelector<HTMLElement>('#experience')!
const viewport = document.querySelector<HTMLElement>('#viewport')!
const canvas = document.querySelector<HTMLCanvasElement>('#pour-canvas')!
const stage = document.querySelector<HTMLElement>('.studio')!
const art = createStudioArt(stage)
const audio = createPourAudio(document.querySelector<HTMLButtonElement>('#sound-toggle')!)
const kicker = document.querySelector('#chapter-kicker span')!
const title = document.querySelector<HTMLElement>('#chapter-title')!
const copy = document.querySelector('#chapter-copy')!
const action = document.querySelector<HTMLButtonElement>('#pour-button')!
const tasting = document.querySelector<HTMLElement>('#tasting')!
const progressBar = document.querySelector('.progress')!
const progressFill = document.querySelector<HTMLElement>('#progress-fill')!
const percentage = document.querySelector('#progress-value')!
const nav = [...document.querySelectorAll<HTMLButtonElement>('[data-go]')]
const cursor = document.querySelector<HTMLElement>('#cursor')!
const cursorLabel = cursor.querySelector('span')!
const contrastItems = [...document.querySelectorAll<HTMLElement>('[data-contrast]')]
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')
let contrastCenters: Array<{ element: HTMLElement; x: number; y: number }> = []
let active = 0
let displayedPercent = -1
let lastArtProgress = -1
let studio: Awaited<ReturnType<typeof createScene>> = null
let disposed = false
let cursorX = 0
let cursorY = 0
let cursorVisible = false
let cursorOnLink = false
let cursorMode = ''

function measureContrast() {
  contrastCenters = contrastItems.map(element => {
    const bounds = element.getBoundingClientRect()
    return { element, x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
  })
}

function showChapter(index: number) {
  const chapter = chapters[index]
  viewport.dataset.chapter = String(index)
  art.label(index)
  kicker.textContent = chapter.kicker
  title.children[0].textContent = chapter.title[0] + (chapter.title[1] ? ' ' : '')
  title.children[1].textContent = chapter.title[1]
  title.children[1].classList.toggle('sensory', chapter.title[1] === 'Ice')
  copy.textContent = chapter.copy
  action.textContent = chapter.action
  tasting.hidden = index !== 3
  nav.forEach((button, navIndex) => {
    if (index === navIndex) button.setAttribute('aria-current', 'step')
    else button.removeAttribute('aria-current')
  })
  studio?.redrawType()
  measureContrast()
}

function updateCursor(progress: number) {
  if (!cursorVisible) return
  const wet = studio?.isWet(cursorX, cursorY) ?? false
  const mode = !cursorOnLink && wet && progress >= .45 && progress < .75 ? 'STIR' : ''
  cursor.classList.toggle('is-wet', wet)
  if (mode !== cursorMode) {
    cursorMode = mode
    cursor.dataset.mode = mode ? 'ring' : 'dot'
    cursorLabel.textContent = mode
  }
}

const scroll = createPourScroll(runway, motionPreference.matches, frame => {
  audio.update(frame)
  const index = chapters.findLastIndex(chapter => frame.progress >= chapter.start)
  if (index !== active) {
    active = index
    showChapter(index)
  }
  const artMoves = frame.time > 0 && (index === 1 || index === 3)
  if (frame.progress !== lastArtProgress || artMoves) {
    art.render(frame)
    lastArtProgress = frame.progress
  }
  studio?.render(frame, art.spout)
  if (studio && canvas.dataset.state === 'ready') {
    contrastCenters.forEach(({ element, x, y }) => {
      element.classList.toggle('on-liquid', studio!.isWet(x, y))
    })
  } else {
    // Keep ordinary document contrast when the animated layer cannot render.
    contrastItems.forEach(element => element.classList.remove('on-liquid'))
  }
  updateCursor(frame.progress)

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
for (const button of tasting.querySelectorAll<HTMLButtonElement>('[data-dialog]')) {
  button.addEventListener('click', () => {
    document.querySelector<HTMLDialogElement>(`#${button.dataset.dialog}`)?.showModal()
  }, options)
}
action.addEventListener('click', () => scroll.goTo(chapters[active].next), options)
document.querySelector('.wordmark')!.addEventListener('click', event => {
  event.preventDefault()
  scroll.goTo(0)
}, options)
window.addEventListener('resize', measureContrast, options)
viewport.addEventListener('pointermove', event => {
  if (!finePointer.matches || motionPreference.matches || event.pointerType === 'touch') return
  cursorX = event.clientX
  cursorY = event.clientY
  cursorOnLink = event.target instanceof Element && Boolean(event.target.closest('a, button'))
  document.body.classList.toggle('over-control', cursorOnLink)
  cursor.style.transform = `translate3d(${cursorX}px, ${cursorY}px, 0)`
  if (!cursorVisible) document.body.classList.add('has-cursor')
  cursorVisible = true
}, options)
function hideCursor() {
  document.body.classList.remove('has-cursor', 'over-control')
  cursorVisible = false
}
viewport.addEventListener('pointerleave', hideCursor, options)
window.addEventListener('blur', hideCursor, options)

measureContrast()
void import('./scene').then(({ createScene }) => createScene(canvas, title, stage)).then(result => {
  if (disposed) result?.dispose()
  else {
    studio = result
    measureContrast()
  }
}).catch((error: unknown) => {
  canvas.dataset.state = 'fallback'
  console.error('BRIGHTSIDE studio could not start.', error)
})

function dispose() {
  disposed = true
  controls.abort()
  hideCursor()
  scroll.destroy()
  audio.dispose()
  studio?.dispose()
}

window.addEventListener('pagehide', event => {
  if (!event.persisted) dispose()
}, options)
if (import.meta.hot) import.meta.hot.dispose(dispose)
