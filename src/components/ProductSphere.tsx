import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, ShieldCheck } from 'lucide-react';

const SOURCES = ['/images/eri-stole.jpg', '/images/orthodox-tea.jpg', '/images/muga-bag.jpg', '/images/green-tea.jpg'];
const POINTS = Array.from({ length: 48 }, (_, i) => {
  const y = 1 - 2 * (i + 0.5) / 48;
  const radius = Math.sqrt(1 - y * y);
  const phi = i * Math.PI * (3 - Math.sqrt(5));
  return { x: Math.cos(phi) * radius, y, z: Math.sin(phi) * radius, i };
});

/** Decorative, local-image-only visual. Never reads seller or payment data. */
export const ProductSphere: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const pausedRef = useRef(paused);
  const wakeRef = useRef<() => void>(() => {});

  useEffect(() => {
    pausedRef.current = paused;
    wakeRef.current();
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let width = 0, height = 0, frame = 0, disposed = false, inView = true;
    let angle = 0.5, last = 0, hoverX = 0, hoverY = 0;
    const images = SOURCES.map(src => { const img = new Image(); img.decoding = 'async'; img.src = src; return img; });

    const draw = () => {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);
      const r = Math.min(width * 0.34, height * 0.37);
      const cx = width * 0.5, cy = height * 0.49, rot = angle + hoverX, tilt = -0.13 + hoverY;
      const projected = POINTS.map(p => {
        const x = p.x * Math.cos(rot) + p.z * Math.sin(rot);
        const z = -p.x * Math.sin(rot) + p.z * Math.cos(rot);
        return { x, y: p.y * Math.cos(tilt) - z * Math.sin(tilt), z: p.y * Math.sin(tilt) + z * Math.cos(tilt), i: p.i };
      }).sort((a, b) => a.z - b.z);
      for (const p of projected) {
        const scale = 1 + p.z * 0.22;
        const w = Math.min(50, Math.max(36, width * 0.102)) * scale, h = w * 1.29;
        ctx.save();
        ctx.translate(cx + p.x * r * scale, cy + p.y * r * scale);
        ctx.rotate(p.x * 0.12);
        ctx.scale(0.5 + 0.5 * Math.abs(p.z), 1);
        ctx.globalAlpha = 0.38 + (p.z + 1) * 0.31;
        ctx.shadowColor = '#00000030'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 6;
        ctx.fillStyle = '#e8ede5'; ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.shadowColor = 'transparent';
        if (p.i % 7 === 0) {
          ctx.fillStyle = ['#153e30', '#1d5b43', '#203a30'][p.i % 3]; ctx.fillRect(-w / 2, -h / 2, w, h);
          ctx.fillStyle = '#e3f7e7'; ctx.font = `${w * 0.14}px Georgia`; ctx.textAlign = 'center';
          ctx.fillText(['ROOTED', 'haatstack', 'SLOW MADE'][p.i % 3], 0, -1);
          ctx.font = `${w * 0.075}px Arial`; ctx.fillText('SAMPLE STORE', 0, 12);
        } else {
          const img = images[p.i % images.length];
          if (img.complete && img.naturalWidth) {
            const iw = w - 6, ih = h - 18, ratio = Math.max(iw / img.naturalWidth, ih / img.naturalHeight);
            const sw = iw / ratio, sh = ih / ratio;
            ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, -w / 2 + 3, -h / 2 + 3, iw, ih);
          }
          ctx.fillStyle = '#39524b'; ctx.font = `${w * 0.075}px Arial`; ctx.textAlign = 'left';
          ctx.fillText(['WOVEN STORIES', 'DAILY RITUALS', 'CRAFTED DETAILS', 'A FRESH CHAPTER'][p.i % 4], -w / 2 + 5, h / 2 - 6);
        }
        ctx.restore();
      }
    };
    const tick = (now: number) => {
      frame = 0;
      if (disposed || !inView || document.hidden) { last = 0; return; }
      if (!last || now - last >= 32) {
        if (!pausedRef.current && last) angle += Math.min(now - last, 64) * 0.00010;
        last = now; draw();
      }
      if (!pausedRef.current) frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (disposed || !inView || document.hidden) return;
      draw();
      if (!frame && !pausedRef.current) { last = 0; frame = requestAnimationFrame(tick); }
    };
    wakeRef.current = wake;
    const resize = () => {
      const rect = canvas.getBoundingClientRect(); width = rect.width; height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); wake();
    };
    const ro = new ResizeObserver(resize); ro.observe(canvas);
    const io = new IntersectionObserver(entries => {
      inView = entries[0]?.isIntersecting ?? false;
      if (!inView) { cancelAnimationFrame(frame); frame = 0; last = 0; } else wake();
    }); io.observe(canvas);
    const move = (e: PointerEvent) => {
      if (pausedRef.current || e.pointerType === 'touch') return;
      const rect = canvas.getBoundingClientRect(); hoverX = ((e.clientX - rect.left) / rect.width - 0.5) * 0.2;
      hoverY = ((e.clientY - rect.top) / rect.height - 0.5) * 0.15;
    };
    const leave = () => { hoverX = 0; hoverY = 0; wake(); };
    const visibility = () => {
      if (document.hidden) { cancelAnimationFrame(frame); frame = 0; last = 0; } else wake();
    };
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const reducedChange = () => { if (mq.matches) setPaused(true); };
    mq.addEventListener('change', reducedChange);
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerleave', leave);
    document.addEventListener('visibilitychange', visibility);
    images.forEach(img => { img.onload = wake; img.onerror = wake; });
    resize();
    return () => {
      disposed = true; cancelAnimationFrame(frame); ro.disconnect(); io.disconnect(); wakeRef.current = () => {};
      canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerleave', leave);
      document.removeEventListener('visibilitychange', visibility); mq.removeEventListener('change', reducedChange);
      images.forEach(img => { img.onload = null; img.onerror = null; });
    };
  }, []);

  return <div className="hs-product-sphere">
    <p className="hs-sphere-eyebrow">A world of independent brands</p>
    <div className="hs-sphere-halo" aria-hidden="true" />
    <canvas ref={canvasRef} role="img" aria-label="Sphere of sample tea, textile and craft storefront cards">Sample tea, textile and craft storefront cards.</canvas>
    <div className="hs-sphere-caption"><span className="hs-sphere-icon"><ShieldCheck size={18} aria-hidden="true" /></span><div><strong>Your products. A whole new perspective.</strong><small>Sample storefronts · Sample imagery · No real payments</small></div></div>
    <button type="button" className="hs-sphere-toggle" aria-pressed={paused} onClick={() => setPaused(p => !p)}>{paused ? <Play size={11} aria-hidden="true" /> : <Pause size={11} aria-hidden="true" />}{paused ? 'Play motion' : 'Pause motion'}</button>
  </div>;
};
