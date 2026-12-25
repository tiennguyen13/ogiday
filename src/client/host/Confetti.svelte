<script lang="ts">
  import { reducedMotion } from '../ui/motion.ts';

  const COUNT = 160;
  const LIFE_MS = 5000;
  /** Màn hình 4K ở tỉ lệ 2 cần tới 33 triệu điểm ảnh mỗi khung hình; giấy nhỏ không cần nét vậy. */
  const MAX_PIXELS = 4_000_000;

  /** Bắn một đợt pháo giấy rồi dừng hẳn, không để vòng lặp chạy ngầm. */
  function burst(canvas: HTMLCanvasElement): (() => void) | undefined {
    const context = canvas.getContext('2d');
    if (!context || reducedMotion()) return;
    const style = getComputedStyle(canvas);
    const colors = ['--coral', '--sun', '--mint', '--sky', '--ink'].map((c) => style.getPropertyValue(c));
    const width = innerWidth;
    const height = innerHeight;
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height)));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.scale(ratio, ratio);

    const random = (min: number, max: number) => min + Math.random() * (max - min);
    const pieces = Array.from({ length: COUNT }, (_, i) => {
      const left = i % 2 === 0;
      return {
        x: left ? 0 : width,
        y: height * 0.75,
        vx: random(0.15, 0.75) * width * (left ? 1 : -1),
        vy: -random(0.7, 1.5) * height,
        size: random(8, 18),
        angle: random(0, Math.PI * 2),
        spin: random(-6, 6),
        color: colors[i % colors.length] ?? 'black',
        round: i % 3 === 0,
      };
    });

    let frame = 0;
    let last = performance.now();
    const start = last;
    const draw = (now: number) => {
      // Giới hạn bước thời gian để giấy không nhảy xa khi máy khựng lại.
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const age = now - start;
      context.clearRect(0, 0, width, height);
      if (age > LIFE_MS) return;
      context.globalAlpha = Math.min(1, (LIFE_MS - age) / 1000);
      for (const p of pieces) {
        p.vy += 1.4 * height * dt;
        p.vx *= 1 - 0.9 * dt;
        // Sức cản khiến giấy rơi chậm đều, như giấy thật.
        p.vy = Math.min(p.vy, height * 0.35);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;
        context.save();
        context.translate(p.x, p.y);
        context.rotate(p.angle);
        context.fillStyle = p.color;
        if (p.round) {
          context.beginPath();
          context.arc(0, 0, p.size / 2, 0, Math.PI * 2);
          context.fill();
        } else context.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        context.restore();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }
</script>

<canvas aria-hidden="true" {@attach burst}></canvas>

<style>
  canvas {
    position: fixed;
    inset: 0;
    z-index: 2;
    inline-size: 100%;
    block-size: 100%;
    pointer-events: none;
  }
</style>
