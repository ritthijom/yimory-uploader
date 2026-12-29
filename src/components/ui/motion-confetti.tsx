import { useEffect, useRef, useState } from 'react';

const COLORS = [
  '#26ccff',
  '#a25afd',
  '#ff5e7e',
  '#88ff5a',
  '#fcff42',
  '#ffa62d',
  '#ff36ff',
  '#E28971',
  '#F7B538',
];
const SHAPES = ['circle', 'rect', 'rect', 'strip', 'strip'] as const;
const KEYFRAME_COUNT = 40;
const POP_WINDOW = 0.08;

type ParticleShape = (typeof SHAPES)[number];

interface Particle {
  keyframes: { transform: string[]; opacity: number[] };
  duration: number;
  size: number;
  color: string;
  shape: ParticleShape;
}

interface Burst {
  id: number;
  particles: Particle[];
}

function buildKeyframes({
  angle,
  startVelocity,
  decay,
  gravity,
  drift,
  wobbleSpeed,
  wobbleOffset,
  size,
  ticks,
  tiltRotations,
  rotation,
}: {
  angle: number;
  startVelocity: number;
  decay: number;
  gravity: number;
  drift: number;
  wobbleSpeed: number;
  wobbleOffset: number;
  size: number;
  ticks: number;
  tiltRotations: number;
  rotation: number;
}) {
  const transforms: string[] = [];
  const opacities: number[] = [];
  let velocity = startVelocity;
  let x = 0;
  let y = 0;
  let wobble = wobbleOffset;
  let tick = 0;

  for (let i = 0; i <= KEYFRAME_COUNT; i++) {
    const t = i / KEYFRAME_COUNT;
    if (i > 0) {
      const targetTick = Math.round((i * ticks) / KEYFRAME_COUNT);
      while (tick < targetTick) {
        x += Math.cos(angle) * velocity + drift;
        y += Math.sin(angle) * velocity + gravity * 3;
        velocity *= decay;
        wobble += wobbleSpeed;
        tick++;
      }
    }
    const translateX = i === 0 ? 0 : x + Math.cos(wobble) * 15 * size;
    const translateY = y;
    let scale: number;
    if (t < POP_WINDOW * 0.6) scale = (t / (POP_WINDOW * 0.6)) * 1.15;
    else if (t < POP_WINDOW) scale = 1.15 - ((t - POP_WINDOW * 0.6) / (POP_WINDOW * 0.4)) * 0.15;
    else scale = 1;
    const tilt = tiltRotations * 360 * t;
    let opacity: number;
    if (t <= 0.5) opacity = 1;
    else if (t <= 0.8) opacity = 1 - ((t - 0.5) / 0.3) * 0.5;
    else opacity = 0.5 - ((t - 0.8) / 0.2) * 0.5;

    transforms.push(
      `translate(${translateX}px, ${translateY}px) scale(${scale}) rotateY(${tilt}deg) rotate(${rotation}deg)`,
    );
    opacities.push(opacity);
  }

  return { transform: transforms, opacity: opacities };
}

function ParticleDot({ particle }: { particle: Particle }) {
  const ref = useRef<HTMLDivElement>(null);
  const { keyframes, duration, size, color, shape } = particle;
  const width = shape === 'strip' ? size * 0.3 : shape === 'rect' ? size * 0.7 : size;
  const height = shape === 'strip' ? size * 2 : size;
  const radius = shape === 'circle' ? '50%' : shape === 'strip' ? size * 0.12 : 2;

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') return;
    const anim = el.animate(keyframes, {
      duration: duration * 1000,
      easing: 'linear',
      fill: 'forwards',
    });
    return () => anim.cancel();
  }, [keyframes, duration]);

  return (
    <div
      ref={ref}
      style={{
        position: 'absolute',
        width,
        height,
        borderRadius: radius,
        backgroundColor: color,
        willChange: 'transform, opacity',
        pointerEvents: 'none',
      }}
    />
  );
}

interface MotionConfettiOverlayProps {
  active: boolean;
  particleCount?: number;
  startVelocity?: number;
  spread?: number;
  decay?: number;
  gravity?: number;
  duration?: number;
  size?: number;
}

export function MotionConfettiOverlay({
  active,
  particleCount = 75,
  startVelocity = 26,
  spread = 140,
  decay = 0.92,
  gravity = 0.9,
  duration = 2.8,
  size = 1.05,
}: MotionConfettiOverlayProps) {
  const [bursts, setBursts] = useState<Burst[]>([]);
  const nextId = useRef(0);

  useEffect(() => {
    if (!active) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timers: number[] = [];

    const fire = (count: number, vel: number, spr: number) => {
      const id = nextId.current++;
      const ticks = Math.round(duration * 60);
      const particles: Particle[] = Array.from({ length: count }, () => {
        const spreadRad = spr * (Math.PI / 180);
        const angle = -Math.PI / 2 + (0.5 * spreadRad - Math.random() * spreadRad);
        const velocity = vel * 0.45 + Math.random() * vel;
        return {
          keyframes: buildKeyframes({
            angle,
            startVelocity: velocity,
            decay,
            gravity,
            drift: (Math.random() - 0.5) * 0.6,
            wobbleSpeed: Math.min(0.11, Math.random() * 0.1 + 0.05),
            wobbleOffset: Math.random() * 10,
            size,
            ticks,
            tiltRotations: 2 + Math.random() * 4,
            rotation: Math.random() * 360,
          }),
          duration,
          size: 6 * size + Math.random() * 6 * size,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          shape: SHAPES[Math.floor(Math.random() * SHAPES.length)],
        };
      });

      setBursts((current) => [...current, { id, particles }]);
      const cleanup = window.setTimeout(() => {
        setBursts((current) => current.filter((b) => b.id !== id));
      }, (duration + 0.5) * 1000);
      timers.push(cleanup);
    };

    // ยิงสายรุ้ง 2 ระลอกให้ดูสนุกและมีมิติ
    fire(particleCount, startVelocity, spread);
    const secondWave = window.setTimeout(() => {
      fire(Math.round(particleCount * 0.6), startVelocity * 0.85, spread * 1.1);
    }, 350);
    timers.push(secondWave);

    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [active, particleCount, startVelocity, spread, decay, gravity, duration, size]);

  if (bursts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center overflow-hidden"
      aria-hidden="true"
    >
      <div className="relative h-0 w-0">
        {bursts.map((burst) => (
          <div key={burst.id} className="absolute left-0 top-0">
            {burst.particles.map((particle, index) => (
              <ParticleDot key={index} particle={particle} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default MotionConfettiOverlay;
