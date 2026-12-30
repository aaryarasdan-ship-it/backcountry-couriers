import * as THREE from 'three';
import { getBakedStreams } from './mapData';
import { getPbrTextures } from '../visual/pbrTextures';

export interface StreamWaterRig {
  group: THREE.Group;
  update: (timeSec: number) => void;
}

/**
 * Replaces the old flat global lake plane with true downhill-flowing river & alpine stream ribbons
 * sculpted into the carved terrain channels, with scrolling PBR ripples & sky IBL reflections!
 */
export function buildStreamWaterRibbons(): StreamWaterRig {
  const group = new THREE.Group();
  const pbr = getPbrTextures();
  const streamTex = pbr.waterNormal.clone();
  streamTex.needsUpdate = true;
  streamTex.wrapS = THREE.RepeatWrapping;
  streamTex.wrapT = THREE.RepeatWrapping;

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x3b96a8,
    roughness: 0.10,
    metalness: 0.08,
    clearcoat: 0.92,
    clearcoatRoughness: 0.06,
    reflectivity: 0.95,
    normalMap: streamTex,
    normalScale: new THREE.Vector2(0.45, 0.45),
    transparent: true,
    opacity: 0.80,
    side: THREE.DoubleSide,
  });

  const streams = getBakedStreams();

  for (const st of streams) {
    const arr = st.samples;
    if (arr.length < 2) continue;

    // Extend ribbon slightly past channel edge so water tucks seamlessly into the banks
    const hw = st.def.halfWidth * 1.18;
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      const lx = s.x - s.nx * hw;
      const lz = s.z - s.nz * hw;
      const rx = s.x + s.nx * hw;
      const rz = s.z + s.nz * hw;

      verts.push(lx, s.waterY, lz);
      verts.push(rx, s.waterY, rz);

      const vCoord = s.distAlong / 24;
      uvs.push(0, vCoord);
      uvs.push(1.2, vCoord);

      if (i < arr.length - 1) {
        const base = i * 2;
        indices.push(base, base + 2, base + 1);
        indices.push(base + 1, base + 2, base + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return {
    group,
    update: (timeSec: number) => {
      // Flow ripples smoothly downstream along ribbon V coordinate
      streamTex.offset.y = -(timeSec * 0.22) % 1;
      streamTex.offset.x = Math.sin(timeSec * 0.35) * 0.08;
    },
  };
}
