/* The population table: the share of each district's people within 5, 10 and 15 minutes' walk of the map shown. */
import { $, nf, pf, wfs, state } from './shared.js';
import { categories } from './categories.js';

const MINUTES = [5, 10, 15];

// A published map's rows (WFS of the table population_access, written by step 9), fetched once per map; a failed fetch
// is forgotten, so the next choice tries again.
const cache = {};
export const publishedPopulation = code => cache[code] ??= wfs('population_access', { CQL_FILTER: `code='${code}'` })
  .then(data => data.features.map(f => f.properties)).catch(e => { delete cache[code]; throw e; });
// The same rows for a map computed here; a district's population is the same in every published map's rows.
export async function computedPopulation(result) {
  const names = state.engine.m.districts;
  return (await publishedPopulation(categories[0].code)).map(({ district, population }) => {
    const people = [0, 1, 2].map(i => Object.entries(result.people)
      .reduce((sum, [id, g]) => sum + (district === 'total' || names[id] === district ? g[i] : 0), 0));
    const [population_5, population_10, population_15] = people.map(Math.round);
    const [share_5, share_10, share_15] = people.map(v => v / population * 100);
    return { district, population, population_5, population_10, population_15, share_5, share_10, share_15 };
  });
}

// In the "Planla" mode, with points that change the map shown, each share is as it would be with them: in bold, with
// the people it adds below it and in green in the bar. The rows keep their order meanwhile.
const POPULATION_NOTE = $('populationNote').textContent;
export async function drawPopulationTable() {
  const shown = state.shown, body = document.querySelector('#populationTable tbody');
  let rows;
  try {
    rows = [...await shown.population()];
  } catch (error) {
    if (shown === state.shown) body.innerHTML = `<tr><td colspan="5">Nüfus verisi alınamadı (${error.message}).</td></tr>`;
    return;
  }
  if (shown !== state.shown) return;   // a newer choice was made meanwhile
  const plan = state.planMode && state.plan?.shown === shown ? state.plan : null, gains = { total: [0, 0, 0] };
  if (plan) for (const [id, g] of Object.entries(plan.gain)) {
    gains[state.engine.m.districts[id]] = g;
    g.forEach((v, i) => gains.total[i] += v);
  }
  $('populationTitle').textContent = `Nüfusun erişimi: ${shown.name}${plan ? ' · yeni noktalarla' : ''}`;
  $('populationNote').textContent = plan ? 'Yeni noktalarla: kalın yazılı oran, altında o süreye yeni ' +
    'giren kişi; çubukta yeşil. Önceki oran: hücrenin üstünde durun.' : POPULATION_NOTE;
  rows.sort((a, b) => (a.district === 'total') - (b.district === 'total') || b.share_15 - a.share_15);
  body.innerHTML = rows.map(p => {
    const g = plan ? gains[p.district] ?? [0, 0, 0] : [0, 0, 0];
    const after = i => (p[`population_${MINUTES[i]}`] + g[i]) / p.population * 100;
    const cell = (t, i) => g[i] < 0.5 ? `<td>${pf.format(p[`share_${t}`])}</td>`
      : `<td class="gain" title="${t} dk: %${pf.format(p[`share_${t}`])} → %${pf.format(after(i))}">` +
        `<b>${pf.format(after(i))}</b><span>+${nf.format(Math.round(g[i]))}</span></td>`;
    return `
    <tr class="${p.district === 'total' ? 'total' : ''}">
      <td>${p.district === 'total' ? 'Dokuz ilçe' : p.district}</td>
      ${MINUTES.map(cell).join('')}
      <td class="bar" title="15 dk: ${nf.format(Math.round(p.population_15 + g[2]))} / ${nf.format(p.population)} kişi">
        <div class="track"><div style="width:${p.share_15}%"></div>${g[2] >= 0.5 ? `<div class="gain" style="width:${g[2] / p.population * 100}%"></div>` : ''}</div></td>
    </tr>`;
  }).join('') || '<tr><td colspan="5">Haritanın üstünden kategori seçin.</td></tr>';
}
