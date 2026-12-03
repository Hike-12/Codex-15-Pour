import {
  ACESFilmicToneMapping, CanvasTexture, Color, CylinderGeometry, DirectionalLight, Group,
  HalfFloatType, InstancedMesh, LoadingManager, Mesh, MeshPhysicalMaterial, Object3D,
  OrthographicCamera, PlaneGeometry, PMREMGenerator, Scene, UnsignedByteType, Vector2,
  Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import dracoJs from 'three/addons/libs/draco/gltf/draco_decoder.js?url'
import dracoWasm from 'three/addons/libs/draco/gltf/draco_decoder.wasm?url'
import dracoWrapper from 'three/addons/libs/draco/gltf/draco_wasm_wrapper.js?url'
import { createCreamMaterial, createPourMaterial, ease, poolLevel, waterlineAt } from './pourShader'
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

export async function createStudio(canvas: HTMLCanvasElement, headline: HTMLElement) {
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
  ])

  const renderer = new WebGLRenderer({ canvas, context, alpha: false })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.06
  renderer.transmissionResolutionScale = .63
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 2.5, -2.5, .1, 30)
  camera.position.z = 9

  const room = new RoomEnvironment()
  const pmrem = new PMREMGenerator(renderer)
  const environment = pmrem.fromScene(room, .025)
  scene.environment = environment.texture
  scene.environmentIntensity = .79
  room.dispose()
  pmrem.dispose()

  const key = new DirectionalLight(0xffecd4, 2.05)
  key.position.set(-3.5, 5, 6)
  const rim = new DirectionalLight(0xffbf85, 2.35)
  rim.position.set(4, 2.5, -2)
  scene.add(key, rim)

  setPhysical(bottle, material => {
    if (material.name === 'Roasted cold brew') {
      material.transmission = 0
      material.color.set('#36160b')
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
  setPhysical(glass, material => {
    material.roughness = .082
    material.thickness = .28
  })
  setPhysical(ice, material => {
    // Frosted ice faces are also visible to the glass's screen-space transmission pass.
    material.transmission = 0
    material.color.set('#9ca8ad')
    material.roughness = .18
    material.clearcoat = .84
  })
  const coffeeBody = new MeshPhysicalMaterial({
    color: new Color('#391508'), roughness: .23, ior: 1.34, clearcoat: .44,
  })
  const coffeeTop = new MeshPhysicalMaterial({
    color: new Color('#492010'), roughness: .41, ior: 1.34,
    specularIntensity: .37, envMapIntensity: .48,
  })
  const coffee = new Mesh(new CylinderGeometry(.682, .65, 1, 80), [coffeeBody, coffeeTop, coffeeBody])
  tumbler.add(coffee)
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
  const typeCanvas = document.createElement('canvas')
  const typeContext = typeCanvas.getContext('2d')!
  const typeTexture = new CanvasTexture(typeCanvas)
  const surface = createPourMaterial(objectsTarget.texture, typeTexture)
  const cream = createCreamMaterial()
  let density = new WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false })
  let nextDensity = density.clone()
  const quad = new Mesh(new PlaneGeometry(2, 2), surface)
  quad.frustumCulled = false
  const composite = new Scene()
  composite.add(quad)
  const quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const bufferSize = new Vector2()
  const pointer = new Vector2(.5, .5)
  const pointerTarget = pointer.clone()
  const push = new Vector2()
  const motion = new Vector2()
  const projected = new Vector3()
  let frameRect = canvas.getBoundingClientRect()
  let worldWidth = 5
  let compact = false
  let ready = false
  let needsDraw = true
  let creamWasActive = false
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
    needsDraw = true
  }

  const resize = () => {
    frameRect = canvas.getBoundingClientRect()
    const width = Math.max(1, frameRect.width)
    const height = Math.max(1, frameRect.height)
    compact = width < 641
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6, 1600 / width, 1150 / height))
    renderer.setSize(width, height, false)
    renderer.getDrawingBufferSize(bufferSize)
    objectsTarget.setSize(bufferSize.x, bufferSize.y)
    surface.uniforms.uResolution.value.copy(bufferSize)
    typeCanvas.width = bufferSize.x
    typeCanvas.height = bufferSize.y
    density.setSize(compact ? 240 : 432, 288)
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
  window.addEventListener('pointermove', pointerMove)
  canvas.addEventListener('webglcontextlost', contextLost)
  canvas.addEventListener('webglcontextrestored', resize)
  resize()

  const xWorld = (value: number) => (value - .5) * worldWidth
  const yWorld = (value: number) => (value - .5) * 5
  const lineAt = (x: number) => waterlineAt(x, level, time, velocity, pointer.x, stir)

  function drawCream(progress: number, dt: number) {
    if (progress < .45 || progress > .82) {
      creamWasActive = false
      return
    }
    const seed = !creamWasActive || Math.abs(progress - lastProgress) > .08
    const uniforms = cream.uniforms
    uniforms.tPrevious.value = density.texture
    uniforms.uPointer.value.copy(pointer)
    uniforms.uPush.value.copy(push)
    uniforms.uStir.value = stir
    uniforms.uTime.value = time
    uniforms.uDt.value = dt
    uniforms.uLevel.value = level
    uniforms.uProgress.value = progress
    uniforms.uSeed.value = seed ? 1 : 0
    quad.material = cream
    renderer.setRenderTarget(nextDensity)
    renderer.render(composite, quadCamera)
    ;[density, nextDensity] = [nextDensity, density]
    surface.uniforms.tCream.value = density.texture
    creamWasActive = true
  }

  return {
    redrawType,
    isWet(clientX: number, clientY: number) {
      const x = (clientX - frameRect.left) / frameRect.width
      const y = 1 - (clientY - frameRect.top) / frameRect.height
      return y < lineAt(x)
    },
    render(frame: ScrollFrame) {
      if (document.hidden || context.isContextLost()) return
      const progress = frame.progress
      if (frame.time === 0 && progress === lastProgress && !needsDraw) return
      needsDraw = false
      const dt = frame.time ? Math.max(.008, Math.min(.035, frame.time - lastTime)) : 1 / 60
      lastTime = frame.time
      time = frame.time
      velocity = frame.velocity
      level = poolLevel(progress)
      if (time > 0) {
        motion.copy(pointerTarget).sub(pointer)
        pointer.addScaledVector(motion, 1 - Math.exp(-dt * 19))
        const speed = Math.min(1, motion.length() * 15)
        const under = pointer.y < lineAt(pointer.x) + .035
        stir += ((under ? speed : 0) - stir) * (1 - Math.exp(-dt * (under ? 12 : 4)))
        push.lerp(motion.multiplyScalar(7).clampLength(0, .9), 1 - Math.exp(-dt * 10))
      }

      const tip = ease(.012, .124, progress)
      const lift = ease(.18, .36, progress)
      bottlePivot.visible = lift < .999
      const bottleX = .735 + tip * .063 + lift * .16
      const bottleY = (compact ? .475 : .545) + tip * .14 + lift * .67
      bottlePivot.position.set(xWorld(bottleX), yWorld(bottleY) + Math.sin(time * 1.24) * .036, .28)
      bottlePivot.scale.setScalar(Math.min(compact ? .70 : 1.04, worldWidth * .49))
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

      const glassIn = ease(.733, .889, progress)
      const glassX = (compact ? .712 : .755) + .12 * (1 - glassIn)
      const glassY = (compact ? .245 : .23) - .30 * (1 - glassIn)
      const glassScale = Math.min(1.52, worldWidth * (compact ? .355 : .43))
      tumbler.visible = progress >= .733
      tumbler.position.set(xWorld(glassX), yWorld(glassY), .29)
      tumbler.scale.setScalar(glassScale)
      const fill = .04 + ease(.79, .994, progress) * .78
      coffee.scale.y = fill
      coffee.position.y = .24 + fill / 2
      coffee.rotation.z = -velocity * .027
      ice.position.y = -.16 + fill * .105 + Math.sin(time * 1.8) * .024
      ice.rotation.y = Math.sin(time * .74) * .10

      const beanIn = ease(.148, .215, progress)
      const beanOut = ease(.433, .52, progress)
      beans.visible = beanIn > .001 && beanOut < .999
      if (beans.visible) {
        for (let index = 0; index < beans.count; index++) {
          const phase = index * 2.37
          const x = .057 + .0974 * index + Math.sin(time * .73 + phase) * .016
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
      uniforms.uProgress.value = progress
      uniforms.uLevel.value = level
      uniforms.uVelocity.value = velocity
      uniforms.uTime.value = time
      uniforms.uPointer.value.copy(pointer)
      uniforms.uStir.value = stir
      if (progress < .75) {
        const lipX = (projected.x + 1) / 2
        const lipY = (projected.y + 1) / 2
        const streamToPool = ease(.20, .36, progress)
        const sourceX = lipX + (.62 - lipX) * streamToPool
        const sourceY = Math.min(1.07, lipY + (1.05 - lipY) * streamToPool)
        uniforms.uSpout.value.set(sourceX, sourceY)
        const landX = sourceX + .072 + tip * .025
        uniforms.uLanding.value.set(landX, Math.min(sourceY - .04, Math.max(.015, lineAt(landX) - .02)))
      } else {
        uniforms.uSpout.value.set(compact ? 1.00 : .94, compact ? 1.08 : 1.03)
        uniforms.uLanding.value.set(glassX - .045, glassY + glassScale * (.34 + fill) / 5)
      }

      renderer.setRenderTarget(objectsTarget)
      renderer.render(scene, camera)
      drawCream(progress, dt)
      quad.material = surface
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
      typeTexture.dispose()
      environment.dispose()
      objectsTarget.dispose()
      density.dispose()
      nextDensity.dispose()
      renderer.dispose()
    },
  }
}
