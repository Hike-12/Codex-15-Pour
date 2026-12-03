import { expect, test } from '@playwright/test'

const beats = [
  { percent: 0, heading: 'COLD BREW.' },
  { percent: 35, heading: 'THE POUR.' },
  { percent: 65, heading: 'THE SWIRL.' },
  { percent: 100, heading: 'SIP SLOW.' },
] as const

const models = ['coldbrew-bottle.glb', 'rocks-glass.glb', 'ice-cubes.glb']

test('the production pour loads and renders every chapter', async ({ page }, info) => {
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

  await page.goto('/')
  await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
  expect([...modelsLoaded].sort()).toEqual([...models].sort())
  const progress = page.getByRole('progressbar')

  for (const { percent, heading } of beats) {
    await page.evaluate(value => {
      const max = document.documentElement.scrollHeight - window.innerHeight
      window.scrollTo({ top: max * value / 100, behavior: 'instant' })
    }, percent)
    await expect(progress).toHaveAttribute('aria-valuenow', String(percent))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
    await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
    await page.screenshot({ path: info.outputPath(`pour-${percent}.png`) })
  }

  await page.getByRole('button', { name: 'Replay the pour' }).click()
  await expect(progress).toHaveAttribute('aria-valuenow', '0')
  await page.mouse.move(1000, 490)
  await page.mouse.wheel(0, 850)
  await expect.poll(async () => Number(await progress.getAttribute('aria-valuenow'))).toBeGreaterThan(2)
  expect(errors).toEqual([])
})

test('portrait layout and reduced-motion chapter navigation', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('canvas')).toHaveAttribute('data-state', 'ready')
  await expect(page.getByRole('button', { name: 'Start the pour' })).toBeInViewport()
  await page.getByRole('button', { name: 'The Swirl' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '65')
  await expect(page.getByRole('heading')).toHaveText('THE SWIRL.')
  await expect(page.locator('#stage')).toBeInViewport({ ratio: .95 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.screenshot({ path: info.outputPath('pour-mobile-65.png') })
})
