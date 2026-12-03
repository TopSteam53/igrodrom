(function () {
  const { esc, fmt, gameUrl, coverHTML, fromApi } = Igr;
  const $ = (id) => document.getElementById(id);
  const AI_AREAS = { code: 'код', art: 'графика', audio: 'звук', text: 'тексты', design: 'геймдизайн' };
  const REACTIONS = { idea: 'Идея', gameplay: 'Геймплей', art: 'Графика', audio: 'Звук', atmosphere: 'Атмосфера' };
  const CRITERIA = { gameplay: 'Геймплей', originality: 'Оригинальность', onboarding: 'Первые минуты', quality: 'Техническое качество' };
  const STATUS = { pending: 'На проверке', admitted: 'Допущена', rejected: 'Отклонена' };
  const PHASE = {
    upcoming: 'Приём игр откроется 1 декабря.',
    submissions: 'Принимаем игры до 25 декабря, 23:59 МСК.',
    review: 'Модераторы и жюри проверяют игры до 30 декабря.',
    voting: 'Голосование открыто до 4 января, 23:59 МСК.',
    awaiting: 'Голосование завершено. Готовим результаты.',
    results: 'Итоги опубликованы.',
  };
  const rubles = (n) => `${fmt(n)} ₽`;
  const lastMinute = 60_000;
  const inMoscow = (timestamp, options) => new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: 'Europe/Moscow' }).format(timestamp);
  const dayMonth = (timestamp) => inMoscow(timestamp, { day: 'numeric', month: 'long' });
  const clockMSK = (timestamp) => `${inMoscow(timestamp, { hour: '2-digit', minute: '2-digit' })} МСК`;
  const fund = (prizes) => rubles(prizes.reduce((sum, prize) => sum + prize, 0));
  function phaseDetails({ phase, schedule }) {
    return {
      upcoming: ['Скоро старт', 'Старт приёма', schedule.submissions, 'Открыть геймджем'],
      submissions: ['Приём игр открыт', 'Приём работ до', schedule.review - lastMinute, 'Подать игру'],
      review: ['Проверка игр', 'Начало голосования', schedule.voting, 'Открыть геймджем'],
      voting: ['Голосование открыто', 'Голосование до', schedule.results - lastMinute, 'Смотреть игры'],
      awaiting: ['Голосование завершено', null, null, 'Открыть геймджем'],
      results: ['Итоги опубликованы', null, null, 'Смотреть итоги'],
    }[phase];
  }
  const enabled = () => Igr.config().then((config) => config.gamejam === true);
  async function request(path, body) {
    const opts = body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    };
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Не удалось загрузить данные геймджема');
      err.status = res.status;
      throw err;
    }
    return data;
  }
  const publicInfo = () => request('/api/gamejam');
  const submitUrl = '/cabinet?gamejam=1';
  const loginUrl = () => `/login?next=${encodeURIComponent(location.pathname + location.search)}`;

  function aiText(ai) {
    if (ai.mode === 'none') return 'Без генеративного ИИ';
    const areas = ai.areas.map((item) => AI_AREAS[item]).filter(Boolean).join(', ');
    const mode = ai.mode === 'mostly' ? 'Преимущественно с ИИ' : 'Частично с ИИ';
    return `${mode} (${areas})`;
  }
  function cards(games) {
    return games.map((entry, i) => {
      const game = fromApi(entry);
      return `<a class="card" href="${esc(gameUrl(game))}">${coverHTML(game, i)}<div class="card-body">
        <b class="card-title">${esc(game.title)}</b><span class="card-meta">${esc(game.author)}</span>
        <span class="jam-card-ai" title="По декларации автора">${esc(aiText(game.ai))}</span>
      </div></a>`;
    }).join('');
  }
  function setMessage(node, text, error = false) {
    node.textContent = text;
    node.dataset.error = String(error);
  }
  function checkboxes(name, choices, selected = []) {
    return Object.entries(choices).map(([value, label]) => `<label><input type="checkbox" name="${name}" value="${value}" ${selected.includes(value) ? 'checked' : ''}> ${esc(label)}</label>`).join('');
  }
  function resultRows(results, available) {
    return results.map((row) => `<li class="jam-result"><div>
      <strong>${row.place}-е место. ${available.has(row.id) ? `<a href="${esc(gameUrl(row))}">${esc(row.title)}</a>` : esc(row.title)}</strong>
      <small>${esc(row.author)}. Жюри: ${fmt(row.jury)}. Голосов: ${fmt(row.votes)}. Общий балл: ${fmt(row.total)}.</small></div>
      ${row.prize ? `<b>${rubles(row.prize)}</b>` : ''}
    </li>`).join('');
  }

  async function page() {
    try {
      const data = await publicInfo();
      const { phase, prizes, schedule } = data;
      const [status, dateLabel, timestamp] = phaseDetails(data);
      $('jamPhase').textContent = status;
      $('jamEnter').classList.toggle('hidden', data.phase !== 'submissions');
      $('jamFund').textContent = fund(prizes);
      $('jamPrizePlaces').textContent = `${fmt(prizes.length)} ${Igr.plural(prizes.length, ['призовое место', 'призовых места', 'призовых мест'])}`;
      $('jamPrizeList').innerHTML = prizes.map((prize, i) => `<li><span>${i + 1}-е место</span><b>${rubles(prize)}</b></li>`).join('');
      $('jamDeadline').classList.toggle('hidden', !dateLabel);
      if (dateLabel) $('jamDeadline').textContent = `${dateLabel} ${dayMonth(timestamp)}, ${clockMSK(timestamp)}`;
      $('jamPrizeCard').classList.remove('hidden');
      const stages = [
        ['submissions', 'Приём игр', schedule.submissions, schedule.review],
        ['review', 'Проверка и жюри', schedule.review, schedule.voting],
        ['voting', 'Голосование игроков', schedule.voting, schedule.results],
        ['results', 'Итоги', schedule.results],
      ];
      $('jamSchedule').innerHTML = stages.map(([key, title, start, end]) => `<li${key === phase || (phase === 'awaiting' && key === 'results') ? ' aria-current="step"' : ''}>
        <strong>${title}</strong>${end ? `<span class="jam-date-range">${dayMonth(start)} – ${dayMonth(end - lastMinute)}</span>`
          : `<time datetime="${new Date(start).toISOString()}">${inMoscow(start, { day: 'numeric', month: 'long', year: 'numeric' })}</time>`}</li>`).join('');
      if (['upcoming', 'submissions', 'review'].includes(phase)) {
        $('jamVotingNote').textContent = `Голосование откроется ${dayMonth(schedule.voting)}`;
        $('jamVotingNote').classList.remove('hidden');
      }
      $('jamGames').innerHTML = cards(data.games);
      $('jamEmpty').classList.toggle('hidden', data.games.length > 0);
      if (['voting', 'awaiting', 'results'].includes(data.phase)) $('jamEmpty').textContent = 'Сейчас нет допущенных игр.';
      if (data.results) {
        $('jamRanking').innerHTML = resultRows(data.results, new Set(data.games.map((game) => game.id)));
        $('jamResults').classList.remove('hidden');
      }
    } catch (err) {
      $('jamPhase').textContent = err.message;
    }
  }

  async function home() {
    if (!await enabled()) return;
    $('jamNav').classList.remove('hidden');
    try {
      const data = await publicInfo();
      const { phase, prizes, games } = data;
      const [status, dateLabel, timestamp, action] = phaseDetails(data);
      $('jamHomeStatus').textContent = status;
      $('jamHomeFund').textContent = fund(prizes);
      $('jamHomeDate').hidden = !dateLabel;
      if (dateLabel) {
        const time = $('jamHomeTime');
        time.dateTime = new Date(timestamp).toISOString();
        time.textContent = dayMonth(timestamp);
        $('jamHomeClock').textContent = clockMSK(timestamp);
        $('jamHomeDateLabel').textContent = dateLabel;
      }
      $('jamHomeAction').href = phase === 'submissions' ? submitUrl : '/gamejam';
      $('jamHomeAction').textContent = action;
      $('jamHomeGames').innerHTML = cards(games.slice(0, 4));
      $('jamHomeEntries').classList.toggle('hidden', !games.length);
      $('jamHome').classList.remove('hidden');
    } catch {
      // Доступность подборки не влияет на загрузку каталога.
    }
  }

  async function onGame(id) {
    const panel = $('jamGame');
    if (!await enabled()) return;
    const path = `/api/gamejam/games/${encodeURIComponent(id)}`;
    try {
      const data = await request(path);
      panel.querySelector('[data-jam-ai]').textContent = `По декларации автора: ${aiText(data.game.ai)}`;
      panel.querySelector('[data-jam-phase]').textContent = PHASE[data.phase];
      panel.classList.remove('hidden');
      if (data.phase !== 'voting') return;
      const actions = panel.querySelector('[data-jam-actions]');
      const message = panel.querySelector('[data-jam-message]');
      const feedback = panel.querySelector('details');
      actions.classList.remove('hidden');
      if (!data.signedIn) {
        actions.innerHTML = `<a class="btn primary" href="${esc(loginUrl())}">Войти и проголосовать</a>`;
        return;
      }
      const button = actions.querySelector('button');
      let vote = data.voteGame;
      function voteLabel() {
        button.textContent = vote === id ? 'Снять голос' : vote ? 'Перенести голос на эту игру' : 'Голосую за эту игру';
        button.setAttribute('aria-pressed', String(vote === id));
        message.textContent = vote === id ? 'Ваш голос засчитан.' : '';
      }
      voteLabel();
      button.onclick = async () => {
        button.disabled = true;
        try {
          ({ voteGame: vote } = await request(`${path}/vote`, { vote: vote !== id }));
          setMessage(message, '');
          voteLabel();
        } catch (err) {
          setMessage(message, err.message, true);
        } finally {
          button.disabled = false;
        }
      };
      const form = feedback.querySelector('form');
      form.querySelector('.jam-checks').innerHTML = checkboxes('reaction', REACTIONS, data.feedback?.reactions);
      form.elements.text.value = data.feedback?.text || '';
      const feedbackMessage = form.querySelector('[role=status]');
      let hasFeedback = !!data.feedback;
      feedback.classList.remove('hidden');
      form.onsubmit = async (event) => {
        event.preventDefault();
        const button = form.querySelector('button');
        const fields = new FormData(form);
        const reactions = fields.getAll('reaction');
        const text = fields.get('text').trim();
        if (!reactions.length && !text && !hasFeedback) {
          setMessage(feedbackMessage, 'Отметьте, что понравилось, или напишите пару слов.', true);
          return;
        }
        button.disabled = true;
        try {
          await request(`${path}/feedback`, { reactions, text });
          hasFeedback = !!(reactions.length || text);
          setMessage(feedbackMessage, hasFeedback ? 'Впечатление сохранено.' : 'Впечатление удалено.');
        } catch (err) {
          setMessage(feedbackMessage, err.message, true);
        } finally {
          button.disabled = false;
        }
      };
    } catch (err) {
      if (err.status !== 404 && new URLSearchParams(location.search).has('gamejam')) {
        panel.querySelector('[data-jam-phase]').textContent = err.message;
        panel.classList.remove('hidden');
      }
    }
  }

  async function cabinet() {
    const { entries, phase, canSubmit } = await request('/api/gamejam/mine');
    $('jamCabPhase').textContent = PHASE[phase];
    $('jamCabSubmit').classList.toggle('hidden', !canSubmit);
    $('jamCabEntries').innerHTML = entries.length ? entries.map((entry) => `<div class="jam-result">
      <div><strong>${esc(entry.title)}</strong><small>${esc(aiText(entry.ai))}</small>
        ${entry.reason ? `<small>${esc(entry.reason)}</small>` : ''}</div>
      <b>${STATUS[entry.status]}</b></div>`).join('') : '<p class="mut">Вы ещё не подавали игру на геймджем.</p>';
  }
  function uploadFields(panel) {
    const ai = $('jamAi');
    const team = $('jamTeam');
    const format = $('jamFormat');
    const confirmation = $('jamEligible');
    const areas = $('jamAiAreas');
    areas.innerHTML = checkboxes('jam-area', AI_AREAS);
    function update() {
      const active = !panel.disabled;
      const hasTeam = active && format.value === 'team';
      const hasAreas = active && ['assisted', 'mostly'].includes(ai.value);
      $('jamTeamRow').classList.toggle('hidden', !hasTeam);
      team.disabled = !hasTeam;
      team.required = hasTeam;
      $('jamAiRow').classList.toggle('hidden', !hasAreas);
      areas.querySelectorAll('input').forEach((input) => { input.disabled = !hasAreas; });
    }
    format.onchange = ai.onchange = update;
    return {
      set(active) {
        panel.disabled = !active;
        panel.classList.toggle('hidden', !active);
        update();
      },
      addTo(params) {
        if (panel.disabled) return;
        const selected = [...areas.querySelectorAll('input:checked:not(:disabled)')];
        if (ai.value !== 'none' && !selected.length) throw new Error('Отметьте хотя бы одну область использования ИИ');
        for (const [key, value] of Object.entries({ gamejam: '1', entry_type: format.value, ai: ai.value, eligible: confirmation.checked ? '1' : '0' })) {
          params.set(key, value);
        }
        if (!team.disabled) params.set('team', team.value.trim());
        selected.forEach((input) => params.append('ai_area', input.value));
      },
    };
  }

  window.GameJam = { enabled, page, home, onGame, cabinet, uploadFields, request, phaseDetails, dayMonth, clockMSK, PHASE, STATUS, CRITERIA, REACTIONS, aiText, setMessage };
})();
