import { sha256 } from './auth.js';

const difficulty = ['лёгкий', 'средний', 'сложный'];
const byDifficulty = (prefix, label, unit) => difficulty.map((name, index) => [`${prefix}-${index}`, `${label}, ${name}`, unit]);
const operations = ['Сложение', 'Вычитание', 'Умножение', 'Деление'];
const arithmetic = difficulty.flatMap((name, diff) => Array.from({ length: 15 }, (_, index) => {
  const mask = index + 1;
  const label = operations.filter((_, bit) => mask & (1 << bit)).join(' и ');
  return [`points-${diff}-${mask}`, `${label}, ${name}`];
}));

const releases = {
  '2048': [['points', 'Очки за партию']],
  airhockey: byDifficulty('goal-diff', 'Разница шайб против компьютера'),
  ballsort: [['level', 'Пройденный уровень']],
  blockpuzzle: [['points', 'Очки за партию']],
  breakout: [['main', 'Очки']],
  busy: [['picture', 'Собранная картина']],
  checkers: byDifficulty('moves', 'Ходы до победы над компьютером', 'moves'),
  clicker: [['main', 'Печенье за всё время']],
  collage: [['level', 'Собранный коллаж']],
  fifteen: [4, 3, 5].map((n) => [`time-${n}`, `Время сборки ${n}×${n}`, 'seconds']),
  flappy: [['pipes', 'Пройденные трубы']],
  highway: [['distance', 'Дистанция заезда', 'metres']],
  klondike: [['points-1', 'Очки, по одной карте'], ['points-3', 'Очки, по три карты']],
  match3: [['main', 'Очки']],
  memory: [['level', 'Пройденный уровень']],
  minesweeper: [['time', 'Время прохождения', 'seconds']],
  murmerzh: [['cat-level', 'Уровень котика за слияние']],
  obby: [['main', 'Пройденные башни']],
  ogonek: [['main', 'Время выживания', 'duration']],
  schet: [arithmetic[2], ...arithmetic.filter((_, i) => i !== 2)],
  slovo: [5, 6, 7].map((n) => [`attempts-${n}`, `Попытки, ${n} букв`, 'attempts']),
  snake: [['main', 'Очки']],
  sova: [['main', 'Звёзды']],
  starpatrol: [['main', 'Очки']],
  sudoku: [['time-medium', 'Время, средний', 'seconds'], ['time-easy', 'Время, лёгкий', 'seconds'], ['time-hard', 'Время, сложный', 'seconds']],
  tictactoe: [['streak-easy', 'Матчи без поражений, лёгкий'], ['streak-hard', 'Матчи без поражений, сложный']],
};

const catalogue = new Map(Object.entries(releases).map(([slug, boards]) => [sha256(`demo:${slug}`).slice(0, 16), boards]));
catalogue.set('3c852adb8e21d886', [['rich', 'Капитал'], ['collect', 'Коллекция'], ['sales', 'Продажи']]);
catalogue.set('7e8d7187830f21ca', [['Wins', 'Победы']]);
catalogue.set('e57d889e214f83ce', [['stage', 'Пройденный этап'], ['stars', 'Звёзды']]);

export const BLOCK_PUZZLE_ID = sha256('demo:blockpuzzle').slice(0, 16);

export function gameBoards(gameId) {
  return (catalogue.get(gameId) || []).map(([board, label, unit]) => ({ board, label, unit: unit || null }));
}

export function describeBoard(gameId, key) {
  return gameBoards(gameId).find((row) => row.board === key) || { board: key, label: key, unit: null };
}

export function availableBoards(gameId, recorded) {
  const boards = new Map(gameBoards(gameId).map((row) => [row.board, { ...row, players: 0 }]));
  for (const row of recorded) {
    const known = boards.get(row.board);
    if (known) known.players = row.players;
    else boards.set(row.board, { ...describeBoard(gameId, row.board), players: row.players });
  }
  return [...boards.values()];
}
