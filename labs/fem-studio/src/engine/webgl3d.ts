import { getColormapLut } from './colormaps';
import { ColormapId, FemMesh, FemScene, FemSolution } from '../types/fem';

const SURF_VS = `
  attribute vec3 aPos;
  attribute vec3 aDisp;
  attribute vec3 aNormal;
  attribute float aVal;

  uniform mat4 uMvp;
  uniform float uDeform;

  varying vec3 vNormal;
  varying float vNormVal;

  void main() {
    vec3 p = aPos + aDisp * uDeform;
    gl_Position = uMvp * vec4(p, 1.0);
    vNormal = aNormal;
    vNormVal = aVal;
  }
`;

const SURF_FS = `
  precision mediump float;
  uniform sampler2D uColormap;
  uniform vec3 uLightDir;
  uniform vec3 uRimDir;

  varying vec3 vNormal;
  varying float vNormVal;

  void main() {
    vec3 n = normalize(vNormal);
    // Two-sided lighting so underside of height surface is always cleanly lit
    if (!gl_FrontFacing) n = -n;

    float diff = max(dot(n, normalize(uLightDir)), 0.0);
    float rim = max(dot(n, normalize(uRimDir)), 0.0);
    vec3 halfVec = normalize(normalize(uLightDir) + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(n, halfVec), 0.0), 28.0) * 0.22;

    vec3 base = texture2D(uColormap, vec2(clamp(vNormVal, 0.0, 1.0), 0.5)).rgb;
    vec3 lit = base * (0.46 + 0.54 * diff + 0.16 * rim) + vec3(spec);
    gl_FragColor = vec4(min(lit, vec3(1.0)), 1.0);
  }
`;

const LINE_VS = `
  attribute vec3 aPos;
  attribute vec3 aDisp;

  uniform mat4 uMvp;
  uniform float uDeform;

  void main() {
    vec3 p = aPos + aDisp * uDeform;
    gl_Position = uMvp * vec4(p, 1.0);
  }
`;

const LINE_FS = `
  precision mediump float;
  uniform vec4 uColor;
  void main() {
    gl_FragColor = uColor;
  }
`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function link(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const p = gl.createProgram();
  if (!p) return null;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    gl.deleteProgram(p);
    return null;
  }
  return p;
}

// Minimal column-major 4x4 matrix math (zero external 3D dependencies!)
function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

function mat4LookAt(
  eye: [number, number, number],
  center: [number, number, number],
  up: [number, number, number]
): Float32Array {
  let zx = eye[0] - center[0];
  let zy = eye[1] - center[1];
  let zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const m = new Float32Array(16);
  m[0] = xx; m[1] = yx; m[2] = zx; m[3] = 0;
  m[4] = xy; m[5] = yy; m[6] = zy; m[7] = 0;
  m[8] = xz; m[9] = yz; m[10] = zz; m[11] = 0;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}

/**
 * Hardware-Accelerated WebGL 3D Multiphysics Surface & Extruded Solid Renderer.
 * Features hardware Z-Buffer depth testing, smooth Blinn-Phong lighting,
 * zero-z-fight wireframe polygon offset, reference grid, and GPU-animated modal vibration.
 */
export class WebGL3DFemRenderer {
  private gl: WebGLRenderingContext;
  private surfProg: WebGLProgram;
  private lineProg: WebGLProgram;

  private surfPosBuf: WebGLBuffer;
  private surfDispBuf: WebGLBuffer;
  private surfNormBuf: WebGLBuffer;
  private surfValBuf: WebGLBuffer;
  private surfVertCount = 0;

  private wirePosBuf: WebGLBuffer;
  private wireDispBuf: WebGLBuffer;
  private wireVertCount = 0;

  private gridPosBuf: WebGLBuffer;
  private gridDispBuf: WebGLBuffer;
  private gridVertCount = 0;

  private cmapTex: WebGLTexture;
  private lastCmapKey = '';

  readonly rendererLabel: string;

  private constructor(
    gl: WebGLRenderingContext,
    surfProg: WebGLProgram,
    lineProg: WebGLProgram
  ) {
    this.gl = gl;
    this.surfProg = surfProg;
    this.lineProg = lineProg;

    this.surfPosBuf = gl.createBuffer()!;
    this.surfDispBuf = gl.createBuffer()!;
    this.surfNormBuf = gl.createBuffer()!;
    this.surfValBuf = gl.createBuffer()!;
    this.wirePosBuf = gl.createBuffer()!;
    this.wireDispBuf = gl.createBuffer()!;
    this.gridPosBuf = gl.createBuffer()!;
    this.gridDispBuf = gl.createBuffer()!;
    this.cmapTex = gl.createTexture()!;

    gl.bindTexture(gl.TEXTURE_2D, this.cmapTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    this.rendererLabel = isWebGL2 ? 'WebGL2 3D GPU' : 'WebGL 3D GPU';
  }

  static create(canvas: HTMLCanvasElement): WebGL3DFemRenderer | null {
    const attrs: WebGLContextAttributes = {
      alpha: false,
      antialias: true,
      depth: true,
      preserveDrawingBuffer: true,
    };
    let gl: WebGLRenderingContext | null = null;
    try {
      gl =
        (canvas.getContext('webgl2', attrs) as WebGLRenderingContext | null) ??
        canvas.getContext('webgl', attrs);
    } catch {
      return null;
    }
    if (!gl) return null;

    const surfProg = link(gl, SURF_VS, SURF_FS);
    const lineProg = link(gl, LINE_VS, LINE_FS);
    if (!surfProg || !lineProg) return null;

    return new WebGL3DFemRenderer(gl, surfProg, lineProg);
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

  /**
   * Builds and uploads 3D surface (height-field with smooth per-vertex normals) OR
   * 3D extruded solid block (top + bottom + boundary extrusion walls + GPU modal displacement).
   */
  uploadScene(params: {
    scene: FemScene;
    mesh: FemMesh;
    solution: FemSolution;
    scalarArr: Float64Array;
    minVal: number;
    maxVal: number;
    activeModeIdx: number;
    heightScale: number;
  }): void {
    const { scene, mesh, solution, scalarArr, minVal, maxVal, activeModeIdx, heightScale } = params;
    const gl = this.gl;
    const nC = mesh.numCornerNodes;
    const invUnit = 1 / mesh.unitScale;
    const cx0 = scene.width * 0.5;
    const cy0 = scene.height * 0.5;
    const span = Math.max(scene.width, scene.height, 1e-6);
    const invSpan = 2.0 / span;
    const invRange = 1 / Math.max(maxVal - minVal, 1e-24);

    const isSolid = solution.physics === 'structural' || solution.physics === 'modal';
    const isModal = solution.physics === 'modal' && solution.modes && solution.modes.length > 0;
    const dispUx = isModal
      ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].ux
      : solution.ux;
    const dispUy = isModal
      ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].uy
      : solution.uy;

    const baseDeform = isSolid ? (solution.autoDeformScale ?? 1) * heightScale * 2.2 : 0;

    // Normalized node arrays
    const nx = new Float32Array(nC);
    const ny = new Float32Array(nC);
    const nz = new Float32Array(nC);
    const dux = new Float32Array(nC);
    const duy = new Float32Array(nC);
    const nv = new Float32Array(nC);

    const halfThick = 0.14;
    for (let i = 0; i < nC; i++) {
      nx[i] = (mesh.x[i] * invUnit - cx0) * invSpan;
      ny[i] = (mesh.y[i] * invUnit - cy0) * invSpan;
      const val01 = Math.max(0, Math.min(1, (scalarArr[i] - minVal) * invRange));
      nv[i] = val01;
      nz[i] = isSolid ? halfThick : (val01 - 0.35) * heightScale * 1.45;
      if (isSolid && dispUx && dispUy && i < dispUx.length) {
        dux[i] = dispUx[i] * baseDeform * invUnit * invSpan;
        duy[i] = dispUy[i] * baseDeform * invUnit * invSpan;
      }
    }

    // Smooth area-weighted per-vertex normals for height-field surface
    const vNormX = new Float32Array(nC);
    const vNormY = new Float32Array(nC);
    const vNormZ = new Float32Array(nC);
    if (!isSolid) {
      for (let t = 0; t < mesh.numTris; t++) {
        const a = mesh.triCorners[t * 3];
        const b = mesh.triCorners[t * 3 + 1];
        const c = mesh.triCorners[t * 3 + 2];
        const ux = nx[b] - nx[a], uy = ny[b] - ny[a], uz = nz[b] - nz[a];
        const wx = nx[c] - nx[a], wy = ny[c] - ny[a], wz = nz[c] - nz[a];
        let fnx = uy * wz - uz * wy;
        let fny = uz * wx - ux * wz;
        let fnz = ux * wy - uy * wx;
        if (fnz < 0) { fnx = -fnx; fny = -fny; fnz = -fnz; }
        vNormX[a] += fnx; vNormY[a] += fny; vNormZ[a] += fnz;
        vNormX[b] += fnx; vNormY[b] += fny; vNormZ[b] += fnz;
        vNormX[c] += fnx; vNormY[c] += fny; vNormZ[c] += fnz;
      }
      for (let i = 0; i < nC; i++) {
        const l = Math.hypot(vNormX[i], vNormY[i], vNormZ[i]) || 1;
        vNormX[i] /= l; vNormY[i] /= l; vNormZ[i] /= l;
      }
    }

    const posList: number[] = [];
    const dispList: number[] = [];
    const normList: number[] = [];
    const valList: number[] = [];

    const pushVert = (
      px: number, py: number, pz: number,
      dx: number, dy: number, dz: number,
      nnx: number, nny: number, nnz: number,
      val: number
    ) => {
      posList.push(px, py, pz);
      dispList.push(dx, dy, dz);
      normList.push(nnx, nny, nnz);
      valList.push(val);
    };

    // Top surface triangles
    for (let t = 0; t < mesh.numTris; t++) {
      const a = mesh.triCorners[t * 3];
      const b = mesh.triCorners[t * 3 + 1];
      const c = mesh.triCorners[t * 3 + 2];
      for (const i of [a, b, c]) {
        pushVert(
          nx[i], ny[i], nz[i],
          dux[i], duy[i], 0,
          isSolid ? 0 : vNormX[i],
          isSolid ? 0 : vNormY[i],
          isSolid ? 1 : vNormZ[i],
          nv[i]
        );
      }
      // Bottom face for extruded 3D solid
      if (isSolid) {
        for (const i of [a, c, b]) {
          pushVert(nx[i], ny[i], -halfThick, dux[i], duy[i], 0, 0, 0, -1, nv[i]);
        }
      }
    }

    // Extruded vertical side walls for Structural & Modal 3D solids
    if (isSolid) {
      for (const e of mesh.boundaryEdges) {
        const { n0, n1 } = e;
        const snx = e.nx;
        const sny = e.ny;
        // Quad (top0, top1, bot1, bot0) -> 2 triangles
        pushVert(nx[n0], ny[n0], halfThick, dux[n0], duy[n0], 0, snx, sny, 0, nv[n0]);
        pushVert(nx[n1], ny[n1], halfThick, dux[n1], duy[n1], 0, snx, sny, 0, nv[n1]);
        pushVert(nx[n1], ny[n1], -halfThick, dux[n1], duy[n1], 0, snx, sny, 0, nv[n1]);

        pushVert(nx[n0], ny[n0], halfThick, dux[n0], duy[n0], 0, snx, sny, 0, nv[n0]);
        pushVert(nx[n1], ny[n1], -halfThick, dux[n1], duy[n1], 0, snx, sny, 0, nv[n1]);
        pushVert(nx[n0], ny[n0], -halfThick, dux[n0], duy[n0], 0, snx, sny, 0, nv[n0]);
      }
    }

    this.surfVertCount = valList.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.surfPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(posList), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.surfDispBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(dispList), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.surfNormBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(normList), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.surfValBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(valList), gl.STATIC_DRAW);

    // Wireframe lines on top surface
    const wirePos: number[] = [];
    const wireDisp: number[] = [];
    const seen = new Set<number>();
    for (let t = 0; t < mesh.numTris; t++) {
      const a = mesh.triCorners[t * 3];
      const b = mesh.triCorners[t * 3 + 1];
      const c = mesh.triCorners[t * 3 + 2];
      for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
        const lo = u < v ? u : v;
        const hi = u < v ? v : u;
        const key = lo * 65536 + hi;
        if (seen.has(key)) continue;
        seen.add(key);
        wirePos.push(nx[lo], ny[lo], nz[lo] + 0.002, nx[hi], ny[hi], nz[hi] + 0.002);
        wireDisp.push(dux[lo], duy[lo], 0, dux[hi], duy[hi], 0);
      }
    }
    this.wireVertCount = wirePos.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.wirePosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(wirePos), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.wireDispBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(wireDisp), gl.STATIC_DRAW);

    // Subtle 3D reference base grid
    const zFloor = isSolid ? -halfThick - 0.04 : -0.35 * heightScale * 1.45 - 0.04;
    const hw = scene.width * 0.5 * invSpan * 1.08;
    const hh = scene.height * 0.5 * invSpan * 1.08;
    const gPos: number[] = [];
    const gDisp: number[] = [];
    for (let k = -4; k <= 4; k++) {
      const f = k / 4;
      gPos.push(-hw, f * hh, zFloor, hw, f * hh, zFloor);
      gPos.push(f * hw, -hh, zFloor, f * hw, hh, zFloor);
      for (let q = 0; q < 12; q++) gDisp.push(0);
    }
    this.gridVertCount = gPos.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(gPos), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridDispBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(gDisp), gl.STATIC_DRAW);
  }

  render(params: {
    widthCss: number;
    heightCss: number;
    dpr: number;
    yaw: number;
    pitch: number;
    zoom: number;
    deformPhase: number;
    showWire: boolean;
    isLight: boolean;
  }): void {
    const gl = this.gl;
    const pw = Math.max(1, Math.floor(params.widthCss * params.dpr));
    const ph = Math.max(1, Math.floor(params.heightCss * params.dpr));
    if (gl.canvas.width !== pw || gl.canvas.height !== ph) {
      gl.canvas.width = pw;
      gl.canvas.height = ph;
    }

    gl.viewport(0, 0, pw, ph);
    if (params.isLight) gl.clearColor(0.945, 0.961, 0.976, 1.0);
    else gl.clearColor(0.02, 0.031, 0.078, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const dist = 3.1 / Math.max(0.35, params.zoom);
    const clampedPitch = Math.max(-1.42, Math.min(1.42, params.pitch));
    const eyeX = dist * Math.cos(clampedPitch) * Math.sin(params.yaw);
    const eyeY = -dist * Math.cos(clampedPitch) * Math.cos(params.yaw);
    const eyeZ = dist * Math.sin(clampedPitch);

    const proj = mat4Perspective((42 * Math.PI) / 180, pw / Math.max(1, ph), 0.1, 40);
    const view = mat4LookAt([eyeX, eyeY, eyeZ], [0, 0, 0], [0, 0, 1]);
    const mvp = mat4Mul(proj, view);

    // 1. Draw Floor Reference Grid
    gl.useProgram(this.lineProg);
    const lPos = gl.getAttribLocation(this.lineProg, 'aPos');
    const lDisp = gl.getAttribLocation(this.lineProg, 'aDisp');
    gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg, 'uMvp'), false, mvp);
    gl.uniform1f(gl.getUniformLocation(this.lineProg, 'uDeform'), 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridPosBuf);
    gl.enableVertexAttribArray(lPos);
    gl.vertexAttribPointer(lPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridDispBuf);
    gl.enableVertexAttribArray(lDisp);
    gl.vertexAttribPointer(lDisp, 3, gl.FLOAT, false, 0, 0);
    gl.uniform4f(
      gl.getUniformLocation(this.lineProg, 'uColor'),
      params.isLight ? 0.35 : 0.58,
      params.isLight ? 0.42 : 0.64,
      params.isLight ? 0.52 : 0.72,
      params.isLight ? 0.25 : 0.16
    );
    gl.drawArrays(gl.LINES, 0, this.gridVertCount);

    // 2. Draw Shaded 3D Surface / Solid with Polygon Offset so Wireframe never Z-fights
    if (this.surfVertCount > 0) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.0, 1.0);

      gl.useProgram(this.surfProg);
      const aPos = gl.getAttribLocation(this.surfProg, 'aPos');
      const aDisp = gl.getAttribLocation(this.surfProg, 'aDisp');
      const aNorm = gl.getAttribLocation(this.surfProg, 'aNormal');
      const aVal = gl.getAttribLocation(this.surfProg, 'aVal');

      gl.bindBuffer(gl.ARRAY_BUFFER, this.surfPosBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.surfDispBuf);
      gl.enableVertexAttribArray(aDisp);
      gl.vertexAttribPointer(aDisp, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.surfNormBuf);
      gl.enableVertexAttribArray(aNorm);
      gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.surfValBuf);
      gl.enableVertexAttribArray(aVal);
      gl.vertexAttribPointer(aVal, 1, gl.FLOAT, false, 0, 0);

      gl.uniformMatrix4fv(gl.getUniformLocation(this.surfProg, 'uMvp'), false, mvp);
      gl.uniform1f(gl.getUniformLocation(this.surfProg, 'uDeform'), params.deformPhase);
      gl.uniform3f(gl.getUniformLocation(this.surfProg, 'uLightDir'), 0.45, -0.55, 0.85);
      gl.uniform3f(gl.getUniformLocation(this.surfProg, 'uRimDir'), -0.6, 0.6, 0.35);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.cmapTex);
      gl.uniform1i(gl.getUniformLocation(this.surfProg, 'uColormap'), 0);

      gl.drawArrays(gl.TRIANGLES, 0, this.surfVertCount);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disableVertexAttribArray(aNorm);
      gl.disableVertexAttribArray(aVal);
    }

    // 3. Draw Crisp 3D Wireframe Overlay
    if (params.showWire && this.wireVertCount > 0) {
      gl.useProgram(this.lineProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg, 'uMvp'), false, mvp);
      gl.uniform1f(gl.getUniformLocation(this.lineProg, 'uDeform'), params.deformPhase);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.wirePosBuf);
      gl.enableVertexAttribArray(lPos);
      gl.vertexAttribPointer(lPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.wireDispBuf);
      gl.enableVertexAttribArray(lDisp);
      gl.vertexAttribPointer(lDisp, 3, gl.FLOAT, false, 0, 0);
      gl.uniform4f(
        gl.getUniformLocation(this.lineProg, 'uColor'),
        params.isLight ? 0.06 : 1.0,
        params.isLight ? 0.09 : 1.0,
        params.isLight ? 0.16 : 1.0,
        params.isLight ? 0.2 : 0.18
      );
      gl.drawArrays(gl.LINES, 0, this.wireVertCount);
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.surfPosBuf);
    gl.deleteBuffer(this.surfDispBuf);
    gl.deleteBuffer(this.surfNormBuf);
    gl.deleteBuffer(this.surfValBuf);
    gl.deleteBuffer(this.wirePosBuf);
    gl.deleteBuffer(this.wireDispBuf);
    gl.deleteBuffer(this.gridPosBuf);
    gl.deleteBuffer(this.gridDispBuf);
    gl.deleteTexture(this.cmapTex);
    gl.deleteProgram(this.surfProg);
    gl.deleteProgram(this.lineProg);
  }
}
