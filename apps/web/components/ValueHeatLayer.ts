// Per-pixel exact value heat as a MapLibre custom layer (built from
// scratch, no reference to the previous renderer).
//
// Technique: the scored field lives in a data-space RGBA texture (lon/lat
// grid, color + coverage alpha). Every screen pixel is shaded on the GPU:
// viewport -> lon/lat -> grid lookup, at full drawing-buffer resolution
// (devicePixelRatio-exact on every zoom). No kernel-density pileup, no
// blurry upscale, no float-texture extensions. Zero-weight areas are
// discarded, so the base map shows through where there is no data.

import type { CustomLayerInterface, Map as MLMap } from "maplibre-gl";

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_grid;
uniform vec2 u_viewLon; // visible minlon, maxlon (degrees)
uniform vec2 u_mercY;   // Web Mercator Y at bottom (se.lat), top (nw.lat)
uniform vec4 u_gridBox; // texture grid bbox: minlon, minlat, maxlon, maxlat (degrees)
uniform float u_opacity;
const float PI = 3.14159265358979323846;
void main() {
  float lon = mix(u_viewLon.x, u_viewLon.y, v_uv.x);
  // Screen Y is linear in Web Mercator Y, not in geographic latitude.
  // Convert interpolated Mercator Y back to exact latitude (WebGL1-safe).
  float my = mix(u_mercY.x, u_mercY.y, v_uv.y);
  float n = PI * (1.0 - 2.0 * my);
  float e = exp(n);
  float lat = degrees(atan(0.5 * (e - 1.0 / e)));
  vec2 guv = (vec2(lon, lat) - u_gridBox.xy) / (u_gridBox.zw - u_gridBox.xy);
  if (guv.x < 0.0 || guv.x > 1.0 || guv.y < 0.0 || guv.y > 1.0) discard;
  vec4 tex = texture2D(u_grid, guv);
  if (tex.a < 0.004) discard;
  gl_FragColor = vec4(tex.rgb, tex.a * u_opacity);
}
`;

const MAX_MERC_LAT = 85.05112878;

/** Forward Web Mercator Y in [0, 1] (0 = north pole +85.05°, 1 = south pole -85.05°). */
export function latToMercatorY(latDeg: number): number {
  const clamped = Math.max(-MAX_MERC_LAT, Math.min(MAX_MERC_LAT, latDeg));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) / 2;
}

/** Inverse Web Mercator Y -> latitude in degrees (matches FRAG shader). */
export function mercatorYToLat(my: number): number {
  const n = Math.PI * (1 - 2 * my);
  const e = Math.exp(n);
  return (Math.atan(0.5 * (e - 1 / e)) * 180) / Math.PI;
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("value-heat: shader alloc failed");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(`value-heat: ${gl.getShaderInfoLog(sh)}`);
  }
  return sh;
}

export class ValueHeatLayer implements CustomLayerInterface {
  id: string;
  type = "custom" as const;
  renderingMode = "2d" as const;

  private map: MLMap | null = null;
  private gl: WebGLRenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private buf: WebGLBuffer | null = null;
  private tex: WebGLTexture | null = null;
  private texCols = 0;
  private texRows = 0;
  private gridBox: [number, number, number, number] = [0, 0, 0, 0];
  private hasData = false;
  private opacity: number;

  constructor(id = "value-heat", opacity = 1) {
    this.id = id;
    this.opacity = opacity;
  }

  private locViewLon: WebGLUniformLocation | null = null;
  private locMercY: WebGLUniformLocation | null = null;
  private locGridBox: WebGLUniformLocation | null = null;
  private locOpacity: WebGLUniformLocation | null = null;
  private locGrid: WebGLUniformLocation | null = null;
  private attrPos = -1;

  onAdd(map: MLMap, gl: WebGLRenderingContext): void {
    this.map = map;
    this.gl = gl;
    const prog = gl.createProgram();
    if (!prog) throw new Error("value-heat: program alloc failed");
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error("value-heat: link failed");
    }
    this.prog = prog;
    this.locViewLon = gl.getUniformLocation(prog, "u_viewLon");
    this.locMercY = gl.getUniformLocation(prog, "u_mercY");
    this.locGridBox = gl.getUniformLocation(prog, "u_gridBox");
    this.locOpacity = gl.getUniformLocation(prog, "u_opacity");
    this.locGrid = gl.getUniformLocation(prog, "u_grid");
    this.attrPos = gl.getAttribLocation(prog, "a_pos");
    const buf = gl.createBuffer();
    this.buf = buf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.tex = tex;
    this.texCols = 0;
    this.texRows = 0;
  }

  /** Upload a fresh field; empty data clears the map (honest gaps). */
  setField(
    rgba: Uint8ClampedArray | null,
    cols: number,
    rows: number,
    bbox: [number, number, number, number],
  ): void {
    // Called before onAdd (data arrived first): stash until GL exists.
    if (!this.gl || !this.tex || !this.prog) {
      if (rgba) {
        this.pending = { rgba, cols, rows, bbox };
        this.hasData = true;
      } else {
        this.pending = null;
        this.hasData = false;
      }
      return;
    }
    this.upload(this.gl, rgba, cols, rows, bbox);
    // A texture upload alone schedules no frame: without this, new (or
    // cleared) data sits invisible on an idle map until the next pan/zoom.
    this.map?.triggerRepaint();
  }

  private pending: {
    rgba: Uint8ClampedArray;
    cols: number;
    rows: number;
    bbox: [number, number, number, number];
  } | null = null;

  private upload(
    gl: WebGLRenderingContext,
    rgba: Uint8ClampedArray | null,
    cols: number,
    rows: number,
    bbox: [number, number, number, number],
  ): void {
    if (!rgba || cols === 0 || rows === 0) {
      this.hasData = false;
      return;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (cols === this.texCols && rows === this.texRows) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      this.texCols = cols;
      this.texRows = rows;
    }
    this.gridBox = bbox;
    this.hasData = true;
  }

  render(gl: WebGLRenderingContext): void {
    const map = this.map;
    if (!map || !this.prog || !this.tex || !this.hasData) return;
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      this.upload(gl, p.rgba, p.cols, p.rows, p.bbox);
    }
    const canvas = map.getCanvas();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!(w > 0 && h > 0)) return;
    // Project the grid's own SW/NE corners via MapLibre so screen->Mercator
    // mapping stays sub-pixel exact even at extreme zoom-out (where
    // map.unproject([0, 0]) clamps at ±85.05° and linear lat bows).
    const [minLon, minLat, maxLon, maxLat] = this.gridBox;
    const pSW = map.project([minLon, minLat]);
    const pNE = map.project([maxLon, maxLat]);
    const dx = pNE.x - pSW.x;
    const dy = pNE.y - pSW.y;
    if (Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6) return;
    const lonLeft = minLon + ((0 - pSW.x) / dx) * (maxLon - minLon);
    const lonRight = minLon + ((w - pSW.x) / dx) * (maxLon - minLon);
    const mySW = latToMercatorY(minLat);
    const myNE = latToMercatorY(maxLat);
    const myBottom = mySW + ((h - pSW.y) / dy) * (myNE - mySW);
    const myTop = mySW + ((0 - pSW.y) / dy) * (myNE - mySW);

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.prog);
    gl.uniform2f(this.locViewLon, lonLeft, lonRight);
    gl.uniform2f(this.locMercY, myBottom, myTop);
    gl.uniform4f(
      this.locGridBox,
      this.gridBox[0],
      this.gridBox[1],
      this.gridBox[2],
      this.gridBox[3],
    );
    gl.uniform1f(this.locOpacity, this.opacity);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(this.locGrid, 0);
    const apos = this.attrPos;
    // Re-bind: MapLibre binds its own buffers between our onAdd and render.
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(apos);
    gl.vertexAttribPointer(apos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(apos);
    gl.disable(gl.BLEND);
  }

  onRemove(): void {
    if (this.gl) {
      if (this.tex) this.gl.deleteTexture(this.tex);
      if (this.prog) this.gl.deleteProgram(this.prog);
    }
    this.map = null;
    this.gl = null;
    this.tex = null;
    this.texCols = 0;
    this.texRows = 0;
    this.prog = null;
    this.hasData = false;
  }
}
