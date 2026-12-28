import { carries, carryFor, defaults, webDefaults } from './scene.mjs';
import { changeShare } from './message-controls.mjs';
import { wikiLinks } from './wiki.mjs';

const carryKeys = Object.keys(defaults.carryMix);
const names = ['Outside pack', 'Inside pack', 'Clothing pockets'];

export function editCarry({ c, base, source, open, track, apply }) {
  const presets = [
    ['Default', webDefaults.carryMix],
    ['All outside', { clip: 100, pack: 0, pocket: 0 }],
    ['60% outside', { clip: 60, pack: 40, pocket: 0 }],
    ['Earlier mix', defaults.carryMix],
  ];
  open('How radios are carried', `
    <form id="carryForm">
      <p>Outside includes clips and exposed bottle holders. The 60% option puts the other 40% inside backpacks. These estimates affect antenna height and body shielding.</p>
      <div class="segments">${presets.map(([label]) => `<button type="button">${label}</button>`).join('')}</div>
      ${carryKeys.map((key, i) => `
        <label for="carry-${key}">${names[i]}<output for="carry-${key}"></output></label>
        <input id="carry-${key}" type="range" min="0" max="100" step="1">
      `).join('')}
      <small id="carryCount"></small><small id="carrySender"></small>
      <button class="accent">Apply and recalculate</button>
    </form>`, false,
    `<p>The percentages are probabilities. Actual counts depend on the selected crowd. Changing a share keeps the same people, positions and camp beacons.</p>
    <p>The model puts an inside radio 17 cm below a clip, with more body loss. It divides clothing pockets between front and side positions. Bag contents are unknown. These are assumptions for comparison.</p>
    ${wikiLinks('squads', 'terrain')}`);
  const form = document.getElementById('carryForm');
  const buttons = [...form.querySelectorAll('.segments button')];
  const sliders = [...form.querySelectorAll('input')];
  let draft = c.carryMix, previous, start;
  function paint() {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed',
      carryKeys.every(k => presets[i][1][k] === draft[k])));
    const counts = [0, 0, 0];
    for (const [i, p] of base.nodes.entries()) {
      if (p.beacon) continue;
      const placement = carryFor(p.carryOwner ?? p.person, c.crowdSeed, draft);
      counts[Math.min(2, placement)]++;
      if (i === source) form.querySelector('#carrySender').textContent = 'Sender · ' +
        (placement === 0 ? names[0] : carries[placement].name);
    }
    form.querySelector('#carryCount').textContent = counts[0] + ' outside · ' +
      counts[1] + ' inside · ' + counts[2] + ' in pockets';
    sliders.forEach((slider, i) => {
      const value = draft[carryKeys[i]];
      slider.value = value;
      slider.setAttribute('aria-valuetext', value + '%');
      slider.previousElementSibling.querySelector('output').value = value + '%';
      track(slider);
    });
  }
  for (const [i, button] of buttons.entries()) button.onclick = () => {
    draft = presets[i][1];
    start = previous = null;
    paint();
  };
  for (const [i, slider] of sliders.entries()) {
    const k = carryKeys[i];
    slider.oninput = () => {
      start ??= draft;
      draft = changeShare(start, k, slider.valueAsNumber, previous, carryKeys);
      paint();
    };
    slider.onchange = () => {
      previous = k;
      start = null;
    };
  }
  form.onsubmit = e => {
    e.preventDefault();
    apply(draft);
  };
  paint();
}
