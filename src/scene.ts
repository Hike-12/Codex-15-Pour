import {
  ACESFilmicToneMapping, BufferAttribute, CanvasTexture, Color, CylinderGeometry, DataTexture,
  DirectionalLight, FrontSide, Group, HalfFloatType, InstancedMesh, LinearFilter, LinearSRGBColorSpace,
  LoadingManager, MathUtils, Mesh, MeshPhysicalMaterial, Object3D,
  OrthographicCamera, PlaneGeometry, PMREMGenerator, Scene, SRGBColorSpace, TextureLoader,
  UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import dracoJs from 'three/addons/libs/draco/gltf/draco_decoder.js?url'
import dracoWasm from 'three/addons/libs/draco/gltf/draco_decoder.wasm?url'
import dracoWrapper from 'three/addons/libs/draco/gltf/draco_wasm_wrapper.js?url'
import { createCreamMaterial, createPourMaterial, ease, poolLevel, waterlineAt } from './pourShader'
import { createNitro } from './nitro'
import type { ScrollFrame } from './scroll'

const decoderAssets: Record<string, string> = {
  '/draco/draco_decoder.js': dracoJs,
  '/draco/draco_decoder.wasm': dracoWasm,
  '/draco/draco_wasm_wrapper.js': dracoWrapper,
}

async function loadObjects() {
  const manager = new LoadingManager()
  manager.setURLModifier(url => decoderAssets[url] ?? url)
  const draco = new DRACOLoader(manager).setDecoderPath('/draco/').setWorkerLimit(2)
  const loader = new GLTFLoader(manager).setDRACOLoader(draco)
  try {
    const files = ['coldbrew-bottle', 'rocks-glass', 'ice-cubes', 'coffee-bean']
    const [bottle, glass, ice, bean] = await Promise.all(files.map(name => loader.loadAsync(`/models/${name}.glb`)))
    return { bottle: bottle.scene, glass: glass.scene, ice: ice.scene, bean: bean.scene }
  } finally {
    draco.dispose()
  }
}

function setPhysical(group: Group, edit: (material: MeshPhysicalMaterial) => void) {
  group.traverse(object => {
    if (object instanceof Mesh && object.material instanceof MeshPhysicalMaterial) edit(object.material)
  })
}

function makeGlassThicknessMap(glass: Group) {
  const rows = 32
  const values = new Uint8Array(rows * 4)
  for (let row = 0; row < rows; row++) {
    const height = row / (rows - 1)
    const thickness = .19 + .81 * (1 - ease(.17, .32, height)) + .11 * ease(.91, 1, height)
    const sample = Math.round(thickness * 255)
    values.set([sample, sample, sample, 255], row * 4)
  }
  const map = new DataTexture(values, 1, rows)
  map.magFilter = map.minFilter = LinearFilter
  map.channel = 1
  map.needsUpdate = true

  glass.traverse(object => {
    if (!(object instanceof Mesh)) return
    const position = object.geometry.getAttribute('position')
    const uv = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i++) {
      uv[i * 2] = .5
      uv[i * 2 + 1] = (position.getY(i) - .035) / (1.197 - .035)
    }
    object.geometry.setAttribute('uv1', new BufferAttribute(uv, 2))
  })
  return map
}

export async function createScene(canvas: HTMLCanvasElement, headline: HTMLElement, stage: HTMLElement) {
  const context = canvas.getContext('webgl2', {
    alpha: false, antialias: false, powerPreference: 'high-performance',
  })
  if (!context) {
    canvas.dataset.state = 'fallback'
    return null
  }

  const [{ bottle, glass, ice, bean }] = await Promise.all([
    loadObjects(),
    document.fonts.load('400 128px "Instrument Serif"'),
    document.fonts.load('italic 400 128px "Instrument Serif"'),
    document.fonts.load('400 11px "IBM Plex Mono"'),
    document.fonts.load('500 11px "IBM Plex Mono"'),
  ])

  const renderer = new WebGLRenderer({ canvas, context, alpha: false })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.01
  renderer.transmissionResolutionScale = .57
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 2.5, -2.5, .1, 30)
  camera.position.z = 9

  const room = new RoomEnvironment()
  const pmrem = new PMREMGenerator(renderer)
  const environment = pmrem.fromScene(room, .025)
  scene.environment = environment.texture
  scene.environmentIntensity = .72
  room.dispose()
  pmrem.dispose()

  const key = new DirectionalLight(0xffecd4, 1.73)
  key.position.set(-3.5, 5, 6)
  const rim = new DirectionalLight(0xffd7a6, 2.15)
  rim.position.set(4, 2.5, -2)
  scene.add(key, rim)

  setPhysical(bottle, material => {
    if (material.name === 'Roasted cold brew') {
      material.transmission = 0
      material.color.set('#21100a')
      material.roughness = .26
    }
  })
  const bottlePivot = new Group()
  bottle.position.y = -1.555
  bottlePivot.add(bottle)
  scene.add(bottlePivot)
  const cap = bottle.getObjectByName('Soft-touch_cap') ?? bottle.getObjectByName('Soft-touch cap')
  const capPosition = cap?.position.clone()

  const tumbler = new Group()
  tumbler.rotation.x = .23
  tumbler.add(glass, ice)
  const crystal = { transmission: .94, ior: 1.5, thickness: .8, roughness: .06, side: FrontSide }
  const glassThickness = makeGlassThicknessMap(glass)
  setPhysical(glass, material => {
    // The pressed base uses full thickness. The sidewalls carry a shorter optical path.
    material.setValues({ ...crystal, thicknessMap: glassThickness, envMapIntensity: .80 })
    material.color.set('#fffdfa')
  })
  setPhysical(ice, material => {
    material.setValues(crystal)
    material.color.set('#f7f5ef')
    material.clearcoat = .35
  })
  const coffeeBody = new MeshPhysicalMaterial({
    color: new Color('#2b0e04'), roughness: .46, ior: 1.34,
    specularIntensity: .18, envMapIntensity: .3,
  })
  const coffeeTop = new MeshPhysicalMaterial({
    color: new Color('#411708'), roughness: .36, ior: 1.34,
    specularIntensity: .30, envMapIntensity: .42,
  })
  const coffee = new Mesh(new CylinderGeometry(.682, .65, 1, 80), [coffeeBody, coffeeTop, coffeeBody])
  const nitro = createNitro()
  tumbler.add(coffee, nitro.glass)
  const icePoses = ice.children.map(cube => ({
    cube,
    y: cube.position.y,
    rotation: cube.rotation.clone(),
  }))
  scene.add(tumbler)

  let beanMesh: Mesh | undefined
  bean.traverse(object => {
    if (object instanceof Mesh) beanMesh = object
  })
  if (!beanMesh) throw new Error('Coffee bean geometry is missing')
  const beans = new InstancedMesh(beanMesh.geometry, beanMesh.material, 10)
  beans.frustumCulled = false
  scene.add(beans)
  const beanPose = new Object3D()

  const objectsTarget = new WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType,
  })
  const paperTarget = new WebGLRenderTarget(1, 1, { depthBuffer: false, colorSpace: LinearSRGBColorSpace })
  const iceTarget = new WebGLRenderTarget(1, 1, { type: objectsTarget.texture.type, colorSpace: LinearSRGBColorSpace })
  const typeCanvas = document.createElement('canvas')
  const typeContext = typeCanvas.getContext('2d')!
  const typeTexture = new CanvasTexture(typeCanvas)
  const surface = createPourMaterial(objectsTarget.texture, typeTexture)
  const textureLoader = new TextureLoader()
  const studioTextures = ([
    ['roast', surface.uniforms.tRoast, surface.uniforms.uHasRoast],
    ['oat', surface.uniforms.tOat, surface.uniforms.uHasOat],
  ] as const).map(([name, sampler, availability]) => {
    const texture = textureLoader.load(`/studio/${name}.webp`, () => {
      availability.value = true
      needsDraw = true
    }, undefined, () => {})
    texture.colorSpace = SRGBColorSpace
    sampler.value = texture
    return texture
  })
  const cream = createCreamMaterial()
  let density = new WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false })
  let nextDensity = density.clone()
  const quad = new Mesh(new PlaneGeometry(2, 2), surface)
  quad.frustumCulled = false
  const composite = new Scene()
  composite.add(quad, nitro.pool)
  const quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const bufferSize = new Vector2()
  const pointer = new Vector2(.5, .5)
  const pointerTarget = pointer.clone()
  const push = new Vector2()
  const motion = new Vector2()
  const projected = new Vector3()
  const layout = headline.closest('.grid')!
  const header = layout.querySelector('.site-header')!
  const footer = layout.querySelector('.scroll-footer')!
  const stageBounds = new Vector4()
  const field = new Vector2()
  let frameRect = canvas.getBoundingClientRect()
  let worldWidth = 5
  let compact = false
  let ready = false
  let needsDraw = true
  let creamWasActive = false
  let lastCreamTime = -1
  let lastObjectsTime = -1
  let hasDryPaper = false
  let lastProgress = -1
  let lastTime = 0
  let level = -.1
  let stir = 0
  let time = 0
  let velocity = 0

  const redrawType = () => {
    const scale = typeCanvas.width / Math.max(1, frameRect.width)
    typeContext.setTransform(scale, 0, 0, scale, 0, 0)
    typeContext.clearRect(0, 0, frameRect.width, frameRect.height)
    typeContext.fillStyle = '#fff'
    typeContext.textBaseline = 'alphabetic'
    for (const span of headline.querySelectorAll('span')) {
      const type = getComputedStyle(span)
      const bounds = span.getBoundingClientRect()
      typeContext.font = `${type.fontStyle} ${type.fontWeight} ${type.fontSize} ${type.fontFamily}`
      typeContext.letterSpacing = type.letterSpacing === 'normal' ? '0px' : type.letterSpacing
      const text = span.textContent?.trimEnd() ?? ''
      const metrics = typeContext.measureText(text)
      const leading = (bounds.height - metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
      typeContext.fillText(text, bounds.left - frameRect.left,
        bounds.top - frameRect.top + leading + metrics.fontBoundingBoxAscent)
    }
    typeTexture.needsUpdate = true
    hasDryPaper = false
    needsDraw = true
  }

  const resize = () => {
    frameRect = canvas.getBoundingClientRect()
    const width = Math.max(1, frameRect.width)
    const height = Math.max(1, frameRect.height)
    const stageRect = stage.getBoundingClientRect()
    stageBounds.set(
      (stageRect.left - frameRect.left) / width,
      1 - (stageRect.bottom - frameRect.top) / height,
      (stageRect.right - frameRect.left) / width,
      1 - (stageRect.top - frameRect.top) / height,
    )
    compact = stageRect.width > width * .60
    field.set(compact ? stageBounds.y : 1 - (footer.getBoundingClientRect().top - frameRect.top) / height + .008,
      compact ? stageBounds.w : Math.max(stageBounds.w, 1 - (header.getBoundingClientRect().bottom - frameRect.top + 8) / height))
    surface.uniforms.uStage.value.copy(stageBounds)
    surface.uniforms.uField.value.copy(field)
    surface.uniforms.uStageOnly.value = compact
    nitro.pool.material.uniforms.uPoolBounds.value.set(
      compact ? stageBounds.x : 0, compact ? stageBounds.z : 1, field.x,
    )
    const pixelRatio = Math.min(window.devicePixelRatio, 1.5)
    renderer.setPixelRatio(Math.min(pixelRatio, 1600 / width, 1150 / height))
    renderer.setSize(width, height, false)
    renderer.getDrawingBufferSize(bufferSize)
    objectsTarget.setSize(bufferSize.x, bufferSize.y)
    paperTarget.setSize(bufferSize.x, bufferSize.y)
    // The ice sits behind the glass and is filtered by transmission anyway.
    // Keep the final glass silhouette and lettering at full buffer resolution.
    iceTarget.setSize(Math.max(1, Math.round(bufferSize.x * .72)), Math.max(1, Math.round(bufferSize.y * .72)))
    surface.uniforms.uResolution.value.copy(bufferSize)
    nitro.pool.material.uniforms.uScale.value = renderer.getPixelRatio()
    nitro.glass.material.uniforms.uScale.value = renderer.getPixelRatio()
    typeCanvas.width = bufferSize.x
    typeCanvas.height = bufferSize.y
    density.setSize(compact ? 224 : 348, 236)
    nextDensity.setSize(density.width, density.height)
    creamWasActive = false
    worldWidth = 5 * width / height
    camera.left = -worldWidth / 2
    camera.right = worldWidth / 2
    camera.updateProjectionMatrix()
    redrawType()
  }

  const pointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    pointerTarget.set((event.clientX - frameRect.left) / frameRect.width,
      1 - (event.clientY - frameRect.top) / frameRect.height)
  }
  const contextLost = (event: Event) => {
    event.preventDefault()
    ready = false
    canvas.dataset.state = 'fallback'
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  observer.observe(stage)
  window.addEventListener('pointermove', pointerMove)
  canvas.addEventListener('webglcontextlost', contextLost)
  canvas.addEventListener('webglcontextrestored', resize)
  resize()

  const xWorld = (value: number) => (value - .5) * worldWidth
  const yWorld = (value: number) => (value - .5) * 5
  const stageX = (value: number) => MathUtils.lerp(stageBounds.x, stageBounds.z, value)
  const stageY = (value: number) => MathUtils.lerp(stageBounds.y, stageBounds.w, value)
  const lineAt = (x: number) => waterlineAt(x, level, time, velocity, pointer.x, stir)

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
    renderer.setRenderTarget(nextDensity)
    renderer.render(composite, quadCamera)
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
      return y > field.x && y < lineAt(x) && (!compact || (x > stageBounds.x && x < stageBounds.z))
    },
    render(frame: ScrollFrame) {
      if (document.hidden || context.isContextLost()) return
      const progress = frame.progress
      if (frame.time === 0 && progress === lastProgress && !needsDraw) return
      const layoutChanged = needsDraw
      needsDraw = false
      const dt = frame.time ? Math.max(.008, Math.min(.035, frame.time - lastTime)) : 1 / 60
      lastTime = frame.time
      time = frame.time
      velocity = frame.velocity
      level = MathUtils.lerp(field.x, field.y, poolLevel(progress))
      if (time > 0) {
        motion.copy(pointerTarget).sub(pointer)
        pointer.addScaledVector(motion, 1 - Math.exp(-dt * 19))
        const speed = Math.min(1, motion.length() * 15)
        const under = pointer.y < lineAt(pointer.x) + .035
        stir += ((under ? speed : 0) - stir) * (1 - Math.exp(-dt * (under ? 12 : 4)))
        push.lerp(motion.multiplyScalar(7).clampLength(0, .9), 1 - Math.exp(-dt * 10))
      }

      const tip = ease(.012, .124, progress)
      const lift = ease(.153, .265, progress)
      const studioWidth = worldWidth * (stageBounds.z - stageBounds.x)
      const studioHeight = 5 * (stageBounds.w - stageBounds.y)
      bottlePivot.visible = progress > .005 && lift < .999
      const bottleX = stageX(.50 + tip * .20 + lift * .58)
      const bottleY = stageY(.50 + tip * .14 + lift * .65)
      bottlePivot.position.set(xWorld(bottleX), yWorld(bottleY) + Math.sin(time * 1.24) * .036, .28)
      bottlePivot.scale.setScalar(Math.min(studioHeight * .247, studioWidth * .45))
      bottlePivot.rotation.set(.10 + tip * .21, -.16 - tip * .13, -.175 + tip * 1.94)
      if (cap && capPosition) {
        const unscrew = ease(.018, .094, progress)
        cap.position.copy(capPosition)
        cap.position.y += unscrew * .29
        cap.position.z -= unscrew * .38
        cap.visible = unscrew < .99
      }
      camera.updateMatrixWorld()
      bottlePivot.updateMatrixWorld()
      projected.set(0, 3.01, .045)
      bottle.localToWorld(projected)
      projected.project(camera)

      const finish = progress >= .8
      const glassIn = ease(.80, .91, progress)
      const glassX = stageX(.51 + .15 * (1 - glassIn))
      const glassY = stageY(.237 - .36 * (1 - glassIn))
      const glassScale = Math.min(studioHeight * .49, studioWidth * .48)
      tumbler.visible = finish
      tumbler.position.set(xWorld(glassX), yWorld(glassY), .29)
      tumbler.scale.setScalar(glassScale)
      const fill = .04 + ease(.81, .99, progress) * .62
      coffee.scale.y = fill
      coffee.position.y = .24 + fill / 2
      coffee.rotation.z = -velocity * .027
      ice.position.y = -.09 + fill * .135
      icePoses.forEach(({ cube, y, rotation }, index) => {
        const phase = index * 2.1
        cube.position.y = y + (Math.sin(time * 1.55 + phase) - Math.sin(phase)) * .018
        cube.rotation.set(
          rotation.x + Math.sin(time * .92 + phase) * .045,
          rotation.y + Math.sin(time * .77 - phase) * .086,
          rotation.z + Math.sin(time * .53 + phase) * .043,
        )
      })

      const beanIn = ease(.148, .215, progress)
      const beanOut = ease(.433, .52, progress)
      beans.visible = beanIn > .001 && beanOut < .999
      if (beans.visible) {
        for (let index = 0; index < beans.count; index++) {
          const phase = index * 2.37
          const x = stageX(.045 + .100 * index + Math.sin(time * .73 + phase) * .017)
          const y = lineAt(x) - .026 - beanOut * .066 + Math.sin(time * 2 + phase) * .014
          beanPose.position.set(xWorld(x), yWorld(y), .32 + .045 * index)
          beanPose.rotation.set(time * .81 + phase, time * 1.19 - phase, -.23 + Math.sin(time * .96 + phase) * 1.21)
          beanPose.scale.setScalar((.22 + .065 * (1 + Math.sin(phase))) * beanIn * (1 - beanOut))
          beanPose.updateMatrix()
          beans.setMatrixAt(index, beanPose.matrix)
        }
        beans.instanceMatrix.needsUpdate = true
      }

      const uniforms = surface.uniforms
      const hasObjects = finish || bottlePivot.visible || beans.visible
      uniforms.uHasObjects.value = hasObjects
      const glassRadius = glassScale * .79 / worldWidth + .008
      uniforms.uGlassBounds.value.set(
        glassX - glassRadius, glassY - .055,
        glassX + glassRadius, glassY + glassScale * .282,
      )
      uniforms.uProgress.value = progress
      uniforms.uLevel.value = level
      uniforms.uVelocity.value = velocity
      uniforms.uTime.value = time
      uniforms.uPointer.value.copy(pointer)
      uniforms.uStir.value = stir
      if (!finish) {
        const lipX = (projected.x + 1) / 2
        const lipY = (projected.y + 1) / 2
        const streamToPool = ease(.165, .265, progress)
        const sourceX = MathUtils.lerp(lipX, stageX(.86), streamToPool)
        const sourceY = Math.min(1.07, MathUtils.lerp(lipY, stageY(1.035), streamToPool))
        uniforms.uSpout.value.set(sourceX, sourceY)
        const lipLanding = lipX + .072 + tip * .025
        const landX = MathUtils.lerp(lipLanding, stageX(.91), streamToPool)
        uniforms.uLanding.value.set(landX, Math.min(sourceY - .04, Math.max(stageBounds.y + .015, lineAt(landX) - .02)))
      } else {
        uniforms.uSpout.value.set(stageX(.91), stageY(1.035))
        uniforms.uLanding.value.set(glassX - .045, glassY + glassScale * (.34 + fill) / 5)
      }

      nitro.pool.visible = false
      drawCream(progress, dt)
      quad.material = surface
      const bubbles = (finish ? nitro.glass : nitro.pool).material.uniforms
      bubbles.uActivity.value = finish
        ? ease(.80, .93, progress)
        : ease(.145, .27, progress) * (1 - ease(.74, .8, progress))
      bubbles.uTime.value = time
      bubbles.uLevel.value = level
      bubbles.uVelocity.value = velocity
      bubbles.uPointer.value.copy(pointer)
      bubbles.uStir.value = stir
      bubbles.uFill.value = fill

      const sceneChanged = layoutChanged || progress !== lastProgress
      const settledGlass = finish && progress >= .995 && Math.abs(velocity) < .025
      const refreshOptics = finish && (!settledGlass || sceneChanged || time - lastObjectsTime >= .029)
      if (refreshOptics) {
        // Each transmission pass refracts the preceding layer, including the live shader.
        const dry = level < field.x - .035
        if (!dry || !hasDryPaper) {
          uniforms.uRenderPass.value = 1
          uniforms.tPaper.value = objectsTarget.texture
          renderer.setRenderTarget(paperTarget)
          renderer.render(composite, quadCamera)
          hasDryPaper = dry
        }

        scene.background = paperTarget.texture
        glass.visible = false
        ice.visible = coffee.visible = nitro.glass.visible = true
        renderer.setRenderTarget(iceTarget)
        renderer.render(scene, camera)

        scene.background = iceTarget.texture
        glass.visible = true
        ice.visible = coffee.visible = nitro.glass.visible = false
      } else if (!finish) {
        scene.background = null
      }
      // The idle bottle and settled glass barely move between optical passes.
      // Keep the compositing pass at full refresh and update optics every scroll frame.
      const drawObjects = finish ? refreshOptics : hasObjects && (beans.visible
        || sceneChanged || time - lastObjectsTime >= .029)
      if (drawObjects) {
        renderer.setRenderTarget(objectsTarget)
        renderer.render(scene, camera)
        lastObjectsTime = time
      }

      uniforms.uRenderPass.value = finish ? 2 : 0
      uniforms.tPaper.value = paperTarget.texture
      nitro.pool.visible = !finish && bubbles.uActivity.value > .001
      renderer.setRenderTarget(null)
      renderer.render(composite, quadCamera)
      lastProgress = progress
      if (!ready) {
        ready = true
        canvas.dataset.state = 'ready'
      }
    },
    dispose() {
      observer.disconnect()
      window.removeEventListener('pointermove', pointerMove)
      canvas.removeEventListener('webglcontextlost', contextLost)
      canvas.removeEventListener('webglcontextrestored', resize)
      const geometries = new Set<Mesh['geometry']>()
      const materials = new Set<Mesh['material']>()
      scene.traverse(object => {
        if (!(object instanceof Mesh)) return
        geometries.add(object.geometry)
        materials.add(object.material)
      })
      geometries.forEach(geometry => geometry.dispose())
      materials.forEach(value => (Array.isArray(value) ? value : [value]).forEach(material => material.dispose()))
      quad.geometry.dispose()
      surface.dispose()
      cream.dispose()
      nitro.geometry.dispose()
      nitro.glass.material.dispose()
      nitro.pool.material.dispose()
      glassThickness.dispose()
      studioTextures.forEach(texture => texture.dispose())
      typeTexture.dispose()
      environment.dispose()
      objectsTarget.dispose()
      paperTarget.dispose()
      iceTarget.dispose()
      density.dispose()
      nextDensity.dispose()
      renderer.dispose()
    },
  }
}
