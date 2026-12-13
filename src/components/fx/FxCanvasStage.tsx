import { useEffect, useRef } from 'react';
import { FX_PRESETS, FxParticleShape, getScaledParticleCount } from '../../engine/fxPresets';
import { FxEmitPayload, subscribeFx } from '../../services/fxBus';
import { getQualityConfig } from '../../services/qualityManager';
import { useGameStore } from '../../store/useGameStore';

const MAX_PARTICLE_POOL = 160;
const MAX_RING_POOL = 8;
const MAX_DELTA_MS = 33;

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vr: number;
  ageMs: number;
  lifeMs: number;
  gravity: number;
  drag: number;
  color: string;
  strokeColor: string;
  shape: FxParticleShape;
  hasGlow: boolean;
}

function drawStarPolygon(
  ctx: CanvasRenderingContext2D,
  points: number,
  outerRadius: number,
  innerRadius: number,
): void {
  if (typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function') {
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius * 0.65, 0, Math.PI * 2);
    return;
  }
  const step = Math.PI / points;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = i * step - Math.PI * 0.5;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath?.();
}

interface RingSlot {
  active: boolean;
  x: number;
  y: number;
  ageMs: number;
  lifeMs: number;
  maxRadius: number;
  strokeWidth: number;
  color: string;
}

function createParticlePool(): ParticleSlot[] {
  const pool: ParticleSlot[] = new Array(MAX_PARTICLE_POOL);
  for (let i = 0; i < MAX_PARTICLE_POOL; i += 1) {
    pool[i] = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 4,
      rotation: 0,
      vr: 0,
      ageMs: 0,
      lifeMs: 500,
      gravity: 120,
      drag: 0.94,
      color: '#ffffff',
      strokeColor: '',
      shape: 'rect',
      hasGlow: false,
    };
  }
  return pool;
}

function createRingPool(): RingSlot[] {
  const pool: RingSlot[] = new Array(MAX_RING_POOL);
  for (let i = 0; i < MAX_RING_POOL; i += 1) {
    pool[i] = {
      active: false,
      x: 0,
      y: 0,
      ageMs: 0,
      lifeMs: 450,
      maxRadius: 160,
      strokeWidth: 2,
      color: '#ffffff',
    };
  }
  return pool;
}

/**
 * 全应用唯一共享 2D 特效舞台：
 * - 严格按画质限制 DPR（lite 关闭粒子 / balanced <= 1.5 / ultra <= 2）
 * - 对象池零 GC 抖动
 * - 空闲自动停止 rAF，切后台立即暂停，deltaTime 钳制 <= 33ms
 */
export function FxCanvasStage() {
  const effectiveQuality = useGameStore((s) => s.effectiveQuality);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const qualityRef = useRef(effectiveQuality);
  qualityRef.current = effectiveQuality;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') {
      return;
    }

    const particles = createParticlePool();
    const rings = createRingPool();
    let particleCursor = 0;
    let ringCursor = 0;
    let rafId: number | null = null;
    let lastFrameMs = 0;
    let widthCss = window.innerWidth || 390;
    let heightCss = window.innerHeight || 844;
    let currentDpr = 1;
    let hasDrawn = false;
    let activeAllowTearInLite = false;

    const getCtx = (): CanvasRenderingContext2D | null => {
      try {
        return canvas.getContext('2d');
      } catch {
        return null;
      }
    };

    const syncCanvasSize = () => {
      const cfg = getQualityConfig(qualityRef.current);
      const rawDpr = window.devicePixelRatio || 1;
      const cappedDpr = Math.min(rawDpr, cfg.dprCap);
      widthCss = window.innerWidth || 390;
      heightCss = window.innerHeight || 844;
      currentDpr = cappedDpr;

      const targetW = Math.max(1, Math.round(widthCss * cappedDpr));
      const targetH = Math.max(1, Math.round(heightCss * cappedDpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      canvas.style.width = `${widthCss}px`;
      canvas.style.height = `${heightCss}px`;
    };

    const clearCanvas = () => {
      if (!hasDrawn) return;
      hasDrawn = false;
      const ctx = getCtx();
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastFrameMs = 0;
    };

    const clearAllActive = () => {
      for (let i = 0; i < MAX_PARTICLE_POOL; i += 1) {
        particles[i]!.active = false;
      }
      for (let i = 0; i < MAX_RING_POOL; i += 1) {
        rings[i]!.active = false;
      }
      stopLoop();
      clearCanvas();
    };

    const allocParticle = (): ParticleSlot => {
      for (let i = 0; i < MAX_PARTICLE_POOL; i += 1) {
        const idx = (particleCursor + i) % MAX_PARTICLE_POOL;
        if (!particles[idx]!.active) {
          particleCursor = (idx + 1) % MAX_PARTICLE_POOL;
          return particles[idx]!;
        }
      }
      const fallback = particles[particleCursor]!;
      particleCursor = (particleCursor + 1) % MAX_PARTICLE_POOL;
      return fallback;
    };

    const allocRing = (): RingSlot => {
      for (let i = 0; i < MAX_RING_POOL; i += 1) {
        const idx = (ringCursor + i) % MAX_RING_POOL;
        if (!rings[idx]!.active) {
          ringCursor = (idx + 1) % MAX_RING_POOL;
          return rings[idx]!;
        }
      }
      const fallback = rings[ringCursor]!;
      ringCursor = (ringCursor + 1) % MAX_RING_POOL;
      return fallback;
    };

    const renderFrame = (nowMs: number) => {
      rafId = null;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        lastFrameMs = 0;
        return;
      }

      const cfg = getQualityConfig(qualityRef.current);
      if (!cfg.enableParticles && !activeAllowTearInLite) {
        clearAllActive();
        return;
      }

      const rawDt = lastFrameMs === 0 ? 16 : nowMs - lastFrameMs;
      const dtMs = Math.min(MAX_DELTA_MS, Math.max(1, rawDt));
      const dtSec = dtMs / 1000;
      lastFrameMs = nowMs;

      const ctx = getCtx();
      if (!ctx) {
        clearAllActive();
        return;
      }

      ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
      ctx.clearRect(0, 0, widthCss, heightCss);
      hasDrawn = true;

      let aliveCount = 0;

      // 1. 扩散光环 pass
      for (let i = 0; i < MAX_RING_POOL; i += 1) {
        const r = rings[i]!;
        if (!r.active) continue;
        r.ageMs += dtMs;
        if (r.ageMs >= r.lifeMs) {
          r.active = false;
          continue;
        }
        aliveCount += 1;
        const t = r.ageMs / r.lifeMs;
        const easeOut = 1 - Math.pow(1 - t, 3);
        const radius = Math.max(8, r.maxRadius * easeOut);
        const alpha = Math.max(0, 1 - t);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = Math.max(1, r.strokeWidth * (1 - t * 0.45));
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2. 粒子 pass
      const dragFrameScale = dtMs / 16.6667;
      for (let i = 0; i < MAX_PARTICLE_POOL; i += 1) {
        const p = particles[i]!;
        if (!p.active) continue;
        p.ageMs += dtMs;
        if (p.ageMs >= p.lifeMs) {
          p.active = false;
          continue;
        }
        aliveCount += 1;
        const dragFactor = Math.pow(p.drag, dragFrameScale);
        p.vx *= dragFactor;
        p.vy = p.vy * dragFactor + p.gravity * dtSec;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.rotation += p.vr * dtSec;

        const progress = p.ageMs / p.lifeMs;
        const alpha = progress < 0.15 ? progress / 0.15 : Math.max(0, 1 - (progress - 0.15) / 0.85);

        ctx.save();
        ctx.translate(p.x, p.y);
        if (p.shape === 'star4' || p.shape === 'star8') {
          const points = p.shape === 'star8' ? 8 : 4;
          const outerR = p.size * 0.5;
          const innerR = outerR * (points === 8 ? 0.36 : 0.3);
          ctx.rotate(p.rotation);

          if (p.hasGlow) {
            ctx.globalAlpha = alpha * 0.28;
            ctx.fillStyle = p.color;
            drawStarPolygon(ctx, points, outerR * 1.42, innerR * 1.42);
            ctx.fill();
          }

          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          drawStarPolygon(ctx, points, outerR, innerR);
          ctx.fill();
          if (p.strokeColor) {
            ctx.strokeStyle = p.strokeColor;
            ctx.lineWidth = 1.25;
            ctx.stroke();
          }

          ctx.globalAlpha = alpha * 0.72;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(1.1, outerR * 0.16), 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'rect') {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.rotate(p.rotation);
          ctx.fillRect(-p.size * 0.6, -p.size * 0.35, p.size * 1.2, p.size * 0.7);
        } else if (p.shape === 'diamond') {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.rotate(p.rotation + Math.PI / 4);
          ctx.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size);
          if (p.strokeColor) {
            ctx.strokeStyle = p.strokeColor;
            ctx.lineWidth = 1;
            ctx.strokeRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size);
          }
        } else {
          if (p.hasGlow) {
            ctx.globalAlpha = alpha * 0.3;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.9, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      ctx.globalAlpha = 1;

      if (aliveCount > 0 && typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        activeAllowTearInLite = false;
        stopLoop();
        clearCanvas();
      }
    };

    const ensureLoop = () => {
      if (rafId !== null || typeof window.requestAnimationFrame !== 'function') {
        return;
      }
      lastFrameMs = 0;
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const handleEmit = (payload: FxEmitPayload) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const quality = qualityRef.current;
      const cfg = getQualityConfig(quality);
      const isTearBurst = payload.kind === 'tear';
      if (!cfg.enableParticles && !isTearBurst) {
        return;
      }
      const spec = FX_PRESETS[payload.preset];
      if (!spec || spec.id === 'classic-none') {
        return;
      }

      syncCanvasSize();
      const ox = typeof payload.originX === 'number' && Number.isFinite(payload.originX)
        ? payload.originX
        : widthCss * 0.5;
      const oy = typeof payload.originY === 'number' && Number.isFinite(payload.originY)
        ? payload.originY
        : heightCss * 0.5;

      const count = isTearBurst
        ? quality === 'lite'
          ? 16
          : getScaledParticleCount(spec, quality)
        : getScaledParticleCount(spec, quality);

      if (isTearBurst && quality === 'lite') {
        activeAllowTearInLite = true;
      }

      if (count > 0 && spec.palette.length > 0) {
        const useThreeTierStarBurst = isTearBurst || payload.kind === 'legendary-reveal';
        const largeCount = useThreeTierStarBurst ? Math.max(2, Math.round(count * 0.25)) : 0;
        const midCount = useThreeTierStarBurst ? Math.max(4, Math.round(count * 0.4)) : 0;
        const smallCount = useThreeTierStarBurst ? Math.max(1, count - largeCount - midCount) : 0;
        const largeCutoff = largeCount;
        const midCutoff = largeCount + midCount;

        for (let i = 0; i < count; i += 1) {
          const slot = allocParticle();
          const baseColor = spec.palette[i % spec.palette.length]!;
          const isDarkObsidianChip = spec.id === 'dark-void-burst' && baseColor === '#18181b';

          slot.active = true;
          slot.ageMs = 0;
          slot.color = baseColor;
          slot.strokeColor = isDarkObsidianChip ? '#fbbf24' : '';

          if (useThreeTierStarBurst) {
            // 按大星芒(14~24px) / 中碎屑(6~12px) / 小星尘(3~5px) 分层，每层独立均匀扇形展开覆盖全撕口
            const isLarge = i < largeCutoff;
            const isMid = !isLarge && i < midCutoff;
            const localIdx = isLarge ? i : isMid ? i - largeCutoff : i - midCutoff;
            const tierTotal = isLarge ? largeCount : isMid ? midCount : smallCount;
            const tierT = tierTotal > 1 ? localIdx / (tierTotal - 1) : 0.5;
            const seamSpread = isTearBurst
              ? (tierT - 0.5) * 165 + (Math.random() - 0.5) * 20
              : (Math.random() - 0.5) * 24;
            const fanAngle =
              -Math.PI * 0.88 + tierT * Math.PI * 0.76 + (Math.random() - 0.5) * 0.22;
            slot.x = ox + seamSpread;
            slot.y = oy + (Math.random() - 0.5) * 14;

            if (isLarge) {
              // 大星芒：14px ~ 24px 四芒/八芒星，缓慢自转 + 柔光辉
              const speed = spec.speedMin * 0.9 + Math.random() * ((spec.speedMax - spec.speedMin) * 0.7);
              slot.vx = Math.cos(fanAngle) * speed;
              slot.vy = Math.sin(fanAngle) * speed - (isTearBurst ? 85 : 24);
              slot.size = 14 + Math.random() * 10;
              slot.rotation = Math.random() * Math.PI * 2;
              slot.vr = (Math.random() - 0.5) * 2.8;
              slot.lifeMs = (spec.particleDurationMs + 120) * (0.88 + Math.random() * 0.25);
              slot.gravity = spec.gravity * 0.72;
              slot.drag = spec.drag;
              slot.shape = localIdx % 3 === 0 ? 'star8' : 'star4';
              slot.hasGlow = quality !== 'lite';
            } else if (isMid) {
              // 中碎屑：6px ~ 12px 金属箔菱形/圆形光点，抛物线飞散
              const speed = spec.speedMin + Math.random() * (spec.speedMax - spec.speedMin);
              slot.vx = Math.cos(fanAngle) * speed;
              slot.vy = Math.sin(fanAngle) * speed - (isTearBurst ? 65 : 18);
              slot.size = 6 + Math.random() * 6;
              slot.rotation = Math.random() * Math.PI * 2;
              slot.vr = (Math.random() - 0.5) * 8;
              slot.lifeMs = spec.particleDurationMs * (0.82 + Math.random() * 0.3);
              slot.gravity = spec.gravity * 1.12;
              slot.drag = spec.drag;
              slot.shape = localIdx % 3 === 0 ? 'spark' : 'diamond';
              slot.hasGlow = false;
            } else {
              // 小星尘：3px ~ 5px 细密余晖
              const speed = spec.speedMin * 0.55 + Math.random() * ((spec.speedMax - spec.speedMin) * 0.65);
              slot.vx = Math.cos(fanAngle) * speed;
              slot.vy = Math.sin(fanAngle) * speed - (isTearBurst ? 35 : 12);
              slot.size = 3 + Math.random() * 2;
              slot.rotation = 0;
              slot.vr = 0;
              slot.lifeMs = (spec.particleDurationMs + 160) * (0.75 + Math.random() * 0.35);
              slot.gravity = spec.gravity * 0.45;
              slot.drag = 0.95;
              slot.shape = 'spark';
              slot.hasGlow = quality === 'ultra';
            }
          } else {
            const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
            const speed = spec.speedMin + Math.random() * (spec.speedMax - spec.speedMin);
            slot.x = ox + (Math.random() - 0.5) * 14;
            slot.y = oy + (Math.random() - 0.5) * 14;
            slot.vx = Math.cos(angle) * speed;
            slot.vy = Math.sin(angle) * speed;
            slot.size = spec.sizeMin + Math.random() * (spec.sizeMax - spec.sizeMin);
            slot.rotation = Math.random() * Math.PI * 2;
            slot.vr = (Math.random() - 0.5) * 9;
            slot.lifeMs = spec.particleDurationMs * (0.8 + Math.random() * 0.35);
            slot.gravity = spec.gravity;
            slot.drag = spec.drag;
            slot.shape = spec.shape;
            slot.hasGlow = false;
          }
        }
      }

      if (spec.enableShockwave && spec.ringDurationMs > 0) {
        const ring = allocRing();
        ring.active = true;
        ring.x = ox;
        ring.y = oy;
        ring.ageMs = 0;
        ring.lifeMs = spec.ringDurationMs;
        ring.maxRadius = Math.min(widthCss, heightCss) * spec.ringMaxRadiusFactor;
        ring.strokeWidth = spec.ringStrokeWidth;
        ring.color = spec.ringColor;

        if (isTearBurst && quality !== 'lite' && (spec.id === 'prism-burst' || spec.id === 'dark-void-burst')) {
          const innerRing = allocRing();
          innerRing.active = true;
          innerRing.x = ox;
          innerRing.y = oy;
          innerRing.ageMs = 0;
          innerRing.lifeMs = Math.round(spec.ringDurationMs * 0.78);
          innerRing.maxRadius = Math.min(widthCss, heightCss) * (spec.ringMaxRadiusFactor * 0.72);
          innerRing.strokeWidth = spec.ringStrokeWidth + 0.5;
          innerRing.color =
            spec.id === 'prism-burst' ? 'rgba(254, 240, 138, 0.92)' : 'rgba(255, 255, 255, 0.85)';
        }
      }

      if (count > 0 || spec.enableShockwave) {
        ensureLoop();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearAllActive();
      }
    };

    syncCanvasSize();
    const unsubFx = subscribeFx(handleEmit);
    window.addEventListener('resize', syncCanvasSize);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      unsubFx();
      window.removeEventListener('resize', syncCanvasSize);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      clearAllActive();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    const cfg = getQualityConfig(effectiveQuality);
    const cappedDpr = Math.min(window.devicePixelRatio || 1, cfg.dprCap);
    const w = window.innerWidth || 390;
    const h = window.innerHeight || 844;
    canvas.width = Math.max(1, Math.round(w * cappedDpr));
    canvas.height = Math.max(1, Math.round(h * cappedDpr));
    if (!cfg.enableParticles) {
      // 切至 lite 档时若画布已绘制过则清空
      try {
        if (canvas.width > 0 && canvas.height > 0 && typeof navigator !== 'undefined' && !/jsdom/i.test(navigator.userAgent)) {
          const ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
        }
      } catch {
        // 忽略无 2d context 环境
      }
    }
  }, [effectiveQuality]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="fx-canvas-stage"
      data-quality-tier={effectiveQuality}
      className="pointer-events-none fixed inset-0 z-[55]"
    />
  );
}
