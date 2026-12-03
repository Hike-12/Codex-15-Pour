import { GLSL3, ShaderMaterial, Texture, Vector2, Vector4 } from 'three'

export function createPourMaterial(sceneTexture: Texture) {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: sceneTexture },
      uStage: { value: new Vector4() },
      uResolution: { value: new Vector2(1, 1) },
      uPointer: { value: new Vector2(.5, .5) },
      uProgress: { value: 0 },
      uVelocity: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform vec4 uStage;
      uniform vec2 uResolution;
      uniform vec2 uPointer;
      uniform float uProgress;
      uniform float uVelocity;
      uniform float uTime;
      in vec2 vUv;
      out vec4 outColor;
      #define gl_FragColor outColor

      // sRGB art-direction colors converted to linear before lighting and output.
      vec3 linearColor(vec3 srgb) {
        return pow((srgb + 0.055) / 1.055, vec3(2.4));
      }

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 cell = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x),
                   mix(hash(cell + vec2(0, 1)), hash(cell + vec2(1, 1)), f.x), f.y);
      }

      float fbm(vec2 p) {
        float sum = 0.0;
        float amplitude = 0.52;
        for (int i = 0; i < 4; i++) {
          sum += amplitude * noise(p);
          p = mat2(1.63, 1.16, -1.16, 1.63) * p + vec2(4.2, 2.7);
          amplitude *= 0.48;
        }
        return sum;
      }

      void main() {
        float aspect = uResolution.x / uResolution.y;
        vec2 local = (vUv - uStage.xy) / max(uStage.zw, vec2(0.001));
        float stage = step(0.0, local.x) * step(local.x, 1.0)
                    * step(0.0, local.y) * step(local.y, 1.0);
        float px = 1.0 / uResolution.y;
        float p = uProgress;
        float t = uTime;
        float pointerX = (uPointer.x - 0.5);
        float swell = sin(local.x * 11.5 + t * 1.9) * 0.018
                    + sin(local.x * 23.0 - t * 2.1) * 0.006;
        float tilt = (local.x - 0.5) * (uVelocity * 0.125 + pointerX * 0.045);
        float ripple = exp(-abs(vUv.x - uPointer.x) * 8.0)
                     * sin(abs(vUv.x - uPointer.x) * 55.0 - t * 3.4)
                     * (0.004 + abs(uPointer.y - 0.5) * 0.014);
        float wake = sin(local.x * 17.5 - t * 4.4) * abs(uVelocity) * 0.035;
        float fill = mix(-0.05, 0.90, smoothstep(0.07, 1.0, p));
        float surface = uStage.y + (fill + swell + tilt + ripple + wake) * uStage.w;
        float distanceToSurface = surface - vUv.y;
        float stageBody = smoothstep(-px, px, distanceToSurface) * stage;

        // As the pour lands, a shallow sheet spreads past the edge of the studio set.
        float reach = smoothstep(0.28, 0.98, p);
        float spillHeight = uStage.y + (0.12 + reach * 0.18) * uStage.w;
        spillHeight += (swell + ripple) * 0.57 + uVelocity * (vUv.x - 0.65) * 0.025;
        float spread = smoothstep(uStage.x - 0.36 * reach - 0.035, uStage.x + 0.10, vUv.x);
        float spill = smoothstep(-px, px, spillHeight - vUv.y)
                    * smoothstep(0.27, 0.64, p) * spread * (1.0 - stage);
        spill *= smoothstep(uStage.y - 0.04, uStage.y + 0.03, vUv.y);

        // The narrow top stream accelerates downwards, curves with the pointer and
        // joins the meniscus once it reaches the bottom of the stage.
        float drop = 1.0 - vUv.y;
        float narrow = 1.0 - smoothstep(0.61, 0.86, aspect);
        float streamX = uStage.x + uStage.z * 0.71
                      + drop * (pointerX * 0.048 - uVelocity * 0.016)
                      + sin(drop * 25.0 - t * 6.0) * (0.001 + drop * 0.0023)
                      + narrow * 0.24 * (1.0 - smoothstep(0.26, 0.64, drop));
        float streamWidth = (0.0043 + 0.0026 * sin(drop * 11.0 + 0.6)
                          + 0.006 * sin(p * 3.14159)) * (0.83 + 0.17 * sin(t * 5.4 + drop * 32.0))
                          * mix(1.0, 0.60, narrow);
        float streamCenter = (vUv.x - streamX) * aspect;
        float tail = max(surface - 0.025, mix(0.54, uStage.y - 0.017, smoothstep(0.0, 0.24, p)));
        float stream = (1.0 - smoothstep(streamWidth - px, streamWidth + px, abs(streamCenter)))
                     * smoothstep(tail - 0.014, tail + 0.007, vUv.y)
                     * (1.0 - smoothstep(0.88, 1.0, p));

        vec4 base = texture(tScene, vUv);
        float liquid = max(max(stageBody, spill), stream);
        float creamGate = smoothstep(0.40, 0.49, p) * (1.0 - smoothstep(0.65, 0.70, p));
        if (liquid > 0.001) {
          float depth = max(distanceToSurface, 0.0) / max(uStage.w, 0.001);
          float rim = exp(-abs(distanceToSurface) * 205.0) * stageBody;
          float amberRim = exp(-abs(distanceToSurface) * 44.0) * stageBody;
          float streamRim = smoothstep(streamWidth * 0.12, streamWidth, abs(streamCenter)) * stream;
          float distortion = 0.004 + 0.009 * amberRim + 0.006 * creamGate;
          vec2 bend = vec2(
            sin(vUv.y * 26.0 - vUv.x * 15.0 + t * 2.1) * distortion / aspect,
            cos(vUv.x * 27.0 + vUv.y * 20.0 - t * 1.95) * distortion
          );
          vec2 lens = (vUv - vec2(streamX, surface)) * (0.031 + depth * 0.035);
          vec2 artMin = uStage.xy + vec2(px);
          vec2 artMax = uStage.xy + uStage.zw - vec2(px);
          vec4 refracted = texture(tScene, clamp(vUv - lens + bend, artMin, artMax));
          vec3 roast = linearColor(vec3(18.0, 8.0, 4.0) / 255.0);
          vec3 amber = linearColor(vec3(200.0, 109.0, 45.0) / 255.0);
          vec3 caramel = linearColor(vec3(232.0, 156.0, 82.0) / 255.0);
          float grain = noise(vUv * uResolution * 0.62) - 0.5;
          float flow = fbm(vec2(local.x * 5.4, local.y * 6.3) + vec2(0.0, t * 0.15));
          vec3 brew = mix(roast, amber * 0.45, 0.09 + 0.42 * exp(-depth * 6.0) + flow * 0.17);
          brew += refracted.rgb * refracted.a * stage * vec3(0.27, 0.107, 0.046)
                * (0.56 + 0.44 * exp(-depth * 4.0));
          brew += amber * amberRim * (0.53 + flow * 0.38);
          brew += caramel * rim * (0.48 + 0.55 * pow(0.5 + 0.5 * sin(local.x * 23.0 + t), 8.0));
          brew += grain * 0.009;

          if (creamGate > 0.001 && stageBody > 0.001) {
            vec2 q = vec2(local.x * 1.62, local.y) - vec2(0.96, 0.42);
            float radius = length(q);
            float twist = 1.45 * exp(-radius * 1.35) + 0.22 * sin(t * 0.41);
            q = mat2(cos(twist), -sin(twist), sin(twist), cos(twist)) * q;
            q *= vec2(4.25, 5.8);
            vec2 drift = vec2(t * 0.12, -t * 0.085);
            vec2 warp = vec2(fbm(q * 0.8 + drift), fbm(q * 0.84 - drift + vec2(5.3, 2.1)));
            vec2 layers = vec2(fbm(q + warp * 3.45), fbm(q * 1.14 + warp * 2.9 + 8.1));
            float folds = fbm(q + layers * 4.4);
            float filaments = 1.0 - abs(sin(q.y * 1.52 + folds * 9.8 + warp.x * 6.2));
            float ribbons = smoothstep(0.23, 0.88, filaments) * smoothstep(0.28, 0.67, folds);
            ribbons += smoothstep(0.50, 0.74, folds) * 0.33;
            float infusion = creamGate * smoothstep(0.009, 0.045, depth) * min(ribbons, 0.88);
            vec3 oat = mix(vec3(0.39, 0.17, 0.072), vec3(0.89, 0.66, 0.44),
                           smoothstep(0.2, 0.85, ribbons));
            brew = mix(brew, oat, infusion);
          }

          float glint = exp(-pow((streamCenter / max(streamWidth, px) + 0.37) * 9.0, 2.0));
          vec3 gloss = roast + amber * (0.68 * streamRim + 0.76 * glint)
                     + caramel * glint * (0.45 + 0.32 * sin(drop * 29.0 - t * 12.0));
          vec3 liquidColor = mix(brew, gloss, stream * (1.0 - stageBody * 0.54));
          float opacity = max(max(stageBody * 0.995, spill * 0.90), stream * 0.98);
          float alpha = opacity + base.a * (1.0 - opacity);
          vec3 rgb = (liquidColor * opacity + base.rgb * base.a * (1.0 - opacity)) / max(alpha, 0.001);
          gl_FragColor = vec4(rgb, alpha);
        } else {
          gl_FragColor = base;
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}
