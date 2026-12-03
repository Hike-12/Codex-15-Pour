import {
  CanvasTexture, MathUtils, Mesh, OrthographicCamera, PlaneGeometry, Scene,
  Vector2, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { createCreamMaterial, createPourMaterial, poolLevel, waterlineAt } from './pourShader'
import { createNitro } from './nitro'
import { artHeight, artWidth, ease, glassBase, glassRim } from './studioArt'
import type { ScrollFrame } from './scroll'

export async function createScene(canvas: HTMLCanvasElement, headline: HTMLElement, stage: HTMLElement) {
  const context = canvas.getContext('webgl2', {
    alpha: false, antialias: false, powerPreference: 'high-performance',
  })
  if (!context) {
    canvas.dataset.state = 'fallback'
    return null
  }

  await Promise.all([
    document.fonts.load('400 128px "Instrument Serif"'),
    document.fonts.load('italic 400 128px "Instrument Serif"'),
    document.fonts.load('400 11px "IBM Plex Mono"'),
    document.fonts.load('500 11px "IBM Plex Mono"'),
  ])

  const renderer = new WebGLRenderer({ canvas, context, alpha: false })
  const typeCanvas = document.createElement('canvas')
  const typeContext = typeCanvas.getContext('2d')!
  const typeTexture = new CanvasTexture(typeCanvas)
  let density = new WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false })
  let nextDensity = density.clone()
  const surface = createPourMaterial(density.texture, typeTexture)
  const cream = createCreamMaterial()
  const nitro = createNitro()
  const quad = new Mesh(new PlaneGeometry(2, 2), surface)
  quad.frustumCulled = false
  const composite = new Scene()
  composite.add(quad, nitro.pool, nitro.glass)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const bufferSize = new Vector2()
  const pointer = new Vector2(.5, .5)
  const pointerTarget = pointer.clone()
  const push = new Vector2()
  const motion = new Vector2()
  const header = headline.closest('.grid')!.querySelector('.site-header')!
  const footer = headline.closest('.grid')!.querySelector('.scroll-footer')!
  const bounds = new Vector4()
  const field = new Vector2()
  const artOrigin = new Vector2()
  const artScale = new Vector2()
  let frameRect = canvas.getBoundingClientRect()
  let compact = false
  let needsDraw = true
  let creamWasActive = false
  let lastCreamTime = -1
  let lastProgress = -1
  let lastTime = 0
  let level = -.1
  let stir = 0
  let time = 0
  let velocity = 0

  function redrawType() {
    const scale = typeCanvas.width / Math.max(1, frameRect.width)
    typeContext.setTransform(scale, 0, 0, scale, 0, 0)
    typeContext.clearRect(0, 0, frameRect.width, frameRect.height)
    typeContext.fillStyle = '#fff'
    typeContext.textBaseline = 'alphabetic'
    for (const span of headline.querySelectorAll('span')) {
      const type = getComputedStyle(span)
      const rect = span.getBoundingClientRect()
      typeContext.font = `${type.fontStyle} ${type.fontWeight} ${type.fontSize} ${type.fontFamily}`
      typeContext.letterSpacing = type.letterSpacing === 'normal' ? '0px' : type.letterSpacing
      const text = span.textContent?.trimEnd() ?? ''
      const metrics = typeContext.measureText(text)
      const leading = (rect.height - metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
      typeContext.fillText(text, rect.left - frameRect.left,
        rect.top - frameRect.top + leading + metrics.fontBoundingBoxAscent)
    }
    typeTexture.needsUpdate = true
    needsDraw = true
  }

  function resize() {
    frameRect = canvas.getBoundingClientRect()
    const width = Math.max(1, frameRect.width)
    const height = Math.max(1, frameRect.height)
    const stageRect = stage.getBoundingClientRect()
    bounds.set(
      (stageRect.left - frameRect.left) / width,
      1 - (stageRect.bottom - frameRect.top) / height,
      (stageRect.right - frameRect.left) / width,
      1 - (stageRect.top - frameRect.top) / height,
    )
    // The SVG uses a centered, aspect-preserving view box. Map its units to UV coordinates.
    const unit = Math.max(.001, Math.min(stageRect.width / artWidth, stageRect.height / artHeight))
    artScale.set(unit / width, unit / height)
    artOrigin.set((bounds.x + bounds.z - artWidth * artScale.x) / 2,
      (bounds.y + bounds.w + artHeight * artScale.y) / 2)
    const glass = surface.uniforms.uGlass.value
    glass.set(xOf(artWidth / 2), yOf(glassBase), artScale.x, artScale.y)
    nitro.glass.material.uniforms.uGlass.value.copy(glass)

    compact = stageRect.width > width * .60
    field.set(compact ? bounds.y : 1 - (footer.getBoundingClientRect().top - frameRect.top) / height + .008,
      compact ? bounds.w : Math.max(bounds.w, 1 - (header.getBoundingClientRect().bottom - frameRect.top + 8) / height))
    surface.uniforms.uStage.value.copy(bounds)
    surface.uniforms.uField.value.copy(field)
    surface.uniforms.uStageOnly.value = compact
    nitro.pool.material.uniforms.uPoolBounds.value.set(compact ? bounds.x : 0, compact ? bounds.z : 1, field.x)

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5, 1600 / width, 1150 / height))
    renderer.setSize(width, height, false)
    renderer.getDrawingBufferSize(bufferSize)
    surface.uniforms.uResolution.value.copy(bufferSize)
    nitro.pool.material.uniforms.uScale.value = renderer.getPixelRatio()
    nitro.glass.material.uniforms.uScale.value = renderer.getPixelRatio()
    typeCanvas.width = bufferSize.x
    typeCanvas.height = bufferSize.y
    density.setSize(compact ? 224 : 348, 236)
    nextDensity.setSize(density.width, density.height)
    creamWasActive = false
    redrawType()
  }

  function xOf(x: number) { return artOrigin.x + x * artScale.x }
  function yOf(y: number) { return artOrigin.y - y * artScale.y }
  function lineAt(x: number) { return waterlineAt(x, level, time, velocity, pointer.x, stir) }

  function pointerMove(event: PointerEvent) {
    if (event.pointerType === 'touch') return
    pointerTarget.set((event.clientX - frameRect.left) / frameRect.width,
      1 - (event.clientY - frameRect.top) / frameRect.height)
  }

  function contextLost(event: Event) {
    event.preventDefault()
    canvas.dataset.state = 'fallback'
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  observer.observe(stage)
  window.addEventListener('pointermove', pointerMove)
  canvas.addEventListener('webglcontextlost', contextLost)
  canvas.addEventListener('webglcontextrestored', resize)
  resize()

  function drawCream(progress: number, dt: number) {
    if (progress < .45 || progress > .82) {
      creamWasActive = false
      return
    }
    const seed = !creamWasActive || Math.abs(progress - lastProgress) > .08
    const elapsed = time - lastCreamTime
    if (!seed && time > 0 && elapsed < .027) return
    lastCreamTime = time
    const uniforms = cream.uniforms
    uniforms.tPrevious.value = density.texture
    uniforms.uPointer.value.copy(pointer)
    uniforms.uPush.value.copy(push)
    uniforms.uStir.value = stir
    uniforms.uTime.value = time
    uniforms.uDt.value = seed || time === 0 ? dt : Math.min(elapsed, .072)
    uniforms.uLevel.value = level
    uniforms.uProgress.value = progress
    uniforms.uSeed.value = seed ? 1 : 0
    quad.material = cream
    nitro.pool.visible = nitro.glass.visible = false
    renderer.setRenderTarget(nextDensity)
    renderer.render(composite, camera)
    const previous = density
    density = nextDensity
    nextDensity = previous
    surface.uniforms.tCream.value = density.texture
    creamWasActive = true
  }

  return {
    redrawType,
    isWet(clientX: number, clientY: number) {
      const x = (clientX - frameRect.left) / frameRect.width
      const y = 1 - (clientY - frameRect.top) / frameRect.height
      return y > field.x && y < lineAt(x) && (!compact || (x > bounds.x && x < bounds.z))
    },
    render(frame: ScrollFrame, spout: { x: number; y: number }) {
      if (document.hidden || context.isContextLost()) return
      const { progress } = frame
      if ((frame.time === 0 || progress === 0) && progress === lastProgress && !needsDraw) return
      needsDraw = false
      const dt = frame.time ? Math.max(.008, Math.min(.035, frame.time - lastTime)) : 1 / 60
      lastTime = time = frame.time
      velocity = frame.velocity
      level = MathUtils.lerp(field.x, field.y, poolLevel(progress))
      motion.copy(pointerTarget).sub(pointer)
      pointer.addScaledVector(motion, 1 - Math.exp(-dt * 19))
      const speed = Math.min(1, motion.length() * 15)
      const under = pointer.y < lineAt(pointer.x) + .035
      stir += ((under && time > 0 ? speed : 0) - stir) * (1 - Math.exp(-dt * (under ? 12 : 4)))
      push.lerp(motion.multiplyScalar(7).clampLength(0, .9), 1 - Math.exp(-dt * 10))

      const uniforms = surface.uniforms
      uniforms.uProgress.value = progress
      uniforms.uLevel.value = level
      uniforms.uVelocity.value = velocity
      uniforms.uTime.value = time
      uniforms.uPointer.value.copy(pointer)
      uniforms.uStir.value = stir
      const finish = progress >= .8
      const fill = 18 + (glassBase - glassRim - 43) * ease(.805, .985, progress)
      uniforms.uFill.value = fill
      if (finish) {
        uniforms.uSpout.value.set(MathUtils.lerp(bounds.x, bounds.z, .77), bounds.w + .002)
        uniforms.uLanding.value.set(xOf(artWidth / 2 - 29), yOf(glassBase - fill))
      } else {
        const outside = ease(.151, .223, progress)
        const lipX = xOf(spout.x)
        const lipY = yOf(spout.y)
        const sourceX = MathUtils.lerp(lipX, MathUtils.lerp(bounds.x, bounds.z, .73), outside)
        const sourceY = MathUtils.lerp(lipY, bounds.w + .002, outside)
        const landX = MathUtils.lerp(lipX - .04, MathUtils.lerp(bounds.x, bounds.z, .82), outside)
        uniforms.uSpout.value.set(sourceX, sourceY)
        uniforms.uLanding.value.set(landX, Math.min(sourceY - .04, Math.max(bounds.y + .015, lineAt(landX) - .02)))
      }

      drawCream(progress, dt)
      quad.material = surface
      const particles = finish ? nitro.glass : nitro.pool
      const bubbles = particles.material.uniforms
      bubbles.uActivity.value = finish
        ? ease(.80, .93, progress)
        : ease(.145, .27, progress) * (1 - ease(.74, .8, progress))
      bubbles.uTime.value = time
      bubbles.uLevel.value = level
      bubbles.uVelocity.value = velocity
      bubbles.uPointer.value.copy(pointer)
      bubbles.uStir.value = stir
      bubbles.uFill.value = fill
      nitro.glass.visible = finish && bubbles.uActivity.value > .001
      nitro.pool.visible = !finish && bubbles.uActivity.value > .001
      renderer.setRenderTarget(null)
      renderer.render(composite, camera)
      lastProgress = progress
      if (canvas.dataset.state !== 'ready') canvas.dataset.state = 'ready'
    },
    dispose() {
      observer.disconnect()
      window.removeEventListener('pointermove', pointerMove)
      canvas.removeEventListener('webglcontextlost', contextLost)
      canvas.removeEventListener('webglcontextrestored', resize)
      quad.geometry.dispose()
      surface.dispose()
      cream.dispose()
      nitro.geometry.dispose()
      nitro.glass.material.dispose()
      nitro.pool.material.dispose()
      typeTexture.dispose()
      density.dispose()
      nextDensity.dispose()
      renderer.dispose()
    },
  }
}
