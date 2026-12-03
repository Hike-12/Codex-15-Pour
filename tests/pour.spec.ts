import { expect, test, type Page } from '@playwright/test'

const beats = [
  { percent: 0, heading: 'Brightside', copy: '18-hour cold extraction. Poured slow.' },
  { percent: 10, heading: 'Brightside', copy: '18-hour cold extraction. Poured slow.' },
  { percent: 35, heading: 'Single Origin', copy: 'Huila, Colombia · Washed · 1,850m' },
  { percent: 65, heading: 'Oat & Nitro', copy: 'Velvet texture, zero bitterness.' },
  { percent: 90, heading: 'Over Ice', copy: 'Serve at 4°C.' },
  { percent: 100, heading: 'Over Ice', copy: 'Serve at 4°C.' },
] as const

const models = ['coldbrew-bottle.glb', 'rocks-glass.glb', 'ice-cubes.glb', 'coffee-bean.glb']

async function scrollToPercent(page: Page, percent: number) {
  await page.evaluate(value => {
    const max = document.documentElement.scrollHeight - window.innerHeight
    window.scrollTo({ top: max * value / 100, behavior: 'instant' })
  }, percent)
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(percent))
}

test('the production pour loads the models and renders every chapter', async ({ page }, info) => {
  const errors: string[] = []
  const modelsLoaded = new Set<string>()
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    const body = message.text()
    if (message.type() === 'error' || /shader error|INVALID_(OPERATION|ENUM|VALUE|FRAMEBUFFER_OPERATION)/i.test(body)) {
      errors.push(body)
    }
  })
  page.on('response', response => {
    const name = new URL(response.url()).pathname.split('/').pop() ?? ''
    if (response.ok() && models.includes(name)) modelsLoaded.add(name)
  })

  await page.addInitScript(() => {
    const drawArrays = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (mode, first, count) {
      if (mode === this.POINTS) {
        const target = this.getParameter(this.FRAMEBUFFER_BINDING) ? 'glassPointCount' : 'poolPointCount'
        document.documentElement.dataset[target] = String(count)
      }
      drawArrays.call(this, mode, first, count)
    }
  })
  await page.goto('/')
  expect(page.viewportSize()).toEqual({ width: 1440, height: 900 })
  await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
  expect([...modelsLoaded].sort()).toEqual([...models].sort())
  expect(await page.evaluate(() => document.fonts.check('400 128px "Instrument Serif"'))).toBe(true)
  await page.getByRole('button', { name: '01 Extraction' }).hover()
  await expect(page.locator('#cursor')).toHaveText('EXPLORE')
  await page.mouse.move(1380, 60)

  for (const { percent, heading, copy } of beats) {
    await scrollToPercent(page, percent)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
    await expect(page.locator('#chapter-copy')).toHaveText(copy)
    await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
    expect(await page.locator('body').innerText()).not.toMatch(/[\u2013\u2014;]/)
    await page.screenshot({ path: info.outputPath(`pour-${percent}.png`) })
    if (percent === 65) {
      await expect(page.locator('html')).toHaveAttribute('data-pool-point-count', '1500')
      await expect(page.locator('.scroll-footer')).toHaveClass(/on-liquid/)
      await page.mouse.move(980, 490, { steps: 9 })
      await page.mouse.move(680, 680, { steps: 9 })
      await expect(page.locator('#cursor')).toHaveText('STIR')
      await page.screenshot({ path: info.outputPath('pour-stir.png') })
    }
    if (percent === 90) await expect(page.locator('html')).toHaveAttribute('data-glass-point-count', '1500')
  }

  await expect(page.getByRole('region', { name: 'Tasting and ordering' })).toBeVisible()
  await page.getByRole('button', { name: 'Brew Guide' }).click()
  const guide = page.getByRole('dialog', { name: 'Brew Guide' })
  await expect(guide.getByRole('listitem')).toHaveCount(3)
  await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()
  await page.getByRole('button', { name: 'Order a 6-Pack' }).click()
  const order = page.getByRole('dialog', { name: 'Order a 6-Pack' })
  await expect(order.getByText('Online ordering is currently unavailable.')).toBeVisible()
  await order.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Replay the pour' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  await page.mouse.move(1000, 490)
  await page.mouse.wheel(0, 850)
  await expect.poll(async () => Number(await page.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeGreaterThan(2)
  expect(errors).toEqual([])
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
