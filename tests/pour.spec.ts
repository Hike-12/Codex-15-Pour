import { expect, test, type Page } from '@playwright/test'

const beats = [
  { percent: 0, heading: 'Brightside', copy: '18-hour cold extraction. Poured slow.' },
  { percent: 10, heading: 'Brightside', copy: '18-hour cold extraction. Poured slow.' },
  { percent: 25, heading: 'Single Origin', copy: 'Huila, Colombia · Washed · 1,850m' },
  { percent: 50, heading: 'Oat & Nitro', copy: 'Velvet texture, zero bitterness.' },
  { percent: 65, heading: 'Oat & Nitro', copy: 'Velvet texture, zero bitterness.' },
  { percent: 75, heading: 'Oat & Nitro', copy: 'Velvet texture, zero bitterness.' },
  { percent: 90, heading: 'Over Ice', copy: 'Serve at 4°C.' },
  { percent: 100, heading: 'Over Ice', copy: 'Serve at 4°C.' },
] as const

const forbiddenCopy = /[\u2013\u2014;]|\b(crafted|elevate|artisan|experience|journey|seamless|unleash)\b/i

function observePage(page: Page) {
  const errors: string[] = []
  const googleFonts = new Set<string>()
  const retiredAssets: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (/\.(glb|jpe?g|png|webp)$/i.test(path)) retiredAssets.push(path)
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    const body = message.text()
    if (message.type() === 'error' || /shader error|INVALID_(OPERATION|ENUM|VALUE|FRAMEBUFFER_OPERATION)/i.test(body)) {
      errors.push(body)
    }
  })
  page.on('response', response => {
    const path = new URL(response.url()).pathname
    if (response.status() === 404) errors.push(`${response.status()} ${path}`)
    const name = path.split('/').pop() ?? ''
    if (response.ok() && new URL(response.url()).hostname === 'fonts.gstatic.com' && path.endsWith('.woff2')) {
      googleFonts.add(name)
    }
  })
  return { errors, retiredAssets, googleFonts }
}

async function scrollToPercent(page: Page, percent: number) {
  await page.evaluate(value => {
    const max = document.documentElement.scrollHeight - window.innerHeight
    window.scrollTo({ top: max * value / 100, behavior: 'instant' })
  }, percent)
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(percent))
}

test('the production pour uses SVG glassware and renders every chapter', async ({ page }, info) => {
  const { errors, retiredAssets, googleFonts } = observePage(page)

  await page.addInitScript(() => {
    const drawArrays = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (mode, first, count) {
      if (mode === this.POINTS) {
        const target = document.querySelector('#viewport')?.getAttribute('data-chapter') === '3'
          ? 'glassPointCount' : 'poolPointCount'
        document.documentElement.dataset[target] = String(count)
      }
      drawArrays.call(this, mode, first, count)
    }
  })
  await page.goto('/')
  expect(page.viewportSize()).toEqual({ width: 1440, height: 900 })
  await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
  await expect(page.getByRole('img', { name: /Brightside apothecary/i })).toBeVisible()
  expect(googleFonts.size).toBe(4)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument')
  async function fontsFor(selector: string) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
    return fonts
  }
  for (const [selector, family] of [
    ['.headline span:first-child', 'Instrument Serif'],
    ['.specs .meta', 'IBM Plex Mono'],
    ['.kicker span', 'IBM Plex Mono Medium'],
  ]) {
    const fonts = await fontsFor(selector)
    expect(fonts.map(font => [font.familyName, font.isCustomFont])).toEqual([[family, true]])
  }
  await page.mouse.move(1050, 280)
  await expect(page.locator('body')).toHaveClass(/has-cursor/)
  await expect(page.locator('#cursor')).toHaveText('')
  await page.mouse.move(1380, 60)

  for (const { percent, heading, copy } of beats) {
    await scrollToPercent(page, percent)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
    await expect(page.locator('#chapter-copy')).toHaveText(copy)
    await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
    expect(await page.locator('body').innerText()).not.toMatch(forbiddenCopy)
    await page.screenshot({ path: info.outputPath(`pour-${percent}.png`) })
    if (percent === 65) {
      await expect(page.locator('html')).toHaveAttribute('data-pool-point-count', '1500')
      await expect(page.locator('.chapter-copy')).toHaveClass(/on-liquid/)
      await page.mouse.move(980, 490, { steps: 9 })
      await page.mouse.move(1110, 680, { steps: 9 })
      await expect(page.locator('#cursor')).toHaveText('STIR')
      await page.screenshot({ path: info.outputPath('pour-stir.png') })
    }
    if (percent === 90) {
      await expect(page.locator('html')).toHaveAttribute('data-glass-point-count', '1500')
      await expect(page.getByRole('img', { name: /rocks glass/i })).toBeVisible()
      await expect(page.locator('#glass-fallback')).toBeHidden()
    }
  }
  const iceFonts = await fontsFor('.headline .sensory')
  expect(iceFonts.map(font => [font.familyName, font.isCustomFont])).toEqual([['Instrument Serif', true]])
  expect(iceFonts[0].postScriptName).toMatch(/italic/i)
  await cdp.detach()

  await expect(page.getByRole('region', { name: 'Tasting and ordering' })).toBeVisible()
  await page.getByRole('button', { name: 'Brew Guide' }).click()
  const guide = page.getByRole('dialog', { name: 'Brew Guide' })
  await expect(guide.getByRole('listitem')).toHaveCount(3)
  expect(await guide.innerText()).not.toMatch(forbiddenCopy)
  await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()
  await page.getByRole('button', { name: 'Order a 6-Pack' }).click()
  const order = page.getByRole('dialog', { name: 'Order a 6-Pack' })
  await expect(order.getByText('Online orders unavailable.')).toBeVisible()
  expect(await order.innerText()).not.toMatch(forbiddenCopy)
  await order.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Replay the pour' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  await page.mouse.move(1000, 490)
  await page.mouse.wheel(0, 850)
  await expect.poll(async () => Number(await page.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeGreaterThan(2)
  expect(retiredAssets).toEqual([])
  expect(errors).toEqual([])
})

test('sound starts only on opt-in and clinks once per arrival at the glass', async ({ page }) => {
  const { errors } = observePage(page)
  await page.addInitScript(() => {
    const Audio = window.AudioContext
    window.AudioContext = class extends Audio {
      constructor() {
        super()
        document.documentElement.dataset.audioCreated = 'true'
        this.addEventListener('statechange', () => {
          document.documentElement.dataset.audioState = this.state
        })
      }
    }
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (when) {
      const html = document.documentElement
      html.dataset.clinkVoices = String(Number(html.dataset.clinkVoices ?? 0) + 1)
      start.call(this, when)
    }
    const filters = new WeakSet<AudioParam>()
    const createFilter = BaseAudioContext.prototype.createBiquadFilter
    BaseAudioContext.prototype.createBiquadFilter = function () {
      const filter = createFilter.call(this)
      filters.add(filter.frequency)
      return filter
    }
    const envelope = AudioParam.prototype.setTargetAtTime
    AudioParam.prototype.setTargetAtTime = function (value, time, constant) {
      if (filters.has(this) && value > 585) document.documentElement.dataset.flowPitch = 'moving'
      return envelope.call(this, value, time, constant)
    }
  })
  await page.goto('/')
  await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
  const button = page.getByRole('button', { name: 'Sound' })
  await expect(button).toHaveText('Sound: off')
  await expect(page.locator('html')).not.toHaveAttribute('data-audio-created', 'true')
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(button).toHaveText('Sound: on')
  await page.mouse.move(1100, 420)
  await page.mouse.wheel(0, 680)
  await expect(page.locator('html')).toHaveAttribute('data-flow-pitch', 'moving')
  const finish = page.getByRole('button', { name: '04 Finish' })
  await finish.click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '93')
  await expect(page.locator('html')).toHaveAttribute('data-clink-voices', '3')
  await finish.click()
  await expect(page.locator('html')).toHaveAttribute('data-clink-voices', '3')
  await page.getByRole('button', { name: 'Replay the pour' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  await finish.click()
  await expect(page.locator('html')).toHaveAttribute('data-clink-voices', '6')
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('html')).toHaveAttribute('data-audio-state', 'suspended')
  expect(errors).toEqual([])
})

test.describe('touch viewports', () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 3 })

  for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
    test(`touch swipe drives the pour at ${viewport.width}x${viewport.height}`, async ({ page }, info) => {
      const { errors, retiredAssets } = observePage(page)
      await page.setViewportSize(viewport)
      await page.addInitScript(() => {
        const progressLocations = new WeakSet<WebGLUniformLocation>()
        const uniformLocation = WebGL2RenderingContext.prototype.getUniformLocation
        WebGL2RenderingContext.prototype.getUniformLocation = function (program, name) {
          const location = uniformLocation.call(this, program, name)
          if (name === 'uVelocity' && location) progressLocations.add(location)
          return location
        }
        const uniformValue = WebGL2RenderingContext.prototype.uniform1f
        WebGL2RenderingContext.prototype.uniform1f = function (location, value) {
          if (location && progressLocations.has(location) && Math.abs(value) > .055) {
            document.documentElement.dataset.swipeVelocity = 'active'
          }
          uniformValue.call(this, location, value)
        }
      })
      await page.goto('/')
      const canvas = page.locator('canvas')
      await expect(canvas).toHaveAttribute('data-state', 'ready')
      expect(retiredAssets).toEqual([])
      expect(await canvas.evaluate(element => element.width / element.clientWidth)).toBeLessThanOrEqual(1.5)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width)
      const sound = page.getByRole('button', { name: 'Sound' })
      await expect(sound).toBeInViewport()
      await page.screenshot({ scale: 'css', path: info.outputPath('hero.png') })
      await sound.tap()
      await expect(sound).toHaveAttribute('aria-pressed', 'true')
      await sound.tap()
      await expect(sound).toHaveAttribute('aria-pressed', 'false')

      for (const percent of [25, 50, 75, 100]) {
        await scrollToPercent(page, percent)
        expect(await page.locator('body').innerText()).not.toMatch(forbiddenCopy)
        await page.screenshot({ scale: 'css', path: info.outputPath(`pour-${percent}.png`) })
      }
      await scrollToPercent(page, 0)

      const cdp = await page.context().newCDPSession(page)
      const x = Math.round(viewport.width * .58)
      const startY = Math.round(viewport.height * .74)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: startY }] })
      for (let step = 1; step <= 10; step++) {
        const y = startY - Math.round(step * viewport.height * .047)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await cdp.detach()
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(35)
      await expect(page.locator('html')).toHaveAttribute('data-swipe-velocity', 'active')
      // On a real touch device the first tap during momentum interrupts the swipe.
      await page.evaluate(() => new Promise<void>(resolve => {
        let previous = window.scrollY
        let quietFrames = 0
        function sample() {
          const current = window.scrollY
          quietFrames = current === previous ? quietFrames + 1 : 0
          previous = current
          if (quietFrames === 8) resolve()
          else requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      }))
      await page.getByRole('button', { name: '04 Finish' }).tap()
      await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '93')
      await expect(page.getByRole('region', { name: 'Tasting and ordering' })).toBeInViewport()
      await page.screenshot({ scale: 'css', path: info.outputPath('finish.png') })
      expect(errors).toEqual([])
    })
  }
})

test('the grid fits a portrait viewport with reduced-motion navigation', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
  await expect(page.getByRole('button', { name: 'Begin the pour' })).toBeInViewport()
  await page.screenshot({ path: info.outputPath('pour-mobile-0.png') })
  await page.getByRole('button', { name: '03 The swirl' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '65')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Oat & Nitro')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.screenshot({ path: info.outputPath('pour-mobile-65.png') })
  await page.getByRole('button', { name: '04 Finish' }).click()
  await expect(page.getByRole('button', { name: 'Replay the pour' })).toBeInViewport()
  await expect(page.getByRole('region', { name: 'Tasting and ordering' })).toBeInViewport()
  await page.screenshot({ path: info.outputPath('pour-mobile-93.png') })
})

test('the printed layout and chapter controls remain available without WebGL2', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      if (type === 'webgl2') return null
      return Reflect.apply(getContext, this, [type, ...args])
    } as typeof getContext
  })
  await page.goto('/')
  await expect(page.locator('canvas')).toHaveAttribute('data-state', 'fallback')
  await expect(page.getByRole('img', { name: /Brightside apothecary/i })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Brightside')
  await page.getByRole('button', { name: '04 Finish' }).click()
  await expect(page.getByRole('region', { name: 'Tasting and ordering' })).toBeVisible()
})
