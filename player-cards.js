'use strict';
(() => {
  const local = ['127.0.0.1', 'localhost'].includes(location.hostname) && location.pathname.startsWith('/highlights-preview/');
  const apiBase = local ? `http://${location.hostname}:3212` : String(window.UBL_PLAYER_CARDS_API || '').replace(/\/$/, '');
  const available = !!apiBase;
  let dialog, status, image, download, retry, heading, detail, activeRequest, revision = 0;
  const element = (tag, className, text) => { const node = document.createElement(tag); node.className = className; if (text) node.textContent = text; return node; };
  function ensureDialog() {
    if (dialog) return;
    dialog = element('dialog', 'player-card-dialog'); dialog.setAttribute('aria-labelledby', 'player-card-heading');
    const top = element('div', 'player-card-dialog-top');
    heading = element('h2', '', 'Карточка игрока'); heading.id = 'player-card-heading';
    const close = element('button', 'player-card-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Закрыть'); close.addEventListener('click', () => dialog.close());
    top.append(heading, close);
    detail = element('p', 'player-card-detail');
    status = element('p', 'player-card-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    image = element('img', 'player-card-image'); image.hidden = true;
    const actions = element('div', 'player-card-actions');
    download = element('a', 'player-card-download', 'Скачать PNG'); download.hidden = true;
    retry = element('button', 'player-card-retry', 'Повторить'); retry.type = 'button'; retry.hidden = true;
    actions.append(download, retry); dialog.append(top, detail, status, image, actions); document.body.append(dialog);
    dialog.addEventListener('close', () => { revision++; activeRequest?.abort(); });
    window.addEventListener('hashchange', () => { if (dialog.open) dialog.close(); });
  }
  async function createCard(body, signal, onStatus) {
    const response = await fetch(apiBase + '/jobs', { method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Не удалось создать карточку.');
    if (!/^[0-9a-f-]{36}$/.test(result.jobId)) throw new Error('Не удалось создать задание.');
    while (result.status === 'queued' || result.status === 'running') {
      onStatus(result.status === 'queued' ? 'Карточка в очереди…' : 'Создаём карточку игрока…');
      await new Promise((resolve, reject) => {
        const finish = () => { signal.removeEventListener('abort', abort); resolve(); };
        const timer = setTimeout(finish, 1000);
        const abort = () => { clearTimeout(timer); reject(new Error('Время ожидания истекло. Попробуйте позже.')); };
        if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
      });
      const state = await fetch(apiBase + '/jobs/' + result.jobId, { cache: 'no-store', signal });
      result = await state.json();
      if (!state.ok) throw new Error(result.error || 'Не удалось получить карточку.');
    }
    if (result.status === 'error') throw new Error(result.error || 'Не удалось создать карточку.');
    if (!/^\/jobs\/[0-9a-f-]{36}\/image\.png$/.test(result.imageUrl)) throw new Error('Не удалось получить изображение карточки.');
    return { ...result, imageUrl: apiBase + result.imageUrl };
  }
  async function open(entry) {
    ensureDialog();
    activeRequest?.abort(); activeRequest = new AbortController();
    const current = ++revision;
    heading.textContent = entry.player.name;
    detail.textContent = `${entry.game.date.split('-').reverse().join('.')} · ${entry.team.name} — ${entry.opponent?.name || 'Соперник'}`;
    image.hidden = true; image.removeAttribute('src'); download.hidden = true; download.removeAttribute('href'); retry.hidden = true;
    if (!dialog.open) dialog.showModal();
    if (!available) { status.textContent = 'Создание карточек временно недоступно.'; return; }
    status.textContent = 'Создаём карточку игрока…'; dialog.setAttribute('aria-busy', 'true');
    const body = { gameId: Number(entry.game.gameId), date: entry.game.date, playerName: entry.player.name,
      teamName: entry.team.name, number: String(entry.player.number ?? '') };
    if (Number.isSafeInteger(Number(entry.player.personId)) && Number(entry.player.personId) > 0) body.personId = Number(entry.player.personId);
    try {
      const result = await createCard(body, AbortSignal.any([AbortSignal.timeout(180000), activeRequest.signal]), text => { if (current === revision) status.textContent = text; });
      if (current !== revision) return;
      image.alt = `Статистика: ${entry.player.name} за матч`;
      image.src = result.imageUrl + '?t=' + Date.now(); await image.decode();
      if (current !== revision) return;
      image.hidden = false; download.href = result.imageUrl + '?download=1';
      download.download = `ubl-player-${body.gameId}.png`; download.hidden = false;
      status.textContent = result.hasPhoto ? 'Карточка готова.' : 'Карточка готова. Фото игрока в источнике отсутствует.';
    } catch (error) {
      if (current !== revision) return;
      status.textContent = error instanceof TypeError ? 'Сервис создания карточек сейчас недоступен. Попробуйте позже.' : error.message;
      retry.hidden = false; retry.onclick = () => open(entry);
    } finally { if (current === revision) dialog.removeAttribute('aria-busy'); }
  }
  window.ublPlayerCards = { available, open };
})();
