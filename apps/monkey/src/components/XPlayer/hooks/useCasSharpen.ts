import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { SharpnessEngineSetting } from '@/utils/userSettings'
import { computed, getCurrentScope, onScopeDispose, shallowRef, watch } from 'vue'

export type CasRuntimeStatus = 'idle' | 'active' | 'fallback-svg' | 'svg-only'

/**
 * 将 0–100 的用户锐化强度映射为 AMD FidelityFX CAS 负向波瓣峰值（-0.125 到 -0.20）
 * 强度为 0 时返回 0
 */
export function computeCasPeak(sharpness0to100: number): number {
  const clamped = Math.max(0, Math.min(100, Number(sharpness0to100) || 0))
  if (clamped <= 0)
    return 0
  const strength = clamped / 100
  return -(0.125 + strength * 0.075)
}

export const CAS_VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
  gl_Position = vec4(pos, 0.0, 1.0);
}
`

export const CAS_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uPeak;
uniform float uStrength;
in vec2 vUv;
out vec4 fragColor;

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec3 a = texture(uTex, vUv + vec2(-1.0, -1.0) * uTexelSize).rgb;
  vec3 b = texture(uTex, vUv + vec2( 0.0, -1.0) * uTexelSize).rgb;
  vec3 c = texture(uTex, vUv + vec2( 1.0, -1.0) * uTexelSize).rgb;
  vec3 d = texture(uTex, vUv + vec2(-1.0,  0.0) * uTexelSize).rgb;
  vec3 e = texture(uTex, vUv).rgb;
  vec3 f = texture(uTex, vUv + vec2( 1.0,  0.0) * uTexelSize).rgb;
  vec3 g = texture(uTex, vUv + vec2(-1.0,  1.0) * uTexelSize).rgb;
  vec3 h = texture(uTex, vUv + vec2( 0.0,  1.0) * uTexelSize).rgb;
  vec3 i = texture(uTex, vUv + vec2( 1.0,  1.0) * uTexelSize).rgb;

  // 软性局部 min/max 包络（十字 + 9宫格平均），抑制强边缘白边光晕
  vec3 minCross = min(min(d, e), min(f, min(b, h)));
  vec3 maxCross = max(max(d, e), max(f, max(b, h)));
  vec3 minBox = min(minCross, min(min(a, c), min(g, i)));
  vec3 maxBox = max(maxCross, max(max(a, c), max(g, i)));
  vec3 minRGB = (minCross + minBox) * 0.5;
  vec3 maxRGB = (maxCross + maxBox) * 0.5;

  // 对比度自适应权重：高对比边界自动衰减，中低对比模糊细节获得最大锐化
  vec3 rcpMax = 1.0 / max(maxRGB, vec3(1e-5));
  vec3 amp = clamp(min(minRGB, 1.0 - maxRGB) * rcpMax, 0.0, 1.0);
  amp = sqrt(amp);

  vec3 w = amp * uPeak;
  vec3 rcpWeight = 1.0 / (1.0 + 4.0 * w);
  vec3 cas = clamp((b + d + f + h) * w + e, minRGB, maxRGB) * rcpWeight;

  // 保留原始亮度微调并按强度线性混合，避免噪点过冲
  float origL = luma(e);
  float casL = luma(cas);
  vec3 delta = cas - e;
  if (abs(casL - origL) > 0.25) {
    delta *= 0.25 / abs(casL - origL);
  }
  fragColor = vec4(clamp(e + delta * uStrength, 0.0, 1.0), 1.0);
}
`

const MAX_CAS_WIDTH = 3840
const MAX_CAS_HEIGHT = 2160

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader)
    return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function getSourceDimensions(el: HTMLVideoElement | HTMLCanvasElement): { width: number, height: number } {
  if (el instanceof HTMLVideoElement) {
    return { width: el.videoWidth, height: el.videoHeight }
  }
  return { width: el.width, height: el.height }
}

/**
 * WebGL2 AMD FidelityFX CAS 实时画面锐化 Hook
 * 支持自动侦测跨域限制（SecurityError）或 WebGL 不可用并无缝回退到 SVG 锐化
 */
export function useCasSharpen(options: {
  containerRef: ShallowRef<HTMLDivElement | null>
  sharpness: Ref<number>
  engineSetting: Ref<SharpnessEngineSetting>
  sourceKey: ComputedRef<string>
}) {
  const casStatus = shallowRef<CasRuntimeStatus>('idle')
  const isCasActive = computed(() => casStatus.value === 'active')

  let overlayCanvas: HTMLCanvasElement | null = null
  let gl: WebGL2RenderingContext | null = null
  let program: WebGLProgram | null = null
  let texture: WebGLTexture | null = null
  let vao: WebGLVertexArrayObject | null = null
  let uTexLoc: WebGLUniformLocation | null = null
  let uTexelSizeLoc: WebGLUniformLocation | null = null
  let uPeakLoc: WebGLUniformLocation | null = null
  let uStrengthLoc: WebGLUniformLocation | null = null

  let rafId: number | null = null
  let vfcId: number | null = null
  let vfcVideo: HTMLVideoElement | null = null
  let mutationObserver: MutationObserver | null = null
  let destroyed = false

  function cancelScheduledFrame() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    if (vfcId !== null && vfcVideo && 'cancelVideoFrameCallback' in vfcVideo) {
      ;(vfcVideo as HTMLVideoElement & { cancelVideoFrameCallback: (id: number) => void }).cancelVideoFrameCallback(vfcId)
      vfcId = null
      vfcVideo = null
    }
  }

  function teardownGl() {
    cancelScheduledFrame()
    mutationObserver?.disconnect()
    mutationObserver = null
    if (gl) {
      if (texture)
        gl.deleteTexture(texture)
      if (program)
        gl.deleteProgram(program)
      if (vao)
        gl.deleteVertexArray(vao)
    }
    overlayCanvas?.remove()
    overlayCanvas = null
    gl = null
    program = null
    texture = null
    vao = null
    uTexLoc = null
    uTexelSizeLoc = null
    uPeakLoc = null
    uStrengthLoc = null
  }

  function findSourceElement(): HTMLVideoElement | HTMLCanvasElement | null {
    const container = options.containerRef.value
    if (!container)
      return null
    const video = container.querySelector('video')
    if (video)
      return video
    const canvases = Array.from(container.querySelectorAll('canvas'))
    return canvases.find(c => !c.hasAttribute('data-xplayer-cas-canvas')) ?? null
  }

  function initWebGL(container: HTMLDivElement): boolean {
    if (gl && overlayCanvas?.isConnected)
      return true

    teardownGl()

    const canvas = document.createElement('canvas')
    canvas.setAttribute('data-xplayer-cas-canvas', '')
    Object.assign(canvas.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      objectFit: 'contain',
      pointerEvents: 'none',
      zIndex: '1',
    })

    const context = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    if (!context) {
      canvas.remove()
      return false
    }

    const vs = compileShader(context, context.VERTEX_SHADER, CAS_VERTEX_SHADER)
    const fs = compileShader(context, context.FRAGMENT_SHADER, CAS_FRAGMENT_SHADER)
    if (!vs || !fs) {
      if (vs)
        context.deleteShader(vs)
      if (fs)
        context.deleteShader(fs)
      canvas.remove()
      return false
    }

    const prog = context.createProgram()
    if (!prog) {
      context.deleteShader(vs)
      context.deleteShader(fs)
      canvas.remove()
      return false
    }
    context.attachShader(prog, vs)
    context.attachShader(prog, fs)
    context.linkProgram(prog)
    context.deleteShader(vs)
    context.deleteShader(fs)

    if (!context.getProgramParameter(prog, context.LINK_STATUS)) {
      context.deleteProgram(prog)
      canvas.remove()
      return false
    }

    const tex = context.createTexture()
    const vertexArray = context.createVertexArray()
    if (!tex || !vertexArray) {
      if (tex)
        context.deleteTexture(tex)
      if (vertexArray)
        context.deleteVertexArray(vertexArray)
      context.deleteProgram(prog)
      canvas.remove()
      return false
    }

    context.bindTexture(context.TEXTURE_2D, tex)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR)

    container.appendChild(canvas)

    overlayCanvas = canvas
    gl = context
    program = prog
    texture = tex
    vao = vertexArray
    uTexLoc = context.getUniformLocation(prog, 'uTex')
    uTexelSizeLoc = context.getUniformLocation(prog, 'uTexelSize')
    uPeakLoc = context.getUniformLocation(prog, 'uPeak')
    uStrengthLoc = context.getUniformLocation(prog, 'uStrength')

    return true
  }

  function renderOnce(): boolean {
    if (destroyed || !gl || !overlayCanvas || !program || !texture || !vao)
      return false

    const sourceEl = findSourceElement()
    if (!sourceEl)
      return false

    if (sourceEl instanceof HTMLVideoElement && sourceEl.readyState < 2)
      return true

    const dims = getSourceDimensions(sourceEl)
    if (dims.width <= 0 || dims.height <= 0)
      return true

    const scale = Math.min(1, MAX_CAS_WIDTH / dims.width, MAX_CAS_HEIGHT / dims.height)
    const targetWidth = Math.max(1, Math.round(dims.width * scale))
    const targetHeight = Math.max(1, Math.round(dims.height * scale))

    if (overlayCanvas.width !== targetWidth || overlayCanvas.height !== targetHeight) {
      overlayCanvas.width = targetWidth
      overlayCanvas.height = targetHeight
    }

    try {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(contextTextureTarget(gl), texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceEl)
    }
    catch {
      // 跨域污染（SecurityError）或其他纹理上传失败：立即回退到 SVG 锐化
      teardownGl()
      casStatus.value = 'fallback-svg'
      return false
    }

    const strength = Math.max(0, Math.min(1, options.sharpness.value / 100))
    const peak = computeCasPeak(options.sharpness.value)

    gl.viewport(0, 0, targetWidth, targetHeight)
    gl.useProgram(program)
    gl.bindVertexArray(vao)
    gl.uniform1i(uTexLoc, 0)
    gl.uniform2f(uTexelSizeLoc, 1 / targetWidth, 1 / targetHeight)
    gl.uniform1f(uPeakLoc, peak)
    gl.uniform1f(uStrengthLoc, strength)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    return true
  }

  function contextTextureTarget(context: WebGL2RenderingContext) {
    return context.TEXTURE_2D
  }

  function scheduleLoop() {
    if (destroyed || casStatus.value !== 'active')
      return
    cancelScheduledFrame()

    const sourceEl = findSourceElement()
    if (
      sourceEl instanceof HTMLVideoElement
      && 'requestVideoFrameCallback' in sourceEl
    ) {
      vfcVideo = sourceEl
      const vfc = (sourceEl as HTMLVideoElement & {
        requestVideoFrameCallback: (cb: () => void) => number
      }).requestVideoFrameCallback
      vfcId = vfc.call(sourceEl, () => {
        vfcId = null
        if (renderOnce())
          scheduleLoop()
      })
      return
    }

    rafId = requestAnimationFrame(() => {
      rafId = null
      if (renderOnce())
        scheduleLoop()
    })
  }

  function syncActivation() {
    if (destroyed)
      return

    if (options.sharpness.value <= 0) {
      teardownGl()
      casStatus.value = 'idle'
      return
    }

    if (options.engineSetting.value === 'svg') {
      teardownGl()
      casStatus.value = 'svg-only'
      return
    }

    if (casStatus.value === 'fallback-svg')
      return

    const container = options.containerRef.value
    if (!container)
      return

    const sourceEl = findSourceElement()
    if (!sourceEl) {
      if (!mutationObserver) {
        mutationObserver = new MutationObserver(() => {
          if (findSourceElement()) {
            mutationObserver?.disconnect()
            mutationObserver = null
            syncActivation()
          }
        })
        mutationObserver.observe(container, { childList: true, subtree: true })
      }
      return
    }

    if (!initWebGL(container)) {
      casStatus.value = 'fallback-svg'
      return
    }

    casStatus.value = 'active'
    if (renderOnce())
      scheduleLoop()
  }

  watch(
    () => [options.sharpness.value, options.engineSetting.value, options.containerRef.value] as const,
    () => {
      syncActivation()
    },
    { immediate: true },
  )

  watch(
    () => options.sourceKey.value,
    () => {
      if (casStatus.value === 'fallback-svg')
        casStatus.value = 'idle'
      teardownGl()
      syncActivation()
    },
  )

  if (getCurrentScope()) {
    onScopeDispose(() => {
      destroyed = true
      teardownGl()
    })
  }

  return {
    casStatus,
    isCasActive,
  }
}
