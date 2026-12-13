"""Apply only the static portal changes to the installed PlayGamely build."""
from pathlib import Path
import json, os, re, shutil, subprocess, sys, tempfile, time
from urllib.request import urlopen

assets=['collection-v4.css','collection-v4.js','fir-v4.svg','winter.js']
collection='<section id="pgCollection" aria-label="Зимняя коллекция" hidden></section>'
def patch(name,html):
    if 'collection-v4.css' in html or name=='cabinet-test.html':return html
    def swap(old,new):
        nonlocal html
        if html.count(old)!=1:raise RuntimeError(name+' '+old[:50])
        html=html.replace(old,new)
    links='<link rel="stylesheet" href="/collection-v4.css">\n'
    if name=='index.html':
        ad=re.search(r'<aside [^>]*id="homeAdBanner"[^>]*></aside>',html).group()
        swap('      '+ad+'\n','')
        a=html.index('<a class="pg-tree"')
        b=html.index('<section class="sec home-catalog"',a)
        html=html[:a]+ad+'\n  '+collection+'\n  '+html[b:]
        swap('const CARDS_BEFORE_AD = 12;\n','')
        swap('list.length > CARDS_BEFORE_AD','list.length > 0')
        swap('games.length > CARDS_BEFORE_AD','games.length > 0')
        swap('  const split = homeAdEligible ? CARDS_BEFORE_AD : list.length;\n','')
        swap('list.slice(0, split).map(tile)','list.map(tile)')
        swap("  $('gridEnd').innerHTML = list.slice(split).map((game, i) => tile(game, split + i)).join('');","  $('gridEnd').replaceChildren();")
    elif 'class="top pg-header"' in html:
        if 'portal-design.css' not in html:
            links='<link rel="stylesheet" href="/portal-design.css">\n'+links
        html=re.sub(r'<a class="logo pg-logo"[^>]*>PlayGamely</a>', '<a class="logo pg-logo" href="index.html" aria-label="PlayGamely, на главную"><svg aria-hidden="true" class="pad" viewBox="0 0 13 11" fill=currentColor><path fill-rule="evenodd" d="M2 0h1v1H2zm8 0h1v1h-1zM3 1h1v1H3zm6 0h1v1H9zM2 2h9v1h1v2h1v5H9V8H4v2H0V5h1V3h1zm1 2v1H2v1h1v1h1V6h1V5H4V4zm6 0v1h1V4zM8 6v1h1V6z"/></svg><span>Play<b>Gamely</b></span></a>',html,count=1)
        links+='<link rel="stylesheet" href="/winter.css"><script defer src="/winter.js?v=4"></script>\n'
        if name in ['account.html','developers.html','developer.html','cabinet.html','login.html','contacts.html','terms.html','privacy.html','tournament.html','partner.html'] and 'class="pg-nav"' not in html:
            pos=html.index('</a>',html.index('class="logo pg-logo"'))+4
            html=html[:pos]+'\n  <nav class="pg-nav" aria-label="Основная навигация"><a href="/#all">Игры</a><a href="/gamejam">Геймджем</a></nav>'+html[pos:]
        if name=='account.html':
            html=html.replace('id="tab-shop">Витрина</button>','id="tab-shop">Витрина и подарки</button>')
            stage='<div class="panel shop-stage" id="shopStage">'
            swap(stage,collection+'\n    '+stage)
            swap('  renderList();\n}',"  renderList();\n  document.getElementById('pgCollection').dispatchEvent(new Event('shoprender'));\n}")
    else:return html
    if name in ('index.html','account.html'): links+='<script defer src="/collection-v4.js"></script>\n'
    swap('</head>',links+'</head>')
    return html

def run(*args,data=None):
    return subprocess.check_output(args,input=data).decode().strip()
def check(ok,msg):
    if not ok:raise RuntimeError(msg)
def deploy(rev):
    check(re.fullmatch('[a-f0-9]{40}',rev),'revision')
    os.chdir('/opt/igrodrom')
    os.umask(0o077)
    app=run('docker','compose','-f','docker-compose.yml','ps','-q','app')
    check(app and shutil.disk_usage('/').free>200*1024**2,'Проверьте app и место на диске')
    def read(name):
        return subprocess.check_output(['docker','exec',app,'cat','/app/public/'+name])
    def put(name,content):
        run('docker','exec','-i','-u','0',app,'sh','-ec',
            'cd /app/public; cat > "$1.tmp"; chmod 644 "$1.tmp"; mv -f "$1.tmp" "$1"','sh',name,data=content)
    def get(route):
        return run('docker','exec',app,'wget','-qO-','http://127.0.0.1:3000/'+route)
    def ads():
        return json.loads(get('api/config'))['ads']['yandex']['homeBanner']
    block=ads()
    check(block,'Нет блока РСЯ')
    pages=run('docker','exec',app,'sh','-c','cd /app/public && ls *.html').splitlines()
    originals={}
    files={}
    for name in assets:
        with urlopen('https://raw.githubusercontent.com/TopSteam53/igrodrom/'+rev+'/public/'+name,timeout=20) as r:
            files[name]=r.read()
        if subprocess.call(['docker','exec',app,'test','-f','/app/public/'+name])==0:
            originals[name]=read(name)
    for name in pages:
        if not re.fullmatch('[a-z0-9-]+.html',name):continue
        src=read(name).decode()
        new=patch(name,src)
        if src!=new:
            originals[name]=src.encode()
            files[name]=new.encode()
    if 'collection-v4.css' in get('') and all(originals.get(n)==b for n,b in files.items()):
        print('Уже установлено');return
    check(all(n+'.html' in files for n in ['index','account','admin','game','cabinet','gamejam']),'Другая версия страниц')
    stamp=time.strftime('%Y%m%d%H%M%S')
    tag='playgamely-ui:'+stamp
    backup=Path('/var/backups/igrodrom')/('ui-'+stamp)
    backup.mkdir(mode=0o700)
    for n,b in originals.items():(backup/n).write_bytes(b)
    old=run('docker','inspect','-f','{{.Image}}',app)
    project=run('docker','inspect','-f','{{index .Config.Labels "com.docker.compose.project"}}',app)
    run('docker','tag',old,tag+'-old')
    with tempfile.TemporaryDirectory() as t:
        root=Path(t)
        p=root/'public'
        p.mkdir()
        p.chmod(0o755)
        for n,b in files.items():
            (p/n).write_bytes(b)
            (p/n).chmod(0o644)
        (root/'Dockerfile').write_text('FROM '+tag+'-old\nCOPY public /app/public\n')
        run('docker','build','-q','-t',tag,t)
    try:
        for n,b in files.items():put(n,b)
        for route in ['','account','admin','cabinet','gamejam','game/murmerzh']:
            check('collection-v4.css' in get(route),'Ошибка '+route)
        check('pg-mask' in get('collection-v4.js') and json.loads(get('healthz'))['ok'] and ads()==block,'Ошибка проверки')
        run('docker','tag',tag,project+'-app:latest')
    except BaseException:
        for n,b in originals.items():put(n,b)
        raise
    print('Готово. Страницы и блок РСЯ проверены. Копия:',backup)
if __name__=='__main__':deploy(sys.argv[1])
