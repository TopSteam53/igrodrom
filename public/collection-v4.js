(() => {
  const root = document.querySelector('#pgCollection');
  if (!root) return;
  const shop = !!document.getElementById('shopStage');
  const now = new Date();
  if (!shop && now.getMonth() !== 11 && !(now.getMonth() === 0 && now.getDate() <= 14)) return;
  if(!shop){
    root.innerHTML=`<a class="fir" href="/tree"><img src="/fir-v4.svg" alt="Общая ёлка"></a>
      <div class="pg-intro"><small>Бесплатные игрушки</small><h2>Общая ёлка</h2><a href="/tree">Украсить ёлку →</a><a class="shop-link" href="/account#shop">Новые аватарки ↗</a></div>
      <a class="free-toys" href="/tree" aria-label="Выбрать игрушку">${[6,0,7,1,8,3].map(i=>'<img alt="" src="/toy'+i+'.svg">').join('')}</a>`;
    root.hidden=false;
    return;
  }
  const themes = [
    [34,'starfall','crescent-moon','moon-silk','Лунный дозор'],
    [35,'magma-crown','ember','sunset-heat','Сердце вулкана'],
    [36,'surf','sea-drop','lagoon','Тайны прилива']
  ];
  const stage=document.getElementById('shopStage'), list=document.getElementById('shopList');
  const tabs=document.getElementById('shopTabs');
  root.before(tabs);
  root.setAttribute('aria-label','Новые аватарки');
  let first=true;
  const label=it=>it.equipped?'Надето':it.owned?'Надеть':shop2.payments?'Купить за '+fmt(it.rubles)+' ₽':'Примерить';
  function paint(){
    if(!shop2 || !user)return;
    stage.hidden=!tryOn;
    root.hidden=shopCat!=='gifts';
    if(root.hidden)return;
    const item=id=>shop2.items.find(t=>t.id===id);
    const groups=themes.map(([a,f,i,c,title])=>({
      a,title,avatar:item('avatar:'+a), extras:[item('frame:'+f),item('icon:'+i),item('color:'+c)].filter(Boolean)
    })).filter(t=>t.avatar);
    if(!groups.length){root.hidden=true;return;}
    root.innerHTML='<div class="drop-heading"><h2>Живые аватарки</h2><span>Новая коллекция</span></div><div class="drops">'+groups.map(({a,avatar,title})=>
      `<article class="drop drop-${a}">
        <button class="drop-art" data-preview="${a}" aria-label="Примерить ${esc(avatar.title)}">
          <picture><source media="(prefers-reduced-motion: reduce)" srcset="/profile-art/${a}-still.svg"><img src="/avatars/${a}.svg" alt=""></picture>
        </button>
        <small>${title}</small><h3>${esc(avatar.title)}</h3>
        <div class="drop-actions"><button data-order="${a}" ${avatar.equipped?'disabled':''}>${label(avatar)}</button>
        ${shop2.payments||avatar.owned?'<button data-preview="'+a+'">Примерить</button>':''}</div>
      </article>`).join('')+'</div>';
    list.innerHTML='<h2>В том же стиле</h2><p class="mut">Рамки, значки и цвета имени продаются отдельно.</p><div class="drop-lines">'+groups.map(({a,avatar,extras,title})=>
      `<section class="drop-line drop-${a}"><h3>${title}</h3>${extras.map(it=>
        `<button data-slot="${it.slot}" data-item="${esc(it.id)}" aria-pressed="${tryOn?.it?.id===it.id}">
          <span class="drop-sample">${it.slot==='frame'?Igr.avatarHTML({...user,avatar:avatar.image,frame:it.key},52):it.slot==='color'?'<b class="nc-'+it.key+'">Aa</b>':Igr.nameIconHTML(it.key)}</span>
          <span><small>${esc(NOUN[it.slot])}</small><b>${esc(it.title)}</b></span>
          <strong>${it.equipped?'Надето':it.owned?'Открыто':shop2.payments?fmt(it.rubles)+' ₽':'Примерить'}</strong>
        </button>`).join('')}</section>`).join('')+'</div>';
    if(first){
      first=false;
      const id=Number(new URLSearchParams(location.search).get('look'));
      if(location.hash==='#shop')requestAnimationFrame(()=>{
        if(groups.some(g=>g.a===id))select(id,false);
        else tabs.scrollIntoView({block:'start'});
      });
    }
  }
  function select(n,order){
    if(shopBusy)return;
    const it=shop2.items.find(t=>t.id==='avatar:'+n);
    if(!it)return;
    tryOn={it,slot:'avatar'};
    renderShop();
    if(order&&(it.owned||shop2.payments)){
      shopAct(it.owned?'equip':'pay').catch(err=>toast(err.message,'err'));
    }else stage.scrollIntoView({block:'start'});
  }
  root.onclick=e=>{
    const b=e.target.closest('button');
    if(b)select(Number(b.dataset.preview||b.dataset.order),!!b.dataset.order);
  };
  list.addEventListener('click',e=>{
    if(e.target.closest('[data-slot]'))requestAnimationFrame(()=>stage.scrollIntoView({block:'start'}));
  });
  tabs.addEventListener('click',e=>{
    const b=e.target.closest('[data-cat]');
    if(b&&b.dataset.cat!==shopCat)tryOn=null;
  },true);
  root.addEventListener('shoprender',paint);
  paint();
})();
