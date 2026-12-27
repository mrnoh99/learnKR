// 획순 따라 쓰기. 획마다 점(체크포인트)을 차례로 지나가면 완성된다.

/** 꺾은선을 일정 간격의 점들로 바꾼다. */
export function resample(points, step = 4) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let k = 1; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  return out;
}

/** 손가락 위치에 따라 진행 위치를 앞으로만 옮긴다. 조금 건너뛰는 것은 봐준다. */
export function advance(dots, index, [x, y], tolerance = 11, lookahead = 3) {
  const dist = ([px, py]) => Math.hypot(px - x, py - y);
  const end = Math.min(dots.length - 1, index + lookahead);
  let best = -1, near = Infinity;
  for (let i = index; i <= end; i++) {
    const d = dist(dots[i]);
    near = Math.min(near, d);
    if (d <= tolerance) best = i;
  }
  if (best < 0) return index;
  // 손가락이 훨씬 뒤쪽 점 위에 있으면 순서를 건너뛴 것이므로 인정하지 않는다.
  for (let j = end + 1; j < dots.length; j++) if (dist(dots[j]) < near - 3) return index;
  return best + 1;
}

export function createTracer(canvas, strokes, { onStroke, onComplete }) {
  const g = canvas.getContext('2d');
  const paths = strokes.map((s) => resample(s));
  let stroke = 0, index = 0, drawing = false, demoT = null, raf = 0, dead = false, last = null;

  const line = (pts, color, width) => {
    if (!pts.length) return;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(...pts[0]);
    for (const p of pts) g.lineTo(p[0] + 0.01, p[1]);
    g.stroke();
  };

  function draw() {
    const size = canvas.clientWidth;
    if (!size) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size * dpr)) canvas.width = canvas.height = Math.round(size * dpr);
    g.setTransform(canvas.width / 100, 0, 0, canvas.width / 100, 0, 0);
    g.clearRect(0, 0, 100, 100);
    g.lineCap = g.lineJoin = 'round';
    paths.forEach((p) => line(p, '#e6e0f5', 11));
    paths.forEach((p, i) => {
      if (i < stroke) line(p, '#7c5cff', 11);
      else if (i === stroke) line(p.slice(0, index), '#7c5cff', 11);
    });
    if (stroke < paths.length) {
      const p = paths[stroke];
      g.setLineDash([1, 4]);
      line(p.slice(Math.max(0, index - 1)), '#9a8bd0', 1.2);
      g.setLineDash([]);
      const at = p[Math.min(index, p.length - 1)];
      g.fillStyle = '#ff7a59';
      g.beginPath();
      g.arc(at[0], at[1], 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.font = 'bold 6px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(stroke + 1), at[0], at[1] + 0.3);
      if (demoT !== null) {
        const d = p[Math.min(p.length - 1, Math.floor(demoT))];
        g.font = '12px sans-serif';
        g.fillText('👆', d[0] + 1, d[1] + 7);
      }
    }
  }

  function demo() {
    cancelAnimationFrame(raf);
    demoT = 0;
    const tick = () => {
      if (dead || demoT === null) return;
      demoT += 0.35;
      if (demoT > (paths[stroke]?.length ?? 0) + 8) demoT = null;
      draw();
      if (demoT !== null) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100];
  };

  function move(e) {
    if (!drawing || stroke >= paths.length) return;
    e.preventDefault();
    // 빠르게 그어도 중간이 끊기지 않게 이전 위치와의 사이를 잘게 나눠 확인한다.
    const to = point(e);
    for (const p of resample([last ?? to, to], 2)) index = advance(paths[stroke], index, p);
    last = to;
    if (index >= paths[stroke].length) {
      stroke++;
      index = 0;
      drawing = false;
      if (stroke === paths.length) { draw(); onComplete(); return; }
      onStroke(stroke);
      demo();
    }
    draw();
  }

  canvas.onpointerdown = (e) => {
    demoT = null;
    drawing = true;
    last = null;
    canvas.setPointerCapture?.(e.pointerId);
    move(e);
  };
  canvas.onpointermove = move;
  canvas.onpointerup = canvas.onpointercancel = () => { drawing = false; };

  const ro = new ResizeObserver(draw);
  ro.observe(canvas);
  draw();
  demo();

  return {
    demo,
    destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); },
  };
}
