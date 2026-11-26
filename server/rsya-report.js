const API = 'https://partner.yandex.ru/api/statistics2/';
const PAGE_SIZE = 500;
const REVENUE_TITLE = /^вознаграждение(?: партн[её]ра)?(?:\s*\(?без ндс\)?)?$/i;

function cents(value) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match) throw new Error('РСЯ вернула некорректную сумму вознаграждения.');
  const fraction = (match[2] || '').padEnd(3, '0');
  const amount = Number(match[1]) * 100 + Number(fraction.slice(0, 2)) + Number(fraction[2] >= '5');
  if (!Number.isSafeInteger(amount) || amount > 1e12) throw new Error('Сумма в отчёте РСЯ вне допустимого диапазона.');
  return amount;
}

export function createRsyaReport({ ads, token = '', revenueField = '', timezone, fetchImpl }) {
  // В финансовый отчёт входят блоки на страницах игр; блок главной сюда не попадает.
  const yandex = ads.yandex || {};
  const blocks = new Set([
    ...(ads.banner === 'yandex' ? [yandex.banner] : []),
    ...(ads.provider === 'yandex' ? [yandex.fullscreenDesktop, yandex.fullscreenTouch] : []),
    ...(ads.provider === 'yandex' || yandex.rewardedGameIds?.length ? [yandex.rewardedDesktop, yandex.rewardedTouch] : []),
  ].filter((id) => /^R-[A-Z]+-\d+-\d+$/.test(id || '')));
  const pages = [...new Set([...blocks].map((id) => id.split('-')[2]))];
  const configured = Boolean(token && blocks.size);

  async function query(resource, params) {
    const url = new URL(resource, API);
    url.search = params.toString();
    const response = await fetchImpl(url, {
      headers: { Authorization: `OAuth ${token}` },
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (response.status === 401 || response.status === 403) throw new Error('РСЯ отклонила доступ. Проверьте OAuth-токен статистики.');
    if (!response.ok) throw new Error(`РСЯ вернула ошибку HTTP ${response.status}.`);
    const payload = await response.json();
    // Успешный ответ tree.json в РСЯ может содержать только data.tree.
    const treeWithoutResult = resource === 'tree.json'
      && payload?.result === undefined && Array.isArray(payload?.data?.tree);
    if (payload?.data && (payload.result === 'ok' || treeWithoutResult)) return payload.data;
    throw new Error('РСЯ не смогла построить отчёт.');
  }

  async function load(month, through) {
    const tree = await query('tree.json', new URLSearchParams({ lang: 'ru' }));
    const level = tree.tree?.find((entry) => entry.id === 'payment'
      && entry.entity_fields?.some((field) => field.id === 'tag_id'));
    const fields = level?.fields || [];
    const candidates = fields.filter((field) => revenueField ? field.id === revenueField : REVENUE_TITLE.test(field.title?.trim()));
    const metric = candidates.length === 1 && candidates[0].id;
    if (!metric || !/^[a-zA-Z0-9_]+$/.test(metric) || !fields.some((field) => field.id === 'shows')
      || !level.entity_fields.some((field) => field.id === 'complex_block_id')) {
      throw new Error('Не удалось определить показатели вознаграждения, показов и срезов для этого аккаунта РСЯ.');
    }

    const [year, number] = month.split('-').map(Number);
    const last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
    const params = new URLSearchParams([
      ['lang', 'ru'], ['currency', 'RUB'], ['vat', 'false'], ['timezone', timezone],
      ['period', `${month}-01`], ['period', through < last ? through : last],
      ['entity_field', 'tag_id'], ['entity_field', 'complex_block_id'], ['field', metric], ['field', 'shows'],
      ['filter', JSON.stringify(['page_id', 'IN', pages])],
    ]);
    const groups = new Map();
    const seen = new Set();
    let total = 0;
    for (let offset = 0; offset < PAGE_SIZE * 20; offset += PAGE_SIZE) {
      params.set('limits', JSON.stringify({ limit: PAGE_SIZE, offset }));
      const data = await query('get.json', params);
      if (!Array.isArray(data.points) || typeof data.is_last_page !== 'boolean' || !data.measures?.[metric]) {
        throw new Error('РСЯ вернула отчёт без поля вознаграждения или с неизвестной структурой.');
      }
      for (const point of data.points) {
        const block = point.dimensions?.complex_block_id;
        if (typeof block !== 'string' || !block) throw new Error('РСЯ не указала ID блока в отчёте.');
        if (!blocks.has(block)) continue;
        const slice = String(point.dimensions?.tag_id ?? '');
        const statId = /^\d{1,10}$/.test(slice) && Number(slice) <= 1_000_000_000 ? Number(slice) : 0;
        const key = JSON.stringify([block, slice]);
        if (seen.has(key)) throw new Error('РСЯ вернула повторяющиеся строки. Обновите отчёт повторно.');
        seen.add(key);
        const measures = point.measures?.filter((row) => row?.[metric] != null);
        if (measures?.length !== 1 || measures[0][metric] === '') throw new Error('В строке отчёта РСЯ нет однозначной суммы в рублях.');
        const rawShows = measures[0].shows;
        const shows = /^\d+$/.test(String(rawShows)) ? Number(rawShows) : NaN;
        if (!Number.isSafeInteger(shows) || shows < 0) throw new Error('В строке отчёта РСЯ нет числа показов.');
        const revenue = cents(measures[0][metric]);
        total += revenue;
        if (total > 1e12) throw new Error('Сумма в отчёте РСЯ вне допустимого диапазона.');
        const group = groups.get(statId) || { statId, shows: 0, revenue: 0 };
        group.shows += shows;
        group.revenue += revenue;
        groups.set(statId, group);
      }
      if (data.is_last_page) return { rows: [...groups.values()], through: params.getAll('period')[1] };
      if (!data.points.length) break;
    }
    throw new Error('Не удалось загрузить отчёт РСЯ целиком.');
  }

  return { configured, load };
}
