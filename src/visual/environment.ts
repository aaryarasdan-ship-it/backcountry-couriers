import * as THREE from 'three';

/**
 * Shared low-angle New Zealand golden-hour sun vector (from the west-southwest, ~18° elevation)
 * so the sky dome sun disc, IBL reflections, and directional shadows align perfectly.
 */
export const GOLDEN_HOUR_SUN_OFFSET = new THREE.Vector3(105, 36, 58);

/**
 * Generates a rich golden-hour New Zealand alpine sky dome shader with soft sunlit cloud wisps
 * and bakes it into a PMREM environment map for realistic PBR reflections (IBL) on flowing streams,
 * wet mud, peat bogs, vehicle clearcoat paint, glass, and corrugated roofs.
 */
export function buildSkyAndPbrEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene
): THREE.Mesh {
  const sunDir = GOLDEN_HOUR_SUN_OFFSET.clone().normalize();

  const skyGeo = new THREE.SphereGeometry(1600, 36, 22);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: sunDir },
      uZenithColor: { value: new THREE.Color(0x285085) },
      uMidSkyColor: { value: new THREE.Color(0x789cc2) },
      uHorizonColor: { value: new THREE.Color(0xefc090) },
      uSunsetBand: { value: new THREE.Color(0xf49d5a) },
      uGroundColor: { value: new THREE.Color(0x473c2e) },
      uSunColor: { value: new THREE.Color(0xffe1a6) },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunsetBand;
      uniform vec3 uGroundColor;
      uniform vec3 uSunColor;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);

        vec3 col;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.24, h);
          float t2 = smoothstep(0.18, 0.85, h);
          vec3 warmHorizon = mix(uHorizonColor, uSunsetBand, 0.25 + 0.55 * pow(sunDot, 2.0));
          col = mix(warmHorizon, uMidSkyColor, t1);
          col = mix(col, uZenithColor, t2);

          // Soft backlit golden-hour high cloud bands (procedural, zero cost)
          if (h > 0.05) {
            vec2 uv = dir.xz / (h + 0.22) * 1.45;
            float c1 = noise(uv * 1.8 + vec2(2.4, -1.1));
            float c2 = noise(uv * 3.9 - vec2(0.8, 3.2));
            float wisps = smoothstep(0.56, 0.84, c1 * 0.65 + c2 * 0.35);
            float bandMask = smoothstep(0.05, 0.24, h) * (1.0 - smoothstep(0.55, 0.92, h));
            vec3 cloudCol = mix(vec3(0.95, 0.88, 0.80), uSunsetBand * 1.15, pow(sunDot, 1.6) * 0.68 + 0.2);
            col = mix(col, cloudCol, wisps * bandMask * 0.42);
          }
        } else {
          float tg = smoothstep(0.0, -0.35, h);
          col = mix(uHorizonColor * 0.82, uGroundColor, tg);
        }

        // Rich golden atmospheric Mie scatter & crisp low afternoon sun disc
        col += uSunsetBand * pow(sunDot, 4.5) * 0.28 * smoothstep(-0.08, 0.25, h);
        col += uSunColor * pow(sunDot, 22.0) * 0.42;
        col += vec3(1.0, 0.94, 0.80) * pow(sunDot, 280.0) * 1.18;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Bake golden-hour sky dome into PMREM environment map for true Image-Based Lighting (IBL)
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 14), skyMat);
  envScene.add(envSky);

  const envRT = pmrem.fromScene(envScene, 0.035);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.74;

  pmrem.dispose();
  envSky.geometry.dispose();

  return skyDome;
}
