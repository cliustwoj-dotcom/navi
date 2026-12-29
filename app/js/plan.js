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

// "14:00" 같은 시각을 그 주문의 날짜에 맞춘다. 낮 이후에 등록한 새벽 시각은 다음 날로 본다.
export function dueTime(deadline, day, createdAt) {
  if (!deadline) return null;
  const [h, m] = deadline.split(':').map(Number);
  const [y, mo, d] = day.split('-').map(Number);
  const nextDay = h < 6 && new Date(createdAt).getHours() >= 12;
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

// 기준 장소(차고지)에서 잰 거리로 줄을 세운 순서. away[i]는 기준에서 i번 장소까지의 거리다.
// after는 buildConstraints의 결과이고, 서로 맞물린 조건이 없다고 확인된 뒤에 쓴다.
// - near: 지금 갈 수 있는 곳 가운데 가장 가까운 곳을 차례로 고른다.
// - far: 가장 먼 곳을 고르고, 먼저 들러야 할 픽업이 남았으면 거기부터 간다.
export function sortByDistance(after, away, mode) {
  const left = new Set(away.keys());
  const order = [];
  const waiting = (i) => after[i].filter((j) => left.has(j));
  const farthest = (list) => list.reduce((a, b) => (away[b] > away[a] ? b : a));
  while (left.size) {
    let next;
    if (mode === 'near') {
      next = [...left].filter((i) => !waiting(i).length).reduce((a, b) => (away[b] < away[a] ? b : a));
    } else {
      next = farthest([...left]);
      while (waiting(next).length) next = farthest(waiting(next));
    }
    left.delete(next);
    order.push(next);
  }
  return order;
}

// 통행료 팁 한 줄. 할인 조건은 화면의 "통행료 팁"에 자세히 나온다.
export function tollTip({ pass, business, night }, now) {
  if (!pass) return '하이패스가 있으면 통행료 할인을 받을 수 있어요';
  const h = now.getHours();
  if (night && business) return h >= 21 || h < 6 ? '지금은 심야할인 시간이에요' : '심야할인은 21시부터 06시까지예요';
  if ((h >= 5 && h < 7) || (h >= 20 && h < 22)) return '지금은 출퇴근 50% 할인 시간이에요';
  if ((h >= 7 && h < 9) || (h >= 18 && h < 20)) return '지금은 출퇴근 20% 할인 시간이에요';
  return h >= 9 && h < 18 ? '18시부터 출퇴근 할인 시간이에요' : '05시부터 출퇴근 할인 시간이에요';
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
