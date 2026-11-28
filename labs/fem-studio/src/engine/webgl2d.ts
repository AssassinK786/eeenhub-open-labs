import { getColormapLut } from './colormaps';
import { ColormapId, FemMesh } from '../types/fem';

const FIELD_VS = `
  attribute vec2 aPos;
  attribute vec2 aDisp;
  attribute float aVal;

  uniform vec2 uResolution;
  uniform vec2 uOrigin;
  uniform float uScale;
  uniform float uDeform;
  uniform float uMinVal;
  uniform float uInvRange;

  varying float vNorm;

  void main() {
    vec2 w = aPos + aDisp * uDeform;
    vec2 px = vec2(uOrigin.x + w.x * uScale, uOrigin.y - w.y * uScale);
    vec2 ndc = (px / uResolution) * 2.0 - 1.0;
    gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
    vNorm = clamp((aVal - uMinVal) * uInvRange, 0.0, 1.0);
  }
`;

const FIELD_FS = `
  precision mediump float;
  uniform sampler2D uColormap;
  uniform float uAlpha;
  varying float vNorm;

  void main() {
    vec4 col = texture2D(uColormap, vec2(vNorm, 0.5));
    gl_FragColor = vec4(col.rgb, uAlpha);
  }
`;

const WIRE_VS = `
  attribute vec2 aPos;
  attribute vec2 aDisp;

  uniform vec2 uResolution;
  uniform vec2 uOrigin;
  uniform float uScale;
  uniform float uDeform;

  void main() {
    vec2 w = aPos + aDisp * uDeform;
    vec2 px = vec2(uOrigin.x + w.x * uScale, uOrigin.y - w.y * uScale);
    vec2 ndc = (px / uResolution) * 2.0 - 1.0;
    gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  }
`;

const WIRE_FS = `
  precision mediump float;
  uniform vec4 uColor;
  void main() {
    gl_FragColor = uColor;
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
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

function linkProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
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
  return prog;
}

/**
 * Hardware-Accelerated WebGL 2D FEM Field & Wireframe Renderer.
 * Uploads Delaunay vertex positions, displacements, scalar values, and 256-step colormap
 * LUT once to GPU VRAM; animates modal vibrations & zoom/pan in <0.1 ms via uniforms!
 */
export class WebGL2DFemRenderer {
  private gl: WebGLRenderingContext;
  private useUint32: boolean;
  private fieldProg: WebGLProgram;
  private wireProg: WebGLProgram;

  private posBuf: WebGLBuffer;
  private dispBuf: WebGLBuffer;
  private valBuf: WebGLBuffer;
  private triIdxBuf: WebGLBuffer;
  private wireIdxBuf: WebGLBuffer;
  private cmapTex: WebGLTexture;

  private triIndexCount = 0;
  private wireIndexCount = 0;
  private lastCmapKey = '';

  readonly rendererLabel: string;

  private constructor(
    gl: WebGLRenderingContext,
    useUint32: boolean,
    fieldProg: WebGLProgram,
    wireProg: WebGLProgram
  ) {
    this.gl = gl;
    this.useUint32 = useUint32;
    this.fieldProg = fieldProg;
    this.wireProg = wireProg;

    this.posBuf = gl.createBuffer()!;
    this.dispBuf = gl.createBuffer()!;
    this.valBuf = gl.createBuffer()!;
    this.triIdxBuf = gl.createBuffer()!;
    this.wireIdxBuf = gl.createBuffer()!;
    this.cmapTex = gl.createTexture()!;

    gl.bindTexture(gl.TEXTURE_2D, this.cmapTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    this.rendererLabel = isWebGL2 ? 'WebGL2 GPU' : 'WebGL GPU';
  }

  static create(canvas: HTMLCanvasElement): WebGL2DFemRenderer | null {
    const attrs: WebGLContextAttributes = {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    };
    let gl: WebGLRenderingContext | null = null;
    let useUint32 = false;
    try {
      gl = canvas.getContext('webgl2', attrs) as WebGLRenderingContext | null;
      if (gl) {
        useUint32 = true;
      } else {
        gl = canvas.getContext('webgl', attrs);
        if (gl) {
          useUint32 = !!gl.getExtension('OES_element_index_uint');
        }
      }
    } catch {
      return null;
    }
    if (!gl) return null;

    const fieldProg = linkProgram(gl, FIELD_VS, FIELD_FS);
    const wireProg = linkProgram(gl, WIRE_VS, WIRE_FS);
    if (!fieldProg || !wireProg) return null;

    return new WebGL2DFemRenderer(gl, useUint32, fieldProg, wireProg);
  }

  uploadMesh(
    mesh: FemMesh,
    scalarArr: Float64Array | null,
    dispUx?: Float64Array,
    dispUy?: Float64Array
  ): void {
    const gl = this.gl;
    const nC = mesh.numCornerNodes;
    const invUnit = 1 / mesh.unitScale;

    const pos = new Float32Array(nC * 2);
    const disp = new Float32Array(nC * 2);
    const vals = new Float32Array(nC);

    for (let i = 0; i < nC; i++) {
      pos[i * 2] = mesh.x[i] * invUnit;
      pos[i * 2 + 1] = mesh.y[i] * invUnit;
      if (dispUx && dispUy && i < dispUx.length) {
        disp[i * 2] = dispUx[i] * invUnit;
        disp[i * 2 + 1] = dispUy[i] * invUnit;
      }
      vals[i] = scalarArr && i < scalarArr.length ? scalarArr[i] : 0;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.dispBuf);
    gl.bufferData(gl.ARRAY_BUFFER, disp, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.valBuf);
    gl.bufferData(gl.ARRAY_BUFFER, vals, gl.STATIC_DRAW);

    // Triangle indices
    const triCount = mesh.numTris * 3;
    this.triIndexCount = triCount;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triIdxBuf);
    if (this.useUint32) {
      const idx = new Uint32Array(triCount);
      for (let i = 0; i < triCount; i++) idx[i] = mesh.triCorners[i];
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    } else {
      const idx = new Uint16Array(triCount);
      for (let i = 0; i < triCount; i++) idx[i] = mesh.triCorners[i];
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    }

    // Deduplicated unique edges for clean GPU wireframe
    const seen = new Set<number>();
    const edgeIndices: number[] = [];
    for (let t = 0; t < mesh.numTris; t++) {
      const a = mesh.triCorners[t * 3];
      const b = mesh.triCorners[t * 3 + 1];
      const c = mesh.triCorners[t * 3 + 2];
      const pairs: [number, number][] = [
        [a, b],
        [b, c],
        [c, a],
      ];
      for (const [u, v] of pairs) {
        const lo = u < v ? u : v;
        const hi = u < v ? v : u;
        const key = lo * 65536 + hi;
        if (!seen.has(key)) {
          seen.add(key);
          edgeIndices.push(lo, hi);
        }
      }
    }
    this.wireIndexCount = edgeIndices.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.wireIdxBuf);
    if (this.useUint32) {
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint32Array.from(edgeIndices), gl.STATIC_DRAW);
    } else {
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(edgeIndices), gl.STATIC_DRAW);
    }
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

  render(params: {
    widthCss: number;
    heightCss: number;
    dpr: number;
    originX: number;
    originY: number;
    scale: number;
    deformFactor: number;
    minVal: number;
    maxVal: number;
    showHeatmap: boolean;
    showMesh: boolean;
    isLightPaper: boolean;
  }): void {
    const gl = this.gl;
    const pw = Math.max(1, Math.floor(params.widthCss * params.dpr));
    const ph = Math.max(1, Math.floor(params.heightCss * params.dpr));
    if (gl.canvas.width !== pw || gl.canvas.height !== ph) {
      gl.canvas.width = pw;
      gl.canvas.height = ph;
    }

    gl.viewport(0, 0, pw, ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const idxType = this.useUint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;

    // 1. Draw GPU-interpolated Scalar Heatmap
    if (params.showHeatmap && this.triIndexCount > 0) {
      gl.useProgram(this.fieldProg);

      const aPos = gl.getAttribLocation(this.fieldProg, 'aPos');
      const aDisp = gl.getAttribLocation(this.fieldProg, 'aDisp');
      const aVal = gl.getAttribLocation(this.fieldProg, 'aVal');

      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.dispBuf);
      gl.enableVertexAttribArray(aDisp);
      gl.vertexAttribPointer(aDisp, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.valBuf);
      gl.enableVertexAttribArray(aVal);
      gl.vertexAttribPointer(aVal, 1, gl.FLOAT, false, 0, 0);

      gl.uniform2f(gl.getUniformLocation(this.fieldProg, 'uResolution'), params.widthCss, params.heightCss);
      gl.uniform2f(gl.getUniformLocation(this.fieldProg, 'uOrigin'), params.originX, params.originY);
      gl.uniform1f(gl.getUniformLocation(this.fieldProg, 'uScale'), params.scale);
      gl.uniform1f(gl.getUniformLocation(this.fieldProg, 'uDeform'), params.deformFactor);
      gl.uniform1f(gl.getUniformLocation(this.fieldProg, 'uMinVal'), params.minVal);
      gl.uniform1f(
        gl.getUniformLocation(this.fieldProg, 'uInvRange'),
        1 / Math.max(params.maxVal - params.minVal, 1e-24)
      );
      gl.uniform1f(gl.getUniformLocation(this.fieldProg, 'uAlpha'), 0.96);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.cmapTex);
      gl.uniform1i(gl.getUniformLocation(this.fieldProg, 'uColormap'), 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triIdxBuf);
      gl.drawElements(gl.TRIANGLES, this.triIndexCount, idxType, 0);

      gl.disableVertexAttribArray(aVal);
    }

    // 2. Draw GPU Delaunay Wireframe Edges
    if (params.showMesh && this.wireIndexCount > 0) {
      gl.useProgram(this.wireProg);
      const aPos = gl.getAttribLocation(this.wireProg, 'aPos');
      const aDisp = gl.getAttribLocation(this.wireProg, 'aDisp');

      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.dispBuf);
      gl.enableVertexAttribArray(aDisp);
      gl.vertexAttribPointer(aDisp, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(gl.getUniformLocation(this.wireProg, 'uResolution'), params.widthCss, params.heightCss);
      gl.uniform2f(gl.getUniformLocation(this.wireProg, 'uOrigin'), params.originX, params.originY);
      gl.uniform1f(gl.getUniformLocation(this.wireProg, 'uScale'), params.scale);
      gl.uniform1f(gl.getUniformLocation(this.wireProg, 'uDeform'), params.deformFactor);

      if (params.showHeatmap) {
        if (params.isLightPaper) {
          gl.uniform4f(gl.getUniformLocation(this.wireProg, 'uColor'), 0.06, 0.09, 0.16, 0.24);
        } else {
          gl.uniform4f(gl.getUniformLocation(this.wireProg, 'uColor'), 1.0, 1.0, 1.0, 0.19);
        }
      } else {
        if (params.isLightPaper) {
          gl.uniform4f(gl.getUniformLocation(this.wireProg, 'uColor'), 0.06, 0.09, 0.16, 0.48);
        } else {
          gl.uniform4f(gl.getUniformLocation(this.wireProg, 'uColor'), 0.58, 0.64, 0.72, 0.42);
        }
      }

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.wireIdxBuf);
      gl.drawElements(gl.LINES, this.wireIndexCount, idxType, 0);
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.posBuf);
    gl.deleteBuffer(this.dispBuf);
    gl.deleteBuffer(this.valBuf);
    gl.deleteBuffer(this.triIdxBuf);
    gl.deleteBuffer(this.wireIdxBuf);
    gl.deleteTexture(this.cmapTex);
    gl.deleteProgram(this.fieldProg);
    gl.deleteProgram(this.wireProg);
  }
}
