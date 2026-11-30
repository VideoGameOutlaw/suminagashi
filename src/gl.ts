import { CODE_LENGTH, type Step } from './core/steps.ts';
import type { View } from './view.ts';

/**
 * Draws the bath by tracing each pixel backwards through the operation log
 * (core/trace.ts). There is no geometry, so the cost depends on the number of
 * operations and not on how intricate the pattern has become, and the result is
 * exact at any resolution. Samples accumulate while the bath is still.
 */

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D oplog;
uniform int count;
uniform mat2 axes;
uniform vec2 origin;
uniform vec3 pigments[7];
uniform vec2 jitter[4];
uniform int samples;
out vec4 result;

float series(float q, float terms) {
  return terms <= 0.0 ? 0.0 : (1.0 - pow(q, terms)) / (1.0 - q);
}

float rowWeight(float v, float n, float spacing, float reach) {
  float first = -0.5 * (n - 1.0) * spacing;
  float q = exp(-spacing / reach);
  float below = clamp(floor((v - first) / spacing) + 1.0, 0.0, n);
  float sum = 0.0;
  if (below > 0.0) sum += exp(-(v - first - (below - 1.0) * spacing) / reach) * series(q, below);
  if (below < n) sum += exp(-(first + below * spacing - v) / reach) * series(q, n - below);
  return sum;
}

vec4 read(int row, int column) {
  return texelFetch(oplog, ivec2((row & 255) * 4 + column, row >> 8), 0);
}

vec3 trace(vec2 p) {
  for (int i = count - 1; i >= 0; i--) {
    vec4 A = read(i, 0);
    vec2 d = p - A.xy;
    int tag = int(A.w + 0.5);
    int kind = tag >> 3;
    if (kind == 0) {
      float square = dot(d, d);
      float r2 = A.z * A.z;
      if (square < r2) return pigments[tag & 7];
      p = A.xy + d * sqrt(1.0 - r2 / square);
    } else if (kind == 1) {
      vec4 B = read(i, 1);
      vec4 C = read(i, 2);
      vec4 D = read(i, 3);
      float moved = dot(d, B.xy);
      float across = d.y * B.x - d.x * B.y;
      float v = across - C.y * sin(C.z * moved + C.w);
      float pull = C.x * rowWeight(v, B.z, B.w, A.z);
      float along = moved - pull;
      if (D.y > 0.0) {
        for (int k = 0; k < 18; k++) along = moved - pull * smoothstep(0.0, 1.0, (D.x - along) / D.y);
      }
      float lateral = v + C.y * sin(C.z * along + C.w);
      p = A.xy + vec2(along * B.x - lateral * B.y, along * B.y + lateral * B.x);
    } else if (kind == 5) {
      vec4 B = read(i, 1);
      float offset = B.z * sin(B.w * dot(d, B.xy));
      p += offset * vec2(B.y, -B.x);
    } else {
      float rho = length(d);
      float angle = 0.0;
      vec4 B = read(i, 1);
      if (kind == 2) {
        angle = B.x * exp(-abs(rho - A.z) / B.y) * rho / (rho * rho + 400.0);
      } else {
        if (rho >= A.z) continue;
        float u = rho / A.z;
        float fade = kind == 3 ? 1.0 - u * u : 1.0 - u;
        angle = B.x * fade * fade * (kind == 3 ? 1.0 : fade);
      }
      float c = cos(angle);
      float s = sin(angle);
      p = A.xy + vec2(d.x * c + d.y * s, d.y * c - d.x * s);
    }
  }
  return pigments[6];
}

void main() {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < samples; i++) {
    sum += trace(axes * (gl_FragCoord.xy + jitter[i]) + origin);
  }
  result = vec4(sum, float(samples));
}`;

const RESOLVE = `#version 300 es
precision highp float;
uniform sampler2D sum;
out vec4 result;
void main() {
  vec4 total = texelFetch(sum, ivec2(gl_FragCoord.xy), 0);
  result = vec4(total.rgb / total.a, 1.0);
}`;

export interface Frame {
  readonly steps: readonly Step[];
  readonly palette: readonly string[];
  readonly paper: string;
  readonly view: View;
  /** Size in device pixels. */
  readonly width: number;
  readonly height: number;
}

function rgb(color: string): [number, number, number] {
  const value = parseInt(color.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

/** The R2 sequence: evenly spread sub-pixel offsets that can be extended for ever. */
function offset(index: number): [number, number] {
  return [((index + 0.5) * 0.7548776662466927) % 1 - 0.5, ((index + 0.5) * 0.5698402909980532) % 1 - 0.5];
}

export class Tracer {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly trace: WebGLProgram;
  private readonly resolve: WebGLProgram;
  private readonly log: WebGLTexture;
  private readonly sum: WebGLTexture;
  private readonly target: WebGLFramebuffer;
  private taken = 0;
  private sumWidth = 0;
  private sumHeight = 0;
  private count = 0;
  readonly software: boolean;

  /** Throws when WebGL2 or float render targets are missing. */
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is unavailable');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Float render targets are unavailable');
    this.gl = gl;
    this.trace = this.program(FRAGMENT);
    this.resolve = this.program(RESOLVE);
    this.log = this.texture();
    this.sum = this.texture();
    this.target = gl.createFramebuffer();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    this.software = /swiftshader|llvmpipe|software/i.test(name);
  }

  private program(fragment: string): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('The graphics context was lost');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader) ?? 'The shader did not compile');
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? 'The shader did not link');
    }
    return program;
  }

  private texture(): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private upload(steps: readonly Step[]): void {
    const { gl } = this;
    const rows = steps.flatMap((step) => step.code);
    this.count = rows.length;
    const height = Math.max(1, Math.ceil(rows.length / 256));
    const data = new Float32Array(256 * CODE_LENGTH * height);
    rows.forEach((row, index) => data.set(row, index * CODE_LENGTH));
    gl.bindTexture(gl.TEXTURE_2D, this.log);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256 * 4, height, 0, gl.RGBA, gl.FLOAT, data);
  }

  /** Start a new picture. Samples taken so far are forgotten. */
  begin(frame: Frame): void {
    const { gl } = this;
    const { width, height, view } = frame;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    if (this.sumWidth !== width || this.sumHeight !== height) {
      gl.bindTexture(gl.TEXTURE_2D, this.sum);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sum, 0);
      this.sumWidth = width;
      this.sumHeight = height;
    }
    this.taken = 0;
    this.upload(frame.steps);
    gl.useProgram(this.trace);
    const at = (name: string) => gl.getUniformLocation(this.trace, name);
    gl.uniform1i(at('oplog'), 0);
    gl.uniform1i(at('count'), this.count);
    // gl_FragCoord runs upwards; the view runs downwards.
    const i = 1 / view.scale;
    if (view.turned) {
      gl.uniformMatrix2fv(at('axes'), false, [0, -i, -i, 0]);
      gl.uniform2f(at('origin'), (height - view.y) * i, (view.width + view.x) * i);
    } else {
      gl.uniformMatrix2fv(at('axes'), false, [i, 0, 0, -i]);
      gl.uniform2f(at('origin'), -view.x * i, (height - view.y) * i);
    }
    const colors = [...frame.palette.slice(0, 6), frame.paper].flatMap(rgb);
    gl.uniform3fv(at('pigments'), colors);
  }

  get samples(): number {
    return this.taken;
  }

  /** Add up to four samples per pixel. */
  sample(count: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, this.sumWidth, this.sumHeight);
    if (this.taken === 0) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.useProgram(this.trace);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.log);
    const offsets = Array.from({ length: 4 }, (_, k) => offset(this.taken + k)).flat();
    gl.uniform2fv(gl.getUniformLocation(this.trace, 'jitter'), offsets);
    gl.uniform1i(gl.getUniformLocation(this.trace, 'samples'), count);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    this.taken += count;
  }

  /** Resolve the accumulated samples to the canvas. */
  present(): HTMLCanvasElement {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.sumWidth, this.sumHeight);
    gl.useProgram(this.resolve);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sum);
    gl.uniform1i(gl.getUniformLocation(this.resolve, 'sum'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }
}
