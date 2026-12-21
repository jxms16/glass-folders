'use strict';

const $ = (s) => document.querySelector(s);
let st = null;
let sizeTimer = null;

const PRESETS = [['Pequeña', 96], ['Mediana', 132], ['Grande', 176], ['Enorme', 224]];

function paint(s) {
  st = s; if (!s) return;
  const r = document.documentElement;
  r.style.setProperty('--h', s.hueNow < 0 ? 215 : s.hueNow);
  if (s.hueNow < 0) r.style.removeProperty('--s'); else r.style.setProperty('--s', s.satNow + '%');
  r.classList.toggle('neutral', s.hueNow < 0);
  r.classList.toggle('solid', !s.acrylic);
  $('#title').textContent = s.name;

  const box = $('#swatches'); box.replaceChildren();
  const add = (label, hue, bg) => {
    const b = document.createElement('button');
    b.className = 'sw' + (s.hue === hue ? ' on' : ''); b.title = label; b.style.background = bg;
    b.onclick = async () => paint(await api.set({ hue }));
    box.appendChild(b);
  };
  add('Color de Windows', s.system, `conic-gradient(from 200deg, ${s.accent}, color-mix(in srgb, ${s.accent} 55%, #fff), ${s.accent})`);
  s.hues.forEach(([label, hue]) => add(label, hue, hue < 0 ? 'hsl(0 0% 62%)' : `hsl(${hue} 85% 58%)`));
  $('#colorhint').textContent = s.hue === s.system ? 'Sigue el color de énfasis de Windows (se actualiza solo).' : '';

  const range = $('#size');
  range.min = s.min; range.max = s.max;
  if (document.activeElement !== range) range.value = s.size;
  $('#sizeval').textContent = s.size + ' px';
  const pr = $('#presets'); pr.replaceChildren();
  PRESETS.forEach(([label, v]) => {
    const b = document.createElement('button');
    b.className = 'chip' + (Math.abs(s.size - v) < 4 ? ' on' : ''); b.textContent = label;
    b.onclick = async () => paint(await api.set({ size: v, commit: true }));
    pr.appendChild(b);
  });
  const sy = $('#styles'); sy.replaceChildren();
  s.styles.forEach(([label, k]) => {
    const b = document.createElement('button');
    b.className = 'chip' + (s.style === k ? ' on' : ''); b.textContent = label;
    b.onclick = async () => paint(await api.set({ style: k }));
    sy.appendChild(b);
  });
  $('#nobg').checked = !!s.noBg;
  $('#snap').checked = s.snap;
}

$('#size').addEventListener('input', (e) => {
  const v = +e.target.value; $('#sizeval').textContent = v + ' px';
  clearTimeout(sizeTimer);
  sizeTimer = setTimeout(async () => paint(await api.set({ size: v })), 16);
});
$('#size').addEventListener('change', async (e) => { clearTimeout(sizeTimer); paint(await api.set({ size: +e.target.value, commit: true })); });
$('#nobg').addEventListener('change', async (e) => paint(await api.set({ noBg: e.target.checked })));
$('#snap').addEventListener('change', async (e) => paint(await api.snap(e.target.checked)));
$('#sizeall').onclick = async () => paint(await api.sizeAll());
$('#arrange').onclick = async () => paint(await api.arrange());
$('#close').onclick = () => api.close();
addEventListener('keydown', (e) => { if (e.key === 'Escape') api.close(); });
api.onState(paint);
api.get().then(paint);
