/*
 * A breathing, threaded orb and an eight-petal bloom. Each strand carries
 * moving points. Only a small subset of nodes is tested for nearby links.
 * Both canvases share one visibility-gated clock, with area-based detail
 * and a 2x pixel cap. Reduced motion draws a fixed pose without a loop.
 */
(() => {
  const tau = Math.PI * 2;
  const { sin, cos } = Math;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  // Older browsers keep the inline artwork if they can't pause the scenes.
  if (!('IntersectionObserver' in window && 'ResizeObserver' in window)) return;

  const scenes = new Map();
  let frame = 0;
  let lastTime = 0;

  // Reuse the same distribution across resizes and theme changes.
  function particles(count) {
    let seed = 401;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    return Array.from({ length: count }, () => ({
      angle: random() * tau,
      distance: random(),
      speed: 0.025 + random() * 0.055,
      size: random() ** 3,
      phase: random() * tau
    }));
  }

  function size(scene) {
    const { canvas } = scene;
    const { width, height } = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    scene.scale = Math.min(width, height) * 0.45;
    scene.pixel = Math.max(0.72, scene.scale / 210);
    scene.detail = Math.min(1, Math.max(0.36, Math.sqrt(width * height / 290000)));
    scene.nodes = particles(Math.round(scene.detail * (scene.bloom ? 240 : 530)));
    scene.ratio = ratio;
  }

  function colors(scene) {
    const style = getComputedStyle(scene.canvas);
    const read = name => style.getPropertyValue('--' + name).trim();
    scene.ink = read('ink');
    scene.blue = read('azure');
    scene.coral = read('accent');

    // The accent tokens are six-digit hex, so the final pair sets opacity.
    const glow = scene.ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, scheme.matches ? scene.ink : scene.coral);
    glow.addColorStop(0.18, scene.coral);
    glow.addColorStop(0.19, scene.coral + '88');
    glow.addColorStop(0.46, scene.coral + '37');
    glow.addColorStop(1, scene.coral + '00');
    scene.glow = glow;
  }

  function dot(ctx, x, y, radius) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, tau);
    ctx.fill();
  }

  // A localized bend in the whole surface keeps points on their threads.
  function bend(scene, x, y) {
    const pointer = scene.pointer;
    if (pointer.strength < 0.001 && pointer.age > 2) return 0;
    const dx = x - pointer.x;
    const dy = y - pointer.y;
    const d2 = dx * dx + dy * dy;
    const pull = pointer.strength * 0.32 / (1 + 15 * d2);
    if (pointer.age > 2) return pull;
    const front = Math.sqrt(d2) - pointer.age * 1.25;
    return pull - 0.09 * (1 - pointer.age / 2) * Math.exp(-36 * front * front);
  }

  function strands(scene, t, breath) {
    const { ctx, scale, detail, pixel, bloom, coral, blue, ink } = scene;
    const layers = Math.round((bloom ? 58 : 90) * (0.36 + 0.64 * detail));
    const steps = bloom ? 168 : detail > 0.7 ? 120 : 90;
    const twist = 0.4 * sin(t * 0.22) + 0.26 * breath;
    const turn = bloom ? 0.2 + t * 0.031 : -0.38 + 0.12 * sin(t * 0.13);
    const turnX = cos(turn);
    const turnY = sin(turn);
    const tilt = 0.52 + 0.09 * sin(t * 0.27);
    const flatten = Math.sqrt(1 - tilt * tilt);
    ctx.lineWidth = pixel * 0.82;

    for (let i = 0; i < layers; i++) {
      const v = i / layers * tau;
      const light = cos(v + t * 0.17);
      const depth = cos(v);
      const petalShift = sin(v) * (2.8 + 0.32 * breath);
      const warm = cos(v + 0.6) > 0.74;
      const color = warm ? coral : (bloom || sin(v) > 0 ? blue : ink);
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.globalAlpha = 0.58 + 0.28 * light;
      const start = t * (0.065 + 0.018 * depth) + i * 2.4;
      const spread = sin(3 * v + t * 0.17);
      ctx.beginPath();
      for (let j = 0; j <= steps; j++) {
        // Advancing the sampling phase moves the beads along closed curves.
        const u = tau * j / steps + start;
        let x, y;
        if (bloom) {
          const petal = 0.5 + 0.5 * cos(8 * u + petalShift);
          const r = 0.21 + 0.1 * depth + (0.44 + 0.24 * depth) * petal;
          x = r * cos(u + turn);
          y = r * sin(u + turn);
        } else {
          // Project a twisted torus. The changing cross section brings
          // alternating bundles forward and behind the open center.
          const a = v + 2 * u + 0.85 * sin(3 * u + t * 0.16) + twist;
          const r = 0.665 + 0.275 * cos(a) + 0.055 * spread + 0.04 * sin(3 * u - t * 0.18);
          const px = r * cos(u);
          const py = flatten * r * sin(u) + tilt * 0.32 * sin(a + 0.35 * spread);
          x = px * turnX - py * turnY;
          y = px * turnY + py * turnX;
        }
        const force = bend(scene, x, y);
        x = scale * (x + (scene.pointer.x - x) * force);
        y = scale * (y + (scene.pointer.y - y) * force);
        ctx.lineTo(x, y);
        if (j % 3 === 0 && j < steps) {
          const d = pixel * (1.35 + 0.45 * sin(j * 17 + i));
          ctx.fillRect(x - d / 2, y - d / 2, d, d);
        }
      }
      ctx.globalAlpha = (warm ? 0.40 : 0.31) * (0.8 + 0.2 * light);
      ctx.stroke();
    }
  }

  function network(scene, t) {
    const { ctx, nodes, scale, pixel, bloom, blue, ink, coral } = scene;
    const count = bloom ? 0 : Math.round(scene.detail * 105);
    ctx.lineWidth = 0.8 * pixel;
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i];
      const a = p.angle + t * p.speed;
      const r = 0.41 + 0.86 * p.distance + 0.07 * sin(t * 0.4 + p.phase);
      let x = r * cos(a);
      let y = r * sin(a);
      x += 0.36 * x * p.distance;
      y = 0.82 * y - 0.22 * x;
      const force = bend(scene, x, y);
      p.x = x + (scene.pointer.x - x) * force;
      p.y = y + (scene.pointer.y - y) * force;
      p.opacity = Math.max(0, Math.min(1, (1.08 - Math.abs(y)) * 7, (1.55 - Math.abs(x)) * 4));
      if (i >= count) {
        ctx.fillStyle = i % 4 === 0 ? coral : blue;
        ctx.globalAlpha = p.opacity * (0.35 + 0.25 * sin(p.phase + t * 0.6));
        dot(ctx, p.x * scale, p.y * scale, (0.55 + p.size * 1.4) * pixel);
        continue;
      }

      for (let j = 0; j < i; j++) {
        const q = nodes[j];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const proximity = 1 - (dx * dx + dy * dy) / 0.113;
        if (proximity <= 0) continue;
        const strength = p.opacity * q.opacity * proximity;
        ctx.strokeStyle = blue;
        ctx.globalAlpha = 0.48 * strength;
        ctx.beginPath();
        ctx.moveTo(p.x * scale, p.y * scale);
        ctx.lineTo(q.x * scale, q.y * scale);
        ctx.stroke();
        const pulse = (t * 0.65 + p.phase + q.phase) % 7;
        if (pulse < 1) {
          ctx.fillStyle = coral;
          ctx.globalAlpha = strength * sin(pulse * Math.PI);
          dot(ctx, (p.x + dx * pulse) * scale, (p.y + dy * pulse) * scale, pixel * 2);
        }
      }
      ctx.fillStyle = i % 3 === 0 ? coral : ink;
      ctx.globalAlpha = p.opacity * (0.72 + 0.22 * sin(p.phase + t));
      dot(ctx, p.x * scale, p.y * scale, pixel * (1.1 + p.size * 2.6));
    }
  }

  function orbits(scene, t) {
    const { ctx } = scene;
    ctx.save();
    ctx.lineWidth = 0.82 * scene.pixel;
    ctx.rotate(-0.34 + 0.07 * sin(t * 0.19));
    for (let i = 0; i < 2; i++) {
      const a = t * 0.13 + (i ? 3.7 : 0.39);
      const rx = scene.scale * (1.44 - 0.11 * i);
      const ry = scene.scale * (0.47 + 0.1 * i);
      ctx.strokeStyle = ctx.fillStyle = i ? scene.blue : scene.coral;
      ctx.globalAlpha = 0.40;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, tau);
      ctx.stroke();
      ctx.globalAlpha = 1;
      dot(ctx, rx * cos(a), ry * sin(a), 4 * scene.pixel);
      ctx.rotate(0.12);
    }
    ctx.restore();
  }

  function draw(scene) {
    const { canvas, ctx, ratio, bloom } = scene;
    if (!scene.scale) return;
    const t = motion.matches ? 0 : scene.time;
    const breath = sin(t * tau / (bloom ? 8 : 7));
    const zoom = ratio * (1 + 0.046 * breath);
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(zoom, 0, 0, zoom, canvas.width / 2, canvas.height / 2);

    strands(scene, t, breath);
    if (!bloom) orbits(scene, t);
    network(scene, t);

    const radius = scene.scale * 0.27;
    ctx.scale(radius, radius);
    ctx.globalAlpha = 1;
    ctx.fillStyle = scene.glow;
    dot(ctx, 0, 0, 1);

    if (!scene.rendered) {
      canvas.parentElement.classList.add('rendered');
      scene.rendered = true;
    }
  }

  function tick(now) {
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0;
    lastTime = now;
    for (const scene of scenes.values()) {
      if (!scene.visible) continue;
      const p = scene.pointer;
      p.age += dt;
      p.strength += (p.target - p.strength) * (1 - Math.exp(-5 * dt));
      scene.time += dt;
      draw(scene);
    }
    frame = requestAnimationFrame(tick);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    lastTime = 0;
    if (document.hidden) return;
    for (const scene of scenes.values()) {
      if (!scene.visible) continue;
      if (motion.matches) {
        scene.pointer.strength = 0;
        scene.pointer.age = Infinity;
        draw(scene);
      } else {
        frame = requestAnimationFrame(tick);
        break;
      }
    }
  }

  const visibility = new IntersectionObserver(entries => {
    for (const entry of entries) scenes.get(entry.target).visible = entry.isIntersecting;
    refresh();
  });
  const resize = new ResizeObserver(entries => {
    for (const entry of entries) size(scenes.get(entry.target));
    refresh();
  });

  for (const canvas of document.querySelectorAll('.field canvas, .bloom canvas')) {
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    const bloom = canvas.parentElement.classList.contains('bloom');
    const pointer = { x: 0, y: 0, strength: 0, target: 0, age: Infinity };
    const scene = { canvas, ctx, bloom, pointer, time: 0, visible: false };
    scenes.set(canvas, scene);
    colors(scene);
    resize.observe(canvas);
    visibility.observe(canvas);
    if (bloom) continue;

    function locate(event) {
      const rect = canvas.getBoundingClientRect();
      pointer.x = (event.clientX - rect.left - rect.width / 2) / scene.scale;
      pointer.y = (event.clientY - rect.top - rect.height / 2) / scene.scale;
    }
    canvas.addEventListener('pointermove', event => {
      if (motion.matches || event.pointerType === 'touch') return;
      locate(event);
      pointer.target = 1;
    });
    canvas.addEventListener('pointerleave', () => { pointer.target = 0; });
    canvas.addEventListener('pointerup', event => {
      if (motion.matches) return;
      locate(event);
      pointer.age = 0;
    });
  }

  document.addEventListener('visibilitychange', refresh);
  motion.addEventListener('change', refresh);
  scheme.addEventListener('change', () => {
    scenes.forEach(colors);
    refresh();
  });
})();
