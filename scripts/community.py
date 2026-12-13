import re,sys,os,time,subprocess,tempfile,json,shutil
from pathlib import Path
from urllib.request import urlopen
files=['server/community-tree.js','public/tree.html','public/tree.js','public/tree.css','public/profile-art/aurora.svg','public/profile-art/aurora-still.svg']
files+=['public/'+n for n in ['gamejam.js','gamejam.html','festival.css','pine.js','collection-v4.js','fir-v4.svg','collection-v4.css']+[f'toy{i}.svg' for i in range(9)]]
files.append('public/boutique.css')
targets=['public/ads.js','server/app.js','server/shop.js','public/app.js','public/index.html','public/account.html','public/game.html']
def patch(path,s):
    def change(a,b):
        nonlocal s
        if s.count(a)!=1:raise ValueError(path+' '+a)
        s=s.replace(a,b)
    if path=='public/ads.js':
        if 'homeBannerState' in s:return s
        change("if (!blockId) return null;\n      const report = placement", """const home = placement === 'home';
      const state = value => { if (home) el.dataset.homeBannerState = value; };
      if (!blockId) { state('missing-block'); return null; }
      state('loading');
      const report = placement""")
        change("if (!container.isConnected || !container.getClientRects().length) return finish(null);", """if (!container.isConnected || !container.getClientRects().length) {
            state('not-visible');
            return finish(null);
          }
          state('requested');""")
        change("""onRender: (data) => finish(['direct', 'rtb'].includes(data?.product) ? 'banner' : null),""","""onRender: (data) => {
              if (['direct','rtb'].includes(data?.product)) return finish('banner');
              if (!home) return finish(null);
              if (data?.isEmpty || data?.error) return finish('no_fill');
              // Other formats can finish inserting their iframe after onRender.
              requestAnimationFrame(() => {
                if (container.querySelector('iframe, img, video')) finish('banner');
              });
            },""")
        change("""if (report) window.Ya.Context.AdvManager.render(params, () => finish('no_fill'));
          else window.Ya.Context.AdvManager.render(params);""","""if (home || report) window.Ya.Context.AdvManager.render(params, () => finish('no_fill'));
          else window.Ya.Context.AdvManager.render(params);""")
        change("""report?.(result === 'banner' ? 'shown' : result || 'unconfirmed');""","""if (home && el.dataset.homeBannerState !== 'not-visible') {
        const frame = container.querySelector('iframe');
        const visible = frame && frame.getBoundingClientRect().height > 1;
        if (!result && visible) { state('rendered'); return 'banner'; }
        state(result === 'banner' ? 'rendered' : result || (el.dataset.homeBannerState === 'loading' ? 'sdk-unavailable' : 'unconfirmed'));
      }
      report?.(result === 'banner' ? 'shown' : result || 'unconfirmed');""")
        return s
    if path=='server/app.js' and 'import {communityTree}' in s:return s
    if path=='server/shop.js' and 'frame:aurora' in s:return s
    if path=='public/app.js' and 'aurora.svg' in s:return s
    if path=='server/app.js':
        s="import {communityTree} from './community-tree.js';\n"+s
        change('  const shop = createShop(','''  const fir = communityTree({db, now, send, readJson, HttpError, currentUser, requireUser});
  const shop = createShop(''')
        change('if (user) rewards.onPlay(user.id, id);','if (user) { rewards.onPlay(user.id, id); fir.play(user.id); }')
        change("if (p === '/api/me' && m === 'GET') {","if (p === '/api/tree' && (m === 'GET' || m === 'POST')) return fir.handle(req,res);\n    if (p === '/api/me' && m === 'GET') {")
    elif path=='server/shop.js':
        change('const FRAME_IDS = ','''const aurora = {id:'frame:aurora',slot:'frame',key:'aurora',title:'Северное сияние',tier:'exclusive',anim:true,price:0};
ITEM.set(aurora.id,aurora);
const FRAME_IDS = ''')
        change('const SLOTS = ', "FRAME_IDS.add('aurora');\nconst SLOTS = ")
        change('return item && !item.invite ?', 'return item && item !== aurora && !item.invite ?')
        change('if (item.invite) throw', "if (item === aurora) throw new HttpError(403,'Награда за три игрушки');\n    if (item.invite) throw")
        change('items: ITEMS.map(', 'items: (owned.has(aurora.id) ? [aurora,...ITEMS] : ITEMS).map(')
    elif path=='public/app.js':
        change('const PROFILE_ART = Object.freeze({','const PROFILE_ART = Object.freeze({"aurora":"/profile-art/aurora.svg",')
    elif path.endswith('.html'):
        link='<a href="/tree" class="fir-nav">Общая ёлка</a>'
        if link not in s:
            pos=s.index('</nav>',s.index('<header'))
            s=s[:pos]+link+s[pos:]
            change('</head>','<link rel="stylesheet" href="/tree.css">\n</head>')
        s=s.replace('src="app.js"','src="app.js?v=fir5"')
        s=re.sub(r'collection-v4\.js(?:\?v=(?:fir5|6))?"','collection-v4.js?v=7"',s)
        if path=='public/account.html':
            if 'boutique.css' not in s:
                change('</head>','<link rel="stylesheet" href="/boutique.css">\n</head>')
                change('const tierText = (it) => ', "const tierText = (it) => it.id==='frame:aurora' ? 'За ёлку' : ")
                change('Досмотрено ${it.views} из ${it.viewsNeeded}. Предмет откроется после всех просмотров.', 'Или откройте за рекламу · ${it.views} из ${it.viewsNeeded} просмотров')
            s=s.replace('Витрина и подарки','Витрина').replace("'gifts','Подарки'","'gifts','Образы'").replace('Подарки под ёлкой','Образы профиля')
        if path=='public/index.html' and 'ads.js?v=home7' not in s:
            change('src="ads.js?v=rsya-only-1"' if 'src="ads.js?v=rsya-only-1"' in s else 'src="ads.js"','src="ads.js?v=home7"')
            change("void IgrAds.banner(ad, 'home');","""void IgrAds.banner(ad, 'home').then(() => {
    if (ad.dataset.homeBannerState === 'not-visible') {
      homeAdStarted = false;
      if (!ad.classList.contains('catalog-ad-filtered') && !document.hidden) {
        const retry = () => {
          if (!ad.classList.contains('catalog-ad-filtered')) updateHomeAd(true);
        };
        if (!ad.dataset.visibilityRetry) {
          ad.dataset.visibilityRetry = '1';
          requestAnimationFrame(retry);
        }
      }
    }
  });""")
        if path=='public/index.html' and '/festival.css' not in s:
            change('src="gamejam.js"','src="gamejam.js?v=6"')
            change('</head>','<link rel="stylesheet" href="/festival.css">\n</head>')
    return s

def run(*args):
    return subprocess.check_output(args,text=True).strip()

def check(ok,msg):
    if not ok:raise RuntimeError(msg)

def deploy(rev):
    check(re.fullmatch('[0-9a-f]{40}',rev),'revision')
    os.chdir('/opt/igrodrom')
    os.umask(0o077)
    compose=['docker','compose','-f','docker-compose.yml']
    current=run(*compose,'ps','-q','app')
    check(current and shutil.disk_usage('/').free>512*1024**2,'Проверьте app и свободное место')
    def get(route):
        return run('curl','-fsS','--max-time','10','--retry','5','--retry-delay','2','--retry-all-errors','https://playgamely.ru/'+route)
    def banner_ok():
        try:
            return '#pgCollection{' in get('collection-v4.css') and '<svg' in get('fir-v4.svg')
        except subprocess.CalledProcessError:
            return False
    if banner_ok() and 'boutique.css' in get('account') and 'festival.css' in get('') and 'pine.js' in get('tree') and 'toys' in json.loads(get('api/tree')):
        print('Уже установлено');return
    cfg=json.loads(get('api/config'))
    old=run('docker','inspect','-f','{{.Image}}',current)
    project=run('docker','inspect','-f','{{index .Config.Labels "com.docker.compose.project"}}',current)
    tag='playgamely-fir:'+time.strftime('%Y%m%d%H%M%S')
    backup=Path('/var/backups/igrodrom')/tag.replace(':','-')
    backup.mkdir(mode=0o700)
    def recipe(label,image):
        dest=backup/(label+'.yml')
        dest.write_text(json.dumps({'services':{'app':{'image':image}}}))
        return compose+['-f',str(dest)]
    run('docker','tag',old,tag+'-previous')
    before=recipe('rollback',tag+'-previous')
    after=recipe('release',tag)
    with tempfile.TemporaryDirectory() as t:
        root=Path(t)
        for d in ['server','public','public/profile-art']:
            (root/d).mkdir()
            (root/d).chmod(0o755)
        for name in targets:
            p=root/name
            run('docker','cp',current+':/app/'+name,str(p))
            p.write_text(patch(name,p.read_text()))
            p.chmod(0o644)
        for name in files:
            with urlopen('https://raw.githubusercontent.com/TopSteam53/igrodrom/'+rev+'/'+name,timeout=30) as r:
                (root/name).write_bytes(r.read())
            (root/name).chmod(0o644)
        (root/'Dockerfile').write_text('FROM '+tag+'-previous\nCOPY public /app/public\nCOPY server /app/server\n')
        run('docker','build','-q','-t',tag,t)
    run('docker','run','--rm','--network','none','--entrypoint','sh',tag,'-ec',"""
      unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
      grep -q '#pgCollection{' public/collection-v4.css
      grep -q '<svg' public/fir-v4.svg
      node --check public/tree.js
      node --check public/pine.js
      node --check public/gamejam.js
      grep -q festivalPlayers public/gamejam.html
      grep -q 'collection-v4.js?v=7' public/index.html
      node server/index.js >/tmp/probe.log 2>&1 & pid=$!
      trap 'kill $pid 2>/dev/null || true' EXIT
      for i in $(seq 1 30); do
        if wget -qO /tmp/tree http://127.0.0.1:3000/api/tree 2>/dev/null; then
          grep -q toys /tmp/tree
          wget -qO- http://127.0.0.1:3000/tree | grep -q branches
          grep -q pgCollection public/index.html
          exit 0
        fi
        sleep 1
      done
      tail -15 /tmp/probe.log; exit 1
    """)
    size=int(run('docker','exec',current,'stat','-c','%s','/data/igrodrom.db'))
    check(shutil.disk_usage('/').free>2*size+400*1024**2,'Нужно место для копии базы')
    db=run('docker','exec',current,'node','-e',"""
      const db=new (require('node:sqlite').DatabaseSync)('/data/igrodrom.db',{readOnly:true});
      const dst='/tmp/winter-'+require('node:crypto').randomUUID()+'.db';
      db.prepare('VACUUM INTO ?').run(dst);db.close();console.log(dst)
    """)
    check(re.fullmatch(r'/tmp/winter-[a-f0-9-]+\.db',db),'Ошибка копирования')
    run('docker','cp',current+':'+db,str(backup/'igrodrom.db'))
    check((backup/'igrodrom.db').stat().st_size and shutil.disk_usage('/').free>400*1024**2,'Проверьте резервную копию')
    check(run(*compose,'ps','-q','app')==current,'Приложение изменилось')
    up=['up','-d','--no-deps','--no-build','--force-recreate','app']
    try:
        run(*after,*up)
        check(json.loads(get('healthz'))['ok'],'Запуск')
        check(banner_ok(),'Баннер ёлки')
        check('boutique.css' in get('account') and 'homeBannerState' in get('ads.js?v=home7'),'Витрина и РСЯ')
        check('festivalPlayers' in get('gamejam') and 'pine.js' in get('tree'),'Витрина')
        check('toys' in json.loads(get('api/tree')) and 'branches' in get('tree'),'Ёлка')
        check('fir-nav' in get('') and 'fir-nav' in get('account'),'Навигация')
        check(json.loads(get('api/config'))['ads']==cfg['ads'],'РСЯ')
        run('docker','tag',tag,project+'-app:latest')
    except BaseException:
        run(*before,*up)
        raise
    print('Готово https://playgamely.ru/tree Копия:',backup)
if __name__=='__main__':deploy(sys.argv[1])
