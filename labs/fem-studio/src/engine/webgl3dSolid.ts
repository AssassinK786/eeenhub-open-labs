import { ColormapId } from '../types/fem';
import { Fem3DMesh, Fem3DSolution } from '../types/fem3d';
import { getColormapLut } from './colormaps';

const SOLID_VS = `
  attribute vec3 aPos;
  attribute vec3 aDisp;
  attribute vec3 aNormal;
  attribute float aVal;

  uniform mat4 uMvp;
  uniform float uDeform;

  varying vec3 vNormal;
  varying float vVal;

  void main() {
    vec3 p = aPos + aDisp * uDeform;
    gl_Position = uMvp * vec4(p, 1.0);
    vNormal = aNormal;
    vVal = aVal;
  }
`;

const SOLID_FS = `
  precision mediump float;
  uniform sampler2D uColormap;
  uniform vec3 uLightDir;
  uniform vec3 uRimDir;

  varying vec3 vNormal;
  varying float vVal;

  void main() {
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;

    float diff = max(dot(n, normalize(uLightDir)), 0.0);
    float rim = max(dot(n, normalize(uRimDir)), 0.0);
    vec3 halfV = normalize(normalize(uLightDir) + vec3(0.15, -0.25, 0.95));
    float spec = pow(max(dot(n, halfV), 0.0), 32.0) * 0.24;

    vec3 base = texture2D(uColormap, vec2(clamp(vVal, 0.0, 1.0), 0.5)).rgb;
    vec3 lit = base * (0.44 + 0.56 * diff + 0.16 * rim) + vec3(spec);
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
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;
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

export type ClipAxis3D = 'none' | 'x' | 'y' | 'z';

/**
 * Hardware-Accelerated WebGL2 Volumetric 3D Solid Renderer for Hexahedral FEM meshes.
 * Supports solid watertight dynamic section clipping (X/Y/Z), Blinn-Phong lighting,
 * undeformed ghost cage, mesh edges, floor grid, and 60 FPS GPU modal deformation!
 */
export class WebGL3DSolidRenderer {
  private gl: WebGLRenderingContext;
  private solidProg: WebGLProgram;
  private lineProg: WebGLProgram;

  private posBuf: WebGLBuffer;
  private dispBuf: WebGLBuffer;
  private normBuf: WebGLBuffer;
  private valBuf: WebGLBuffer;
  private vertCount = 0;

  private wirePosBuf: WebGLBuffer;
  private wireDispBuf: WebGLBuffer;
  private wireVertCount = 0;

  private gridPosBuf: WebGLBuffer;
  private gridDispBuf: WebGLBuffer;
  private gridVertCount = 0;

  private cmapTex: WebGLTexture;
  private lastCmapKey = '';
  readonly rendererLabel: string;

  private constructor(gl: WebGLRenderingContext, solidProg: WebGLProgram, lineProg: WebGLProgram) {
    this.gl = gl;
    this.solidProg = solidProg;
    this.lineProg = lineProg;

    this.posBuf = gl.createBuffer()!;
    this.dispBuf = gl.createBuffer()!;
    this.normBuf = gl.createBuffer()!;
    this.valBuf = gl.createBuffer()!;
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

    const isGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    this.rendererLabel = isGL2 ? 'WebGL2 3D GPU' : 'WebGL 3D GPU';
  }

  static create(canvas: HTMLCanvasElement): WebGL3DSolidRenderer | null {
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
    const solidProg = link(gl, SOLID_VS, SOLID_FS);
    const lineProg = link(gl, LINE_VS, LINE_FS);
    if (!solidProg || !lineProg) return null;
    return new WebGL3DSolidRenderer(gl, solidProg, lineProg);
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

  uploadMesh(params: {
    mesh: Fem3DMesh;
    solution: Fem3DSolution;
    scalarArr: Float64Array;
    minVal: number;
    maxVal: number;
    activeModeIdx: number;
    clipAxis: ClipAxis3D;
    clipFrac: number; // 0.05 .. 1.0
  }): void {
    const { mesh, solution, scalarArr, minVal, maxVal, activeModeIdx, clipAxis, clipFrac } = params;
    const gl = this.gl;
    const nNodes = mesh.numNodes;

    const [minX, minY, minZ] = mesh.bboxMinM;
    const [maxX, maxY, maxZ] = mesh.bboxMaxM;
    const cx = 0.5 * (minX + maxX);
    const cy = 0.5 * (minY + maxY);
    const cz = 0.5 * (minZ + maxZ);
    const sx = maxX - minX;
    const sy = maxY - minY;
    const sz = maxZ - minZ;
    const maxSpan = Math.max(sx, sy, sz, 1e-12);
    const invSpan = 2.0 / maxSpan;
    const invRange = 1 / Math.max(maxVal - minVal, 1e-24);

    // Slight visual thickness boost for ultra-thin MEMS wafers (aspect > 25:1) so they remain crisp in 3D?
    // Keep true physical aspect ratio (just ensure min Z visual visibility >= 0.035 normalized)!
    const zVisualScale = sz / maxSpan < 0.03 ? (0.035 * maxSpan) / Math.max(sz, 1e-12) : 1.0;

    const isModal = solution.physics === 'modal3d' && solution.modes && solution.modes.length > 0;
    const dispUx = isModal
      ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].ux
      : solution.ux;
    const dispUy = isModal
      ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].uy
      : solution.uy;
    const dispUz = isModal
      ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].uz
      : solution.uz;
    const baseDeform = solution.autoDeformScale ?? 1;

    const px = new Float32Array(nNodes);
    const py = new Float32Array(nNodes);
    const pz = new Float32Array(nNodes);
    const dxArr = new Float32Array(nNodes);
    const dyArr = new Float32Array(nNodes);
    const dzArr = new Float32Array(nNodes);
    const nv = new Float32Array(nNodes);

    for (let i = 0; i < nNodes; i++) {
      px[i] = (mesh.x[i] - cx) * invSpan;
      py[i] = (mesh.y[i] - cy) * invSpan;
      pz[i] = (mesh.z[i] - cz) * invSpan * zVisualScale;
      nv[i] = Math.max(0, Math.min(1, (scalarArr[i] - minVal) * invRange));
      if (dispUx && dispUy && dispUz && i < dispUx.length) {
        dxArr[i] = dispUx[i] * baseDeform * invSpan;
        dyArr[i] = dispUy[i] * baseDeform * invSpan;
        dzArr[i] = dispUz[i] * baseDeform * invSpan;
      }
    }

    // Build visible solid faces: use fast precomputed surfaceQuads when unclipped,
    // OR extract watertight clipped faces when clipAxis !== 'none' && clipFrac < 0.995!
    const facesToDraw: Array<{
      n0: number; n1: number; n2: number; n3: number;
      nx: number; ny: number; nz: number;
    }> = [];

    if (clipAxis === 'none' || clipFrac >= 0.995) {
      for (const q of mesh.surfaceQuads) {
        facesToDraw.push(q);
      }
    } else {
      const thresh =
        clipAxis === 'x'
          ? minX + clipFrac * sx
          : clipAxis === 'y'
            ? minY + clipFrac * sy
            : minZ + clipFrac * sz;

      // Filter kept hexes & count faces (faces with count === 1 are watertight exterior + cut plane!)
      const faceMap = new Map<
        string,
        { n0: number; n1: number; n2: number; n3: number; nx: number; ny: number; nz: number; cnt: number }
      >();

      const addFace = (
        n0: number, n1: number, n2: number, n3: number,
        nx: number, ny: number, nz: number
      ) => {
        const sorted = [n0, n1, n2, n3].sort((a, b) => a - b);
        const key = `${sorted[0]}_${sorted[1]}_${sorted[2]}_${sorted[3]}`;
        const ex = faceMap.get(key);
        if (ex) ex.cnt++;
        else faceMap.set(key, { n0, n1, n2, n3, nx, ny, nz, cnt: 1 });
      };

      for (let h = 0; h < mesh.numHexes; h++) {
        const b = h * 8;
        const n0 = mesh.hexNodes[b], n1 = mesh.hexNodes[b + 1], n2 = mesh.hexNodes[b + 2], n3 = mesh.hexNodes[b + 3];
        const n4 = mesh.hexNodes[b + 4], n5 = mesh.hexNodes[b + 5], n6 = mesh.hexNodes[b + 6], n7 = mesh.hexNodes[b + 7];
        const hc =
          clipAxis === 'x'
            ? 0.5 * (mesh.x[n0] + mesh.x[n1])
            : clipAxis === 'y'
              ? 0.5 * (mesh.y[n0] + mesh.y[n3])
              : 0.5 * (mesh.z[n0] + mesh.z[n4]);
        if (hc > thresh) continue;

        addFace(n0, n3, n2, n1, 0, 0, -1);
        addFace(n4, n5, n6, n7, 0, 0, 1);
        addFace(n0, n1, n5, n4, 0, -1, 0);
        addFace(n3, n7, n6, n2, 0, 1, 0);
        addFace(n0, n4, n7, n3, -1, 0, 0);
        addFace(n1, n2, n6, n5, 1, 0, 0);
      }

      for (const f of faceMap.values()) {
        if (f.cnt === 1) facesToDraw.push(f);
      }
    }

    const posList: number[] = [];
    const dispList: number[] = [];
    const normList: number[] = [];
    const valList: number[] = [];
    const wirePos: number[] = [];
    const wireDisp: number[] = [];

    const pushV = (i: number, nx: number, ny: number, nz: number) => {
      posList.push(px[i], py[i], pz[i]);
      dispList.push(dxArr[i], dyArr[i], dzArr[i]);
      normList.push(nx, ny, nz);
      valList.push(nv[i]);
    };

    const seenEdge = new Set<string>();
    const pushEdge = (u: number, v: number) => {
      const key = u < v ? `${u}_${v}` : `${v}_${u}`;
      if (seenEdge.has(key)) return;
      seenEdge.add(key);
      wirePos.push(px[u], py[u], pz[u], px[v], py[v], pz[v]);
      wireDisp.push(dxArr[u], dyArr[u], dzArr[u], dxArr[v], dyArr[v], dzArr[v]);
    };

    for (const q of facesToDraw) {
      // Quad -> 2 triangles
      pushV(q.n0, q.nx, q.ny, q.nz);
      pushV(q.n1, q.nx, q.ny, q.nz);
      pushV(q.n2, q.nx, q.ny, q.nz);

      pushV(q.n0, q.nx, q.ny, q.nz);
      pushV(q.n2, q.nx, q.ny, q.nz);
      pushV(q.n3, q.nx, q.ny, q.nz);

      pushEdge(q.n0, q.n1);
      pushEdge(q.n1, q.n2);
      pushEdge(q.n2, q.n3);
      pushEdge(q.n3, q.n0);
    }

    this.vertCount = valList.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(posList), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dispBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(dispList), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(normList), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.valBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(valList), gl.STATIC_DRAW);

    this.wireVertCount = wirePos.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.wirePosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(wirePos), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.wireDispBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(wireDisp), gl.STATIC_DRAW);

    // Subtle 3D floor grid right beneath bounding box
    const zFloor = (minZ - cz) * invSpan * zVisualScale - 0.16;
    const half = 1.15;
    const gPos: number[] = [];
    const gDisp: number[] = [];
    for (let k = -5; k <= 5; k++) {
      const f = (k / 5) * half;
      gPos.push(-half, f, zFloor, half, f, zFloor);
      gPos.push(f, -half, zFloor, f, half, zFloor);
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
    deformFactor: number;
    showWire: boolean;
    showGhost: boolean;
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
    if (params.isLight) gl.clearColor(0.935, 0.953, 0.972, 1.0);
    else gl.clearColor(0.025, 0.038, 0.088, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const dist = 3.25 / Math.max(0.35, params.zoom);
    const pClamped = Math.max(-1.45, Math.min(1.45, params.pitch));
    const eyeX = dist * Math.cos(pClamped) * Math.sin(params.yaw);
    const eyeY = -dist * Math.cos(pClamped) * Math.cos(params.yaw);
    const eyeZ = dist * Math.sin(pClamped);

    const proj = mat4Perspective((40 * Math.PI) / 180, pw / Math.max(1, ph), 0.05, 50);
    const view = mat4LookAt([eyeX, eyeY, eyeZ], [0, 0, 0], [0, 0, 1]);
    const mvp = mat4Mul(proj, view);

    // 1. Floor Reference Grid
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
      params.isLight ? 0.24 : 0.14
    );
    gl.drawArrays(gl.LINES, 0, this.gridVertCount);

    // 2. Optional Undeformed Ghost Wireframe Cage
    if (params.showGhost && Math.abs(params.deformFactor) > 1e-4 && this.wireVertCount > 0) {
      gl.uniform1f(gl.getUniformLocation(this.lineProg, 'uDeform'), 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.wirePosBuf);
      gl.vertexAttribPointer(lPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.wireDispBuf);
      gl.vertexAttribPointer(lDisp, 3, gl.FLOAT, false, 0, 0);
      gl.uniform4f(
        gl.getUniformLocation(this.lineProg, 'uColor'),
        params.isLight ? 0.4 : 0.65,
        params.isLight ? 0.45 : 0.72,
        params.isLight ? 0.55 : 0.85,
        0.22
      );
      gl.drawArrays(gl.LINES, 0, this.wireVertCount);
    }

    // 3. Shaded 3D Solid Mesh (Blinn-Phong + Hardware Z-Buffer)
    if (this.vertCount > 0) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.0, 1.0);

      gl.useProgram(this.solidProg);
      const aPos = gl.getAttribLocation(this.solidProg, 'aPos');
      const aDisp = gl.getAttribLocation(this.solidProg, 'aDisp');
      const aNorm = gl.getAttribLocation(this.solidProg, 'aNormal');
      const aVal = gl.getAttribLocation(this.solidProg, 'aVal');

      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dispBuf);
      gl.enableVertexAttribArray(aDisp);
      gl.vertexAttribPointer(aDisp, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.normBuf);
      gl.enableVertexAttribArray(aNorm);
      gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.valBuf);
      gl.enableVertexAttribArray(aVal);
      gl.vertexAttribPointer(aVal, 1, gl.FLOAT, false, 0, 0);

      gl.uniformMatrix4fv(gl.getUniformLocation(this.solidProg, 'uMvp'), false, mvp);
      gl.uniform1f(gl.getUniformLocation(this.solidProg, 'uDeform'), params.deformFactor);
      gl.uniform3f(gl.getUniformLocation(this.solidProg, 'uLightDir'), 0.45, -0.55, 0.85);
      gl.uniform3f(gl.getUniformLocation(this.solidProg, 'uRimDir'), -0.6, 0.55, 0.35);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.cmapTex);
      gl.uniform1i(gl.getUniformLocation(this.solidProg, 'uColormap'), 0);

      gl.drawArrays(gl.TRIANGLES, 0, this.vertCount);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disableVertexAttribArray(aNorm);
      gl.disableVertexAttribArray(aVal);
    }

    // 4. Crisp 3D Mesh Edges Overlay
    if (params.showWire && this.wireVertCount > 0) {
      gl.useProgram(this.lineProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg, 'uMvp'), false, mvp);
      gl.uniform1f(gl.getUniformLocation(this.lineProg, 'uDeform'), params.deformFactor);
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
        params.isLight ? 0.22 : 0.20
      );
      gl.drawArrays(gl.LINES, 0, this.wireVertCount);
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.posBuf);
    gl.deleteBuffer(this.dispBuf);
    gl.deleteBuffer(this.normBuf);
    gl.deleteBuffer(this.valBuf);
    gl.deleteBuffer(this.wirePosBuf);
    gl.deleteBuffer(this.wireDispBuf);
    gl.deleteBuffer(this.gridPosBuf);
    gl.deleteBuffer(this.gridDispBuf);
    gl.deleteTexture(this.cmapTex);
    gl.deleteProgram(this.solidProg);
    gl.deleteProgram(this.lineProg);
  }
}
