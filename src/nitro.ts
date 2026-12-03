import { BufferAttribute, BufferGeometry, GLSL3, Points, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three'
import { surfaceFunction } from './pourShader'

const bubbleCount = 1500

export function createNitro() {
  const geometry = new BufferGeometry()
  // The vertex shader derives all positions and lifetimes from gl_VertexID.
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(bubbleCount * 3), 3))
  const pool = createBubbles(geometry, false)
  const glass = createBubbles(geometry, true)
  return { pool, glass, geometry }
}

function createBubbles(geometry: BufferGeometry, inGlass: boolean) {
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uInGlass: { value: inGlass },
      uActivity: { value: 0 },
      uFill: { value: 0 },
      uLevel: { value: 0 },
      uTime: { value: 0 },
      uVelocity: { value: 0 },
      uStir: { value: 0 },
      uScale: { value: 1 },
      uPointer: { value: new Vector2(.5, .5) },
      uPoolBounds: { value: new Vector3(0, 1, 0) },
      uGlass: { value: new Vector4() },
    },
    vertexShader: /* glsl */ `
      uniform bool uInGlass;
      uniform float uActivity;
      uniform float uFill;
      uniform float uLevel;
      uniform float uTime;
      uniform float uVelocity;
      uniform float uStir;
      uniform float uScale;
      uniform vec2 uPointer;
      uniform vec3 uPoolBounds;
      uniform vec4 uGlass;
      out float vAlpha;
      out float vFleck;
      ${surfaceFunction}

      float seed(float id) {
        id = fract(id * .1031);
        id *= id + 33.33;
        return fract(id * (id + id));
      }

      void main() {
        float id = float(gl_VertexID) + 1.0;
        float a = seed(id * 1.17);
        float b = seed(id * 2.53);
        float c = seed(id * 5.91);
        float phase = fract(b + uTime * (.08 + .19 * c));
        float drift = sin(uTime * (.72 + a) + b * 15.0);
        float life = smoothstep(.0, .09, phase) * (1.0 - smoothstep(.86, 1.0, phase));
        vFleck = step(.87, c);
        vAlpha = uActivity * life * (.13 + c * .44);

        if (uInGlass) {
          float radius = sqrt(a) * 92.0;
          float angle = b * 6.2832 + drift * .19;
          float y = phase * max(1.0, uFill - 12.0);
          float z = cos(angle) * radius;
          vec2 uv = uGlass.xy + vec2(sin(angle) * radius, y) * uGlass.zw;
          vAlpha *= smoothstep(-68.0, 47.0, z) * .35;
          gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
        } else {
          float x = mix(uPoolBounds.x, uPoolBounds.y, clamp(a + drift * .008, .003, .997));
          float top = meniscus(x) - uPoolBounds.z;
          float y = uPoolBounds.z + phase * max(top - .018, .0);
          vAlpha *= smoothstep(.04, .20, top) * (.64 + .36 * smoothstep(.36, 1.0, a));
          gl_Position = vec4(x * 2.0 - 1.0, y * 2.0 - 1.0, 0.0, 1.0);
        }
        gl_PointSize = uScale * mix(1.25, 3.75, pow(c, 2.6));
      }
    `,
    fragmentShader: /* glsl */ `
      in float vAlpha;
      in float vFleck;
      out vec4 outColor;
      #define gl_FragColor outColor

      void main() {
        vec2 uv = gl_PointCoord - .5;
        float radius = length(uv);
        float mask = 1.0 - smoothstep(.34, .5, radius);
        float rim = exp(-pow((radius - .31) * 11.0, 2.0));
        float sparkle = exp(-dot(uv + vec2(.13, .16), uv + vec2(.13, .16)) * 23.0);
        float alpha = mask * vAlpha * mix(.27 + rim * .44 + sparkle * .29, .85, vFleck);
        gl_FragColor = vec4(mix(vec3(.68, .34, .11), vec3(.94, .69, .39), sparkle), alpha);
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new Points(geometry, material)
  points.frustumCulled = false
  points.renderOrder = 2
  points.visible = false
  return points
}
