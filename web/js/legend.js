/* The legend card: each layer's checkbox and opacity slider, the colour scales, what is left uncoloured; and the fold
   buttons of both cards at the bottom right. */
import { $, loadEngine } from './shared.js';
import { services, districts, showWalkTime, allWalkLayers } from './layers.js';
import { densityLayer, drawDensity } from './density.js';
import { writeUrl, urlLayers } from './url.js';

// One row per layer (data-layer in the markup: its code in the page address), with its checkbox and slider.
export const legendLayers = [...document.querySelectorAll('[data-layer]')].map(row =>
  ({ code: row.dataset.layer, box: row.querySelector('input[type="checkbox"]'), slider: row.querySelector('input[type="range"]') }));
// The layers each slider drives. The walking-time slider drives every heatmap made so far and the "Planla" cells,
// which must keep the heatmap's shade.
const SLIDER_LAYERS = { walk: allWalkLayers, density: () => [densityLayer], services: () => [services], districts: () => [districts] };

function updateLegend() {
  const walk = $('chkWalk').checked, density = densityLayer.getVisible();
  $('walkLegend').hidden = !walk;
  $('densityLegend').hidden = !density;
  // Uncoloured: with the density layer on, every populated cell near a street is coloured (blue or orange), so only
  // places where nobody lives or no street comes near are left; with the walking-time map alone, also the populated
  // places over 15 minutes.
  $('uncoloured').hidden = !walk && !density;
  $('uncolouredText').textContent = density ? "Yerleşim dışı ya da sokağa 80 m'den uzak: renksiz"
    : "15 dk'dan uzak ya da yerleşim dışı: renksiz";
}

export function setup() {
  $('chkWalk').onchange = () => {
    showWalkTime();
    updateLegend();
    drawDensity();   // full density map without the walking-time map, only its gaps with it
  };
  $('chkDensity').onchange = async e => {
    if (e.target.checked) {   // its data comes with the engine's
      e.target.disabled = true;
      const loaded = await loadEngine($('layerStatus'));
      e.target.disabled = false;
      if (!loaded) { e.target.checked = false; return; }
    }
    densityLayer.setVisible(e.target.checked);
    drawDensity();
  };
  densityLayer.on('change:visible', updateLegend);
  $('chkServices').onchange = e => services.setVisible(e.target.checked);
  $('chkDistricts').onchange = e => districts.setVisible(e.target.checked);
  for (const { code, slider } of legendLayers) slider.oninput = () => {
    SLIDER_LAYERS[code]().forEach(l => l.setOpacity(slider.value / 100));
    slider.nextElementSibling.value = `%${slider.value}`;
  };
  // Any box ticked or slider let go (not every step of a drag: browsers limit how often an address may change).
  $('legend').addEventListener('change', writeUrl);

  // Fold buttons of the two cards (table, legend).
  for (const b of document.querySelectorAll('.fold')) b.onclick = () => {
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', open);
    b.title = open ? 'Daralt' : 'Genişlet';
    $(b.getAttribute('aria-controls')).hidden = !open;
  };
}

// Start: the address's layers and opacities into the boxes and sliders, then onto the map. The density layer follows
// later (main.js): loading its data reports progress where the first map's status is written.
export function start() {
  urlLayers();
  for (const id of ['chkWalk', 'chkServices', 'chkDistricts']) $(id).dispatchEvent(new Event('change'));
  for (const { slider } of legendLayers) slider.oninput();
}
