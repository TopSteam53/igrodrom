// Winter artwork lives inside the scene, never over text or the playing field.
(() => {
  const header = document.querySelector('.home-header, .pg-header');
  if (!header) return;
  const sync = () => document.body.style.setProperty('--pg-header-offset', (header.offsetHeight + 10) + 'px');
  sync();
  if ('ResizeObserver' in window) new ResizeObserver(sync).observe(header);
  else window.addEventListener('resize', sync);
})();
