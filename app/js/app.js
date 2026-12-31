import { PRACTICE_ADDR, PRACTICE_PLACES, PRACTICE_START } from './places.js';
import { addressIn, haversine, pastedLines, pickupsFirst } from './plan.js';
import { fastest, guessTime, pickedRoute, sameRoad, setMode, fillDistances, HERE, pickupDistance, reordered, startPlanned, compareRoutes, confirmPlan, findOrders, finish, MAX_STOPS, NeedStart, pendingOf, remaining, schedule, setStart, stopsOf } from './route.js';
import { dayKey, deletePhoto, getKey, getPhoto, LOAD_HEIGHT, makeBackup, MODELS, newId, ordersOn, putPhoto, restoreBackup, save, setKey, state, vehicleSpec, plenty, usedToday } from './store.js';
import { showSplash } from './splash.js';
import { phoneIn, isAddress, searchPlaces, tmapLink } from './tmap.js';
import { ask, clock, closeBigMap, closeSheet, drawMap, dropMap, duration, h, icon, km, openSheet, toast, won } from './ui.js';

const app = document.getElementById('app');
const KIND = { P: '픽업', D: '배송' };
const WEEK = '일월화수목금토';
const btn = (text, cls, onclick, more) => h('button', { type: 'button', class: `btn ${cls}`, onclick, ...more }, text);
const link = (text, onclick) => h('button', { type: 'button', class: 'link', onclick }, text);
// 줄여 보인 이름을 누르면 다 보여 준다.
const unfold = (e) => e.currentTarget.classList.toggle('full');
const kind = (k) => h('span', { class: `kind ${k}` }, KIND[k]);
const clockBox = () => h('span', { class: 'clock', 'data-clock': true }, clock(new Date()));

function persist() {
  if (!save()) toast('저장하지 못했어요. 휴대폰 저장 공간을 확인해 주세요.');
}

// 자정을 넘겨 운행 중이면 시작한 날의 주문을 계속 쓴다.
function workDay() {
  const { plan } = state;
  return plan && plan.day !== dayKey() && remaining().length && Date.now() - plan.anchor < NIGHT ? plan.day : dayKey();
}
// 끝내지 않은 채 이만큼 지난 경로는 밤샘 운행이 아니라 잊은 것으로 본다.
const NIGHT = 10 * 3600000;
const running = () => Boolean(state.plan && state.plan.day === workDay() && remaining().length);

// ---- 화면 이동 ----
const views = {};
let board = null; // 한 번의 탐색 { base, sort, routes: { best, near, far, manual } }
let draft = null; // 그중 지금 보고 있는 경로
let editing = null; // 작성 중인 주문 { order, isNew }
let target = null; // 검색 결과가 들어갈 곳 { title, kind, back, set }
let run = 0;

// 휴대폰의 뒤로가기가 지나온 화면을 되풀이하거나 끝난 탐색을 다시 시작하지 않게, 이미 지나온 화면으로는 되돌아간다.
const here = () => (views[location.hash.slice(1)] ? location.hash.slice(1) : 'home');
const trail = []; // 이번에 지나온 화면
let leaving = false; // 되돌아가는 중
function go(name, replace = false) {
  if (leaving) return;
  if (location.hash === `#${name}`) return render();
  const at = trail.lastIndexOf(name, -2);
  if (trail.length > 1 && at >= 0) {
    leaving = true;
    history.go(at + 1 - trail.length);
    setTimeout(() => {
      if (!leaving) return;
      leaving = false;
      if (here() !== name) location.hash = name;
    }, 500);
  } else if (replace) {
    trail.pop();
    location.replace(`#${name}`);
  } else location.hash = name;
}
function follow() {
  leaving = false;
  const at = trail.lastIndexOf(here());
  if (at >= 0) trail.length = at + 1;
  else trail.push(here());
}
// 개인용 시작 링크(#garage=주소). 공개된 코드에 주소를 적지 않고, 찾을 글자만 휴대폰에 넘겨준다.
// 네이버나 카카오톡 같은 앱 안의 브라우저
const insideApp = /NAVER\(inapp|KAKAOTALK|; wv\)/i.test(navigator.userAgent);
// 홈 화면에 추가. 브라우저가 준비됐다고 알려 줄 때만 버튼 한 번으로 할 수 있고, 마지막 확인은 브라우저가 직접 묻는다.
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const canInstall = () => Boolean(document.querySelector('link[rel="manifest"]')) && !insideApp && !installed();
let installer = null;
const installSlot = h('div', { class: 'install' });
function showInstall() {
  installSlot.hidden = !installer || !canInstall();
  installSlot.replaceChildren(...(installSlot.hidden ? [] : [btn('홈 화면에 추가', '', install)]));
}
async function install() {
  if (!installer) return toast('브라우저 메뉴(⋮)에서 "홈 화면에 추가"를 눌러 주세요.');
  const mine = installer;
  installer = null;
  mine.prompt();
  await mine.userChoice.catch(() => {});
  showInstall();
}
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; showInstall(); });
addEventListener('appinstalled', () => { installer = null; showInstall(); toast('홈 화면에 추가했어요.'); });
function readGarageLink() {
  if (!location.hash.startsWith('#garage=')) return;
  try {
    state.garageText = decodeURIComponent(location.hash.slice(8)).trim().slice(0, 100);
    persist();
  } catch { /* 깨진 링크 */ }
  history.replaceState(null, '', '#garage');
}
function render() {
  readGarageLink();
  run++;
  let name = location.hash.slice(1) || 'home';
  if (!views[name]) name = 'home';
  if (!state.setup && !['car', 'key'].includes(name)) name = 'car';
  dropMap();
  document.getElementById('sheet').close();
  const { view, after } = views[name]();
  app.replaceChildren(...[view].flat(Infinity).filter(Boolean));
  scrollTo(0, 0);
  after?.();
  if (choosing?.away && name === choosing.back) chooseEnds(choosing);
  else if (name !== 'search') choosing = null;
}
const head = (title, back, clocked = true) => h('header', { class: 'head' },
  back ? h('button', { type: 'button', class: 'icon', 'aria-label': '뒤로', onclick: () => go(back) }, icon('back')) : h('span', { style: 'width:16px' }),
  h('h1', null, title), clocked && clockBox());
// height: 가장 클 때의 높이, rest: 지도 말고 한 화면에 함께 보여야 하는 것들의 높이. 주소창 때문에 화면이 짧으면 지도가 줄어든다.
const mapBox = (height, rest) => h('div', { class: 'map', style: `height:clamp(80px,calc(100dvh - ${rest}px),${height}px)`, role: 'button', tabindex: 0, 'aria-label': '지도 크게 보기' });
// 지도와 목록의 번호. 픽업은 늘 0번이고 배송만 들르는 순서대로 1번부터 센다. from: 이미 완료한 배송 수
const numbers = (stops, from = 0) => stops.map((s) => (s.kind === 'P' ? '0' : String(++from)));
const pinsOf = (rows, day) => {
  const no = numbers(rows.map((r) => r.stop), doneDrops(day));
  return rows.map((r, i) => ({ ...r.stop.place, kind: r.stop.kind, label: no[i] }));
};

// ---- 1 오늘 ----
let picked = null; // 오늘 화면에서 고른 요일
views.home = () => {
  const today = workDay();
  const day = picked ?? today;
  const now = new Date();
  const shownWeek = new Date(`${day}T00:00`);
  const planned = state.plans[day];
  const orders = ordersOn(day);
  const pending = pendingOf(day);
  const isToday = day === today;
  const orderButton = () => btn([icon('plus'), '주문 등록'], '', () => newOrder(day));
  const planButton = planned && pending.length > 0 && btn('계획한 경로 보기', 'go', () => go('planned'));
  const sunday = new Date(shownWeek.getFullYear(), shownWeek.getMonth(), shownWeek.getDate() - shownWeek.getDay());
  const box = mapBox(230, 490);
  const left = isToday ? state.orders.filter((o) => o.date < today && o.stops.some((s) => !s.doneAt)) : [];
  const onRoad = isToday && running();
  if (!editing?.isNew) editing = loadEditing();
  const unsaved = editing?.order.stops.some((s) => s.place) ? editing.order : null;
  const view = [
    h('div', { class: 'now' },
      h('div', null, h('div', { class: 'day' }, `${now.getMonth() + 1}월 ${now.getDate()}일 ${WEEK[now.getDay()]}요일`), clockBox()),
      h('div', { class: 'links' }, !isToday && link('오늘', () => { picked = null; render(); }), link('설정', () => go('settings')), link('달력', () => go('calendar')))),
    h('div', { class: 'week' }, [...WEEK].map((name, i) => {
      const d = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + i);
      const key = dayKey(d);
      return h('button', { type: 'button', class: key === day ? 'on' : null, 'aria-pressed': String(key === day), onclick: () => { picked = key === today ? null : key; render(); } }, name, h('b', null, String(d.getDate())));
    })),
    box,
    h('div', { class: 'body', style: 'padding-top:14px' },
      h('div', { class: 'between', style: 'padding-bottom:10px' },
        h('h1', null, `${isToday ? '오늘' : dateText(day)} 주문 ${orders.length}건`),
        h('span', { class: 'sub' }, pending.length ? `남은 곳 ${pending.length}곳` : orders.length ? '모두 완료' : '')),
      orders.map((o) => {
        const drops = o.stops.filter((s) => s.kind === 'D');
        const done = o.stops.every((s) => s.doneAt);
        const due = o.stops.find((s) => s.deadline && !s.doneAt)?.deadline;
        return h('div', { class: `item${done ? ' done' : ''}` },
          h('span', { class: 'b', style: 'flex:none' }, `주문 ${o.no}`),
          h('span', { class: 'grow' }, h('span', { class: 'cut' }, o.stops[0].place.name), o.stops[0].kind === 'P' ? h('span', { class: 'ends' }, '→ ', h('span', { class: 'cut' }, drops[0].place.name), drops.length > 1 && ` 외 ${drops.length - 1}곳`) : h('span', { class: 'ends' }, `배송만 ${drops.length}곳`), (done || due) && h('small', null, done ? '완료' : `${due}까지`)),
          h('button', { type: 'button', class: 'chip', 'aria-label': `주문 ${o.no} 자세히 보기`, onclick: () => { editing = { order: structuredClone(o), isNew: false }; go('order'); } }, '자세히 보기'));
      }),
      !orders.length && !unsaved && h('p', { class: 'note' }, '아직 주문이 없어요. "주문 등록"을 눌러 배송할 곳을 넣어 주세요. 픽업할 곳이 있으면 함께 넣어요.'),
      unsaved && h('div', { class: 'note' }, h('b', null, `쓰던 ${unsaved.date === today ? '' : `${dateText(unsaved.date)} `}주문이 있어요: ${unsaved.stops.find((s) => s.place).place.name}`, unsaved.stops.filter((s) => s.place).length > 1 && ` 외 ${unsaved.stops.filter((s) => s.place).length - 1}곳`),
        h('div', { class: 'two', style: 'margin-top:10px' }, btn('지우기', '', async () => { if (await ask('쓰던 주문을 지울까요?', '저장하지 않은 장소가 모두 지워져요.', '지우기')) { dropEditing(); render(); } }), btn('이어서 쓰기', '', () => go('order')))),
      left.length > 0 && h('div', { class: 'note between' }, `지난 날짜에 남은 주문 ${left.length}건`, link('오늘로 옮기기', () => {
        left.forEach((o) => { o.no = nextNo(today); o.date = today; });
        persist();
        render();
      })),
      insideApp && h('p', { class: 'note' }, '다른 앱 안에서 열려 있어 위치를 자꾸 물을 수 있어요. 크롬에서 열면 한 번만 허용하면 돼요. ',
        /Android/i.test(navigator.userAgent) && h('a', { href: `intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end` }, '크롬에서 열기')),
      installSlot,
      !getKey() && h('p', { class: 'note' }, '연습 중이에요. 설정에서 TMAP 키를 넣으면 실제 주소와 도로로 계산해요.'),
      isToday && h('div', { class: 'foot' },
        !onRoad && planButton,
        onRoad && btn('운행 이어가기', 'go', () => go('drive')),
        h('div', { class: 'two' },
          orderButton(),
          btn(onRoad ? '경로 다시 탐색' : '경로 탐색', onRoad ? '' : 'main', () => startSearch(day), { disabled: !pending.length }))),
      day > today && h('div', { class: 'foot' }, planButton, h('div', { class: 'two' }, orderButton(),
        btn(planned ? '경로 다시 탐색' : '경로 미리 탐색', planned ? '' : 'main', () => startSearch(day), { disabled: !pending.length })))),
  ];
  return { view, after: () => drawMap(box, stopsOf(day).map((s) => ({ ...s.place, kind: s.kind, off: Boolean(s.doneAt) }))) };
};

// ---- 2 주문 등록 ----
const nextNo = (day) => Math.max(0, ...ordersOn(day).map((o) => o.no)) + 1;
const dateText = (day) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`;
const newStop = (k) => ({ id: newId(), kind: k, place: null, deadline: null, pos: null, memo: '', doneAt: null, photos: [] });
function newOrder(day = workDay()) {
  addedOnRoad = false;
  if (!editing?.isNew) editing = loadEditing();
  if (editing?.order.date === day) return go('order'); // 쓰던 주문서
  editing = { isNew: true, order: { id: newId(), no: nextNo(day), date: day, createdAt: Date.now(), stops: [newStop('P'), newStop('D')] } };
  go('order');
}
function pickPlace(stop) {
  target = { title: `${KIND[stop.kind]}할 곳 찾기`, kind: stop.kind, note: `누른 곳이 주문서의 ${KIND[stop.kind]} 칸에 들어가요.`, back: 'order', set: (place) => { stop.place = place; } };
  go('search');
}

views.order = () => {
  if (!editing) return views.home();
  keepEditing();
  const { order, isNew } = editing;
  if (order.stops[0]?.kind !== 'P') order.stops.unshift(newStop('P')); // 픽업 없이 저장한 주문. 빈 칸은 저장할 때 버린다
  const drops = order.stops.filter((s) => s.kind === 'D');
  const [pickup] = order.stops;
  const ready = drops.some((s) => s.place); // 픽업은 비워 둘 수 있다
  const searchable = order.date >= workDay() && order.stops.some((s) => !s.doneAt);
  const remove = (stop) => { order.stops.splice(order.stops.indexOf(stop), 1); keepScroll(); };
  const chip = (text, on, onclick) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(Boolean(on)), onclick }, text);
  const way = endsOf(order.date);
  const stopBox = (stop) => {
    if (!stop.place) {
      return h('button', { type: 'button', class: `slot ${stop.kind}`, onclick: () => pickPlace(stop) }, kind(stop.kind), h('span', { class: 'grow' }, `${KIND[stop.kind]}할 곳을 찾으세요`), icon('search'));
    }
    const setPos = (pos) => { stop.pos = stop.pos === pos ? null : pos; keepScroll(); };
    return h('div', { class: 'stop' },
      h('div', { class: 'row top' }, h('b', { class: `grow ${stop.kind}` }, KIND[stop.kind]),
        stop.doneAt && stop.kind === 'D' && link('완료 취소', () => { stop.doneAt = null; keepScroll(); }),
        !stop.doneAt && link('변경', () => pickPlace(stop)),
        !stop.doneAt && stop.kind === 'D' && drops.length > 1 && link('빼기', () => remove(stop)),
        !stop.doneAt && stop.kind === 'P' && link('빼기', () => { Object.assign(stop, newStop('P')); keepScroll(); })),
      h('div', null, h('b', { class: 'cut', style: 'font-size:18px', onclick: unfold }, stop.place.name), h('div', { class: 'cut sub' }, stop.doneAt ? `${clock(new Date(stop.doneAt))} 완료` : stop.place.addr)),
      (!stop.doneAt || stop.kind === 'P') && h('div', { class: `chips even${stop.kind === 'D' ? ' four' : ''}` },
        stop.kind === 'P' && chip('픽업 완료', stop.doneAt, () => togglePickup(stop)),
        stop.kind === 'D' && [chip(stop.deadline ? `${stop.deadline}까지` : '도착 시간', stop.deadline, () => askTime(stop)),
          chip('첫 번째', stop.pos === 'first', () => setPos('first')), chip('마지막', stop.pos === 'last', () => setPos('last'))],
        chip('메모', stop.memo, () => askMemo(stop))),
      stop.kind === 'P' && h('p', { class: 'sub', style: 'margin:0' }, stop.doneAt ? '짐을 실었어요. 경로는 배송 장소부터 찾아요.' : '짐을 이미 실었으면 "픽업 완료"를 눌러 주세요. 누르지 않으면 픽업 장소부터 들러요.'),
      stop.memo && h('div', { class: 'sub' }, `메모: ${stop.memo}`));
  };
  return { view: [
    head('주문 등록', 'home'),
    h('div', { class: 'body' },
      searchable && h('div', { class: 'ends-top' }, h('div', { class: 'ends-box' }, h('div', { class: 'ends-line' }, h('span', { class: 'cut' }, '출발 ', h('b', null, startName(way.start))), h('span', { class: 'cut' }, h('b', null, '→'), ' 도착 ', h('b', null, endName(way.end)))),
          h('button', { type: 'button', class: 'chip', 'aria-label': '출발과 도착 변경', onclick: () => chooseEnds({ ...way, day: order.date, back: 'order', yes: '확인', done: keepScroll }) }, '변경'))),
      h('div', { class: 'between', style: 'margin:4px 0 12px' }, h('h2', { style: 'font-size:20px' }, `${order.date === workDay() ? '' : `${dateText(order.date)} `}주문 ${order.no}`),
        !isNew && link('주문 삭제', removeOrder)),
      searchable && btn('여러 주소 한 번에 등록하기', '', () => { pasted = null; if (pastedFor !== order.id) pastedText = ''; pastedFor = order.id; go('paste'); }),
      h('h2', { class: 'group' }, '픽업 장소', !pickup.place && h('span', { class: 'sub', style: 'font-weight:400' }, ' 없으면 비워 두세요')), stopBox(pickup),
      h('h2', { class: 'group' }, `배송 장소 ${drops.filter((s) => s.place).length}곳`),
      h('div', { class: 'stack' }, drops.map(stopBox),
        drops.every((s) => s.place) && btn([icon('plus'), '배송 장소 추가'], '', () => { const s = newStop('D'); order.stops.push(s); pickPlace(s); })),
      h('div', { class: 'foot' },
        !ready && order.stops.some((s) => s.place) && h('p', { class: 'warn', role: 'status', style: 'padding-bottom:8px;text-align:center' }, '배송 장소를 한 곳 이상 넣어 주세요'),
        searchable
        ? h('div', { class: 'small-big' }, btn('저장만', '', () => saveOrder(false), { disabled: !ready }), btn('경로 탐색', 'main', () => saveOrder(true), { disabled: !ready }))
        : btn('주문 저장', 'main', () => saveOrder(false), { disabled: !ready }))),
  ] };
};
function keepScroll() {
  const y = scrollY;
  render();
  scrollTo(0, y);
}
// 주문서에서 누른 "픽업 완료". 들르지 않은 픽업이라 운행 중의 번호와 개수에서는 뺀다(loaded).
function togglePickup(stop) {
  stop.doneAt = stop.doneAt ? null : Date.now();
  stop.loaded = Boolean(stop.doneAt);
  keepScroll();
}
function askTime(stop) {
  const input = h('input', { type: 'time', class: 'field', id: 'due', value: stop.deadline ?? '' });
  const done = (value) => { stop.deadline = value || null; closeSheet(); keepScroll(); };
  openSheet(h('h2', null, '몇 시까지 도착해야 하나요?'), h('label', { class: 'name', for: 'due' }, '도착 시간'), input,
    btn('확인', 'main', () => done(input.value)), btn('시간 없음', '', () => done(null)));
}
function askMemo(stop) {
  const input = h('textarea', { class: 'field', id: 'memo', rows: 3, maxlength: 200, placeholder: '공동현관, 연락처 등' });
  input.value = stop.memo;
  openSheet(h('h2', null, `${stop.place.name} 메모`), h('label', { class: 'name', for: 'memo' }, '메모'), input,
    btn('확인', 'main', () => { stop.memo = input.value.trim(); closeSheet(); keepScroll(); }));
}
// 쓰던 주문서는 뒤로 가거나 앱이 꺼져도 남겨 두고, 오늘 화면에서 이어서 쓰게 한다.
const EDITING = 'navi.editing';
function keepEditing() {
  try {
    if (editing?.isNew && editing.order.stops.some((s) => s.place)) localStorage.setItem(EDITING, JSON.stringify(editing));
    else if (!editing || editing.isNew) localStorage.removeItem(EDITING);
  } catch { /* 저장이 막힌 브라우저 */ }
}
function loadEditing() {
  try {
    const saved = JSON.parse(localStorage.getItem(EDITING));
    if (!saved?.order?.stops?.length) return null;
    if (saved.order.date < workDay()) saved.order.date = workDay();
    saved.order.no = nextNo(saved.order.date);
    return saved;
  } catch {
    return null;
  }
}
function dropEditing() {
  editing = null;
  keepEditing();
}
let addedOnRoad = false; // 운행 화면의 "주문 추가"로 시작한 주문서
function saveOrder(search) {
  const { order, isNew } = editing;
  const others = pendingOf(order.date).filter((s) => s.orderId !== order.id).length;
  if (others + order.stops.filter((s) => s.place && !s.doneAt).length > MAX_STOPS) return toast(`한 번에 ${MAX_STOPS}곳까지 등록할 수 있어요.`);
  order.stops = order.stops.filter((s) => s.place); // 비워 둔 칸은 버린다
  if (isNew) {
    state.orders.push(order);
  } else {
    const at = state.orders.findIndex((o) => o.id === order.id);
    const before = state.orders[at];
    const shape = (o) => JSON.stringify(o.stops.map((s) => [s.id, s.place, s.deadline, s.pos, Boolean(s.doneAt)]));
    if (shape(before) !== shape(order)) for (const plan of plansOf(order)) {
      plan.stale = true;
      plan.undo = null;
      skipPickup(plan, order.stops[0]);
    }
    state.orders[at] = order;
    editing = null;
  }
  if (isNew) dropEditing();
  persist();
  if (search) return startSearch(order.date, true);
  toast(`주문 ${order.no}번을 저장했어요.`);
  // 운행 중에 추가한 주문이면 운행 화면으로 돌아가 순서에 넣게 한다.
  go(addedOnRoad && state.plan?.day === order.date ? 'drive' : 'home');
  addedOnRoad = false;
}
// 확정한 경로에 남아 있던 픽업을 주문서에서 완료로 바꾸면 그 경로에서도 뺀다.
const plansOf = (order) => [state.plan?.day === order.date && state.plan, state.plans[order.date]].filter(Boolean);
function skipPickup(plan, pickup) {
  const at = plan.stops.indexOf(pickup.id);
  if (pickup.kind !== 'P' || !pickup.doneAt || at < 0) return;
  plan.stops = plan.stops.toSpliced(at, 1);
  const [gone] = plan.legs.slice(at, at + 1);
  plan.legs = plan.legs.toSpliced(at, 1);
  plan.roads = plan.roads?.toSpliced(at, 1);
  if (at < plan.legs.length) plan.legs[at] += gone;
}
async function removeOrder() {
  const { order } = editing;
  if (!await ask(`주문 ${order.no}번을 삭제할까요?`, '사진과 메모도 함께 지워지고 되돌릴 수 없어요.', '삭제')) return;
  state.orders = state.orders.filter((o) => o.id !== order.id);
  for (const plan of plansOf(order)) {
    plan.stale = true;
    plan.undo = null;
  }
  if (!pendingOf(order.date).length) delete state.plans[order.date];
  order.stops.flatMap((s) => s.photos).forEach((id) => deletePhoto(id).catch(() => {}));
  editing = null;
  persist();
  go('home');
}

// ---- 여러 주소 한 번에 등록하기 ----
let pastedText = '';
let pastedFor = null; // 이 글을 붙여 넣던 주문
let pasted = null; // 찾은 목록 [{ text, kind, place }]
views.paste = () => {
  if (!editing) return views.home();
  const input = h('textarea', { class: 'field', 'aria-label': '주소', placeholder: '여기를 길게 눌러 붙여 넣으세요' });
  input.value = pastedText;
  const find = btn('', 'main', () => findPasted(find));
  // 글자 뒤에 똑같은 글을 안 보이게 깔아, 줄이 넘어가도 곳마다 번호가 하나씩만 붙게 한다.
  const rows = h('div');
  const slide = () => { rows.style.transform = `translateY(${-input.scrollTop}px)`; };
  const count = () => {
    pastedText = input.value;
    const starts = pastedLines(pastedText).map((l) => l.row);
    const n = starts.length;
    rows.replaceChildren(...pastedText.split('\n').map((line, i) => {
      const k = starts.indexOf(i);
      return h('p', { class: k > 0 ? 'cut' : '' }, k >= 0 && h('i', {}, String(k + 1)), line || '\u200b');
    }));
    find.textContent = n ? `주소 ${n}곳 찾기` : '주소 찾기';
    find.disabled = !n;
  };
  // 넣은 만큼 칸이 늘어난다. 키보드를 뺀 보이는 화면에서 아래 단추가 가려지지 않는 데까지만 늘고, 그다음은 칸 안에서 민다.
  const screen = window.visualViewport ?? window;
  const fit = () => {
    if (!input.isConnected) return screen.removeEventListener('resize', fit);
    const at = input.scrollTop;
    const room = (window.visualViewport?.height ?? innerHeight) - (input.getBoundingClientRect().top + scrollY) - find.offsetHeight - 28;
    input.style.height = '0';
    input.style.height = `${Math.max(100, Math.min(room, Math.max(220, input.scrollHeight + 4)))}px`;
    input.scrollTop = at;
    rows.style.width = `${input.clientWidth}px`;
    slide();
  };
  input.addEventListener('scroll', slide);
  screen.addEventListener('resize', fit);
  input.addEventListener('input', () => { count(); fit(); });
  count();
  return { view: [head('여러 주소 한 번에 등록하기', 'order', false), h('div', { class: 'body' }, h('p', { class: 'sub', style: 'padding-bottom:10px' }, '번호 하나가 한 곳이에요. 다음 곳은 줄을 바꿔 쓰세요.'), h('div', { class: 'lines' }, h('div', { class: 'lines-back', 'aria-hidden': 'true' }, rows), input), h('div', { style: 'padding:12px 0 16px' }, find))],
    after: () => { fit(); if (!pastedText) input.focus(); } };
};
// 한 줄에 맞는 곳. sure가 거짓이면 비슷하기만 한 곳이라 직접 확인해야 한다.
async function findOne(text) {
  if (!getKey()) {
    const place = PRACTICE_PLACES.find((p) => text.replace(/\s/g, '').includes(p.name));
    return place ? { ...place, sure: true } : null;
  }
  const address = addressIn(text);
  // 똑같은 이름이 멀리 떨어진 여러 곳에 있으면 어디인지 알 수 없으니 이것도 직접 고르게 한다.
  const pick = (found) => {
    const [first] = found;
    const many = first?.sure && found.some((p) => p.sure && haversine(p, first) > 5000);
    return first && { ...first, sure: first.sure && !many, many };
  };
  const place = pick(await searchPlaces(getKey(), text));
  if (place?.sure || !address) return place ?? null;
  const again = pick(await searchPlaces(getKey(), address));
  return again?.sure ? again : place ?? again ?? null;
}
const tidy = (p) => p && { name: p.shops?.length === 1 ? `${p.name} (${p.shops[0]})` : p.name, addr: p.addr, lat: p.lat, lon: p.lon };
async function findPasted(button) {
  const lines = pastedLines(pastedText);
  if (lines.length > MAX_STOPS) return toast(`한 번에 ${MAX_STOPS}곳까지 넣을 수 있어요. 지금은 ${lines.length}곳이에요.`);
  const mine = run;
  button.disabled = true;
  button.textContent = '찾는 중이에요…';
  const rows = lines.map((l) => ({ ...l, place: null }));
  const todo = [...rows];
  let stopped = null;
  const next = async () => {
    for (let r = todo.shift(); r && !stopped; r = todo.shift()) {
      try {
        const found = await findOne(r.text);
        r[found?.sure ? 'place' : 'maybe'] = tidy(found);
        r.many = found?.many;
      } catch (error) {
        if ([0, 401, 403, 429].includes(error.status)) stopped = error;
      }
    }
  };
  await Promise.all([next(), next(), next()]);
  if (mine !== run) return;
  if (stopped) {
    toast(stopped.message);
    return render();
  }
  // 픽업은 한 곳이다. 글에 적혀 있으면 그대로, 없으면 픽업이 비어 있을 때만 첫 줄을 픽업으로 둔다.
  const [pickup] = editing.order.stops;
  const written = rows.findIndex((r) => r.kind === 'P');
  const first = pickup.doneAt ? -1 : written >= 0 ? written : pickup.place || rows.some((r) => r.kind) ? -1 : 0;
  rows.forEach((r, i) => { r.kind = i === first ? 'P' : 'D'; });
  pasted = rows;
  go('found');
}
// 다른 곳들과 멀리 떨어진 곳. 이름이 같은 다른 지역의 주소일 수 있다.
function farOff(rows) {
  const places = rows.map((r) => r.place).filter(Boolean);
  if (places.length < 3) return () => false;
  const middle = (k) => places.map((p) => p[k]).sort((a, b) => a - b)[Math.floor(places.length / 2)];
  const center = { lat: middle('lat'), lon: middle('lon') };
  return (p) => haversine(p, center) > 80000;
}
views.found = () => {
  if (!editing) return views.home();
  if (!pasted) return views.paste();
  const rows = pasted;
  const [pickup] = editing.order.stops;
  const got = rows.filter((r) => r.place);
  const at = rows.findIndex((r) => r.kind === 'P');
  const isFar = farOff(rows);
  const setPickup = (i) => { rows.forEach((r, k) => { r.kind = k === i ? 'P' : 'D'; }); keepScroll(); };
  const seg = (name, on, onclick, cls = '') => h('button', { type: 'button', class: `leg ${cls}`, 'aria-pressed': String(on), onclick }, name);
  const search = (r) => { target = { title: '장소 찾기', back: 'found', text: r.text, note: '누른 곳이 목록에 들어가요.', set: (place) => { r.place = place; r.maybe = null; } }; go('search'); };
  const drop = (r) => { rows.splice(rows.indexOf(r), 1); if (rows.length) keepScroll(); else go('paste'); };
  const row = (r, i) => h('div', { class: 'got' },
    h('button', { type: 'button', class: 'who', 'aria-label': `${r.place?.name ?? r.text} 바꾸기`, onclick: () => search(r) },
      h('b', { class: r.place ? 'cut' : null }, r.place?.name ?? r.text), h('span', { class: `cut ${r.place ? 'sub' : 'warn'}` }, r.place ? r.place.addr : r.maybe ? (r.many ? '이름이 같은 곳이 여러 곳이에요' : '똑같은 주소가 없어요') : '못 찾았어요. 눌러서 찾기'),
      !r.place && r.maybe && h('span', { class: 'cut' }, '혹시 ', h('b', null, r.maybe.name)),
      !r.place && r.maybe && h('span', { class: 'cut sub' }, r.maybe.addr),
      r.place && isFar(r.place) && h('span', { class: 'warn' }, '다른 곳과 멀어요. 주소를 확인하세요')),
    !r.place ? h('div', { class: 'maybe' }, link('빼기', () => drop(r)), r.maybe && h('button', { type: 'button', class: 'chip', onclick: () => { r.place = r.maybe; r.maybe = null; keepScroll(); } }, '맞아요'))
      : !pickup.doneAt && h('div', { class: 'seg', role: 'group', 'aria-label': r.place.name }, seg('픽업', r.kind === 'P', () => setPickup(i), 'P'), seg('배송', r.kind === 'D', () => { if (r.kind === 'P') setPickup(-1); }, 'D')));
  const hint = pickup.doneAt ? '픽업을 마친 주문이라 모두 배송으로 넣어요.' : at < 0 ? (pickup.place ? `픽업은 지금처럼 ${pickup.place.name}이에요.` : '픽업 없이 배송만 넣어요. 픽업은 다음 화면에서 넣을 수 있어요.')
    : pickup.place ? `지금 픽업(${pickup.place.name})이 바뀌어요.` : '픽업은 한 곳만 고를 수 있어요.';
  const unsure = rows.filter((r) => !r.place && r.maybe).length;
  const put = () => {
    const { stops } = editing.order;
    for (const r of got) {
      let stop = r.kind === 'P' ? stops[0] : stops.find((s) => s.kind === 'D' && !s.place);
      if (!stop) stops.push(stop = newStop('D'));
      stop.place = r.place;
    }
    pasted = null;
    pastedText = '';
    go('order');
  };
  return { view: [head(`찾은 주소 ${got.length}곳`, 'paste'), h('div', { class: 'body' },
    !pickup.doneAt && h('div', { class: 'seg', role: 'group', 'aria-label': '한 번에 정하기', style: 'margin:4px 0 10px' }, seg('첫 줄만 픽업', at === 0, () => setPickup(0)), seg('모두 배송', at < 0, () => setPickup(-1))),
    h('p', { class: 'sub', style: 'padding-bottom:10px' }, hint, h('br'), '주소가 다르면 눌러서 바꾸세요.'),
    unsure > 0 && h('p', { class: 'note warn', style: 'margin-bottom:10px' }, `확인할 주소가 ${unsure}곳 있어요. 맞으면 "맞아요"를, 아니면 주소를 눌러 다시 찾으세요.`),
    rows.map(row),
    h('div', { class: 'foot' }, h('div', { class: 'small-big' }, btn('다시 넣기', '', () => go('paste')), btn(got.length < rows.length ? `찾은 ${got.length}곳만 넣기` : '주문서에 넣기', 'main', put, { disabled: !got.length }))))] };
};

// ---- 장소 찾기 ----
views.search = () => {
  if (!target) return views.home();
  const list = h('div', { 'aria-live': 'polite' });
  const input = h('input', { class: 'field', type: 'search', enterkeyhint: 'search', 'aria-label': '주소, 상호, 전화번호', placeholder: '주소, 상호, 전화번호', autocomplete: 'off' });
  const choose = (place) => { target.set(tidy(place)); go(target.back); };
  const show = (places, title) => list.replaceChildren(
    title ? h('div', { class: 'sub', style: 'padding-bottom:8px' }, title) : '',
    ...places.map((p) => h('button', { type: 'button', class: 'item', style: 'min-height:70px', onclick: () => choose(p) }, h('span', null, h('b', null, p.name), p.shops?.length ? h('span', { class: 'shops' }, p.shops.slice(0, 3).join(', ') + (p.shops.length > 3 ? ` 외 ${p.shops.length - 3}곳` : '')) : '', h('small', null, p.addr)))));
  const recent = () => {
    const seen = new Map();
    for (const o of [...state.orders].reverse()) for (const s of o.stops) if (!seen.has(s.place.name + s.place.addr)) seen.set(s.place.name + s.place.addr, s.place);
    return [...seen.values()].slice(0, 8);
  };
  const start = () => {
    if (!getKey()) show(PRACTICE_PLACES, '연습용 장소예요. 하나를 골라 보세요.');
    else show(recent(), recent().length ? '최근에 간 곳' : '');
  };
  let turn = 0;
  const find = async () => {
    const text = input.value.trim();
    const mine = ++turn;
    if (!text) return start();
    if (!getKey()) {
      const found = PRACTICE_PLACES.filter((p) => p.name.includes(text.replace(/\s/g, '')));
      return show(found, found.length ? '' : '연습용 장소에 없어요. 설정에서 TMAP 키를 넣으면 모든 주소를 찾을 수 있어요.');
    }
    list.replaceChildren(h('p', { class: 'sub' }, '찾는 중이에요…'));
    try {
      const found = await searchPlaces(getKey(), text);
      if (mine === turn) show(found, found.length ? (isAddress(text) && !found[0].sure ? '똑같은 주소가 없어요. 비슷한 곳이니 확인하고 고르세요.' : '') : phoneIn(text) ? '이 번호로 등록된 곳이 없어요. 주소나 상호로 찾아 보세요.' : '찾은 곳이 없어요. 도로명 주소나 다른 이름으로 찾아 보세요.');
    } catch (error) {
      if (mine === turn) list.replaceChildren(h('p', { class: 'warn' }, error.message));
    }
  };
  const form = h('form', { class: 'search', onsubmit: (e) => { e.preventDefault(); input.blur(); find(); } }, input,
    h('button', { class: 'btn', 'aria-label': '찾기' }, icon('search')),
    h('button', { type: 'button', class: 'btn main', 'aria-label': '음성으로 입력', onclick: () => listen(input, find) }, icon('mic')));
  return { view: [head(target.title, target.back), h('div', { class: 'body' }, form, list, h('p', { class: 'sub', style: 'padding:12px 0 24px' }, target.note))], after: () => {
    if (target.text && getKey()) {
      input.value = target.text;
      return find();
    }
    start();
    if (getKey()) input.focus();
  } };
};
function listen(input, done) {
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  const fallback = () => { input.focus(); toast('여기서는 음성 버튼을 쓸 수 없어요. 키보드의 마이크를 눌러 말씀해 주세요.'); };
  if (!Recognition) return fallback();
  const r = new Recognition();
  r.lang = 'ko-KR';
  r.onresult = (e) => { input.value = e.results[0][0].transcript; done(); };
  r.onerror = (e) => (e.error === 'no-speech' ? toast('말소리를 듣지 못했어요. 다시 눌러 주세요.') : e.error === 'aborted' ? null : fallback());
  try {
    r.start();
    toast('듣고 있어요. 주소나 상호를 말씀해 주세요.');
  } catch { fallback(); }
}

// ---- 3 경로 비교 ----
let ending = 'garage'; // 최종 도착지: 'garage', 'none', 또는 고른 장소
const isGarage = (place) => place && state.garage && place.lat === state.garage.lat && place.lon === state.garage.lon;
const endPlace = () => (ending === 'garage' ? state.garage : ending === 'none' ? null : ending);
let trip = null; // 미리 찾는 날과 출발 시간 { day, time }. 오늘 경로를 찾을 때는 null
const departAt = () => (trip ? +new Date(`${trip.day}T${trip.time}`) : null);
let starting = null; // 출발지: HERE, 고른 장소, 또는 아직 모르면 null
let ends = null; // 직접 고른 출발과 도착 { day, start, end }. 경로를 확정하면 지워서 다음에는 평소대로 시작한다
function useEnds({ start, end }) {
  starting = start;
  setStart(start);
  ending = end;
}
// 그날의 출발과 도착. 고른 것이 없으면 오늘은 현재 위치에서 차고지로, 다른 날은 차고지에서 차고지로 간다.
function endsOf(day) {
  if (ends?.day === day) return ends;
  const ahead = day > workDay();
  const saved = ahead ? state.plans[day] : running() ? state.plan : null; // 미리 짜 둔 경로나 운행 중인 경로가 있으면 이어서 쓴다
  const end = saved ? saved.end : state.garage;
  return { start: ahead ? saved?.start ?? state.garage ?? (getKey() ? null : HERE) : HERE, end: !end ? (state.garage ? 'none' : 'garage') : isGarage(end) ? 'garage' : end };
}
function startSearch(day = workDay(), replace = false) {
  draft = null;
  const saved = day > workDay() && state.plans[day];
  trip = day > workDay() ? { day, time: saved ? clock(new Date(saved.anchor)) : '09:00' } : null;
  useEnds(endsOf(day));
  go('compare', replace);
}
const waiting = (text) => h('div', { class: 'wait' }, h('div', { class: 'spin' }), h('p', { class: 'b' }, text));

async function work(job) {
  const mine = run;
  try {
    const result = await job();
    if (mine !== run) return;
    board = result;
    draft = board.routes[board.sort];
    go('compare');
    fillBoard(board);
    fillKm(board);
  } catch (error) {
    if (mine !== run) return;
    app.replaceChildren(head('경로 비교', 'home'), h('div', { class: 'body' }, h('div', { class: 'wait' }, h('p', { class: 'b' }, error.message)),
      h('div', { class: 'foot' }, error instanceof NeedStart && btn('출발지 직접 찾기', 'main', findStartPlace), btn('다시 시도', '', () => { draft = null; go('compare'); }))));
  }
}
// 한 순서의 두 가지 길을 채운다. 같은 순서가 이미 있으면 그대로 써서 TMAP 횟수를 아낀다.
async function fillSort(mine, id) {
  try {
    const sequence = (mine.base.orders[id] ??= mine.base.orderFor(id));
    const same = Object.values(mine.routes).find((r) => r?.sequence.join() === sequence.join());
    mine.routes[id] = same ?? setMode(await compareRoutes(mine.base, sequence), mine.mode === 'own' ? 'auto' : mine.mode);
    delete mine.failed[id];
  } catch (error) {
    mine.failed[id] = error.message;
  }
}
// 뒤에서 계산이 끝났을 때 화면을 고친다. 창이 열려 있으면 닫힌 뒤에 고쳐서, 고르던 창이 저절로 닫히지 않게 한다.
function refreshBoard(mine) {
  const sheet = document.getElementById('sheet');
  const show = () => {
    if (sheet.open) sheet.addEventListener('close', show, { once: true });
    else if (board === mine && draft && location.hash === '#compare') keepScroll();
  };
  show();
}
// 요금에 쓰는 배송지별 도로 거리를 받아 채운다. 받는 동안에는 화면에 "확인 중"으로 나온다.
async function fillKm(mine) {
  if (await fillDistances(mine.base.stops)) refreshBoard(mine);
}
// 추천순은 시간표로 먼저 정하지만, 구간별로 무료와 유료를 고르고 나면 다른 순서가 더 빠를 수 있다.
// 셋이 모두 나오면 그중 가장 나은 순서를 추천순으로 쓴다. 구간을 손으로 고른 뒤에는 바꾸지 않는다.
function pickBest(mine) {
  if (mine.mode === 'own' || ['near', 'far'].some((id) => !mine.routes[id] && !mine.failed[id])) return;
  const old = mine.routes.best;
  mine.first ??= old;
  const next = fastest([mine.first, mine.routes.near, mine.routes.far].filter(Boolean));
  if (next === old) return;
  mine.routes.best = next;
  if (board !== mine || mine.sort !== 'best' || draft !== old) return;
  draft = next;
  if (location.hash === '#compare') toast('더 빠른 순서를 찾아서 추천순을 바꿨어요.');
}
// 횟수가 넉넉하면 가까운순과 먼 거리순의 실제 경로도 미리 찾는다. 모자라면 순서와 어림 시간만 구해 두고 눌렀을 때 찾는다.
async function fillBoard(mine) {
  for (const id of ['near', 'far']) {
    if (board !== mine || !draft) return;
    if (mine.routes[id] || mine.failed[id] || mine.guess[id]) continue;
    await new Promise((resolve) => setTimeout(resolve, 30)); // 계산하기 전에 화면부터 보여준다
    try {
      const sequence = (mine.base.orders[id] ??= mine.base.orderFor(id));
      const { best } = mine.routes;
      if (plenty() || best.practice || best.sequence.join() === sequence.join()) await fillSort(mine, id);
      else mine.guess[id] = guessTime(mine.base, sequence, best);
    } catch (error) {
      mine.failed[id] = error.message;
    }
    if (mine.routes[id]) pickBest(mine);
    refreshBoard(mine);
  }
}
const search = async () => {
  const base = await findOrders(trip?.day ?? workDay(), endPlace(), { departAt: departAt(), ahead: Boolean(trip) });
  return { base, sort: 'best', mode: 'auto', failed: {}, guess: {}, busy: null, routes: { best: await compareRoutes(base, base.orders.best) } };
};
async function pickSort(id) {
  const mine = board;
  if (!mine.routes[id]) {
    if (mine.busy || (!mine.failed[id] && !mine.guess[id])) return; // 아직 계산 중
    delete mine.failed[id];
    mine.busy = id;
    keepScroll();
    await fillSort(mine, id);
    mine.busy = null;
    if (board === mine && draft && mine.routes[id] && location.hash === '#compare') {
      mine.sort = id;
      draft = mine.routes[id];
    }
    pickBest(mine);
    refreshBoard(mine);
    return;
  }
  mine.sort = id;
  draft = mine.routes[id];
  keepScroll();
}
function findStartPlace() {
  target = { title: '출발할 곳 찾기', back: 'compare', note: '이번 경로의 출발지로만 써요.', set: (place) => { ends = { day: trip?.day ?? workDay(), start: place, end: ending }; useEnds(ends); draft = null; } };
  go('search');
}

// 추천순: 도착 시간을 지키면서 전체가 가장 빨리 끝난다. 가까운순: 출발지에서 가장 가까운 배송부터. 먼 거리순: 도착지에서 가장 먼 배송부터.
const SORTS = { best: '추천순', near: '가까운순', far: '먼 거리순', manual: '직접' };
// 지금 운행 중인 경로보다 마지막 배송이 몇 분 늦어지는지. 빨라지면 음수다.
function endChange(rows) {
  const old = remaining();
  if (!old.length || !rows.length) return 0;
  return Math.round((rows.at(-1).arrival - old.at(-1).arrival) / 60000);
}
views.compare = () => {
  if (!draft) return { view: [head('경로 비교', 'home'), waiting('가장 좋은 순서를 찾고 있어요')], after: () => work(search) };
  const box = mapBox(170, 530);
  const { ahead } = draft.base;
  const leaveAt = new Date(draft.base.departAt ?? Date.now());
  const kms = draft.base.stops.map(pickupDistance).filter(Boolean);
  const car = vehicleSpec(draft.base.day);
  const { rows, finish: end } = schedule(draft);
  const route = pickedRoute(draft);
  const { split, picks } = draft;
  const { free, toll } = draft.routes;
  const allSame = split ? picks.every((p) => p === 'same') : free && toll && sameRoad(free, toll);
  // 구간별로 나눌 수 없을 때만 쓰는 전체 비교 카드
  const card = (id) => {
    const r = draft.routes[id];
    const title = id === 'free' ? (free?.fare > 0 ? '무료 우선' : '무료도로') : toll?.fare === 0 ? '빠른 길' : '유료도로';
    if (!r) return h('div', { class: 'route off' }, h('b', null, title), h('span', null, draft.errors[id] ?? '정보를 받지 못했어요'));
    const recommended = free && toll && draft.pick === id;
    const faster = id === 'toll' && free ? (draft.saved > 0 ? `${draft.saved}분 빠름` : '더 빠르지 않음') : null;
    return h('button', { type: 'button', class: 'route', 'aria-pressed': String(draft.whole === id), onclick: () => { draft.whole = id; keepScroll(); } },
      h('span', { class: 'between b' }, title, recommended && h('span', null, '추천')),
      h('strong', null, duration(r.time)), h('span', null, km(r.distance)),
      faster && h('span', null, faster),
      h('b', null, `통행료 ${won(r.fare)}`),
      r.noTruck && h('span', null, '차 크기 반영 안 됨'));
  };
  // 고른 길의 합계와, 모든 구간을 한 번에 바꾸는 단추
  const modePicks = (id) => (id === 'auto' ? draft.auto : draft.auto.map((p) => (p === 'same' ? p : id)));
  const modeCard = ([id, name]) => {
    const target = modePicks(id);
    // 구간별 추천이 가장 빠른 길과 같으면 추천에만 표시한다.
    const on = target.join() === picks.join() && (id === 'auto' || draft.auto.join() !== picks.join());
    return h('button', { type: 'button', class: 'leg', 'aria-pressed': String(on), onclick: () => { board.mode = id; [...Object.values(board.routes), board.first].forEach((d) => d && setMode(d, id)); pickBest(board); keepScroll(); } }, name);
  };
  const roads = () => [
    !allSame && h('div', { class: 'seg', role: 'group', 'aria-label': '도로 한 번에 고르기' }, [['auto', '구간별 추천'], ['toll', '가장 빠르게']].map(modeCard)),
    h('div', { class: 'between b sum' }, h('span', null, `${duration(route.time)}, ${km(route.distance)}`), h('span', null, draft.guess ? '통행료 모름' : `통행료 ${won(route.fare)}`)),
    draft.guess && h('p', { class: 'note warn' }, `${draft.guess} 순서와 시간은 앱이 어림한 값이에요. TMAP 안내는 그대로 쓸 수 있어요.`),
    allSame && route.fare > 0 && h('p', { class: 'note' }, '통행료가 없는 길은 받지 못했어요.'),
    !allSame && picks.some((p, i) => p === 'free' && route.legs[i].fare > 0) && h('p', { class: 'note' }, '무료로 골라도 통행료가 나오는 구간이 있어요. TMAP이 통행료 없는 길을 주지 않은 구간이에요.'),
  ];
  // 한 구간의 무료, 유료 단추. 그 구간이 끝나는 장소 아래에 놓는다. 길이 하나면 걸리는 시간만 적는다.
  const legBox = (i) => {
    if (!split) return null;
    const [f, t] = [free.legs[i], toll.legs[i]];
    if (picks[i] === 'same') return { side: f.distance > 0 && `${duration(f.time)}${f.fare ? `, ${won(f.fare)}` : ''}` };
    const pick = (id, leg, name) => h('button', { type: 'button', class: 'leg', 'aria-pressed': String(picks[i] === id), 'aria-label': `${i + 1}번째 구간 ${name} ${duration(leg.time)} 통행료 ${won(leg.fare)}`,
      onclick: () => { picks[i] = id; board.mode = 'own'; keepScroll(); } }, h('span', null, `${name} ${duration(leg.time)}`), leg.fare > 0 && h('span', null, won(leg.fare)));
    return { below: h('div', { class: 'seg' }, pick('free', f, f.fare > 0 ? '무료 우선' : '무료'), pick('toll', t, t.fare > 0 ? '유료' : '빠른 길')) };
  };
  const sortCard = (id) => {
    const shown = board.routes[id] && pickedRoute(board.routes[id]);
    return h('button', { type: 'button', class: 'pick sort', 'aria-pressed': String(board.sort === id), onclick: () => pickSort(id) }, SORTS[id],
      h('span', null, shown ? duration(shown.time) : board.busy === id ? '찾는 중' : board.failed[id] ? '다시 시도' : board.guess[id] ? `약 ${duration(board.guess[id])}` : '계산 중'));
  };
  // 화면과 큰 지도 양쪽에 나온다.
  const sortBar = () => h('div', { class: 'sorts', role: 'group', 'aria-label': '방문 순서' }, Object.keys(SORTS).filter((id) => id !== 'manual' || board.routes.manual).map(sortCard));
  // 운행을 시작한 뒤에 주문이 늘어 다시 탐색할 때만, 지금 달리는 경로와 끝나는 시각을 견준다.
  const running = state.plan?.day === draft.base.day && state.plan.total > state.plan.stops.length && Boolean(state.plan.practice) === Boolean(draft.practice);
  const change = running ? endChange(rows) : 0;
  const late = rows.filter((r) => r.late);
  const view = [
    head(ahead ? `${dateText(draft.base.day)} 경로` : '경로 비교', 'home', false),
    h('div', { class: 'trip' },
      ahead && [h('b', null, '시간'), h('span', null, `${clock(leaveAt)} 출발`), h('button', { type: 'button', class: 'chip', onclick: askDepart }, '출발 시간 변경')],
      h('span', { class: 'way-line' }, shortName(draft.base.start), h('b', { 'aria-label': '에서' }, ' → '), end ? shortName(end.place) : '마지막 배송 장소'), h('button', { type: 'button', class: 'chip', onclick: changeEnds }, '출발, 도착 변경'),
      LOAD_HEIGHT && [h('b', null, '높이'), h('span', null, `${meters(car.height)} (${car.loaded ? '짐 포함' : '차 높이'})`), h('button', { type: 'button', class: 'chip', onclick: askHeight }, '짐 높이 변경')]),
    box,
    h('div', { class: 'body', style: 'padding-top:14px' },
      LOAD_HEIGHT && (car.loaded ? h('p', { class: 'note warn', style: 'margin-bottom:14px' }, `짐까지 ${meters(car.height)}예요. TMAP 앱의 차량 정보에도 이 높이를 넣어 주세요.`, h('br'), '낮은 굴다리와 지하주차장은 입구의 높이 표지판을 꼭 확인하세요.')
        : h('p', { class: 'note', style: 'margin-bottom:14px' }, `${ahead ? '그날' : '오늘'} 짐이 차보다 높으면 "짐 높이 변경"을 눌러 주세요.`, h('br'), '낮은 굴다리도 조심하세요.')),
      sortBar(),
      split ? roads() : [h('div', { class: 'routes', style: 'margin-top:12px' }, ['free', 'toll'].map(card)),
        allSame ? h('p', { class: 'note' }, `TMAP이 두 가지 모두 같은 길을 알려 줬어요.${free.fare ? ' 통행료가 없는 길은 받지 못했어요.' : ''}`)
          : free?.fare > 0 && h('p', { class: 'note' }, `무료도로를 먼저 찾았지만 통행료 ${won(free.fare)} 구간이 들어 있어요.`),
        free && toll && h('p', { class: 'note' }, 'TMAP에서 구간별 시간을 받지 못해 전체 경로로 비교했어요.')],
      change !== 0 && h('p', { class: 'note b' }, `경로가 변경되어 ${duration(Math.abs(change) * 60)}이 ${change < 0 ? '줄었어요' : '늘었어요'}.`),
      route.noTruck && h('p', { class: 'note warn' }, 'TMAP이 차 크기를 받지 않아, 이 경로는 높이와 무게 제한을 확인하지 못했어요. 표지판을 꼭 확인하세요.'),
      route.car && h('p', { class: 'note' }, '승용차 기준으로 찾은 구간이 있어요. 높이와 무게 제한 표지판을 꼭 확인하세요.'),
      late.map((r) => h('p', { class: 'note warn' }, `${r.stop.place.name}: ${r.stop.deadline}까지인데 ${r.late}분 늦어요`)),
      h('div', { class: 'stops' }, stopRows(rows, draft.base.day, legBox), end && endpointRow('끝', end.place, end.arrival, legBox(rows.length))),
      draft.practice && h('p', { class: 'sub', style: 'padding:8px 0;border-top:1px solid var(--line)' }, '연습용 어림값이라 실제 시간, 통행료와 달라요.'),
      kms.some((k) => k.failed) && h('div', { class: 'note warn between' }, `거리를 받지 못한 배송이 ${kms.filter((k) => k.failed).length}곳 있어요. ${kms.find((k) => k.failed).failed}`, link('다시 받기', () => { const mine = board; toast('거리를 다시 받고 있어요.'); fillKm(mine); })),
      ahead && h('p', { class: 'note' }, '미리 보는 경로예요. 이동 시간은 그날 교통에 따라 달라질 수 있으니, 출발하기 전에 한 번 더 탐색해 주세요.'),
      !draft.practice && !draft.guess && draft.base.roughOrder && h('p', { class: 'note' }, `도로 시간표를 받지 못해, 순서는 직선거리로 정했어요. 시간과 통행료는 실제 도로 기준이에요. ${draft.base.why}`),
      draft.base.gaps > 0 && h('p', { class: 'note' }, '일부 구간은 도로 시간을 받지 못해 직선거리로 어림했어요. 순서가 조금 달라질 수 있어요.'),
      h('div', { class: 'foot' }, h('div', { class: 'small-big' }, btn('순서 바꾸기', '', () => { moved = draft.sequence.slice(); go('reorder'); }), btn(ahead ? '이 경로로 저장' : '이 경로로 확정', 'main', confirm)))),
  ];
  return { view, after: () => drawMap(box, [{ ...draft.base.start, kind: 'me', label: '출' }, ...pinsOf(rows, draft.base.day), ...finishPin(end)], route.line, sortBar) };
};
// 픽업에서 잰 도로 거리. 못 받았으면 어림값 대신 못 받았다고 적는다.
const kmTag = (stop) => {
  const d = pickupDistance(stop);
  return d && (d.failed ? [' ', h('b', { class: 'warn' }, '거리 못 받음')] : d.m != null ? ` ${km(d.m)}` : location.hash === '#compare' && ' 거리 확인 중');
};
// 들르는 순서로 그 주문의 몇 번째 배송인지 센다. 이미 끝낸 배송은 앞에 있던 것으로 친다. of: 그 주문의 배송 수
const turnIn = (rows, day) => {
  const all = stopsOf(day).filter((s) => s.kind === 'D');
  return (stop) => {
    const mine = all.filter((s) => s.orderId === stop.orderId);
    const done = mine.filter((s) => s.doneAt).length;
    return { of: mine.length, turn: done + rows.filter((r) => r.stop.kind === 'D' && r.stop.orderId === stop.orderId).findIndex((r) => r.stop.id === stop.id) + 1 };
  };
};
// "픽업 1", "배송 1-2". 배송이 한 곳뿐인 주문은 "배송 1"
const nameTags = (rows, day) => {
  const count = turnIn(rows, day);
  return (stop) => {
    const { of, turn } = count(stop);
    return h('b', { class: stop.kind }, `${KIND[stop.kind]} ${stop.order.no}${stop.kind === 'D' && of > 1 ? `-${turn}` : ''}`);
  };
};
// 확정한 뒤에는 그 구간에서 고른 길을 적는다.
const wayName = (way) => (way.road !== 'toll' ? '무료' : way.fare === 0 ? '빠른 길' : '유료');
const guideName = (way) => (way.road === 'toll' ? '최소시간' : '무료도로'); // TMAP 앱의 경로 이름
const openTmap = (place, way) => tmapLink(place, navigator.userAgent, { road: way?.road, key: getKey() });
const wayText = (way) => (!way || way.road === 'same' ? '' : `${wayName(way)}${way.fare ? ` ${won(way.fare)}` : ''}`);
// 한 줄로 줄인 이름. 누르면 다 보인다.
const nameOf = (name) => h('b', { class: 'name', onclick: unfold }, name);
const placeRow = ({ no, look, name, info, time, late, side, below }) => h('div', { class: info || side ? 'at' : 'at one' },
  h('span', { class: `no ${look}` }, no),
  // 들를 곳은 "배송 1-2 7.9km"를 위에, 장소를 아래에 적는다. 출발지와 도착지는 장소만 있어서 위에 적는다.
  info ? [h('div', { class: 'between' }, h('span', { class: 'sub' }, info), h('b', { class: late ? 'warn' : null }, clock(time))),
    h('div', { class: 'between' }, nameOf(name), h('span', { class: 'sub' }, side || ''))]
    : [h('div', { class: 'between' }, nameOf(name), h('b', null, clock(time))), side && h('div', { class: 'between sub' }, h('span'), h('span', null, side))], below);
// leg(i): i번 구간의 { side: 오른쪽에 적을 것, below: 아래에 놓을 것 }. 없으면 확정한 경로에서 고른 길을 적는다.
// 완료한 곳을 끝낸 순서대로. 남은 배송의 번호는 그 뒤로 이어진다.
const finishedStops = (day) => {
  const turns = {};
  const list = stopsOf(day).filter((s) => s.doneAt).sort((a, b) => a.doneAt - b.doneAt);
  const no = numbers(list);
  return list.map((stop, i) => {
    const drops = stopsOf(day).filter((s) => s.kind === 'D' && s.orderId === stop.orderId).length;
    const turn = stop.kind === 'D' ? (turns[stop.orderId] = (turns[stop.orderId] ?? 0) + 1) : 0;
    return { stop, no: no[i], tag: `${KIND[stop.kind]} ${stop.order.no}${turn && drops > 1 ? `-${turn}` : ''}` };
  });
};
const doneDrops = (day) => stopsOf(day).filter((s) => s.kind === 'D' && s.doneAt).length;
const doneRows = (day) => finishedStops(day).map(({ stop, no, tag }) => placeRow({ no, look: 'off', name: stop.place.name, info: h('b', { class: stop.kind }, tag), time: new Date(stop.doneAt), side: h('b', { class: 'done' }, '✓ 완료') }));
const stopRows = (rows, day, leg) => {
  const no = numbers(rows.map((r) => r.stop), doneDrops(day));
  const tag = nameTags(rows, day);
  return rows.map((r, i) => placeRow({ no: no[i], look: r.stop.kind, name: r.stop.place.name, info: [tag(r.stop), kmTag(r.stop)].flat(), time: r.arrival, late: r.late, ...(leg ? leg(i) : { side: wayText(r.way) }) }));
};
// 화면이 좁으니 차고지는 이름만, 연습용 출발지는 '현재 위치'로 줄인다.
const shortName = (place) => (isGarage(place) ? '차고지' : place.name === PRACTICE_START.name ? '현재 위치' : place.name);
const endpointRow = (no, place, time, extra) => placeRow({ no, look: 'me', name: shortName(place), time, ...extra });
const finishRow = (f) => f && endpointRow('끝', f.place, f.arrival, { side: wayText(f.way) });
const finishPin = (f) => (f ? [{ ...f.place, kind: 'end', label: '끝' }] : []);

// 출발지와 도착지 바꾸기. 바꾸면 처음부터 다시 탐색한다.
function again() {
  draft = null;
  closeSheet();
  go('compare');
}
// 출발과 도착을 한 창에서 함께 고른다. "다른 곳"은 장소 찾기에 다녀온 뒤 이 창으로 돌아온다.
let choosing = null; // { day, start, end, back, yes, done, away }
const isHere = (place) => place === HERE || ['현재 위치', PRACTICE_START.name].includes(place?.name);
const startName = (place) => (!place ? '정해 주세요' : isHere(place) ? '현재 위치' : shortName(place));
const endName = (end) => (end === 'garage' ? '차고지' : end === 'none' ? '마지막 배송' : shortName(end));
function chooseEnds(options) {
  choosing = { ...options, away: false };
  const c = choosing;
  const { garage } = state;
  const chip = (text, on, onclick) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(Boolean(on)), onclick }, text);
  const put = (change) => chooseEnds({ ...c, ...change });
  const find = (title, note, set) => {
    c.away = true;
    target = { title, back: c.back, note, set };
    go('search');
  };
  const other = { start: c.start && !isHere(c.start) && !isGarage(c.start), end: typeof c.end !== 'string' };
  const row = (name, chips, place) => [h('b', { class: 'ends-name' }, name), h('div', { class: 'chips even', role: 'group', 'aria-label': name }, chips), place && h('div', { class: 'ends-place' }, h('b', { class: 'cut' }, place.name), place.addr && h('div', { class: 'cut sub' }, place.addr))];
  openSheet(h('h2', null, '출발과 도착'),
    row('출발', [chip('현재 위치', isHere(c.start), () => put({ start: HERE })),
      garage && chip('차고지', isGarage(c.start), () => put({ start: garage })),
      chip('다른 곳', other.start, () => find('출발할 곳 찾기', '이번 경로의 출발지로만 써요.', (place) => { c.start = place; }))], other.start && c.start),
    row('도착', [garage ? chip('차고지', c.end === 'garage', () => put({ end: 'garage' }))
      : chip('차고지 등록', false, () => find('차고지 찾기', '차고지로 저장하고 도착지로 써요.', (place) => { state.garage = place; c.end = 'garage'; persist(); })),
    chip('마지막 배송', c.end === 'none', () => put({ end: 'none' })),
    chip('다른 곳', other.end, () => find('도착할 곳 찾기', '이번 경로의 도착지로만 써요.', (place) => { c.end = place; }))], other.end && c.end),
    btn(c.yes, 'main', () => { ends = { day: c.day, start: c.start, end: c.end }; closeSheet(); c.done(); }), btn('취소', '', closeSheet));
}
function changeEnds() {
  chooseEnds({ day: draft.base.day, start: starting, end: ending, back: 'compare', yes: '다시 탐색', done: () => { useEnds(ends); again(); } });
}
function askDepart() {
  const input = h('input', { type: 'time', class: 'field', id: 'depart', value: trip.time });
  openSheet(h('h2', null, `${dateText(trip.day)} 몇 시에 출발하나요?`), h('label', { class: 'name', for: 'depart' }, '출발 시간'), input,
    btn('확인', 'main', () => { if (!input.value || input.value === trip.time) return closeSheet(); trip.time = input.value; again(); }), btn('취소', '', closeSheet));
}
function confirm() {
  const { ahead, day } = draft.base;
  confirmPlan(draft);
  draft = null;
  ends = null;
  persist();
  if (ahead) {
    picked = day;
    toast(`${dateText(day)} 경로를 저장했어요.`);
    return go('planned', true);
  }
  go('drive', true);
}

// ---- 미리 짜 둔 경로 ----
views.planned = () => {
  const day = picked ?? workDay();
  const plan = state.plans[day];
  if (!plan) return views.home();
  const isToday = day === workDay();
  const rows = remaining(plan);
  const added = pendingOf(day).filter((s) => !plan.stops.includes(s.id)).length;
  const box = mapBox(200, 500);
  return { view: [head(`${isToday ? '오늘' : dateText(day)} 계획`, 'home'), box, h('div', { class: 'body', style: 'padding-top:14px' },
    h('div', { class: 'between b' }, h('span', null, `${duration(plan.sum.time)}, ${km(plan.sum.distance)}`), h('span', null, `통행료 ${won(plan.sum.fare)}${plan.practice ? ' (연습용)' : ''}`)),
    (plan.stale || added > 0) && h('p', { class: 'note warn' }, added ? `이 경로에 없는 곳이 ${added}곳 있어요. 다시 탐색해 주세요.` : '주문이 바뀌었어요. 다시 탐색해 주세요.'),
    h('div', { class: 'stops', style: 'margin-top:12px' }, endpointRow('출', plan.start, new Date(plan.anchor)), stopRows(rows, day), finishRow(finish(plan))),
    h('p', { class: 'note' }, isToday ? '계획할 때 받은 시간이에요. "경로 다시 탐색"을 누르면 지금 교통으로 다시 계산해요.' : '그날 이 화면에서 바로 출발하거나, 지금 교통으로 다시 탐색할 수 있어요.'),
    h('div', { class: 'foot' }, isToday && btn('이 경로로 출발', 'go', () => { startPlanned(day); persist(); go('drive', true); }, { disabled: !rows.length }),
      btn('경로 다시 탐색', isToday ? '' : 'main', () => startSearch(day))))],
  after: () => drawMap(box, [{ ...plan.start, kind: 'me', label: '출' }, ...pinsOf(rows, day), ...finishPin(finish(plan))], plan.line) };
};

// ---- 순서 바꾸기 ----
let moved = null;
views.reorder = () => {
  if (!draft || !moved) return views.home();
  const at = (i) => draft.base.stops[i];
  const swapped = (i) => { const next = moved.slice(); [next[i], next[i + 1]] = [next[i + 1], next[i]]; return next; };
  const can = (i) => i >= 0 && i < moved.length - 1 && pickupsFirst(swapped(i).map(at));
  const move = (i, name, dir) => h('button', { type: 'button', 'aria-label': `${name} ${dir === 'up' ? '위로' : '아래로'}`, disabled: !can(i), onclick: () => { moved = swapped(i); keepScroll(); } }, icon(dir));
  const no = numbers(moved.map(at), doneDrops(draft.base.day));
  const tag = nameTags(moved.map((i) => ({ stop: at(i) })), draft.base.day);
  return { view: [head('순서 바꾸기', 'compare'), h('div', { class: 'body' },
    h('p', { class: 'sub', style: 'padding-bottom:12px' }, '픽업보다 배송이 앞서는 순서로는 옮길 수 없어요.'),
    moved.map((id, i) => h('div', { class: 'item', style: 'min-height:66px' }, h('span', { class: 'no' }, no[i]),
      h('div', { class: 'grow' }, h('div', { style: 'font-size:15px' }, tag(at(id))), h('div', { class: 'b cut' }, at(id).place.name)),
      h('div', { class: 'moves' }, move(i - 1, at(id).place.name, 'up'), move(i, at(id).place.name, 'down')))),
    h('div', { class: 'foot' }, h('div', { class: 'small-big' }, btn('추천 순서로', '', () => { moved = draft.base.orders.best.slice(); render(); }),
      btn('다시 계산', 'main', () => {
        const mine = board;
        const sequence = moved;
        run++;
        app.replaceChildren(head('경로 비교', 'home'), waiting('바꾼 순서로 계산하고 있어요'));
        work(async () => {
          mine.routes.manual = await compareRoutes(mine.base, sequence);
          mine.sort = 'manual';
          return mine;
        });
      }))))] };
};

// ---- 4 운행 중 ----
views.drive = () => {
  const { plan } = state;
  if (!plan) return views.home();
  const rows = remaining();
  if (!rows.length) return finished(plan);
  const [now, next] = rows;
  const { stop } = now;
  const way = now.way ?? (plan.option === 'free' ? { road: 'free', fare: null } : null); // option: 예전에 확정한 경로
  const done = stopsOf(plan.day).filter((s) => s.doneAt && !s.loaded && !plan.stops.includes(s.id)).length;
  const total = done + rows.length;
  const all = stopsOf(plan.day);
  // 지도의 번호를 장소 이름 옆에도 똑같이 붙인다.
  const label = numbers(rows.map((r) => r.stop), doneDrops(plan.day));
  const no = (stop, i) => h('span', { class: `no ${stop.kind}` }, label[i]);
  const added = pendingOf(plan.day).filter((s) => !plan.stops.includes(s.id)).length;
  const donePins = finishedStops(plan.day).map(({ stop, no }) => ({ ...stop.place, kind: stop.kind, off: true, label: no }));
  const sameAddr = stop.place.name.startsWith(stop.place.addr); // 이름이 곧 주소면 아래에 또 적지 않는다
  // 이름이 두 줄이거나 안내 칸이 더 있으면 그만큼 지도를 줄여, 그다음 장소까지 한 화면에 보이게 한다.
  const box = mapBox(220, 487 + (stop.place.name.length > 32 ? 62 : stop.place.name.length > 13 ? 32 : 0) - (sameAddr ? 26 : 0) + (wayText(way) ? (getKey() ? 16 : 66) : 0) + (plan.undo ? 60 : 0) + (plan.stale || added > 0 ? 82 : 0));
  const file = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: (e) => addPhoto(stop.id, e.target.files[0]) });
  const view = [
    h('header', { class: 'head', style: 'padding-left:8px' }, h('button', { type: 'button', class: 'icon', 'aria-label': '오늘 화면으로', onclick: () => go('home') }, icon('back')),
      h('h1', null, '운행 중 ', h('span', { style: 'font-weight:500' }, `${done} / ${total} 완료`)), clockBox()),
    box,
    h('div', { class: 'body', style: 'padding-top:14px' },
      h('div', { class: 'between b', style: 'font-size:17px' }, h('span', { class: stop.kind }, `다음 ${KIND[stop.kind]}`), h('span', { style: 'flex:none' }, `${clock(now.arrival)} 도착`)),
      h('div', { class: 'dest' }, h('div', { class: 'numbered' }, no(stop, 0), h('div', { class: 'place', onclick: unfold }, stop.place.name)), !sameAddr && h('div', { class: 'sub' }, stop.place.addr)),
      now.late > 0 && h('p', { class: 'note warn' }, `${stop.deadline}까지인데 ${now.late}분 늦어요`),
      vehicleSpec(plan.day).loaded && h('p', { class: 'note warn' }, `높이 주의: 짐까지 ${meters(vehicleSpec(plan.day).height)}`),
      stop.memo && h('p', { class: 'note' }, `메모: ${stop.memo}`),
      (plan.stale || added > 0) && h('div', { class: 'note between b' }, added ? `순서에 없는 곳 ${added}곳` : '주문이 바뀌었어요', added ? link('순서에 넣기', openSwap) : link('경로 다시 탐색', () => startSearch())),
      next && h('div', { class: 'item' }, no(next.stop, 1), h('span', { class: 'grow' }, h('small', null, '그다음 ', h('b', { class: next.stop.kind }, KIND[next.stop.kind]), wayText(next.way) && `, ${wayText(next.way)}`), h('span', { class: 'cut', onclick: unfold }, next.stop.place.name)), h('span', { class: `time${next.late ? ' warn' : ''}` }, clock(next.arrival))),
      plan.undo && h('div', { style: 'text-align:right' }, link('방금 완료 취소', undo)),
      h('div', { class: 'foot' },
        // 키가 없으면 고른 길을 TMAP에 넘기지 못하니 직접 고르라고 알려 준다.
        wayText(way) && !getKey() && h('p', { class: 'way' }, `TMAP에서 "${guideName(way)}" 경로를 고르세요.`),
        h('a', { class: 'btn go big', href: openTmap(stop.place, way) }, 'TMAP으로 안내', wayText(way) && h('small', null, `이번 구간: ${wayText(way)}`)),
        h('div', { class: 'small-big' }, file, btn([icon('camera'), stop.photos.length ? `사진 ${stop.photos.length}장` : '사진 (선택)'], 'big', () => { shooting = true; file.click(); }, { style: 'font-size:16px;padding:8px 4px;gap:6px' }),
          btn(`${KIND[stop.kind]} 완료`, 'main big', complete)),
        h('div', { class: 'two' }, btn([icon('plus'), '주문 추가'], '', () => { newOrder(); addedOnRoad = true; }), btn('전체 순서', '', () => go('list'))))),
  ];
  return { view, after: () => drawMap(box, [plan.start?.lat && { ...plan.start, kind: 'me', label: '출' }, ...donePins, ...pinsOf(rows, plan.day), ...finishPin(finish())].filter(Boolean), plan.line) };
};
const stopIn = (id) => state.orders.flatMap((o) => o.stops).find((s) => s.id === id);
// 잘못 누를 수 있어 어느 곳인지 보여 주고 한 번 더 묻는다. 완료하면 바로 TMAP이 열리기 때문이다.
async function complete() {
  const { plan } = state;
  const [current, next] = remaining();
  const name = `${KIND[current.stop.kind]} 완료`;
  if (!await ask(`${name}할까요?`, current.stop.place.name, name)) return;
  if (state.plan !== plan || remaining()[0]?.stop.id !== current.stop.id) return;
  const index = plan.stops.indexOf(current.stop.id);
  const legs = plan.legs.slice(index + 1);
  plan.undo = { id: current.stop.id, stops: plan.stops, legs: plan.legs, roads: plan.roads, anchor: plan.anchor };
  plan.stops = plan.stops.slice(index + 1);
  plan.legs = legs;
  plan.roads = plan.roads?.slice(index + 1);
  plan.anchor = Date.now();
  stopIn(current.stop.id).doneAt = Date.now();
  persist();
  render();
  if (!next || !state.autoOpen || plan.practice) return;
  const open = () => { location.href = openTmap(next.stop.place, next.way); };
  if (getKey() || !wayText(next.way)) return open();
  // TMAP이 바로 열리면 어느 길을 골랐는지 볼 틈이 없어 잠깐 보여 준 뒤에 연다.
  const mine = run;
  toast(`다음 구간: ${wayText(next.way)}. TMAP에서 "${guideName(next.way)}" 고르기`);
  setTimeout(() => { if (mine === run) open(); }, 1500);
}
function undo() {
  const { plan } = state;
  const { id, ...before } = plan.undo;
  const stop = stopIn(id);
  if (stop) stop.doneAt = null;
  Object.assign(plan, before, { undo: null });
  persist();
  render();
}
function finished(plan) {
  const rest = pendingOf(plan.day).length;
  return { view: [head('운행 완료', 'home'), h('div', { class: 'body' },
    h('div', { class: 'wait' }, h('h1', null, rest ? '이 경로를 모두 마쳤어요' : '오늘 운행을 모두 마쳤어요'), h('p', { class: 'sub' }, rest ? `경로에 없는 곳이 ${rest}곳 남아 있어요.` : '수고하셨어요. 기록은 달력에서 볼 수 있어요.')),
    plan.undo && h('div', { style: 'text-align:center' }, link('방금 완료 취소', undo)),
    h('div', { class: 'foot' }, plan.end && h('a', { class: 'btn go', href: openTmap(plan.end, finish()?.way) }, isGarage(plan.end) ? '차고지로 TMAP 안내' : '도착지로 TMAP 안내'),
      btn('운행 마치기', 'main', () => { state.plan = null; persist(); go('home'); })))] };
}
views.list = () => {
  if (!state.plan) return views.home();
  const rows = remaining();
  const added = addedStops();
  return { view: [head('전체 순서', 'drive'), h('div', { class: 'body' }, h('div', { class: 'stops' }, doneRows(state.plan.day), stopRows(rows, state.plan.day), finishRow(finish())),
    added.length > 0 && h('p', { class: 'note b' }, `아직 순서에 없는 곳이 ${added.length}곳 있어요. "순서 바꾸기"를 눌러 넣으세요.`),
    h('div', { class: 'foot' }, rows.length + added.length > 1 && btn('순서 바꾸기', 'main', openSwap), btn('지금 위치에서 다시 탐색', '', () => { if (ends) ends.start = HERE; startSearch(); })))] };
};
// 운행 중에 남은 곳의 순서를 손으로 바꾼다. 완료한 곳은 움직이지 않는다.
let swapped = null;
// 운행을 시작한 뒤에 등록해서 아직 순서에 없는 곳
const addedStops = () => pendingOf(state.plan.day).filter((s) => !state.plan.stops.includes(s.id));
// 새로 넣은 곳은 맨 뒤에 붙여 보여 주고, 원하는 자리로 올리게 한다. 바꿔 둔 순서는 그대로 남는다.
function openSwap() {
  swapped = [...remaining().map((r) => r.stop), ...addedStops()].map((s) => s.id);
  go('swap');
}
views.swap = () => {
  const { plan } = state;
  if (!plan || !swapped) return views.home();
  const rows = remaining();
  const added = addedStops();
  const all = [...rows.map((r) => r.stop), ...added];
  const stops = swapped.map((id) => all.find((s) => s.id === id));
  if (stops.length !== all.length || stops.includes(undefined)) return views.list(); // 그 사이 완료하거나 바뀐 곳이 있다
  const turned = (i) => { const next = stops.slice(); [next[i], next[i + 1]] = [next[i + 1], next[i]]; return next; };
  const can = (i) => i >= 0 && i < stops.length - 1 && pickupsFirst(turned(i));
  const move = (i, name, dir) => h('button', { type: 'button', 'aria-label': `${name} ${dir === 'up' ? '위로' : '아래로'}`, disabled: !can(i), onclick: () => { swapped = turned(i).map((s) => s.id); keepScroll(); } }, icon(dir));
  const no = numbers(stops, doneDrops(plan.day));
  const same = !added.length && stops.every((s, i) => s.id === all[i].id);
  const apply = () => {
    const ids = swapped;
    const mine = ++run;
    app.replaceChildren(head('순서 바꾸기', 'list'), waiting('바꾼 순서로 길을 찾고 있어요'));
    reordered(ids).then((result) => {
      if (mine !== run || state.plan !== plan) return;
      confirmPlan(result);
      swapped = null;
      persist();
      go('drive', true);
      toast('순서를 바꿨어요.');
    }, (error) => {
      if (mine !== run) return;
      render();
      toast(error.message);
    });
  };
  return { view: [head('순서 바꾸기', 'list'), h('div', { class: 'body' },
    h('p', { class: 'sub', style: 'padding-bottom:12px' }, added.length ? '새로 넣은 곳은 맨 아래에 있어요. 화살표로 자리를 정하세요.' : '화살표를 눌러 먼저 갈 곳을 위로 올리세요.'),
    stops.map((s, i) => h('div', { class: 'item', style: 'min-height:66px' }, h('span', { class: `no ${s.kind}` }, no[i]),
      h('div', { class: 'grow' }, h('div', { style: 'font-size:15px' }, i === 0 ? h('b', { class: s.kind }, `다음 ${KIND[s.kind]}`) : h('span', { class: 'sub' }, KIND[s.kind]), added.includes(s) && h('b', { class: 'done' }, ' 새로 넣은 곳')), h('div', { class: 'b cut', onclick: unfold }, s.place.name)),
      h('div', { class: 'moves' }, move(i - 1, s.place.name, 'up'), move(i, s.place.name, 'down')))),
    h('div', { class: 'foot' }, h('div', { class: 'small-big' }, btn('취소', '', () => go('list')), btn('이 순서로 가기', 'main', apply, { disabled: same }))))] };
};
let shooting = false; // 카메라를 열어 둔 동안
async function addPhoto(id, file) {
  shooting = false;
  if (!file) return;
  try {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
    const canvas = h('canvas', { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const photo = newId();
    await putPhoto(photo, canvas.toDataURL('image/jpeg', 0.8));
    stopIn(id).photos.push(photo);
    persist();
    toast('사진을 저장했어요.');
    render();
  } catch {
    toast('사진을 저장하지 못했어요.');
  }
}

// ---- 5 달력 ----
let month = null;
let chosen = null;
views.calendar = () => {
  const today = new Date();
  month ??= new Date(today.getFullYear(), today.getMonth(), 1);
  chosen ??= dayKey();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const shift = (by) => { month = new Date(month.getFullYear(), month.getMonth() + by, 1); chosen = dayKey(month); render(); };
  const orders = ordersOn(chosen);
  const date = new Date(`${chosen}T00:00`);
  const complete = orders.filter((o) => o.stops.every((s) => s.doneAt)).length;
  const photoBox = (ids) => h('div', { class: 'photos' }, ids.map((id) => {
    const img = h('img', { alt: '완료 사진' });
    getPhoto(id).then((data) => { if (data) img.src = data; }).catch(() => {});
    return h('button', { type: 'button', 'aria-label': '사진 크게 보기', onclick: () => openSheet(h('img', { src: img.src, alt: '완료 사진' }), btn('닫기', '', closeSheet)) }, img);
  }));
  return { view: [
    head('달력', 'home'),
    h('div', { class: 'between', style: 'padding:0 12px' }, h('button', { type: 'button', class: 'icon', 'aria-label': '이전 달', onclick: () => shift(-1) }, icon('left')),
      h('h2', null, `${month.getFullYear()}년 ${month.getMonth() + 1}월`), h('button', { type: 'button', class: 'icon', 'aria-label': '다음 달', onclick: () => shift(1) }, icon('right'))),
    h('div', { class: 'month' }, [...WEEK].map((d) => h('span', null, d)), Array.from({ length: month.getDay() }, () => h('i')),
      Array.from({ length: days }, (_, i) => {
        const key = dayKey(new Date(month.getFullYear(), month.getMonth(), i + 1));
        const count = ordersOn(key).length;
        return h('button', { type: 'button', class: `${key === dayKey() ? 'today' : ''}${key === chosen ? ' on' : ''}`, 'aria-label': `${month.getMonth() + 1}월 ${i + 1}일${count ? `, 주문 ${count}건` : ''}`, onclick: () => { chosen = key; keepScroll(); } }, String(i + 1), h('small', null, count ? `${count}건` : ''));
      })),
    h('div', { class: 'body', style: 'padding:20px 20px 32px' },
      h('div', { class: 'between', style: 'padding-bottom:10px' }, h('h2', null, `${date.getDate()}일 ${WEEK[date.getDay()]}요일`), h('span', { class: 'sub' }, orders.length ? `${orders.length}건 중 ${complete}건 완료` : '주문 없음')),
      chosen >= workDay() && h('div', { class: 'stack', style: 'padding-bottom:10px' }, btn([icon('plus'), `${dateText(chosen)} 주문 등록`], '', () => { picked = chosen === workDay() ? null : chosen; newOrder(chosen); }),
        pendingOf(chosen).length > 0 && btn(`${dateText(chosen)} 경로 계획`, 'main', () => { picked = chosen === workDay() ? null : chosen; go('home'); })),
      orders.map((o) => h('div', { class: 'item', style: 'display:grid;gap:6px;padding:12px 0' }, h('b', null, `주문 ${o.no}`),
        o.stops.map((s) => h('div', null, h('div', { class: 'row' }, kind(s.kind), h('span', { class: 'grow cut' }, s.place.name), h('span', { class: 'sub', style: 'flex:none' }, s.doneAt ? clock(new Date(s.doneAt)) : '남음')), s.memo && h('div', { class: 'sub', style: 'padding:2px 0 4px 42px' }, `메모: ${s.memo}`), s.photos.length > 0 && photoBox(s.photos)))))),
  ] };
};

// ---- 내 차, 통행료, 키, 설정 ----
const picks = (labels, current, set) => h('div', { class: 'picks', role: 'group' }, labels.map(([label, value]) => h('button', { type: 'button', class: 'pick', 'aria-pressed': String(value === current), onclick: () => { set(value); persist(); keepScroll(); } }, label)));
const section = (title, sub, ...content) => h('section', { class: 'section' }, h('h2', null, title), sub && h('p', { class: 'sub' }, sub), content);
const meters = (cm) => `${(cm / 100).toFixed(2).replace(/0$/, '')}m`;

views.car = () => {
  const v = state.vehicle;
  const model = MODELS.find((m) => m.id === v.model) ?? MODELS[0];
  const spec = vehicleSpec();
  const choose = (e) => { v.model = e.target.value; persist(); keepScroll(); };
  return { view: [head('내 차 등록', state.setup ? 'settings' : null), h('div', { class: 'body' },
    section('모델', null, h('select', { class: 'field', 'aria-label': '모델', onchange: choose },
      MODELS.map((m) => h('option', { value: m.id, selected: m === model }, `봉고3 ${m.drive} ${m.cab}`)))),
    section('차 크기', '모델을 고르면 자동으로 들어가요.', h('div', { class: 'panel picks' }, [['높이', spec.height], ['길이', spec.length], ['폭', spec.width]].map(([k, cm]) => h('div', null, h('div', { class: 'sub' }, k), h('b', { style: 'font-size:19px' }, meters(cm)))))),
    section('유료도로 추천 기준', null, picks([['5분', 5], ['10분', 10], ['20분', 20], ['30분', 30]], state.toll.limit, (value) => { state.toll.limit = value; }),
      h('p', { class: 'sub', style: 'padding-top:8px' }, `구간마다 유료도로가 ${state.toll.limit}분 이상 빠르면 유료도로를, 아니면 무료도로를 골라 둬요.`)),
    h('p', { class: 'note' }, 'TMAP 앱의 차량 정보에도 화물차와 높이를 넣어 주세요.'),
    h('div', { class: 'foot' }, btn(state.setup ? '저장' : '다음', 'main', () => go(state.setup ? 'settings' : 'key'))))] };
};
const cmField = (id, label, value) => [h('label', { class: 'name', for: id }, label), h('input', { class: 'field', id, type: 'number', inputmode: 'decimal', min: 1, value: value ?? '' })];
function askHeight() {
  const { day, ahead } = draft.base;
  const now = vehicleSpec(day);
  openSheet(h('h2', null, '짐을 포함한 높이'), h('p', { class: 'sub' }, `${ahead ? `${dateText(day)} 하루만` : '오늘 하루만'} 쓰고, 바꾸면 경로를 다시 찾아요. 짐이 차보다 낮으면 비워 두세요.`), cmField('load-height', '땅에서 짐 맨 위까지 (cm)', now.loaded ? now.height : null),
    btn('확인', 'main', () => {
      const typed = Number(document.getElementById('load-height').value);
      const cm = typed < 10 ? typed * 100 : typed; // 2.5처럼 미터로 넣은 값도 받는다
      if (cm && (cm < 100 || cm > 450)) return toast('100에서 450 사이의 cm로 넣어 주세요.');
      const { loads } = state.vehicle;
      for (const old of Object.keys(loads)) if (old < workDay()) delete loads[old];
      if (cm) loads[day] = cm;
      else delete loads[day];
      persist();
      closeSheet();
      if (vehicleSpec(day).height !== now.height) again();
    }), btn('취소', '', closeSheet));
}


let settingUp = false; // 차고지를 정한 뒤 오늘 화면으로 갈지
function findGarage() {
  target = { title: '차고지 찾기', back: 'garage', text: state.garageText, note: '끝나고 돌아갈 곳으로 저장해요.', set: (place) => { state.garage = place; state.garageText = ''; draft = null; persist(); } };
  go('search');
}
// 링크로 받은 차고지 주소를 찾아 바로 등록한다. 주소로 못 찾으면 직접 고르게 둔다.
async function registerGarage(id) {
  const text = state.garageText;
  let place = null;
  try {
    place = (await searchPlaces(getKey(), text))[0];
  } catch (error) {
    if (id === run) toast(error.message);
    return;
  }
  if (id !== run || state.garageText !== text) return;
  const end = (t) => t.split(/\s+/).slice(-2).join('');
  if (!place || ![place.name, place.addr].some((t) => end(t) === end(text))) return toast('주소를 바로 찾지 못했어요. 눌러서 골라 주세요.');
  const { name, addr, lat, lon } = place;
  Object.assign(state, { garage: { name, addr, lat, lon }, garageText: '' });
  ending = 'garage';
  draft = null;
  persist();
  render();
  toast('차고지를 등록했어요.');
}
views.garage = () => {
  const { garage } = state;
  const after = state.garageText && getKey() ? () => registerGarage(run) : undefined;
  const done = () => { const to = settingUp ? 'home' : 'settings'; settingUp = false; go(to); };
  return { view: [head('차고지', settingUp ? null : 'settings'), h('div', { class: 'body' },
    section('기본 차고지', '모든 경로의 마지막 도착지로 써요. 설정에서 언제든 바꿀 수 있어요.', garage
      ? h('div', { class: 'stop' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'b', style: 'font-size:18px' }, garage.name), h('div', { class: 'sub' }, garage.addr)), link('변경', findGarage)))
      : h('button', { type: 'button', class: 'slot', onclick: findGarage }, h('span', { class: 'grow' }, state.garageText && getKey() ? `${state.garageText} 찾기` : '차고지를 찾으세요'), icon('search'))),
    garage && h('div', { style: 'text-align:right;padding-top:8px' }, link('차고지 지우기', async () => {
      if (!await ask('차고지를 지울까요?', '도착지로 쓰려면 다시 등록해야 해요.', '지우기')) return;
      state.garage = null;
      ending = 'garage';
      draft = null;
      persist();
      render();
    })),
    h('div', { class: 'foot' }, garage ? btn(settingUp ? '시작하기' : '확인', 'main', done) : btn(settingUp ? '나중에 등록하기' : '설정으로', '', done)))], after };
};

// 무료 요금제의 하루 횟수. 다른 휴대폰에서 같은 키로 쓴 것은 여기서 알 수 없다.
const usedNote = () => {
  const { matrix = 0, multi = 0, single = 0, search: found = 0 } = usedToday();
  return section('오늘 이 휴대폰에서 쓴 횟수', '같은 키를 쓰는 다른 휴대폰의 횟수는 빠져 있어요.', h('p', null, `순서 시간표 ${matrix} / 20`, h('br'), `여러 곳 경로 ${multi} / 100`, h('br'), `구간 길 ${single} / 1,000`, h('br'), `주소 찾기 ${found}`), h('p', { class: 'sub', style: 'padding-top:8px' }, '여러 곳 경로를 다 쓰면 추천순만 구간 길로 이어서 찾아요.'));
};
views.key = () => {
  const input = h('input', { class: 'field', id: 'app-key', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: getKey() });
  const peek = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', onclick: () => {
    const shown = input.type === 'password';
    input.type = shown ? 'text' : 'password';
    peek.textContent = shown ? '키 가리기' : '키 보기';
    peek.setAttribute('aria-pressed', String(shown));
  } }, '키 보기');
  const trouble = h('div', { role: 'alert' });
  const explain = (error) => trouble.replaceChildren(section('TMAP이 키를 거절했어요', `오류 ${[error.status, error.code].filter(Boolean).join(' ')}`,
    h('ol', { class: 'steps' },
      h('li', null, '키 보기를 눌러 앞뒤가 빠지지 않았는지 확인하세요.'),
      h('li', null, 'SK open API의 대시보드, 앱에서 내 앱의 appKey를 복사했는지 확인하세요.'),
      h('li', null, 'TMAP 상품의 API 사용 요금에서 무료 요금제를 사용 신청했는지 확인하세요.'))));
  const finish = () => {
    const first = !state.setup;
    state.setup = true;
    persist();
    draft = null;
    // 처음이거나, 키를 넣었는데 차고지가 없거나 연습용이면 이어서 차고지를 정한다.
    settingUp = first || (Boolean(getKey()) && (!state.garage || state.garage.addr === PRACTICE_ADDR));
    go(settingUp ? 'garage' : 'settings');
  };
  return { view: [head('TMAP 키', state.setup ? 'settings' : 'car'), h('div', { class: 'body' },
    section('TMAP 이용 키', '실제 주소를 찾고 도로로 계산하려면 필요해요. 이 휴대폰에만 저장하고 TMAP에만 보내요.', h('label', { class: 'name', for: 'app-key' }, 'appKey'), input, peek), trouble,
    getKey() && usedNote(),
    h('p', { class: 'note' }, '키는 ', h('a', { href: 'https://openapi.sk.com/', target: '_blank', rel: 'noopener' }, 'SK open API'), '에서 무료로 받을 수 있어요.'),
    h('div', { class: 'foot' }, btn('키 저장', 'main', async () => {
      // 복사할 때 섞인 빈칸, 줄바꿈, 따옴표, 보이지 않는 글자를 뺀다.
      const value = input.value.replace(/[^\x21-\x7e]|["']/g, '');
      input.value = value;
      trouble.replaceChildren();
      if (!value) return toast('키를 넣어 주세요.');
      toast('키를 확인하고 있어요…');
      try {
        await searchPlaces(value, '서울역');
      } catch (error) {
        if (error.status === 401 || error.status === 403) { explain(error); toast('TMAP이 키를 거절했어요.'); return; }
        if (error.status !== 0) return toast(error.message);
        if (!await ask('키를 확인하지 못했어요', error.message, '그래도 저장', '돌아가기')) return;
      }
      setKey(value);
      toast('키를 저장했어요.');
      finish();
    }), !getKey() ? btn('키 없이 연습하기', '', finish) : btn('키 지우기', '', () => { setKey(''); toast('키를 지웠어요.'); finish(); })))] };
};

// TMAP이 고른 길까지 받는지 휴대폰에서 눌러 보는 화면. 맞게 열린 방법을 고르면 그때부터 운행에 쓴다.
views.settings = () => {
  const spec = (({ drive, cab }) => `봉고3 ${drive} ${cab}`)(MODELS.find((m) => m.id === state.vehicle.model) ?? MODELS[0]);
  const line = (title, value, onclick) => h('button', { type: 'button', class: 'item', style: 'min-height:66px', onclick }, h('span', { class: 'grow' }, h('b', null, title), h('small', null, value)), icon('right'));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (e) => restore(e.target.files[0]) });
  return { view: [head('설정', 'home'), h('div', { class: 'body', style: 'padding-bottom:32px' },
    line('내 차', `${spec}, 유료도로는 ${state.toll.limit}분 이상 빠르면 추천`, () => go('car')),
    line('차고지', state.garage?.name ?? '정하지 않음', () => { settingUp = false; go('garage'); }),
    line('TMAP 키', getKey() ? '저장됨' : '없음, 연습 중', () => go('key')),
    canInstall() && line('홈 화면에 추가', '앱처럼 아이콘으로 열기', install),
    window.top === window && line('사용법', '그림으로 보는 설치와 사용 방법', () => { location.href = 'guide.html'; }),
    section('완료하면 TMAP 바로 열기', '완료를 누르면 다음 장소 안내로 넘어가요.', picks([['켜기', true], ['끄기', false]], state.autoOpen, (v) => { state.autoOpen = v; })),
    section('시작 그림', '앱을 켤 때 응원 그림을 3초 보여 줘요. 누르면 바로 넘어가요.', picks([['켜기', true], ['끄기', false]], state.opening, (v) => { state.opening = v; })),
    section('백업', '주문과 사진은 이 휴대폰에만 있어요. 가끔 백업해 두세요. TMAP 키는 넣지 않아요.', h('div', { class: 'two' }, file, btn('백업 저장', '', backup), btn('백업 불러오기', '', () => file.click()))))] };
};
async function backup() {
  try {
    const name = `네비-백업-${dayKey()}.json`;
    const blob = new Blob([await makeBackup()], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('백업 파일을 만들었어요. 다운로드를 확인해 주세요.');
  } catch { toast('백업 파일을 만들지 못했어요.'); }
}
async function restore(file) {
  if (!file || !await ask('백업을 불러올까요?', '지금 이 휴대폰의 주문과 설정이 백업 내용으로 바뀌어요.', '불러오기')) return;
  try {
    await restoreBackup(await file.text());
    draft = null;
    toast('백업을 불러왔어요.');
    go('home');
  } catch (error) {
    toast(error instanceof SyntaxError ? '네비 백업 파일이 아니에요.' : error.message);
  }
}

// ---- 시작 ----
let shown = '';
let shownDay = dayKey();
setInterval(() => {
  const now = new Date();
  if (clock(now) === shown) return;
  shown = clock(now);
  document.querySelectorAll('[data-clock]').forEach((el) => (el.textContent = shown));
  if (dayKey(now) !== shownDay) {
    shownDay = dayKey(now);
    picked = null;
    if ((location.hash.slice(1) || 'home') === 'home') render();
  }
}, 1000);
addEventListener('hashchange', () => { follow(); closeBigMap(); render(); });
// TMAP에서 돌아오면 도착 시간을 지금에 맞춰 다시 보여 준다. 사진을 찍고 돌아올 때는 사진을 받을 때까지 그대로 둔다.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || shooting || document.querySelector('dialog[open]')) return;
  if (['drive', 'list'].includes(here())) keepScroll();
});
// 글꼴은 화면이 뜬 뒤에 받는다. 신호가 약한 곳에서 글꼴을 기다리느라 앱이 늦게 열리지 않게 한다.
if (!document.querySelector('link[href*="fonts.googleapis"]')) document.head.append(h('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;700&display=swap' }));
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
// 잠깐 있었던 시작 사진 기능이 이 휴대폰에 남긴 사진을 지운다.
if (state.splash?.photo) deletePhoto(state.splash.photo).catch(() => {});
if (state.splash && delete state.splash) save();
// 새로 켤 때만 보여 준다. 새로고침하거나 운행 화면으로 바로 돌아올 때는 건너뛴다.
let opened = false;
try {
  opened = Boolean(sessionStorage.getItem('navi.opened'));
  sessionStorage.setItem('navi.opened', '1');
} catch { /* 저장을 막아 둔 브라우저 */ }
editing = loadEditing();
if (state.opening && !opened && here() !== 'drive') showSplash();
showInstall();
render();
follow();
