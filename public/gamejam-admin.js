(function () {
  const { esc, fmt, gameUrl, dialog } = Igr;
  const { request, PHASE, STATUS, CRITERIA, REACTIONS, aiText, setMessage } = GameJam;
  const root = document.getElementById('pane-gamejam');
  const entries = root.querySelector('[data-entries]');
  const draft = root.querySelector('[data-draft]');
  const status = root.querySelector('[data-message]');

  function reviewForm(entry) {
    return `<form data-kind="moderate" data-game="${entry.id}">
      ${entry.gameStatus !== 'approved' ? '<p class="mut">Для допуска сначала одобрите сборку в разделе «Игры».</p>' : ''}
      <label>Причина отклонения<textarea name="reason" maxlength="300" rows="2"></textarea></label>
      <div class="jam-actions"><button class="btn primary sm" name="action" value="admitted" ${entry.gameStatus !== 'approved' || entry.jamStatus === 'admitted' ? 'disabled' : ''}>Допустить</button>
      <button class="btn sm" name="action" value="rejected">Отклонить</button></div></form>`;
  }
  function scoreForm(entry, criteria) {
    const numbers = Object.entries(criteria).map(([key, max]) => `<label>${esc(CRITERIA[key])} (до ${max})<input type="number" name="${key}" min="0" max="${max}" step="1" required></label>`).join('');
    return `<form data-kind="score" data-game="${entry.id}"><h4>Оценка члена жюри</h4>
      <label>Имя члена жюри<input name="juror" minlength="2" maxlength="80" required></label>
      <div class="jam-score-fields">${numbers}</div>
      <button class="btn sm">Сохранить оценку</button></form>`;
  }
  function entryHTML(entry, data) {
    const review = data.phase === 'review' && entry.jamStatus !== 'rejected';
    const score = data.owner && entry.jamStatus === 'admitted' && entry.gameStatus === 'approved' &&
      ['review', 'voting', 'awaiting'].includes(data.phase);
    const feedback = entry.feedback.map((item) => `<li>${esc(item.reactions.map((key) => REACTIONS[key]).join(', '))}${item.text ? `<p>${esc(item.text)}</p>` : ''}</li>`).join('');
    const scores = entry.scores.map(({ juror, ...parts }) => `<li>${esc(juror)} — ${Object.values(parts).reduce((sum, value) => sum + value, 0)} из 100</li>`).join('');
    return `<article class="jam-admin-entry">
      <h3>${entry.gameStatus === 'approved' ? `<a href="${esc(gameUrl(entry))}">${esc(entry.title)}</a>` : esc(entry.title)}</h3>
      <p>${STATUS[entry.status]} · ${esc(entry.author)} · ${esc(aiText(entry.ai))}</p>
      ${entry.reason ? `<p class="mut">${esc(entry.reason)}</p>` : ''}
      ${review ? reviewForm(entry) : ''}
      ${scores ? `<details><summary>Оценки жюри</summary><ul>${scores}</ul></details>` : ''}
      ${score ? scoreForm(entry, data.criteria) : ''}
      ${feedback ? `<details><summary>Впечатления игроков (${entry.feedback.length})</summary><ul>${feedback}</ul></details>` : ''}
    </article>`;
  }
  function draftForm({ ranked, ties, unscored, votes }) {
    const ranking = ranked.map((row) => `<li>${esc(row.title)} — ${fmt(row.total)} балла, голосов: ${fmt(row.votes)}</li>`).join('');
    const choices = ties.map((group, index) => `<fieldset class="jam-fieldset" data-tie><legend>Равенство результатов ${index + 1}</legend>
      <p class="mut">Укажите порядок, выбранный председателем. Позиция 1 — первая в группе.</p>
      ${group.map((row) => `<label>${esc(row.title)}<input name="${row.id}" type="number" min="1" max="${group.length}" required></label>`).join('')}
    </fieldset>`).join('');
    const voteReview = votes.map((vote) => `<form data-kind="vote" data-voter="${vote.voter}">
      <p><strong>${esc(vote.name)}</strong> (№ ${vote.voter}) — ${esc(vote.title)}</p>
      ${vote.blocked ? '<p class="mut">Аккаунт заблокирован, голос не засчитывается.</p>' : ''}
      ${vote.exclusion ? `<p class="mut">Исключён: ${esc(vote.exclusion)}</p><button class="btn sm" value="restore">Восстановить голос</button>`
        : '<label>Причина исключения<input name="reason" minlength="3" maxlength="300" required></label><button class="btn sm" value="exclude">Исключить голос</button>'}
    </form>`).join('');
    return `<section class="panel jam-admin-publish">
      <h3>Предварительные результаты</h3>
      ${ranking ? `<ol>${ranking}</ol>` : '<p>Пока нет оценённых игр.</p>'}
      ${unscored.length ? `<p>Добавьте оценки для следующих игр: ${esc(unscored.join(', '))}.</p>` : ''}
      <form data-kind="publish">${choices}<button class="btn primary" ${unscored.length || !ranked.length ? 'disabled' : ''}>Опубликовать результаты</button></form>
      ${votes.length ? `<details><summary>Проверить голоса (${votes.length})</summary>${voteReview}</details>` : ''}
    </section>`;
  }
  async function load() {
    const data = await request('/api/admin/gamejam');
    root.querySelector('[data-phase]').textContent = PHASE[data.phase];
    entries.innerHTML = data.entries.length ? data.entries.map((entry) => entryHTML(entry, data)).join('') : '<p class="mut">Заявок пока нет.</p>';
    draft.innerHTML = data.draft ? draftForm(data.draft) : '';
  }
  root.addEventListener('submit', async (event) => {
    const form = event.target;
    const { kind, game } = form.dataset;
    if (!kind) return;
    event.preventDefault();
    const button = event.submitter || form.querySelector('button');
    const formData = new FormData(form);
    button.disabled = true;
    setMessage(status, '');
    try {
      if (kind === 'moderate') {
        await request(`/api/admin/gamejam/${game}/moderate`, { status: button.value, reason: formData.get('reason') });
      } else if (kind === 'score') {
        const score = { juror: formData.get('juror') };
        for (const key of Object.keys(CRITERIA)) score[key] = Number(formData.get(key));
        await request(`/api/admin/gamejam/${game}/score`, score);
      } else if (kind === 'vote') {
        await request(`/api/admin/gamejam/votes/${form.dataset.voter}`, { exclude: button.value === 'exclude', reason: formData.get('reason') });
      } else {
        const tieOrder = [];
        for (const group of form.querySelectorAll('[data-tie]')) {
          const fields = [...group.querySelectorAll('input')];
          if (new Set(fields.map((field) => field.value)).size !== fields.length) throw new Error('В группе одинаковых результатов нужны разные позиции');
          tieOrder.push(...fields.sort((a, b) => Number(a.value) - Number(b.value)).map((field) => field.name));
        }
        const approved = await dialog({ title: 'Опубликовать результаты геймджема?', html: '<p>Итоговый рейтинг станет доступен игрокам.</p>',
          buttons: [{ text: 'Отмена', value: false }, { text: 'Опубликовать', value: true, cls: 'primary' }] });
        if (!approved) return;
        await request('/api/admin/gamejam/publish', { tieOrder });
      }
      await load();
      setMessage(status, kind === 'publish' ? 'Итоги опубликованы.' : 'Сохранено.');
    } catch (err) {
      setMessage(status, err.message, true);
    } finally {
      button.disabled = false;
    }
  });
  window.GameJamAdmin = { load };
})();
