// Реклама на странице игры. Игра просит её через SDK (sdk.ads.* или ysdk.adv.*),
// а показывает площадка — поэтому сеть подключается здесь один раз для всех игр.
//
// Сеть выбирается на сервере (.env → GET /api/config):
//   none   — рекламы нет: полноэкранная не показывается, награда выдаётся сразу;
//   test   — тестовая реклама, чтобы проверить всё до одобрения сети;
//   yandex — Рекламная сеть Яндекса (Ya.Context.AdvManager);
//   vk     — Рекламная сеть VK: баннер и полноэкранные блоки (за награду — отдельный полноэкранный блок);
//   google — Google H5 Games Ads (adBreak).
// Частота полноэкранной рекламы: первая пауза после firstDelay секунд в видимой игре,
// следующие показы ограничены fullscreenInterval секундами в той же вкладке.
(function () {
  const NONE = { provider: 'none', banner: 'none', fullscreenInterval: 300, firstDelay: 90 };
  const FULLSCREEN_STORAGE = 'gamely:last-fullscreen-ad';
  const SAFETY_MS = 90 * 1000; // если сеть не сообщила о закрытии, через это время игра продолжится
  const BANNER_WAIT_MS = 20 * 1000;
  const FULLSCREEN_LOAD_MS = 5000;
  const ENTRANCE_LOAD_MS = 2500;

  let config = NONE;
  const ready = fetch('/api/config')
    .then((r) => (r.ok ? r.json() : null))
    .then((c) => { if (c && c.ads) config = { ...NONE, ...c.ads }; })
    .catch(() => {});

  let playStarted = false;
  let visibleSince = null;
  let visiblePlayMs = 0;
  let lastFullscreen = null;
  let busy = false;
  let gameTracking = null;
  let floorAttempted = false;
  let activeFloor = null;

  function updatePlayVisibility() {
    if (!playStarted) return;
    const now = performance.now();
    if (document.hidden) {
      if (visibleSince !== null) visiblePlayMs += now - visibleSince;
      visibleSince = null;
    } else {
      visibleSince ??= now;
    }
  }
  document.addEventListener('visibilitychange', updatePlayVisibility);

  function recordFullscreen() {
    lastFullscreen = Date.now();
    try { window.sessionStorage.setItem(FULLSCREEN_STORAGE, String(lastFullscreen)); } catch {}
  }

  function recentFullscreen(now) {
    let latest = lastFullscreen;
    try {
      const stored = window.sessionStorage.getItem(FULLSCREEN_STORAGE);
      const timestamp = stored === null ? NaN : Number(stored);
      if (Number.isFinite(timestamp) && timestamp <= now && (latest === null || timestamp > latest)) latest = timestamp;
    } catch {}
    return latest !== null && now - latest < config.fullscreenInterval * 1000;
  }

  function beginActivity(provider, format) {
    const tracking = gameTracking;
    const recorded = new Set();
    function report(event) {
      if (recorded.has(event)) return;
      if (event === 'unconfirmed' && (recorded.has('shown') || recorded.has('no_fill'))) return;
      recorded.add(event);
      if (format === 'fullscreen' && event === 'shown') recordFullscreen();
      tracking?.report({ provider, format, event });
    }
    report('requested');
    return report;
  }

  function stopFloor() {
    if (!activeFloor) return;
    const stop = activeFloor;
    activeFloor = null;
    stop();
  }

  async function floor(eligible) {
    await ready;
    const blockId = config.yandex?.floorTouch;
    const space = Math.ceil(Math.max(window.screen?.height || 0, window.innerHeight) * .30);
    if (!blockId || config.banner !== 'yandex' || floorAttempted || busy || Date.now() < noAdsUntil ||
        !eligible() || !isTouch() || window.innerHeight - space < 360) return;
    floorAttempted = true;
    const root = document.documentElement;
    window.yaContextCb = window.yaContextCb || [];
    let manager;
    let report;
    let shown = false;
    const stop = () => {
      clearTimeout(timer);
      root.classList.remove('game-ad-floor');
      root.style.removeProperty('--game-ad-floor-space');
      try { manager?.destroy?.({ blockId }); } catch {}
    };
    const fail = (event) => {
      if (activeFloor !== stop) return;
      if (!shown) report?.(event);
      stopFloor();
    };
    const timer = setTimeout(() => fail('unconfirmed'), BANNER_WAIT_MS);
    activeFloor = stop;
    try {
      await loadScript('https://yandex.ru/ads/system/context.js', {}, BANNER_WAIT_MS);
      if (activeFloor !== stop) return;
      window.yaContextCb.push(() => {
        if (activeFloor !== stop || !eligible()) return fail('unconfirmed');
        manager = window.Ya?.Context?.AdvManager;
        if (!manager || (manager.getPlatform?.() || 'touch') !== 'touch') return fail('unconfirmed');
        report = beginActivity('yandex', 'banner');
        root.style.setProperty('--game-ad-floor-space', `${space}px`);
        root.classList.add('game-ad-floor');
        manager.render({
          blockId, type: 'floorAd', platform: 'touch',
          ...(gameTracking?.statId && { statId: gameTracking.statId }),
          onClose: () => fail('unconfirmed'),
          onError: (data) => { if (data?.type !== 'warning') fail('unconfirmed'); },
          onRender: (data) => {
            if (activeFloor !== stop || !['direct', 'rtb'].includes(data?.product)) return;
            shown = true;
            clearTimeout(timer);
            report('shown');
          },
        }, () => fail('no_fill'));
      });
    } catch { fail('unconfirmed'); }
  }

  const isTouch = () => matchMedia('(pointer: coarse)').matches || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  const loaded = {};
  function loadScript(src, attrs = {}, timeoutMs = 0) {
    loaded[src] ??= new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
      const cleanup = () => {
        clearTimeout(timer);
        s.onload = s.onerror = null;
      };
      const fail = () => {
        cleanup();
        s.remove();
        reject(new Error(`Не загрузился ${src}`));
      };
      const timer = timeoutMs ? setTimeout(fail, timeoutMs) : null;
      s.onload = () => { cleanup(); resolve(); };
      s.onerror = fail;
      document.head.append(s);
    }).catch((error) => {
      delete loaded[src];
      throw error;
    });
    return loaded[src];
  }
  // Обещание, которое гарантированно завершится: сеть может не вызвать ни один колбэк.
  function settle(run, timeoutMs = SAFETY_MS) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
      const t = setTimeout(() => finish(null), timeoutMs);
      try { run(finish); } catch { finish(null); }
    });
  }

  // ---------- тестовая реклама ----------
  function testOverlay({ rewarded }) {
    return new Promise((resolve) => {
      const SEC = 5;
      const el = document.createElement('div');
      el.className = 'ad-test';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Реклама');
      el.innerHTML = `<div class="ad-test-card"><span class="ad-test-label">Реклама, тестовый показ</span>
        <p class="ad-test-title">${rewarded ? 'Реклама за награду' : 'Полноэкранная реклама'}</p>
        <p class="ad-test-sub">Здесь будет реклама сети, когда её подключат. ${rewarded ? 'Досмотрите, чтобы получить награду.' : ''}</p>
        <button class="btn" type="button" disabled>Закрыть через ${SEC}</button></div>`;
      document.body.append(el);
      const btn = el.querySelector('button');
      let left = SEC;
      const tick = setInterval(() => {
        left -= 1;
        if (left > 0) { btn.textContent = `Закрыть через ${left}`; return; }
        clearInterval(tick);
        btn.disabled = false; btn.textContent = rewarded ? 'Получить награду' : 'Закрыть';
        btn.focus();
      }, 1000);
      // Закрыли раньше времени (Esc) — награды нет, как в настоящих сетях.
      const close = (watched) => { clearInterval(tick); el.remove(); removeEventListener('keydown', onKey); resolve(watched); };
      const onKey = (e) => { if (e.key === 'Escape') close(left <= 0); };
      addEventListener('keydown', onKey);
      btn.onclick = () => close(true);
    });
  }

  // ---------- свои вставки ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let catalog = null;

  // Свой баннер под игрой, когда у сети нет рекламы: другая игра каталога, а не пустая полоса.
  async function houseBanner(el) {
    catalog ??= fetch('/api/games').then((r) => r.json()).then((d) => d.games || []).catch(() => []);
    const here = decodeURIComponent(location.pathname.split('/game/')[1] || '');
    const pool = (await catalog).filter((g) => g.cover && g.slug && g.slug !== here);
    if (!pool.length) return null;
    const g = pool[Math.floor(Math.random() * pool.length)];
    const href = `/game/${encodeURIComponent(g.slug)}`;
    el.innerHTML = `<a class="ad-house-strip" href="${href}">
      <img src="/play/${encodeURIComponent(g.id)}/${encodeURIComponent(g.cover)}" alt="" loading="lazy">
      <span class="ad-house-strip-tx"><small>Gamely советует</small><b>${esc(g.title)}</b>${g.short_description ? `<span>${esc(g.short_description)}</span>` : ''}</span>
      <span class="btn primary sm">Играть</span></a>`;
    return 'recommendation';
  }

  // ---------- Рекламная сеть Яндекса ----------
  // Код блоков сверьте с кабинетом partner.yandex.ru: там показан точный вызов для каждого блока.
  async function yandexFullscreen(open, { platform = 'touch', eligible = () => true } = {}) {
    const blockId = platform === 'desktop' ? config.yandex.fullscreenDesktop : config.yandex.fullscreenTouch;
    window.yaContextCb = window.yaContextCb || [];
    let active = true;
    let shown = false;
    let report;
    let showTimer;
    try {
      await settle((finish) => {
        showTimer = setTimeout(finish, platform === 'desktop' ? ENTRANCE_LOAD_MS : FULLSCREEN_LOAD_MS);
        loadScript('https://yandex.ru/ads/system/context.js', {}, BANNER_WAIT_MS).then(() => {
          if (!active) return;
          window.yaContextCb.push(render);
        }).catch(() => finish());

        function render() {
          if (!active || document.hidden || !eligible()) return finish();
          try {
            const manager = window.Ya?.Context?.AdvManager;
            if (!manager || (manager.getPlatform?.() || (isTouch() ? 'touch' : 'desktop')) !== platform) return finish();
            report = beginActivity('yandex', 'fullscreen');
            const markShown = () => {
              if (!active || shown) return;
              shown = true;
              clearTimeout(showTimer);
              report('shown');
              open?.();
            };
            manager.render({
              blockId,
              type: 'fullscreen',
              platform,
              ...(gameTracking?.statId && { statId: gameTracking.statId }),
              onClose() { markShown(); finish(); },
              onError(error) { if (error?.type !== 'warning') finish(); },
              onRender(data) { if (['direct', 'rtb'].includes(data?.product)) markShown(); },
            });
          } catch { finish(); }
        }
      });
    } finally {
      active = false;
      clearTimeout(showTimer);
      if (!shown) report?.('unconfirmed');
    }
    return shown;
  }
  const yandex = {
    fullscreen: yandexFullscreen,
    async rewarded() {
      const { rewardedDesktop, rewardedTouch } = config.yandex || {};
      if (!rewardedDesktop && !rewardedTouch) return false;
      const report = beginActivity('yandex', 'rewarded');
      // Rewarded завершает показ через onRewarded. onClose документирован для других блоков.
      window.yaContextCb = window.yaContextCb || [];
      let active = true;
      let showTimer;
      const rewarded = await loadScript('https://yandex.ru/ads/system/context.js', {}, BANNER_WAIT_MS)
        .then(() => settle((finish) => window.yaContextCb.push(() => {
          if (!active) return;
          try {
            const manager = window.Ya?.Context?.AdvManager;
            if (!manager) return finish(false);
            const selected = manager.getPlatform?.();
            const platform = ['touch', 'desktop'].includes(selected) ? selected : isTouch() ? 'touch' : 'desktop';
            const blockId = platform === 'touch' ? rewardedTouch : rewardedDesktop;
            if (!blockId) return finish(false);
            showTimer = setTimeout(() => finish(false), BANNER_WAIT_MS);
            manager.render({
              blockId,
              type: 'rewarded',
              platform,
              ...(gameTracking?.statId && { statId: gameTracking.statId }),
              onRewarded: (isRewarded) => finish(isRewarded === true),
              onError: (error) => { if (error?.type !== 'warning') finish(false); },
              onRender: (data) => {
                if (!active || !['direct', 'rtb'].includes(data?.product)) return;
                clearTimeout(showTimer);
                report('shown');
              },
            });
          } catch { finish(false); }
        }))).catch(() => false);
      active = false;
      clearTimeout(showTimer);
      if (rewarded) {
        report('shown');
        report('rewarded');
      } else report('unconfirmed');
      return rewarded;
    },
    async banner(el, placement) {
      const blocks = config.yandex || {};
      const blockId = placement === 'home' ? blocks.homeBanner : placement === 'side' ? blocks.gameSide || blocks.banner : blocks.banner;
      const home = placement === 'home';
      const state = value => { if (home) el.dataset.homeBannerState = value; };
      if (!blockId) { state('missing-block'); return null; }
      state('loading');
      const report = placement !== 'home' && gameTracking ? beginActivity('yandex', 'banner') : null;
      const renderTo = `yandex_rtb_${blockId}`;
      const container = document.createElement('div');
      container.id = renderTo;
      container.className = 'yandex-banner-target';
      el.replaceChildren(container);
      window.yaContextCb = window.yaContextCb || [];
      const result = await loadScript('https://yandex.ru/ads/system/context.js', {}, BANNER_WAIT_MS)
        .then(() => settle((finish) => window.yaContextCb.push(() => {
          if (!container.isConnected || !container.getClientRects().length) {
            state('not-visible');
            return finish(null);
          }
          state('requested');
          const params = {
            blockId,
            renderTo,
            ...(placement !== 'home' && gameTracking?.statId && { statId: gameTracking.statId }),
            onError: (data) => { if (data?.type === 'error') finish(null); },
            onRender: (data) => {
              if (['direct','rtb'].includes(data?.product)) return finish('banner');
              if (!home) return finish(null);
              if (data?.isEmpty || data?.error) return finish('no_fill');
              // Other formats can finish inserting their iframe after onRender.
              requestAnimationFrame(() => {
                if (container.querySelector('iframe, img, video')) finish('banner');
              });
            },
          };
          if (home || report) window.Ya.Context.AdvManager.render(params, () => finish('no_fill'));
          else window.Ya.Context.AdvManager.render(params);
        }), BANNER_WAIT_MS)).catch(() => null);
      if (home && el.dataset.homeBannerState !== 'not-visible') {
        const frame = container.querySelector('iframe');
        const visible = frame && frame.getBoundingClientRect().height > 1;
        if (!result && visible) { state('rendered'); return 'banner'; }
        state(result === 'banner' ? 'rendered' : result || (el.dataset.homeBannerState === 'loading' ? 'sdk-unavailable' : 'unconfirmed'));
      }
      report?.(result === 'banner' ? 'shown' : result || 'unconfirmed');
      return result === 'banner' ? result : null;
    },
  };

  // ---------- Рекламная сеть VK ----------
  // Полноэкранный блок на сайте — тот же тег mrg-tag; событий «показан/закрыт» у него нет,
  // поэтому следим за рекламными фреймами: появился — показ идёт, все пропали — закрыли.
  // Лимит ожидания включает загрузку скрипта и ответ сети.
  // За награду ждём дольше: своей заставки на этот случай больше нет (решение пользователя 31.10.2026),
  // а на телефоне ответ VK бывает и через 10 с.
  const VK_WAIT_MS = 3000, VK_REWARD_WAIT_MS = 15000, VK_MAX_MS = 45000;
  const loadVk = () => loadScript('https://ad.mail.ru/static/ads-async.js', {}, VK_REWARD_WAIT_MS);

  function removeQueuedVkAd(request) {
    // Пока скрипт VK инициализируется, он хранит запросы в массиве.
    if (!Array.isArray(window.MRGtag)) return;
    const index = window.MRGtag.indexOf(request);
    if (index !== -1) window.MRGtag.splice(index, 1);
  }
  // Показ VK — рамка или слой поверх страницы, которые стали видны после запроса и закрывают заметную часть
  // экрана (от 10 %). Смотрим не «новый элемент», а «стал видимым»: VK со второго показа переиспользует уже
  // вставленную рамку, и проверка «рамка новая» такой показ не замечала — игра не получала shown и не давала очко.
  // Не считаются: баннер под игрой (.ad-banner), наши окна (.ad-test) и всё, что было видно до запроса.
  function vkWatcher() {
    const candidates = () => [...document.querySelectorAll('iframe, ins.mrg-tag, ins.mrg-tag > *'), ...document.body.children]
      .filter((e) => e.tagName !== 'SCRIPT' && e.tagName !== 'STYLE');
    const big = (e) => {
      if (!e.isConnected || e.closest('.ad-banner, .ad-test')) return false;
      const r = e.getBoundingClientRect();
      if (r.width * r.height < innerWidth * innerHeight * 0.1) return false;
      if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
      for (let x = e; x && x !== document.documentElement; x = x.parentElement) {
        const st = getComputedStyle(x);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      }
      return true;
    };
    const before = new Set(candidates().filter(big));
    // Слой страницы засчитываем, только если он лежит поверх (fixed/absolute) — иначе это обычная вёрстка.
    const overlay = (e) => e.tagName === 'IFRAME' || e.closest('ins.mrg-tag') || ['fixed', 'absolute'].includes(getComputedStyle(e).position);
    return () => candidates().find((e) => !before.has(e) && big(e) && overlay(e)) || null;
  }
  function vkFullscreen(slot, watch, report, waitMs = VK_WAIT_MS) {
    return new Promise((resolve) => {
      let request, poll, playbackTimeout;
      let shown = false, finished = false;
      const finish = (result) => {
        if (finished) return;
        finished = true;
        clearTimeout(wait);
        clearTimeout(playbackTimeout);
        clearInterval(poll);
        if (request) {
          removeQueuedVkAd(request);
          request.element.remove();
        }
        resolve(result);
      };
      const observe = () => {
        if (watch()) {
          if (shown) return;
          shown = true;
          report('shown');
          clearTimeout(wait);
          // Если VK не убрал показанный слой, сохраняем прежний предел ожидания закрытия.
          playbackTimeout = setTimeout(() => finish('closed'), VK_MAX_MS);
        } else if (shown) finish('closed');
      };
      const wait = setTimeout(() => {
        if (request) observe();
        if (!shown) finish('none');
      }, waitMs);
      loadVk().then(() => {
        if (finished) return;
        const ins = document.createElement('ins');
        ins.className = 'mrg-tag';
        ins.setAttribute('data-ad-client', `ad-${slot}`);
        ins.setAttribute('data-ad-slot', slot);
        ins.setAttribute('data-ad_query', `dl=${encodeURIComponent(location.href)}`);
        request = { element: ins, onNoAds: () => { if (!shown) finish('no_fill'); } };
        document.body.append(ins);
        poll = setInterval(observe, 400);
        (window.MRGtag = window.MRGtag || []).push(request);
      }).catch(() => finish('none'));
    });
  }

  // Игра сама развернула свою рамку во весь экран (screen.fullscreen в Яндекс-SDK, кнопка Unity): тогда браузер
  // показывает только её, а реклама сетей и наши заставки — в body и не видны. Перед показом выходим из такого режима.
  // Если развёрнута вся страница (кнопка «Во весь экран» на сайте), реклама и так видна — режим не трогаем.
  async function leaveFrameFullscreen() {
    const el = document.fullscreenElement;
    if (el && el !== document.documentElement && document.exitFullscreen) await document.exitFullscreen().catch(() => {});
  }

  // Пока VK думает — небольшое окно «Загружаем рекламу», чтобы игрок не смотрел на замершую игру. Пришла реклама —
  // окно прячется под ней; рекламы нет — пишет об этом и закрывается само. Это не реклама и не замена ей.
  function waitNote() {
    const el = document.createElement('div');
    el.className = 'ad-test ad-wait';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="ad-test-card"><p class="ad-test-title">Загружаем рекламу</p><p class="ad-test-sub">Обычно это несколько секунд.</p></div>';
    document.body.append(el);
    return {
      hide() { el.style.display = 'none'; },
      remove() { el.remove(); },
      nothing() {
        el.style.display = '';
        el.querySelector('.ad-test-title').textContent = 'Сейчас рекламы нет';
        el.querySelector('.ad-test-sub').textContent = 'Награду за неё дать не можем. Попробуйте чуть позже.';
        return new Promise((r) => setTimeout(() => { el.remove(); r(); }, 2200));
      },
    };
  }
  const vk = {
    async fullscreen() {
      const slot = config.vk?.fullscreenSlot;
      if (!slot) return false;
      const report = beginActivity('vk', 'fullscreen');
      const result = await vkFullscreen(slot, vkWatcher(), report);
      if (result !== 'closed') report(result === 'no_fill' ? 'no_fill' : 'unconfirmed');
      return result === 'closed';
    },
    // true — реклама VK показана и закрыта, false — рекламы нет, null — блок за награду не настроен.
    async rewarded() {
      const slot = (config.vk || {}).rewardedSlot;
      if (!slot) return null;
      const report = beginActivity('vk', 'rewarded');
      const note = waitNote();
      const watch = vkWatcher();
      const r = await vkFullscreen(slot, () => { const ad = watch(); if (ad) note.hide(); return ad; }, report, VK_REWARD_WAIT_MS);
      if (r === 'closed') { report('rewarded'); note.remove(); return true; }
      report(r === 'no_fill' ? 'no_fill' : 'unconfirmed');
      await note.nothing();
      return false;
    },
    async banner(el) {
      const { bannerClient, bannerSlot } = config.vk || {};
      if (!bannerClient || !bannerSlot) return null;
      const report = beginActivity('vk', 'banner');
      el.innerHTML = `<ins class="mrg-tag" style="display:inline-block;width:100%;max-width:728px;height:90px"
        data-ad-client="${bannerClient}" data-ad-slot="${bannerSlot}"></ins>`;
      const ins = el.firstElementChild;
      let noFill = false;
      const request = { element: ins, onNoAds: () => { noFill = true; } };
      const loadedFrames = new WeakSet();
      ins.addEventListener('load', (event) => {
        if (event.target.localName === 'iframe') loadedFrames.add(event.target);
      }, true);
      // Дисплейный тег VK не сообщает о показе. Проверяем загруженный креатив внутри его контейнера.
      const filled = () => [...ins.querySelectorAll('iframe, img')].some((node) => {
        if (node.offsetHeight <= 20) return false;
        if (node.localName === 'img') return node.complete && node.naturalWidth > 0;
        if (loadedFrames.has(node) && (node.srcdoc.trim() || /^https?:\/\//i.test(node.src))) return true;
        return Boolean(node.contentDocument?.body?.querySelector('img, video, canvas, a[href], iframe[src]'));
      });
      let timer;
      const shown = await settle((finish) => {
        timer = setInterval(() => {
          if (!ins.isConnected) finish(null);
          else if (filled()) finish('banner');
        }, 250);
        loadVk().catch(() => finish(null));
        (window.MRGtag = window.MRGtag || []).push(request);
      }, BANNER_WAIT_MS);
      clearInterval(timer);
      removeQueuedVkAd(request);
      report(shown ? 'shown' : noFill ? 'no_fill' : 'unconfirmed');
      if (shown || !ins.isConnected) return shown;
      ins.remove();
      return houseBanner(el);
    },
  };

  // ---------- Google H5 Games Ads ----------
  function googleReady() {
    const g = config.google || {};
    if (!g.client) return null;
    window.adsbygoogle = window.adsbygoogle || [];
    window.adBreak = window.adConfig = window.adBreak || function (o) { window.adsbygoogle.push(o); };
    const attrs = { 'data-ad-client': g.client, crossorigin: 'anonymous' };
    if (g.test) attrs['data-adbreak-test'] = 'on';
    return loadScript(`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(g.client)}`, attrs)
      .then(() => { window.adConfig({ preloadAdBreaks: 'on', sound: 'on' }); });
  }
  const google = {
    async fullscreen() {
      const r = googleReady();
      if (!r) return false;
      await r.catch(() => null);
      const info = await settle((finish) => window.adBreak({ type: 'next', name: 'igrodrom-next', adBreakDone: finish }));
      return !!info && info.breakStatus === 'viewed';
    },
    async rewarded() {
      const r = googleReady();
      if (!r) return null;
      await r.catch(() => null);
      let rewarded = false;
      await settle((finish) => window.adBreak({
        type: 'reward', name: 'igrodrom-reward',
        beforeReward: (showAdFn) => showAdFn(), // игрок уже согласился в игре
        adViewed: () => { rewarded = true; },
        adDismissed: () => { rewarded = false; },
        adBreakDone: finish,
      }));
      return rewarded;
    },
    async banner(el) {
      const g = config.google || {};
      if (!g.client || !g.bannerSlot) return null;
      el.innerHTML = `<ins class="adsbygoogle" style="display:block" data-ad-client="${g.client}" data-ad-slot="${g.bannerSlot}"
        data-ad-format="horizontal" data-full-width-responsive="true"></ins>`;
      const ins = el.firstElementChild;
      let observer;
      const shown = await settle((finish) => {
        observer = new MutationObserver(() => {
          const status = ins.dataset.adStatus;
          if (status === 'filled') finish('banner');
          else if (status === 'unfilled' || status === 'unfill-optimized') finish(null);
        });
        observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
        googleReady().then(() => {
          if (ins.isConnected && !el.classList.contains('hidden')) window.adsbygoogle.push({});
        }).catch(() => finish(null));
      }, BANNER_WAIT_MS);
      observer?.disconnect();
      return shown;
    },
  };

  const PROVIDERS = {
    test: {
      fullscreen: () => testOverlay({ rewarded: false }).then(() => true),
      rewarded: () => testOverlay({ rewarded: true }),
      banner(el) { el.innerHTML = '<div class="ad-test-banner">Реклама, тестовый баннер 728×90</div>'; return 'test'; },
    },
    yandex, vk, google,
  };

  let noAdsUntil = 0;

  window.IgrAds = {
    ready,
    /** Игрок купил день без рекламы: до этого времени (мс) — без полноэкранной и баннеров. */
    setNoAds(until) { noAdsUntil = Number(until) || 0; },
    get noAds() { return Date.now() < noAdsUntil; },
    get config() { return config; },
    trackGame(tracking) { gameTracking = tracking; },
    floor,
    stopFloor,
    /** Отсчёт начинается при первом действии либо при старте игрового процесса. */
    start() {
      if (playStarted) return;
      playStarted = true;
      updatePlayVisibility();
    },

    async entrance(eligible) {
      await ready;
      const now = Date.now();
      if (!config.yandex?.fullscreenDesktop || isTouch() || busy || document.hidden ||
        now < noAdsUntil || recentFullscreen(now) || !eligible()) return;
      busy = true;
      try {
        if (await yandexFullscreen(null, { platform: 'desktop', eligible })) recordFullscreen();
      } finally { busy = false; }
    },

    /**
     * Полноэкранная реклама между уровнями. hooks.open() вызывается прямо перед показом —
     * площадка ставит игру на паузу. Возвращает { shown }.
     */
    async fullscreen(hooks = {}) {
      await ready;
      const p = PROVIDERS[gameTracking?.fullscreenProvider ?? config.provider];
      const now = Date.now();
      if (!p?.fullscreen || busy || document.hidden || now < noAdsUntil) return { shown: false };
      // РСЯ на десктопе разрешает полноэкранный блок только при переходе между страницами.
      if (p === yandex && (!isTouch() || !config.yandex?.fullscreenTouch)) return { shown: false };
      if (visibleSince === null || (!hooks.afterLevel && visiblePlayMs + performance.now() - visibleSince < config.firstDelay * 1000)) return { shown: false };
      if (recentFullscreen(now)) return { shown: false };
      busy = true;
      try {
        stopFloor();
        if (p !== yandex) hooks.open?.();
        await leaveFrameFullscreen();
        const shown = await p.fullscreen(hooks.open).catch(() => false);
        if (shown) recordFullscreen();
        return { shown: !!shown };
      } finally { busy = false; }
    },

    /**
     * Реклама за награду — только по нажатию игрока. Возвращает { rewarded, shown }.
     * Своей заставки «Gamely советует» больше нет (решение пользователя 31.10.2026: она путала игроков и мешала
     * засчитывать показы VK). Рекламы у сети сейчас нет — награды нет. Реклама на сайте не подключена вовсе
     * (провайдер none или блок за награду не настроен) — награда сразу, иначе кнопки в играх не работали бы.
     */
    async rewarded(hooks = {}) {
      await ready;
      await leaveFrameFullscreen();
      const p = hooks.shop ? yandex : PROVIDERS[gameTracking?.rewardedProvider ?? config.provider];
      if (busy) return { rewarded: false, shown: false };
      if (!p || !p.rewarded) return { rewarded: true, shown: false };
      busy = true;
      stopFloor();
      hooks.open?.();
      try {
        const result = await p.rewarded().catch(() => false);
        if (result === null) return { rewarded: true, shown: false };
        // Досмотренная реклама за награду тоже сдвигает паузу перед следующей полноэкранной.
        if (result) recordFullscreen();
        return { rewarded: !!result, shown: !!result };
      } finally { busy = false; }
    },

    /**
     * Тестовый показ без сети и без ограничений частоты — для тестового запуска в кабинете.
     * Возвращает true, если досмотрели (для полноэкранной — когда закрыли).
     */
    testShow({ rewarded = false } = {}) { return testOverlay({ rewarded }); },

    /** Результат сообщает, что появилось в рекламном месте после запроса. */
    async banner(el, placement = 'game') {
      await ready;
      const p = PROVIDERS[placement === 'home' ? 'yandex' : config.banner];
      if (Date.now() < noAdsUntil || !p?.banner) return null;
      el.classList.remove('hidden');
      let result = null;
      try { result = await p.banner(el, placement); } catch {}
      if (!result) el.replaceChildren();
      el.classList.toggle('hidden', !result);
      el.setAttribute('aria-label', result === 'recommendation' ? 'Рекомендация игры' : 'Реклама');
      return result;
    },
  };
})();
