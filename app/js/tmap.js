// TMAP 연결. 이용 키는 이 휴대폰에서 TMAP 서버로만 보낸다.
import { haversine, shortAddr } from './plan.js';
import { countUse, usedToday } from './store.js';

const BASE = 'https://apis.openapi.sk.com/tmap';

export class TmapError extends Error {
  constructor(message, status, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// 하루 무료 횟수가 따로 정해진 종류
const KINDS = { matrix: 'matrix', 'routes/routeSequential30': 'multi', routes: 'single' };
const KIND_NAMES = { matrix: '순서 시간표', multi: '여러 곳 경로', single: '구간 길', search: '주소 찾기' };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// 한꺼번에 몰아서 부르면 횟수가 남아 있어도 거절될 수 있어, 조금씩 띄워 부르고 거절되면 두 번까지 쉬었다가 다시 부른다.
const GAP = 120;
let turn = 0;
async function call(key, path, options) {
  const kind = KINDS[path] ?? 'search';
  const again = kind === 'multi' && usedToday().over ? 0 : 2; // 오늘 이미 거절됐으면 기다리지 않는다
  for (let tries = 0; ; tries++) {
    const at = Math.max(Date.now(), turn);
    turn = at + (kind === 'single' ? 200 : GAP);
    if (at > Date.now()) await pause(at - Date.now());
    countUse(kind);
    try {
      return await send(key, path, options);
    } catch (error) {
      if (error.status !== 429) throw error;
      const over = /QUOTA/i.test(error.code);
      if (!over && tries < again) {
        await pause(1100 * (tries + 1));
        continue;
      }
      if (kind === 'multi') countUse(kind, true);
      throw new TmapError(over ? `오늘 쓸 수 있는 TMAP 무료 횟수(${KIND_NAMES[kind]})를 다 썼어요.` : `TMAP이 요청을 받지 않았어요. 오늘 무료 횟수(${KIND_NAMES[kind]})를 다 썼을 수 있어요.`, 429, error.code);
    }
  }
}
async function send(key, path, { query = {}, body } = {}) {
  const url = `${BASE}/${path}?${new URLSearchParams({ version: '1', ...query })}`;
  const headers = { appKey: key, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(url, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  } catch {
    throw new TmapError('TMAP에 연결하지 못했어요. 인터넷을 확인해 주세요.', 0);
  }
  if (response.status === 204) return null;
  if (response.ok) return response.json();
  if ([401, 403, 429].includes(response.status)) {
    // TMAP이 알려 준 오류 이름만 남긴다. 원인을 가리는 데 쓴다.
    let code = '';
    try {
      const { error } = await response.json();
      code = String(error?.code ?? error?.id ?? '').slice(0, 60);
    } catch { /* 이름 없이 거절한 경우 */ }
    throw new TmapError('TMAP 키가 맞지 않거나 이용 신청이 안 된 상태예요. 설정에서 확인해 주세요.', response.status, code);
  }
  throw new TmapError(`TMAP에서 오류가 났어요 (${response.status}).`, response.status);
}

// 같은 주소인지 가릴 때 쓰는 이름표: 도로명이나 동 + 번호. '광주'와 '광주광역시'처럼 앞부분이 달라도 같게 본다.
const tag = (street, no) => (street && no ? `${street}${no}`.replace(/\s|-0$/g, '') : null);
const tail = (text) => { const parts = (text ?? '').trim().split(/\s+/); return tag(parts.at(-2), parts.at(-1)); };

const flat = (text) => text.replace(/\s/g, '');

// 찾은 곳이 친 글과 정말 같은 곳인지. TMAP은 없는 주소를 치면 비슷한 다른 곳을 주기도 해서, 다르면 넣기 전에 물어본다.
// 주소는 도로명(또는 동, 리)과 번호가 똑같고 앞에 적은 시군구, 읍면도 맞아야 한다. 상호는 친 낱말이 모두 들어 있어야 한다.
export const isAddress = (text) => /[가-힣\d](?:로|길|동|리|가)\s*\d/.test(text);
export function sameAs(text, p) {
  const where = flat([p.region, p.addr].filter(Boolean).join(' '));
  if (!isAddress(text) && !/[가-힣](?:로|길)$/.test(text.trim())) {
    const all = flat(p.name) + where;
    return flat(text).includes(flat(p.name)) || text.split(/\s+/).filter(Boolean).every((word) => all.includes(word));
  }
  return p.tags.some((t) => {
    const letters = [...t].map((c) => c.replace(/[^가-힣\w]/g, '\\$&')).join('\\s*');
    const found = text.match(new RegExp(`${letters}(?:-0)?(?!\\s*번?길)(?![\\d-])`));
    if (!found) return false;
    const before = text.slice(0, found.index);
    const stuck = before.match(/[가-힣\d]*$/)[0]; // 띄어 쓰지 않고 붙여 친 앞부분. "옥곡면신금로12"의 "옥곡면"
    if (stuck && !where.includes(stuck)) return false;
    return before.slice(0, before.length - stuck.length).split(/[\s,]+/).every((word) => {
      if (!/[가-힣][시군구읍면]$/.test(word) || /^(특별|광역|특별자치)시$/.test(word)) return true;
      const stem = word.replace(/(?:특별자치|특별|광역)?[시군구읍면]$/, '');
      return where.includes(word) || (/시$/.test(word) && stem.length > 1 && where.includes(stem));
    });
  });
}

// 주소 검색과 장소 검색에 함께 나온 같은 곳을 하나로 합친다. 주소 한 줄에는 그곳의 상호를 모아 shops로 붙인다.
// 상호로 찾을 때는 한 건물의 다른 가게를 따로 남긴다.
export function mergeSame(places) {
  const kept = [];
  for (const p of places) {
    const same = kept.find((k) => (k.exact || k.name === p.name) && haversine(k, p) < 300 && k.tags.some((t) => p.tags.includes(t)));
    if (!same) {
      kept.push({ ...p, shops: [...(p.shops ?? [])] });
      continue;
    }
    same.sure ||= p.sure;
    if (!same.exact) continue;
    for (const name of p.exact ? p.shops : [p.name]) {
      const isAddress = flat(name) === flat(same.name) || [...same.tags, ...p.tags].some((t) => flat(name).endsWith(t));
      if (name && !isAddress && !same.shops.includes(name)) same.shops.push(name);
    }
  }
  return kept.map(({ name, addr, lat, lon, shops, sure }) => ({ name, addr, lat, lon, shops, sure: Boolean(sure) }));
}

const number = (v) => (Number(v) > 0 ? Number(v) : null);

function poiAddress(p) {
  const road = p.newAddressList?.newAddress?.[0]?.fullAddressRoad;
  if (road) return road;
  const lot = [p.firstNo, p.secondNo].filter((v) => v && v !== '0').join('-');
  return [p.upperAddrName, p.middleAddrName, p.lowerAddrName, p.detailAddrName, lot].filter(Boolean).join(' ');
}

// 전화번호만 친 글이면 숫자만 돌려준다. 1588-1234 같은 대표번호도 받는다. 아니면 null
export function phoneIn(text) {
  if (/[^\d\s\-.()+]/.test(text)) return null;
  const digits = text.replace(/\D/g, '').replace(/^820?/, '0');
  return /^(?:0\d{8,11}|1[5-9]\d{6})$/.test(digits) ? digits : null;
}

async function searchPois(key, text, phone = false) {
  const data = await call(key, 'pois', { query: { searchKeyword: text, ...(phone && { searchType: 'telno' }), count: '10', reqCoordType: 'WGS84GEO', resCoordType: 'WGS84GEO' } });
  return (data?.searchPoiInfo?.pois?.poi ?? []).map((p) => ({
    name: p.name,
    addr: poiAddress(p),
    region: [p.upperAddrName, p.middleAddrName, p.lowerAddrName, p.detailAddrName].filter(Boolean).join(' '),
    lat: number(p.frontLat) ?? number(p.noorLat),
    lon: number(p.frontLon) ?? number(p.noorLon),
    tags: [tail(p.newAddressList?.newAddress?.[0]?.fullAddressRoad), tag(p.detailAddrName || p.lowerAddrName, [p.firstNo, p.secondNo].filter((v) => v && v !== '0').join('-'))].filter(Boolean),
  }));
}

async function searchAddress(key, text) {
  const data = await call(key, 'geo/fullAddrGeo', { query: { fullAddr: text, coordType: 'WGS84GEO' } });
  // 이름은 친 글자가 아니라 찾은 주소로 적는다. 잘못 쳐도 바른 주소가 남는다. 지번으로 찾았으면 지번으로 적는다.
  return (data?.coordinateInfo?.coordinate ?? []).slice(0, 3).map((c) => {
    const area = [c.city_do, c.gu_gun, c.eup_myun];
    const dong = [c.legalDong !== c.eup_myun && c.legalDong, c.ri].filter(Boolean);
    const line = (...parts) => parts.flat().filter(Boolean).join(' ');
    const lot = line(area, dong, c.bunji);
    const road = c.newRoadName ? line(area, c.newRoadName, c.newBuildingIndex) : lot;
    const byLot = dong.length && c.bunji && /[동리가]\s*\d+(?:-\d+)?\s*$/.test(text);
    return {
      name: byLot ? line(c.eup_myun, dong, c.bunji) : shortAddr(road),
      addr: road,
      region: line(area, dong, c.adminDong),
      lat: number(c.newLat) ?? number(c.lat),
      lon: number(c.newLon) ?? number(c.lon),
      tags: [tag(c.newRoadName, c.newBuildingIndex), tag(c.ri || c.legalDong, c.bunji)].filter(Boolean),
      shops: [c.newBuildingName || c.buildingName].filter(Boolean),
      exact: true,
    };
  });
}

// 상호와 주소를 함께 찾는다. 숫자가 들어 있으면 주소 검색 결과를 앞에 둔다.
export async function searchPlaces(key, text) {
  const phone = phoneIn(text);
  if (phone) {
    const found = await searchPois(key, phone, true).catch((error) => {
      if (error.status === 400) return []; // 없는 번호
      throw error;
    });
    return mergeSame(found.filter((p) => p.lat && p.lon).map((p) => ({ ...p, sure: true })));
  }
  const jobs = [searchPois(key, text)];
  if (/\d/.test(text)) jobs.unshift(searchAddress(key, text));
  const results = await Promise.allSettled(jobs);
  const found = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter((p) => p.lat && p.lon);
  // 주소를 못 찾으면 400을 주기도 하므로, 결과가 하나도 없을 때만 장소 검색의 오류를 알린다.
  const poi = results.at(-1);
  if (!found.length && poi.status === 'rejected') throw poi.reason;
  // 친 글과 똑같은 곳을 맨 앞에 둔다.
  return mergeSame(found.map((p) => ({ ...p, sure: sameAs(text, p) }))).sort((a, b) => b.sure - a.sure);
}

// 모든 장소 사이의 이동 시간(초)과 거리(m). 못 구한 칸은 null이다.
export async function roadMatrix(key, points) {
  const list = points.map((p) => ({ lon: String(p.lon), lat: String(p.lat) }));
  const data = await call(key, 'matrix', { body: { origins: list, destinations: list, transportMode: 'car', metric: 'Recommendation' } });
  if (!data?.matrixRoutes?.length) throw new TmapError('이동 시간표가 비어 있어요.', 200);
  const table = (field) => {
    const rows = points.map((_, i) => points.map((__, j) => (i === j ? 0 : null)));
    for (const r of data.matrixRoutes) if (r.originIndex !== r.destinationIndex && Number.isFinite(r[field])) rows[r.originIndex][r.destinationIndex] = r[field];
    return rows;
  };
  return { time: table('duration'), distance: table('distance') };
}

// 두 곳 사이를 TMAP 추천 경로로 갈 때의 실제 도로 거리(m)
export async function roadDistance(key, from, to) {
  const data = await call(key, 'routes', { body: {
    reqCoordType: 'WGS84GEO', resCoordType: 'WGS84GEO', searchOption: '0', trafficInfo: 'N', totalValue: 2,
    startName: encodeURIComponent('픽업'), startX: String(from.lon), startY: String(from.lat), endName: encodeURIComponent('배송'), endX: String(to.lon), endY: String(to.lat),
  } });
  const meters = Number((data?.features?.find((f) => f.properties?.totalDistance != null)?.properties ?? data?.properties ?? data)?.totalDistance);
  if (!(meters > 0)) throw new TmapError('거리 결과가 비어 있어요.', 200);
  return meters;
}

const two = (v) => String(v).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}${two(d.getHours())}${two(d.getMinutes())}`;

// 응답의 선(LineString)은 구간마다 하나씩이고 그 구간의 시간, 거리, 통행료가 들어 있다. 하나라도 빠지면 null(구간별로 나눌 수 없음).
// 두 곳 사이의 통행료 없는 길. 여러 곳 경로의 무료우선은 실제로 통행료가 나오는 길을 자주 주어서, 그런 구간만 따로 묻는다.
// 이 기능은 차 크기를 받지 않아 승용차 기준 길이다.
// toll: 통행료가 있어도 가장 빠른 길
export async function carRoad(key, from, to, toll = false) {
  const data = await call(key, 'routes', { body: {
    reqCoordType: 'WGS84GEO', resCoordType: 'WGS84GEO', ...(toll ? { searchOption: '2' } : { searchOption: '1', tollgateFareOption: 8 }), carType: 1, trafficInfo: 'N',
    startName: encodeURIComponent('출발'), startX: String(from.lon), startY: String(from.lat), endName: encodeURIComponent('도착'), endX: String(to.lon), endY: String(to.lat),
  } });
  const features = data?.features ?? [];
  const p = features.find((f) => f.properties?.totalTime != null)?.properties;
  const line = features.filter((f) => f.geometry?.type === 'LineString').flatMap((f) => f.geometry.coordinates.map(([lon, lat]) => [lat, lon]));
  const [time, distance, fare] = [p?.totalTime, p?.totalDistance, p?.totalFare].map(Number);
  if (!(time > 0) || !(distance > 0) || !(fare >= 0) || line.length < 2) throw new TmapError('구간 길 결과가 비어 있어요.', 200);
  return { time, distance, fare, line, car: true };
}
function readLegs(features, count) {
  const legs = Array.from({ length: count }, () => null);
  for (const { geometry, properties: p } of features) {
    if (geometry?.type !== 'LineString') continue;
    const i = Number(p?.index) - 1;
    const [time, distance] = [p?.time, p?.distance].map((v) => (v == null || v === '' ? NaN : Number(v)));
    if (!(i in legs) || !Number.isFinite(time) || !Number.isFinite(distance)) return null;
    const leg = (legs[i] ??= { time: 0, distance: 0, fare: 0, line: [] });
    leg.time += time;
    leg.distance += distance;
    leg.fare += Number(p.Fare ?? p.fare) || 0;
    leg.line.push(...geometry.coordinates.map(([lon, lat]) => [lat, lon]));
  }
  return legs.includes(null) ? null : legs;
}

// option: '1' 무료도로 우선, '2' 최소 시간
export async function routeThrough(key, points, option, vehicle, now) {
  const [start, end] = [points[0], points.at(-1)];
  const base = {
    reqCoordType: 'WGS84GEO', resCoordType: 'WGS84GEO', searchOption: option, carType: '1', startTime: stamp(now),
    startName: encodeURIComponent('출발'), startX: String(start.lon), startY: String(start.lat),
    endName: encodeURIComponent(end.name), endX: String(end.lon), endY: String(end.lat),
    viaPoints: points.slice(1, -1).map((p, i) => ({ viaPointId: String(i + 1), viaPointName: encodeURIComponent(p.name), viaX: String(p.lon), viaY: String(p.lat) })),
  };
  const truck = {
    truckType: '1', truckWidth: String(Math.ceil(vehicle.width)), truckHeight: String(Math.ceil(vehicle.height)), truckLength: String(Math.ceil(vehicle.length)),
    // TMAP은 무게를 500kg부터 받는다.
    truckWeight: String(Math.max(500, vehicle.load)), truckTotalWeight: String(Math.max(500, vehicle.weight + vehicle.load)),
  };
  let data;
  let noTruck = false; // 차 크기를 빼고 찾았는지. 화면에서 꼭 알린다.
  try {
    data = await call(key, 'routes/routeSequential30', { body: { ...base, ...truck } });
  } catch (error) {
    if (error.status !== 400) throw error;
    data = await call(key, 'routes/routeSequential30', { body: base });
    noTruck = true;
  }
  const p = data?.properties;
  if (!Number.isFinite(Number(p?.totalTime)) || !p?.totalTime) throw new TmapError('경로 결과가 비어 있어요.', 200);
  return {
    time: Number(p.totalTime),
    distance: Number(p.totalDistance),
    fare: Number(p.totalFare) || 0,
    noTruck,
    legs: readLegs(data.features ?? [], points.length - 1),
    line: (data.features ?? []).filter((f) => f.geometry?.type === 'LineString').flatMap((f) => f.geometry.coordinates.map(([lon, lat]) => [lat, lon])),
  };
}

// TMAP 앱에서 목적지를 여는 주소
// road: 그 구간에서 고른 길('free' | 'toll'). 키가 있으면 TMAP 공식 실행 주소(guideoption)로 고른 길까지 넘긴다. 휴대폰 시험(2026-12-31)에서 둘 다 맞게 열렸다.
// 무료와 유료가 같은 길이거나 키가 없으면 목적지만 넘긴다.
const GUIDE = { toll: '1', free: '2' }; // 1 최소시간, 2 무료도로
export function tmapLink(place, userAgent = navigator.userAgent, { road, key } = {}) {
  const guide = GUIDE[road];
  const join = (pairs) => pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const goal = [['goalname', place.name], ['goalx', place.lon], ['goaly', place.lat]];
  if (guide && key) return `https://apis.openapi.sk.com/tmap/app/routes?${join([['appKey', key], ['name', place.name], ['lon', place.lon], ['lat', place.lat], ...goal, ['guideoption', guide]])}`;
  // rSOpt로 무료, 유료를 넘기는 것은 휴대폰 시험(2026-12-30)에서 안 됐다. goalname과 같이 보내면 추천으로 열리고, rGoName만 보내면 도착지가 비었다.
  const query = join([...goal, ['rGoName', place.name], ['rGoX', place.lon], ['rGoY', place.lat]]);
  return /Android/i.test(userAgent)
    ? `intent://route?${query}#Intent;scheme=tmap;package=com.skt.tmap.ku;end`
    : `tmap://route?${query}`;
}
