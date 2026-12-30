import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export interface PostProcessPipeline {
  render: () => void;
  setSize: (width: number, height: number) => void;
  setAoEnabled: (enabled: boolean) => void;
}

/**
 * Post-processing pipeline:
 * 1. RenderPass (linear HDR scene render)
 * 2. GTAOPass (Ground Truth Ambient Occlusion for crisp crevice, wheel, tree-trunk & building AO)
 * 3. UnrealBloomPass (subtle golden-hour bloom on sun glints, headlights & cabin windows)
 * 4. OutputPass (ACES filmic tone mapping + sRGB conversion)
 */
export function createPostProcess(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  excludeFromAo: THREE.Object3D[] = []
): PostProcessPipeline {
  const w = window.innerWidth;
  const h = window.innerHeight;

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const gtaoPass = new GTAOPass(scene, camera, w, h);
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  gtaoPass.blendIntensity = 0.72;
  gtaoPass.updateGtaoMaterial({
    radius: 1.4,
    distanceExponent: 1.65,
    thickness: 1.15,
    distanceFallOff: 0.9,
    scale: 1.0,
    samples: 12,
    screenSpaceRadius: false,
  });
  gtaoPass.updatePdMaterial({
    lumaPhi: 10,
    depthPhi: 2,
    normalPhi: 3,
    radius: 3.5,
    radiusExponent: 2,
    rings: 2,
    samples: 12,
  });
  composer.addPass(gtaoPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(w, h),
    0.14, // Subtle sunlit bloom strength (keeps shadows sharp!)
    0.42,
    0.94
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // Temporarily hide skyDome during GTAO normal/depth override so horizon ridges stay crisp
  const origGtaoRender = gtaoPass.render.bind(gtaoPass);
  gtaoPass.render = (r, writeBuf, readBuf, deltaTime, maskActive) => {
    const prevVis = excludeFromAo.map((obj) => obj.visible);
    for (let i = 0; i < excludeFromAo.length; i++) {
      excludeFromAo[i].visible = false;
    }
    origGtaoRender(r, writeBuf, readBuf, deltaTime, maskActive);
    for (let i = 0; i < excludeFromAo.length; i++) {
      excludeFromAo[i].visible = prevVis[i];
    }
  };

  return {
    render: () => composer.render(),
    setSize: (width: number, height: number) => {
      composer.setSize(width, height);
      gtaoPass.setSize(width, height);
      bloomPass.resolution.set(width, height);
    },
    setAoEnabled: (enabled: boolean) => {
      gtaoPass.enabled = enabled;
    },
  };
}
