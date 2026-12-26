Igr.initHeader();
(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const names=['Рубиновый шар','Золотая звезда','Льдинка','Колокольчик','Аметист','Сердце','Пингвин','Пряник','Снегирь'];
  const icon=i=>{
    const img=new Image();
    img.src='/toy'+i+'.svg';
    img.alt='';
    img.draggable=false;
    return img;
  };
  let toy=0,branch=2,state,busy=false,version=0;
  const hang=el('hang'),details=document.createElement('div');
  details.className='selection';
  details.setAttribute('aria-live','polite');
  el('toys').after(details);
  const button=(container,label,fn)=>{
    const b=document.createElement('button');
    b.type='button';
    b.setAttribute('aria-label',label);
    b.title=label;
    b.onclick=fn;
    el(container).append(b);
    return b;
  };
  const toys=names.map((name,i)=>{
    const b=button('toys',name,()=>{if(!busy){toy=i;update()}});
    b.append(icon(i));
    return b;
  });
  const branches=Array.from({length:48},(_,i)=>button('branches','Ветка '+(i+1),()=>{
    if(!busy&&!scene.moving()){branch=i;update()}
  }));
  const scene=pine(branches,update);
  function update(){
    if(branches[branch].hidden){
      const same=branches.map((b,i)=>i).filter(i=>!branches[i].hidden&&i%6===branch%6);
      if(same.length)branch=same.sort((i,j)=>Math.abs(parseFloat(branches[i].style.left)-50)-Math.abs(parseFloat(branches[j].style.left)-50))[0];
    }
    toys.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===toy)));
    branches.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===branch)));
    const b=branches[branch];
    const entries=state?.toys.filter(t=>t.branch===branch)||[];
    const show=!!state?.available;
    details.textContent=(show?names[toy]+' · ':'')+'Ветка '+(branch+1);
    if(entries.length){
      const note=document.createElement('small');
      note.textContent=entries.map(t=>names[t.toy]+(t.n>1?' ×'+t.n:'')+(t.own?' (твоя)':'')).join(', ');
      details.append(note);
    }
    document.querySelector('.grove').classList.toggle('can-place',show);
    const ghost=el('branches').querySelector('.preview-toy');
    if(ghost)ghost.remove();
    if(show&&b.dataset.count==='0'){
      const img=icon(toy);
      img.className='preview-toy';
      b.append(img);
    }
    hang.disabled=!show||busy||b.hidden;
    hang.textContent=busy?'Вешаем…':'Повесить игрушку';
  }
  function render(s){
    state=s;
    el('total').textContent='На ёлке · '+s.total;
    el('stock').textContent=s.signedIn?'Бесплатно · в запасе '+s.available:'Бесплатно для игроков';
    el('earned').value=Math.min(3,s.mine);
    el('progress').textContent=s.mine>=3?'Рамка получена':'Рамка за 3 игрушки · '+s.mine+' из 3';
    el('wear').hidden=s.mine<3;
    hang.hidden=!s.available;
    el('more').hidden=!!s.available;
    el('more').href=s.signedIn?'/#all':'/login?next=/tree';
    el('more').textContent=s.signedIn?'Выбрать игру →':'Войти и украсить';
    el('info').textContent=s.played?'Сегодняшняя игрушка получена. Следующая — завтра после игры.':'Первая игрушка уже в подарок. Каждый день запускай любую игру и получай ещё одну.';
    el('starText').textContent=s.total>=10?'Звезда зажглась!':'До зажжения звезды · '+s.total+' из 10';
    document.querySelector('.grove').classList.toggle('lit',s.total>=10);
    branches.forEach((b,i)=>{
      const rows=s.toys.filter(t=>t.branch===i);
      const count=rows.reduce((sum,t)=>sum+Number(t.n||1),0);
      const own=rows.find(t=>t.own&&t.toy===toy)||rows.find(t=>t.own);
      b.dataset.count=String(count);
      b.classList.toggle('own',!!own);
      b.replaceChildren();
      if(count){
        b.append(icon((own||rows[0]).toy));
        if(count>1){
          const mark=document.createElement('b');
          mark.textContent=count>99?'99+':String(count);
          b.append(mark);
        }
      }
      b.title='Ветка '+(i+1)+(count?' · '+rows.map(t=>names[t.toy]+' ×'+t.n).join(', '):' · свободна');
      b.setAttribute('aria-label',b.title+(own?' · есть твоя игрушка':''));
    });
    scene.update(s.total>=10);
    update();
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
  hang.onclick=async()=>{
    if(busy||!state?.available||scene.moving()||branches[branch].hidden)return;
    busy=true; version++; update();
    try{
      const s=await request('/api/tree',{toy,branch});
      render(s);
      el('info').textContent='Игрушка на ёлке! '+(s.mine===3?'Открыта рамка «Северное сияние».':el('info').textContent);
    }catch(e){el('info').textContent=e.message}
    finally{busy=false;update()}
  };
  el('wear').onclick=async()=>{
    try {
      await request('/api/shop/equip',{slot:'frame',item:'frame:aurora'});
      location.href='/account#shop';
    } catch(e) {el('info').textContent=e.message;}
  };
  update();
  load();
  setInterval(load,20000);
  document.addEventListener('visibilitychange',load);
})();
