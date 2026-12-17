/* The legend card: each layer's checkbox and opacity slider, the colour scales, what is left uncoloured; and the fold
   buttons of both cards at the bottom right. */
import { $, motorYukle } from './ortak.js';
import { hizmetler, ilceler, sureGoster, sureKatmanlariHepsi } from './katmanlar.js';
import { yogunlukKatmani, yogunlukCiz } from './yogunluk.js';
import { adresYaz, adresKatmanlari } from './adres.js';

// One row per layer (data-katman in the markup: its code in the page address), with its checkbox and slider.
export const lejantKatmanlari = [...document.querySelectorAll('[data-katman]')].map(satir =>
  ({ kod: satir.dataset.katman, kutu: satir.querySelector('input[type="checkbox"]'), surgu: satir.querySelector('input[type="range"]') }));
// The layers each slider drives. The walking-time slider drives every heatmap made so far and the what-if cells, which
// must keep the heatmap's shade.
const OPAKLIK = { sure: sureKatmanlariHepsi, yogunluk: () => [yogunlukKatmani], hizmet: () => [hizmetler], ilce: () => [ilceler] };

function lejantGuncelle() {
  const sure = $('chkSure').checked, yogunluk = yogunlukKatmani.getVisible();
  $('sureLejant').hidden = !sure;
  $('yogunlukLejant').hidden = !yogunluk;
  // Uncoloured: with the density layer on, every populated cell near a street is coloured (blue or orange), so only
  // places where nobody lives or no street comes near are left; with the walking-time map alone, also the populated
  // places over 15 minutes.
  $('renksiz').hidden = !sure && !yogunluk;
  $('renksizMetin').textContent = yogunluk ? "Yerleşim dışı ya da sokağa 80 m'den uzak: renksiz"
    : "15 dk'dan uzak ya da yerleşim dışı: renksiz";
}

export function kur() {
  $('chkSure').onchange = () => {
    sureGoster();
    lejantGuncelle();
    yogunlukCiz();   // full density map without the walking-time map, only its gaps with it
  };
  $('chkYogunluk').onchange = async e => {
    if (e.target.checked) {   // its data comes with the engine's
      e.target.disabled = true;
      const tamam = await motorYukle($('katmanDurum'));
      e.target.disabled = false;
      if (!tamam) { e.target.checked = false; return; }
    }
    yogunlukKatmani.setVisible(e.target.checked);
    yogunlukCiz();
  };
  yogunlukKatmani.on('change:visible', lejantGuncelle);
  $('chkHizmet').onchange = e => hizmetler.setVisible(e.target.checked);
  $('chkIlce').onchange = e => ilceler.setVisible(e.target.checked);
  for (const { kod, surgu } of lejantKatmanlari) surgu.oninput = () => {
    OPAKLIK[kod]().forEach(l => l.setOpacity(surgu.value / 100));
    surgu.nextElementSibling.value = `%${surgu.value}`;
  };
  // Any box ticked or slider let go (not every step of a drag: browsers limit how often an address may change).
  $('haritaLejant').addEventListener('change', adresYaz);

  // Fold buttons of the two cards (table, legend).
  for (const b of document.querySelectorAll('.daralt')) b.onclick = () => {
    const acik = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', acik);
    b.title = acik ? 'Daralt' : 'Genişlet';
    $(b.getAttribute('aria-controls')).hidden = !acik;
  };
}

// Start: the address's layers and opacities into the boxes and sliders, then onto the map. The density layer follows
// later (main.js): loading its data reports progress where the first map's status is written.
export function baslat() {
  adresKatmanlari();
  for (const id of ['chkSure', 'chkHizmet', 'chkIlce']) $(id).dispatchEvent(new Event('change'));
  for (const { surgu } of lejantKatmanlari) surgu.oninput();
}
