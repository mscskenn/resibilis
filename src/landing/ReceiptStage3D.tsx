import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createReceiptCanvas } from './receipt-texture.ts';
import { COUNTER_SAMPLE, DELIVERY_SAMPLE, prefersReducedMotion, type ReceiptSheetKind } from './story-data.ts';
import './receipt-stage.css';

interface ReceiptStage3DProps {
  activeSheet: ReceiptSheetKind;
  onSelectSheet?: (sheet: ReceiptSheetKind) => void;
  compact?: boolean;
}

interface Pose {
  x: number;
  y: number;
  z: number;
  rotY: number;
  rotX: number;
  rotZ: number;
  scale: number;
  opacity: number;
}

interface SheetActor {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  texture: THREE.CanvasTexture;
}

const FRONT_POSE: Pose = {
  x: -0.18,
  y: 0.05,
  z: 0.34,
  rotY: -0.19,
  rotX: 0.05,
  rotZ: 0.015,
  scale: 1,
  opacity: 1,
};

const BACK_POSE: Pose = {
  x: 0.56,
  y: -0.22,
  z: -0.34,
  rotY: -0.31,
  rotX: 0.09,
  rotZ: -0.045,
  scale: 0.93,
  opacity: 0.92,
};

const SHUFFLE_IN_ARC: Pose = {
  x: 1.08,
  y: 0.14,
  z: 0.16,
  rotY: -0.05,
  rotX: -0.02,
  rotZ: 0.08,
  scale: 0.98,
  opacity: 1,
};

const SHUFFLE_OUT_ARC: Pose = {
  x: -0.68,
  y: -0.08,
  z: -0.08,
  rotY: -0.28,
  rotX: 0.07,
  rotZ: -0.06,
  scale: 0.95,
  opacity: 0.96,
};

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 3;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpPose(a: Pose, b: Pose, t: number): Pose {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
    rotY: lerp(a.rotY, b.rotY, t),
    rotX: lerp(a.rotX, b.rotX, t),
    rotZ: lerp(a.rotZ, b.rotZ, t),
    scale: lerp(a.scale, b.scale, t),
    opacity: lerp(a.opacity, b.opacity, t),
  };
}

function sampleShufflePose(isIncoming: boolean, progress: number): Pose {
  if (progress <= 0.46) {
    const phase = easeOutCubic(progress / 0.46);
    return isIncoming
      ? lerpPose(BACK_POSE, SHUFFLE_IN_ARC, phase)
      : lerpPose(FRONT_POSE, SHUFFLE_OUT_ARC, phase);
  }
  const phase = easeOutCubic((progress - 0.46) / 0.54);
  return isIncoming
    ? lerpPose(SHUFFLE_IN_ARC, FRONT_POSE, phase)
    : lerpPose(SHUFFLE_OUT_ARC, BACK_POSE, phase);
}

function createSheetActor(
  kind: ReceiptSheetKind,
  geometry: THREE.PlaneGeometry,
  shadowGeo: THREE.PlaneGeometry,
  shadowMat: THREE.MeshBasicMaterial,
  maxAnisotropy: number,
): SheetActor {
  const texture = new THREE.CanvasTexture(createReceiptCanvas(kind));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);

  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.78,
    metalness: 0.02,
    transparent: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.sheetKind = kind;

  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.set(0.06, -0.09, -0.03);
  mesh.add(shadow);

  return { mesh, material, texture };
}

function applyPose(actor: SheetActor, pose: Pose, breathOffset: number) {
  actor.mesh.position.set(pose.x, pose.y + breathOffset, pose.z);
  actor.mesh.rotation.set(pose.rotX, pose.rotY, pose.rotZ);
  actor.mesh.scale.setScalar(pose.scale);
  actor.material.opacity = pose.opacity;
}

function FallbackReceiptStack({ activeSheet, onSelectSheet, compact }: ReceiptStage3DProps) {
  const [tilt, setTilt] = useState({ x: 4, y: -10 });
  const [shuffling, setShuffling] = useState(false);
  const lastSheetRef = useRef<ReceiptSheetKind>(activeSheet);

  useEffect(() => {
    if (compact || activeSheet === lastSheetRef.current) return;
    lastSheetRef.current = activeSheet;
    if (prefersReducedMotion()) return;
    setShuffling(true);
    const timer = window.setTimeout(() => setShuffling(false), 210);
    return () => window.clearTimeout(timer);
  }, [activeSheet, compact]);

  function sheetStateClass(kind: ReceiptSheetKind): string {
    const isFront = activeSheet === kind;
    if (shuffling) return isFront ? 'is-shuffling-in' : 'is-shuffling-out';
    return isFront ? 'is-front' : 'is-back';
  }

  return (
    <div
      className={`fallback-stage ${compact ? 'is-compact' : ''}`}
      style={{ '--tilt-x': `${tilt.x}deg`, '--tilt-y': `${tilt.y}deg` } as React.CSSProperties}
      onMouseMove={(event) => {
        if (prefersReducedMotion()) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const nx = (event.clientX - rect.left) / rect.width - 0.5;
        const ny = (event.clientY - rect.top) / rect.height - 0.5;
        setTilt({ x: Number((-ny * 16).toFixed(1)), y: Number((nx * 20).toFixed(1)) });
      }}
      onMouseLeave={() => setTilt({ x: 4, y: -10 })}
    >
      <div className="fallback-stack">
        <button
          type="button"
          className={`fallback-sheet ${sheetStateClass('delivery')}`}
          onClick={() => onSelectSheet?.(activeSheet === 'delivery' ? 'counter' : 'delivery')}
          disabled={compact}
          aria-label="Inspect Delivery Receipt layout"
        >
          <div className="fallback-sheet-head">
            <div>
              <strong>DELIVERY RECEIPT</strong>
              <span>To: {DELIVERY_SAMPLE.deliveredTo}</span>
            </div>
            <span className="fallback-badge">{DELIVERY_SAMPLE.receiptNo}</span>
          </div>
          <div className="fallback-rows">
            {DELIVERY_SAMPLE.rows.slice(0, 3).map((row) => (
              <div key={`${row.stock}-${row.size}`} className="fallback-row">
                <span>{row.stock}</span>
                <span>{row.size}</span>
                <span>{row.quantity} pcs</span>
                <span>{row.sacks} sacks</span>
              </div>
            ))}
          </div>
          <div className="fallback-cut">
            <span />
            <small>CUT HERE</small>
            <span />
          </div>
          <div className="fallback-foot">
            <strong>DELIVERY RECEIPT</strong>
            <span>{DELIVERY_SAMPLE.secondReceiptNo} · 2 per A4 sheet</span>
          </div>
        </button>

        {!compact && (
          <button
            type="button"
            className={`fallback-sheet ${sheetStateClass('counter')}`}
            onClick={() => onSelectSheet?.(activeSheet === 'counter' ? 'delivery' : 'counter')}
            aria-label="Inspect Counter Receipt layout"
          >
            <div className="fallback-sheet-head">
              <div>
                <strong>COUNTER RECEIPT</strong>
                <span>To: {COUNTER_SAMPLE.to}</span>
              </div>
              <span className="fallback-badge">{COUNTER_SAMPLE.receiptNo}</span>
            </div>
            <div className="fallback-rows">
              {COUNTER_SAMPLE.rows.map((row) => (
                <div key={row.description} className="fallback-row">
                  <span>{row.description}</span>
                  <span>{row.size}</span>
                  <span>{row.quantity}</span>
                  <span>{row.amount}</span>
                </div>
              ))}
            </div>
            <div className="fallback-total">
              <span>TOTAL</span>
              <strong>{COUNTER_SAMPLE.totalAmount}</strong>
            </div>
          </button>
        )}
      </div>
    </div>
  );
}

export function ReceiptStage3D({ activeSheet, onSelectSheet, compact = false }: ReceiptStage3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const activeRef = useRef<ReceiptSheetKind>(activeSheet);
  const swapStartRef = useRef<number>(-1);
  const selectRef = useRef(onSelectSheet);
  const renderOnceRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    selectRef.current = onSelectSheet;
  }, [onSelectSheet]);

  useEffect(() => {
    if (activeSheet !== activeRef.current) {
      activeRef.current = activeSheet;
      swapStartRef.current = prefersReducedMotion() ? -1 : performance.now();
      renderOnceRef.current?.();
    }
  }, [activeSheet]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const reduced = prefersReducedMotion();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.domElement.className = 'receipt-stage-canvas';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
    camera.position.set(0, 0.02, compact ? 5.6 : 6.1);

    const ambient = new THREE.AmbientLight('#e8e0f5', 1.35);
    const keyLight = new THREE.DirectionalLight('#fff8ef', 1.45);
    keyLight.position.set(3.2, 4.4, 5.2);
    const rimLight = new THREE.DirectionalLight('#b9a3ff', 0.62);
    rimLight.position.set(-4.0, -1.8, 2.4);
    scene.add(ambient, keyLight, rimLight);

    const rig = new THREE.Group();
    scene.add(rig);

    const sheetWidth = 2.15;
    const sheetHeight = sheetWidth * (1380 / 1024);
    const geometry = new THREE.PlaneGeometry(sheetWidth, sheetHeight, 1, 1);

    const shadowGeo = new THREE.PlaneGeometry(sheetWidth * 1.04, sheetHeight * 1.03);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d');
    if (sctx) {
      const grad = sctx.createRadialGradient(64, 64, 16, 64, 64, 64);
      grad.addColorStop(0, 'rgba(6, 3, 14, 0.52)');
      grad.addColorStop(1, 'rgba(6, 3, 14, 0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 128, 128);
    }
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const delivery = createSheetActor('delivery', geometry, shadowGeo, shadowMat, maxAnisotropy);
    const counter = createSheetActor('counter', geometry, shadowGeo, shadowMat, maxAnisotropy);

    rig.add(delivery.mesh);
    if (!compact) rig.add(counter.mesh);

    const pointerTarget = { x: 0, y: 0 };
    const pointerCurrent = { x: 0, y: 0 };
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const SWAP_DURATION_MS = 560;

    function updateScene(now: number) {
      const t = now * 0.001;
      const breath = reduced ? 0 : Math.sin(t * 1.35) * 0.032;

      pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * 0.09;
      pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * 0.09;

      rig.rotation.y = reduced ? 0 : pointerCurrent.x * 0.24;
      rig.rotation.x = reduced ? 0 : -pointerCurrent.y * 0.16;

      if (compact) {
        applyPose(delivery, { ...FRONT_POSE, x: 0, y: 0, z: 0.15, rotY: -0.14 }, breath);
        renderer.render(scene, camera);
        return;
      }

      const active = activeRef.current;
      let progress = 1;
      if (swapStartRef.current >= 0) {
        progress = (now - swapStartRef.current) / SWAP_DURATION_MS;
        if (progress >= 1) {
          progress = 1;
          swapStartRef.current = -1;
        }
      }

      if (progress < 1) {
        const deliveryIncoming = active === 'delivery';
        applyPose(delivery, sampleShufflePose(deliveryIncoming, progress), breath);
        applyPose(counter, sampleShufflePose(!deliveryIncoming, progress), -breath * 0.6);
      } else {
        applyPose(delivery, active === 'delivery' ? FRONT_POSE : BACK_POSE, active === 'delivery' ? breath : -breath * 0.5);
        applyPose(counter, active === 'counter' ? FRONT_POSE : BACK_POSE, active === 'counter' ? breath : -breath * 0.5);
      }

      renderer.render(scene, camera);
    }

    function resize() {
      const width = container?.clientWidth || 420;
      const height = container?.clientHeight || 420;
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      updateScene(performance.now());
    }

    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    renderOnceRef.current = () => updateScene(performance.now());

    function onPointerMove(event: PointerEvent) {
      if (reduced) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerTarget.x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerTarget.y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    }

    function onPointerLeave() {
      pointerTarget.x = 0;
      pointerTarget.y = 0;
    }

    function onClick(event: MouseEvent) {
      if (compact || !selectRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects([delivery.mesh, counter.mesh], false);
      if (hits.length === 0) return;
      const clicked = hits[0].object.userData.sheetKind as ReceiptSheetKind;
      const next: ReceiptSheetKind = clicked === activeRef.current
        ? (clicked === 'delivery' ? 'counter' : 'delivery')
        : clicked;
      selectRef.current(next);
    }

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('click', onClick);

    let rafId = 0;
    let running = !reduced;

    function tick(now: number) {
      if (!running) return;
      updateScene(now);
      rafId = window.requestAnimationFrame(tick);
    }

    if (running) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      updateScene(performance.now());
    }

    return () => {
      running = false;
      renderOnceRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('click', onClick);
      geometry.dispose();
      shadowGeo.dispose();
      delivery.texture.dispose();
      counter.texture.dispose();
      shadowTex.dispose();
      delivery.material.dispose();
      counter.material.dispose();
      shadowMat.dispose();
      renderer.dispose();
    };
  }, [compact]);

  if (webglFailed) {
    return <FallbackReceiptStack activeSheet={activeSheet} onSelectSheet={onSelectSheet} compact={compact} />;
  }

  return (
    <div
      ref={containerRef}
      className={`receipt-stage-3d ${compact ? 'is-compact' : ''}`}
      role="img"
      aria-label={compact
        ? 'Delivery receipt preview sheet'
        : `Interactive receipt preview currently showing ${activeSheet === 'delivery' ? 'Delivery Receipt' : 'Counter Receipt'}. Click a sheet or use the toggle buttons below to switch layouts.`}
    />
  );
}
