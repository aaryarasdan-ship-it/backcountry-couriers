import * as THREE from 'three';
import { ClientLocation } from '../types';
import {
  CLAY_ZONES,
  CLIENT_LOCATIONS,
  getBakedPaths,
  getBakedStreams,
  HQ_CENTER,
  MUD_HOLLOWS,
  PEAT_BOGS,
  SAND_BANKS,
  SCREE_ZONES,
  TerrainZoneDef,
  WORLD_HALF,
  WORLD_SIZE,
} from '../world/mapData';
import { TerrainSystem } from '../world/terrain';

/**
 * Topographic backcountry minimap & full-screen trail map for the 1800m × 1800m world.
 * Pre-renders hill-shaded elevation terrain, all 4 streams/rivers, all 15 roads & mountain
 * switchbacks, and biome pockets into an offscreen cache ONCE so per-frame updates stay ultra-fast.
 */
export class Minimap {
  private readonly miniCanvas: HTMLCanvasElement;
  private readonly miniCtx: CanvasRenderingContext2D;
  private readonly miniSize = 180;

  private readonly fullCanvas: HTMLCanvasElement;
  private readonly fullCtx: CanvasRenderingContext2D;
  private readonly fullSize = 620;

  private readonly topoCache: HTMLCanvasElement;

  constructor(
    miniCanvas: HTMLCanvasElement,
    fullCanvas: HTMLCanvasElement,
    terrain: TerrainSystem
  ) {
    this.miniCanvas = miniCanvas;
    this.miniCanvas.width = this.miniSize;
    this.miniCanvas.height = this.miniSize;
    this.miniCtx = miniCanvas.getContext('2d')!;

    this.fullCanvas = fullCanvas;
    this.fullCanvas.width = this.fullSize;
    this.fullCanvas.height = this.fullSize;
    this.fullCtx = fullCanvas.getContext('2d')!;

    // Bake high-resolution static topographic base map once at startup
    this.topoCache = document.createElement('canvas');
    this.topoCache.width = 512;
    this.topoCache.height = 512;
    this.bakeTopoCache(terrain);
  }

  private toX(worldX: number, size: number): number {
    return ((worldX + WORLD_HALF) / WORLD_SIZE) * size;
  }

  private toY(worldZ: number, size: number): number {
    return ((worldZ + WORLD_HALF) / WORLD_SIZE) * size;
  }

  private bakeTopoCache(terrain: TerrainSystem): void {
    const size = this.topoCache.width;
    const ctx = this.topoCache.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const data = img.data;

    // Hillshade illumination from SW low sun
    const lx = 0.65;
    const ly = 0.42;
    const lz = 0.62;

    for (let py = 0; py < size; py++) {
      const wz = (py / size) * WORLD_SIZE - WORLD_HALF;
      for (let px = 0; px < size; px++) {
        const wx = (px / size) * WORLD_SIZE - WORLD_HALF;
        const s = terrain.sample(wx, wz);

        const h = s.height;
        // Base NZ topographic palette: forest green lowlands -> tussock ochre -> slate rock -> alpine snow
        let r = 42;
        let g = 64;
        let b = 45;

        if (h > 64) {
          r = 216;
          g = 224;
          b = 230;
        } else if (h > 46) {
          const t = (h - 46) / 18;
          r = 104 + t * 52;
          g = 104 + t * 44;
          b = 98 + t * 46;
        } else if (h > 22) {
          const t = (h - 22) / 24;
          r = 66 + t * 48;
          g = 86 + t * 18;
          b = 54 + t * 32;
        } else {
          const t = Math.max(0, Math.min(1, h / 22));
          r = 38 + t * 28;
          g = 58 + t * 28;
          b = 42 + t * 12;
        }

        // Exposed rock slopes tint slightly cooler grey
        if (s.normal.y < 0.78) {
          r = r * 0.55 + 95 * 0.45;
          g = g * 0.55 + 97 * 0.45;
          b = b * 0.55 + 96 * 0.45;
        }

        // Subtle contour rings every 10m for authentic backcountry topo feel
        const contourMod = Math.abs((h % 10) - 5);
        const contourShade = contourMod > 4.6 ? 0.86 : 1.0;

        // Golden-hour hill shading
        const ndl = Math.max(0, s.normal.x * lx + s.normal.y * ly + s.normal.z * lz);
        const shade = (0.58 + ndl * 0.62) * contourShade;

        const idx = (py * size + px) * 4;
        data[idx] = Math.min(255, Math.max(0, Math.round(r * shade)));
        data[idx + 1] = Math.min(255, Math.max(0, Math.round(g * shade)));
        data[idx + 2] = Math.min(255, Math.max(0, Math.round(b * shade)));
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);

    // Draw compact biome pockets onto the cached map
    this.drawZones(ctx, size, SCREE_ZONES, 'rgba(155, 160, 166, 0.42)');
    this.drawZones(ctx, size, CLAY_ZONES, 'rgba(176, 112, 62, 0.48)');
    this.drawZones(ctx, size, MUD_HOLLOWS, 'rgba(92, 64, 42, 0.65)');
    this.drawZones(ctx, size, PEAT_BOGS, 'rgba(34, 24, 18, 0.86)');
    this.drawZones(ctx, size, SAND_BANKS, 'rgba(208, 186, 136, 0.58)');

    // Draw all 4 flowing rivers & mountain streams from exact splines
    const streams = getBakedStreams();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const st of streams) {
      if (st.samples.length < 2) continue;
      ctx.beginPath();
      st.samples.forEach((pt, idx) => {
        const mx = this.toX(pt.x, size);
        const my = this.toY(pt.z, size);
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.strokeStyle = '#3b95ad';
      ctx.lineWidth = Math.max(1.8, (st.def.halfWidth * 2 / WORLD_SIZE) * size * 1.15);
      ctx.stroke();
    }

    // Draw all 15 roads & horizontal mountain switchback splines
    const paths = getBakedPaths();
    for (const bp of paths) {
      const def = bp.def;
      ctx.beginPath();
      bp.samples.forEach((pt, idx) => {
        const mx = this.toX(pt.x, size);
        const my = this.toY(pt.z, size);
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      if (def.surface === 'tarmac') {
        ctx.strokeStyle = '#d8d4ca';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([]);
      } else if (def.surface === 'gravel') {
        ctx.strokeStyle = '#cbb996';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([]);
      } else if (def.surface === 'clay') {
        ctx.strokeStyle = '#d4844a';
        ctx.lineWidth = 1.9;
        ctx.setLineDash([4, 3]);
      } else if (def.surface === 'sand') {
        ctx.strokeStyle = '#e5cf9a';
        ctx.lineWidth = 1.9;
        ctx.setLineDash([4, 3]);
      } else if (def.surface === 'scree') {
        ctx.strokeStyle = '#c4cbd1';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([3, 3]);
      } else {
        ctx.strokeStyle = '#b49266';
        ctx.lineWidth = 1.85;
        ctx.setLineDash([4, 2.5]);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Crisp outer map border
    ctx.strokeStyle = 'rgba(220, 210, 185, 0.25)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);
  }

  private drawZones(
    ctx: CanvasRenderingContext2D,
    size: number,
    zones: TerrainZoneDef[],
    fill: string
  ): void {
    ctx.fillStyle = fill;
    for (const z of zones) {
      ctx.beginPath();
      ctx.ellipse(
        this.toX(z.x, size),
        this.toY(z.z, size),
        (z.rx / WORLD_SIZE) * size,
        (z.rz / WORLD_SIZE) * size,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  private drawDynamicOverlay(
    ctx: CanvasRenderingContext2D,
    size: number,
    vehiclePos: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    activeClient: ClientLocation | null,
    timeSec: number,
    showLabels: boolean
  ): void {
    ctx.drawImage(this.topoCache, 0, 0, size, size);

    // Guide line from vehicle to active delivery dropoff
    const vx = this.toX(vehiclePos.x, size);
    const vy = this.toY(vehiclePos.z, size);
    if (activeClient) {
      const dx = this.toX(activeClient.dropoffPos.x, size);
      const dy = this.toY(activeClient.dropoffPos.z, size);
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.lineTo(dx, dy);
      ctx.strokeStyle = 'rgba(88, 230, 154, 0.72)';
      ctx.lineWidth = showLabels ? 2.4 : 1.5;
      ctx.setLineDash(showLabels ? [7, 5] : [4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // HQ Garage & Depot Marker
    const hqx = this.toX(HQ_CENTER.x, size);
    const hqy = this.toY(HQ_CENTER.z, size);
    const hqHalf = showLabels ? 6.5 : 4.2;
    ctx.fillStyle = '#f0a73c';
    ctx.fillRect(hqx - hqHalf, hqy - hqHalf, hqHalf * 2, hqHalf * 2);
    ctx.strokeStyle = '#121614';
    ctx.lineWidth = showLabels ? 2 : 1.2;
    ctx.strokeRect(hqx - hqHalf, hqy - hqHalf, hqHalf * 2, hqHalf * 2);

    if (showLabels) {
      ctx.fillStyle = '#ffe29c';
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('HQ DEPOT', hqx, hqy - 10);
    }

    // All 16 delivery locations colored by terrain difficulty
    const diffColors: Record<ClientLocation['difficulty'], string> = {
      road: '#dce6ee',
      dirt: '#f0cf90',
      mud: '#e88b54',
      extreme: '#f06256',
    };

    for (const client of CLIENT_LOCATIONS) {
      const cx = this.toX(client.position.x, size);
      const cy = this.toY(client.position.z, size);
      const isTarget = activeClient?.id === client.id;

      ctx.beginPath();
      ctx.arc(cx, cy, isTarget ? (showLabels ? 6.5 : 4.2) : showLabels ? 4.2 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = isTarget ? '#58e69a' : diffColors[client.difficulty];
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 20, 18, 0.85)';
      ctx.lineWidth = showLabels ? 1.5 : 0.8;
      ctx.stroke();

      if (isTarget) {
        const pulseR = (showLabels ? 10 : 6.2) + Math.sin(timeSec * 5) * (showLabels ? 4 : 2.3);
        ctx.beginPath();
        ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(88, 230, 154, 0.9)';
        ctx.lineWidth = showLabels ? 2.4 : 1.7;
        ctx.stroke();
      }

      if (showLabels) {
        ctx.font = isTarget
          ? 'bold 10.5px -apple-system, BlinkMacSystemFont, sans-serif'
          : '600 9.5px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(10, 14, 12, 0.85)';
        ctx.fillText(client.name, cx + 1, cy - 8);
        ctx.fillStyle = isTarget ? '#8af7bd' : '#f0ece1';
        ctx.fillText(client.name, cx, cy - 9);
      }
    }

    // Subtle peak elevation labels on Full Map view
    if (showLabels) {
      ctx.font = 'italic 700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(235, 240, 245, 0.82)';
      ctx.fillText('MT. KAURI (82m)', this.toX(-465, size), this.toY(-655, size));
      ctx.fillText('TUSSOCK RANGE (96m)', this.toX(420, size), this.toY(-645, size));
      ctx.fillText('BEECH RIDGE (44m)', this.toX(-160, size), this.toY(625, size));
    }

    // Player Heading Arrow
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(vehicleQuat);
    const angle = Math.atan2(fwd.z, fwd.x);
    const scale = showLabels ? 1.45 : 1.0;
    ctx.save();
    ctx.translate(vx, vy);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.moveTo(6.8, 0);
    ctx.lineTo(-4.6, -4.1);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.6, 4.1);
    ctx.closePath();
    ctx.fillStyle = '#ff5c38';
    ctx.fill();
    ctx.strokeStyle = '#fff9f0';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Compass North indicator
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(244, 240, 226, 0.88)';
    ctx.font = showLabels
      ? 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace'
      : 'bold 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('N', size * 0.5, showLabels ? 18 : 11);

    if (!showLabels) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(244, 240, 226, 0.65)';
      ctx.font = '600 8px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText('TAB MAP', size - 5, size - 5);
    }
  }

  public render(
    vehiclePos: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    activeClient: ClientLocation | null,
    timeSec: number
  ): void {
    this.drawDynamicOverlay(
      this.miniCtx,
      this.miniSize,
      vehiclePos,
      vehicleQuat,
      activeClient,
      timeSec,
      false
    );
  }

  public renderFullMap(
    vehiclePos: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    activeClient: ClientLocation | null,
    timeSec: number
  ): void {
    this.drawDynamicOverlay(
      this.fullCtx,
      this.fullSize,
      vehiclePos,
      vehicleQuat,
      activeClient,
      timeSec,
      true
    );
  }
}
