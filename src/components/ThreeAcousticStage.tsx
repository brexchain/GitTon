import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Camera, ChevronDown, ChevronUp, Palette } from 'lucide-react';
import { COURSE_ACCENTS, GuitarStringSpec, InstrumentMode } from '../music/guitarTheory';
import { AveragerPhase } from '../audio/pitchDetector';

export interface ThreeStageProps {
  theme: 'dark' | 'light';
  instrument: InstrumentMode;
  strings: GuitarStringSpec[];
  activeStringId: string | null;
  guidedStringId: string | null;
  averagedCents: number;
  phase: AveragerPhase;
  rms: number;
  tunedIds: Set<string>;
  onSelectString: (str: GuitarStringSpec) => void;
}

type CameraPresetId = 'stage' | 'strings' | 'strobe';
type GuitarFinishId = 'sunburst' | 'lagoon' | 'coral';

const CAMERA_PRESETS: Record<CameraPresetId, { pos: [number, number, number]; target: [number, number, number]; label: string }> = {
  stage: { pos: [0, 4.35, 5.25], target: [0, 0.15, 0], label: 'Stage' },
  strings: { pos: [-2.65, 2.15, 3.45], target: [0, 0.38, -0.35], label: 'Strings' },
  strobe: { pos: [0, 6.65, 0.85], target: [0, 0.15, 0], label: 'Top' },
};

const GUITAR_FINISHES: Record<
  GuitarFinishId,
  { label: string; center: string; mid: string; rim: string; swatch: string; accent: string }
> = {
  sunburst: {
    label: 'Sunburst',
    center: '#fbbf24',
    mid: '#ea580c',
    rim: '#58111a',
    swatch: '#f59e0b',
    accent: '#fb923c',
  },
  lagoon: {
    label: 'Lagoon',
    center: '#2dd4bf',
    mid: '#0284c7',
    rim: '#172554',
    swatch: '#06b6d4',
    accent: '#38bdf8',
  },
  coral: {
    label: 'Coral',
    center: '#fda4af',
    mid: '#e11d48',
    rim: '#4c0519',
    swatch: '#f43f5e',
    accent: '#fb7185',
  },
};

// Pre-allocated math helpers (zero GC inside render loop)
const _tmpColor = new THREE.Color();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _dummy = new THREE.Object3D();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createSunburstWoodTexture(
  finish: GuitarFinishId,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const palette = GUITAR_FINISHES[finish];

  // Radial sunburst lacquer gradient centered over the acoustic soundboard
  const grad = ctx.createRadialGradient(256, 265, 36, 256, 265, 295);
  grad.addColorStop(0, palette.center);
  grad.addColorStop(0.55, palette.mid);
  grad.addColorStop(1, palette.rim);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Bookmatched flame-maple curly grain & Sitka spruce longitudinal fibers
  for (let x = 0; x < 512; x += 2) {
    const distFromCenter = Math.abs(x - 256);
    const grain = Math.sin(distFromCenter * 0.28) * 0.5 + Math.sin(distFromCenter * 0.78) * 0.5;
    const alpha = 0.05 + Math.abs(grain) * 0.08;
    ctx.fillStyle = grain > 0 ? `rgba(18, 8, 6, ${alpha})` : `rgba(255, 240, 210, ${alpha * 0.65})`;
    ctx.fillRect(x, 0, 1.5, 512);
  }

  // Subtle horizontal flame curl bands
  for (let y = 0; y < 512; y += 4) {
    const curl = Math.sin(y * 0.14) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(255, 232, 195, ${0.045 * curl})`;
    ctx.fillRect(0, y, 512, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createWoodNormalMap(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const curl = Math.cos(y * 0.22) * 14;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const grainX = Math.cos(x * 0.55) * 20;
      data[idx] = Math.max(0, Math.min(255, Math.round(128 + grainX)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + curl)));
      data[idx + 2] = 248;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createEbonyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b1719';
  ctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 3) {
    const v = Math.sin(x * 0.37) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(74, 58, 54, ${0.14 * v})`;
    ctx.fillRect(x, 0, 2, 256);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 22, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const ThreeAcousticStage: React.FC<ThreeStageProps> = ({
  theme,
  instrument,
  strings,
  activeStringId,
  guidedStringId,
  averagedCents,
  phase,
  rms,
  tunedIds,
  onSelectString,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<CameraPresetId>('stage');
  const [finish, setFinish] = useState<GuitarFinishId>('sunburst');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const stateRef = useRef({
    theme,
    finish,
    instrument,
    strings,
    activeStringId,
    guidedStringId,
    averagedCents,
    phase,
    rms,
    tunedIds,
    onSelectString,
  });
  stateRef.current = {
    theme,
    finish,
    instrument,
    strings,
    activeStringId,
    guidedStringId,
    averagedCents,
    phase,
    rms,
    tunedIds,
    onSelectString,
  };

  const presetRef = useRef<{ id: CameraPresetId; animating: boolean }>({
    id: 'stage',
    animating: false,
  });

  const handlePresetChange = (next: CameraPresetId) => {
    setPreset(next);
    presetRef.current = { id: next, animating: true };
  };

  const rebuildStringsRef = useRef<((strs: GuitarStringSpec[]) => void) | null>(null);
  const updateFinishRef = useRef<((f: GuitarFinishId) => void) | null>(null);

  useEffect(() => {
    if (rebuildStringsRef.current) {
      rebuildStringsRef.current(strings);
    }
  }, [strings, instrument]);

  useEffect(() => {
    if (updateFinishRef.current) {
      updateFinishRef.current(finish);
    }
  }, [finish]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const scene = new THREE.Scene();
    const initialBg = stateRef.current.theme === 'dark' ? '#131722' : '#E9EFF7';
    scene.background = new THREE.Color(initialBg);
    scene.fog = new THREE.FogExp2(initialBg, 0.038);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    camera.position.set(...CAMERA_PRESETS.stage.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    // Studio Environment Reflection (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // 3-Point Warm/Cool Studio Lighting + RectAreaLight Softboxes (GPU only)
    const hemi = new THREE.HemisphereLight('#a5c8f0', '#2b1b12', 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff5e4', 2.15);
    keyLight.position.set(4.5, 7.5, 4.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 20;
      keyLight.shadow.camera.left = -5;
      keyLight.shadow.camera.right = 5;
      keyLight.shadow.camera.top = 5;
      keyLight.shadow.camera.bottom = -5;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 1.05);
    rimLight.position.set(-4.5, 3.2, -4.5);
    scene.add(rimLight);

    const rectLights: THREE.RectAreaLight[] = [];
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const warmSoftbox = new THREE.RectAreaLight('#fff1d6', 3.4, 5.2, 2.2);
      warmSoftbox.position.set(2.8, 4.6, 2.2);
      warmSoftbox.lookAt(0, 0.3, 0);
      scene.add(warmSoftbox);
      rectLights.push(warmSoftbox);

      const coolSoftbox = new THREE.RectAreaLight('#bae6fd', 2.4, 4.4, 1.8);
      coolSoftbox.position.set(-3.2, 4.1, -1.8);
      coolSoftbox.lookAt(0, 0.3, 0);
      scene.add(coolSoftbox);
      rectLights.push(coolSoftbox);
    }

    // GPU-only Post-Processing Bloom Pipeline (skipped on software WebGL)
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.34, // subtle refined glow
        0.48,
        0.84,
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.5;
    controls.maxDistance = 10.5;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.target.set(...CAMERA_PRESETS.stage.target);
    controls.addEventListener('start', () => {
      presetRef.current.animating = false;
    });

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    let bodyTex = createSunburstWoodTexture(stateRef.current.finish, maxAniso);
    const woodNormalTex = createWoodNormalMap();
    const ebonyTex = createEbonyTexture(maxAniso);
    const contactShadowTex = createContactShadowTexture();

    // Ground Contact Shadow
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(9.5, 9.5),
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.48,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.02;
    scene.add(shadowPlane);

    // --- Composite Colorful Acoustic Guitar Soundboard Group (10+ parts) ---
    const guitarGroup = new THREE.Group();
    scene.add(guitarGroup);

    // 1. Acoustic Soundboard Top with Flame Sunburst + Normal Map + High-Gloss Clearcoat
    const deckShape = new THREE.Shape();
    deckShape.moveTo(-2.6, -2.1);
    deckShape.quadraticCurveTo(-2.85, 0, -2.35, 2.2);
    deckShape.quadraticCurveTo(0, 2.58, 2.35, 2.2);
    deckShape.quadraticCurveTo(2.85, 0, 2.6, -2.1);
    deckShape.quadraticCurveTo(0, -2.48, -2.6, -2.1);

    const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
      depth: 0.25,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.045,
      bevelSegments: 4,
    });
    // Normalize Planar UVs onto 0..1 across the soundboard so radial sunburst centers accurately
    deckGeo.computeBoundingBox();
    const posArr = deckGeo.attributes.position;
    const uvArr = deckGeo.attributes.uv;
    for (let i = 0; i < posArr.count; i++) {
      const x = posArr.getX(i);
      const y = posArr.getY(i);
      uvArr.setXY(i, (x + 2.85) / 5.7, (y + 2.55) / 5.15);
    }
    uvArr.needsUpdate = true;
    deckGeo.rotateX(Math.PI / 2);

    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: bodyTex,
      normalMap: woodNormalTex,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      reflectivity: 0.92,
      sheen: 0.25,
      sheenColor: new THREE.Color('#fde68a'),
    });

    const deckMesh = new THREE.Mesh(deckGeo, bodyMat);
    deckMesh.position.y = 0.24;
    deckMesh.receiveShadow = true;
    deckMesh.castShadow = true;
    guitarGroup.add(deckMesh);

    updateFinishRef.current = (nextFinish: GuitarFinishId) => {
      const nextTex = createSunburstWoodTexture(nextFinish, maxAniso);
      bodyMat.map = nextTex;
      bodyMat.needsUpdate = true;
      bodyTex.dispose();
      bodyTex = nextTex;
    };

    // 2. Cream Luthier Body Binding Trim (thin rim accent)
    const bindingGeo = new THREE.ExtrudeGeometry(deckShape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.065,
      bevelSegments: 2,
    });
    bindingGeo.rotateX(Math.PI / 2);
    const bindingMesh = new THREE.Mesh(
      bindingGeo,
      new THREE.MeshPhysicalMaterial({
        color: '#fef3c7',
        roughness: 0.24,
        metalness: 0.02,
        clearcoat: 0.8,
      }),
    );
    bindingMesh.position.y = 0.035;
    guitarGroup.add(bindingMesh);

    // 3. Acoustic Soundhole Chamber + Mahogany Interior & X-Bracing
    const holeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 0.1, 48),
      new THREE.MeshStandardMaterial({
        color: '#0e0706',
        roughness: 0.92,
        metalness: 0.0,
      }),
    );
    holeMesh.position.set(0, 0.25, 0.12);
    guitarGroup.add(holeMesh);

    // 4. Iridescent Abalone Mother-of-Pearl Soundhole Rosette
    const abaloneMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      roughness: 0.14,
      metalness: 0.45,
      iridescence: 1.0,
      iridescenceIOR: 1.45,
      iridescenceThicknessRange: [180, 540],
      clearcoat: 1.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const rosetteOuter = new THREE.Mesh(new THREE.RingGeometry(0.985, 1.14, 64), abaloneMat);
    rosetteOuter.rotation.x = -Math.PI / 2;
    rosetteOuter.position.set(0, 0.295, 0.12);
    guitarGroup.add(rosetteOuter);

    const rosetteTrim = new THREE.Mesh(
      new THREE.RingGeometry(0.945, 0.98, 64),
      new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        roughness: 0.28,
        metalness: 0.35,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    rosetteTrim.rotation.x = -Math.PI / 2;
    rosetteTrim.position.set(0, 0.296, 0.12);
    guitarGroup.add(rosetteTrim);

    // 5. Custom GLSL Acoustic Standing-Wave Disc inside Soundhole (Fresnel + Harmonics)
    const waveShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0.12 },
        uColor: { value: new THREE.Color('#f59e0b') },
      },
      vertexShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uEnergy;
        void main() {
          vUv = uv;
          vec3 pos = position;
          float d = length(uv - 0.5) * 2.0;
          pos.z += sin(d * 18.0 - uTime * 9.0) * 0.03 * uEnergy * (1.0 - d);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uEnergy;
        uniform vec3 uColor;
        void main() {
          vec2 centered = (vUv - 0.5) * 2.0;
          float r = length(centered);
          if (r > 1.0) discard;
          float angle = atan(centered.y, centered.x);
          float ripple = sin(r * 22.0 - uTime * 7.5 + sin(angle * 4.0) * 0.45) * 0.5 + 0.5;
          float ringMask = smoothstep(0.98, 0.55, r) * pow(ripple, 2.2);
          float coreGlow = exp(-r * 2.6) * (0.35 + uEnergy * 0.85);
          float alpha = clamp((ringMask * (0.28 + uEnergy * 0.72) + coreGlow * 0.55), 0.0, 0.92);
          vec3 col = mix(uColor, vec3(1.0, 0.97, 0.9), coreGlow * 0.45);
          gl_FragColor = vec4(col * (1.0 + uEnergy * 0.9), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const waveDisc = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), waveShaderMat);
    waveDisc.rotation.x = -Math.PI / 2;
    waveDisc.position.set(0, 0.292, 0.12);
    guitarGroup.add(waveDisc);

    // 6. Ebony Fretboard + Nickel-Silver Frets + Pearloid Dot Inlays
    const ebonyMat = new THREE.MeshPhysicalMaterial({
      map: ebonyTex,
      roughness: 0.42,
      metalness: 0.06,
      clearcoat: 0.35,
    });
    const fretboard = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.11, 2.3), ebonyMat);
    fretboard.position.set(0, 0.335, -1.92);
    fretboard.castShadow = true;
    fretboard.receiveShadow = true;
    guitarGroup.add(fretboard);

    const fretGeo = new THREE.CylinderGeometry(0.015, 0.015, 1.46, 10);
    fretGeo.rotateZ(Math.PI / 2);
    const fretMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.18,
      metalness: 0.94,
    });
    const fretCount = 9;
    const fretInstanced = new THREE.InstancedMesh(fretGeo, fretMat, fretCount);
    for (let i = 0; i < fretCount; i++) {
      _dummy.position.set(0, 0.395, -2.95 + i * 0.24);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      fretInstanced.setMatrixAt(i, _dummy.matrix);
    }
    fretInstanced.instanceMatrix.needsUpdate = true;
    fretInstanced.computeBoundingSphere();
    guitarGroup.add(fretInstanced);

    // Pearloid fret inlay dots
    const inlayGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.012, 16);
    const inlayPositions = [-2.83, -2.35, -1.87, -1.39];
    const inlayInstanced = new THREE.InstancedMesh(inlayGeo, abaloneMat, inlayPositions.length);
    inlayPositions.forEach((zPos, i) => {
      _dummy.position.set(0, 0.392, zPos);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      inlayInstanced.setMatrixAt(i, _dummy.matrix);
    });
    inlayInstanced.instanceMatrix.needsUpdate = true;
    inlayInstanced.computeBoundingSphere();
    guitarGroup.add(inlayInstanced);

    // 7. Sculpted Ebony Bridge & Compensated Bone Saddle
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.13, 0.44), ebonyMat);
    bridge.position.set(0, 0.345, 1.72);
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    guitarGroup.add(bridge);

    const saddle = new THREE.Mesh(
      new THREE.BoxGeometry(1.54, 0.095, 0.058),
      new THREE.MeshPhysicalMaterial({
        color: '#fefce8',
        roughness: 0.2,
        metalness: 0.02,
        clearcoat: 0.7,
      }),
    );
    saddle.position.set(0, 0.425, 1.63);
    saddle.rotation.y = -0.03;
    guitarGroup.add(saddle);

    // 8. 3D Floating Harmonic Strobe Ring
    const strobeGroup = new THREE.Group();
    strobeGroup.position.set(0, 0.34, 0.12);
    guitarGroup.add(strobeGroup);

    const strobeMarkerCount = 36;
    const strobeMarkerGeo = new THREE.BoxGeometry(0.055, 0.025, 0.16);
    const strobeMarkerMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#f59e0b',
      emissiveIntensity: 0.45,
      roughness: 0.2,
      metalness: 0.85,
    });
    const strobeInstanced = new THREE.InstancedMesh(strobeMarkerGeo, strobeMarkerMat, strobeMarkerCount);
    const strobeRadius = 1.28;
    for (let i = 0; i < strobeMarkerCount; i++) {
      const ang = (i / strobeMarkerCount) * Math.PI * 2;
      _dummy.position.set(Math.sin(ang) * strobeRadius, 0, Math.cos(ang) * strobeRadius);
      _dummy.rotation.set(0, ang, 0);
      _dummy.scale.set(1, 1, i % 3 === 0 ? 1.45 : 0.9);
      _dummy.updateMatrix();
      strobeInstanced.setMatrixAt(i, _dummy.matrix);
    }
    strobeInstanced.instanceMatrix.needsUpdate = true;
    strobeInstanced.computeBoundingSphere();
    strobeGroup.add(strobeInstanced);

    // 9. Dynamic 3D Guitar Strings (color-coded courses + luminous vibrations + bridge pins)
    const stringsGroup = new THREE.Group();
    guitarGroup.add(stringsGroup);

    const hitProxiesGroup = new THREE.Group();
    guitarGroup.add(hitProxiesGroup);

    interface StringMeshRecord {
      spec: GuitarStringSpec;
      baseX: number;
      line: THREE.Line;
      positions: Float32Array;
      mat: THREE.LineBasicMaterial;
      pin: THREE.Mesh;
      segments: number;
    }

    let stringRecords: StringMeshRecord[] = [];
    const pinGeo = new THREE.CylinderGeometry(0.034, 0.024, 0.075, 12);

    const rebuildStrings = (currentStrings: GuitarStringSpec[]) => {
      while (stringsGroup.children.length > 0) {
        const child = stringsGroup.children.pop()!;
        if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
        const m = (child as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else if (m) m.dispose();
      }
      while (hitProxiesGroup.children.length > 0) {
        const child = hitProxiesGroup.children.pop()!;
        if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
        const m = (child as THREE.Mesh).material;
        if (m && !Array.isArray(m)) m.dispose();
      }
      stringRecords = [];

      const spanWidth = 1.32;
      const startZ = -3.05;
      const endZ = 1.63;
      const stringY = 0.478;
      const segments = 44;

      for (const spec of currentStrings) {
        const courseIndex = 6 - spec.course;
        const courseCenterX = -spanWidth / 2 + (courseIndex / 5) * spanWidth;
        const is12 = currentStrings.length > 6;
        const pairOffset = is12 ? (spec.subIndex === 0 ? -0.028 : 0.028) : 0;
        const x = courseCenterX + pairOffset;

        const positions = new Float32Array((segments + 1) * 3);
        for (let i = 0; i <= segments; i++) {
          const t = i / segments;
          positions[i * 3] = x;
          positions[i * 3 + 1] = stringY;
          positions[i * 3 + 2] = startZ + t * (endZ - startZ);
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

        const accentHex = COURSE_ACCENTS[spec.course]?.hex ?? '#e2e8f0';
        const mat = new THREE.LineBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.92,
        });

        const line = new THREE.Line(geo, mat);
        stringsGroup.add(line);

        // Color-coded bridge pins matching string course colors
        const pinMat = new THREE.MeshPhysicalMaterial({
          color: accentHex,
          roughness: 0.18,
          metalness: 0.25,
          clearcoat: 1.0,
        });
        const pin = new THREE.Mesh(pinGeo, pinMat);
        pin.position.set(x, 0.42, 1.82 + (spec.subIndex === 0 ? -0.04 : 0.04));
        stringsGroup.add(pin);

        const proxyGeo = new THREE.BoxGeometry(is12 ? 0.055 : 0.14, 0.18, endZ - startZ);
        const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
        const proxy = new THREE.Mesh(proxyGeo, proxyMat);
        proxy.position.set(x, stringY, (startZ + endZ) * 0.5);
        proxy.layers.set(1);
        proxy.userData = { stringSpec: spec };
        hitProxiesGroup.add(proxy);

        stringRecords.push({
          spec,
          baseX: x,
          line,
          positions,
          mat,
          pin,
          segments,
        });
      }
    };

    rebuildStringsRef.current = rebuildStrings;
    rebuildStrings(stateRef.current.strings);

    // Raycasting on click/tap to select a string in 3D
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitProxiesGroup.children, false);
      if (hits.length > 0) {
        const spec = hits[0].object.userData.stringSpec as GuitarStringSpec | undefined;
        if (spec) {
          stateRef.current.onSelectString(spec);
        }
      }
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (composer) composer.setSize(w, h);
      if (bloomPass) bloomPass.resolution.set(w, h);
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(0.1, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const st = stateRef.current;

      _tmpColor.set(st.theme === 'dark' ? '#131722' : '#E9EFF7');
      (scene.background as THREE.Color).lerp(_tmpColor, 0.18);
      if (scene.fog) {
        (scene.fog as THREE.FogExp2).color.copy(scene.background as THREE.Color);
      }

      if (presetRef.current.animating) {
        const p = CAMERA_PRESETS[presetRef.current.id];
        _targetCamPos.set(...p.pos);
        _targetLookAt.set(...p.target);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 5.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 5.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 5.5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 5.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 5.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 5.5, delta);
        if (camera.position.distanceTo(_targetCamPos) < 0.03) {
          presetRef.current.animating = false;
        }
      }
      controls.update();

      // 1. Strobe Ring Rotation & Color Response
      const isSignalActive = st.phase !== 'idle';
      if (isSignalActive) {
        const angularVel = (st.averagedCents / 50) * 3.8;
        strobeGroup.rotation.y -= angularVel * delta;

        if (st.phase === 'locked' || Math.abs(st.averagedCents) <= 3.0) {
          _tmpColor.set('#10b981');
        } else if (st.averagedCents < 0) {
          _tmpColor.set('#38bdf8');
        } else {
          _tmpColor.set('#f43f5e');
        }
        strobeMarkerMat.color.lerp(_tmpColor, 0.22);
        strobeMarkerMat.emissive.lerp(_tmpColor, 0.22);
        strobeMarkerMat.emissiveIntensity = THREE.MathUtils.damp(strobeMarkerMat.emissiveIntensity, 1.5, 8, delta);
      } else {
        strobeGroup.rotation.y += 0.1 * delta;
        _tmpColor.set(GUITAR_FINISHES[st.finish].accent);
        strobeMarkerMat.color.lerp(_tmpColor, 0.1);
        strobeMarkerMat.emissive.lerp(_tmpColor, 0.1);
        strobeMarkerMat.emissiveIntensity = THREE.MathUtils.damp(strobeMarkerMat.emissiveIntensity, 0.55, 4, delta);
      }

      // 2. GLSL Soundhole Acoustic Shader Uniforms
      const energyBoost = Math.min(1.0, st.rms * 8.0);
      waveShaderMat.uniforms.uTime.value = elapsed;
      waveShaderMat.uniforms.uEnergy.value = THREE.MathUtils.damp(
        waveShaderMat.uniforms.uEnergy.value as number,
        0.14 + energyBoost * 0.86,
        10,
        delta,
      );
      (waveShaderMat.uniforms.uColor.value as THREE.Color).copy(strobeMarkerMat.color);

      // 3. Standing-Wave 3D String Oscillations + Color-Coded Courses
      for (const rec of stringRecords) {
        const isDetected = rec.spec.id === st.activeStringId;
        const isGuided = rec.spec.id === st.guidedStringId;
        const isTuned = st.tunedIds.has(rec.spec.id);

        let amp = 0;
        if (isDetected && st.rms > 0.004) {
          amp = Math.min(0.06, 0.015 + st.rms * 0.38);
        } else if (isGuided) {
          amp = 0.008;
        }

        const strPos = rec.line.geometry.attributes.position as THREE.BufferAttribute;
        const waveSpeed = 28 + (rec.spec.midi - 36) * 0.9;
        for (let i = 0; i <= rec.segments; i++) {
          const u = i / rec.segments;
          const envelope = Math.sin(u * Math.PI);
          const wave =
            amp > 0
              ? envelope *
                amp *
                (Math.sin(elapsed * waveSpeed) * 0.72 +
                  Math.sin(u * Math.PI * 2) * Math.cos(elapsed * waveSpeed * 1.9) * 0.28)
              : 0;
          strPos.setX(i, rec.baseX + wave);
          strPos.setY(i, 0.478 + Math.abs(wave) * 0.35);
        }
        strPos.needsUpdate = true;

        if (isDetected) {
          if (st.phase === 'locked' || Math.abs(st.averagedCents) <= 3.0) {
            _tmpColor.set('#34d399');
          } else if (st.averagedCents < 0) {
            _tmpColor.set('#38bdf8');
          } else {
            _tmpColor.set('#fb7185');
          }
          rec.mat.color.copy(_tmpColor);
          rec.mat.opacity = 1.0;
        } else if (isGuided) {
          rec.mat.color.set('#fbbf24');
          rec.mat.opacity = 1.0;
        } else if (isTuned) {
          rec.mat.color.set('#10b981');
          rec.mat.opacity = 0.95;
        } else {
          rec.mat.color.set(COURSE_ACCENTS[rec.spec.course]?.hex ?? '#e2e8f0');
          rec.mat.opacity = 0.85;
        }
      }

      if (composer && !isSoftwareGl) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      bodyTex.dispose();
      woodNormalTex.dispose();
      ebonyTex.dispose();
      contactShadowTex.dispose();
      envTex.dispose();
      rectLights.forEach((l) => l.dispose());
      if (composer) composer.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full min-h-0 rounded-2xl overflow-hidden border border-slate-200 bg-[#E9EFF7] dark:border-[#293246] dark:bg-[#131722] shadow-sm dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Top-Left Stage Label */}
      <div className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-2 text-[11px] sm:text-xs text-slate-700 bg-white/92 border border-slate-200 dark:text-slate-200 dark:bg-[#1B2130]/92 dark:border-white/10 rounded-xl px-2.5 py-1 shadow-xs">
        <span className="font-semibold text-amber-600 dark:text-amber-300">
          {instrument === '12-string' ? '12-String Soundboard' : '6-String Soundboard'}
        </span>
        <span aria-hidden="true" className="hidden sm:inline text-slate-300 dark:text-slate-600">·</span>
        <span className="hidden sm:inline text-slate-500 dark:text-slate-400">Tap any 3D string</span>
      </div>

      {/* Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#E9EFF7] dark:bg-[#131722] text-sm text-slate-600 dark:text-slate-300">
          Restoring 3D Acoustic Stage...
        </div>
      )}

      {/* Collapsible Bottom Camera & Guitar Finish Dock (No backdrop-filter over WebGL) */}
      <div
        className="absolute left-1/2 -translate-x-1/2 bottom-3 flex flex-col items-center transition-transform duration-200 max-w-[94%]"
        style={{ transform: dockCollapsed ? 'translate(-50%, calc(100% - 26px))' : 'translate(-50%, 0)' }}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-slate-700 bg-white border border-b-0 border-slate-200 dark:text-slate-200 dark:bg-[#1B2130] dark:border-white/10 rounded-t-xl hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{dockCollapsed ? 'Stage Controls' : 'Hide'}</span>
        </button>

        <div className="flex items-center gap-2 px-2.5 py-1.5 bg-white/95 border border-slate-200 dark:bg-[#1B2130]/95 dark:border-white/10 rounded-2xl shadow-lg">
          {/* Camera View Switcher */}
          <div className="flex items-center gap-1">
            <Camera className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 mr-0.5 shrink-0" />
            {(['stage', 'strings', 'strobe'] as CameraPresetId[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => handlePresetChange(id)}
                className={`px-2 py-1 text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  preset === id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10'
                }`}
              >
                {CAMERA_PRESETS[id].label}
              </button>
            ))}
          </div>

          {/* Colorful Guitar Finish Swatches */}
          <div className="flex items-center gap-1.5 pl-2 border-l border-slate-200 dark:border-white/10">
            <Palette className="w-3.5 h-3.5 text-slate-400 hidden sm:block shrink-0" />
            {(['sunburst', 'lagoon', 'coral'] as GuitarFinishId[]).map((fId) => {
              const item = GUITAR_FINISHES[fId];
              const active = finish === fId;
              return (
                <button
                  key={fId}
                  type="button"
                  onClick={() => setFinish(fId)}
                  title={`${item.label} finish`}
                  aria-label={`${item.label} guitar finish`}
                  className={`w-5 h-5 rounded-full transition-transform shrink-0 ${
                    active ? 'ring-2 ring-offset-2 ring-amber-400 scale-110 dark:ring-offset-[#1B2130]' : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: item.swatch }}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
