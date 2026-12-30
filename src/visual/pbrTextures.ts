import * as THREE from 'three';

export interface PbrMapSet {
  map?: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface PbrTextureLibrary {
  terrain: PbrMapSet;
  corrugatedIron: PbrMapSet;
  timber: PbrMapSet;
  rock: PbrMapSet;
  waterNormal: THREE.CanvasTexture;
  tireRubber: PbrMapSet;
  steel: PbrMapSet;
  plasterWall: PbrMapSet;
}

/** Deterministic tileable value noise using wrapped integer grid indices */
function tiledHash(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tiledValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = tiledHash(ix, iy, period, seed);
  const b = tiledHash(ix + 1, iy, period, seed);
  const c = tiledHash(ix, iy + 1, period, seed);
  const d = tiledHash(ix + 1, iy + 1, period, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function tiledFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += tiledValueNoise(u, v, period, seed + i * 19.3) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return [canvas, canvas.getContext('2d')!];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Convert a seamless Float32Array heightfield [0..1] into a tangent-space normal map canvas */
function buildNormalCanvas(heights: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const hL = heights[y * size + xm];
      const hR = heights[y * size + xp];
      const hD = heights[ym * size + x];
      const hU = heights[yp * size + x];

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      d[idx] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function generateTerrainPbr(): PbrMapSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const [mapCanvas, mapCtx] = createCanvas(size);
  const [roughCanvas, roughCtx] = createCanvas(size);
  const mapImg = mapCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Blend crisp multi-scale soil/pebble/grain micro-detail
      const macro = tiledFbm(u, v, 4, 3, 1.7);
      const pebbles = tiledFbm(u, v, 16, 2, 9.3);
      const grit = tiledValueNoise(u, v, 64, 15.1);
      const h = macro * 0.5 + pebbles * 0.34 + grit * 0.16;
      heights[y * size + x] = h;

      // Subtle neutral albedo grain so vertex colors stay vibrant & faithful
      const lum = Math.round(220 + (h - 0.5) * 58);
      const idx = (y * size + x) * 4;
      mapImg.data[idx] = lum;
      mapImg.data[idx + 1] = lum;
      mapImg.data[idx + 2] = Math.round(lum * 0.99);
      mapImg.data[idx + 3] = 255;

      // Roughness variation (crevices slightly rougher, smooth pebble tops slightly glossier)
      const rVal = Math.round(THREE.MathUtils.clamp(216 + (0.5 - pebbles) * 65, 160, 250));
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }
  mapCtx.putImageData(mapImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  const normalCanvas = buildNormalCanvas(heights, size, 3.8);

  return {
    map: configureTexture(mapCanvas, 95, 95, true),
    normalMap: configureTexture(normalCanvas, 95, 95, false),
    roughnessMap: configureTexture(roughCanvas, 95, 95, false),
  };
}

function generateCorrugatedIronPbr(): PbrMapSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const [mapCanvas, mapCtx] = createCanvas(size);
  const [roughCanvas, roughCtx] = createCanvas(size);
  const mapImg = mapCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Classic NZ corrugated tin roof ribs + subtle weathering specks
      const rib = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 12);
      const seam = Math.abs((v * 2) % 1 - 0.5) > 0.485 ? -0.15 : 0;
      const wear = tiledFbm(u, v, 8, 3, 21.4);
      const h = rib * 0.82 + wear * 0.14 + seam;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const shade = Math.round(205 + rib * 44 - (seam < 0 ? 35 : 0) + (wear - 0.5) * 20);
      mapImg.data[idx] = THREE.MathUtils.clamp(shade, 0, 255);
      mapImg.data[idx + 1] = THREE.MathUtils.clamp(shade, 0, 255);
      mapImg.data[idx + 2] = THREE.MathUtils.clamp(shade, 0, 255);
      mapImg.data[idx + 3] = 255;

      // Painted galvanized steel: semi-gloss on ridges, rougher in weathered valleys
      const rVal = Math.round(THREE.MathUtils.clamp(128 + (1 - rib) * 45 + (wear - 0.5) * 55, 85, 220));
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }
  mapCtx.putImageData(mapImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  const normalCanvas = buildNormalCanvas(heights, size, 6.2);

  return {
    map: configureTexture(mapCanvas, 2, 2, true),
    normalMap: configureTexture(normalCanvas, 2, 2, false),
    roughnessMap: configureTexture(roughCanvas, 2, 2, false),
  };
}

function generateTimberPbr(): PbrMapSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const [mapCanvas, mapCtx] = createCanvas(size);
  const [roughCanvas, roughCtx] = createCanvas(size);
  const mapImg = mapCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  const planks = 6;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const plankId = Math.floor(v * planks);
    const localV = (v * planks) % 1;
    const groove = localV < 0.05 || localV > 0.95 ? 0 : 1;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Stretched wood grain along U
      const grain = tiledFbm(u * 1, v * 1, 6, 3, 41.2 + plankId * 3.1);
      const streak = 0.5 + 0.5 * Math.sin((localV * 18 + grain * 5.2) * Math.PI);
      const plankTint = 0.88 + tiledHash(plankId, 1, 16, 7.7) * 0.2;
      const h = (0.35 + streak * 0.35 + grain * 0.3) * groove;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const lum = groove ? Math.round((192 + streak * 32 + grain * 24) * plankTint) : 95;
      mapImg.data[idx] = THREE.MathUtils.clamp(lum, 0, 255);
      mapImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(lum * 0.96), 0, 255);
      mapImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(lum * 0.9), 0, 255);
      mapImg.data[idx + 3] = 255;

      const rVal = groove ? Math.round(188 + (1 - streak) * 44) : 242;
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }
  mapCtx.putImageData(mapImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  const normalCanvas = buildNormalCanvas(heights, size, 4.4);

  return {
    map: configureTexture(mapCanvas, 2, 2, true),
    normalMap: configureTexture(normalCanvas, 2, 2, false),
    roughnessMap: configureTexture(roughCanvas, 2, 2, false),
  };
}

function generateRockPbr(): PbrMapSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const [mapCanvas, mapCtx] = createCanvas(size);
  const [roughCanvas, roughCtx] = createCanvas(size);
  const mapImg = mapCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const base = tiledFbm(u, v, 6, 4, 53.8);
      // Angular greywacke crack lines
      const crack = Math.abs(tiledFbm(u, v, 10, 3, 61.2) - 0.5);
      const crevice = crack < 0.045 ? crack / 0.045 : 1.0;
      const h = base * (0.45 + 0.55 * crevice);
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const lum = Math.round(THREE.MathUtils.clamp((195 + (base - 0.5) * 65) * (0.55 + 0.45 * crevice), 70, 250));
      mapImg.data[idx] = lum;
      mapImg.data[idx + 1] = lum;
      mapImg.data[idx + 2] = Math.min(255, lum + 3);
      mapImg.data[idx + 3] = 255;

      const rVal = Math.round(THREE.MathUtils.clamp(198 + (1 - crevice) * 50 + (0.5 - base) * 35, 145, 250));
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }
  mapCtx.putImageData(mapImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  const normalCanvas = buildNormalCanvas(heights, size, 5.4);

  return {
    map: configureTexture(mapCanvas, 2, 2, true),
    normalMap: configureTexture(normalCanvas, 2, 2, false),
    roughnessMap: configureTexture(roughCanvas, 2, 2, false),
  };
}

function generateWaterNormal(): THREE.CanvasTexture {
  const size = 256;
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Seamless dual-angle wave interference + gentle ripples
      const w1 = Math.sin((u * 3 + v * 2) * Math.PI * 2) * 0.25;
      const w2 = Math.sin((u * 2 - v * 5) * Math.PI * 2) * 0.18;
      const w3 = tiledFbm(u, v, 8, 3, 77.5) * 0.57;
      heights[y * size + x] = 0.5 + w1 + w2 + (w3 - 0.5);
    }
  }

  const normalCanvas = buildNormalCanvas(heights, size, 2.4);
  return configureTexture(normalCanvas, 22, 22, false);
}

function generateTireRubberPbr(): PbrMapSet {
  const size = 128;
  const heights = new Float32Array(size * size);
  const [roughCanvas, roughCtx] = createCanvas(size);
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = tiledFbm(u, v, 16, 2, 91.4);
      const siping = Math.sin(u * Math.PI * 2 * 16) > 0.7 ? -0.18 : 0;
      heights[y * size + x] = n + siping;

      const idx = (y * size + x) * 4;
      const rVal = Math.round(215 + (0.5 - n) * 45);
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }
  roughCtx.putImageData(roughImg, 0, 0);
  const normalCanvas = buildNormalCanvas(heights, size, 3.2);

  return {
    normalMap: configureTexture(normalCanvas, 3, 2, false),
    roughnessMap: configureTexture(roughCanvas, 3, 2, false),
  };
}

function generateSteelPbr(): PbrMapSet {
  const size = 128;
  const heights = new Float32Array(size * size);
  const [roughCanvas, roughCtx] = createCanvas(size);
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const brush = tiledValueNoise(u, v * 0.25, 32, 108.3);
      const speck = tiledFbm(u, v, 8, 2, 114.2);
      heights[y * size + x] = brush * 0.55 + speck * 0.45;

      const idx = (y * size + x) * 4;
      const rVal = Math.round(115 + (0.5 - speck) * 70 + (brush - 0.5) * 35);
      roughImg.data[idx] = THREE.MathUtils.clamp(rVal, 70, 210);
      roughImg.data[idx + 1] = THREE.MathUtils.clamp(rVal, 70, 210);
      roughImg.data[idx + 2] = THREE.MathUtils.clamp(rVal, 70, 210);
      roughImg.data[idx + 3] = 255;
    }
  }
  roughCtx.putImageData(roughImg, 0, 0);
  const normalCanvas = buildNormalCanvas(heights, size, 1.5);

  return {
    normalMap: configureTexture(normalCanvas, 2, 2, false),
    roughnessMap: configureTexture(roughCanvas, 2, 2, false),
  };
}

function generatePlasterWallPbr(): PbrMapSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const [mapCanvas, mapCtx] = createCanvas(size);
  const [roughCanvas, roughCtx] = createCanvas(size);
  const mapImg = mapCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const stucco = tiledFbm(u, v, 12, 3, 131.7);
      heights[y * size + x] = stucco;

      const idx = (y * size + x) * 4;
      const lum = Math.round(226 + (stucco - 0.5) * 32);
      mapImg.data[idx] = lum;
      mapImg.data[idx + 1] = lum;
      mapImg.data[idx + 2] = Math.round(lum * 0.98);
      mapImg.data[idx + 3] = 255;

      const rVal = Math.round(212 + (0.5 - stucco) * 40);
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }
  mapCtx.putImageData(mapImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  const normalCanvas = buildNormalCanvas(heights, size, 2.2);

  return {
    map: configureTexture(mapCanvas, 2, 1, true),
    normalMap: configureTexture(normalCanvas, 2, 1, false),
    roughnessMap: configureTexture(roughCanvas, 2, 1, false),
  };
}

let cachedLibrary: PbrTextureLibrary | null = null;

export function getPbrTextures(): PbrTextureLibrary {
  if (cachedLibrary) return cachedLibrary;
  cachedLibrary = {
    terrain: generateTerrainPbr(),
    corrugatedIron: generateCorrugatedIronPbr(),
    timber: generateTimberPbr(),
    rock: generateRockPbr(),
    waterNormal: generateWaterNormal(),
    tireRubber: generateTireRubberPbr(),
    steel: generateSteelPbr(),
    plasterWall: generatePlasterWallPbr(),
  };
  return cachedLibrary;
}
