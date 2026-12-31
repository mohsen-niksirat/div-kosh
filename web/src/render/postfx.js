// Zero-dependency native WebGL2 (with WebGL1 fallback) Persian Miniature / Tazhib
// post-processing pass over the Canvas2D game canvas (#game).
// Safely degrades to a no-op (overlay hidden, Canvas2D visible directly) when
// WebGL is unsupported, disabled, lost, or running in Node tests.

const MAX_WAVES = 2;
const WAVE_DUR = 0.42;

const VS_GL2 = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FS_GL2 = `#version 300 es
precision mediump float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uFury;
uniform float uBossWarn;
uniform float uLowHp;
uniform float uReduced;
uniform vec4 uWave0; // xy = center (GL UV), z = progress [0..1], w = strength
uniform vec4 uWave1;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 applyWave(vec2 uv, vec4 wave, float aspect, inout float rim) {
  if (wave.w <= 0.001 || wave.z <= 0.0 || wave.z >= 1.0) return vec3(0.0);
  vec2 delta = uv - wave.xy;
  vec2 scaled = vec2(delta.x * aspect, delta.y);
  float d = length(scaled);
  float rad = wave.z * 0.34;
  float band = 0.032;
  float diff = d - rad;
  float ring = exp(-(diff * diff) / (band * band * 0.45)) * (1.0 - wave.z);
  rim += ring * wave.w;
  return vec3(ring * wave.w * 0.12, ring * wave.w * 0.08, ring * wave.w * 0.03);
}

vec3 sampleDistorted(vec2 uv, float aspect) {
  vec2 offset = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec4 w = (i == 0) ? uWave0 : uWave1;
    if (w.w > 0.001 && w.z > 0.0 && w.z < 1.0) {
      vec2 delta = uv - w.xy;
      vec2 scaled = vec2(delta.x * aspect, delta.y);
      float d = max(0.0001, length(scaled));
      float rad = w.z * 0.34;
      float band = 0.032;
      float diff = d - rad;
      float ring = exp(-(diff * diff) / (band * band * 0.42)) * (1.0 - w.z);
      vec2 dir = delta / d;
      offset += dir * (ring * 0.005 * w.w);
    }
  }
  return texture(uTex, clamp(uv + offset, 0.0, 1.0)).rgb;
}

void main() {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 uv = vUv;
  float waveRim = 0.0;
  vec3 waveGlow = vec3(0.0);
  vec3 base;

  if (uReduced < 0.5) {
    base = sampleDistorted(uv, aspect);
    waveGlow += applyWave(uv, uWave0, aspect, waveRim);
    waveGlow += applyWave(uv, uWave1, aspect, waveRim);
  } else {
    base = texture(uTex, uv).rgb;
  }

  // 12-tap selective saffron/amber bloom around braziers, slashes, Simorgh, fury
  vec2 px = 1.0 / max(vec2(1.0), uResolution);
  vec3 bloom = vec3(0.0);
  float r1 = 4.5;
  float r2 = 10.5;
  vec2 dirs[6];
  dirs[0] = vec2(1.0, 0.0);
  dirs[1] = vec2(0.5, 0.866);
  dirs[2] = vec2(-0.5, 0.866);
  dirs[3] = vec2(-1.0, 0.0);
  dirs[4] = vec2(-0.5, -0.866);
  dirs[5] = vec2(0.5, -0.866);
  for (int i = 0; i < 6; i++) {
    vec3 s1 = texture(uTex, clamp(uv + dirs[i] * px * r1, 0.0, 1.0)).rgb;
    vec3 s2 = texture(uTex, clamp(uv + dirs[i] * px * r2, 0.0, 1.0)).rgb;
    float l1 = dot(s1, vec3(0.45, 0.42, 0.13));
    float l2 = dot(s2, vec3(0.45, 0.42, 0.13));
    bloom += s1 * smoothstep(0.54, 0.96, l1) * 0.11;
    bloom += s2 * smoothstep(0.58, 1.0, l2) * 0.085;
  }
  vec3 warmBloom = bloom * vec3(1.12, 0.96, 0.78);

  // Subtle Persian miniature color grade + cool indigo vignette
  vec2 centered = (uv - 0.5) * vec2(min(1.25, aspect * 0.85), 1.0);
  float dist = length(centered);
  float vig = smoothstep(0.42, 0.98, dist);
  vec3 indigoCorner = vec3(0.03, 0.025, 0.075);

  vec3 col = base + warmBloom * 0.68 + waveGlow;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  // Subtle warmth in mid-highlights, cool depth in low shadows
  col += vec3(0.025, 0.014, -0.012) * smoothstep(0.28, 0.85, luma);
  col = mix(col, mix(col * 0.68, indigoCorner, 0.42), vig * 0.46);

  // Dynamic combat edge framing (suppressed/static under reduced motion)
  float edge = smoothstep(0.54, 0.98, dist);
  if (uFury > 0.01) {
    float fp = uReduced < 0.5 ? (0.72 + 0.28 * sin(uTime * 7.0)) : 0.7;
    col += vec3(0.26, 0.17, 0.04) * edge * uFury * fp * 0.55;
  }
  if (uBossWarn > 0.01 || uLowHp > 0.01) {
    float wp = uReduced < 0.5 ? (0.65 + 0.35 * sin(uTime * 10.0)) : 0.65;
    float amt = max(uBossWarn, uLowHp * 0.8);
    col += vec3(0.32, 0.05, 0.05) * edge * amt * wp * 0.6;
  }

  // Soft ACES-like shoulder curve to prevent harsh clipping
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = clamp(col, 0.0, 1.0);

  // Illuminated-manuscript paper & basalt dither grain (~0.022)
  float grainTime = uReduced < 0.5 ? floor(uTime * 14.0) * 0.013 : 0.0;
  float grain = (hash21(uv * uResolution * 0.5 + grainTime) - 0.5) * 0.026;
  col = clamp(col + grain, 0.0, 1.0);

  fragColor = vec4(col, 1.0);
}
`;

const VS_GL1 = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FS_GL1 = `
precision mediump float;
varying vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uFury;
uniform float uBossWarn;
uniform float uLowHp;
uniform float uReduced;
uniform vec4 uWave0;
uniform vec4 uWave1;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec3 base = texture2D(uTex, uv).rgb;
  vec2 px = 1.0 / max(vec2(1.0), uResolution);
  vec3 bloom = vec3(0.0);
  bloom += texture2D(uTex, clamp(uv + vec2(4.0, 0.0) * px, 0.0, 1.0)).rgb * 0.12;
  bloom += texture2D(uTex, clamp(uv + vec2(-4.0, 0.0) * px, 0.0, 1.0)).rgb * 0.12;
  bloom += texture2D(uTex, clamp(uv + vec2(0.0, 4.0) * px, 0.0, 1.0)).rgb * 0.12;
  bloom += texture2D(uTex, clamp(uv + vec2(0.0, -4.0) * px, 0.0, 1.0)).rgb * 0.12;
  float bl = dot(bloom, vec3(0.45, 0.42, 0.13));
  vec3 col = base + bloom * smoothstep(0.32, 0.65, bl) * vec3(0.85, 0.72, 0.56);

  vec2 centered = (uv - 0.5) * vec2(min(1.25, aspect * 0.85), 1.0);
  float vig = smoothstep(0.44, 0.98, length(centered));
  col = mix(col, mix(col * 0.7, vec3(0.03, 0.025, 0.075), 0.4), vig * 0.44);

  if (uFury > 0.01) col += vec3(0.2, 0.13, 0.03) * vig * uFury * 0.5;
  if (uBossWarn > 0.01 || uLowHp > 0.01) col += vec3(0.25, 0.04, 0.04) * vig * max(uBossWarn, uLowHp) * 0.55;

  float g = (hash21(uv * uResolution * 0.5) - 0.5) * 0.022;
  col = clamp(col + g, 0.0, 1.0);
  gl_FragColor = vec4(col, 1.0);
}
`;

function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

export function createPostFX(overlayCanvas) {
  const noop = {
    supported: false,
    active: false,
    setEnabled() {},
    triggerShockwave() {},
    resize() {},
    render() {
      return false;
    },
    dispose() {},
  };

  if (typeof document === 'undefined' || !overlayCanvas || typeof overlayCanvas.getContext !== 'function') {
    return noop;
  }

  let gl = null;
  let isWebGL2 = false;
  const ctxOpts = { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false };
  try {
    gl = overlayCanvas.getContext('webgl2', ctxOpts);
    if (gl) {
      isWebGL2 = true;
    } else {
      gl = overlayCanvas.getContext('webgl', ctxOpts) || overlayCanvas.getContext('experimental-webgl', ctxOpts);
    }
  } catch {
    gl = null;
  }
  if (!gl) {
    overlayCanvas.hidden = true;
    return noop;
  }

  let program = null;
  let buf = null;
  let tex = null;
  let uniforms = null;
  let supported = false;
  let enabled = true;
  let contextLost = false;
  let hasRendered = false;
  let width = 1;
  let height = 1;
  let lastRenderTime = 0;
  const waves = [];

  function initResources() {
    if (!gl || contextLost) return false;
    program = linkProgram(gl, isWebGL2 ? VS_GL2 : VS_GL1, isWebGL2 ? FS_GL2 : FS_GL1);
    if (!program) return false;
    gl.useProgram(program);

    buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    uniforms = {
      uTex: gl.getUniformLocation(program, 'uTex'),
      uResolution: gl.getUniformLocation(program, 'uResolution'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uFury: gl.getUniformLocation(program, 'uFury'),
      uBossWarn: gl.getUniformLocation(program, 'uBossWarn'),
      uLowHp: gl.getUniformLocation(program, 'uLowHp'),
      uReduced: gl.getUniformLocation(program, 'uReduced'),
      uWave0: gl.getUniformLocation(program, 'uWave0'),
      uWave1: gl.getUniformLocation(program, 'uWave1'),
    };
    gl.uniform1i(uniforms.uTex, 0);
    return true;
  }

  supported = initResources();
  overlayCanvas.hidden = true;
  if (!supported) {
    return noop;
  }

  const onLost = (e) => {
    e.preventDefault?.();
    contextLost = true;
    hasRendered = false;
    overlayCanvas.hidden = true;
  };
  const onRestored = () => {
    contextLost = false;
    hasRendered = false;
    supported = initResources();
    overlayCanvas.hidden = true;
  };
  overlayCanvas.addEventListener?.('webglcontextlost', onLost, false);
  overlayCanvas.addEventListener?.('webglcontextrestored', onRestored, false);

  function resize(cssW, cssH, dpr = 1) {
    if (!supported || contextLost) return;
    const isTouch = typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0;
    const cap = isTouch ? 1.5 : 1.75;
    const scale = Math.max(1, Math.min(Number(dpr) || 1, cap));
    width = Math.max(1, Math.floor((Number(cssW) || 1) * scale));
    height = Math.max(1, Math.floor((Number(cssH) || 1) * scale));
    if (overlayCanvas.width !== width || overlayCanvas.height !== height) {
      overlayCanvas.width = width;
      overlayCanvas.height = height;
    }
    gl.viewport(0, 0, width, height);
  }

  function triggerShockwave(nx = 0.5, ny = 0.5, strength = 1.0) {
    if (!supported || !enabled || contextLost) return;
    const cx = Math.max(0, Math.min(1, Number.isFinite(nx) ? nx : 0.5));
    // Convert top-left Canvas2D normalized coordinates to bottom-left WebGL UV.
    const cy = Math.max(0, Math.min(1, 1 - (Number.isFinite(ny) ? ny : 0.5)));
    waves.push({ x: cx, y: cy, startedAt: lastRenderTime, strength: Math.max(0.1, Math.min(2, Number(strength) || 1)) });
    if (waves.length > MAX_WAVES) waves.shift();
  }

  function setEnabled(on) {
    enabled = Boolean(on);
    if (!enabled) hasRendered = false;
    overlayCanvas.hidden = !(supported && enabled && !contextLost && hasRendered);
  }

  function render(sourceCanvas, state = {}) {
    if (!supported || !enabled || contextLost || !sourceCanvas) {
      hasRendered = false;
      overlayCanvas.hidden = true;
      return false;
    }
    try {
      const t = Number.isFinite(state.time) ? state.time : lastRenderTime;
      lastRenderTime = t;
      const reduced = state.reducedMotion ? 1 : 0;

      // Drop expired shockwaves
      for (let i = waves.length - 1; i >= 0; i--) {
        const age = t - waves[i].startedAt;
        if (age < 0 || age >= WAVE_DUR || reduced) waves.splice(i, 1);
      }

      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
      const glErr = typeof gl.getError === 'function' ? gl.getError() : 0;
      if (glErr !== 0) {
        supported = false;
        hasRendered = false;
        overlayCanvas.hidden = true;
        return false;
      }

      gl.uniform2f(uniforms.uResolution, width, height);
      gl.uniform1f(uniforms.uTime, t);
      gl.uniform1f(uniforms.uFury, Number(state.fury) || 0);
      gl.uniform1f(uniforms.uBossWarn, Number(state.bossWarn) || 0);
      gl.uniform1f(uniforms.uLowHp, Number(state.lowHp) || 0);
      gl.uniform1f(uniforms.uReduced, reduced);

      const w0 = waves[0];
      const w1 = waves[1];
      if (w0) gl.uniform4f(uniforms.uWave0, w0.x, w0.y, (t - w0.startedAt) / WAVE_DUR, w0.strength);
      else gl.uniform4f(uniforms.uWave0, 0.5, 0.5, 0, 0);
      if (w1) gl.uniform4f(uniforms.uWave1, w1.x, w1.y, (t - w1.startedAt) / WAVE_DUR, w1.strength);
      else gl.uniform4f(uniforms.uWave1, 0.5, 0.5, 0, 0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      hasRendered = true;
      overlayCanvas.hidden = false;
      return true;
    } catch {
      supported = false;
      hasRendered = false;
      overlayCanvas.hidden = true;
      return false;
    }
  }

  function dispose() {
    overlayCanvas.removeEventListener?.('webglcontextlost', onLost, false);
    overlayCanvas.removeEventListener?.('webglcontextrestored', onRestored, false);
    if (gl && !contextLost) {
      if (tex) gl.deleteTexture(tex);
      if (buf) gl.deleteBuffer(buf);
      if (program) gl.deleteProgram(program);
    }
    supported = false;
    hasRendered = false;
    overlayCanvas.hidden = true;
  }

  return {
    get supported() {
      return supported;
    },
    get active() {
      return supported && enabled && !contextLost;
    },
    setEnabled,
    triggerShockwave,
    resize,
    render,
    dispose,
  };
}
