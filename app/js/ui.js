// 화면을 만드는 작은 도구들. 글자는 항상 text로만 넣는다.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

const PATHS = {
  back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
  search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM16 16l4 4', mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 9.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

export const clock = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export function duration(seconds) {
  const m = Math.max(0, Math.round(seconds / 60));
  return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
}
export const km = (meters) => `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)}km`;
export const won = (v) => `${v.toLocaleString('ko-KR')}원`;

let toastTimer;
export function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ''), 4000);
}

const sheet = document.getElementById('sheet');
export function openSheet(...content) {
  sheet.replaceChildren(...content);
  sheet.showModal();
}
export const closeSheet = () => sheet.close();
export function ask(title, detail, yes, no = '취소') {
  return new Promise((resolve) => {
    let answer = false;
    sheet.addEventListener('close', () => resolve(answer), { once: true });
    openSheet(h('h2', null, title), detail && h('p', { class: 'sub' }, detail),
      h('button', { class: 'btn main', type: 'button', onclick: () => { answer = true; closeSheet(); } }, yes),
      h('button', { class: 'btn', type: 'button', onclick: closeSheet }, no));
  });
}

// ---- 지도 ----
let map;
export function dropMap() {
  map?.remove();
  map = null;
}
// pins: [{ lat, lon, label, kind: 'P'|'D'|'me', off }]
export function drawMap(box, pins, line) {
  dropMap();
  const L = window.L;
  if (!L) return;
  map = L.map(box, { zoomControl: false, attributionControl: true });
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  if (line?.length > 1) L.polyline(line, { color: '#14181f', weight: 5, opacity: 0.85 }).addTo(map);
  for (const p of pins) {
    const size = p.kind === 'me' ? 18 : 28;
    const dot = h('div', { class: `pin ${p.kind}${p.off ? ' off' : ''}`, style: `width:${size}px;height:${size}px` }, p.label ? String(p.label) : '');
    L.marker([p.lat, p.lon], { icon: L.divIcon({ html: dot, className: '', iconSize: [size, size] }), title: p.name ?? '', keyboard: false }).addTo(map);
  }
  const points = [...pins.map((p) => [p.lat, p.lon]), ...(line ?? [])];
  if (points.length) map.fitBounds(points, { padding: [28, 28], maxZoom: 15 });
  else map.setView([37.5665, 126.978], 11);
}
