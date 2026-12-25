// 방문 순서 계산. 0번은 출발지, i+1번이 stops[i]이다.
// stops[i] = { after: [먼저 들러야 하는 장소 번호], deadline: 출발 후 초 | null }
// cost: (n+1)x(n+1) 이동 시간(초). endCost[i]: 마지막이 stops[i]일 때 복귀에 걸리는 시간(선택).
const LATE_WEIGHT = 1000;

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isValidOrder(order, stops) {
  const position = new Map(order.map((s, i) => [s, i]));
  return order.every((s) => stops[s].after.every((p) => position.get(p) < position.get(s)));
}

export function solveRoute({ stops, cost, endCost = null, seed = 1, restarts = 6, iterations = 60000 }) {
  const n = stops.length;
  if (n === 0) return { order: [], cost: 0 };
  const random = makeRandom(seed);
  const hasDeadline = stops.some((s) => s.deadline != null);

  const travel = (order) => {
    let total = 0;
    let previous = 0;
    for (const s of order) {
      total += cost[previous][s + 1];
      previous = s + 1;
    }
    return endCost ? total + endCost[previous - 1] : total;
  };

  const lateSeconds = (order) => {
    let late = 0;
    let clock = 0;
    let previous = 0;
    for (const s of order) {
      clock += cost[previous][s + 1];
      previous = s + 1;
      if (stops[s].deadline != null) late += Math.max(0, clock - stops[s].deadline);
    }
    return late;
  };

  const score = (order) => travel(order) + (hasDeadline ? LATE_WEIGHT * lateSeconds(order) : 0);

  // 갈 수 있는 곳 중 가까운 곳부터 고른 첫 순서. 조건이 서로 어긋나면 null.
  const construct = (noise) => {
    const done = new Set();
    const order = [];
    let previous = 0;
    while (order.length < n) {
      let best = -1;
      let bestCost = Infinity;
      for (let i = 0; i < n; i++) {
        if (done.has(i) || !stops[i].after.every((p) => done.has(p))) continue;
        const c = cost[previous][i + 1] * (1 + noise * random());
        if (c < bestCost) [best, bestCost] = [i, c];
      }
      if (best < 0) return null;
      order.push(best);
      done.add(best);
      previous = best + 1;
    }
    return order;
  };

  let bestOrder = null;
  let bestScore = Infinity;
  for (let r = 0; r < restarts; r++) {
    let current = construct(r === 0 ? 0 : 1);
    if (!current) return null;
    let currentScore = score(current);
    if (currentScore < bestScore) [bestOrder, bestScore] = [current, currentScore];
    const startHeat = (travel(current) / n) * 0.5;
    for (let k = 0; k < iterations && n > 1; k++) {
      const heat = startHeat * Math.pow(0.001, k / iterations) + 1e-9;
      const next = current.slice();
      const i = Math.floor(random() * n);
      const j = Math.floor(random() * n);
      if (random() < 0.6) {
        const block = next.splice(i, 1 + Math.floor(random() * Math.min(3, n - i)));
        next.splice(Math.min(j, next.length), 0, ...block);
      } else {
        const [a, b] = i < j ? [i, j] : [j, i];
        next.splice(a, b - a + 1, ...next.slice(a, b + 1).reverse());
      }
      if (!isValidOrder(next, stops)) continue;
      const nextScore = score(next);
      if (nextScore <= currentScore || random() < Math.exp((currentScore - nextScore) / heat)) {
        [current, currentScore] = [next, nextScore];
        if (currentScore < bestScore) [bestOrder, bestScore] = [current, currentScore];
      }
    }
  }
  return { order: bestOrder, cost: travel(bestOrder) };
}
