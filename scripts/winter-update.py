from pathlib import Path
import sys,re,os,tempfile,json,shutil,time,subprocess as sp
css="""
.pg-jam-page .jam-hero .jam-prizes{padding:clamp(14px,2vw,28px);border-radius:18px}
.pg-jam-page .jam-hero .jam-kicker{background:#2a1c4f}

.pg-jam-page .jam-hero{background:radial-gradient(ellipse at 87% 10%,#9168ee,transparent 60%),linear-gradient(125deg,#281951,#5e33bf);border:1px solid #835bdd;border-radius:26px;padding:clamp(20px,4vw,50px);color:#fff}
.pg-jam-page .jam-hero :is(h1,.jam-intro,.jam-kicker,.jam-hero-link){color:white}
.pg-jam-page .jam-prizes{background:#26194b;border:1px solid #a687fa;color:#fff}
.pg-jam-page .jam-prizes :is(strong,#jamFund){color:#bdff60}
.pg-jam-page .jam-prizes :is(span,summary,p){color:#eee8ff}
.pg-jam-page #jamEnter{background:#bdff60;color:#172012;border:0;border-radius:14px}
.pg-page #gameJamNav,.home-page #jamNav{color:var(--ink);text-decoration:none}
.pg-page #gameJamNav:before,.home-page #jamNav:before{content:'✦';margin-right:5px;color:#a879ff}
@media(max-width:760px){.home-header .top-in>.home-nav,.pg-header .top-in>.pg-nav{order:6;flex:1 0 100%;justify-content:center;gap:24px;padding:3px 0}.home-header .top-in,.pg-header .top-in{flex-wrap:wrap;height:auto}}

.pg-game-page .pg-logo{letter-spacing:-.045em}
.pg-game-page .game-head h1{font-size:clamp(28px,3vw,42px);letter-spacing:-.045em}
.pg-game-page .pg-nav-catalog,.pg-game-page #score{color:var(--pg-accent)}
.pg-game-page .game-stage #play{background:#bdff60;color:#122009;border:0;border-radius:15px;min-height:49px;font-size:18px;padding-inline:26px;box-shadow:0 4px 0 #77ad29;transition:transform .16s}
.pg-game-page .game-stage #play:hover{background:#d1ff8f;transform:translateY(-2px)}
.pg-game-page .game-stage .splash.has-cover .splash-bg:after{height:54%;background:linear-gradient(transparent,#090b12db)}
.pg-game-page .game-stage .player:not(:fullscreen),.pg-game-page .game-stage .toolbar{border-radius:18px}
.pg-game-page .toolbar .btn{border-radius:11px;background:var(--paper)}
.pg-game-page .pg-crumbs{margin-bottom:13px}
.pg-tree{display:flex;align-items:center;gap:clamp(12px,2vw,32px);margin:20px 0 12px;padding:0 clamp(14px,3vw,40px);color:white;background:radial-gradient(ellipse at 10% 120%,#22615b,transparent 55%),radial-gradient(ellipse at 85% 0%,#313254,transparent 65%),#101c28;border:1px solid #346261;border-radius:23px;text-decoration:none;overflow:hidden;isolation:isolate;position:relative}
.pg-tree[hidden]{display:none!important}
.pg-tree svg{height:135px;width:auto;flex:none}
.pg-tree strong{display:block;letter-spacing:-.035em;font-size:clamp(20px,2vw,29px);line-height:1.15}
.pg-tree small{color:#c2dbdb;display:block;margin-top:7px;font-size:14px}
.pg-tree b{margin-left:auto;background:#bdff60;color:#142016;border-radius:13px;padding:12px 19px;white-space:nowrap}
.pg-tree:hover b{background:#dcffa6}
.pg-tree:before{content:'';position:absolute;inset:0;z-index:-1;background:radial-gradient(circle,#fff6 1px,transparent 1.6px) 10px 4px/77px 61px,radial-gradient(circle,#fff3 1px,transparent 2px) 0 0/105px 93px}
@media(prefers-reduced-motion:no-preference){.pg-tree circle{animation:ornament 1.7s infinite alternate}.pg-tree circle:nth-of-type(even){animation-delay:-1.4s}@keyframes ornament{from{opacity:.55}to{filter:drop-shadow(0 0 4px #fff7a1)}}}
@media(max-width:720px){.pg-tree svg{width:26%;height:auto}.pg-tree b{font-size:0;padding:6px 10px}.pg-tree b:after{content:'→';font-size:20px}.pg-tree small{font-size:12px}.pg-tree{padding:9px;gap:9px;border-radius:16px}.pg-tree strong{font-size:17px}.pg-game-page .pg-logo{font-size:18px}.pg-game-page .game-stage #play{min-height:40px;font-size:16px}}
.pg-page .shop-tabs{display:flex;flex-wrap:wrap;gap:7px}
.pg-page .shop-tabs [data-cat=gifts][aria-selected=true]{background:#bdff60;color:#122009;border-color:transparent}
.pg-page .shop-tabs [data-cat=gifts]:before{content:'✦ ';margin-right:4px}
"""
tree="""<a class="pg-tree" href="/account#shop" hidden>
<svg viewBox="0 0 166 144" aria-hidden="true">
<ellipse cx="81" cy="134" rx="80" ry="8" fill="#a4eae0" opacity=".27"/>
<path d="M73 110h16v24H73z" fill="#985335"/>
<path d="M81 41 23 121Q79 137 139 121Z" fill="#086858"/>
<path d="M81 38 32 101Q81 121 130 101Z" fill="#159477"/>
<path d="M81 25 43 78Q84 96 119 78Z" fill="#24b388"/>
<path d="M81 14 54 55Q84 69 108 55Z" fill="#57d59c"/>
<path d="M55 54Q81 67 107 54M44 78Q81 95 118 78M33 101Q81 121 129 101" fill="none" stroke="#dffcf6" stroke-width="4" stroke-linecap="round"/>
<path fill="#ffdd64" d="m81 2 5 10 11 1-8 8 2 11-10-6-10 6 2-11-8-8 11-1z"/>
<path d="M64 44q10 10 33 2M54 67q25 16 55-1M43 93q36 14 73-5" stroke="#ffe595" fill="none" stroke-width="2"/>
"""
for i,(x,y) in enumerate([(76,49),(95,47),(63,72),(94,73),(82,97),(53,96),(110,91)]):
    tree+=f'<circle cx="{x}" cy="{y}" r="4" fill="{["#ffdf65","#ff5268","#c7baff"][i%3]}"/>'
for x,c in [(10,'#ff5268'),(112,'#9673f3')]:
    tree+=f'<g transform="translate({x},105)"><rect width="42" height="30" rx="4" fill="{c}"/><path d="M0 8H42M21 0V30M21 0C0-11 19-17 21 0C25-17 43-11 21 0" stroke="#ffdc73" stroke-width="4" fill="none"/></g>'
tree+='''</svg><span><strong>Подарки под ёлкой</strong><small>Новогодняя коллекция для профиля</small></span><b>В витрину →</b></a>
<script>{const d=new Date();document.querySelector('.pg-tree').hidden=!(d.getMonth()===11||(d.getMonth()===0&&d.getDate()<=14))}</script>'''
gifts="""const giftIds = new Set(['frame:starfall','frame:magma-crown','frame:surf','icon:ember','icon:sea-drop','icon:crescent-moon','color:lagoon','color:moon-silk','color:sunset-heat','avatar:34','avatar:35','avatar:36']);
const giftItems = () => shop2.items.filter(i=>giftIds.has(i.id));
let shopCat = 'gifts';"""
pages=['game','account','index','admin','gamejam']
def patch_income(folder):
    server=folder.parent/'server'/'game-ad-settlement.js'
    cabinet=folder/'cabinet.html'
    code=server.read_text()
    if 'preliminary: row.closed_at' not in code:
        start=code.index('  function myStatement(')
        end=code.index('  function myPayoutDetails(',start)
        block=code[start:end]
        for anchor in ('requireDeveloper(req)', 'game.authorId === id', 'author.id === id', 'q.lastClosed.get()?.month','row?.closed_at == null','closedAt: row.closed_at'):
            if anchor not in block: raise ValueError('Не совпадает версия расчёта: '+anchor)
        block=block.replace('q.lastClosed.get()?.month', 'q.latestReport.get()?.month')
        block=block.replace('row?.closed_at == null','!row')
        block=block.replace('closedAt: row.closed_at', 'preliminary: row.closed_at == null, through: snapshot.through, updatedAt: row.updated_at,\n      closedAt: row.closed_at')
        code=code[:start]+block+code[end:]
        code=code.replace('  const q = {', "  const q = {\n    latestReport: db.prepare('SELECT month FROM game_ad_settlements ORDER BY month DESC LIMIT 1'),",1)
        if 'latestReport: db.prepare' not in code:raise ValueError('Нет списка запросов')
        server.write_text(code)
    server.chmod(0o644)
    s=cabinet.read_text()
    if 'id="refreshIncome"' in s:return
    def change(old,new):
        nonlocal s
        if s.count(old)!=1:raise ValueError('Кабинет: '+old[:46])
        s=s.replace(old,new)
    change('<button data-tab="studio">','<a class="btn sm" href="/account#shop" style="white-space:nowrap;align-self:center">✦ Подарки</a>\n    <button data-tab="studio">')
    change('<input id="payoutMonth"', '<button type="button" class="btn sm" id="refreshIncome">Обновить</button>\n        <input id="payoutMonth"')
    a=s.index('    status.textContent = statement ?')
    b=s.index('      ${statement.incomplete',a)
    s=s[:a]+"""    if (!statement) {
      status.textContent = 'За этот месяц пока нет отчёта РСЯ. Доход появится после загрузки отчёта площадкой.';
      return;
    }
    const preview = statement.preliminary;
    const through = statement.through ? statement.through.split('-').reverse().join('.') : month;
    const updated = new Date(statement.updatedAt).toLocaleString('ru-RU', {timeZone: 'Europe/Moscow', day:'numeric', month:'short', hour:'2-digit',minute:'2-digit'});
    status.textContent = preview
      ? `Предварительный доход по ${through} включительно. Ваша доля — ${statement.authorPercent}%. Обновлено ${updated} мск. До закрытия месяца сумма может измениться.`
      : `Месяц закрыт ${date(statement.closedAt)}. Доля автора — ${statement.authorPercent}%.`;
    const state = statement.paidOn ? `Выплачено ${statement.paidOn.split('-').reverse().join('.')}`
      : statement.due > 0 ? 'К выплате' : 'Нет начислений';
    content.innerHTML = preview ? `
      <div class="kpis">
        <div class="kpi"><span>Предварительный доход</span><b style="color:var(--pg-link)">${formatPayout(statement.due)}</b></div>
        <div class="kpi"><span>Показы РСЯ</span><b>${fmt(statement.games.reduce((sum,g)=>sum+g.shows,0))}</b></div>
        <div class="kpi"><span>Игр в отчёте</span><b>${statement.games.length}</b></div>
      </div>` : `
      <div class="kpis">
        <div class="kpi"><span>Начислено</span><b>${formatPayout(statement.due)}</b></div>
        <div class="kpi"><span>Выплачено</span><b>${formatPayout(statement.paid)}</b></div>
        <div class="kpi"><span>Статус</span><b>${esc(state)}</b></div>
      </div>`;
    content.insertAdjacentHTML('beforeend', `
"""+s[b:]
    change("В отчёте нет разбивки по вашим играм.</p>'}`;", "В отчёте нет разбивки по вашим играм.</p>'}`);")
    change('>Ваше начисление</th>',">${preview ? 'Ваша доля (предв.)' : 'Ваше начисление'}</th>")
    change("$('payoutMonth').onchange = loadPayoutStatement;", """$('payoutMonth').onchange = loadPayoutStatement;
$('refreshIncome').onclick = loadPayoutStatement;""")
    change("  loadMine();\n  loadStudio();", """  if (location.hash === '#payouts') openTab('payouts');
  loadMine();
  loadStudio();""")
    cabinet.write_text(s)
    cabinet.chmod(0o644)

def patch(folder):
    patch_income(folder)
    logo=re.search(r'<a class="logo pg-logo"[^>]*>.*?</a>',(folder/'account.html').read_text(),re.S)[0]
    (folder/'winter-portal-v3.css').write_text(css)
    (folder/'winter-portal-v3.css').chmod(0o644)
    for page in pages:
        path=folder/(page+'.html')
        s=path.read_text()
        if 'pg-winter-v3' in s: continue
        def change(a,b):
            nonlocal s
            if s.count(a)!=1: raise ValueError(page+' '+a[:45])
            s=s.replace(a,b,1)
        if page=='gamejam':
            s,n=re.subn(r'<a class="logo pg-logo"[^>]*>PlayGamely</a>',lambda m:logo,s,count=1)
            if not n and 'class="pad"' not in s:
                s=re.sub(r'<a class="logo(?: pg-logo)?"[^>]*>.*?</a>',lambda m:logo,s,count=1,flags=re.S)
            change('</head>','<link rel="stylesheet" href="/portal-design.css">\n</head>')
        elif page=='game':
            change('<a class="logo pg-logo" href="index.html" aria-label="PlayGamely, на главную">PlayGamely</a>',logo)
            change('</head>','<link rel="stylesheet" href="/portal-design.css">\n</head>')
        elif page=='index':
            tag='<section class="sec home-catalog" id="all">'
            change(tag,tree+tag)
        elif page=='account':
            change("let shopCat = 'frame';",gifts)
            change("const CATS = [","const CATS = [\n  ['gifts','Подарки','Коллекция для профиля'],")
            change("const n = c === 'badge' ?", "const n = c === 'gifts' ? giftItems().length : c === 'badge' ?")
            change('function renderList() {',"""function renderList() {
  if (shopCat === 'gifts') {
    $('shopList').innerHTML = '<h3 class="shop-sub">Подарки под ёлкой</h3><p class="mut shop-about">Выберите предмет, чтобы примерить его и узнать условия получения.</p><div class="shop-grid">'+giftItems().map(it=>itemTile(it.slot,it)).join('')+'</div>';
    return;
  }""")
        else:
            key="$('gameSettlementImport').disabled = !configured || !!closedAt;"
            change(key,key+"""
  if (!configured && !closedAt) $('gameSettlementStatus').textContent += ' Загрузка недоступна. Проверьте токен статистики РСЯ и настройки рекламных блоков на сервере.';""")
        change('</head>','<link id="pg-winter-v3" rel="stylesheet" href="/winter-portal-v3.css">\n</head>')
        path.write_text(s)
        path.chmod(0o644)

def run(*args):
    return sp.check_output(args).decode().strip()

def check(ok,msg):
    if not ok: raise RuntimeError(msg)

def stats_token():
    # Limit recovery to the site's former statistics integration. Never echo values.
    found=set()
    for root in [Path('/opt/playgamely-settlements'),Path('/opt/playgamely-rsya'),Path('/etc/playgamely'),Path('/etc/igrodrom'),Path('/opt/igrodrom')]:
        for pattern in ['*','*/*','*/*/*']:
            for f in root.glob(pattern):
                if not re.search(r'env|settlement|rsya|compose|yandex',f.name,re.I):continue
                if not f.is_file() or f.is_symlink() or f.stat().st_size>150000 or not f.resolve().is_relative_to(root):continue
                for line in f.read_text(errors='replace').splitlines():
                    match=re.fullmatch(r"""\s*(?:-\s*|export\s+)?YANDEX_STATS_TOKEN\s*[:=]\s*['"]?([a-zA-Z0-9._~-]{24,256})['"]?\s*(?:#.*)?""",line)
                    if match:found.add(match[1])
    return found.pop() if len(found)==1 else None

def get(url):
    return run('curl','--max-time','12','--retry','6','--retry-delay','2','--retry-all-errors','-fsS','https://playgamely.ru/'+url)

def deploy(contest):
    os.umask(0o077)
    os.chdir('/opt/igrodrom')
    compose=['docker','compose','-f','docker-compose.yml']
    current=run(*compose,'ps','-q','app')
    check(current and shutil.disk_usage('/').free>512*1024**2,'Проверьте app и место на диске')
    old=run('docker','inspect','-f','{{.Image}}',current)
    tag='playgamely-winter:'+time.strftime('%Y%m%d%H%M%S')
    backup=Path('/var/backups/igrodrom')/tag.replace(':','-')
    backup.mkdir(mode=0o700)
    env=Path('.env')
    original=env.read_bytes()
    shutil.copy2(env,backup/'.env')
    conf=json.loads(run(*compose,'config','--format','json'))['services']['app']['environment']
    updates={}
    if not (conf.get('YANDEX_STATS_TOKEN') or '').strip():
        token=stats_token()
        if not token and '--token' in sys.argv:
            import getpass
            token=getpass.getpass('OAuth Яндекса для статистики (ввод скрыт, Enter пропустить): ').strip()
            if token:check(re.fullmatch(r'[a-zA-Z0-9._~-]{24,256}',token),'Формат токена')
        if token: updates['YANDEX_STATS_TOKEN']=token
    if contest:updates['GAMEJAM_ENABLED']='1'
    def recipe(label,image):
        dest=backup/(label+'.yml')
        dest.write_text(json.dumps({'services':{'app':{'image':image}}}))
        return compose+['-f',str(dest)]
    run('docker','tag',old,tag+'-previous')
    before=recipe('rollback',tag+'-previous')
    after=recipe('release',tag)
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        d=root/'public'
        d.mkdir(mode=0o755)
        d.chmod(0o755)
        for page in pages:
            run('docker','cp',current+':/app/public/'+page+'.html',str(d/(page+'.html')))
        srv=root/'server'
        srv.mkdir()
        srv.chmod(0o755)
        run('docker','cp',current+':/app/server/game-ad-settlement.js',str(srv/'game-ad-settlement.js'))
        run('docker','cp',current+':/app/public/cabinet.html',str(d/'cabinet.html'))
        patch(d)
        for f in d.glob('*.html'):f.chmod(0o644)
        (root/'Dockerfile').write_text('FROM '+tag+'-previous\nCOPY public /app/public\nCOPY server /app/server\n')
        run('docker','build','-q','-t',tag,str(root))
    run('docker','run','--rm','--network','none','-e','GAMEJAM_ENABLED='+('1' if contest else '0'),'--entrypoint','sh',tag,'-ec',"""
      unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
      node server/index.js >/tmp/probe.log 2>&1 & pid=$!
      trap 'kill $pid 2>/dev/null || true' EXIT
      for i in $(seq 1 30); do
        if wget -qO /tmp/check http://127.0.0.1:3000/healthz 2>/dev/null; then
          grep -q refreshIncome public/cabinet.html
          for route in / /account /admin /game.html /gamejam; do
            if [ "$route" = /game.html ]; then grep -q pg-winter-v3 public/game.html; continue; fi
            wget -qO /tmp/page http://127.0.0.1:3000$route
            grep -q pg-winter-v3 /tmp/page
          done
          if [ "$GAMEJAM_ENABLED" = 1 ]; then wget -qO /tmp/jam.json http://127.0.0.1:3000/api/gamejam
            node -e "const j=require('/tmp/jam.json');if(j.prizes.join()!= '10000,6000,4000'||j.phase!='submissions'||Number(new Date(j.schedule.review))!=Date.parse('2026-12-26T00:00:00+03:00')) process.exit(1)"
           fi
          exit 0
        fi
        sleep 1
      done
      exit 2
    """)
    db=run('docker','exec',current,'node','-e',"""
      const db=new (require('node:sqlite').DatabaseSync)('/data/igrodrom.db',{readOnly:true});
      const dst='/tmp/winter-'+require('node:crypto').randomUUID()+'.db';
      db.prepare('VACUUM INTO ?').run(dst);db.close();console.log(dst)
    """)
    check(re.fullmatch(r'/tmp/winter-[a-f0-9-]+\.db',db),'Ошибка копирования')
    run('docker','cp',current+':'+db,str(backup/'igrodrom.db'))
    check((backup/'igrodrom.db').stat().st_size and shutil.disk_usage('/').free>400*1024**2,'Проверьте резервную копию')
    def write(data):
        temp=Path('.env.'+backup.name)
        with temp.open('xb') as f:f.write(data)
        os.replace(temp,env)
    check(original==env.read_bytes() and run(*compose,'ps','-q','app')==current,'Состояние сервера изменилось')
    up=['up','-d','--no-deps','--no-build','--force-recreate','app']
    switching=False
    try:
        if updates:
            kept=b''.join(line for line in original.splitlines(True) if line.split(b'=',1)[0].strip().decode().removeprefix('export ') not in updates)
            write(kept+b'\n'+''.join(k+'='+v+'\n' for k,v in updates.items()).encode())
        new=json.loads(run(*after,'config','--format','json'))['services']['app']['environment']
        check(new=={**conf,**updates},'Проверьте настройки Docker Compose')
        switching=True
        run(*after,*up)
        check(json.loads(get('healthz'))['ok'],'Ошибка запуска')
        for route in ['','game/murmerzh','admin','account','gamejam']:
            check('pg-winter-v3' in get(route),'Ошибка страницы '+route)
        check('.pg-tree' in get('winter-portal-v3.css'),'Не загрузились стили')
        check('refreshIncome' in get('cabinet'),'Кабинет не обновлён')
        cfg=json.loads(get('api/config'))
        check(cfg['ads']['provider']=='yandex' and len([v for v in cfg['ads']['yandex'].values() if v])>=8,'Ошибка РСЯ')
        if contest:
            jam=json.loads(get('api/gamejam'))
            check(jam.get('prizes')==[10000,6000,4000] and jam.get('phase')=='submissions','Проверьте геймджем')
        project=run('docker','inspect','-f','{{index .Config.Labels "com.docker.compose.project"}}',run(*compose,'ps','-q','app'))
        run('docker','tag',tag,project+'-app:latest')
    except BaseException:
        if updates:write(original)
        if switching:run(*before,*up)
        raise
    print('Опубликовано. Копия:',backup)
    print('Токен статистики подключён' if new.get('YANDEX_STATS_TOKEN') else 'Для отчётов отсутствует YANDEX_STATS_TOKEN')


if __name__=='__main__':
    if '--publish' in sys.argv:
        deploy(True)
    else:
        print('Для публикации конкурса и оформления укажите --publish')
