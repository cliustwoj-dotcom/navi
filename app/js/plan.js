// 화면과 상관없는 계산: 순서 조건, 도착 시간, 추천 기준, 통행료 팁.

// 남은 장소들의 "먼저 가야 하는 곳" 목록을 만든다.
// - 배송은 같은 주문의 픽업 뒤. 이미 실은 짐은 조건이 없다.
// - 맨 먼저 픽업: 다른 모든 곳보다 먼저 / 맨 먼저 배송: 다른 배송보다 먼저
// - 맨 나중 배송: 다른 모든 곳보다 나중 / 맨 나중 픽업: 다른 픽업보다 나중
export function buildConstraints(list) {
  const after = list.map(() => new Set());
  list.forEach((a, i) => {
    list.forEach((b, j) => {
      if (i === j) return;
      if (a.orderId === b.orderId && a.kind === 'P' && b.kind === 'D') after[j].add(i);
      if (a.pos === 'first' && b.pos !== 'first' && (a.kind === 'P' || b.kind === 'D')) after[j].add(i);
      if (a.pos === 'last' && b.pos !== 'last' && (a.kind === 'D' || b.kind === 'P')) after[i].add(j);
    });
  });
  return after.map((s) => [...s]);
}

// 배송이 픽업보다 앞서지 않는지만 본다(손으로 순서를 바꿀 때).
export function pickupsFirst(list) {
  const waiting = new Set(list.filter((s) => s.kind === 'P').map((s) => s.orderId));
  return list.every((s) => {
    if (s.kind === 'P') waiting.delete(s.orderId);
    return s.kind === 'P' || !waiting.has(s.orderId);
  });
}

// "14:00" 같은 시각을 그 주문의 날짜에 맞춘다. 그날 낮 이후에 등록한 새벽 시각은 다음 날로 본다.
export function dueTime(deadline, day, createdAt) {
  if (!deadline) return null;
  const [h, m] = deadline.split(':').map(Number);
  const [y, mo, d] = day.split('-').map(Number);
  const made = new Date(createdAt);
  const nextDay = h < 6 && made.getHours() >= 12 && +new Date(y, mo - 1, d) === +new Date(made.getFullYear(), made.getMonth(), made.getDate());
  return +new Date(y, mo - 1, d + (nextDay ? 1 : 0), h, m);
}

// legs[i]: i번째 장소까지 가는 시간(초)
export function arrivals(legs, start) {
  let clock = +start;
  return legs.map((s) => new Date((clock += s * 1000)));
}

export const lateMinutes = (due, arrival) => (due != null && +arrival > due ? Math.ceil((+arrival - due) / 60000) : 0);

// 전체 시간에 맞춰 구간 시간을 늘리거나 줄인다.
export function scaleLegs(legs, total) {
  const sum = legs.reduce((a, b) => a + b, 0);
  return sum > 0 ? legs.map((s) => (s * total) / sum) : legs.map(() => total / Math.max(1, legs.length));
}

// 유료도로가 기준(분) 이상 빠르거나, 돈을 더 내지 않고 빠르면 유료도로를 추천한다.
export function chooseRoute(free, toll, limitMinutes) {
  if (!free || !toll) return { pick: free ? 'free' : toll ? 'toll' : null, saved: 0 };
  const saved = Math.round((free.time - toll.time) / 60);
  return { pick: saved > 0 && (saved >= limitMinutes || toll.fare <= free.fare) ? 'toll' : 'free', saved };
}

// 첫 배송을 가장 가까운 곳(near)이나 가장 먼 곳(far)으로 못박은 조건을 만든다. 나머지 순서는 추천순과 똑같이 푼다.
// after는 buildConstraints의 결과, away[i]는 기준 장소에서 i번 장소까지의 거리다.
export function startDelivery(list, after, away, mode) {
  // "맨 나중"처럼 다른 배송을 기다려야 하는 곳은 첫 배송이 될 수 없다.
  const firsts = [...list.keys()].filter((i) => list[i].kind === 'D' && after[i].every((j) => list[j].kind === 'P'));
  if (!firsts.length) return after;
  const sign = mode === 'near' ? 1 : -1;
  const first = firsts.reduce((a, b) => (sign * away[b] < sign * away[a] ? b : a));
  return after.map((before, i) => (list[i].kind === 'D' && i !== first && !before.includes(first) ? [...before, first] : before));
}

// 통행료 팁 한 줄. 할인 조건은 화면의 "통행료 팁"에 자세히 나온다.
export function tollTip(now) {
  if (now.getDay() % 6 === 0) return '출퇴근 할인은 평일에만 있어요';
  const h = now.getHours();
  if ((h >= 5 && h < 7) || (h >= 20 && h < 22)) return '지금은 하이패스 출퇴근 50% 할인 시간이에요';
  if ((h >= 7 && h < 9) || (h >= 18 && h < 20)) return '지금은 하이패스 출퇴근 20% 할인 시간이에요';
  return h >= 9 && h < 18 ? '18시부터 하이패스 출퇴근 할인 시간이에요' : '05시부터 하이패스 출퇴근 할인 시간이에요';
}

export function haversine(a, b) {
  const rad = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(x));
}

// 도로 정보를 못 받을 때 쓰는 어림값: 직선거리의 1.3배를 시속 25km로.
export const ROUGH_DETOUR = 1.3;
export function roughMatrix(points) {
  return points.map((a) => points.map((b) => (a === b ? 0 : (haversine(a, b) * ROUGH_DETOUR) / (25 / 3.6))));
}

// "전남 광양시 광양읍 회암길 21-15" → "광양읍 회암길 21-15". 읍, 면이 없으면 도로명이나 동과 번호만 남긴다.
export function shortAddr(addr) {
  const parts = addr.trim().split(/\s+/);
  const town = parts.findIndex((p, i) => i > 0 && i < parts.length - 1 && /[읍면]$/.test(p));
  return parts.slice(town > 0 ? town : -2).join(' ');
}
// 예전에는 찾을 때 친 글자가 장소 이름으로 저장됐다. 그런 이름을 찾은 주소로 바꾼다. 상호는 그대로 둔다.
export function fixName(place) {
  const found = place?.addr && /\d$/.test(place.addr.trim()) && shortAddr(place.addr);
  if (!found) return place;
  const [, typed, shop] = place.name.match(/^(.*?)( \([^()]*\))?$/);
  const flat = (t) => t.replace(/\s/g, '');
  const street = flat(found.split(' ').slice(-2).join(''));
  const before = flat(typed).slice(0, -street.length);
  return flat(typed).endsWith(street) && (!before || /[시도군구읍면동리주남북원산천울]$/.test(before)) ? { ...place, name: found + (shop ?? '') } : place;
}

// 붙여 넣은 글을 한 줄에 한 곳씩 나눈다. "상차:", "하차1", "2." 같은 앞말은 떼고 픽업과 배송을 가리는 데만 쓴다.
const LABEL = /^(상차지?|픽업지?|출발지?|하차지?|배송지?|도착지?)\s*\d{0,2}(?:\s*[:：.)\]\-]\s*|\s+|$)/;
export function pastedLines(text) {
  const lines = [];
  let label = null; // 앞말만 있는 줄은 다음 줄에 붙인다
  let from = null; // 그 앞말이 있던 줄
  for (const [row, raw] of text.split(/\r?\n/).entries()) {
    let line = raw.replace(/^[\s\-•·*▶■●○[(]+/, '').replace(/^(?:\d{1,2}\s*[.)]|[①-⑳])\s*/, '').trim();
    const found = line.match(LABEL);
    if (found) {
      label = /^[상픽출]/.test(found[1]) ? 'P' : 'D';
      from = row;
      line = line.slice(found[0].length).trim();
    }
    line = line.replace(/(?<![\d-])(?:\+82[-. ]?\d{1,2}|0\d{1,2})[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g, '').replace(/\s+/g, ' ').trim(); // 전화번호
    if (!/[가-힣A-Za-z]/.test(line)) continue;
    lines.push({ text: line, kind: label, row: from ?? row });
    label = from = null;
  }
  return lines;
}
// 주소 뒤에 "3박스, 조심히" 같은 말이 붙은 줄에서 주소만 남긴다. 없으면 null
export function addressIn(text) {
  const found = text.match(/^.*?[가-힣\d](?:로|길|동|리|가)\s*\d+(?:-\d+)?(?:번?길\s*\d+(?:-\d+)?)?/)?.[0];
  return found && found !== text ? found : null;
}
