Igr.initHeader();
(() => {
  const el=id=>document.getElementById(id);
  const toys=Array.from({length:9},(_,i)=>'/toy'+i+'.svg');
  const names=['Рубиновый шар','Золотая звезда','Льдинка','Колокольчик','Аметист','Сердце','Пингвин','Пряник','Снегирь'];
  let toy=0, branch=0, busy=false, state, version=0;
  function option(parent,i,caption,title,change) {
    const btn=document.createElement('button');
    btn.title=title;btn.type='button';
    if (parent==='toys') {const img=new Image();img.src=caption;img.alt='';btn.append(img);}
    else btn.textContent=caption;
    btn.setAttribute('aria-label',title);
    btn.setAttribute('aria-pressed',i===0);
    btn.onclick=()=>{
      change(i);
      for (const child of el(parent).children) child.setAttribute('aria-pressed',child===btn);
    };
    el(parent).append(btn);
    return btn;
  }
  toys.forEach((icon,i)=>option('toys',i,icon,names[i],v=>{toy=v;el("hang").textContent="Повесить · "+names[v];}));
  const branches=Array.from({length:48},(_,i)=>option('branches',i,'+','Ветка '+(i+1),v=>branch=v));
  pine(branches);
  function render(s) {
    state=s;
    el('total').textContent='✦ '+s.total;
    el('stock').textContent='Доступно игрушек • '+s.available;
    el('earned').value=Math.min(3,s.mine);
    el('progress').textContent=s.mine>=3?'Рамка получена':'Твои игрушки • '+s.mine+' из 3';
    el('wear').hidden=s.mine<3;
    el('hang').hidden=!s.available;
    el('hang').disabled=busy;
    el('more').hidden=!!s.available;
    el('more').href=s.signedIn?'/#all':'/login?next=/tree';
    el('more').textContent=s.signedIn?'Выбрать игру →':'Войти и украсить';
    el('info').textContent=s.played?'Сегодняшняя игрушка получена. Заходи завтра после 00:00 МСК.':'Первая игрушка бесплатно. Запускай любую игру каждый день и получай ещё одну.';
    document.querySelector('.grove').classList.toggle('lit',s.total>=10);
    el('starText').textContent=s.total>=10?'★ Звезда зажглась благодаря вам!':'До зажигания звезды • '+s.total+' / 10';
    branches.forEach((b,i)=>{
      const rows=s.toys.filter(t=>t.branch===i);
      b.replaceChildren();
      if (!rows.length) b.textContent='+';
      for (const t of rows) {
        const span=document.createElement('span');
        const img=new Image(); img.alt=names[t.toy]; img.src=toys[t.toy]; span.append(img); if(t.n>1)span.append('×'+t.n);
        span.classList.toggle('own',!!t.own);
        span.title=names[t.toy]+' • твоих '+t.own;
        b.append(span);
      }
      b.setAttribute('aria-label','Ветка '+(i+1)+' • '+b.textContent);
    });
  }
  async function request(url,body) {
    const r=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
    const data=await r.json();
    if (!r.ok) throw Error(data.error||'Попробуйте ещё раз');
    return data;
  }
  async function load() {
    if (busy||document.hidden) return;
    const v=++version;
    try {const s=await request('/api/tree'); if(v===version)render(s);}
    catch {if(!state) el('stock').textContent='Не удалось загрузить ёлку. Повторяем…';}
  }
  el('hang').onclick=async()=>{
    if (busy||!state?.available)return;
    if(branches[branch].hidden){el('info').textContent='Выбери видимую ветку на ёлке';return;}
    busy=true; version++; el('hang').disabled=true;
    try {render(await request('/api/tree',{toy,branch}));}
    catch(e) {el('info').textContent=e.message;}
    finally {busy=false;el('hang').disabled=false;}
  };
  el('wear').onclick=async()=>{
    try {
      await request('/api/shop/equip',{slot:'frame',item:'frame:aurora'});
      location.href='/account#shop';
    } catch(e) {el('info').textContent=e.message;}
  };
  load();
  setInterval(load,20000);
  document.addEventListener('visibilitychange',load);
})();
