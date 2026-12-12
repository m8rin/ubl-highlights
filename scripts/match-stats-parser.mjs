// Generated from UBL Hub game-stats-graphic.ts.
import {load} from 'cheerio';
export function parseMatchStatsHtml(html) {
    const $ = load(html);
    const root = $('#downloadpic');
    const image = (value) => value?.startsWith('data:image') && value.length > 100 ? value : '';
    const scores = root.find('.ig2026-stat__score-team').map((_, el) => $(el).text().trim()).get();
    const teams = root.find('.ig2026-stat__scoreboard-team').toArray().map((el, i) => ({
        name: $(el).find('.ig2026-stat__scoreboard-team-name').text().trim(),
        score: /^\d+$/.test(scores[i] ?? '') ? Number(scores[i]) : NaN,
        logo: image($(el).find('img').attr('src')),
    }));
    const periods = root.find('.ig2026-stat__periods > *').map((_, el) => $(el).text().trim()).get();
    const metrics = root.find('.ig2026-stat__table-row').toArray().map(el => {
        const values = $(el).find('.ig2026-stat__table-row-value').map((_, n) => $(n).text().trim()).get();
        if (values.length !== 2 || values.some(v => !v))
            throw new Error('В статистике матча отсутствуют показатели команд.');
        const label = $(el).find('.ig2026-stat__table-row-title').text().trim().toUpperCase()
            .replace(/^2-Х ОЧКОВЫЕ$/, '2-ОЧКОВЫЕ').replace(/^3-Х ОЧКОВЫЕ$/, '3-ОЧКОВЫЕ');
        return { label, values: values };
    });
    const people = root.find('.ig2026-stat__best-player').toArray().map(el => ({
        lastName: $(el).find('.ig2026-stat__best-player-lastname').text().trim(),
        firstName: $(el).find('.ig2026-stat__best-player-firstname').text().trim(),
        value: $(el).find('.ig2026-stat__best-player-value').text().trim(),
        photo: image($(el).find('img').attr('src')),
    }));
    const labels = root.find('.ig2026-stat__best-row-title').map((_, el) => $(el).text().trim().toUpperCase()).get();
    if (teams.length !== 2 || teams.some(t => !t.name || !Number.isFinite(t.score)) ||
        periods.length < 4 || periods.some(p => !/^\d+\s*:\s*\d+$/.test(p)) || metrics.length !== 5 ||
        people.length !== 6 || labels.length !== 3 || people.some(p => !p.lastName || !p.value)) {
        throw new Error('На странице нет полной статистики матча или изменился её формат.');
    }
    return {
        teams: teams, periods, metrics,
        leaders: labels.map((label, i) => ({ label, players: [people[i * 2], people[i * 2 + 1]] })),
    };
}
