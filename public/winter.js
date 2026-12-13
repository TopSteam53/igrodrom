// Праздничное оформление каталога с 1 декабря по 14 января по местному времени.
(() => {
  const today = new Date();
  const inSeason = today.getMonth() === 11 || (today.getMonth() === 0 && today.getDate() <= 14);
  const header = document.querySelector('.home-header, .pg-header');
  const logo = header?.querySelector('.home-logo, .pg-logo');
  if (!inSeason || !logo || header.querySelector('.pg-winter')) return;

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const key = 'pg.winter.snow';
  let preference;
  try { preference = localStorage.getItem(key); } catch {}
  const strip = document.createElement('div');
  strip.className = 'pg-winter';
  strip.innerHTML = `
    <div class="pg-lights" aria-hidden="true"></div>
    <button type="button" class="pg-snow-switch" aria-label="Снег">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 1v22M9 3l3 3 3-3M9 21l3-3 3 3M2.5 6.5l19 11M3 10.5l4-1-1-4M18 18.5l-1-4 4-1M2.5 17.5l19-11M6 18.5l1-4-4-1M21 10.5l-4-1 1-4"/>
      </svg>Снег<i></i>
    </button>`;
  header.prepend(strip);
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      document.body.style.setProperty('--pg-header-offset', (header.offsetHeight + 8) + 'px');
    }).observe(header);
  }
  logo.insertAdjacentHTML('beforeend', `<svg class="pg-santa" aria-hidden="true" viewBox="0 0 44 36">
    <path d="M6 22Q14-1 30 3Q40 5 39 19L32 14 33 25Z" fill="#ee3648"/>
    <path d="M29 9Q29 19 14 23L33 25 32 14 39 19Q35 10 29 9" fill="#b9213a"/>
    <path d="M11 18Q17 5 29 5Q17 10 16 17Z" fill="#ff7980"/>
    <g fill="#fff" stroke="#bfd7e2" stroke-width="1"><rect x="3" y="20" width="33" height="9" rx="4.5"/><circle cx="38" cy="19" r="5"/></g>
  </svg>`);
  const bulbColors = ['#ffc865','#ff6478','#75eaca','#89caff','#ffd986','#bb98ff'];
  const bulbs = Array.from({length: 8}, (_, i) => {
    const x = 14 + i*30;
    const t = x/240;
    const y = 2 + 47*t*(1-t);
    return `<g transform="translate(${x} ${y}) rotate(${(t-.5)*36})">
      <path d="M-2 0h4v5h-4z" fill="#507478"/>
      <ellipse cx="0" cy="8" rx="3.3" ry="5" fill="${bulbColors[i%6]}" style="color:${bulbColors[i%6]};--delay:-${i*.69}s"/>
      <ellipse cx="-1" cy="7" rx=".8" ry="2" fill="white" opacity=".8"/>
    </g>`;
  }).join('');
  const lights = strip.querySelector('.pg-lights');
  const segment = `<svg width="240" height="34" viewBox="0 0 240 34"><path d="M0 2Q120 25.5 240 2" fill="none" stroke="#547b71" stroke-width="1.6"/>${bulbs}</svg>`;

  const button = strip.querySelector('button');
  const canvas = document.createElement('canvas');
  canvas.className = 'pg-snowfall';
  canvas.setAttribute('aria-hidden','true');
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  let width, height, flakes, frame = 0, last = 0;
  let enabled = false;

  function resize() {
    width = innerWidth;
    height = innerHeight;
    const count = Math.ceil(width/240);
    if (lights.childElementCount !== count) lights.innerHTML = segment.repeat(count);
    if (!enabled) return;
    const ratio = Math.min(1.5, devicePixelRatio || 1);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    flakes = Array.from({length:Math.min(135,Math.ceil(width*height/7700))}, () => ({
      x: Math.random()*width, y: Math.random()*height,
      r: .7+Math.random()*1.9, phase: Math.random()*6.28
    }));
  }
  function draw(time) {
    frame = requestAnimationFrame(draw);
    if (time-last < 32) return;
    const dt = Math.min(.09,(time-last)/1000);
    last = time;
    ctx.clearRect(0,0,width,height);
    ctx.fillStyle = '#e5f7ff';
    for (const f of flakes) {
      f.y += dt*(12+f.r*14);
      f.x += dt*(6+Math.sin(time*.00085+f.phase)*14);
      if (f.y>height+4) { f.y=-4; f.x=Math.random()*width; }
      if (f.x>width+4) f.x=-4;
      ctx.globalAlpha = .16+f.r*.17;
      ctx.beginPath();
      if (f.r > 2.43) {
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.phase + time * .00024);
        ctx.strokeStyle = '#e5f7ff';
        ctx.lineWidth = 1.15;
        for (let i=0; i<6; i++) {
          ctx.moveTo(0,0); ctx.lineTo(0,6);
          ctx.moveTo(-2,4.6); ctx.lineTo(0,3); ctx.lineTo(2,4.6);
          ctx.rotate(Math.PI/3);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.arc(f.x,f.y,f.r,0,Math.PI*2);
        ctx.fill();
      }
    }
  }
  function sync() {
    cancelAnimationFrame(frame);
    enabled = !!ctx && !motion.matches && preference !== 'off';
    button.hidden = !ctx || motion.matches;
    button.setAttribute('aria-pressed',String(enabled));
    button.title = enabled ? 'Выключить снег' : 'Включить снег';
    canvas.hidden = !enabled || document.hidden;
    resize();
    if (!canvas.hidden) frame = requestAnimationFrame(draw);
  }
  button.addEventListener('click', () => {
    preference = enabled ? 'off' : 'on';
    try { localStorage.setItem(key,preference); } catch {}
    sync();
  });
  window.addEventListener('resize',resize);
  document.addEventListener('visibilitychange',sync);
  motion.addEventListener('change',sync);
  sync();
})();
