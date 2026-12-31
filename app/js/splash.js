import { clock, h } from './ui.js';

// 시작 화면의 그림과 응원 문구. 그림은 360x750 칸에 그리고, 글자와 날짜는 앱이 위에 얹는다. 위쪽 300은 글자 자리라 비워 둔다.
const at = (x, y, s, body) => `<g transform="translate(${x} ${y}) scale(${s})">${body}</g>`;
const box = (x, y, w, h, a, b) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${a}"/><rect x="${x + w * 0.37}" y="${y}" width="${w * 0.26}" height="${h}" fill="${b}"/>`;
const wheel = (x) => `<circle cx="${x}" cy="86" r="17" fill="#262d37"/><circle cx="${x}" cy="86" r="8" fill="#cfd6df"/><circle cx="${x}" cy="86" r="3" fill="#7d8794"/>`;
const truck = (x, y, s) => at(x, y, s, `<ellipse cx="120" cy="102" rx="128" ry="6" fill="#0002"/>${box(8, 22, 34, 34, '#d9a066', '#efc894')}${box(45, 8, 42, 48, '#c98b4e', '#e8bd86')}${box(90, 28, 40, 28, '#e0ac72', '#f3d2a3')}<rect y="54" width="146" height="24" rx="3" fill="#4a7fc1"/><path d="M36 54V78M73 54V78M110 54V78" stroke="#3a69a5" stroke-width="2"/><rect y="76" width="236" height="9" rx="3" fill="#39424f"/><path d="M150 82V18Q150 8 160 8H204Q214 8 218 17L232 50Q236 56 236 62V82Z" fill="#fff"/><path d="M150 58H236V82H150Z" fill="#5a90d3"/><path d="M178 17H202Q208 17 210 22L222 48H178Z" fill="#bfe3f5"/><path d="M186 17H196L190 48H180Z" fill="#fff8"/><rect x="156" y="17" width="17" height="31" rx="2" fill="#bfe3f5"/><rect x="180" y="62" width="12" height="4" rx="2" fill="#fff"/><rect x="228" y="62" width="9" height="10" rx="3" fill="#ffe08a"/><rect x="226" y="76" width="13" height="8" rx="3" fill="#cfd6df"/>${wheel(38)}${wheel(196)}`);
const heart = (x, y, s, c = '#ee6a5b') => at(x, y, s, `<path d="M0 6C-3-4-16-3-16 7C-16 17-4 23 0 28C4 23 16 17 16 7C16-3 3-4 0 6Z" fill="${c}"/>`);
const tree = (x, y, s, c) => at(x, y, s, `<rect x="-3" y="-14" width="6" height="16" fill="#9a7352"/><ellipse cy="-32" rx="17" ry="22" fill="${c}"/>`);
const cloud = (x, y, s, o = 1) => at(x, y, s, `<g fill="#fff" opacity="${o}"><ellipse rx="42" ry="14"/><ellipse cx="-12" cy="-10" rx="18" ry="14"/><ellipse cx="13" cy="-14" rx="21" ry="18"/></g>`);
const person = (x, y, s, c, hair, long, arm) => at(x, y, s, `<path d="M-26 110V36Q-26 8 0 8T26 36V110Z" fill="${c}"/>${arm ? `<path d="M${arm * 20} 34L${arm * 42} -8" stroke="${c}" stroke-width="13" stroke-linecap="round"/><circle cx="${arm * 44}" cy="-13" r="7" fill="#f7d2ac"/>` : ''}${long ? `<path d="M-24 22Q-28 -40 0 -40T24 22Z" fill="${hair}"/>` : ''}<circle cy="-14" r="21" fill="#f7d2ac"/><path d="M-21 -14A21 21 0 0 1 21 -14Q6 -18 0 -26Q-8 -17 -21 -14" fill="${hair}"/><path d="M-10 -9q3-4 6 0M4 -9q3-4 6 0" stroke="#4b352b" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M-6 -2Q0 4 6 -2" stroke="#b5533f" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="-13" cy="-3" r="3.500" fill="#f5a79a88"/><circle cx="13" cy="-3" r="3.500" fill="#f5a79a88"/>`);
const pin = (x, y, n) => at(x, y, 1, `<ellipse cy="2" rx="9" ry="3" fill="#0002"/><path d="M0 0C-5-12-18-18-18-32A18 18 0 0 1 18-32C18-18 5-12 0 0Z" fill="#b84300"/><circle cy="-32" r="11" fill="#fff"/><text y="-26.500" text-anchor="middle" font-size="15" font-weight="700" fill="#b84300">${n}</text>`);
const sky = (id, ...stops) => `<defs><linearGradient id="${id}" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect width="360" height="750" fill="url(#${id})"/>`;
const steam = (x, y) => `<path d="M${x} ${y}q-12-16 0-32t0-32" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round" opacity=".75"/>`;
const flower = (x, y, s, stem) => at(x, y, s, `<path d="M0 0Q-6 ${stem / 2} 0 ${stem}" stroke="#5f9a4e" stroke-width="8" fill="none"/><path d="M-2 ${stem * 0.55}q-38-26-44-2q18 20 44 6M0 ${stem * 0.72}q38-26 44-2q-18 20-44 6" fill="#74b05f"/>${Array.from({ length: 16 }, (_, i) => `<ellipse cy="-44" rx="10.500" ry="24" fill="${i % 2 ? '#ffc93c' : '#ffb52e'}" transform="rotate(${i * 22.5})"/>`).join('')}<circle r="29" fill="#7a4a26"/><circle r="22" fill="#8f5a30"/><path d="M-11 -3q4-5 8 0M4 -3q4-5 8 0M-7 6Q0 14 7 6" stroke="#fff3dc" stroke-width="2.600" fill="none" stroke-linecap="round"/>`);
const family = '사랑하는 가족일동';
const route = 'M86 634C190 620 306 600 306 540S66 506 66 444S250 420 246 372';
const crayon = ['#ef6f63', '#f6a04d', '#f7d154', '#7cc47f', '#66aee0', '#a486d6'];

export const SCENES = [
  { say: ['늘 응원해요', '오늘도 안전운전'], by: family, ink: '#6b3f1b', sign: '#fff',
    art: `${sky('s1', [0, '#ffd9b0'], [0.5, '#ffeedd'], [1, '#fff6ea'])}<circle cx="180" cy="428" r="92" fill="#ffb45e33"/><circle cx="180" cy="428" r="66" fill="#ffb45e"/><path d="M0 440Q70 370 150 425T360 400V560H0Z" fill="#b9d6a5"/><path d="M0 480Q110 430 210 475T360 460V600H0Z" fill="#98c487"/>${tree(40, 482, 1, '#6fa868')}${tree(318, 470, 1.15, '#6fa868')}${tree(74, 488, 0.7, '#82b877')}<rect y="520" width="360" height="230" fill="#5c6675"/><rect y="520" width="360" height="5" fill="#7e8896"/><path d="M-10 604H380" stroke="#fff" stroke-width="5" stroke-dasharray="34 24"/>${truck(58, 458, 1.03)}` },
  { say: ['아버지 뒤에는', '늘 우리가 있어요'], by: family, ink: '#24435f', sign: '#1f4a27',
    art: `${sky('s2', [0, '#cfe9fb'], [1, '#fdf3e4'])}${cloud(66, 340, 0.8)}${cloud(306, 372, 0.7)}${heart(180, 326, 2.6, '#ffb0a3')}<path d="M0 560Q100 500 200 545T360 530V750H0Z" fill="#a9d195"/>${person(64, 480, 1, '#5a90d3', '#3a2c25', 0, -1)}${person(136, 486, 0.96, '#ef8b7b', '#5b3a29', 1, 0)}${person(228, 484, 0.98, '#f0b04f', '#3a2c25', 1, 0)}${person(302, 480, 1, '#6bb08a', '#2f2622', 0, 1)}${person(100, 542, 0.62, '#ffd166', '#3a2c25', 0, -1)}${person(182, 546, 0.6, '#c79be0', '#5b3a29', 1, 1)}${person(266, 544, 0.62, '#7cc4d8', '#3a2c25', 0, 1)}<path d="M0 604Q180 564 360 604V750H0Z" fill="#8cc17c"/>` },
  { say: ['천천히 가도', '괜찮아요, 아버지'], by: family, ink: '#fff', sign: '#fff',
    art: `${sky('s3', [0, '#1f3a63'], [0.35, '#6b4a6b'], [0.6, '#e98f6b'], [0.78, '#ffcf8f'])}<circle cx="180" cy="520" r="54" fill="#fff0c9"/><path d="M0 560L70 490L130 545L200 480L280 550L360 495V750H0Z" fill="#6b4a63"/><path d="M0 600Q180 550 360 600V750H0Z" fill="#3b3350"/><path d="M150 750L176 576H184L210 750Z" fill="#59506e"/><path d="M180 668V588" stroke="#ffe3ab" stroke-width="3" stroke-dasharray="14 11"/>` },
  { say: ['항상 고맙고', '사랑합니다'], by: family, ink: '#6a3440', sign: '#6a3440',
    art: `${sky('s4', [0, '#ffe3e0'], [1, '#fff4ec'])}${heart(70, 350, 1, '#f7b5ab')}${heart(296, 336, 1.3, '#f7b5ab')}${heart(318, 420, 0.7, '#f3938a')}${heart(44, 440, 0.7, '#f3938a')}<g transform="rotate(-3 180 520)"><path d="M64 460L180 372L296 460V620H64Z" fill="#e8b99a"/><rect x="86" y="356" width="188" height="190" rx="5" fill="#fffdf8"/><path d="M106 392H222M106 418H254M106 444H238" stroke="#e3d5c5" stroke-width="5" stroke-linecap="round"/>${heart(180, 462, 1.7)}<path d="M64 460L180 548L296 460V622Q296 630 288 630H72Q64 630 64 622Z" fill="#f6d3b8"/><path d="M66 626L160 534M294 626L200 534" stroke="#e8b99a" stroke-width="3"/></g>` },
  { say: ['안전한 길이', '가장 좋은 길이에요'], by: family, ink: '#1f3340', sign: '#1f3340',
    art: `<rect width="360" height="750" fill="#eef3ea"/><g fill="#dcead2"><rect x="-10" y="330" width="100" height="70" rx="10"/><rect x="126" y="462" width="130" height="50" rx="10"/><rect x="262" y="590" width="120" height="70" rx="10"/><rect x="-20" y="500" width="60" height="90" rx="10"/></g><path d="M-10 716Q90 664 200 698T380 690V750H-10Z" fill="#bfe0f2"/><path d="M-10 424H380M110 300V668M334 300V676M-10 576H380" stroke="#fff" stroke-width="12"/><path d="${route}" stroke="#fff" stroke-width="22" fill="none" stroke-linecap="round"/><path d="${route}" stroke="#1450c8" stroke-width="11" fill="none" stroke-linecap="round"/><path d="${route}" stroke="#fff" stroke-width="2.500" fill="none" stroke-dasharray="1 12" stroke-linecap="round"/>${pin(304, 552, 1)}${pin(68, 456, 2)}${at(246, 376, 1.15, '<path d="M0 0V-54" stroke="#39424f" stroke-width="4" stroke-linecap="round"/><path d="M0 -54Q16 -62 30 -54T58 -54V-28Q44 -20 30 -28T0 -28Z" fill="#ee6a5b"/>')}${heart(281, 319, 0.55, '#fff')}${truck(16, 590, 0.46)}` },
  { say: ['커피 한잔하고', '쉬었다 가세요'], by: family, ink: '#5a3a22', sign: '#fff',
    art: `${sky('s6', [0, '#f7e3cb'], [1, '#fbeedd'])}<circle cx="180" cy="490" r="150" fill="#f3d3ab"/><rect y="612" width="360" height="138" fill="#a8714a"/><rect y="612" width="360" height="7" fill="#c08a60"/>${steam(142, 418)}${steam(180, 408)}${steam(218, 418)}<ellipse cx="180" cy="626" rx="124" ry="15" fill="#fff"/><ellipse cx="180" cy="623" rx="92" ry="9" fill="#e9dccb"/><path d="M262 474Q318 470 312 520T244 566" stroke="#fff" stroke-width="16" fill="none"/><path d="M92 446H268V520Q268 620 180 620T92 520Z" fill="#fff"/><ellipse cx="180" cy="446" rx="88" ry="17" fill="#f2e8da"/><ellipse cx="180" cy="448" rx="78" ry="12" fill="#7a4a2b"/>${heart(180, 500, 2)}` },
  { say: ['끼니 거르지 말고', '든든히 드세요'], by: family, ink: '#5b2f1c', sign: '#5b2f1c',
    art: `${sky('s7', [0, '#ffe7c2'], [1, '#fff3df'])}<ellipse cx="180" cy="592" rx="168" ry="72" fill="#c58a5a"/><ellipse cx="180" cy="584" rx="168" ry="70" fill="#dba574"/>${steam(100, 460)}${steam(132, 452)}${steam(238, 452)}${steam(270, 460)}<path d="M56 520H176Q174 596 116 596T56 520Z" fill="#fff"/><path d="M60 520Q66 474 116 474T172 520Z" fill="#fffaf0"/><path d="M84 494l7-3M104 486l7 2M126 490l7-3M142 504l7 1M98 506l7 1M120 508l7-2" stroke="#e5d8c2" stroke-width="4" stroke-linecap="round"/><ellipse cx="116" cy="520" rx="60" ry="8" fill="#eef3fa"/><path d="M58 528Q116 542 174 528" stroke="#5a90d3" stroke-width="4" fill="none"/><path d="M190 516H314Q312 600 252 600T190 516Z" fill="#3f3a3a"/><ellipse cx="252" cy="516" rx="62" ry="15" fill="#2e2a2a"/><ellipse cx="252" cy="516" rx="54" ry="11" fill="#d9583b"/><g fill="#fff6e6"><rect x="222" y="508" width="17" height="11" rx="2"/><rect x="258" y="511" width="17" height="11" rx="2"/></g><path d="M240 520l12-5M278 512l12 4M246 509l9-3" stroke="#6fae5c" stroke-width="5" stroke-linecap="round"/><ellipse cx="180" cy="628" rx="40" ry="12" fill="#fff"/><path d="M154 624q12-12 24 0t26-2" stroke="#cf4a34" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M322 548L336 622M334 546L346 618" stroke="#b9c0c9" stroke-width="4" stroke-linecap="round"/>` },
  { say: ['언제나 든든한', '우리 집 큰 산'], by: family, ink: '#234256', sign: '#fff',
    art: `${sky('s8', [0, '#bfe2f5'], [0.7, '#eef7f6'])}${cloud(70, 372, 0.8)}${cloud(300, 352, 0.65)}<path d="M-20 610L92 440L160 530L240 400L400 620V750H-20Z" fill="#8fb0c2"/><path d="M240 400L206 456L226 448L242 464L258 448L280 455Z" fill="#fff"/><path d="M92 440L68 476L84 470L96 482L112 467Z" fill="#fff"/><path d="M-10 640Q80 540 170 600T370 570V750H-10Z" fill="#6ea56a"/><path d="M-10 690Q120 620 370 680V750H-10Z" fill="#4f8652"/>${tree(36, 616, 1, '#4f8652')}${tree(330, 598, 1.2, '#4f8652')}${tree(296, 606, 0.8, '#5d9660')}${at(168, 596, 1, '<path d="M30 6L38 -58" stroke="#8a5a3c" stroke-width="4" stroke-linecap="round"/><path d="M-6 -26L-12 4M7 -26L13 4" stroke="#39424f" stroke-width="9" stroke-linecap="round"/><path d="M-19 5H-7M9 5H21" stroke="#5b3a29" stroke-width="7" stroke-linecap="round"/><rect x="-27" y="-62" width="18" height="32" rx="6" fill="#e2884a"/><path d="M-14 -22V-54Q-14 -68 0 -68T14 -54V-22Z" fill="#2f5f9e"/><path d="M10 -54L33 -36" stroke="#2f5f9e" stroke-width="9" stroke-linecap="round"/><circle cy="-81" r="14" fill="#f7d2ac"/><path d="M-22 -86H22Q14 -92 12 -94Q10 -106 0 -106T-12 -94Q-14 -92 -22 -86Z" fill="#c98b3c"/><path d="M-7 -78q2-3 4 0M4 -78q2-3 4 0M-4 -73Q0 -69 5 -73" stroke="#4b352b" stroke-width="1.700" fill="none" stroke-linecap="round"/>')}` },
  { say: ['우리 할아버지가', '세상에서 최고!'], by: '손주들이', ink: '#4a3a2c', sign: '#4a3a2c',
    art: `<rect width="360" height="750" fill="#f3e6d0"/><g transform="rotate(1.500 180 500)"><rect x="30" y="324" width="300" height="336" rx="4" fill="#0001" transform="translate(4 7)"/><rect x="30" y="324" width="300" height="336" rx="4" fill="#fffdf6"/><g fill="none" stroke-linecap="round">${crayon.map((c, i) => `<path d="M${64 + i * 13} 520A${116 - i * 13} ${116 - i * 13} 0 0 1 ${296 - i * 13} 520" stroke="${c}" stroke-width="11"/>`).join('')}<path d="M48 590q14-7 28 0t28 0t28 0t28 0t28 0t28 0t28 0t28 0t28 0" stroke="#7cc47f" stroke-width="9"/><path d="M286 350v-10M286 398v10M262 374h-10M310 374h10M269 357l-7-7M303 357l7-7M269 391l-7 7M303 391l7 7" stroke="#f6a04d" stroke-width="5"/></g><circle cx="286" cy="374" r="16" fill="#f7d154"/>${truck(112, 516, 0.56)}${at(82, 556, 0.5, '<circle cy="-14" r="20" fill="#f7d2ac"/><path d="M-20 -18A20 20 0 0 1 20 -18" stroke="#8a8f98" stroke-width="9" fill="none"/><path d="M-9 -14v2M9 -14v2M-9 -4Q0 5 9 -4" stroke="#4b352b" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M0 8V44M0 18L-24 4M0 18L24 4M0 44L-14 68M0 44L14 68" stroke="#2f5f9e" stroke-width="9" stroke-linecap="round"/>')}${heart(284, 526, 0.9)}${heart(180, 612, 0.9)}${heart(140, 618, 0.6, '#f7b5ab')}${heart(220, 618, 0.6, '#f7b5ab')}</g><rect x="150" y="310" width="64" height="24" fill="#f7d154aa" transform="rotate(-3 182 322)"/>` },
  { say: ['아버지 덕분에', '우리가 활짝 웃어요'], by: family, ink: '#5f4300', sign: '#fff',
    art: `${sky('s10', [0, '#fff1c4'], [1, '#fffbe9'])}<circle cx="180" cy="430" r="140" fill="#ffe08a55"/><path d="M0 640Q180 580 360 640V750H0Z" fill="#7fb56a"/>${flower(84, 470, 0.95, 190)}${flower(276, 458, 1, 200)}${flower(180, 410, 1.25, 200)}<path d="M0 668Q180 618 360 668V750H0Z" fill="#5f9a4e"/>` },
];

const LAST = 'navi.scene';
const SHOW = 3000;

// 바로 전에 나온 그림을 빼고 아무거나 하나 고른다.
function nextScene() {
  let last = -1;
  try { last = Number(localStorage.getItem(LAST) ?? -1); } catch { /* 저장을 막아 둔 브라우저 */ }
  const rest = SCENES.map((_, i) => i).filter((i) => i !== last);
  const pick = rest[Math.floor(Math.random() * rest.length)];
  try { localStorage.setItem(LAST, pick); } catch { /* 다음에 같은 그림이 나올 수 있다 */ }
  return SCENES[pick];
}

// 3초 뒤에 저절로 사라지고, 누르면 바로 사라진다.
export function showSplash() {
  const { say, by, ink, sign, art } = nextScene();
  const now = new Date();
  const close = () => {
    clearTimeout(timer);
    box.remove();
  };
  const box = h('div', { class: 'splash', style: `color:${ink}`, onclick: close },
    h('p', { class: 'splash-day' }, `${now.getMonth() + 1}월 ${now.getDate()}일 ${'일월화수목금토'[now.getDay()]}요일`),
    h('p', { class: 'splash-time' }, clock(now)),
    h('p', { class: 'splash-say' }, say[0], h('br'), say[1]),
    h('p', { class: 'splash-by', style: `color:${sign}` }, by));
  box.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 360 750" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${art}</svg>`);
  const timer = setTimeout(() => {
    box.classList.add('out');
    setTimeout(close, 250);
  }, SHOW);
  document.body.append(box);
}
