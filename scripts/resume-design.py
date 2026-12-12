"""Verify the existing design image against a PlayGamely ad configuration before switching."""
import json
import os
import re
import shutil
import subprocess as sp
import sys
import time
from pathlib import Path

IMAGE = 'playgamely-design:d5983692e6a1'
ROOT = Path('/opt/igrodrom')
BACKUPS = Path('/var/backups/igrodrom')
KEY = 'ADS_YANDEX_'
FIELDS = {
    'FULLSCREEN_DESKTOP':'fullscreenDesktop', 'FULLSCREEN_TOUCH':'fullscreenTouch',
    'REWARDED_DESKTOP':'rewardedDesktop', 'REWARDED_TOUCH':'rewardedTouch',
    'GAME_SIDE':'gameSide', 'GAME_FLOOR_TOUCH':'floorTouch',
    'BANNER':'banner', 'HOME_BANNER':'homeBanner',
}
BLOCK = re.compile(r'R-A-[0-9]+-[0-9]+')

def require(ok, reason):
    if not ok:
        raise SystemExit(reason)

def run(*args):
    return sp.check_output(args).decode().strip()

def blocks(text):
    result = {}
    for line in text.splitlines():
        m = re.fullmatch(r"""\s*(?:-\s*|export\s+)?ADS_YANDEX_([A-Z_]+)\s*[:=]\s*['"]?(R-A-[0-9]+-[0-9]+)['"]?\s*(?:#.*)?""",line)
        if m and m[1] in FIELDS:
            require(m[1] not in result or result[m[1]]==m[2], 'Повтор блока с разными значениями: '+m[1])
            result[m[1]]=m[2]
    return result

def validate(values):
    for kind in ['REWARDED','FULLSCREEN']:
        require(any(k.startswith(kind+'_') for k in values), 'Нет блоков '+kind)
    require(all(BLOCK.fullmatch(v) for v in values.values()), 'Неверный формат блока')
    require(len({v.rsplit('-',1)[0] for v in values.values()})==1,'Найдены разные площадки РСЯ')

def check(data, values):
    ads=data['ads']
    require(ads['provider']=='yandex' and ads['banner']=='yandex','Сеть не РСЯ')
    for name, value in values.items():
        require(ads['yandex'].get(FIELDS[name])==value,'Не подключён блок '+name)
    print('РСЯ:', ', '.join(sorted(values)),flush=True)

def verify_image(image,env,values):
    code = """
    unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
    node server/index.js >/tmp/test.log 2>&1 & pid=$!
    trap 'kill "$pid" 2>/dev/null || true' EXIT
    for i in $(seq 1 35); do
      kill -0 "$pid"
      if wget -qO /tmp/config.json http://127.0.0.1:3000/api/config 2>/dev/null; then
        cat /tmp/config.json
        exit 0
      fi
      sleep 1
    done
    exit 2
    """
    result=run('docker','run','--rm','--network','none','--env-file',env,'--entrypoint','sh',image,'-ec',code)
    check(json.loads(result),values)

def get(route):
    return run('curl','--retry','6','--retry-delay','2','--retry-all-errors','--max-time','12','-fsS','https://playgamely.ru/'+route)

def inventory():
    seen = set()
    for root in [ROOT, BACKUPS, *Path('/opt').glob('playgamely*')]:
        for pattern in ('*','*/*','*/*/*'):
            for path in root.glob(pattern):
                if not ('env' in path.name.lower() or path.suffix in ('.yaml','.yml','.sh')):
                    continue
                if path.is_symlink() or not path.is_file() or path.stat().st_size > 1024**2:
                    continue
                try:
                    values = blocks(path.read_text(errors='replace'))
                except SystemExit:
                    print('Конфликтующие значения',path)
                    continue
                if not values:
                    continue
                signature = tuple(sorted(values.items()))
                if signature not in seen:
                    seen.add(signature)
                    print(path, len(values), ','.join(sorted(values)))
    if not seen:
        print('Нет настроек формата ADS_YANDEX_...=R-A-...')

def placements(root):
    values={}
    for pattern in ('playgamely-entry-pass/*/compose.yml','playgamely-rewarded/*/compose.yml',
                    'playgamely-yandex/*/compose.yml','playgamely-game-ads/*/rsya-blocks.yml'):
        for path in root.glob(pattern):
            if path.is_symlink() or not path.resolve().is_relative_to(root):
                continue
            for key,value in blocks(path.read_text()).items():
                require(values.get(key,value)==value, 'Конфликт блока '+key)
                values[key]=value
    require(values.keys()==FIELDS.keys(),'Проверьте блоки РСЯ: '+str(FIELDS.keys()-values.keys()))
    return values

def apply_layout(current,image):
    # Make the layout independent of the ad network and keep the running handlers.
    backup=BACKUPS/time.strftime('layout-%Y%m%d-%H%M%S')
    backup.mkdir(mode=0o700)
    stage=backup/'new'
    stage.mkdir()
    probe=run('docker','create','--network','none',image)
    try:
        for name in ['home.css','portal-design.css','gamejam.js','gamejam.css','admin.html']:
            run('docker','cp',probe+':/app/public/'+name,str(stage/name))
    finally:
        run('docker','rm','-v',probe)
    logo=re.search(r'<a class="logo pg-logo"[^>]*>.*?</a>',(stage/'admin.html').read_text(),re.S)
    require(logo and 'catalog-grid-group' in (stage/'home.css').read_text(),'Проверьте стили образа')
    files=['home.css','portal-design.css','gamejam.css','gamejam.js']
    for page in ['account','admin','cabinet','developers']:
        name=page+'.html'
        run('docker','cp',current+':/app/public/'+name,str(backup/name))
        html=(backup/name).read_text()
        if 'logo pg-logo' in html:
            continue
        cls='pg-admin-page' if page=='admin' else 'pg-secondary-page'
        html=html.replace('<body>',f'<body class="pg-page {cls}">',1).replace('<header class="top">','<header class="top pg-header">',1)
        html=html.replace(' — Gamely</title>',' — PlayGamely</title>',1)
        html,n=re.subn(r'<a class="logo"[^>]*>.*?</a>',lambda m:logo[0],html,count=1,flags=re.S)
        require(n and 'portal-design.css' in html and 'pg-page' in html,'Проверьте страницу '+page)
        (stage/name).write_text(html)
        files.append(name)
    for name in files:
        if name.endswith('.css') or name.endswith('.js'):
            if run('docker','exec',current,'sh','-c','if test -f /app/public/'+name+'; then echo yes; fi'):
                run('docker','cp',current+':/app/public/'+name,str(backup/name))
        (stage/name).chmod(0o644)
        run('docker','cp',str(stage/name),current+':/app/public/'+name)
    require('catalog-grid-group' in get('home.css'),'Проверьте home.css')
    print('Сетка каталога обновлена. Копия:',backup,flush=True)

def main():
    os.umask(0o077)
    os.chdir(ROOT)
    if len(sys.argv)==1:
        inventory()
        return
    compose=['docker','compose','-f','docker-compose.yml']
    current=run(*compose,'ps','-q','app')
    require(current, 'Нет запущенного app')
    old=run('docker','inspect','-f','{{.Image}}',current)
    image=run('docker','image','inspect','-f','{{.Id}}',IMAGE)
    require(image.startswith('sha256:72775cb85bd2'),'Проверьте хеш собранного образа')
    require(shutil.disk_usage('/var/lib/docker').free>640*1024**2,'Недостаточно места')
    require(json.loads(get('healthz')).get('ok'),'Сайт недоступен')
    if sys.argv[1]=='--publish':
        apply_layout(current,image)
        values=placements(Path('/opt'))
    else:
        source=Path(sys.argv[1]).resolve(strict=True)
        require(source.is_relative_to(BACKUPS) or source.is_relative_to(Path('/opt')), 'Неверный путь')
        values=blocks(source.read_text())
    validate(values)
    cfg=json.loads(run(*compose,'config','--format','json'))['services']['app']
    env=cfg['environment']
    for name, field in FIELDS.items():
        active=env.get(KEY+name)
        if active:
            require(active==values.get(name),'Проверьте текущее значение '+name)
    restored={KEY+k:v for k,v in values.items()}
    restored.update(ADS_PROVIDER='yandex',ADS_BANNER='yandex')
    backup=BACKUPS/time.strftime('rsya-design-%Y%m%d-%H%M%S')
    backup.mkdir(mode=0o700)
    ad_file=backup/'rsya.env'
    ad_file.write_text(''.join(k+'='+v+'\n' for k,v in restored.items()))
    verify_image(image,ad_file,values)
    base=ROOT/'.env'
    require(not base.is_symlink(), 'Проверьте путь .env')
    previous=base.read_bytes()
    shutil.copy2(base,backup/'.env')
    rollback='playgamely-rollback:before-rsya-'+str(int(time.time()))
    run('docker','tag',old,rollback)
    def override(name,tag):
        dest=backup/(name+'.yml')
        dest.write_text(json.dumps({'services':{'app':{'image':tag}}}))
        return [*compose,'-f',str(dest)]
    before=override('rollback',rollback)
    after=override('release',IMAGE)
    db=run('docker','exec',current,'node','-e',"""
      const {DatabaseSync}=require('node:sqlite');
      const db=new DatabaseSync('/data/igrodrom.db',{readOnly:true});
      const path='/tmp/backup-'+require('node:crypto').randomUUID()+'.db';
      db.prepare('VACUUM INTO ?').run(path);
      db.close();
      console.log(path);
    """)
    require(re.fullmatch(r'/tmp/backup-[a-f0-9-]+\.db',db),'Ошибка копирования БД')
    run('docker','cp',current+':'+db,str(backup/'igrodrom.db'))
    require((backup/'igrodrom.db').stat().st_size>0,'Пустая копия')
    require(shutil.disk_usage(BACKUPS).free>512*1024**2,'Недостаточно места после копирования')
    print('Копия:',backup,flush=True)
    def write_env(data):
        tmp=ROOT/('.env.'+backup.name)
        with tmp.open('xb') as f:
            f.write(data)
        os.replace(tmp,base)
    require(run(*compose,'ps','-q','app')==current and base.read_bytes()==previous,'Изменения во время проверки')
    require(run('docker','image','inspect','-f','{{.Id}}',IMAGE)==image,'Сменился образ')
    up=['up','-d','--no-deps','--no-build','--force-recreate','app']
    switched=False
    try:
        lines=previous.splitlines(keepends=True)
        kept=b''.join(line for line in lines if line.split(b'=',1)[0].strip().decode().removeprefix('export ') not in restored)
        write_env(kept+b'\n# PlayGamely RSYA\n'+ad_file.read_bytes())
        actual=json.loads(run(*after,'config','--format','json'))['services']['app']['environment']
        require(actual=={**env,**restored},'Настройки Compose отличаются от ожидаемых')
        switched=True
        run(*after,*up)
        require(json.loads(get('healthz')).get('ok'),'Ошибка запуска')
        check(json.loads(get('api/config')),values)
        games=json.loads(get('api/games'))['games']
        require(games and all(g.get('ad_'+kind+'_provider')=='yandex' for g in games for kind in ('fullscreen','rewarded')),'Проверьте сеть в каталоге')
        for url,mark in [('','festive.css'),('home.css','catalog-grid-group'),('admin','logo pg-logo'),('account','logo pg-logo'),('cabinet','logo pg-logo'),('developers','logo pg-logo'),('play/465a35d9aae15df1/','Зимний сезон'),('ads.js','yandex.ru/ads/system/context.js')]:
            require(mark in get(url),'Не прошла проверка '+url)
        require(get('play/3c852adb8e21d886/js/game.js')==run('docker','exec',run(*compose,'ps','-q','app'),'cat','/app/public/releases/perekup/js/game.js'),'Нужна проверка Перекупа')
        project=run('docker','inspect','-f','{{index .Config.Labels "com.docker.compose.project"}}',run(*compose,'ps','-q','app'))
        run('docker','tag',image,project+'-app:latest')
    except BaseException:
        write_env(previous)
        if switched:
            print('Возвращаю предыдущий образ',flush=True)
            run(*before,*up)
            get('healthz')
        raise
    print('Выложено. Игры с РСЯ:',len(games))
if __name__=='__main__':
    main()
