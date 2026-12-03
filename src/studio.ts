import {
  ACESFilmicToneMapping, CanvasTexture, Color, CylinderGeometry, DirectionalLight,
  Group, HalfFloatType, LoadingManager, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  OrthographicCamera, PlaneGeometry, PMREMGenerator, Scene, SRGBColorSpace,
  UnsignedByteType, Vector2, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import dracoJs from 'three/addons/libs/draco/gltf/draco_decoder.js?url'
import dracoWasm from 'three/addons/libs/draco/gltf/draco_decoder.wasm?url'
import dracoWrapper from 'three/addons/libs/draco/gltf/draco_wasm_wrapper.js?url'
import { createPourMaterial } from './pourShader'
import type { ScrollFrame } from './scroll'

const decoderAssets: Record<string, string> = {
  '/draco/draco_decoder.js': dracoJs,
  '/draco/draco_decoder.wasm': dracoWasm,
  '/draco/draco_wasm_wrapper.js': dracoWrapper,
}

async function loadGlassware() {
  const manager = new LoadingManager()
  manager.setURLModifier(url => decoderAssets[url] ?? url)
  const draco = new DRACOLoader(manager).setDecoderPath('/draco/').setWorkerLimit(2)
  const loader = new GLTFLoader(manager).setDRACOLoader(draco)
  try {
    const files = ['coldbrew-bottle', 'rocks-glass', 'ice-cubes']
    const [bottle, glass, ice] = await Promise.all(files.map(name => loader.loadAsync(`/models/${name}.glb`)))
    return { bottle: bottle.scene, glass: glass.scene, ice: ice.scene }
  } finally {
    draco.dispose()
  }
}

function createStudioBackdrop() {
  const canvas = document.createElement('canvas')
  canvas.width = 1000
  canvas.height = 1000
  const ctx = canvas.getContext('2d')!
  const amber = ctx.createRadialGradient(720, 490, 34, 580, 570, 730)
  amber.addColorStop(0, '#d99453')
  amber.addColorStop(.48, '#a55b32')
  amber.addColorStop(.78, '#6f3a23')
  amber.addColorStop(1, '#35190f')
  ctx.fillStyle = amber
  ctx.fillRect(0, 0, 1000, 1000)

  const ground = ctx.createLinearGradient(0, 560, 0, 1000)
  ground.addColorStop(0, 'transparent')
  ground.addColorStop(.51, '#8e4d2b0d')
  ground.addColorStop(1, '#3c1e16b5')
  ctx.fillStyle = ground
  ctx.fillRect(0, 560, 1000, 440)

  ctx.strokeStyle = '#ffe9c137'
  ctx.lineWidth = 1
  for (const radius of [270, 273, 334]) {
    ctx.beginPath()
    ctx.arc(574, 495, radius, 0, 2 * Math.PI)
    ctx.stroke()
  }
  ctx.strokeStyle = '#ffe9c123'
  ctx.beginPath()
  ctx.moveTo(34, 495)
  ctx.lineTo(966, 495)
  ctx.moveTo(574, 86)
  ctx.lineTo(574, 910)
  ctx.stroke()

  ctx.fillStyle = '#ffd9a93d'
  ctx.font = '800 165px "Barlow Condensed", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('BRIGHTSIDE', 505, 314, 905)
  ctx.fillStyle = '#ffe8b85c'
  ctx.font = '500 20px "IBM Plex Mono", monospace'
  ctx.fillText('COLD BREW', 576, 546)

  // Soft contact shadows sit on the studio plate under the two live models.
  for (const [x, y, width, height] of [[355, 790, 260, 62], [677, 813, 228, 62]]) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(width, height)
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    shadow.addColorStop(0, '#1d0d07d5')
    shadow.addColorStop(.35, '#28130990')
    shadow.addColorStop(1, '#32190c00')
    ctx.fillStyle = shadow
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

export async function createStudio(canvas: HTMLCanvasElement, stage: HTMLElement) {
  const context = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
  })
  if (!context) {
    canvas.dataset.state = 'fallback'
    return null
  }

  const [{ bottle, glass, ice }] = await Promise.all([loadGlassware(), document.fonts.ready])
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, premultipliedAlpha: false })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.14
  renderer.transmissionResolutionScale = 0.65
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 30)
  camera.position.z = 9

  const room = new RoomEnvironment()
  const pmrem = new PMREMGenerator(renderer)
  const environment = pmrem.fromScene(room, .025)
  scene.environment = environment.texture
  scene.environmentIntensity = .83
  pmrem.dispose()
  room.dispose()

  const key = new DirectionalLight(0xffe3b9, 2.2)
  key.position.set(-3, 5, 6)
  const rim = new DirectionalLight(0xffb876, 2.65)
  rim.position.set(4, 3, -2)
  scene.add(key, rim)

  const plane = new PlaneGeometry(1, 1)
  const backdrop = createStudioBackdrop()
  const plateMaterial = new MeshBasicMaterial({ map: backdrop, toneMapped: false })
  const plate = new Mesh(plane, plateMaterial)
  plate.position.z = -3.4
  scene.add(plate)

  const products = new Group()
  products.rotation.x = .19
  bottle.position.set(-.63, .039, 0)
  bottle.rotation.y = -.12
  bottle.traverse(object => {
    if (!(object instanceof Mesh) || !(object.material instanceof MeshPhysicalMaterial)) return
    if (object.material.name === 'Roasted cold brew') {
      object.material.transmission = 0
      object.material.color.set('#3d190c')
    }
  })
  const tumbler = new Group()
  tumbler.position.set(.69, 0, .52)
  tumbler.add(glass, ice)
  // The outer glass samples opaque geometry in Three's transmission pass.
  // Frosted cores keep all three ice shapes visible through the tumbler wall.
  ice.traverse(object => {
    if (!(object instanceof Mesh) || !(object.material instanceof MeshPhysicalMaterial)) return
    object.material.transmission = 0
    object.material.color.set('#929a9e')
    object.material.roughness = .18
    object.material.clearcoat = .84
  })

  const coffeeMaterial = new MeshPhysicalMaterial({
    color: new Color('#40180a'),
    roughness: .20,
    transmission: 0,
    ior: 1.34,
    thickness: 0.54,
    attenuationDistance: .43,
    attenuationColor: new Color('#733817'),
  })
  const coffee = new Mesh(new CylinderGeometry(.687, .65, 1, 80), coffeeMaterial)
  tumbler.add(coffee)
  products.add(bottle, tumbler)
  scene.add(products)

  const target = new WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType,
  })
  const surface = createPourMaterial(target.texture)
  const composite = new Scene()
  const quadGeometry = new PlaneGeometry(2, 2)
  const quad = new Mesh(quadGeometry, surface)
  quad.frustumCulled = false
  composite.add(quad)
  const compositeCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const pointer = new Vector2(.5, .5)
  const drawingBuffer = new Vector2()
  let frameWidth = 1
  let frameHeight = 1
  let ready = false

  const resize = () => {
    const frame = canvas.getBoundingClientRect()
    const art = stage.getBoundingClientRect()
    frameWidth = Math.max(1, frame.width)
    frameHeight = Math.max(1, frame.height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5, 1600 / frameWidth, 1150 / frameHeight))
    renderer.setSize(frameWidth, frameHeight, false)
    renderer.getDrawingBufferSize(drawingBuffer)
    target.setSize(drawingBuffer.x, drawingBuffer.y)
    surface.uniforms.uResolution.value.copy(drawingBuffer)
    surface.uniforms.uStage.value.set(
      (art.left - frame.left) / frameWidth,
      (frame.bottom - art.bottom) / frameHeight,
      art.width / frameWidth,
      art.height / frameHeight,
    )

    const extent = 2.5
    const unit = extent * 2 / frameHeight
    camera.left = -frameWidth * unit / 2
    camera.right = frameWidth * unit / 2
    camera.top = extent
    camera.bottom = -extent
    camera.updateProjectionMatrix()
    const centerX = (art.left + art.width / 2 - frame.left - frameWidth / 2) * unit
    const centerY = (frame.top + frameHeight / 2 - art.top - art.height / 2) * unit
    plate.scale.set(art.width * unit, art.height * unit, 1)
    plate.position.set(centerX, centerY, -3.4)
    products.scale.setScalar(Math.min(art.height / 4.16, art.width / 3.5) * unit)
    products.position.set(centerX, centerY - art.height * unit * .31, 0)
  }

  const movePointer = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    pointer.set(event.clientX / frameWidth, 1 - event.clientY / frameHeight)
  }
  const resetPointer = () => pointer.set(.5, .5)
  const contextLost = (event: Event) => {
    event.preventDefault()
    canvas.dataset.state = 'fallback'
    ready = false
  }
  const contextRestored = () => resize()
  const observer = new ResizeObserver(resize)
  observer.observe(stage)
  observer.observe(canvas)
  window.addEventListener('pointermove', movePointer)
  document.documentElement.addEventListener('pointerleave', resetPointer)
  canvas.addEventListener('webglcontextlost', contextLost)
  canvas.addEventListener('webglcontextrestored', contextRestored)
  resize()

  return {
    render({ progress, velocity, time }: ScrollFrame) {
      if (document.hidden || context.isContextLost()) return
      surface.uniforms.uProgress.value = progress
      surface.uniforms.uVelocity.value = velocity
      surface.uniforms.uTime.value = time
      if (time > 0) surface.uniforms.uPointer.value.lerp(pointer, .065)

      bottle.rotation.y = -.12 + progress * .21
      const fill = .08 + Math.min(1, progress * 1.42) * .76
      coffee.scale.y = fill
      coffee.position.y = .24 + fill / 2
      coffee.rotation.z = -velocity * .037
      ice.position.y = -.15 + progress * .23 + Math.sin(time * 1.25) * .024
      ice.rotation.y = Math.sin(time * .6 + progress * 4) * .088

      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      renderer.render(composite, compositeCamera)
      if (!ready) {
        ready = true
        canvas.dataset.state = 'ready'
      }
    },
    dispose() {
      observer.disconnect()
      window.removeEventListener('pointermove', movePointer)
      document.documentElement.removeEventListener('pointerleave', resetPointer)
      canvas.removeEventListener('webglcontextlost', contextLost)
      canvas.removeEventListener('webglcontextrestored', contextRestored)
      scene.traverse(object => {
        if (!(object instanceof Mesh)) return
        object.geometry.dispose()
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        for (const material of materials) material.dispose()
      })
      quadGeometry.dispose()
      surface.dispose()
      backdrop.dispose()
      environment.dispose()
      target.dispose()
      renderer.dispose()
    },
  }
}
