import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Layers, RotateCcw } from 'lucide-react';
import {
  CourseRecord,
  LeadRecord,
  PaymentRecord,
  ProjectRecord,
  QuotationRecord,
  StudentRecord,
} from '../../types/crm';
import { formatCurrency } from '../../lib/validation';

interface Spatial3DViewProps {
  leads: LeadRecord[];
  payments: PaymentRecord[];
  courses: CourseRecord[];
  students: StudentRecord[];
  projects: ProjectRecord[];
  quotations: QuotationRecord[];
}

interface TowerMeta {
  id: string;
  brand: 'UPSKILLS' | 'NEXTGEN';
  label: string;
  metric: string;
  detail: string;
  color: number;
  baseX: number;
  baseZ: number;
  heightScale: number;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return true;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.08)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildArchitecturalTower(
  meta: TowerMeta,
  shadowTex: THREE.CanvasTexture,
  isHero: boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = meta.id;
  group.position.set(meta.baseX, 0, meta.baseZ);
  group.userData = { towerId: meta.id, meta };

  const h = Math.max(1.2, Math.min(5.2, meta.heightScale));

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.78,
    metalness: 0.05,
  });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: meta.color,
    roughness: isHero ? 0.34 : 0.45,
    metalness: isHero ? 0.28 : 0.14,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.42,
    metalness: 0.65,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.08,
    metalness: 0.05,
    transmission: 0.45,
    thickness: 0.3,
    transparent: true,
    opacity: 0.85,
  });

  // Ground contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  group.add(shadow);

  // Foundation plinth (bottom at y = 0)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 1.6), baseMat);
  plinth.position.y = 0.11;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  plinth.userData = { towerId: meta.id };
  group.add(plinth);

  // Collar molding
  const collar = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.1, 1.38), trimMat);
  collar.position.y = 0.27;
  collar.userData = { towerId: meta.id };
  group.add(collar);

  // Core metric column (multi-tier)
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.12, h * 0.6, 1.12), bodyMat);
  lowerBody.position.y = 0.32 + h * 0.3;
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  lowerBody.userData = { towerId: meta.id };
  group.add(lowerBody);

  // Recessed glazed band
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.2, 1.16), glassMat);
  band.position.y = 0.32 + h * 0.6 + 0.1;
  band.userData = { towerId: meta.id };
  group.add(band);

  // Upper tapered tier
  const upperBody = new THREE.Mesh(new THREE.BoxGeometry(0.88, h * 0.38, 0.88), bodyMat);
  upperBody.position.y = 0.32 + h * 0.6 + 0.2 + h * 0.19;
  upperBody.castShadow = true;
  upperBody.userData = { towerId: meta.id };
  group.add(upperBody);

  // Crown cap
  const crown = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 1.0), trimMat);
  crown.position.y = 0.32 + h * 0.98 + 0.26;
  crown.castShadow = true;
  crown.userData = { towerId: meta.id };
  group.add(crown);

  // Vertical corner fins for architectural detail
  const finGeo = new THREE.BoxGeometry(0.08, h * 0.96, 0.08);
  const offsets: [number, number][] = [
    [-0.58, -0.58],
    [0.58, -0.58],
    [-0.58, 0.58],
    [0.58, 0.58],
  ];
  for (const [ox, oz] of offsets) {
    const fin = new THREE.Mesh(finGeo, trimMat);
    fin.position.set(ox, 0.32 + h * 0.48, oz);
    fin.userData = { towerId: meta.id };
    group.add(fin);
  }

  return group;
}

export function Spatial3DView({
  leads,
  payments,
  courses,
  students,
  projects,
  quotations,
}: Spatial3DViewProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exploded, setExploded] = useState(false);
  const [focusBrand, setFocusBrand] = useState<'ALL' | 'UPSKILLS' | 'NEXTGEN'>('ALL');
  const [preset, setPreset] = useState<'overview' | 'upskills' | 'nextgen'>('overview');
  const [dockOpen, setDockOpen] = useState(true);

  const controlsRef = useRef({ exploded: false, focusBrand: 'ALL' as 'ALL' | 'UPSKILLS' | 'NEXTGEN', preset: 'overview' as 'overview' | 'upskills' | 'nextgen' });
  useEffect(() => {
    controlsRef.current = { exploded, focusBrand, preset };
  }, [exploded, focusBrand, preset]);

  const towers = useMemo<TowerMeta[]>(() => {
    const upsRevCents = payments
      .filter((p) => p.workspaceId === 'UPSKILLS' && p.status === 'Successful' && p.entryType === 'PAYMENT')
      .reduce((acc, p) => acc + p.amountCents, 0);
    const ngRevCents = payments
      .filter((p) => p.workspaceId === 'NEXTGEN' && p.status === 'Successful' && p.entryType === 'PAYMENT')
      .reduce((acc, p) => acc + p.amountCents, 0);
    const upsLeads = leads.filter((l) => !l.archived && l.workspaceId === 'UPSKILLS').length;
    const ngLeads = leads.filter((l) => !l.archived && l.workspaceId === 'NEXTGEN').length;
    const maxRev = Math.max(upsRevCents, ngRevCents, 100000);

    return [
      {
        id: 'ups_courses',
        brand: 'UPSKILLS',
        label: 'UpSkills Courses',
        metric: `${courses.length}`,
        detail: `${students.length} enrolled students`,
        color: 0x3b82f6,
        baseX: -4.2,
        baseZ: -1.8,
        heightScale: 1.4 + Math.min(3.0, courses.length * 0.45),
      },
      {
        id: 'ups_leads',
        brand: 'UPSKILLS',
        label: 'UpSkills Pipeline',
        metric: `${upsLeads} leads`,
        detail: `${students.length} admissions`,
        color: 0x2563eb,
        baseX: -4.2,
        baseZ: 1.6,
        heightScale: 1.4 + Math.min(3.2, upsLeads * 0.25),
      },
      {
        id: 'ups_revenue',
        brand: 'UPSKILLS',
        label: 'UpSkills Revenue',
        metric: formatCurrency(upsRevCents),
        detail: 'Collected tuition & fees',
        color: 0x1d4ed8,
        baseX: -2.0,
        baseZ: 0,
        heightScale: 1.6 + (upsRevCents / maxRev) * 3.4,
      },
      {
        id: 'ng_revenue',
        brand: 'NEXTGEN',
        label: 'NextGen Revenue',
        metric: formatCurrency(ngRevCents),
        detail: 'Collected project invoices',
        color: 0x0f766e,
        baseX: 2.0,
        baseZ: 0,
        heightScale: 1.6 + (ngRevCents / maxRev) * 3.4,
      },
      {
        id: 'ng_projects',
        brand: 'NEXTGEN',
        label: 'Web Projects',
        metric: `${projects.length}`,
        detail: `${quotations.length} quotations`,
        color: 0x0d9488,
        baseX: 4.2,
        baseZ: -1.8,
        heightScale: 1.4 + Math.min(3.2, projects.length * 0.4),
      },
      {
        id: 'ng_leads',
        brand: 'NEXTGEN',
        label: 'NextGen Pipeline',
        metric: `${ngLeads} leads`,
        detail: `${quotations.length} proposals tracked`,
        color: 0x14b8a6,
        baseX: 4.2,
        baseZ: 1.6,
        heightScale: 1.4 + Math.min(3.2, ngLeads * 0.25),
      },
    ];
  }, [leads, payments, courses, students, projects, quotations]);

  const selectedTower = towers.find((t) => t.id === selectedId) ?? null;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoft = detectSoftwareGl();
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 520;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoft,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoft ? 1 : 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = isSoft ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f5f9);
    scene.fog = new THREE.Fog(0xf1f5f9, 18, 44);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 8.5, 13.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 5;
    controls.maxDistance = 26;
    controls.maxPolarAngle = Math.PI / 2.08;
    controls.target.set(0, 1.5, 0);

    // Lighting rig: warm key + cool hemisphere
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0xe2e8f0, 0.85);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.2);
    keyLight.position.set(9, 14, 8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(isSoft ? 512 : 1024, isSoft ? 512 : 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 36;
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.8);
    rimLight.position.set(-10, 6, -8);
    scene.add(rimLight);

    // Ground platform & subtle architectural grid
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.92, metalness: 0.0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(28, 28, 0xcbd5e1, 0xe2e8f0);
    grid.position.y = 0.005;
    scene.add(grid);

    // Central NextGen Hub ring plinth
    const hub = new THREE.Group();
    const hubBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.32, 0.28, 32),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.6 }),
    );
    hubBase.position.y = 0.14;
    hubBase.castShadow = true;
    hubBase.receiveShadow = true;
    hub.add(hubBase);

    const hubRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.06, 16, 48),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.28, metalness: 0.55 }),
    );
    hubRing.rotation.x = Math.PI / 2;
    hubRing.position.y = 0.34;
    hub.add(hubRing);
    scene.add(hub);

    // Build metric towers + arched conduits
    const shadowTex = createContactShadowTexture();
    const towerGroups: THREE.Group[] = [];
    for (const meta of towers) {
      const grp = buildArchitecturalTower(
        meta,
        shadowTex,
        meta.id === 'ups_revenue' || meta.id === 'ng_revenue',
      );
      scene.add(grp);
      towerGroups.push(grp);

      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0.28, 0),
        new THREE.Vector3(meta.baseX * 0.5, 0.95, meta.baseZ * 0.5),
        new THREE.Vector3(meta.baseX, 0.22, meta.baseZ),
      );
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 20, 0.045, 8, false),
        new THREE.MeshStandardMaterial({
          color: meta.brand === 'UPSKILLS' ? 0x93c5fd : 0x5eead4,
          roughness: 0.35,
          metalness: 0.4,
        }),
      );
      scene.add(tube);
    }

    // Raycaster interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(towerGroups, true);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData?.towerId as string | undefined;
        if (hitId) setSelectedId(hitId);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    // Resize observer
    const onResize = () => {
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Scratch targets outside loop
    const desiredCamPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();
    let lastPreset = 'overview';
    let lastTime = performance.now();
    let disposed = false;
    let rafId = 0;

    const animate = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const { exploded: isExploded, focusBrand: fBrand, preset: curPreset } = controlsRef.current;

      // Subtle hub ring rotation
      hubRing.rotation.z += dt * 0.4;

      // Smoothly damp tower explode spacing and brand highlight
      for (const grp of towerGroups) {
        const meta = grp.userData.meta as TowerMeta;
        const mult = isExploded ? 1.28 : 1.0;
        grp.position.x = THREE.MathUtils.damp(grp.position.x, meta.baseX * mult, 5, dt);
        grp.position.z = THREE.MathUtils.damp(grp.position.z, meta.baseZ * mult, 5, dt);
        const dim = fBrand !== 'ALL' && meta.brand !== fBrand;
        grp.scale.y = THREE.MathUtils.damp(grp.scale.y, dim ? 0.52 : 1.0, 6, dt);
      }

      if (curPreset !== lastPreset) {
        lastPreset = curPreset;
        if (curPreset === 'overview') {
          desiredCamPos.set(0, 8.5, 13.5);
          desiredTarget.set(0, 1.5, 0);
        } else if (curPreset === 'upskills') {
          desiredCamPos.set(-7.5, 6.2, 8.0);
          desiredTarget.set(-3.4, 1.8, 0);
        } else {
          desiredCamPos.set(7.5, 6.2, 8.0);
          desiredTarget.set(3.4, 1.8, 0);
        }
        camera.position.copy(desiredCamPos);
        controls.target.copy(desiredTarget);
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoft) {
        window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(animate);
        }, 45);
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      shadowTex.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => m.dispose());
          } else {
            mat.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [towers]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">3D Operations Hub</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Interactive spatial overview driven by live Firestore revenue, pipeline, and project totals. Click any tower to inspect.
          </p>
        </div>
        {selectedTower && (
          <div className="rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs">
            <span className="font-semibold text-slate-900">{selectedTower.label}:</span>{' '}
            <span className="font-mono font-semibold text-blue-700 tabular-nums">
              {selectedTower.metric}
            </span>{' '}
            <span className="text-slate-500">({selectedTower.detail})</span>
          </div>
        )}
      </div>

      <div className="relative h-[560px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
        {/* Isolated WebGL mount container */}
        <div ref={mountRef} className="h-full w-full" />

        {/* Collapsible bottom control dock (solid background, no backdrop-filter over WebGL) */}
        <div className="pointer-events-none absolute bottom-4 left-1/2 flex -translate-x-1/2 flex-col items-center">
          <div className="pointer-events-auto rounded-lg border border-slate-300 bg-white shadow-md">
            <div className="flex items-center justify-between gap-3 px-3 py-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Scene Controls
              </span>
              <button
                type="button"
                onClick={() => setDockOpen((v) => !v)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
                aria-label="Toggle controls"
              >
                {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
              </button>
            </div>
            {dockOpen && (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-3 py-2">
                <button
                  type="button"
                  onClick={() => setPreset('overview')}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    preset === 'overview' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Overview
                </button>
                <button
                  type="button"
                  onClick={() => setPreset('upskills')}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    preset === 'upskills' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  UpSkills Wing
                </button>
                <button
                  type="button"
                  onClick={() => setPreset('nextgen')}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    preset === 'nextgen' ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  NextGen Wing
                </button>
                <span className="mx-1 h-4 w-px bg-slate-200" />
                <button
                  type="button"
                  onClick={() => setExploded((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                    exploded ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  Spread
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFocusBrand((b) =>
                      b === 'ALL' ? 'UPSKILLS' : b === 'UPSKILLS' ? 'NEXTGEN' : 'ALL',
                    )
                  }
                  className="inline-flex items-center gap-1 rounded bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
                >
                  Focus: {focusBrand}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreset('overview');
                    setExploded(false);
                    setFocusBrand('ALL');
                    setSelectedId(null);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
