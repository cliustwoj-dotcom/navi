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
const toastBox = document.getElementById('toast');
export function toast(text) {
  const el = toastBox;
  // 열린 창은 항상 맨 위에 그려지므로, 안내도 그 창 안에 넣어야 보인다.
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ''), 4000);
}

const sheet = document.getElementById('sheet');
export function openSheet(...content) {
  sheet.replaceChildren(...content.flat(Infinity).filter((c) => c != null && c !== false));
  if (!sheet.open) sheet.showModal(); // 열린 창에서 다음 창으로 넘어갈 때는 내용만 바꾼다
}
sheet.addEventListener('close', () => { if (sheet.contains(toastBox)) document.body.append(toastBox); });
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
let bigMap;
export function dropMap() {
  map?.remove();
  map = null;
}
// 가까운 번호끼리 겹치면 서로 밀어내서 모두 보이게 한다. at: 화면 위의 실제 자리, size: 지도 크기. 돌려주는 값은 번호를 그릴 자리.
// 작은 지도(small)에서는 왼쪽 아래 "크게 보기"와 오른쪽 아래 출처 글자도 피한다.
export function spread(at, size, small = false, gap = 29) {
  const pos = at.map((p) => ({ ...p }));
  const inside = at.map((p) => p.x >= 0 && p.y >= 0 && p.x <= size.x && p.y <= size.y);
  for (let round = 0; round < 300; round++) {
    let moved = false;
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
      let dx = pos[j].x - pos[i].x;
      let dy = pos[j].y - pos[i].y;
      let far = Math.hypot(dx, dy);
      if (far >= gap - 0.5) continue;
      if (far < 0.01) { dx = Math.cos(i + j * 2.4); dy = Math.sin(i + j * 2.4); far = 1; }
      const push = (gap - far) / 2;
      pos[i].x -= (dx / far) * push; pos[i].y -= (dy / far) * push;
      pos[j].x += (dx / far) * push; pos[j].y += (dy / far) * push;
      moved = true;
    }
    pos.forEach((p, i) => {
      if (!inside[i]) return;
      p.x = Math.min(Math.max(p.x, 15), size.x - 15);
      const floor = !small ? 15 : p.x < 105 ? 58 : p.x > size.x - 160 ? 38 : 15;
      p.y = Math.min(Math.max(p.y, 15), size.y - floor);
    });
    if (!moved) break;
  }
  return pos;
}
// pins: [{ lat, lon, name, label, kind: 'P'|'D'|'me'|'end', off }]
function makeMap(box, pins, line, big, view) {
  const L = window.L;
  // 작은 지도도 한 손가락이나 마우스로 옮기고 두 손가락으로 확대한다. 휠은 화면을 넘기는 데 쓴다.
  const m = L.map(box, { zoomControl: big, touchZoom: true, ...(big ? {} : { scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false }) });
  m.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
  if (line?.length > 1) {
    // 흰 테두리를 깔아 지도의 도로와 섞이지 않게 한다.
    L.polyline(line, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }).addTo(m);
    L.polyline(line, { color: '#3d9bff', weight: 4, interactive: false }).addTo(m);
  }
  const marks = pins.map((p) => {
    const size = 28;
    const dot = h('div', { class: `pin ${p.kind}${p.off ? ' off' : ''}`, style: `width:${size}px;height:${size}px` }, p.label ? String(p.label) : '');
    const marker = L.marker([p.lat, p.lon], { icon: L.divIcon({ html: dot, className: '', iconSize: [size, size] }), interactive: big, keyboard: big, alt: p.name ?? '' }).addTo(m);
    if (big && p.name) marker.bindPopup(h('b', null, p.name));
    return marker;
  });
  const points = [...pins.map((p) => [p.lat, p.lon]), ...(line ?? [])];
  const fit = () => {
    if (view) m.setView(...view, { animate: false });
    else if (points.length) m.fitBounds(points, { padding: big ? [40, 40] : [28, 28], maxZoom: 15, animate: false });
    else m.setView([37.5665, 126.978], 11);
  };
  fit();
  // 밀려난 번호는 가는 선과 점으로 실제 자리를 알려 준다. 확대하면 자리를 다시 잡는다.
  const leads = L.layerGroup().addTo(m);
  const place = () => {
    leads.clearLayers();
    const at = pins.map((p) => m.latLngToContainerPoint([p.lat, p.lon]));
    spread(at.map(({ x, y }) => ({ x, y })), m.getSize(), !big).forEach((to, i) => {
      const real = [pins[i].lat, pins[i].lon];
      const shifted = Math.hypot(to.x - at[i].x, to.y - at[i].y) > 3;
      const spot = shifted ? m.containerPointToLatLng([to.x, to.y]) : real;
      marks[i].setLatLng(spot);
      if (!shifted) return;
      L.polyline([real, spot], { color: '#14181f', weight: 2, interactive: false }).addTo(leads);
      L.circleMarker(real, { radius: 3.5, color: '#fff', weight: 1.5, fillColor: '#14181f', fillOpacity: 1, interactive: false }).addTo(leads);
    });
  };
  place();
  m.on('zoomend', place);
  // 지도 칸의 높이가 나중에 바뀌면 아래쪽 번호가 잘리므로 다시 맞춘다. 직접 옮긴 지도는 보던 자리를 지킨다.
  let touched = false;
  m.on('dragstart', () => { touched = true; });
  box.addEventListener('touchstart', (e) => { if (e.touches.length > 1) touched = true; }, { passive: true });
  const watch = new ResizeObserver(() => {
    const old = m.getSize();
    m.invalidateSize({ animate: false });
    if (old.equals(m.getSize())) return;
    if (!touched) fit();
    place();
  });
  watch.observe(box);
  m.on('unload', () => watch.disconnect());
  return m;
}

const bigBox = document.getElementById('bigmap');
bigBox.addEventListener('close', () => {
  bigMap?.remove();
  bigMap = null;
});
export const closeBigMap = () => bigBox.close();
let bigShown; // 큰 지도에 지금 그려진 것
function openBigMap(pins, line, bar) {
  const box = h('div', { class: 'map' });
  bigBox.replaceChildren(box, h('div', { class: 'bar' }, bar?.()), h('button', { type: 'button', class: 'btn main', onclick: closeBigMap }, '지도 닫기'));
  bigBox.showModal();
  bigMap = makeMap(box, pins, line, true);
  bigShown = JSON.stringify([pins, line]);
}
// 큰 지도를 연 채로 순서를 바꾸면, 보던 자리와 확대는 그대로 두고 번호와 선만 바꾼다.
function refreshBigMap(pins, line, bar) {
  const holder = bigBox.querySelector('.bar');
  const focused = holder.contains(document.activeElement);
  holder.replaceChildren(...[bar?.()].flat(Infinity).filter(Boolean));
  if (focused) holder.querySelector('[aria-pressed="true"]')?.focus();
  const next = JSON.stringify([pins, line]);
  if (next === bigShown) return;
  const view = [bigMap.getCenter(), bigMap.getZoom()];
  bigMap.remove();
  const box = h('div', { class: 'map' });
  bigBox.querySelector('.map').replaceWith(box);
  bigMap = makeMap(box, pins, line, true, view);
  bigShown = next;
}

// 화면 속 작은 지도. 누르면 크게 열린다. bar: 큰 지도 아래에 함께 보일 것을 만드는 함수
export function drawMap(box, pins, line, bar) {
  dropMap();
  if (!window.L) return;
  map = makeMap(box, pins, line, false);
  const open = () => openBigMap(pins, line, bar);
  if (bigMap) refreshBigMap(pins, line, bar);
  box.append(h('span', { class: 'zoom', 'aria-hidden': 'true' }, '크게 보기'));
  // 끌고 놓은 것은 누른 것으로 치지 않는다.
  box.addEventListener('click', (e) => { if (!e.target.closest('a') && !map?.dragging.moved()) open(); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
}
