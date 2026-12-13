(() => {
  const root = document.querySelector('#pgCollection');
  if (!root) return;
  const shop = !!document.getElementById('shopStage');
  const now = new Date();
  if (!shop && now.getMonth() !== 11 && !(now.getMonth() === 0 && now.getDate() <= 14)) return;
  if(!shop){
    root.innerHTML=`<a class="fir" href="/tree"><img src="/fir-v4.svg" alt="Общая ёлка"></a>
      <div class="pg-intro"><small>Бесплатные игрушки</small><h2>Общая ёлка</h2><a href="/tree">Украсить ёлку →</a></div>
      <a class="free-toys" href="/tree" aria-label="Выбрать игрушку">${Array.from({length:6},(_,i)=>'<img alt="" src="/toy'+i+'.svg">').join('')}</a>`;
    root.hidden=false;
    return;
  }
  const sets = [
    ['Лунный дозор',34,'starfall','crescent-moon','moon-silk'],
    ['Сердце вулкана',35,'magma-crown','ember','sunset-heat'],
    ['Тайны прилива',36,'surf','sea-drop','lagoon']
  ];
  const art = (file,avatar=false) => `<picture><source media="(prefers-reduced-motion: reduce)" srcset="/profile-art/${file}-still.svg"><img alt="" src="/${avatar?'avatars':'profile-art'}/${file}.svg"></picture>`;
  const link = '/account#shop';
  root.innerHTML = `<a class="fir" href="/tree" aria-label="Общая ёлка"><img src="/fir-v4.svg" alt=""></a>
    <div class="pg-intro"><small>Зимняя коллекция</small><h2>Образы профиля</h2>
    <a href="${shop?'#shop':link}">${shop?'Все предметы':'В витрину'} →</a></div>
    <div class="pg-sets">${sets.map(([label,a,f,i,c],n) => `<a class="pg-look" href="${shop?'#shop':'/account?look='+a+'#shop'}" data-look="${n}">
      <span class="pg-mask">${art(a,true)}${art(f)}</span>
      <span class="pg-sign">${art(i)}<b class="nc-${c}">PixelFox</b></span>
      <small>${label}</small></a>`).join('')}</div>`;
  root.hidden = false;
  const name = value => {
    if (value) root.querySelectorAll('.pg-sign b').forEach(el => el.textContent = value);
  };
  let active;
  function choose(n, scroll) {
    active = n;
    if (!shop2) return;
    name(user.name);
    shopCat = 'gifts';
    tryOn = null;
    renderShop();
    if (scroll) document.querySelector('#shopStage').scrollIntoView({block:'start'});
  }
  root.addEventListener('shoprender', () => {
    if (shopCat !== 'gifts') active = undefined;
    const n = active, set = sets[n];
    root.querySelectorAll('[data-look]').forEach(el => el.setAttribute('aria-current',String(+el.dataset.look === n)));
    if (set) {
      const ids = ['avatar:'+set[1],'frame:'+set[2],'icon:'+set[3],'color:'+set[4]];
      document.querySelectorAll('#shopList [data-item]').forEach(el => el.hidden = !ids.includes(el.dataset.item));
      document.querySelector('#shopList .shop-sub').textContent = set[0];
    }
  });
  root.onclick = e => {
    const a = e.target.closest('a');
    if (!a || a.matches('.fir') || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    choose(Number(a.dataset.look), true);
  };
  const tabs = document.getElementById('shopTabs');
  function init() {
    if (!tabs.children.length) return;
    observer.disconnect();
    name(user.name);
    const n = sets.findIndex(s=>String(s[1])===new URLSearchParams(location.search).get('look'));
    if (n>=0 && location.hash==='#shop') choose(n,true);
    else if (location.hash==='#shop') root.scrollIntoView({block:'start'});
  }
  const observer = new MutationObserver(init);
  observer.observe(tabs,{childList:true});
  init();
})();
