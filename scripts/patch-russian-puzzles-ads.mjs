import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const version = 'pg-level-ad=1';
const dir = process.argv[2];
if (!dir || path.basename(path.resolve(dir)) !== 'b54cb5c9c7e5bc1c') {
  throw new Error('Укажите папку опубликованной конкурсной версии «Пазлов Русские Сказки»');
}

const hashes = {
  'gamepush/anuncios.js': '9ed992974300d1e05d57f7a3fd4a9fed982bec365ed12ef8d1d9cf37998b398d',
  'main.js': '8c4c823f902b5021fd6828c3746a44162bd4e5acf97166c8da75695c78caf157',
  'index.html': '47a3936632126a212cb22d1598e801d4319c09445595588cd0db4f8aabe17fd4',
};
const contents = Object.fromEntries(await Promise.all(Object.keys(hashes).map(async (name) =>
  [name, await fs.readFile(path.join(dir, name), 'utf8')])));

function replaceOnce(source, before, after) {
  const first = source.indexOf(before);
  if (first < 0 || first !== source.lastIndexOf(before)) throw new Error('Ожидаемый участок сборки не найден');
  return source.replace(before, after);
}

if (contents['index.html'].includes(version) && contents['main.js'].includes(version) && contents['gamepush/anuncios.js'].includes('afterLevel')) {
  console.log('Реклама после пазла уже подключена');
  process.exit(0);
}
for (const [name, expected] of Object.entries(hashes)) {
  if (createHash('sha256').update(contents[name]).digest('hex') !== expected) {
    throw new Error(`Сборка отличается от проверенной версии: ${name}`);
  }
}

let ads = replaceOnce(contents['gamepush/anuncios.js'], 'async function M(){', 'async function M(afterLevel=false){');
ads = replaceOnce(ads, 'if(o()-s<v)return', 'if(!afterLevel&&o()-s<v)return');
ads = replaceOnce(ads, 'showFullscreenAdv({callbacks:', 'showFullscreenAdv({afterLevel,callbacks:');

let game = replaceOnce(contents['main.js'], 'gamepush/anuncios.js?v=6724a11f6d', `gamepush/anuncios.js?v=6724a11f6d&${version}`);
game = replaceOnce(game,
  ',o("m-fin-siguiente").addEventListener("click",async()=>{if(l.tocar("clic"),g){m.cerrar();',
  ';let pgLevelAdBusy=false;o("m-fin-siguiente").addEventListener("click",async()=>{if(pgLevelAdBusy)return;if(l.tocar("clic"),g){if(at){pgLevelAdBusy=true;try{await le(true)}finally{pgLevelAdBusy=false}}m.cerrar();');
let index = replaceOnce(contents['index.html'], 'src="main.js?v=6724a11f6d"', `src="main.js?v=6724a11f6d&amp;${version}"`);
index = replaceOnce(index, 'src="/sdk.js"', `src="/sdk.js?${version}"`);

for (const [name, text] of [['gamepush/anuncios.js', ads], ['main.js', game]]) {
  const check = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: text });
  if (check.status !== 0) throw new Error(`Ошибка синтаксиса после правки: ${name}`);
}

for (const [name, text] of [['gamepush/anuncios.js', ads], ['main.js', game], ['index.html', index]]) {
  const file = path.join(dir, name);
  const current = await fs.stat(file);
  const temporary = `${file}.pg-level-ad.tmp`;
  await fs.writeFile(temporary, text, { flag: 'wx', mode: current.mode });
  await fs.rename(temporary, file);
}
console.log('Переход между пазлами подключён к рекламному SDK');
