'use strict';
/* Szczęki Lwa – prosty tracker: inicjatywa, potwory, modyfikatory potworów, żywioły. */

const STORE_KEY = 'jotl-tracker-v2';
const ELEMENTS = ['fire', 'ice', 'air', 'earth', 'light', 'dark'];
const EL_PL = { fire: 'Ogień', ice: 'Lód', air: 'Powietrze', earth: 'Ziemia', light: 'Światło', dark: 'Mrok', wild: 'dowolny' };
const COND_PL = { stun: 'Ogłuszenie', immobilize: 'Unieruchomienie', disarm: 'Rozbrojenie', muddle: 'Dezorientacja', wound: 'Rana', poison: 'Trucizna', strengthen: 'Wzmocnienie', invisible: 'Niewidzialność', curse: 'Klątwa', bless: 'Błogosławieństwo' };
const TARGET_PL = { self: 'na siebie', allies: 'wszyscy sojusznicy', enemiesAdjacent: 'wszyscy sąsiedni wrogowie', enemyAdjacent: 'jeden sąsiedni wróg' };
const MONSTER_AM = ['0', '0', '0', '0', '0', '0', '+1', '+1', '+1', '+1', '+1', '-1', '-1', '-1', '-1', '-1', '+2', '-2', 'x2', 'null'];
const MAX_BLESS = 10, MAX_CURSE = 10;

/* ---------------- state ---------------- */
let S = load() || fresh();
const undoStack = [];

function fresh() {
  return {
    scen: null, level: 1, round: 1, phase: 'ini',
    elements: Object.fromEntries(ELEMENTS.map(e => [e, 0])),
    players: Object.keys(CHARACTERS), ini: {}, rest: {}, mini: {},
    groups: [], decks: {}, order: [],
    am: newAm(),
  };
}
function load() { try { const s = JSON.parse(localStorage.getItem(STORE_KEY)); if (s && s.am) { s.mini = s.mini || {}; return s; } return null; } catch (e) { return null; } }
function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* storage niedostępny */ } }
function snapshot() { undoStack.push(JSON.stringify(S)); if (undoStack.length > 100) undoStack.shift(); }
function undo() { if (!undoStack.length) return; S = JSON.parse(undoStack.pop()); save(); render(); }

/* ---------------- UI state (per device, not undoable): view + setup drawer ---------------- */
const UI_KEY = 'jotl-tracker-ui';
const VIEWS = {
  full: { hash: 'pelny', label: 'Pełny', short: 'Pełny' },
  ini: { hash: 'inicjatywa', label: 'Inicjatywa', short: 'Inic.' },
  inie: { hash: 'zywioly', label: 'Inicjatywa + żywioły', short: '+Żyw.' },
};
let UI = loadUI();
function loadUI() {
  const def = { view: 'full', setup: true };
  try { return Object.assign(def, JSON.parse(localStorage.getItem(UI_KEY)) || {}); } catch (e) { return def; }
}
function saveUI() { try { localStorage.setItem(UI_KEY, JSON.stringify(UI)); } catch (e) { /* storage niedostępny */ } }
const viewFromHash = () => Object.keys(VIEWS).find(k => VIEWS[k].hash === location.hash.slice(1));
function setView(v) {
  UI.view = v; saveUI();
  if (location.hash.slice(1) !== VIEWS[v].hash) history.replaceState(null, '', '#' + VIEWS[v].hash);
  render();
}
window.addEventListener('hashchange', () => { const v = viewFromHash(); if (v && v !== UI.view) { UI.view = v; saveUI(); render(); } });
{ const hv = viewFromHash(); if (hv) UI.view = hv; else if (!VIEWS[UI.view]) UI.view = 'full'; }
function toggleSetup() { UI.setup = !UI.setup; saveUI(); render(); }
const setupOpen = () => !S.scen || UI.setup;
/* widoki kompaktowe = karty potworów dobierane z fizycznej talii: inicjatywę potworów wpisuje się ręcznie */
const manualMon = () => UI.view !== 'full';
const validIni = v => Number(v) >= 1 && Number(v) <= 99;

/* every state change goes through act(): undo snapshot, save, re-render */
const A = {};
const act = (name, fn) => { A[name] = (...a) => { snapshot(); fn(...a); save(); render(); }; };

/* ---------------- helpers ---------------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const C = () => Math.max(2, S.players.length);

/* formulas from game data: "7xC", "C-1", "L+2", "[Math.floor(C+L/2)]", "[C/2{math.ceil}]" */
function evalF(expr) {
  if (typeof expr === 'number' || expr == null) return expr ?? 0;
  let s = String(expr).replace(/[\[\]]/g, ''), ceil = false;
  if (s.includes('{math.ceil}')) { ceil = true; s = s.replace('{math.ceil}', ''); }
  s = s.replace(/([\dCL)])\s*x\s*([\dCL(])/g, '$1*$2').replace(/\bC\b/g, C()).replace(/\bL\b/g, S.level);
  if (!/^[\d+\-*/(). ]*(Math\.(floor|ceil)[\d+\-*/(). ]*)*$/.test(s)) return expr;
  try { const v = Function(`"use strict";return (${s})`)(); return Math.round(ceil ? Math.ceil(v) : v); } catch (e) { return expr; }
}
const evalText = t => String(t).replace(/\[([^\]]+)\]/g, (m, e) => evalF(e));

/* ---------------- monster modifier deck ---------------- */
function newAm() { return { draw: shuffle(MONSTER_AM), discard: [], last: [], shuffle: false }; }
const amImg = v => `assets/am/${v}.png`;
function amDrawOne() {
  const d = S.am;
  if (!d.draw.length) { d.draw = shuffle(d.discard); d.discard = []; d.shuffle = false; }
  const c = d.draw.shift();
  if (c !== 'bless' && c !== 'curse') d.discard.push(c);   // błog./klątwa wracają do puli
  if (c === 'x2' || c === 'null') d.shuffle = true;
  return c;
}
act('amDraw', n => { S.am.last = Array.from({ length: n }, amDrawOne); });
act('amAdd', v => {
  const max = v === 'bless' ? MAX_BLESS : MAX_CURSE;
  if (S.am.draw.filter(c => c === v).length >= max) return;
  S.am.draw.splice(Math.floor(Math.random() * (S.am.draw.length + 1)), 0, v);
});

/* ---------------- monsters ---------------- */
const stat = (name, type) => { const m = MONSTERS[name]; return m.stats[m.stats[type] ? type : Object.keys(m.stats)[0]][S.level]; };
const deckOf = name => MONSTERS[name].deck;
function deckState(deck) {
  if (!S.decks[deck]) S.decks[deck] = { draw: shuffle(MONSTER_DECKS[deck].map((_, i) => i)), cur: null, shuffle: false };
  return S.decks[deck];
}
function drawAbility(deck) {
  const st = deckState(deck);
  if (st.cur != null) return;
  if (!st.draw.length) st.draw = shuffle(MONSTER_DECKS[deck].map((_, i) => i));
  st.cur = st.draw.shift();
  if (MONSTER_DECKS[deck][st.cur].s) st.shuffle = true;
}
function curCard(name) { const st = S.decks[deckOf(name)]; return st && st.cur != null ? MONSTER_DECKS[deckOf(name)][st.cur] : null; }
const activeGroups = () => S.groups.filter(g => g.active);

/* a monster group shown mid-round draws its card now and gets a tile:
   by initiative among the tiles still to act, never before a tile already done */
function insertTile(tile) {
  const lastDone = S.order.reduce((m, t, i) => (t.done ? i : m), -1);
  let pos = S.order.findIndex((t, i) => i > lastDone && t.ini > tile.ini);
  if (pos < 0) pos = S.order.length;
  S.order.splice(pos, 0, tile);
}
act('toggleGroup', name => toggleGroup(name));
function toggleGroup(name) {
  const g = S.groups.find(x => x.name === name);
  g.active = !g.active;
  if (S.phase !== 'play') return;
  if (g.active && manualMon()) {
    const v = prompt(`Inicjatywa: ${MONSTERS[name].pl} (1–99)`, S.mini[name] || '');
    if (!validIni(v)) { g.active = false; return; }
    S.mini[name] = String(Number(v));
    insertTile({ k: 'm', id: name, ini: Number(v), done: false, man: true });
  } else if (g.active) { drawAbility(deckOf(name)); insertTile({ k: 'm', id: name, ini: curCard(name).i, done: false }); }
  else S.order = S.order.filter(t => !(t.k === 'm' && t.id === name));
}
act('addGroup', name => {
  if (!name || S.groups.some(g => g.name === name)) return;
  S.groups.push({ name, active: false });
  toggleGroup(name);
});

/* ---------------- players & round flow ---------------- */
act('togglePlayer', id => {
  S.players = S.players.includes(id) ? S.players.filter(p => p !== id) : Object.keys(CHARACTERS).filter(p => p === id || S.players.includes(p));
  S.order = S.order.filter(t => t.k !== 'p' || S.players.includes(t.id));
});
const playerIni = id => (S.rest[id] ? 99 : Number(S.ini[id]) || 0);
const allIniReady = () => S.players.length > 0 && S.players.every(id => S.rest[id] || validIni(S.ini[id]))
  && (!manualMon() || activeGroups().every(g => validIni(S.mini[g.name])));
const allDone = () => S.order.length > 0 && S.order.every(t => t.done);

function setIni(id, v) { S.ini[id] = v.replace(/\D/g, '').slice(0, 2); save(); renderHeader(); }
function setMIni(name, v) { S.mini[name] = v.replace(/\D/g, '').slice(0, 2); save(); renderHeader(); }
act('toggleRest', id => { S.rest[id] = !S.rest[id]; });

act('reveal', () => {
  if (S.phase !== 'ini' || !allIniReady()) return;
  const man = manualMon();
  if (!man) activeGroups().forEach(g => drawAbility(deckOf(g.name)));
  const tiles = S.players.map((id, i) => ({ k: 'p', id, ini: playerIni(id), done: false, tie: i }));
  activeGroups().forEach((g, i) => tiles.push(man
    ? { k: 'm', id: g.name, ini: Number(S.mini[g.name]), done: false, tie: 100 + i, man: true }
    : { k: 'm', id: g.name, ini: curCard(g.name).i, done: false, tie: 100 + i }));
  tiles.sort((a, b) => a.ini - b.ini || a.tie - b.tie);   // remis: gracze przed potworami
  S.order = tiles; S.phase = 'play';
  if (S.round === 1 && UI.setup) { UI.setup = false; saveUI(); }   // scenariusz ruszył: chowamy ustawienia
});
act('tile', i => { S.order[i].done = !S.order[i].done; });
act('newRound', () => {
  if (S.phase !== 'play' || !allDone()) return;
  ELEMENTS.forEach(e => { if (S.elements[e] > 0) S.elements[e]--; });
  if (S.am.shuffle) { S.am.draw = shuffle(S.am.draw.concat(S.am.discard)); S.am.discard = []; S.am.shuffle = false; }
  S.am.last = [];
  Object.entries(S.decks).forEach(([deck, st]) => {
    st.cur = null;
    if (st.shuffle) { st.draw = shuffle(MONSTER_DECKS[deck].map((_, i) => i)); st.shuffle = false; }
  });
  S.ini = {}; S.rest = {}; S.mini = {}; S.order = [];
  S.round++; S.phase = 'ini';
  markRoundStart();
});
/* reset rundy: stan z początku bieżącej rundy (żywioły, talie, inicjatywy, kolejność);
   ustawienia scenariusza (poziom, gracze, potwory) zostają bez zmian */
const ROUND_KEYS = ['round', 'phase', 'elements', 'ini', 'rest', 'mini', 'order', 'decks', 'am'];
function markRoundStart() { S.roundStart = JSON.stringify(Object.fromEntries(ROUND_KEYS.map(k => [k, S[k]]))); }
function resetRound() {
  if (!S.roundStart || !confirm(`Zresetować całą rundę ${S.round}? Inicjatywy, odkryte karty, modyfikatory i żywioły wrócą do stanu z początku rundy.`)) return;
  A.resetRound();
}
act('resetRound', () => { if (S.roundStart) Object.assign(S, JSON.parse(S.roundStart)); });
act('element', e => { S.elements[e] = S.elements[e] === 0 ? 2 : S.elements[e] - 1; });
act('level', v => { S.level = Number(v); });
act('scenario', id => {
  const keep = { level: S.level, players: S.players };
  S = Object.assign(fresh(), keep);
  const sd = SCENARIOS.find(s => s.id === id);
  if (!sd) return;
  S.scen = id;
  UI.setup = true; saveUI();
  const firstRoom = new Set(sd.rooms.filter(r => r.init).flatMap(r => r.m.map(m => m.name)));
  S.groups = sd.monsters.filter(m => MONSTERS[m]).map(name => ({ name, active: firstRoom.has(name) }));
  markRoundStart();
});

/* ---------------- text rendering (base effects, boss specials) ---------------- */
function actText(a, types, name) {
  const v = a.value != null ? evalF(a.value) : '';
  const sub = a.sub ? ' ' + a.sub.map(x => actText(x, types, name)).filter(Boolean).join(', ') : '';
  const rel = key => types.map(t => {
    const base = Number(evalF(stat(name, t)[key])) || 0, n = Number(v) || 0;
    const r = a.valueType === 'plus' ? base + n : a.valueType === 'minus' ? base - n : n;
    return `<span class="${t === 'elite' ? 'e' : 'n'}">${Math.max(0, r)}</span>`;
  }).join('<span class="sl">/</span>');
  switch (a.type) {
    case 'attack': return `Atak ${rel('atk')}${sub}`;
    case 'move': return `${(a.sub || []).some(x => x.type === 'jump') ? 'Skok' : 'Ruch'} ${rel('mv')}`;
    case 'range': return `Zasięg ${v}`;
    case 'target': return `Cele ${v}`;
    case 'heal': return `Leczenie ${v}${sub}`;
    case 'shield': return `Tarcza ${v}`;
    case 'retaliate': return `Odwet ${v}`;
    case 'push': return `Odepchnięcie ${v}`;
    case 'pull': return `Przyciągnięcie ${v}`;
    case 'jump': return '';
    case 'loot': return `Łup ${v}`;
    case 'condition': return `<img src="assets/cond/${a.value}.svg" alt=""> ${COND_PL[a.value] || a.value}`;
    case 'specialTarget': return TARGET_PL[a.value] || a.value;
    case 'element': return a.valueType === 'minus' ? `zużyj ${EL_PL[a.value]}:${sub}` : `nasyca ${EL_PL[a.value]}`;
    case 'custom': case 'hint': return esc(evalText(a.value)) + sub;
    case 'spawn': return 'przywołuje ' + (a.value || []).map(x => `${evalF(x.c)}× ${MONSTERS[x.m]?.pl || x.m}`).join(', ');
    case 'concatenation': return (a.sub || []).map(x => actText(x, types, name)).join(' oraz ');
    case 'area': return 'atak obszarowy';
    default: return esc(a.type);
  }
}
const actsText = (acts, types, name) => (acts || []).map(a => actText(a, types, name)).filter(Boolean).join(' · ');

/* ---------------- Polish ability card (rendered in the game's style) ---------------- */
const CARD_PL = {
  'Swift Fangs': 'Szybkie kły', 'Find Cover': 'Szukanie osłony', 'Constrict': 'Uścisk', 'Toxic Frenzy': 'Toksyczny szał',
  'Screaming Shot': 'Wrzeszczący strzał', 'Careful Throw': 'Ostrożny rzut', 'Dual Daggers': 'Dwa sztylety', 'Nothing Special': 'Nic specjalnego',
  'Boil Blood': 'Wrząca krew', 'Hex Whip': 'Bicz klątwy', 'Vile Scourge': 'Plugawa chłosta', 'Drain Life': 'Wysysanie życia',
  'Hasty Assault': 'Pośpieszny szturm', 'Toxic Explosion': 'Toksyczny wybuch', 'Calculated Strike': 'Wyrachowany cios', 'Feed': 'Żer',
  'Plasma Ward': 'Osłona plazmy', 'Black Hex': 'Czarna klątwa', 'Septic Hex': 'Gnilna klątwa', 'Accelerated Power': 'Przyspieszona moc',
  'Lingering Strength': 'Trwała siła', 'Twin Missiles': 'Bliźniacze pociski', 'Chilling Breath': 'Mroźny oddech', 'Heat Blast': 'Podmuch żaru',
  'Seismic Punch': 'Sejsmiczny cios', 'Whirlwind': 'Wir', 'Flashing Claws': 'Błyskające szpony', 'Black Tendrils': 'Czarne macki',
  'Mana Explosion': 'Wybuch many', 'Hungry Maw': 'Głodna paszcza', 'Surround': 'Okrążenie', 'Defensive Strike': 'Obronny cios',
  'Phase Out': 'Rozmycie', 'Restoration': 'Odnowa', 'Cripple': 'Okaleczenie', 'Dark Charm': 'Mroczny urok', 'Tip The Scales': 'Przechylenie szali',
  'Rotting Embrace': 'Gnijący uścisk', 'Reckless Charge': 'Brawurowa szarża', 'Release Gas': 'Wypuszczenie gazu', 'Violent Slam': 'Brutalne uderzenie',
  'Sap Strength': 'Osłabienie', 'Booming Scream': 'Grzmiący wrzask', 'Coupled Chain': 'Sprzężony łańcuch', 'Leech Warmth': 'Wysysanie ciepła',
  'Angry Howl': 'Gniewne wycie', 'Icy Glare': 'Lodowe spojrzenie', 'Unstable Scratch': 'Niestabilne drapnięcie', 'Swarm': 'Rój',
  'Weakening Bite': 'Osłabiające ukąszenie', 'Explosive Blisters': 'Wybuchowe pęcherze', 'Unstable Frenzy': 'Niestabilny szał',
  'Runic Feedback': 'Runiczne sprzężenie', 'Taxing Advance': 'Wyczerpujący marsz', 'Sacrificial Hurl': 'Ofiarny rzut', 'Ground Pound': 'Uderzenie w ziemię',
  'Runic Draw': 'Runiczne przyciąganie', 'Patch Wounds': 'Opatrzenie ran', 'Parry': 'Parowanie', 'Vicious Spear': 'Okrutna włócznia',
  'Spiked Pit': 'Dół z kolcami', 'Short Bow': 'Krótki łuk', 'Rancid Arrow': 'Zgniła strzała', 'Noxious Blade': 'Trujące ostrze',
  'Rapid Bolts': 'Szybkie bełty', 'Greed': 'Chciwość', 'Unholy Flame': 'Nieświęty płomień',
};
const ICON = { attack: 'act/attack', move: 'act/move', jump: 'act/jump', range: 'act/range', target: 'act/target', heal: 'act/heal', shield: 'act/shield', retaliate: 'act/retaliate', push: 'act/push', pull: 'act/pull', loot: 'act/loot' };
const LABEL = { attack: 'Atak', move: 'Ruch', jump: 'Skok', range: 'Zasięg', target: 'Cele', heal: 'Leczenie', shield: 'Tarcza', retaliate: 'Odwet', push: 'Odepchnięcie', pull: 'Przyciągnięcie', loot: 'Łup' };
const ico = (p, cls = '') => `<img class="ic ${cls}" src="assets/${p}.svg" alt="">`;

function relVals(a, key, types, name) {
  return types.map(t => {
    const base = Number(evalF(stat(name, t)[key])) || 0, n = Number(evalF(a.value)) || 0;
    const r = a.valueType === 'plus' ? base + n : a.valueType === 'minus' ? base - n : n;
    return `<b class="${t === 'elite' ? 'e' : 'n'}">${Math.max(0, r)}</b>`;
  }).join('<span class="sl">/</span>');
}

/* hex area from "(x,y,active|target)|..." */
function areaSvg(spec) {
  const cells = String(spec).split('|').map(c => c.replace(/[()]/g, '').split(',')).map(([x, y, k]) => ({ x: +x, y: +y, k }));
  const r = 16, w = Math.sqrt(3) * r, h = 1.5 * r;
  const pts = cells.map(c => ({ ...c, cx: c.x * w + (c.y % 2 ? w / 2 : 0) + w / 2 + 2, cy: c.y * h + r + 2 }));
  const W = Math.max(...pts.map(p => p.cx)) + w / 2 + 2, H = Math.max(...pts.map(p => p.cy)) + r + 2;
  const hex = (cx, cy) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 180 * (60 * i - 30); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
  return `<svg class="area" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${pts.map(p => `<polygon points="${hex(p.cx, p.cy)}" fill="${p.k === 'target' ? '#d8402e' : '#9a9a9a'}" stroke="#fff" stroke-width="2"/>`).join('')}</svg>`;
}

function cardAct(a, types, name, small) {
  const cls = small || a.small ? 'pa small' : 'pa';
  const subs = a.sub ? a.sub.map(x => cardAct(x, types, name, true)).join('') : '';
  const v = a.value != null ? `<b>${esc(evalF(a.value))}</b>` : '';
  switch (a.type) {
    case 'attack': return `<div class="${cls}">${ico(ICON.attack)}Atak ${relVals(a, 'atk', types, name)}</div>${subs}`;
    case 'move': {
      const jump = (a.sub || []).some(x => x.type === 'jump');
      const rest = (a.sub || []).filter(x => x.type !== 'jump').map(x => cardAct(x, types, name, true)).join('');
      return `<div class="${cls}">${ico(jump ? ICON.jump : ICON.move)}${jump ? 'Skok' : 'Ruch'} ${relVals(a, 'mv', types, name)}</div>${rest}`;
    }
    case 'range': case 'target': case 'heal': case 'shield': case 'retaliate': case 'loot':
      return `<div class="${cls}">${ico(ICON[a.type])}${LABEL[a.type]} ${v}</div>${subs}`;
    case 'push': case 'pull': return `<div class="${cls}">${ico(ICON[a.type], 'keep')}${LABEL[a.type]} ${v}</div>${subs}`;
    case 'jump': return '';
    case 'condition': return `<div class="${cls}">${ico('cond/' + a.value, 'keep')}${COND_PL[a.value] || a.value}</div>${subs}`;
    case 'specialTarget': return `<div class="${cls}"><i>cel: ${TARGET_PL[a.value] || a.value}</i></div>${subs}`;
    case 'element':
      return a.valueType === 'minus'
        ? `<div class="${cls}"><span class="el-x">${ico('el/' + a.value, 'keep')}</span>Zużyj ${EL_PL[a.value]}:</div><div class="consume">${a.sub ? a.sub.map(x => cardAct(x, types, name, false)).join('') : ''}</div>`
        : `<div class="${cls}">${ico('el/' + a.value, 'keep')}Nasyca ${EL_PL[a.value]}</div>`;
    case 'custom': case 'hint': return `<div class="${cls} note">${esc(evalText(a.value))}</div>${subs}`;
    case 'spawn': return `<div class="${cls} note">Przywołuje: ${(a.value || []).map(x => `${evalF(x.c)}× ${MONSTERS[x.m]?.pl || x.m}`).join(', ')}</div>${subs}`;
    case 'area': return `<div class="${cls}">${areaSvg(a.value)}</div>`;
    case 'concatenation': return `<div class="concat">${(a.sub || []).map(x => cardAct(x, types, name, false)).join('<span class="and">i</span>')}</div>`;
    case 'special': return `<div class="pa">Specjalna ${a.value}</div><div class="special">${(MONSTERS[name].special[Number(a.value) - 1] || []).map(x => cardAct(x, types, name, false)).join('')}</div>`;
    default: return `<div class="${cls}">${esc(a.type)} ${v}</div>${subs}`;
  }
}

function polishCard(card, name, types) {
  const body = card.a.map(a => cardAct(a, types, name, false)).join('<div class="sep">· · · · · · ·</div>');
  return `<div class="pcard">
    <div class="pc-top"><div class="pc-ini">${String(card.i).padStart(2, '0')}</div><div class="pc-name">${esc(CARD_PL[card.n] || card.n)}</div>${card.s ? '<div class="pc-sh" title="Przetasuj w nowej rundzie">⟳</div>' : ''}</div>
    <div class="pc-body">${body}</div>
  </div>`;
}
const cardBack = () => `<div class="pcard back"><div class="pc-body">Karta zostanie odkryta</div></div>`;

/* ---------------- render ---------------- */
function render() {
  const compact = UI.view !== 'full';
  document.body.className = `v-${UI.view}${compact ? ' compact' : ''}`;
  renderHeader(); renderSetup(); renderOrder(); renderElements();
  if (!compact) { renderAm(); renderMons(); }
}

function primaryBtn() {
  if (!S.scen) return '';
  return S.phase === 'ini'
    ? `<button class="btn big primary" onclick="A.reveal()" ${allIniReady() ? '' : 'disabled'} title="${manualMon() ? 'Ustala kolejność wg wpisanych inicjatyw' : 'Losuje karty zdolności aktywnych potworów i ustala kolejność'}">${manualMon() ? 'Ustal kolejność' : 'Odkryj karty'}</button>`
    : `<button class="btn big primary" onclick="A.newRound()" ${allDone() ? '' : 'disabled'} title="Aktywny, gdy wszystkie kafle kolejności są odkliknięte">Nowa runda</button>`;
}

function renderHeader() {
  const sd = S.scen && SCENARIOS.find(s => s.id === S.scen);
  $('header').innerHTML = `
    <img class="logo" src="assets/logo.png" alt="Jaws of the Lion">
    ${sd ? `<div class="scen-name"><span class="k">Scenariusz #${esc(sd.id)} · poziom ${S.level}</span><span class="v">${esc(sd.name)}</span></div>` : ''}
    <div class="round"><span class="k">Runda</span><span class="v">${S.scen ? S.round : '–'}</span></div>
    <nav class="views" aria-label="Widok">${Object.entries(VIEWS).map(([k, v]) =>
      `<button class="${k === UI.view ? 'on' : ''}" onclick="setView('${k}')" title="Widok: ${v.label}"><span class="lg">${v.label}</span><span class="sh">${v.short}</span></button>`).join('')}</nav>
    <button class="btn icon ${setupOpen() ? 'on' : ''}" onclick="toggleSetup()" ${S.scen ? '' : 'disabled'} title="Ustawienia scenariusza">⚙<span class="lg"> Ustawienia</span></button>
    <button class="btn icon" onclick="undo()" ${undoStack.length ? '' : 'disabled'} title="Cofnij (Ctrl+Z)">↶<span class="lg"> Cofnij</span></button>
    <button class="btn icon" onclick="resetRound()" ${S.scen && S.roundStart ? '' : 'disabled'} title="Resetuj całą bieżącą rundę">⟲<span class="lg"> Reset</span></button>
    <div class="spacer"></div>
    <div class="hdr-action">${primaryBtn()}</div>`;
  $('actionbar').innerHTML = primaryBtn();
}

/* ustawienia: scenariusz/poziom/gracze/potwory — po starcie scenariusza schowane pod ⚙ we wszystkich widokach */
function renderSetup() {
  const open = setupOpen();
  const once = `
    <div class="grp">
      <label class="field"><span class="k">Scenariusz</span>
        <select onchange="if(!S.scen||confirm('Zmienić scenariusz? Runda i karty zostaną zresetowane.'))A.scenario(this.value);else render()">
          <option value="">— wybierz —</option>
          ${SCENARIOS.map(s => `<option value="${s.id}" ${s.id === S.scen ? 'selected' : ''}>#${s.id} ${esc(s.name)}</option>`).join('')}
        </select></label>
      <label class="field"><span class="k">Poziom</span>
        <select onchange="A.level(this.value)">${[0, 1, 2, 3, 4, 5, 6, 7].map(l => `<option ${l === S.level ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <div class="grp"><span class="lbl">Gracze</span>${Object.entries(CHARACTERS).map(([id, c]) =>
      `<span class="tog ${S.players.includes(id) ? 'on' : ''}" onclick="A.togglePlayer('${id}')"><img src="assets/char/${id}.png" alt="">${c.pl}</span>`).join('')}</div>`;
  let mons = '';
  if (S.scen) {
    const others = Object.keys(MONSTERS).filter(n => !MONSTERS[n].hidden && !S.groups.some(g => g.name === n));
    mons = `<div class="grp"><span class="lbl">Potwory</span>${S.groups.map(g =>
      `<span class="tog ${g.active ? 'on' : ''}" onclick="A.toggleGroup('${g.name}')" title="${g.active ? 'Aktywny: kliknij, aby wyłączyć' : 'Nieaktywny: kliknij, aby włączyć'}"><img src="assets/mon/${MONSTERS[g.name].img}.png" alt="">${MONSTERS[g.name].pl}</span>`).join('')}
      <select onchange="A.addGroup(this.value)"><option value="">+ inny potwór</option>${others.map(n => `<option value="${n}">${MONSTERS[n].pl}</option>`).join('')}</select>
    </div>`;
  }
  const close = S.scen ? `<button class="btn close" onclick="toggleSetup()">Zwiń ustawienia ▲</button>` : '';
  $('setup').innerHTML = open ? once + mons + close : '';
  $('setup').classList.toggle('open', open);
}

function renderOrder() {
  const el = $('order');
  const compact = UI.view !== 'full';
  const tiles = list => `<div class="tiles" style="--n:${list.length};--n2:${Math.ceil(list.length / 2)}">${list.join('')}</div>`;
  if (!S.scen) { el.innerHTML = '<div class="hint">Wybierz scenariusz w ustawieniach.</div>'; return; }
  if (S.phase === 'ini') {
    el.innerHTML = `<div class="hint">Wpiszcie inicjatywy${compact ? ' graczy i potworów' : ''}, potem <b>${compact ? 'Ustal kolejność' : 'Odkryj karty (albo Enter)'}</b>.</div>` + tiles(
      S.players.map(id => `<div class="tile input">
        <img src="assets/char/${id}.png" alt="">
        <span class="nm">${CHARACTERS[id].pl}<label><input type="checkbox" ${S.rest[id] ? 'checked' : ''} onchange="A.toggleRest('${id}')"> długi odpoczynek</label></span>
        <input type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="99" data-p="${id}" value="${S.rest[id] ? 99 : esc(S.ini[id] || '')}" ${S.rest[id] ? 'disabled' : ''}
          oninput="setIni('${id}', this.value)" onkeydown="if(event.key==='Enter')iniEnter(this)">
      </div>`).concat(
      activeGroups().map(g => manualMon()
        ? `<div class="tile mtile input">
            <img src="assets/mon/${MONSTERS[g.name].img}.png" alt=""><span class="nm">${MONSTERS[g.name].pl}</span>
            <input type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="99" data-m="${g.name}" value="${esc(S.mini[g.name] || '')}"
              oninput="setMIni('${g.name}', this.value)" onkeydown="if(event.key==='Enter')iniEnter(this)">
          </div>`
        : `<div class="tile mtile input"><span class="ini">?</span><img src="assets/mon/${MONSTERS[g.name].img}.png" alt=""><span class="nm">${MONSTERS[g.name].pl}</span></div>`)));
    return;
  }
  const next = S.order.findIndex(t => !t.done);
  el.innerHTML = tiles(S.order.map((t, i) => {
    const cls = ['tile', t.k === 'm' ? 'mtile' : '', t.done ? 'done' : '', i === next ? 'next' : ''].join(' ');
    if (t.k === 'p') return `<div class="${cls}" onclick="A.tile(${i})"><span class="ini">${t.ini}</span><img src="assets/char/${t.id}.png" alt=""><span class="nm">${CHARACTERS[t.id].pl}${t.ini === 99 && S.rest[t.id] ? '<small>długi odpoczynek</small>' : ''}</span></div>`;
    const card = t.man ? null : curCard(t.id);
    return `<div class="${cls}" onclick="A.tile(${i})"><span class="ini">${t.ini}</span><img src="assets/mon/${MONSTERS[t.id].img}.png" alt=""><span class="nm">${MONSTERS[t.id].pl}<small>${card ? esc(CARD_PL[card.n] || card.n) : ''}</small></span></div>`;
  })) + (allDone() ? '<div class="hint">Wszyscy zagrali. Kliknij <b>Nowa runda</b>.</div>' : '');
}
const EL_STATE_PL = ['nieaktywny', 'słabnący', 'silny'];
/* ikona żywiołu; słabnący = ikona „wypalona” do połowy (górna połowa szara) */
const elIcon = (e, v) => `<span class="elic">${v === 1
  ? `<img class="gray" src="assets/el/${e}.svg" alt=""><img class="top" src="assets/el/${e}.svg" alt="${EL_PL[e]}">`
  : `<img src="assets/el/${e}.svg" alt="${EL_PL[e]}">`}</span>`;
/* żywioły: duże przyciski, dotknięcie przełącza nieaktywny → silny → słabnący → nieaktywny.
   Widok pełny: rząd nad modyfikatorami potworów; widok inicjatywa + żywioły: przy kolejności. */
function renderElements() {
  const host = UI.view === 'full' ? 'elfull' : UI.view === 'inie' ? 'elboard' : null;
  ['elfull', 'elboard'].forEach(id => { if (id !== host || !S.scen) $(id).innerHTML = ''; });
  if (!host || !S.scen) return;
  $(host).innerHTML = `<div class="elchips">${ELEMENTS.map(e => {
    const v = S.elements[e];
    return `<button class="elchip el-${e} s${v}" onclick="A.element('${e}')" title="${EL_PL[e]}: ${EL_STATE_PL[v]}">
      ${elIcon(e, v)}<span class="nm">${EL_PL[e]}</span></button>`;
  }).join('')}</div>`;
}
function iniEnter(input) {
  if (input.dataset.m) setMIni(input.dataset.m, input.value); else setIni(input.dataset.p, input.value);
  if (allIniReady()) { A.reveal(); return; }
  const inputs = [...document.querySelectorAll('#order input[type=number]:not(:disabled)')];
  const nxt = inputs[inputs.indexOf(input) + 1]; if (nxt) nxt.focus();
}

function renderAm() {
  if (!S.scen) { $('amdeck').innerHTML = ''; $('amdeck').style.display = 'none'; return; }
  $('amdeck').style.display = '';
  const d = S.am, last = d.last || [];
  const nb = d.draw.filter(c => c === 'bless').length, nc = d.draw.filter(c => c === 'curse').length;
  const shown = last.length
    ? last.map((v, i) => `<img class="flash" src="${amImg(v)}" alt="${v}">${i === 0 && last.length === 2 ? '<span class="vs">/</span>' : ''}`).join('')
    : `<img class="dim" src="${amImg('back')}" alt="">`;
  const hand = `<svg class="hand" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21 7a1.5 1.5 0 0 0-3 0v5h-1V3.5a1.5 1.5 0 0 0-3 0V11h-1V2.5a1.5 1.5 0 0 0-3 0V11H9V4.5a1.5 1.5 0 0 0-3 0v10.2l-2.1-2.3a1.6 1.6 0 0 0-2.4 2.1l4.6 5.6A6 6 0 0 0 10.7 22H15a6 6 0 0 0 6-6z"/></svg>`;
  $('amdeck').innerHTML = `
    <h3>Modyfikatory potworów</h3>
    <div class="am-play">
      <button class="am-dr" onclick="A.amDraw(1)" title="Dobierz 1 (klawisz M)"><span class="pill">${hand}1</span></button>
      <div class="am-shown">${shown}</div>
      <button class="am-dr" onclick="A.amDraw(2)" title="Dobierz 2 (przewaga / utrudnienie)"><span class="pill">${hand}2</span></button>
    </div>
    <div class="am-btns">
      <button class="btn" onclick="A.amAdd('bless')" title="Dodaj Błogosławieństwo (w talii: ${nb})">+ Błogosł. <b class="cnt">${nb}</b></button>
      <button class="btn" onclick="A.amAdd('curse')" title="Dodaj Klątwę (w talii: ${nc})">+ Klątwa <b class="cnt">${nc}</b></button>
    </div>
    <div class="am-info">W talii: <b>${d.draw.length}</b>
      ${d.shuffle ? '<br><span class="warn">⟳ tasowanie w nowej rundzie</span>' : ''}</div>`;
}

function renderMons() {
  const el = $('mons');
  if (!S.scen) {
    el.innerHTML = `<div class="empty"><div class="title">Gloomhaven: Szczęki Lwa</div><p>Wybierz scenariusz w ustawieniach u góry, aby zacząć.</p>
      <p style="font-size:16px">Skróty: <b>M</b> dobierz modyfikator · <b>Enter</b> w polu inicjatywy · <b>Ctrl+Z</b> cofnij</p></div>`;
    return;
  }
  const groups = activeGroups();
  if (!groups.length) { el.innerHTML = '<div class="empty">Brak aktywnych potworów. Włącz je w ustawieniach (⚙), w sekcji „Potwory”.</div>'; return; }
  el.innerHTML = groups.map(g => monHtml(g.name)).join('');
}

function monHtml(name) {
  const m = MONSTERS[name];
  const types = m.boss ? ['boss'] : ['normal', 'elite'];
  const card = curCard(name);
  const tlabel = t => (m.boss ? 'Boss' : t === 'elite' ? 'Elita' : 'Zwykły');
  const tcls = t => (t === 'elite' ? 'e' : 'n');
  /* pozioma tabela: wiersz na typ (zwykły / elita), kolumny PŻ / Ruch / Atak / Cechy (stałe modyfikatory: Tarcza, Rana…) */
  const cols = [['PŻ', 'heal', 'hp'], ['Ruch', 'move', 'mv'], ['Atak', 'attack', 'atk']];
  const mods = t => (stat(name, t).act || [])
    .map(a => {
      /* cecha z ikoną: sama ikona (+ wartość, np. Tarcza 1 → ikona +1); nazwa tylko w podpowiedzi */
      if (a.type === 'condition') return `<span class="mod" title="${COND_PL[a.value] || a.value}"><img src="assets/cond/${a.value}.svg" alt="${COND_PL[a.value] || a.value}"></span>`;
      if (ICON[a.type] && !a.sub) {
        const v = a.value != null ? evalF(a.value) : '';
        return `<span class="mod" title="${LABEL[a.type] || a.type} ${v}">${ico(ICON[a.type])}${v !== '' ? `+${v}` : ''}</span>`;
      }
      const txt = actText(a, [t], name);
      return txt ? `<div class="mod-txt">${txt}</div>` : '';
    })
    .join('') || '<span class="none">—</span>';
  const table = `<table class="stats h">
    <tr><th></th>${cols.map(([l, ic]) => `<th><img src="assets/act/${ic}.svg" alt="">${l}</th>`).join('')}<th class="mods">Cechy</th></tr>
    ${types.map(t => `<tr class="${tcls(t)}"><td class="k"><span class="badge ${tcls(t)}">${tlabel(t)}</span></td>${cols.map(([, , key]) => `<td>${esc(evalF(stat(name, t)[key]))}</td>`).join('')}<td class="mods">${mods(t)}</td></tr>`).join('')}
  </table>`;
  const immune = m.immune.length ? `<div><b>Odporny:</b> ${m.immune.map(c => COND_PL[c] || c).join(', ')}</div>` : '';
  const cardHtml = card ? polishCard(card, name, types) : cardBack();
  /* potwór, który już zagrał w tej rundzie (odkliknięty w kolejności), jest przygaszony */
  const acted = S.phase === 'play' && S.order.some(t => t.k === 'm' && t.id === name && t.done);
  return `<div class="mon ${m.boss ? 'boss' : ''} ${acted ? 'acted' : ''}">
    <div class="mon-head"><img src="assets/mon/${m.img}.png" alt="">
      <div class="nm">${m.pl}<small>poziom ${S.level}${card?.s ? ' · ⟳ tasowanie w nowej rundzie' : ''}</small></div></div>
    <div class="mon-info">${table}${immune ? `<div class="fx">${immune}</div>` : ''}</div>
    <div class="card-col" onclick="openDeck('${name}')" title="Pokaż wszystkie karty z talii">${cardHtml}</div>
  </div>`;
}

/* ---------------- podgląd talii potwora (modal) ---------------- */
/* wszystkie karty talii posortowane po inicjatywie — nie zdradza kolejności dobierania */
function openDeck(name) {
  const m = MONSTERS[name], deck = deckOf(name), cards = MONSTER_DECKS[deck];
  const types = m.boss ? ['boss'] : ['normal', 'elite'];
  const st = S.decks[deck];
  const drawn = st ? new Set(cards.map((_, i) => i).filter(i => i !== st.cur && !st.draw.includes(i))) : new Set();
  const list = cards.map((c, i) => ({ c, i })).sort((a, b) => a.c.i - b.c.i || a.i - b.i);
  const tag = i => st && i === st.cur ? '<span class="dk-tag cur">Aktualna</span>' : drawn.has(i) ? '<span class="dk-tag used">Zagrana</span>' : '<span class="dk-tag">W talii</span>';
  const el = document.createElement('div');
  el.id = 'deckmodal';
  el.innerHTML = `<div class="dk-box" role="dialog" aria-label="Talia: ${esc(m.pl)}">
      <div class="dk-head"><img src="assets/mon/${m.img}.png" alt=""><div class="nm">${esc(m.pl)}<small>${cards.length} kart · posortowane wg inicjatywy</small></div>
        <button class="btn" onclick="closeDeck()">Zamknij ✕</button></div>
      <div class="dk-grid">${list.map(({ c, i }) => `<div class="dk-item ${drawn.has(i) ? 'used' : ''} ${st && i === st.cur ? 'cur' : ''}">${tag(i)}${polishCard(c, name, types)}</div>`).join('')}</div>
    </div>`;
  el.addEventListener('click', e => { if (e.target === el) closeDeck(); });
  closeDeck();
  document.body.appendChild(el);
}
function closeDeck() { document.getElementById('deckmodal')?.remove(); }

/* ---------------- keyboard ---------------- */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('deckmodal')) { closeDeck(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.target.matches('input')) { e.preventDefault(); undo(); return; }
  if (e.target.matches('input, select')) return;
  if (e.key.toLowerCase() === 'm' && S.scen && UI.view === 'full') A.amDraw(1);
});

render();
