import { ColormapId } from '../types/em';
import { getColormapLut } from './colormaps';

const VS = `
  attribute vec2 aPos;
  attribute vec2 aUv;
  varying vec2 vUv;
  void main() {
    gl_Position = vec4(aPos, 0.0, 1.0);
    vUv = aUv;
  }
`;

const FS = `
  precision mediump float;
  uniform sampler2D uField;
  uniform sampler2D uColormap;
  uniform vec3 uPecColor;
  varying vec2 vUv;

  void main() {
    vec4 s = texture2D(uField, vUv);
    // Green channel > 0.5 encodes PEC metallic cell mask; Red channel encodes normalized field [0..1]
    if (s.g > 0.5) {
      gl_FragColor = vec4(uPecColor, 1.0);
    } else {
      vec3 rgb = texture2D(uColormap, vec2(s.r, 0.5)).rgb;
      gl_FragColor = vec4(rgb, 1.0);
    }
  }
`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/**
 * Hardware-Accelerated WebGL2/WebGL1 2D Maxwell FDTD Wavefield Renderer.
 * Uploads compact (R=field, G=pecMask) grid to GPU texture and runs smooth bilinear
 * hardware colormapping on a fullscreen quad at locked 60 FPS!
 */
export class WebGLFdtdRenderer {
  private gl: WebGLRenderingContext;
  private prog: WebGLProgram;
  private vbo: WebGLBuffer;
  private fieldTex: WebGLTexture;
  private cmapTex: WebGLTexture;
  private lastCmapKey = '';
  private texW = 0;
  private texH = 0;
  readonly rendererLabel: string;

  private constructor(gl: WebGLRenderingContext, prog: WebGLProgram) {
    this.gl = gl;
    this.prog = prog;
    this.vbo = gl.createBuffer()!;
    this.fieldTex = gl.createTexture()!;
    this.cmapTex = gl.createTexture()!;

    // Fullscreen quad: [ndcX, ndcY, u, v] (Y flipped so j=0 is top)
    const quad = new Float32Array([
      -1, -1, 0, 1,
       1, -1, 1, 1,
      -1,  1, 0, 0,
       1,  1, 1, 0,
    ]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindTexture(gl.TEXTURE_2D, this.cmapTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const isGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    this.rendererLabel = isGL2 ? 'WebGL2 GPU' : 'WebGL GPU';
  }

  static create(canvas: HTMLCanvasElement): WebGLFdtdRenderer | null {
    const attrs: WebGLContextAttributes = { alpha: false, antialias: false, preserveDrawingBuffer: true };
    let gl: WebGLRenderingContext | null = null;
    try {
      gl =
        (canvas.getContext('webgl2', attrs) as WebGLRenderingContext | null) ??
        canvas.getContext('webgl', attrs);
    } catch {
      return null;
    }
    if (!gl) return null;

    const vs = compile(gl, gl.VERTEX_SHADER, VS);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }
    return new WebGLFdtdRenderer(gl, prog);
  }

  setColormap(colormap: ColormapId, lightMode: boolean): void {
    const key = `${colormap}_${lightMode ? 'L' : 'D'}`;
    if (key === this.lastCmapKey) return;
    this.lastCmapKey = key;
    const lut = getColormapLut(colormap, lightMode);
    const rgba = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      rgba[i * 4] = lut[i * 3];
      rgba[i * 4 + 1] = lut[i * 3 + 1];
      rgba[i * 4 + 2] = lut[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.cmapTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  }

  renderField(
    nx: number,
    ny: number,
    packedRgba: Uint8Array,
    outW: number,
    outH: number,
    isLight: boolean
  ): void {
    const gl = this.gl;
    const pw = Math.max(1, Math.round(outW));
    const ph = Math.max(1, Math.round(outH));
    if (gl.canvas.width !== pw || gl.canvas.height !== ph) {
      gl.canvas.width = pw;
      gl.canvas.height = ph;
    }
    gl.viewport(0, 0, pw, ph);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    if (this.texW !== nx || this.texH !== ny) {
      this.texW = nx;
      this.texH = ny;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, nx, ny, 0, gl.RGBA, gl.UNSIGNED_BYTE, packedRgba);
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nx, ny, gl.RGBA, gl.UNSIGNED_BYTE, packedRgba);
    }

    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const aPos = gl.getAttribLocation(this.prog, 'aPos');
    const aUv = gl.getAttribLocation(this.prog, 'aUv');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);

    gl.uniform1i(gl.getUniformLocation(this.prog, 'uField'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.cmapTex);
    gl.uniform1i(gl.getUniformLocation(this.prog, 'uColormap'), 1);

    if (isLight) {
      gl.uniform3f(gl.getUniformLocation(this.prog, 'uPecColor'), 215 / 255, 200 / 255, 175 / 255);
    } else {
      gl.uniform3f(gl.getUniformLocation(this.prog, 'uPecColor'), 28 / 255, 34 / 255, 46 / 255);
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.vbo);
    gl.deleteTexture(this.fieldTex);
    gl.deleteTexture(this.cmapTex);
    gl.deleteProgram(this.prog);
  }
}
