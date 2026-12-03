import { Color, GLSL3, ShaderMaterial, Texture, Vector2, Vector4 } from 'three'

export function ease(from: number, to: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

export function poolLevel(progress: number) {
  return -.075 + .72 * ease(.125, .475, progress)
    + .105 * ease(.42, .71, progress) - .88 * ease(.75, .925, progress)
}

// Keep the bean positions, the cursor hit test, and the fragment surface in sync.
export function waterlineAt(x: number, level: number, time: number, velocity: number, pointerX: number, stir: number) {
  const d = Math.abs(x - pointerX)
  return level + Math.sin(x * 7.8 - time * 1.65) * .021
    + Math.sin(x * 19.6 + time * 2.08) * .009
    + (x - .5) * velocity * .104
    + Math.exp(-d * 11) * Math.sin(d * 71 - time * 5) * stir * .024
}

const quadVertex = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const noiseFunctions = /* glsl */ `
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  float fbm(vec2 p) {
    float sum = 0.0;
    float weight = .53;
    for (int i = 0; i < 4; i++) {
      sum += noise(p) * weight;
      p = mat2(1.62, 1.13, -1.13, 1.62) * p + vec2(2.3, 4.1);
      weight *= .48;
    }
    return sum;
  }
`

export const surfaceFunction = /* glsl */ `
  float meniscus(float x) {
    float d = abs(x - uPointer.x);
    return uLevel + sin(x * 7.8 - uTime * 1.65) * .021
      + sin(x * 19.6 + uTime * 2.08) * .009
      + (x - .5) * uVelocity * .104
      + exp(-d * 11.0) * sin(d * 71.0 - uTime * 5.0) * uStir * .024;
  }
`

export function createCreamMaterial() {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tPrevious: { value: null as Texture | null },
      uPointer: { value: new Vector2(.5, .5) },
      uPush: { value: new Vector2() },
      uStir: { value: 0 },
      uTime: { value: 0 },
      uDt: { value: 1 / 60 },
      uLevel: { value: 0 },
      uProgress: { value: 0 },
      uSeed: { value: 0 },
    },
    vertexShader: quadVertex,
    fragmentShader: /* glsl */ `
      in vec2 vUv;
      out vec4 field;
      uniform sampler2D tPrevious;
      uniform vec2 uPointer;
      uniform vec2 uPush;
      uniform float uStir;
      uniform float uTime;
      uniform float uDt;
      uniform float uLevel;
      uniform float uProgress;
      uniform float uSeed;
      ${noiseFunctions}

      float potential(vec2 q) {
        return fbm(q + vec2(uTime * .15, -uTime * .12));
      }

      void main() {
        vec2 uv = vUv;
        vec2 p = uv * vec2(4.8, 5.7);
        vec2 warp = vec2(fbm(p * .49 + 2.5), fbm(p * .56 + 8.9));
        p += warp * 2.28;
        float e = .085;
        vec2 curl = vec2(
           potential(p + vec2(0, e)) - potential(p - vec2(0, e)),
           potential(p - vec2(e, 0)) - potential(p + vec2(e, 0))
        ) / (2.0 * e);
        vec2 offset = (uv - uPointer) * vec2(1.32, 1);
        float influence = exp(-dot(offset, offset) * 62.0) * uStir;
        vec2 spin = vec2(-offset.y, offset.x) * (1.7 + length(uPush));
        vec2 flow = vec2(-.092, -.026) + curl * .055 + influence * (uPush * .75 + spin);
        vec2 backtrace = clamp(uv - flow * uDt, vec2(.002), vec2(.998));
        float previous = texture(tPrevious, backtrace).r * (1.0 - uSeed);

        float travels = smoothstep(.45, .61, uProgress);
        float sourceY = min(uLevel - .035, .69) - .26 * (1.0 - uv.x);
        float feed = exp(-pow((uv.y - sourceY) * 34.0, 2.0)) * smoothstep(.82, .99, uv.x);
        vec2 shape = (uv - vec2(.76, .48)) * vec2(5.0, 5.7);
        float rotation = 1.35 * exp(-length(shape) * .46) + uTime * .08;
        shape = mat2(cos(rotation), -sin(rotation), sin(rotation), cos(rotation)) * shape;
        vec2 folded = vec2(fbm(shape * .89 + 4.0), fbm(shape * 1.18 + vec2(3.6, -7)));
        float folds = fbm(shape + folded * 3.5 + warp);
        float bands = .5 + .5 * sin(shape.y * 2.5 + folds * 15.8 + folded.x * 5.9);
        float threads = .5 + .5 * sin(shape.y * 6.4 + folds * 26.0 + folded.y * 11.5);
        float veil = exp(-abs(uv.y - sourceY) * 3.95)
                   * smoothstep(.84 - travels * .86, 1.03 - travels * .52, uv.x);
        float strands = smoothstep(.59, .98, bands) * mix(.34, 1.0, smoothstep(.28, .88, threads));
        float injected = veil * strands * smoothstep(.19, .66, folds);
        float density = previous * exp(-uDt * .40);
        density += (feed * 3.6 + injected * .94) * uDt;
        density = max(density, injected * uSeed * 1.63);
        field = vec4(clamp(density, 0.0, 1.0), 0.0, 0.0, 1.0);
      }
    `,
  })
}

export function createPourMaterial(sceneTexture: Texture, typeTexture: Texture) {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tObjects: { value: sceneTexture },
      tPaper: { value: sceneTexture },
      tType: { value: typeTexture },
      tCream: { value: sceneTexture },
      tRoast: { value: sceneTexture },
      tOat: { value: sceneTexture },
      uHasRoast: { value: false },
      uHasOat: { value: false },
      uResolution: { value: new Vector2(1, 1) },
      uPointer: { value: new Vector2(.5, .5) },
      uSpout: { value: new Vector2() },
      uLanding: { value: new Vector2() },
      uPaper: { value: new Color('#f3ede2') },
      uInk: { value: new Color('#271b14') },
      uGold: { value: new Color('#efb544') },
      uStudioDark: { value: new Color('#2b160f') },
      uRenderPass: { value: 0 },
      uHasObjects: { value: true },
      uGlassBounds: { value: new Vector4() },
      uStage: { value: new Vector4() },
      uField: { value: new Vector2() },
      uStageOnly: { value: false },
      uStir: { value: 0 },
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uVelocity: { value: 0 },
      uLevel: { value: 0 },
    },
    vertexShader: quadVertex,
    fragmentShader: /* glsl */ `
      in vec2 vUv;
      out vec4 outColor;
      #define gl_FragColor outColor
      uniform sampler2D tObjects;
      uniform sampler2D tPaper;
      uniform sampler2D tType;
      uniform sampler2D tCream;
      uniform sampler2D tRoast;
      uniform sampler2D tOat;
      uniform bool uHasRoast;
      uniform bool uHasOat;
      uniform vec2 uResolution;
      uniform vec2 uPointer;
      uniform vec2 uSpout;
      uniform vec2 uLanding;
      uniform vec3 uPaper;
      uniform vec3 uInk;
      uniform vec3 uGold;
      uniform vec3 uStudioDark;
      uniform int uRenderPass;
      uniform bool uHasObjects;
      uniform vec4 uGlassBounds;
      uniform vec4 uStage;
      uniform vec2 uField;
      uniform bool uStageOnly;
      uniform float uStir;
      uniform float uTime;
      uniform float uProgress;
      uniform float uVelocity;
      uniform float uLevel;
      ${noiseFunctions}
      ${surfaceFunction}

      vec3 objectsOver(vec3 base, vec4 objects, float strength) {
        vec3 color = objects.rgb;
        #ifdef TONE_MAPPING
        color = toneMapping(color);
        #endif
        return mix(base, color, objects.a * strength);
      }

      vec2 coverStudio(vec2 uv, float aspect) {
        const float photoAspect = .8;
        vec2 crop = vec2(min(1.0, aspect / photoAspect), min(1.0, photoAspect / aspect));
        return (uv - .5) * crop + .5;
      }

      void main() {
        vec2 uv = vUv;
        float p = uProgress;
        float t = uTime;
        float aspect = uResolution.x / uResolution.y;
        float pixel = 1.0 / uResolution.y;
        float line = meniscus(uv.x);
        float depth = line - uv.y;
        float activeField = step(uField.x, uv.y) * step(uv.y, uField.y);
        vec2 size = max(uStage.zw - uStage.xy, vec2(.001));
        vec2 studio = (uv - uStage.xy) / size;
        float inStage = step(0.0, studio.x) * step(studio.x, 1.0)
                       * step(0.0, studio.y) * step(studio.y, 1.0);
        float wet = smoothstep(-pixel * 1.5, pixel * 1.5, depth)
                  * (uStageOnly ? inStage : activeField);
        float studioAspect = size.x * aspect / size.y;
        float roast = smoothstep(.155, .27, p) * (1.0 - smoothstep(.405, .50, p));
        float oatPhoto = smoothstep(.413, .535, p) * (1.0 - smoothstep(.74, .835, p));
        vec3 color;
        if (uRenderPass == 2) {
          // Use the full-resolution paper beyond the optical footprint of the glass.
          vec2 nearEdge = smoothstep(uGlassBounds.xy - .014, uGlassBounds.xy, uv);
          vec2 farEdge = 1.0 - smoothstep(uGlassBounds.zw, uGlassBounds.zw + .014, uv);
          float optical = nearEdge.x * nearEdge.y * farEdge.x * farEdge.y;
          color = texture(tPaper, uv).rgb;
          if (optical > .0) {
            vec3 glass = texture(tObjects, uv).rgb;
            float luminance = dot(glass, vec3(.2126, .7152, .0722));
            float coffee = (1.0 - smoothstep(.13, .32, luminance)) * smoothstep(.08, .24, distance(color, glass));
            vec3 grade = pow(max(glass, vec3(.0)), vec3(1.23, 1.49, 1.62));
            color = mix(color, mix(glass, grade, coffee * .91), optical);
          }
        } else {
          float fiber = hash(floor(uv * uResolution)) - .5;
          float pulp = noise(uv * vec2(530.0, 810.0)) - .5;
          float broadGrain = noise(uv * vec2(73.0, 105.0)) - .5;
          vec3 paper = uPaper * (1.0 + fiber * .030 + pulp * .024 + broadGrain * .014);
          vec3 studioColor = uGold;
          if (inStage > .5) {
            float crossLight = smoothstep(.66, .92, studio.y + .59 * studio.x);
            float falloff = 1.0 - .22 * length((studio - vec2(.14, .84)) * vec2(.82, 1.0));
            float glassOn = smoothstep(.845, .94, p);
            vec2 floor = studio - vec2(.62, .198);
            vec2 penumbra = vec2(floor.x * 3.9, (floor.y + floor.x * .17) * 20.0);
            float reflection = exp(-dot(penumbra, penumbra)) * glassOn;
            studioColor *= falloff * (.85 + crossLight * .26) + fiber * .035 - reflection * .43;
            studioColor = mix(studioColor, uStudioDark, max(roast, oatPhoto));
            vec2 crop = coverStudio(studio, studioAspect);
            if (uHasRoast && roast > .001) {
              studioColor = mix(studioColor, texture(tRoast, crop).rgb, roast);
            }
            if (uHasOat && oatPhoto > .001) {
              studioColor = mix(studioColor, texture(tOat, crop).rgb, oatPhoto);
            }
            paper = studioColor;
          }
          vec2 key = (uv - vec2(.72, .66)) * vec2(aspect, 1.0);
          float dryType = texture(tType, uv).a;
          vec4 objects = uRenderPass == 1 || !uHasObjects || inStage < .5 ? vec4(0.0) : texture(tObjects, uv);
          vec3 dry = objectsOver(mix(paper, uInk, dryType), objects, 1.0);
          color = dry;

          if (wet > .001) {
            vec3 espresso = vec3(.033, .010, .004);
            vec3 caramel = vec3(.69, .239, .069);
            vec3 honey = vec3(.94, .52, .22);
            float rim = exp(-abs(depth) * 169.0);
            float amber = exp(-max(depth, 0.0) * 19.0);
            float silt = fbm(uv * vec2(8.6, 13.9) + vec2(0, t * .075));
            float backlight = exp(-dot(key, key) * 1.4) * (.5 + silt * .5);
            vec3 brew = espresso + caramel * (backlight * .09 + amber * .23);
            brew *= 1.0 + pulp * .13 + fiber * .05 + silt * .21;
            vec2 pointerOffset = (uv - uPointer) * vec2(aspect, 1.0);
            float touch = exp(-dot(pointerOffset, pointerOffset) * 74.0) * uStir;
            float lens = .021 * exp(-abs(depth) * 32.0);
            vec2 distortion = vec2(
              sin(uv.y * 27.0 + uv.x * 12.0 - t * 1.16) * (.003 + lens / aspect),
              sin(uv.x * 32.0 - uv.y * 8.0 + t * 1.2) * (.0025 + lens * .44)
            ) + vec2(-pointerOffset.y, pointerOffset.x / aspect) * touch * .19;
            vec2 refracted = uv + distortion - vec2(uv.x - .55, uv.y - line) * (lens * .9 + .014);
            vec2 typeUV = clamp(mix(uv, refracted, .66), 0.0, 1.0);
            float wetType = texture(tType, typeUV).a;
            if (inStage > .5) {
              vec2 crop = coverStudio(studio + distortion * .47 / size, studioAspect);
              if (uHasRoast && roast > .001) {
                brew = mix(brew, texture(tRoast, crop).rgb, roast * .88);
              }
              if (uHasOat && oatPhoto > .001) {
                brew = mix(brew, texture(tOat, crop).rgb, oatPhoto * .88);
              }
            }
            float cream = smoothstep(.45, .51, p) * (1.0 - smoothstep(.75, .82, p));
            if (cream > .001) {
              float dye = texture(tCream, uv + distortion * .30).r;
              float amount = smoothstep(.027, .81, dye) * cream * smoothstep(.007, .066, depth)
                           * mix(.18, .43, inStage);
              vec3 oat = mix(vec3(.32, .129, .043), vec3(.88, .66, .44), smoothstep(.17, .84, dye));
              brew = mix(brew, oat, amount);
            }
            vec4 through = uRenderPass == 1 || !uHasObjects || inStage < .5 ? vec4(0.0) : texture(tObjects, clamp(refracted, 0.0, 1.0));
            float brightness = dot(brew, vec3(.2126, .7152, .0722));
            float nearType = wetType;
            if (brightness > .105) {
              // Only trace the narrow band around lettering where the cream runs pale.
              vec2 keyWidth = vec2(pixel * 2.4 / aspect, pixel * 2.4);
              nearType = max(nearType, max(
                max(texture(tType, typeUV + vec2(keyWidth.x, 0.0)).a,
                    texture(tType, typeUV - vec2(keyWidth.x, 0.0)).a),
                max(texture(tType, typeUV + vec2(0.0, keyWidth.y)).a,
                    texture(tType, typeUV - vec2(0.0, keyWidth.y)).a)
              ));
              brew *= 1.0 - .74 * nearType * smoothstep(.105, .28, brightness);
            }
            // The refracted title is behind the floating beans and is re-inked in cream.
            vec3 submerged = mix(brew, uPaper, wetType * .98);
            through.rgb *= vec3(.55, .28, .15) * (.62 + amber * .38);
            submerged = objectsOver(submerged, through, .87);
            submerged += honey * rim * (1.0 - nearType)
                       * (.37 + .34 * pow(.5 + .5 * sin(uv.x * 43.0 + t * .95), 10.0));
            color = mix(dry, submerged, wet);
          }
        }

        if (uRenderPass == 1) {
          gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
          #include <colorspace_fragment>
          return;
        }

        float fall = max(.001, uSpout.y - uLanding.y);
        float down = (uSpout.y - uv.y) / fall;
        float advance = smoothstep(.024, .143, p);
        float drain = smoothstep(.80, .858, p) * (1.0 - smoothstep(.968, .997, p));
        float feeding = max(smoothstep(.026, .085, p) * (1.0 - smoothstep(.29, .42, p)), drain);
        float reach = mix(advance, 1.0, smoothstep(.75, .80, p));
        float emptySpan = max(.0, 1.0 - reach);
        float x = mix(uSpout.x, uLanding.x, clamp(down, 0.0, 1.0))
                + .023 * sin(clamp(down, 0.0, 1.0) * 3.14159)
                + sin(down * 14.0 - t * 5.6) * (.002 + .002 * down);
        float streamWidth = (.0054 + .0034 * reach) * (.84 + .16 * sin(down * 22.1 - t * 5.0));
        streamWidth *= 1.0 - smoothstep(reach - .045, reach + .01, down) * emptySpan * .86;
        float center = (uv.x - x) * aspect;
        float stream = (1.0 - smoothstep(streamWidth - pixel, streamWidth + pixel, abs(center)))
                     * smoothstep(-.009, .013, down)
                     * (1.0 - smoothstep(reach - .002, reach + .023, down)) * feeding * step(.0, uv.y);
        float streamGlint = exp(-pow((center / max(streamWidth, .002) + .46) * 5.0, 2.0));
        vec3 glossy = vec3(.034, .010, .005) + vec3(.86, .35, .105) * streamGlint
                    * (.48 + .38 * pow(.5 + .5 * sin(down * 27.0 - t * 6.0), 4.0));
        color = mix(color, glossy, stream * inStage);

        // Oat cream arrives from the right and feeds the advected dye beneath the surface.
        float creamGate = smoothstep(.45, .50, p) * (1.0 - smoothstep(.698, .75, p));
        float travel = (1.015 - studio.x) / .66;
        float creamTip = min(meniscus(mix(uStage.x, uStage.z, .35)), uStage.w - .04);
        float drop = mix(uStage.w, creamTip - .023, pow(clamp(travel, 0.0, 1.0), 1.52));
        drop += .0061 * sin(travel * 15.5 - t * 5.4);
        float creamWidth = .0094 + .006 * sin(travel * 5.6 + .2);
        float ribbonDist = abs(uv.y - drop);
        float ribbon = (1.0 - smoothstep(creamWidth - pixel, creamWidth + pixel, ribbonDist))
                     * (1.0 - smoothstep(.87, 1.02, travel)) * creamGate;
        float ribbonLight = exp(-pow((uv.y - drop - creamWidth * .36) / .008, 2.0));
        color = mix(color, mix(vec3(.48, .267, .126), vec3(.99, .86, .67), ribbonLight), ribbon * inStage);
        gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
}
