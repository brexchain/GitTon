import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Camera, ChevronDown, ChevronUp, Volume2 } from 'lucide-react';
import { GuitarStringSpec, InstrumentMode } from '../music/guitarTheory';
import { AveragerPhase } from '../audio/pitchDetector';

export interface ThreeStageProps {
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

const CAMERA_PRESETS: Record<CameraPresetId, { pos: [number, number, number]; target: [number, number, number]; label: string }> = {
  stage: { pos: [0, 4.4, 5.4], target: [0, 0.1, 0], label: 'Stage' },
  strings: { pos: [-2.8, 2.2, 3.6], target: [0, 0.35, -0.4], label: 'Strings' },
  strobe: { pos: [0, 6.8, 0.85], target: [0, 0.15, 0], label: 'Overhead' },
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

function createSpruceWoodTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Rich warm torrefied Sitka spruce gradient
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#5a3a22');
  grad.addColorStop(0.5, '#6e4729');
  grad.addColorStop(1, '#54351e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle vertical wood grain & medullary cross-silking
  for (let x = 0; x < 512; x += 2) {
    const grain = Math.sin(x * 0.22) * 0.5 + Math.sin(x * 0.71) * 0.5;
    const alpha = 0.04 + Math.abs(grain) * 0.07;
    ctx.fillStyle = grain > 0 ? `rgba(28, 15, 7, ${alpha})` : `rgba(214, 156, 98, ${alpha * 0.6})`;
    ctx.fillRect(x, 0, 1.5, 512);
  }

  for (let y = 0; y < 512; y += 6) {
    ctx.fillStyle = 'rgba(255, 220, 175, 0.025)';
    ctx.fillRect(0, y, 512, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createEbonyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#181414';
  ctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 3) {
    const v = Math.sin(x * 0.37) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(52, 42, 38, ${0.12 * v})`;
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
  const grad = ctx.createRadialGradient(128, 128, 24, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const ThreeAcousticStage: React.FC<ThreeStageProps> = ({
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
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Mutable live props ref so WebGL loop reads fresh data with zero re-mounts
  const stateRef = useRef({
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

  // Dynamic string rebuild trigger ref
  const rebuildStringsRef = useRef<((strs: GuitarStringSpec[]) => void) | null>(null);

  useEffect(() => {
    if (rebuildStringsRef.current) {
      rebuildStringsRef.current(strings);
    }
  }, [strings, instrument]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0B0D12');
    scene.fog = new THREE.FogExp2('#0B0D12', 0.045);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    camera.position.set(...CAMERA_PRESETS.stage.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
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

    // Studio Environment Reflection
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // 3-Point Warm/Cool Studio Lighting
    const hemi = new THREE.HemisphereLight('#8fb4dc', '#261b12', 0.55);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff2df', 2.2);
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

    const rimLight = new THREE.DirectionalLight('#60a5fa', 0.85);
    rimLight.position.set(-4.5, 3.2, -4.5);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.6;
    controls.maxDistance = 10.5;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.target.set(...CAMERA_PRESETS.stage.target);
    controls.addEventListener('start', () => {
      presetRef.current.animating = false;
    });

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const spruceTex = createSpruceWoodTexture(maxAniso);
    const ebonyTex = createEbonyTexture(maxAniso);
    const contactShadowTex = createContactShadowTexture();

    // --- Ground & Contact Shadow ---
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(9.5, 9.5),
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.02;
    scene.add(shadowPlane);

    // --- Composite Acoustic Guitar Soundboard & Bridge Group (8+ distinct parts) ---
    const guitarGroup = new THREE.Group();
    scene.add(guitarGroup);

    // 1. Acoustic Soundboard Deck (sculpted rounded upper/lower body slab)
    const deckShape = new THREE.Shape();
    deckShape.moveTo(-2.6, -2.1);
    deckShape.quadraticCurveTo(-2.8, 0, -2.35, 2.2);
    deckShape.quadraticCurveTo(0, 2.55, 2.35, 2.2);
    deckShape.quadraticCurveTo(2.8, 0, 2.6, -2.1);
    deckShape.quadraticCurveTo(0, -2.45, -2.6, -2.1);

    const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 3,
    });
    deckGeo.rotateX(Math.PI / 2);
    const spruceMat = new THREE.MeshPhysicalMaterial({
      map: spruceTex,
      roughness: 0.34,
      metalness: 0.02,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });
    const deckMesh = new THREE.Mesh(deckGeo, spruceMat);
    deckMesh.position.y = 0.24;
    deckMesh.receiveShadow = true;
    deckMesh.castShadow = true;
    guitarGroup.add(deckMesh);

    // 2. Dark Acoustic Soundhole Chamber
    const holeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 0.08, 48),
      new THREE.MeshStandardMaterial({
        color: '#070606',
        roughness: 0.95,
        metalness: 0.0,
      }),
    );
    holeMesh.position.set(0, 0.255, 0.12);
    guitarGroup.add(holeMesh);

    // 3. Abalone/Brass Soundhole Rosette Rings (polygonOffset prevents Z-fighting)
    const rosetteOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.99, 1.13, 64),
      new THREE.MeshStandardMaterial({
        color: '#d4a34a',
        roughness: 0.25,
        metalness: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    rosetteOuter.rotation.x = -Math.PI / 2;
    rosetteOuter.position.set(0, 0.285, 0.12);
    guitarGroup.add(rosetteOuter);

    const rosetteInner = new THREE.Mesh(
      new THREE.RingGeometry(0.94, 0.985, 64),
      new THREE.MeshStandardMaterial({
        color: '#1b1e28',
        roughness: 0.45,
        metalness: 0.35,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    rosetteInner.rotation.x = -Math.PI / 2;
    rosetteInner.position.set(0, 0.286, 0.12);
    guitarGroup.add(rosetteInner);

    // 4. Ebony Fretboard Extension
    const ebonyMat = new THREE.MeshStandardMaterial({
      map: ebonyTex,
      roughness: 0.48,
      metalness: 0.05,
    });
    const fretboard = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.11, 2.3), ebonyMat);
    fretboard.position.set(0, 0.33, -1.92);
    fretboard.castShadow = true;
    fretboard.receiveShadow = true;
    guitarGroup.add(fretboard);

    // 5. Nickel-Silver Frets (InstancedMesh)
    const fretGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.46, 10);
    fretGeo.rotateZ(Math.PI / 2);
    const fretMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.2,
      metalness: 0.92,
    });
    const fretCount = 9;
    const fretInstanced = new THREE.InstancedMesh(fretGeo, fretMat, fretCount);
    for (let i = 0; i < fretCount; i++) {
      _dummy.position.set(0, 0.39, -2.95 + i * 0.24);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      fretInstanced.setMatrixAt(i, _dummy.matrix);
    }
    fretInstanced.instanceMatrix.needsUpdate = true;
    fretInstanced.computeBoundingSphere();
    guitarGroup.add(fretInstanced);

    // 6. Sculpted Ebony Bridge & Bone Saddle
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.13, 0.42), ebonyMat);
    bridge.position.set(0, 0.34, 1.72);
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    guitarGroup.add(bridge);

    const saddle = new THREE.Mesh(
      new THREE.BoxGeometry(1.54, 0.09, 0.055),
      new THREE.MeshStandardMaterial({
        color: '#f5efe2',
        roughness: 0.28,
        metalness: 0.02,
      }),
    );
    saddle.position.set(0, 0.42, 1.63);
    saddle.rotation.y = -0.03; // compensated acoustic saddle angle
    guitarGroup.add(saddle);

    // 7. 3D Floating Harmonic Strobe Ring (encircling soundhole at slight hover)
    const strobeGroup = new THREE.Group();
    strobeGroup.position.set(0, 0.33, 0.12);
    guitarGroup.add(strobeGroup);

    const strobeMarkerCount = 36;
    const strobeMarkerGeo = new THREE.BoxGeometry(0.055, 0.025, 0.16);
    const strobeMarkerMat = new THREE.MeshStandardMaterial({
      color: '#e5a93c',
      emissive: '#e5a93c',
      emissiveIntensity: 0.35,
      roughness: 0.22,
      metalness: 0.85,
    });
    const strobeInstanced = new THREE.InstancedMesh(strobeMarkerGeo, strobeMarkerMat, strobeMarkerCount);
    const strobeRadius = 1.26;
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

    // 8. 3D Audio Waveform / Resonance Halo inside Soundhole
    const wavePoints = 64;
    const wavePositions = new Float32Array((wavePoints + 1) * 3);
    const waveGeo = new THREE.BufferGeometry();
    waveGeo.setAttribute('position', new THREE.BufferAttribute(wavePositions, 3));
    const waveMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
    });
    const waveLine = new THREE.Line(waveGeo, waveMat);
    waveLine.position.set(0, 0.3, 0.12);
    guitarGroup.add(waveLine);

    // 9. Dynamic 3D Guitar Strings (6 or 12 strings + bridge pins + hit proxies)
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
    const pinGeo = new THREE.CylinderGeometry(0.032, 0.024, 0.07, 12);

    const rebuildStrings = (currentStrings: GuitarStringSpec[]) => {
      // Dispose old children cleanly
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
      const stringY = 0.47;
      const segments = 40;

      // Group by course 6..1 to position paired 12-string courses tightly
      for (const spec of currentStrings) {
        const courseIndex = 6 - spec.course; // 0..5 from left (low E) to right (high e)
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

        const baseColor = spec.wound ? '#d9a464' : '#e2e8f0';
        const mat = new THREE.LineBasicMaterial({
          color: baseColor,
          transparent: true,
          opacity: 0.92,
        });

        const line = new THREE.Line(geo, mat);
        stringsGroup.add(line);

        // Bridge pin for each string
        const pinMat = new THREE.MeshStandardMaterial({
          color: spec.role === 'octave' ? '#d4a34a' : '#f1f5f9',
          roughness: 0.25,
          metalness: 0.2,
        });
        const pin = new THREE.Mesh(pinGeo, pinMat);
        pin.position.set(x, 0.415, 1.82 + (spec.subIndex === 0 ? -0.04 : 0.04));
        stringsGroup.add(pin);

        // Invisible clickable proxy cylinder on layer 1 for raycasting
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

    // Raycasting on click to select a string directly in 3D
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return; // ignore orbit drags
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

    // Resize Observer
    const handleResize = () => {
      if (!container) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    // Animation Loop with Software-WebGL Pacing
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

      // Smooth Camera Preset Transition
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
        // Strobe stops dead when cents == 0, rotates proportional to cents deviation
        const angularVel = (st.averagedCents / 50) * 3.8;
        strobeGroup.rotation.y -= angularVel * delta;

        if (st.phase === 'locked' || Math.abs(st.averagedCents) <= 3.0) {
          _tmpColor.set('#10b981');
        } else if (st.averagedCents < 0) {
          _tmpColor.set('#38bdf8');
        } else {
          _tmpColor.set('#f43f5e');
        }
        strobeMarkerMat.color.lerp(_tmpColor, 0.2);
        strobeMarkerMat.emissive.lerp(_tmpColor, 0.2);
        strobeMarkerMat.emissiveIntensity = THREE.MathUtils.damp(strobeMarkerMat.emissiveIntensity, 1.15, 8, delta);
      } else {
        strobeGroup.rotation.y += 0.08 * delta;
        _tmpColor.set('#e5a93c');
        strobeMarkerMat.color.lerp(_tmpColor, 0.08);
        strobeMarkerMat.emissive.lerp(_tmpColor, 0.08);
        strobeMarkerMat.emissiveIntensity = THREE.MathUtils.damp(strobeMarkerMat.emissiveIntensity, 0.3, 4, delta);
      }

      // 2. Soundhole Radial Waveform Halo
      const posAttr = waveGeo.attributes.position as THREE.BufferAttribute;
      const energyBoost = Math.min(1, st.rms * 7.5);
      for (let i = 0; i <= wavePoints; i++) {
        const angle = (i / wavePoints) * Math.PI * 2;
        const harmonic =
          Math.sin(angle * 4 + elapsed * 7) * 0.045 * energyBoost +
          Math.cos(angle * 9 - elapsed * 11) * 0.025 * energyBoost;
        const r = 0.62 + harmonic;
        posAttr.setXYZ(i, Math.sin(angle) * r, harmonic * 0.9, Math.cos(angle) * r);
      }
      posAttr.needsUpdate = true;
      waveMat.color.copy(strobeMarkerMat.color);
      waveMat.opacity = 0.3 + energyBoost * 0.65;

      // 3. Standing-Wave 3D String Oscillations
      for (const rec of stringRecords) {
        const isDetected = rec.spec.id === st.activeStringId;
        const isGuided = rec.spec.id === st.guidedStringId;
        const isTuned = st.tunedIds.has(rec.spec.id);

        let amp = 0;
        if (isDetected && st.rms > 0.004) {
          amp = Math.min(0.055, 0.012 + st.rms * 0.35);
        } else if (isGuided) {
          amp = 0.006;
        }

        const strPos = rec.line.geometry.attributes.position as THREE.BufferAttribute;
        const waveSpeed = 28 + (rec.spec.midi - 36) * 0.9;
        for (let i = 0; i <= rec.segments; i++) {
          const u = i / rec.segments; // 0 (nut/fret) -> 1 (saddle)
          const envelope = Math.sin(u * Math.PI);
          const wave =
            amp > 0
              ? envelope *
                amp *
                (Math.sin(elapsed * waveSpeed) * 0.72 +
                  Math.sin(u * Math.PI * 2) * Math.cos(elapsed * waveSpeed * 1.9) * 0.28)
              : 0;
          strPos.setX(i, rec.baseX + wave);
          strPos.setY(i, 0.47 + Math.abs(wave) * 0.35);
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
          rec.mat.color.set('#f59e0b');
          rec.mat.opacity = 1.0;
        } else if (isTuned) {
          rec.mat.color.set('#10b981');
          rec.mat.opacity = 0.85;
        } else {
          rec.mat.color.set(rec.spec.wound ? '#cfa062' : '#cbd5e1');
          rec.mat.opacity = 0.72;
        }
      }

      renderer.render(scene, camera);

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
      spruceTex.dispose();
      ebonyTex.dispose();
      contactShadowTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full min-h-0 rounded-xl overflow-hidden border border-[#1E222D] bg-[#0B0D12]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal Top-Left Stage Label (No backdrop-filter over WebGL!) */}
      <div className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-2 text-[11px] sm:text-xs text-slate-300 bg-[#0B0D12]/90 border border-white/10 rounded-md px-2.5 py-1">
        <span className="font-medium text-amber-300">
          {instrument === '12-string' ? '12-String Soundboard' : '6-String Soundboard'}
        </span>
        <span aria-hidden="true" className="hidden sm:inline text-slate-600">·</span>
        <span className="hidden sm:inline text-slate-400">Tap any 3D string to lock</span>
      </div>

      {/* Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0B0D12] text-sm text-slate-300">
          Restoring 3D Acoustic Stage...
        </div>
      )}

      {/* Collapsible Bottom Camera & Strobe Legend Dock (No backdrop-filter over WebGL) */}
      <div
        className="absolute left-1/2 -translate-x-1/2 bottom-3 flex flex-col items-center transition-transform duration-200"
        style={{ transform: dockCollapsed ? 'translate(-50%, calc(100% - 26px))' : 'translate(-50%, 0)' }}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-slate-300 bg-[#12151E] border border-b-0 border-white/10 rounded-t-md hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{dockCollapsed ? 'Show Stage Controls' : 'Hide Controls'}</span>
        </button>

        <div className="flex items-center gap-3 px-3.5 py-2 bg-[#12151E]/95 border border-white/10 rounded-lg shadow-lg">
          <div className="flex items-center gap-1 text-xs text-slate-400 pr-2 border-r border-white/10">
            <Camera className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">View</span>
          </div>
          <div className="flex items-center gap-1">
            {(['stage', 'strings', 'strobe'] as CameraPresetId[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => handlePresetChange(id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  preset === id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {CAMERA_PRESETS[id].label}
              </button>
            ))}
          </div>
          <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-white/10 text-[11px] text-slate-400 whitespace-nowrap">
            <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Strobe freezes at 0¢</span>
          </div>
        </div>
      </div>
    </div>
  );
};
