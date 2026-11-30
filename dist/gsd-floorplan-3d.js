/* ─────────────────────────────────────────────────────────────────────────────
 * GSD FLOORPLAN 3D — custom Lovelace card (Three.js)
 * A 3D dollhouse of YOUR floor plan. Every device sits where it is in the
 * house and follows its Home Assistant entity live:
 *   lights glow in their real colour/brightness · fans spin at their speed ·
 *   TV screen lights up (tinted per app) · speakers pulse · pump fills the tank ·
 *   leak sensor floods it · motion sensor sweeps · cameras pan/tilt with a view
 *   cone · UPS on battery · AC airflow · door sensors · EV charging …
 *
 * Design your home: Edit card → "Design floor plan". Draw rooms and walls,
 * add doors / windows, drop furniture and devices, pick their entities — or
 * upload a floor-plan image and trace over it. Saved into the card config as
 * `layout:`; export / import it as JSON to share designs.
 *
 * Tap a device (or its label) → toggle it (lights, fans, plugs) or open
 * more-info (sensors, cameras) · long-press → more-info
 * Drag = rotate · two-finger / right-drag = pan · pinch / wheel = zoom
 *
 * Install with HACS (Dashboard → custom repository) or copy dist/ to
 * /config/www/ and add /local/gsd-floorplan-3d.js as a JavaScript module.
 * Three.js (r170) loads from three.module.min.js next to this file, falling
 * back to cdn.jsdelivr.net.
 * ──────────────────────────────────────────────────────────────────────────── */

const VERSION = '13.0.3';
const TAG = 'gsd-floorplan-3d';
const LEGACY_TAGS = ['gsd-floorplan-3d-v12'];
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
let THREE_LOCAL = null;
try { THREE_LOCAL = new URL('./three.module.min.js', import.meta.url).href; } catch (e) { /* not a module URL */ }
const _threeCache = {};
const loadThree = (url) => {
  if (!url || url === 'auto') {
    if (!_threeCache.auto) _threeCache.auto = (THREE_LOCAL ? import(THREE_LOCAL) : Promise.reject(new Error('no local copy'))).catch(() => import(THREE_CDN));
    return _threeCache.auto;
  }
  return _threeCache[url] || (_threeCache[url] = import(url));
};

const deep = (o) => JSON.parse(JSON.stringify(o));

/* ── What can go in a floor plan ───────────────────────────────────────────
 * Every item has: type, id, name, x, y (plan units, 1 = 1 cm by default),
 * rot (degrees clockwise, 0 = its front faces the bottom of the plan),
 * optional elev (metres above the floor) and, for scalable furniture, w × d.
 * Devices take `entity` plus the extra entity fields listed in `subs`.
 *  nf    – which way the 3D model's front faces natively (S/N/E/W)
 *  size  – default footprint [w, d] in cm (w across the front, d front→back)
 *  scale – footprint can be resized in the designer
 *  mount – 'wall': elev = mounting height · 'desk': elev = surface it sits on
 */
const TYPES = {
  // lights
  ceiling_light: { cat: 'Lights', label: 'Ceiling light', icon: '💡', dev: 1, dom: ['light', 'switch'], size: [40, 40], round: 1 },
  wall_light: { cat: 'Lights', label: 'Wall light', icon: '💡', dev: 1, dom: ['light', 'switch'], size: [24, 10], mount: 'wall', elev: 0.85, opts: ['outdoor'] },
  lamp: { cat: 'Lights', label: 'Floor lamp', icon: '🪔', dev: 1, dom: ['light', 'switch'], size: [40, 40], round: 1 },
  curtain: { cat: 'Lights', label: 'Curtain / star lights', icon: '✨', dev: 1, dom: ['switch', 'light'], size: [300, 6], nf: 'W', scale: 'w', snap: 1, opts: ['gap', 'mode'] },
  // climate
  fan: { cat: 'Climate', label: 'Ceiling fan', icon: '🌀', dev: 1, dom: ['fan', 'switch'], size: [120, 120], round: 1 },
  ac: { cat: 'Climate', label: 'Air conditioner', icon: '❄️', dev: 1, dom: ['climate', 'switch'], size: [84, 24], mount: 'wall', elev: 0.78 },
  temp: { cat: 'Sensors', label: 'Temperature sensor', icon: '🌡️', dev: 1, dom: ['sensor'], size: [14, 6], mount: 'wall', elev: 0.8, subs: [['humidity', 'sensor', 'Humidity sensor']] },
  // sensors & security
  motion: { cat: 'Sensors', label: 'Motion sensor', icon: '👁️', dev: 1, dom: ['binary_sensor'], size: [12, 6], mount: 'wall', elev: 0.95, opts: ['link'] },
  contact: { cat: 'Sensors', label: 'Door / window sensor', icon: '🚪', dev: 1, dom: ['binary_sensor'], size: [14, 6], mount: 'wall', elev: 0.9 },
  sensor: { cat: 'Sensors', label: 'Sensor (any value)', icon: '📟', dev: 1, dom: ['sensor', 'binary_sensor'], size: [14, 6], mount: 'wall', elev: 0.8 },
  tank: { cat: 'Sensors', label: 'Overhead water tank', icon: '🛢️', dev: 1, dom: ['binary_sensor'], size: [100, 100], round: 1, subs: [['level', 'sensor', 'Water level (%)']], ent: 'Overflow / leak sensor' },
  camera: { cat: 'Security', label: 'PTZ camera', icon: '📷', dev: 1, dom: ['camera'], size: [20, 20], round: 1, opts: ['heading'],
    subs: [['online', 'binary_sensor', 'Online'], ['motion', 'binary_sensor', 'Motion'], ['left', 'button', 'Move left'], ['right', 'button', 'Move right'],
      ['up', 'button', 'Move up'], ['down', 'button', 'Move down'], ['preset', 'select', 'Preset'], ['angle', 'number', 'Movement angle'],
      ['pan', 'input_number', 'Pan helper'], ['tilt', 'input_number', 'Tilt helper']] },
  // media
  tv: { cat: 'Media', label: 'TV', icon: '📺', dev: 1, dom: ['media_player', 'switch'], size: [108, 6], nf: 'W', back: 1, subs: [['plug', 'switch', 'Power plug (optional)']], ent: 'TV (media player or switch)' },
  firestick: { cat: 'Media', label: 'Streaming stick / box', icon: '📡', dev: 1, dom: ['switch', 'media_player', 'binary_sensor'], size: [12, 12], nf: 'W' },
  speakers: { cat: 'Media', label: 'Speakers (pair)', icon: '🔊', dev: 1, dom: ['switch', 'media_player'], size: [184, 24], nf: 'N', foot: [0, 50, 184, 24] },
  alexa: { cat: 'Media', label: 'Smart speaker', icon: '🔵', dev: 1, dom: ['media_player'], size: [13, 13], round: 1 },
  // power & IT
  plug: { cat: 'Power', label: 'Smart plug', icon: '🔌', dev: 1, dom: ['switch', 'light', 'input_boolean'], size: [10, 6], mount: 'wall', elev: 0.3 },
  ups: { cat: 'Power', label: 'UPS', icon: '🔋', dev: 1, dom: ['sensor'], size: [36, 17], nf: 'E', subs: [['battery', 'sensor', 'Battery %'], ['load', 'sensor', 'Load %'], ['voltage', 'sensor', 'Input voltage']], ent: 'UPS status' },
  nas: { cat: 'Power', label: 'NAS / server', icon: '🗄️', dev: 1, dom: null, size: [24, 20], nf: 'E', mount: 'desk', elev: 0.75 },
  pc: { cat: 'Power', label: 'PC', icon: '🖥️', dev: 1, dom: null, size: [30, 16], nf: 'W', mount: 'desk', elev: 0.75 },
  display: { cat: 'Power', label: 'Monitor / kiosk', icon: '🖥️', dev: 1, dom: null, size: [56, 12], nf: 'E', mount: 'desk', elev: 0.75 },
  motor: { cat: 'Power', label: 'Water pump', icon: '⚙️', dev: 1, dom: ['switch'], size: [30, 30], nf: 'E', subs: [['power', 'sensor', 'Power (W)'], ['overload', 'binary_sensor', 'Overload']], opts: ['route'] },
  ather: { cat: 'Power', label: 'EV scooter + charger', icon: '🛵', dev: 1, dom: ['switch'], size: [16, 4], snap: 1, foot: [95, 56, 190, 64] },
  // furniture
  sofa: { cat: 'Furniture', label: 'Sofa', icon: '🛋️', size: [304, 88], nf: 'N', scale: 1, back: 1 },
  bed: { cat: 'Furniture', label: 'Bed', icon: '🛏️', size: [170, 190], nf: 'W', scale: 1, back: 1 },
  wardrobe: { cat: 'Furniture', label: 'Wardrobe', icon: '🚪', size: [120, 60], scale: 1, back: 1 },
  table: { cat: 'Furniture', label: 'Table', icon: '▭', size: [140, 80], scale: 1 },
  chair: { cat: 'Furniture', label: 'Chair', icon: '🪑', size: [46, 46], scale: 1, nf: 'N' },
  desk: { cat: 'Furniture', label: 'Desk', icon: '🗃️', size: [90, 82], scale: 1, back: 1 },
  tv_unit: { cat: 'Furniture', label: 'TV unit', icon: '▬', size: [136, 26], nf: 'W', scale: 1, back: 1 },
  rug: { cat: 'Furniture', label: 'Rug', icon: '🟦', size: [220, 160], scale: 1 },
  fridge: { cat: 'Kitchen & bath', label: 'Fridge', icon: '🧊', size: [70, 68], back: 1 },
  kitchen: { cat: 'Kitchen & bath', label: 'Kitchen hob counter', icon: '🍳', size: [72, 42], nf: 'E', scale: 1, back: 1 },
  counter: { cat: 'Kitchen & bath', label: 'Wash counter', icon: '🚰', size: [190, 45], scale: 1, back: 1 },
  bathtub: { cat: 'Kitchen & bath', label: 'Bathtub', icon: '🛁', size: [82, 95], scale: 1, back: 1 },
  toilet: { cat: 'Kitchen & bath', label: 'Toilet', icon: '🚽', size: [40, 66], back: 1 },
  stairs: { cat: 'Structure', label: 'Stairs', icon: '🪜', size: [95, 216], nf: 'E', scale: 1 },
  plant: { cat: 'Outdoor & decor', label: 'Plant', icon: '🪴', size: [40, 40], scale: 1, round: 1 },
  shrub: { cat: 'Outdoor & decor', label: 'Shrub', icon: '🌳', size: [60, 60], scale: 1, round: 1 },
  box: { cat: 'Outdoor & decor', label: 'Box (any object)', icon: '⬛', size: [60, 60], scale: 1, opts: ['color', 'height'] },
};
// legacy type names
const TYPE_ALIAS = { wash_counter: 'counter', shrubs: 'shrub', show_lights: 'curtain' };
const NF_BASE = { S: 0, W: Math.PI / 2, E: -Math.PI / 2, N: Math.PI };
const typeOf = (t) => TYPES[TYPE_ALIAS[t] || t] ? (TYPE_ALIAS[t] || t) : null;

// A sample home (no personal data) — what the card shows until you design yours.
const SAMPLE_LAYOUT = {
  name: 'Sample home', scale: 100, wall_height: 1.1, wall_thickness: 10,
  rooms: [
    { name: 'Bedroom', x: 0, y: 0, w: 450, h: 300, floor: 'wood', color: '#8a5a36' },
    { name: 'Kids room', x: 450, y: 0, w: 300, h: 300, floor: 'wood', color: '#93643f' },
    { name: 'Study', x: 750, y: 0, w: 250, h: 300, floor: 'wood', color: '#7d5534' },
    { name: 'Living', x: 0, y: 300, w: 550, h: 500, floor: 'tile', color: '#d5c9b3', tile: 100, grout: '#c3b7a0' },
    { name: 'Kitchen', x: 550, y: 300, w: 250, h: 250, floor: 'tile', color: '#d3c7b1', tile: 60, grout: '#c1b59f' },
    { name: 'Bath', x: 800, y: 300, w: 200, h: 250, floor: 'tile', color: '#bdb4a6', tile: 30, grout: '#a9a092' },
    { name: 'Dining', x: 550, y: 550, w: 450, h: 250, floor: 'tile', color: '#d5c9b3', tile: 100, grout: '#c3b7a0' },
    { name: 'Porch', x: 0, y: 800, w: 400, h: 150, floor: 'tile', color: '#9a9a96', tile: 50, grout: '#8a8a86' },
    { name: 'Garden', x: 400, y: 800, w: 600, h: 150, floor: 'grass', color: '#4f8a3a' },
  ],
  walls: [
    [0, 0, 1000, 0], [1000, 0, 1000, 800], [1000, 800, 0, 800], [0, 800, 0, 0],
    [0, 300, 1000, 300], [450, 0, 450, 300], [750, 0, 750, 300],
    [550, 300, 550, 800], [800, 300, 800, 550], [550, 550, 1000, 550],
  ],
  openings: [
    { type: 'door', x: 250, y: 800, w: 100 }, { type: 'door', x: 330, y: 300, w: 90 }, { type: 'door', x: 600, y: 300, w: 90 },
    { type: 'door', x: 870, y: 300, w: 90 }, { type: 'door', x: 550, y: 420, w: 100 }, { type: 'door', x: 550, y: 690, w: 140 },
    { type: 'door', x: 660, y: 550, w: 90 }, { type: 'door', x: 900, y: 550, w: 80 },
    { type: 'window', x: 200, y: 0, w: 150 }, { type: 'window', x: 600, y: 0, w: 120 }, { type: 'window', x: 875, y: 0, w: 100 },
    { type: 'window', x: 0, y: 560, w: 160 }, { type: 'window', x: 1000, y: 420, w: 60 }, { type: 'window', x: 1000, y: 680, w: 120 },
  ],
  items: [
    { type: 'bed', id: 'bed', x: 225, y: 103 },
    { type: 'wardrobe', id: 'wardrobe', x: 36, y: 225, rot: 270, w: 110, d: 56 },
    { type: 'bed', id: 'kids_bed', x: 600, y: 103, w: 120 },
    { type: 'desk', id: 'desk', x: 875, y: 52, w: 140, d: 70 },
    { type: 'chair', id: 'desk_chair', x: 875, y: 125 },
    { type: 'sofa', id: 'sofa', x: 260, y: 735, rot: 180, w: 250 },
    { type: 'rug', id: 'rug', x: 260, y: 560 },
    { type: 'tv_unit', id: 'tv_unit', x: 260, y: 322, rot: 0 },
    { type: 'kitchen', id: 'hob', x: 640, y: 326, rot: 0 },
    { type: 'fridge', id: 'fridge', x: 755, y: 340 },
    { type: 'table', id: 'dining_table', x: 780, y: 680, w: 160, d: 90 },
    { type: 'chair', id: 'chair_1', x: 735, y: 615, rot: 0 }, { type: 'chair', id: 'chair_2', x: 825, y: 615, rot: 0 },
    { type: 'chair', id: 'chair_3', x: 735, y: 745, rot: 180 }, { type: 'chair', id: 'chair_4', x: 825, y: 745, rot: 180 },
    { type: 'toilet', id: 'toilet', x: 966, y: 505, rot: 90 },
    { type: 'counter', id: 'basin', x: 860, y: 330, w: 90 },
    { type: 'plant', id: 'plant', x: 510, y: 340 },
    { type: 'shrub', id: 'shrub_1', x: 940, y: 885 }, { type: 'shrub', id: 'shrub_2', x: 470, y: 900, w: 46 },
    { type: 'ceiling_light', id: 'bedroom_light', name: 'Bedroom light', x: 150, y: 150 },
    { type: 'fan', id: 'bedroom_fan', name: 'Bedroom fan', x: 300, y: 150 },
    { type: 'ac', id: 'bedroom_ac', name: 'Bedroom AC', x: 225, y: 288, rot: 180 },
    { type: 'ceiling_light', id: 'kids_light', name: 'Kids room light', x: 600, y: 210 },
    { type: 'ceiling_light', id: 'study_light', name: 'Study light', x: 875, y: 180 },
    { type: 'pc', id: 'pc', name: 'PC', x: 925, y: 50, rot: 0 },
    { type: 'display', id: 'monitor', name: 'Monitor', x: 868, y: 42, rot: 0 },
    { type: 'ceiling_light', id: 'living_light', name: 'Living light', x: 260, y: 520 },
    { type: 'fan', id: 'living_fan', name: 'Living fan', x: 260, y: 640 },
    { type: 'tv', id: 'tv', name: 'TV', x: 260, y: 322, rot: 0 },
    { type: 'lamp', id: 'floor_lamp', name: 'Floor lamp', x: 60, y: 745 },
    { type: 'temp', id: 'living_temp', name: 'Temperature', x: 544, y: 600, rot: 90 },
    { type: 'alexa', id: 'smart_speaker', name: 'Smart speaker', x: 310, y: 322, elev: 0.42 },
    { type: 'ceiling_light', id: 'kitchen_light', name: 'Kitchen light', x: 675, y: 440 },
    { type: 'wall_light', id: 'bath_light', name: 'Bath light', x: 830, y: 544, rot: 180 },
    { type: 'motion', id: 'bath_motion', name: 'Bath motion', x: 960, y: 306, rot: 0, link: 'bath_light' },
    { type: 'ceiling_light', id: 'dining_light', name: 'Dining light', x: 780, y: 680 },
    { type: 'plug', id: 'plug', name: 'Smart plug', x: 420, y: 794, rot: 180 },
    { type: 'contact', id: 'front_door', name: 'Front door', x: 312, y: 806, rot: 0 },
    { type: 'wall_light', id: 'porch_light', name: 'Porch light', x: 120, y: 806, rot: 0, outdoor: true },
    { type: 'camera', id: 'camera', name: 'Camera', x: 60, y: 900, heading: 60 },
  ],
};

const BLANK_LAYOUT = { name: 'My home', scale: 100, wall_height: 1.1, wall_thickness: 10,
  rooms: [{ name: 'Room', x: 0, y: 0, w: 500, h: 400, floor: 'tile', color: '#d5c9b3', tile: 60, grout: '#c3b7a0' }],
  walls: [[0, 0, 500, 0], [500, 0, 500, 400], [500, 400, 0, 400], [0, 400, 0, 0]], openings: [{ type: 'door', x: 250, y: 400, w: 90 }], items: [] };

// Home Assistant reads YAML 1.1, where a bare `y` means "yes": `y: 50` arrives
// as { true: 50 }. Put it back (also `n` → false, though the plan doesn't use n).
function fixYaml11(L) {
  const fix = (o) => { if (o && typeof o === 'object' && !Array.isArray(o) && o.y == null && o['true'] != null) { o.y = o['true']; delete o['true']; } return o; };
  for (const k of ['rooms', 'openings', 'items']) if (Array.isArray(L[k])) L[k].forEach(fix);
  fix(L.image);
  return L;
}

// Normalise a layout from the config: defaults, ids, legacy names.
function normLayout(src) {
  const L = fixYaml11(Object.assign({ scale: 100, wall_height: 1.1, wall_thickness: 10, rooms: [], walls: [], openings: [], items: [] }, deep(src || SAMPLE_LAYOUT)));
  L.scale = +L.scale > 0 ? +L.scale : 100;
  L.rooms = (L.rooms || []).filter((r) => r && (Array.isArray(r.points) ? r.points.length >= 3 : r.w > 0 && r.h > 0));
  L.walls = (L.walls || []).map((w) => (Array.isArray(w) ? w : [w.x1, w.y1, w.x2, w.y2]).map(Number)).filter((w) => w.length === 4 && w.every((n) => !isNaN(n)));
  L.openings = (L.openings || []).filter((o) => o && !isNaN(+o.x) && !isNaN(+o.y));
  const used = {};
  L.items = (L.items || []).filter((it) => it && typeOf(it.type)).map((it) => {
    const t = typeOf(it.type); const m = TYPES[t];
    const o = Object.assign({}, it, { type: t, x: +it.x || 0, y: +it.y || 0, rot: +it.rot || 0 });
    let id = String(it.id || t).replace(/[^a-zA-Z0-9_]/g, '_');
    if (used[id]) { let n = 2; while (used[id + '_' + n]) n++; id = id + '_' + n; }
    used[id] = 1; o.id = id;
    if (!o.name) o.name = m.label;
    return o;
  });
  return L;
}

// Bounding box of the plan (rooms, walls, image; items if nothing else).
function layoutBounds(L) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const r of L.rooms) { if (r.points) r.points.forEach((p) => add(p[0], p[1])); else { add(r.x, r.y); add(r.x + r.w, r.y + r.h); } }
  for (const w of L.walls) { add(w[0], w[1]); add(w[2], w[3]); }
  if (L.image && L.image.url && L.image.show3d) { add(L.image.x || 0, L.image.y || 0); add((L.image.x || 0) + (L.image.w || 0), (L.image.y || 0) + (L.image.h || 0)); }
  if (!isFinite(x0)) for (const it of L.items) { add(it.x - 50, it.y - 50); add(it.x + 50, it.y + 50); }
  if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = 500; y1 = 400; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

// Walls around every room, with shared edges merged (designer: "Walls from rooms").
function wallsFromRooms(rooms) {
  const segs = [];
  for (const r of rooms) {
    const pts = r.points ? r.points : [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
    for (let i = 0; i < pts.length; i++) segs.push([pts[i][0], pts[i][1], pts[(i + 1) % pts.length][0], pts[(i + 1) % pts.length][1]]);
  }
  // group collinear axis-aligned segments and union their intervals
  const groups = {}; const other = [];
  for (const s of segs) {
    if (Math.abs(s[1] - s[3]) < 0.5) { const k = 'h' + Math.round(s[1]); (groups[k] = groups[k] || []).push([Math.min(s[0], s[2]), Math.max(s[0], s[2])]); }
    else if (Math.abs(s[0] - s[2]) < 0.5) { const k = 'v' + Math.round(s[0]); (groups[k] = groups[k] || []).push([Math.min(s[1], s[3]), Math.max(s[1], s[3])]); }
    else other.push(s);
  }
  const out = [];
  for (const k in groups) {
    const iv = groups[k].sort((a, b) => a[0] - b[0]); const c = +k.slice(1);
    let [a, b] = iv[0];
    const flush = () => out.push(k[0] === 'h' ? [a, c, b, c] : [c, a, c, b]);
    for (let i = 1; i < iv.length; i++) { if (iv[i][0] <= b + 0.5) b = Math.max(b, iv[i][1]); else { flush(); [a, b] = iv[i]; } }
    flush();
  }
  const key = (s) => [s[0], s[1], s[2], s[3]].map(Math.round).join(',');
  const seen = new Set();
  for (const s of other) { const k1 = key(s), k2 = key([s[2], s[3], s[0], s[1]]); if (seen.has(k1) || seen.has(k2)) continue; seen.add(k1); out.push(s); }
  return out;
}

const CARD_DEFAULTS = {
  title: 'Home', height: 560, three_url: 'auto',
  background: 'navy', labels: 'all', night_mode: 'auto', day_brightness: 0.55, camera_cone_opacity: 0.2,
  show_lights_mode: 'running', shadows: false, pixel_ratio: 1.5,
  fit: 'contain', margin: 14, max_crop: 0.25, zoom: 1, mobile_aspect: 1.15, remember_view: 'browser',
  ptz_step: 15, switch_script: null,
};
const DEFAULT_ENTITIES = { master: null, sun: 'sun.sun' };

const BACKGROUNDS = {
  auto: 'var(--ha-card-background, var(--card-background-color, #0a1628))',
  transparent: 'transparent',
  navy: '#0a1628',
  midnight: '#05070b',
  graphite: 'linear-gradient(170deg, #2c2f34 0%, #1c1e21 100%)',
  slate: 'linear-gradient(170deg, #1e293b 0%, #0f172a 100%)',
};
const BG_ORDER = ['auto', 'transparent', 'navy', 'midnight', 'graphite', 'slate'];

const kelvinToRgb = (k) => {
  const t = k / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.12; b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04; }
  else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.12 * Math.pow(t - 60, -0.0755); b = 255; }
  const c = (v) => Math.max(0, Math.min(255, v)) / 255;
  return [c(r), c(g), c(b)];
};

class GsdFloorplan3d extends HTMLElement {
  static getStubConfig() { return { height: 560 }; }
  getCardSize() { return Math.ceil((this._cfg?.height || 560) / 50); }
  getGridOptions() { return this._cfg && this._cfg.height === 'fill' ? { columns: 12, rows: 8, min_rows: 4 } : { columns: 12, rows: 'auto' }; }

  setConfig(config) {
    this._cfg = Object.assign({}, CARD_DEFAULTS, config || {});
    this._layout = normLayout(this._cfg.layout);
    this._items = this._layout.items;
    // entity map: <id> = main entity, <id>_<sub> = extra entities (camera_left …);
    // a top-level `entities:` map (same keys) overrides what the layout says.
    const ent = Object.assign({}, DEFAULT_ENTITIES);
    for (const it of this._items) {
      const m = TYPES[it.type];
      if (it.entity) ent[it.id] = it.entity;
      for (const [sub] of m.subs || []) if (it[sub]) ent[it.id + '_' + sub] = it[sub];
    }
    this._ent = Object.assign(ent, (config && config.entities) || {});
    // demo: the sample home (or demo: true) shows made-up states for devices
    // without an entity, so you can see — and tap — what the card does
    this._demo = this._cfg.demo === true || (this._cfg.demo !== false && !this._cfg.layout);
    this._demoSt = this._demo ? this._makeDemo(this._demoSt) : {};
    this._labelMode = this._cfg.labels;
    this._ptzLocal = this._ptzLocal || {};
    const sig = this._modelSig();
    if (this._root) {
      const ttl = this.shadowRoot && this.shadowRoot.querySelector('.ttl');
      if (ttl) ttl.textContent = this._titleText();
      this._applySize(); this._applyBg();
      if (this._built) {
        for (const it of this._items) {   // renamed devices: just relabel
          const dv = this._dev[it.id];
          if (dv && dv.def.name !== it.name) { dv.def.name = it.name; const n = dv.el && dv.el.querySelector('.n'); if (n) n.textContent = it.name; dv.lw = 0; }
        }
        this._framePts = null; this._startMatch(); this._resize(); this._applyStates(true);
        // the editor changed what the model contains → rebuild it (debounced)
        if (this._builtSig !== undefined && sig !== this._builtSig) { clearTimeout(this._rbT); this._rbT = setTimeout(() => this._rebuild(), 250); }
      }
    }
  }

  static getConfigElement() { return document.createElement(TAG + '-editor'); }

  _titleText() { return '◈ ' + this._cfg.title + (!this._cfg.layout ? ' · sample' : this._demo ? ' · demo' : ''); }

  _makeDemo(prev) {
    const st = {}, on = (a) => ({ state: 'on', attributes: a || {} }), off = { state: 'off', attributes: {} };
    let nl = 0, nf = 0;
    for (const it of this._items) {
      if (this._ent[it.id]) continue;
      const k = it.id;
      switch (it.type) {
        case 'ceiling_light': case 'wall_light': case 'lamp': {
          const i = nl++;
          st[k] = i % 3 === 2 ? off : on({ brightness: 150 + (i * 37) % 100, color_mode: 'rgb', rgb_color: it.outdoor ? [255, 214, 160] : i % 4 === 3 ? [140, 170, 255] : [255, 196, 137] });
          break;
        }
        case 'fan': st[k] = nf++ === 0 ? on({ percentage: 66 }) : off; break;
        case 'tv': case 'curtain': case 'speakers': case 'firestick': case 'plug': case 'display': case 'nas': case 'pc': st[k] = on(); break;
        case 'ather': st[k] = on(); break;
        case 'alexa': st[k] = { state: 'playing', attributes: {} }; break;
        case 'ac': st[k] = { state: 'cool', attributes: { temperature: 24, current_temperature: 27 } }; break;
        case 'temp': st[k] = { state: '27.4', attributes: {} }; st[k + '_humidity'] = { state: '58', attributes: {} }; break;
        case 'sensor': st[k] = { state: '412', attributes: { unit_of_measurement: 'W' } }; break;
        case 'motion': case 'contact': st[k] = off; break;
        case 'tank': st[k] = off; st[k + '_level'] = { state: '72', attributes: {} }; break;
        case 'motor': st[k] = off; break;
        case 'camera': st[k] = { state: 'streaming', attributes: {} }; st[k + '_online'] = on(); break;
        case 'ups': st[k] = { state: 'Online', attributes: {} }; st[k + '_battery'] = { state: '100', attributes: {} }; st[k + '_load'] = { state: '18', attributes: {} }; break;
      }
    }
    // keep what was toggled before (setConfig runs again in the editor)
    if (prev) for (const k in prev) if (st[k]) st[k] = prev[k];
    return st;
  }

  _show(key) { return !(this._cfg.assets && this._cfg.assets[key] === false); }

  _modelSig() {
    const c = this._cfg;
    // entities don't change the model; everything else in the layout does
    const geo = Object.assign({}, this._layout, { items: this._items.map((it) => { const o = Object.assign({}, it); delete o.entity; delete o.name; for (const [s] of TYPES[it.type].subs || []) delete o[s]; return o; }) });
    return JSON.stringify([geo, c.assets || {}, c.shadows, c.three_url, c.show_lights_mode, c.pixel_ratio, c.camera_cone_opacity]);
  }

  // Plan units → world metres, centred on the plan.
  _P(x, y) { const b = this._bounds, s = this._layout.scale; return [(x - b.cx) / s, (y - b.cy) / s]; }
  _m(units) { return units / this._layout.scale; }   // plan units → metres

  // Tear the scene down and build it again (asset / layout changes from the editor).
  _rebuild() {
    if (!this._built) return;
    this._stop(); clearInterval(this._matchT);
    if (this._ro) this._ro.disconnect();
    if (this._io) this._io.disconnect();
    if (this._unsubPreset) { try { this._unsubPreset(); } catch (e) { /* gone */ } this._unsubPreset = null; }
    if (this._scene) this._scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    Object.values(this._mats || {}).forEach((m) => m.dispose());
    if (this._renderer) { this._renderer.dispose(); try { this._renderer.forceContextLoss(); } catch (e) { /* ignore */ } }
    this._built = false; this._initing = false; this._framePts = null; this._links = []; this._gt = null;
    this._sig = null; this._matchEl = null; this._matched = false; this._raf = null; this._dev = {}; this._hit = [];
    this._init();
  }

  _applySize() {
    const fill = this._cfg.height === 'fill';
    this.style.height = fill ? '100%' : '';
    this._cardEl.style.height = fill ? '100%' : '';
    if (this._matched) return;                       // match_height is in charge
    if (fill) { this._root.style.height = '100%'; return; }
    let h = parseInt(this._cfg.height, 10) || 560;
    // phones: no taller than the card is wide × mobile_aspect, so it fits like other cards
    const w = this._root.clientWidth || this.clientWidth;
    if (w && w < 560 && this._cfg.mobile_aspect !== false) h = Math.min(h, Math.round(w * (+this._cfg.mobile_aspect || 1.15)));
    if (this._root.style.height !== h + 'px') this._root.style.height = h + 'px';
  }

  _applyBg() {
    const cfgBg = this._cfg.background;
    let bg = cfgBg;
    try { const st = JSON.parse(localStorage.getItem('gsd-fp3d-bg') || 'null'); if (st && st.cfg === cfgBg) bg = st.v; } catch (e) { /* no storage */ }
    this._bg = bg;
    const tr = bg === 'transparent';
    this._cardEl.style.background = BACKGROUNDS[bg] || bg;
    this._cardEl.style.border = tr ? 'none' : '';
    this._cardEl.style.boxShadow = tr ? 'none' : '';
  }

  _cycleBg() {
    const nx = BG_ORDER[(BG_ORDER.indexOf(this._bg) + 1) % BG_ORDER.length];
    try { localStorage.setItem('gsd-fp3d-bg', JSON.stringify({ cfg: this._cfg.background, v: nx })); } catch (e) { /* no storage */ }
    this._applyBg();
    this._toast('Background: ' + nx + ' · this screen only');
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) { this._init(); return; }
    this._applyStates();
  }

  connectedCallback() { if (this._built) { this._start(); this._startMatch(); this._subscribePresets(); } }
  disconnectedCallback() { this._stop(); clearInterval(this._matchT); if (this._unsubPreset) { try { this._unsubPreset(); } catch (e) { /* gone */ } this._unsubPreset = null; } }

  // ───────────────────────────────────────────── DOM shell
  _init() {
    if (this._initing) return;
    this._initing = true;
    const sr = this.shadowRoot || this.attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <style>
        :host { display: block; }
        ha-card, .card { display: block; position: relative; overflow: hidden; border-radius: 22px; background: #0a1628; box-sizing: border-box;
          border: 1px solid rgba(255,255,255,0.08); box-shadow: 0 10px 32px rgba(0,0,0,0.45); }
        .wrap { position: relative; width: 100%; min-height: 240px; }
        canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
        .hud { position: absolute; left: 0; right: 0; top: 0; display: flex; align-items: center; justify-content: space-between;
          padding: 12px 14px; pointer-events: none; font-family: 'IBM Plex Mono', ui-monospace, monospace; }
        .ttl { font-size: 10px; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: rgba(255,255,255,0.85);
          pointer-events: auto; cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent; text-shadow: 0 1px 3px rgba(0,0,0,0.6); }
        .chips { display: flex; gap: 6px; pointer-events: auto; }
        .chip { font: 600 9px/1 'IBM Plex Mono', ui-monospace, monospace; letter-spacing: 0.08em; text-transform: uppercase;
          padding: 6px 9px; border-radius: 999px; color: rgba(255,255,255,0.78); background: rgba(10,22,40,0.72);
          border: 1px solid rgba(255,255,255,0.14); cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent; }
        .chip.on { color: #fff; border-color: rgba(255,59,59,0.7); box-shadow: 0 0 10px rgba(255,59,59,0.35); }
        .chip.off { color: rgba(255,255,255,0.5); }
        .chip:active { transform: scale(0.95); }
        .labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
        .lbl { position: absolute; left: 0; top: 0; white-space: nowrap; pointer-events: auto; box-sizing: border-box;
          display: flex; align-items: center; gap: 5px; padding: 3px 7px 3px 5px; border-radius: 999px; cursor: pointer;
          font: 600 9px/1.1 -apple-system, 'SF Pro Text', 'Segoe UI', sans-serif; letter-spacing: 0.02em;
          color: rgba(255,255,255,0.88); background: rgba(10,22,40,0.66); border: 1px solid rgba(255,255,255,0.12);
          transition: opacity 0.25s, border-color 0.25s; user-select: none; -webkit-tap-highlight-color: transparent; will-change: transform; }
        .lbl .d { width: 6px; height: 6px; border-radius: 50%; background: rgba(255,255,255,0.25); flex: 0 0 6px; }
        .lbl .s { color: rgba(255,255,255,0.55); font-weight: 500; }
        .lbl.act { border-color: rgba(var(--c),0.65); }
        .lbl.act .d { background: rgb(var(--c)); box-shadow: 0 0 6px rgb(var(--c)); }
        .lbl.act .s { color: rgb(var(--c)); }
        .lbl.alarm { background: rgba(120,10,10,0.85); border-color: #ff4a4a; animation: blink 0.8s infinite; }
        .lbl.nl { opacity: 0.38; }
        .lbl.lock .s::after { content: ' 🔒'; }
        .lbl.hide { display: none; }
        .lbl.mini { width: 13px; height: 13px; padding: 0; gap: 0; justify-content: center; border-radius: 50%; }
        .lbl.mini .n, .lbl.mini .s { display: none; }
        .lbl.mini .d { width: 5px; height: 5px; flex-basis: 5px; }
        @keyframes blink { 50% { opacity: 0.55; } }
        .wrap.narrow .hud { padding: 9px 9px; }
        .wrap.narrow .ttl { font-size: 9px; letter-spacing: 0.1em; }
        .wrap.narrow .chips { gap: 4px; }
        .wrap.narrow .chip { padding: 5px 7px; font-size: 8px; letter-spacing: 0.04em; }
        .wrap.narrow .lbl { font-size: 8px; padding: 2px 6px 2px 4px; gap: 4px; }
        .toast { white-space: pre-line; position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%) translateY(20px); opacity: 0; width: max-content; max-width: calc(100% - 28px); box-sizing: border-box; text-align: center;
          padding: 8px 14px; border-radius: 14px; background: rgba(10,22,40,0.92); border: 1px solid rgba(255,255,255,0.18);
          color: #fff; font: 600 11px/1.4 -apple-system, 'Segoe UI', sans-serif; transition: all 0.25s; pointer-events: none; }
        .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
        .msg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: rgba(255,255,255,0.6);
          font: 500 12px 'IBM Plex Mono', monospace; padding: 20px; text-align: center; }
      </style>
      <ha-card class="card"><div class="wrap">
        <div class="msg">Loading 3D…</div>
        <div class="labels"></div>
        <div class="hud"><span class="ttl"></span>
          <div class="chips">
            <span class="chip" data-a="master">Master</span>
            <span class="chip" data-a="view">Top</span>
            <span class="chip" data-a="labels">Labels</span>
            <span class="chip" data-a="fit" title="Fit the plan to the card">⤢ Fit</span>
          </div></div>
        <div class="toast"></div>
      </div></ha-card>`;
    this._root = sr.querySelector('.wrap');
    this._cardEl = sr.querySelector('ha-card');
    this._applySize();
    this._applyBg();
    this._labelsEl = sr.querySelector('.labels');
    this._toastEl = sr.querySelector('.toast');
    this._msgEl = sr.querySelector('.msg');
    sr.querySelector('.ttl').textContent = this._titleText();
    sr.querySelector('.ttl').addEventListener('click', (e) => { e.stopPropagation(); this._cycleBg(); });
    sr.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', (e) => { e.stopPropagation(); this._chip(c.dataset.a, c); }));
    this._chipEls = {};
    sr.querySelectorAll('.chip').forEach((c) => (this._chipEls[c.dataset.a] = c));

    // never fail silently: whatever goes wrong is written on the card
    const fail = (what, err) => {
      console.error('gsd-floorplan-3d v' + VERSION + ': ' + what, err);
      this._msgEl.textContent = what + ' — ' + ((err && err.message) || err) + ' (card v' + VERSION + ')';
      if (!this._msgEl.isConnected) this._root.appendChild(this._msgEl);
      this._initing = false;
    };
    const url = this._cfg.three_url || 'auto';
    const timeout = new Promise((res, rej) => setTimeout(() => rej(new Error('timed out after 25 s')), 25000));
    Promise.race([loadThree(url), timeout]).then((THREE) => {
      this.T = THREE;
      try {
        this._build();
        this._builtSig = this._modelSig();
        this._built = true;
        this._msgEl.remove();
        this._applyStates(true);
        this._subscribePresets();
        if (this.isConnected) this._start();
      } catch (err) { fail('Could not build the 3D model', err); }
    }).catch((err) => fail('Could not load Three.js (' + (url === 'auto' ? 'three.module.min.js next to the card, then cdn.jsdelivr.net' : url) + ')', err));
  }

  // ───────────────────────────────────────────── scene
  _build() {
    const T = this.T;
    const r = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setClearColor(0x000000, 0);   // the card's CSS background shows through
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this._cfg.pixel_ratio || 1.5));
    r.outputColorSpace = T.SRGBColorSpace;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.95;
    if (this._cfg.shadows) { r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; }
    this._renderer = r;
    this._root.insertBefore(r.domElement, this._root.firstChild);

    const scene = new T.Scene();
    this._scene = scene;

    // plan geometry
    const L = this._layout;
    this._bounds = layoutBounds(L);
    this.WH = Math.max(0.3, Math.min(3, +L.wall_height || 1.1));   // cut-away wall height
    this.CEIL = this.WH + 0.3;                                       // ceiling fixtures float here
    this.TB = this.WH + 0.15;                                        // overhead tank stand height
    this.TH = 0.85;
    this._half = [this._m(this._bounds.w) / 2, this._m(this._bounds.h) / 2];

    this._cam = new T.PerspectiveCamera(38, 1, 0.1, 100);
    this._orbit = { target: new T.Vector3(0, 0, 0.25), theta: 0.0, phi: 0.82, radius: 13 };
    this._home = { theta: 0.0, phi: 0.82, radius: 13, target: new T.Vector3(0, 0, 0.25) };
    this._topV = { theta: 0.0, phi: 0.02, radius: 13, target: new T.Vector3(0, 0, 0) };
    this._goal = null;

    this._hemi = new T.HemisphereLight('#dfe9ff', '#2a2218', 1.2);
    scene.add(this._hemi);
    this._sunL = new T.DirectionalLight('#fff4e0', 1.3);
    this._sunL.position.set(-6, 10, 7);
    if (this._cfg.shadows) {
      this._sunL.castShadow = true; this._sunL.shadow.mapSize.set(1024, 1024);
      const sc = this._sunL.shadow.camera, e = Math.max(this._half[0], this._half[1]) + 1.5; sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e;
    }
    scene.add(this._sunL);

    this._mats = {};
    this._buildFloors();
    this._buildWalls();

    this._dev = {};
    this._hit = [];
    this._cams = [];
    for (const it of this._items) {
      if (!this._show(it.id)) continue;
      try { if (TYPES[it.type].dev) this._buildDevice(this._devDef(it)); else this._buildFurniture(it); }
      catch (err) { console.warn('gsd-floorplan-3d: could not build', it.id, err); }
    }
    this._links = [];
    for (const it of this._items) if (it.type === 'motion' && it.link && this._dev[it.id]) this._buildMotionLink(it.id, it.link);
    this._buildLabels();

    this._ray = new T.Raycaster();
    this._clock = new T.Clock();
    this._bindInput();
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this._root);
    this._io = new IntersectionObserver((es) => { this._visible = es[0].isIntersecting; if (this._visible) this._kick(); });
    this._io.observe(this._root);
    this._visible = true;
    this._resize();
    this._updateCam();
    this._loadView();
    this._startMatch();
  }

  _mat(color, o) {
    const key = color + JSON.stringify(o || {});
    if (!this._mats[key]) this._mats[key] = new this.T.MeshStandardMaterial(Object.assign({ color, roughness: 0.85, metalness: 0.02 }, o || {}));
    return this._mats[key];
  }

  _box(w, h, d, mat, x, y, z, parent) {
    const m = new this.T.Mesh(new this.T.BoxGeometry(w, h, d), typeof mat === 'string' ? this._mat(mat) : mat);
    m.position.set(x, y, z);
    if (this._cfg.shadows) { m.castShadow = true; m.receiveShadow = true; }
    (parent || this._scene).add(m);
    return m;
  }

  _cyl(rt, rb, h, mat, x, y, z, parent, seg) {
    const m = new this.T.Mesh(new this.T.CylinderGeometry(rt, rb, h, seg || 20), typeof mat === 'string' ? this._mat(mat) : mat);
    m.position.set(x, y, z);
    (parent || this._scene).add(m);
    return m;
  }

  _canvasTex(w, h, draw, rx, ry) {
    const T = this.T;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(rx || 1, ry || 1);
    t.anisotropy = 4;
    return t;
  }

  _floorTex(f, wM, dM) {
    const tile = this._m(+f.tile || 100) || 1;
    if (f.floor === 'wood') {
      const base = new this.T.Color(f.color || '#8a5a36');
      const [r0, g0, b0] = [base.r * 255, base.g * 255, base.b * 255];
      return this._canvasTex(256, 256, (g, W, H) => {
        for (let i = 0; i < 8; i++) {
          const shade = 0.85 + ((i * 37) % 11) / 40;
          g.fillStyle = `rgb(${Math.round(r0 * shade)},${Math.round(g0 * shade)},${Math.round(b0 * shade)})`;
          g.fillRect(0, i * 32, W, 32);
          g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, i * 32, W, 1.5);
          g.fillRect(((i * 97) % 200) + 20, i * 32, 1.5, 32);
        }
        g.globalAlpha = 0.08; g.strokeStyle = '#000';
        for (let k = 0; k < 40; k++) { g.beginPath(); const y = (k * 61) % H; g.moveTo(0, y); g.bezierCurveTo(80, y + 3, 160, y - 3, W, y + 1); g.stroke(); }
      }, wM / 1.2, dM / 1.2);
    }
    if (f.floor === 'grass') {
      return this._canvasTex(128, 128, (g, W, H) => {
        g.fillStyle = f.color || '#4f8a3a'; g.fillRect(0, 0, W, H);
        for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${30 + (k % 50)},${100 + (k * 7) % 60},${30 + (k % 20)},0.5)`; g.fillRect((k * 53) % W, (k * 29) % H, 1.5, 2.5); }
      }, wM, dM);
    }
    if (f.floor === 'carpet') {
      return this._canvasTex(128, 128, (g, W, H) => {
        g.fillStyle = f.color || '#5d6b7d'; g.fillRect(0, 0, W, H);
        for (let k = 0; k < 1400; k++) { g.fillStyle = k % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)'; g.fillRect((k * 37) % W, (k * 53) % H, 1, 1); }
      }, wM / 0.5, dM / 0.5);
    }
    if (f.floor === 'plain') return null;
    return this._canvasTex(128, 128, (g, W, H) => {
      g.fillStyle = f.color || '#d5c9b3'; g.fillRect(0, 0, W, H);
      g.fillStyle = f.grout || 'rgba(0,0,0,0.12)'; g.fillRect(0, 0, W, 2); g.fillRect(0, 0, 2, H);
    }, wM / tile, dM / tile);
  }

  _buildFloors() {
    const T = this.T, L = this._layout, b = this._bounds;
    // base slab under the whole plan
    const pad = 0.15;
    this._box(this._m(b.w) + 2 * pad, 0.12, this._m(b.h) + 2 * pad, '#141c28', 0, -0.07, 0);
    for (const f of L.rooms) {
      const pts = f.points ? f.points : [[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.h], [f.x, f.y + f.h]];
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const mx = Math.min(...xs), my = Math.min(...ys);
      const wM = this._m(Math.max(...xs) - mx), dM = this._m(Math.max(...ys) - my);
      // shape in room-local metres (from its top-left corner); UVs 0..1 across the room
      const sh = new T.Shape();
      pts.forEach((p, i) => { const u = this._m(p[0] - mx), v = -this._m(p[1] - my); if (i) sh.lineTo(u, v); else sh.moveTo(u, v); });
      const geo = new T.ShapeGeometry(sh);
      const uv = geo.attributes.uv, pos = geo.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / (wM || 1), 1 + pos.getY(i) / (dM || 1));
      const tex = this._floorTex(f, wM, dM);
      const mat = new T.MeshStandardMaterial({ color: tex ? '#ffffff' : (f.color || '#d5c9b3'), map: tex, roughness: f.floor === 'wood' ? 0.6 : 0.9 });
      const m = new T.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      const [x0, z0] = this._P(mx, my);
      m.position.set(x0, 0, z0);
      if (this._cfg.shadows) m.receiveShadow = true;
      this._scene.add(m);
    }
    // uploaded floor-plan image laid on the floor
    const im = L.image;
    if (im && im.url && im.show3d) {
      const [x0, z0] = this._P(im.x || 0, im.y || 0);
      const w = this._m(im.w || 1000), d = this._m(im.h || 1000);
      const mat = new T.MeshBasicMaterial({ transparent: true, opacity: im.opacity3d != null ? +im.opacity3d : 1, depthWrite: false, toneMapped: false });
      new T.TextureLoader().load(im.url, (tx) => { tx.colorSpace = T.SRGBColorSpace; mat.map = tx; mat.needsUpdate = true; this._kick(); });
      const m = new T.Mesh(new T.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2; m.position.set(x0 + w / 2, L.rooms.length ? 0.004 : 0.001, z0 + d / 2); m.renderOrder = 1;
      this._scene.add(m);
    }
  }

  _buildWalls() {
    const T = this.T, L = this._layout, WH = this.WH;
    const wallMat = this._mat('#d6d0c6', { roughness: 0.9 });
    const capMat = this._mat('#1d2129', { roughness: 0.6 });
    const glass = new T.MeshStandardMaterial({ color: '#9fc7e8', transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.1, depthWrite: false });
    const frame = this._mat('#e9e6df', { roughness: 0.5 });
    const t = this._m(+L.wall_thickness || 10);
    const SILL = Math.min(0.6, WH * 0.55);
    const piece = (x1, z1, x2, z2, y0, h, mat, ext0, ext1) => {
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz); if (len < 1e-4) return;
      const ux = dx / len, uz = dz / len;
      const a = -ext0, b = len + ext1, L2 = b - a;
      const cx = x1 + ux * (a + L2 / 2), cz = z1 + uz * (a + L2 / 2);
      const m = this._box(L2, h, t, mat, cx, y0 + h / 2, cz); m.rotation.y = -Math.atan2(dz, dx);
      return m;
    };
    for (const w of L.walls) {
      const [x1, z1] = this._P(w[0], w[1]), [x2, z2] = this._P(w[2], w[3]);
      const len = Math.hypot(x2 - x1, z2 - z1); if (len < 1e-4) continue;
      const ux = (x2 - x1) / len, uz = (z2 - z1) / len;
      // openings on this wall → intervals along it
      const cuts = [];
      for (const o of L.openings) {
        const [ox, oz] = this._P(o.x, o.y);
        const u = (ox - x1) * ux + (oz - z1) * uz, dist = Math.abs((ox - x1) * uz - (oz - z1) * ux);
        if (dist > t / 2 + this._m(8) || u < -0.05 || u > len + 0.05) continue;
        const hw = this._m(+o.w || 90) / 2;
        cuts.push({ a: Math.max(0, u - hw), b: Math.min(len, u + hw), win: o.type === 'window' });
      }
      cuts.sort((p, q) => p.a - q.a);
      let cur = 0;
      const solid = (a, b) => {
        if (b - a < 1e-4) return;
        const m1 = piece(x1 + ux * a, z1 + uz * a, x1 + ux * b, z1 + uz * b, 0, WH, wallMat, a === 0 ? t / 2 : 0, b >= len - 1e-6 ? t / 2 : 0);
        const m2 = piece(x1 + ux * a, z1 + uz * a, x1 + ux * b, z1 + uz * b, WH, 0.025, capMat, a === 0 ? t / 2 + 0.002 : 0, b >= len - 1e-6 ? t / 2 + 0.002 : 0);
        if (m2) m2.scale.z = 1.04;
        return m1;
      };
      for (const c of cuts) {
        if (c.a > cur) solid(cur, c.a);
        if (c.win) {   // low wall + sill + glass
          const sx1 = x1 + ux * c.a, sz1 = z1 + uz * c.a, sx2 = x1 + ux * c.b, sz2 = z1 + uz * c.b;
          piece(sx1, sz1, sx2, sz2, 0, SILL, wallMat, 0, 0);
          const sill = piece(sx1, sz1, sx2, sz2, SILL, 0.025, frame, 0.02, 0.02); if (sill) sill.scale.z = 1.5;
          const g = piece(sx1, sz1, sx2, sz2, SILL + 0.025, WH - SILL - 0.025, glass, 0, 0); if (g) { g.scale.z = 0.15; g.userData.noHit = true; }
          piece(sx1, sz1, sx2, sz2, WH - 0.03, 0.03, frame, 0, 0);
        }
        cur = Math.max(cur, c.b);
      }
      if (cur < len) solid(cur, len);
    }
  }

  // Furniture: one item, built in its own frame and turned / scaled to fit.
  _place(it, scaleIt) {
    const T = this.T, m = TYPES[it.type];
    const [x, z] = this._P(it.x, it.y);
    const g = new T.Group(); g.position.set(x, 0, z);
    g.rotation.y = NF_BASE[m.nf || 'S'] - (it.rot * Math.PI) / 180;
    this._scene.add(g);
    const inner = new T.Group(); g.add(inner);
    if (scaleIt && m.scale && m.size) {
      const sw = it.w ? +it.w / m.size[0] : 1, sd = it.d ? +it.d / m.size[1] : 1;
      const side = m.nf === 'E' || m.nf === 'W';
      inner.scale.set(side ? sd : sw, 1, side ? sw : sd);
    }
    if (it.elev && m.mount !== 'wall' && m.mount !== 'desk') g.position.y = +it.elev;
    g.updateMatrixWorld(true);
    return { g, inner };
  }

  _buildFurniture(it) {
    const T = this.T;
    const { inner: g } = this._place(it, true);
    const x = 0, z = 0;
    switch (it.type) {
      case 'bathtub':
        this._box(0.82, 0.5, 0.95, '#f4f5f7', x, 0.25, z, g);
        this._box(0.66, 0.06, 0.78, this._mat('#cfe3ef', { roughness: 0.2 }), x, 0.48, z, g);
        break;
      case 'counter':
        this._box(1.9, 0.75, 0.45, '#8f8a86', x, 0.375, z, g);
        this._box(0.5, 0.05, 0.32, this._mat('#ffffff', { roughness: 0.2 }), x - 0.4, 0.77, z, g);
        break;
      case 'stairs':
        for (let i = 0; i < 9; i++) { const h = 0.12 * (i + 1) * (this.WH / 1.1); this._box(0.24, h, 0.95, i % 2 ? '#cfcac2' : '#c6c1b8', -0.96 + i * 0.24, h / 2, z, g); }
        break;
      case 'fridge': this._buildFridge(x, z, g); break;
      case 'kitchen':   // compact counter with a 2-burner hob
        this._box(0.38, 0.74, 0.68, '#8a6a4c', x, 0.37, z, g);
        this._box(0.42, 0.035, 0.72, this._mat('#2b2b2e', { roughness: 0.35 }), x, 0.757, z, g);
        this._box(0.004, 0.56, 0.004, '#5e4632', x + 0.191, 0.36, z, g);
        for (const dz of [-0.17, 0.17]) {
          const b = new T.Mesh(new T.TorusGeometry(0.06, 0.012, 6, 20), this._mat('#111214', { metalness: 0.4, roughness: 0.4 }));
          b.rotation.x = Math.PI / 2; b.position.set(x, 0.78, z + dz); g.add(b);
          this._box(0.02, 0.012, 0.02, '#c9c9c9', x + 0.12, 0.78, z + dz, g);
          this._box(0.02, 0.05, 0.02, '#1b1b1b', x + 0.17, 0.62, z + dz * 0.6, g);
        }
        break;
      case 'bed':
        this._box(1.85, 0.32, 1.7, '#5b3b24', x, 0.16, z, g);
        this._box(1.78, 0.18, 1.62, '#f2eee6', x, 0.41, z, g);
        this._box(0.6, 0.1, 0.72, '#ffffff', x + 0.55, 0.55, z - 0.4, g);
        this._box(0.6, 0.1, 0.72, '#ffffff', x + 0.55, 0.55, z + 0.4, g);
        this._box(1.0, 0.08, 1.62, '#c9b79c', x - 0.4, 0.53, z, g);
        this._box(0.08, 0.75, 1.7, '#4a2f1c', x + 0.93, 0.38, z, g);
        break;
      case 'sofa': {
        const sofa = this._mat('#4b5160', { roughness: 0.95 });
        this._box(2.85, 0.32, 0.88, sofa, x, 0.26, z, g);
        this._box(2.85, 0.5, 0.22, sofa, x, 0.55, z + 0.36, g);
        this._box(0.2, 0.42, 0.88, sofa, x - 1.42, 0.42, z, g);
        this._box(0.2, 0.42, 0.88, sofa, x + 1.42, 0.42, z, g);
        for (let i = -1; i <= 1; i++) this._box(0.88, 0.1, 0.62, '#5a6172', x + i * 0.9, 0.47, z - 0.08, g);
        break;
      }
      case 'tv_unit': this._box(0.26, 0.42, 1.36, '#7a4a22', x, 0.21, z, g); break;
      case 'desk':
        this._box(0.9, 0.06, 0.82, '#3a3f48', x, 0.72, z, g);
        for (const [dx, dz] of [[-0.4, -0.36], [0.4, -0.36], [-0.4, 0.36], [0.4, 0.36]]) this._box(0.04, 0.72, 0.04, '#2a2e35', x + dx, 0.36, z + dz, g);
        break;
      case 'table':
        this._box(1.4, 0.05, 0.8, this._mat(it.color || '#6b4a2e', { roughness: 0.55 }), x, 0.74, z, g);
        for (const [dx, dz] of [[-0.64, -0.34], [0.64, -0.34], [-0.64, 0.34], [0.64, 0.34]]) this._box(0.05, 0.72, 0.05, '#4a321f', x + dx, 0.36, z + dz, g);
        break;
      case 'chair': {
        const wood = this._mat(it.color || '#6b4a2e', { roughness: 0.6 });
        this._box(0.44, 0.05, 0.42, wood, x, 0.45, z, g);
        this._box(0.44, 0.45, 0.04, wood, x, 0.7, z + 0.2, g);
        for (const [dx, dz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) this._box(0.035, 0.45, 0.035, '#4a321f', x + dx, 0.225, z + dz, g);
        break;
      }
      case 'wardrobe': {
        const h = Math.min(this.WH - 0.05, 1.0);
        this._box(1.2, h, 0.6, this._mat(it.color || '#8b6a4a', { roughness: 0.7 }), x, h / 2, z, g);
        this._box(0.006, h - 0.08, 0.004, '#3a2a1a', x, h / 2, z + 0.301, g);
        for (const dx of [-0.05, 0.05]) this._box(0.015, 0.16, 0.02, '#c9c9c9', x + dx, h * 0.6, z + 0.31, g);
        break;
      }
      case 'toilet': {
        const pc = this._mat('#f4f5f7', { roughness: 0.25 });
        this._box(0.38, 0.34, 0.16, pc, x, 0.55, z - 0.25, g);
        const bowl = this._cyl(0.17, 0.13, 0.4, pc, x, 0.2, z + 0.06, g, 20); bowl.scale.z = 1.3;
        const seat = this._cyl(0.18, 0.18, 0.03, this._mat('#e8e9ec', { roughness: 0.3 }), x, 0.415, z + 0.06, g, 20); seat.scale.z = 1.3;
        break;
      }
      case 'plant': {
        this._cyl(0.14, 0.1, 0.3, this._mat('#8c4a2f', { roughness: 0.8 }), x, 0.15, z, g, 16);
        for (const [dx, dy, dz, r] of [[0, 0.55, 0, 0.2], [0.09, 0.45, 0.05, 0.14], [-0.08, 0.48, -0.06, 0.13]]) {
          const b = new T.Mesh(new T.SphereGeometry(r, 12, 9), this._mat('#2f7a35', { roughness: 1 })); b.position.set(x + dx, dy, z + dz); g.add(b);
        }
        break;
      }
      case 'shrub': {
        const r = 0.3;
        const b = new T.Mesh(new T.SphereGeometry(r, 14, 10), this._mat('#2f6b2a', { roughness: 1 }));
        b.position.set(x, r * 0.8, z); g.add(b);
        break;
      }
      case 'rug': {
        const rug = new T.Mesh(new T.PlaneGeometry(2.2, 1.6), this._mat(it.color || '#3d4a63', { roughness: 1 }));
        rug.rotation.x = -Math.PI / 2; rug.position.set(x, 0.005, z); g.add(rug);
        break;
      }
      case 'box': {
        const h = +it.height || 0.6;
        this._box(0.6, h, 0.6, this._mat(it.color || '#7a8494', { roughness: 0.7 }), x, h / 2, z, g);
        break;
      }
    }
  }

  _roundBox(w, h, d, r, mat, x, y, z, parent) {
    const T = this.T; const s = new T.Shape(); const hw = w / 2 - r, hd = d / 2 - r;
    s.moveTo(-hw, -d / 2); s.lineTo(hw, -d / 2); s.absarc(hw, -hd, r, -Math.PI / 2, 0, false);
    s.lineTo(w / 2, hd); s.absarc(hw, hd, r, 0, Math.PI / 2, false);
    s.lineTo(-hw, d / 2); s.absarc(-hw, hd, r, Math.PI / 2, Math.PI, false);
    s.lineTo(-w / 2, -hd); s.absarc(-hw, -hd, r, Math.PI, Math.PI * 1.5, false);
    const geo = new T.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 });
    geo.rotateX(-Math.PI / 2); geo.translate(0, -h / 2, 0);
    const m = new T.Mesh(geo, mat); m.position.set(x, y, z);
    (parent || this._scene).add(m);
    return m;
  }

  _buildFridge(x, z, parent) {
    const T = this.T;
    const W = 0.7, D = 0.68, H = Math.min(1.34, this.WH + 0.24), FZ = 0.4;   // freezer door height
    const g = new T.Group(); g.position.set(x, 0, z); (parent || this._scene).add(g);
    const brushed = this._canvasTex(128, 256, (c, w, h) => {
      c.fillStyle = '#cfd3d8'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) { const a = 0.025 + (i % 7) * 0.008; c.fillStyle = i % 2 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`; c.fillRect((i * 53) % w, 0, 1, h); }
      const gr = c.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0.10)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0.12)');
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
    });
    const steel = new T.MeshStandardMaterial({ color: '#dfe3e8', map: brushed, metalness: 0.25, roughness: 0.32 });
    const body = new T.MeshStandardMaterial({ color: '#b9bec5', metalness: 0.25, roughness: 0.45 });
    const dark = this._mat('#1d1f23', { roughness: 0.7 });
    const chrome = this._mat('#e9ecf0', { metalness: 0.6, roughness: 0.18 });
    // cabinet (rounded vertical edges), recessed plinth
    this._roundBox(W, H - 0.06, D - 0.07, 0.045, body, 0, 0.06 + (H - 0.06) / 2, -0.035, g);
    this._box(W - 0.08, 0.06, D - 0.12, dark, 0, 0.03, -0.03, g);
    this._box(W - 0.1, 0.03, 0.01, this._mat('#0c0d0f'), 0, 0.03, D / 2 - 0.085, g);   // vent grille
    // doors
    const fd = this._roundBox(W - 0.006, FZ, 0.045, 0.02, steel, 0, H - FZ / 2 - 0.004, D / 2 - 0.03, g);
    const rd = this._roundBox(W - 0.006, H - FZ - 0.08, 0.045, 0.02, steel, 0, 0.065 + (H - FZ - 0.08) / 2, D / 2 - 0.03, g);
    fd.material = rd.material = steel;
    // door-box UVs from ExtrudeGeometry are in metres; scale the brushed map to fit
    brushed.repeat.set(1.4, 0.8);
    // handles (hinges on the right, so handles on the left edge)
    const front = D / 2 - 0.005;
    const handle = (y0, len) => {
      this._box(0.022, len, 0.022, chrome, -W / 2 + 0.07, y0, front + 0.04, g);
      for (const e of [-1, 1]) this._box(0.016, 0.02, 0.04, chrome, -W / 2 + 0.07, y0 + e * (len / 2 - 0.02), front + 0.02, g);
    };
    handle(H - FZ + 0.1, 0.18);
    handle(H - FZ - 0.28, 0.42);
    // temperature display on the fridge door
    const disp = this._canvasTex(128, 64, (c, w, h) => {
      c.fillStyle = '#0b0e12'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#7fd8ff'; c.font = 'bold 26px monospace'; c.textBaseline = 'middle';
      c.fillText('4°', 10, h / 2 + 1); c.fillStyle = 'rgba(127,216,255,0.55)'; c.font = 'bold 18px monospace'; c.fillText('-18°', 62, h / 2 + 1);
    });
    const dm = new T.Mesh(new T.PlaneGeometry(0.15, 0.075), new T.MeshBasicMaterial({ map: disp }));
    dm.position.set(0.16, H - FZ - 0.13, front + 0.001); g.add(dm);
    // door seam shadow + top shading strip
    this._box(W - 0.02, 0.012, 0.01, this._mat('#3a3e44'), 0, H - FZ - 0.012, front - 0.03, g);
  }

  // Soft additive "light pool" on the floor.
  _glowTex() {
    if (this._gt) return this._gt;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    this._gt = new this.T.CanvasTexture(c);
    return this._gt;
  }

  _pool(x, y, z, size, sz, parent) {
    const T = this.T;
    const m = new T.Mesh(new T.PlaneGeometry(size, sz || size),
      new T.MeshBasicMaterial({ map: this._glowTex(), transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.renderOrder = 2;
    (parent || this._scene).add(m);
    return m;
  }

  // Layout item → device definition used by the builders.
  _devDef(it) {
    const m = TYPES[it.type];
    const elev = it.elev != null && it.elev !== '' ? +it.elev : m.elev;
    return Object.assign({}, it, { key: it.id, at: [it.x, it.y], face: [0, 1], y: elev != null ? elev : 0, elev });
  }

  // world point ↔ a device group's own frame
  _toLocal(g, x, y, z) { g.updateMatrixWorld(true); return g.worldToLocal(new this.T.Vector3(x, y, z)); }
  _toWorld(g, x, y, z) { g.updateMatrixWorld(true); return g.localToWorld(new this.T.Vector3(x, y, z)); }

  _buildDevice(d) {
    const T = this.T;
    const meta = TYPES[d.type];
    const [x, z] = this._P(d.at[0], d.at[1]);
    const g = new T.Group(); g.position.set(x, 0, z);
    if (d.type !== 'camera') g.rotation.y = NF_BASE[meta.nf || 'S'] - ((+d.rot || 0) * Math.PI) / 180;
    if (meta.mount === 'desk') g.position.y = (d.elev != null ? d.elev : 0.75) - 0.75;
    else if (!meta.mount && d.elev) g.position.y = +d.elev;
    this._scene.add(g);
    g.updateMatrixWorld(true);
    const WH = this.WH, CEIL = this.CEIL;
    const dev = { def: d, group: g, labelY: 1.0, tick: null, update: null };
    const emissive = (c) => new T.MeshStandardMaterial({ color: c, emissive: new T.Color(c), emissiveIntensity: 0, roughness: 0.4 });

    switch (d.type) {
      case 'lamp':
      case 'ceiling_light':
      case 'wall_light': {
        const out = !!d.outdoor;
        let by = CEIL, lx = 0, lz = 0;
        if (d.type === 'lamp') {
          by = Math.min(WH - 0.05, 1.05);
          this._cyl(0.14, 0.16, 0.025, '#2a2d32', 0, 0.012, 0, g, 20);
          this._cyl(0.012, 0.012, by - 0.05, this._mat('#2a2d32', { metalness: 0.5, roughness: 0.4 }), 0, (by - 0.05) / 2, 0, g, 8);
          const shade = this._cyl(0.09, 0.16, 0.2, new T.MeshStandardMaterial({ color: '#efe6d2', transparent: true, opacity: 0.85, roughness: 0.8, side: T.DoubleSide }), 0, by + 0.04, 0, g, 24);
          shade.userData.noHit = false;
        } else if (d.type === 'ceiling_light') {
          this._cyl(0.004, 0.004, CEIL - WH + 0.2, '#666', 0, CEIL + 0.06, 0, g);
          this._cyl(0.08, 0.2, 0.12, '#e9e6df', 0, CEIL + 0.02, 0, g);
        } else {
          by = d.y; const [fx, fz] = d.face;
          lx = fx * (out ? 0.12 : 0.09); lz = fz * (out ? 0.12 : 0.09);
          if (out) {
            // outdoor wall lantern
            const blk = '#1e2126';
            this._box(fx ? 0.03 : 0.11, 0.24, fz ? 0.03 : 0.11, blk, fx * 0.015, by, fz * 0.015, g);
            this._box(fx ? 0.1 : 0.022, 0.022, fz ? 0.1 : 0.022, blk, fx * 0.06, by + 0.11, fz * 0.06, g);
            const roof = this._cyl(0.0, 0.085, 0.06, blk, lx, by + 0.1, lz, g, 4); roof.rotation.y = Math.PI / 4;
            const base = this._cyl(0.06, 0.05, 0.02, blk, lx, by - 0.08, lz, g, 4); base.rotation.y = Math.PI / 4;
            const glass = new T.Mesh(new T.BoxGeometry(0.1, 0.14, 0.1), new T.MeshStandardMaterial({ color: '#fff3d6', transparent: true, opacity: 0.22, roughness: 0.1 }));
            glass.position.set(lx, by, lz); g.add(glass);
          } else {
            this._box(fx ? 0.04 : 0.22, 0.14, fz ? 0.04 : 0.22, '#d9d4cb', fx * 0.02, by, fz * 0.02, g);
          }
        }
        const bulb = new T.Mesh(new T.SphereGeometry(d.type === 'ceiling_light' ? 0.09 : d.type === 'lamp' ? 0.06 : (out ? 0.045 : 0.065), 18, 12), emissive('#fff6e0'));
        bulb.position.set(lx, d.type === 'ceiling_light' ? CEIL - 0.04 : by, lz);
        g.add(bulb);
        dev.point = this._toWorld(g, lx, bulb.position.y, lz);
        const pl = new T.PointLight('#ffd8a0', 0, out ? 3.4 : d.type === 'lamp' ? 3.2 : 4.2, 1.3);
        pl.position.set(lx * (out ? 4 : 3), d.type === 'ceiling_light' ? CEIL - 0.25 : by, lz * (out ? 4 : 3));
        g.add(pl);
        const pool = out ? this._pool(lx * 5, 0.012, lz * 5, 2.6, 1.15, g) : this._pool(lx * 6, 0.012, lz * 6, 3.0, null, g);
        const halo = new T.Sprite(new T.SpriteMaterial({ map: this._glowTex(), transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
        halo.scale.set(0.6, 0.6, 1); halo.position.copy(bulb.position); g.add(halo);
        dev.labelY = bulb.position.y + 0.22;
        dev.update = (s) => {
          const on = s && s.state === 'on';
          const b = on ? ((s.attributes.brightness ?? 255) / 255) : 0;
          let rgb = [1, 0.85, 0.65];
          if (on) {
            const a = s.attributes;
            if (a.color_mode === 'color_temp' && a.color_temp_kelvin) rgb = kelvinToRgb(a.color_temp_kelvin);
            else if (a.rgb_color) rgb = a.rgb_color.map((v) => v / 255);
          }
          const col = new T.Color(rgb[0], rgb[1], rgb[2]);
          dev.color = rgb.map((v) => Math.round(v * 255)).join(',');
          bulb.material.color.copy(on ? col : new T.Color('#d8d4cc'));
          bulb.material.emissive.copy(col);
          dev.target = { e: on ? 1.2 + 2.5 * b : 0, l: on ? (out ? 2.2 : 2.6) * (0.25 + 1.6 * b) : 0, p: on ? 0.25 + 0.6 * b : 0, h: on ? 0.35 + 0.5 * b : 0 };
          pl.color.copy(col); pool.material.color.copy(col); halo.material.color.copy(col);
          dev.state = on ? Math.round(b * 100) + '%' + (dev.byMotion ? ' · motion' : '') : (s ? (s.state === 'off' ? 'Off' : s.state) : '');
          dev.active = on;
        };
        dev.cur = { e: 0, l: 0, p: 0, h: 0 };
        dev.tick = (dt) => {
          const k = Math.min(1, dt * 6); const c = dev.cur, tg = dev.target || c; let moving = false;
          for (const n of ['e', 'l', 'p', 'h']) { const v = c[n] + (tg[n] - c[n]) * k; if (Math.abs(v - c[n]) > 1e-3) moving = true; c[n] = v; }
          bulb.material.emissiveIntensity = c.e; pl.intensity = c.l; pool.material.opacity = c.p; halo.material.opacity = c.h;
          return moving;
        };
        dev.toggle = 'light';
        break;
      }

      case 'fan': {
        const fan = new T.Group(); fan.position.y = CEIL; g.add(fan);
        this._cyl(0.006, 0.006, CEIL - WH + 0.2, '#555', 0, CEIL + 0.08, 0, g);
        this._cyl(0.07, 0.07, 0.08, this._mat('#d9d6cf', { metalness: 0.3, roughness: 0.4 }), 0, 0, 0, fan);
        const bm = this._mat('#c9a77c', { roughness: 0.6 });
        for (let i = 0; i < 3; i++) {
          const arm = new T.Group(); arm.rotation.y = (i * Math.PI * 2) / 3; fan.add(arm);
          const blade = this._box(0.55, 0.012, 0.11, bm, 0.34, 0, 0, arm);
          blade.rotation.x = 0.12;
        }
        const ring = new T.Mesh(new T.RingGeometry(0.62, 0.66, 48), new T.MeshBasicMaterial({ color: '#7fd0ff', transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = CEIL - 0.02; g.add(ring);
        dev.labelY = CEIL + 0.25; dev.speed = 0; dev.tspeed = 0;
        dev.update = (s) => {
          const on = s && s.state === 'on';
          const pct = on ? (s.attributes.percentage ?? 100) : 0;
          dev.tspeed = on ? 3 + 15 * (pct / 100) : 0;
          ring.material.opacity = on ? 0.35 : 0;
          dev.state = on ? (s.attributes.percentage != null ? pct + '%' : 'On') : (s ? (s.state === 'off' ? 'Off' : s.state) : '');
          dev.active = on; dev.color = '127,208,255';
        };
        dev.tick = (dt) => {
          dev.speed += (dev.tspeed - dev.speed) * Math.min(1, dt * 1.2);
          if (dev.speed < 0.02 && dev.tspeed === 0) { dev.speed = 0; return false; }
          fan.rotation.y -= dev.speed * dt;
          return true;
        };
        dev.toggle = 'fan';
        break;
      }

      case 'tv': {
        const tv = new T.Group(); tv.position.y = 0.42; g.add(tv);
        this._box(0.05, 0.62, 1.08, this._mat('#101215', { roughness: 0.3, metalness: 0.4 }), 0, 0.36, 0, tv);
        const scr = new T.Mesh(new T.PlaneGeometry(1.02, 0.56), new T.MeshBasicMaterial({ color: '#06080b' }));
        scr.rotation.y = -Math.PI / 2; scr.position.set(-0.027, 0.36, 0); tv.add(scr);
        this._box(0.16, 0.02, 0.3, '#16181c', 0, 0.01, 0, tv);
        const pl = new T.PointLight('#6aa8ff', 0, 3.5, 1.4); pl.position.set(-0.6, 0.8, 0); g.add(pl);
        const pool = this._pool(-1.0, 0.012, 0, 2.6, null, g);
        dev.labelY = 1.25;
        // App colours tint the screen glow when the Android TV reports the app
        const APP_HUES = [[/netflix/i, '#e50914'], [/youtube/i, '#ff2a2a'], [/prime|amazon/i, '#00a8e1'], [/hotstar|disney/i, '#1f80e0'],
          [/plex/i, '#e5a00d'], [/spotify/i, '#1db954'], [/zee5/i, '#8230c6'], [/sony ?liv/i, '#e8b10a'], [/jio/i, '#0a3d91']];
        const tmpC = new T.Color();
        dev.update = (s0) => {
          // on/off comes from the TV itself (media_player, e.g. Android TV Remote);
          // a smart plug (entity: switch, or plug:) only matters when it has cut the power
          const mainMp = String(this._ent[d.key] || '').startsWith('media_player.');
          const mp = mainMp ? s0 : this._st(d.key + '_status');
          const s = mainMp ? this._st(d.key + '_plug') : s0;
          const plugOff = !!s && s.state === 'off';
          if (mp) {
            const st = mp.state;
            dev.on = !plugOff && !['off', 'standby', 'unavailable', 'unknown'].includes(st);
            const app = mp.attributes.app_name || mp.attributes.source || '';
            dev.appHue = null;
            for (const [re, c] of APP_HUES) if (re.test(app)) { tmpC.set(c); const hsl = {}; tmpC.getHSL(hsl); dev.appHue = hsl.h; break; }
            dev.state = plugOff ? 'Plug off' : !dev.on ? (st === 'unavailable' ? 'Unavailable' : 'Off')
              : (st === 'playing' ? '▶ ' : st === 'paused' ? '❚❚ ' : '') + (app || 'On');
            dev.linked = true;
          } else {
            dev.on = !!s && s.state === 'on';
            dev.appHue = null;
            dev.state = s ? (dev.on ? 'On' : 'Off') : '';
          }
          dev.active = dev.on; dev.color = '106,168,255';
          if (!dev.on) { scr.material.color.set('#06080b'); pl.intensity = 0; pool.material.opacity = 0; }
        };
        dev.tick = (dt, t) => {
          if (!dev.on) return false;
          const h = dev.appHue != null ? (dev.appHue + 0.03 * Math.sin(t * 0.7) + 1) % 1 : (t * 0.05) % 1;
          const f = 0.85 + 0.15 * Math.sin(t * 7.3) * Math.sin(t * 2.1);
          scr.material.color.setHSL(h, 0.55, 0.45 * f + 0.1);
          pl.color.setHSL(h, 0.6, 0.6); pl.intensity = 1.6 * f;
          pool.material.color.setHSL(h, 0.6, 0.5); pool.material.opacity = 0.28 * f;
          return true;
        };
        dev.toggle = 'switch';
        break;
      }

      case 'curtain': {
        // Star curtain lights on the TV wall (show lights). Nothing is drawn
        // while the switch is off. On: running lights by default (a wave of
        // light runs along the top wire and down each strand, the stars flash
        // as it reaches them); show_lights_mode: twinkle | steady also work.
        const mode = String(d.mode || this._cfg.show_lights_mode || 'running');
        const cg = new T.Group(); cg.visible = false; g.add(cg);
        const wx = -0.012, top = WH - 0.03;
        const lenM = this._m(+d.w || 300);
        const zA = -lenM / 2, zB = lenM / 2;
        let strands = [];   // [offset along the wire (m), long?]
        if (Array.isArray(d.strands) && d.strands.length) strands = d.strands.map((o, i) => [this._m(+o), i % 2 === 0]);
        else {
          const gap = this._m(+d.gap || 0), n = Math.max(2, Math.round(lenM / 0.35));
          for (let i = 0; i < n; i++) { const o = zA + 0.1 + (i * (lenM - 0.2)) / (n - 1); if (Math.abs(o) >= gap / 2) strands.push([o, strands.length % 2 === 0]); }
        }
        const starGeo = (R) => {
          const pts = (rr) => { const a = []; for (let i = 0; i < 10; i++) { const ang = Math.PI / 2 + (i * Math.PI) / 5, r0 = i % 2 ? rr * 0.45 : rr; a.push([Math.cos(ang) * r0, Math.sin(ang) * r0]); } return a; };
          const o = pts(R), h = pts(R * 0.7), sh = new T.Shape(), hole = new T.Path();
          sh.moveTo(o[0][0], o[0][1]); o.slice(1).forEach((q) => sh.lineTo(q[0], q[1])); sh.closePath();
          hole.moveTo(h[0][0], h[0][1]); h.slice(1).forEach((q) => hole.lineTo(q[0], q[1])); hole.closePath();
          sh.holes.push(hole);
          return new T.ShapeGeometry(sh);
        };
        const bigG = starGeo(0.075), smallG = starGeo(0.05);
        const span = zB - zA;
        const bulbPos = [], bulbPhase = [], lineV = [], stars = [];
        // LEDs along the top wire: the run starts at the left end
        for (let zz = zA; zz <= zB + 1e-6; zz += 0.06) { bulbPos.push(wx - 0.004, top, zz); bulbPhase.push(((zz - zA) / span) * 0.9); }
        lineV.push(wx, top, zA, wx, top, zB);
        for (const [zz, long] of strands) {
          const len = (long ? 0.5 : 0.3) * Math.min(1, WH / 1.1), R = long ? 0.075 : 0.05, bottom = top - len;
          const ph0 = ((zz - zA) / span) * 0.9;            // when the run along the wire reaches this strand
          lineV.push(wx, top, zz, wx, bottom + R, zz);
          let k = 0;
          for (let y = top - 0.05; y > bottom + R + 0.02; y -= 0.055, k++) { bulbPos.push(wx - 0.004, y, zz); bulbPhase.push(ph0 + 0.05 + k * 0.05); }
          const mat = new T.MeshStandardMaterial({ color: '#d9d1bf', emissive: new T.Color('#ffb347'), emissiveIntensity: 1.5, roughness: 0.5, side: T.DoubleSide });
          const st = new T.Mesh(long ? bigG : smallG, mat); st.rotation.y = -Math.PI / 2; st.position.set(wx - 0.004, bottom, zz); cg.add(st);
          const h = new T.Sprite(new T.SpriteMaterial({ map: this._glowTex(), color: '#ffb347', transparent: true, opacity: 0.45, blending: T.AdditiveBlending, depthWrite: false }));
          h.scale.set(R * 5, R * 5, 1); h.position.set(wx - 0.03, bottom, zz); cg.add(h);
          stars.push({ mat, halo: h, phase: ph0 + 0.05 + k * 0.05 + 0.03 });
        }
        const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(lineV, 3));
        cg.add(new T.LineSegments(lg, new T.LineBasicMaterial({ color: '#8f8778' })));
        const nB = bulbPos.length / 3, cols = new Float32Array(nB * 3).fill(1);
        const pgeo = new T.BufferGeometry();
        pgeo.setAttribute('position', new T.Float32BufferAttribute(bulbPos, 3));
        pgeo.setAttribute('color', new T.BufferAttribute(cols, 3));
        cg.add(new T.Points(pgeo, new T.PointsMaterial({ size: 0.06, map: this._glowTex(), vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending })));
        const pl = new T.PointLight('#ffb55a', 0, 3.2, 1.3); pl.position.set(-0.5, 0.85, 0); g.add(pl);
        const pool = this._pool(-0.7, 0.012, 0, 1.8, lenM + 0.15, g); pool.material.color.set('#ffb55a');
        const warm = (i, b) => { cols[i * 3] = b; cols[i * 3 + 1] = b * 0.78; cols[i * 3 + 2] = b * 0.45; };
        const CYCLE = 2.0, TAIL = 0.28, BASE = 0.14;
        const run = (ph, t) => { const dd = (((t * 0.9) - ph) % CYCLE + CYCLE) % CYCLE; return dd < TAIL ? 1 - dd / TAIL : 0; };
        dev.labelY = 1.3;
        dev.update = (s) => {
          dev.on = !!s && s.state === 'on';
          cg.visible = dev.on;                            // fully off: nothing drawn
          pl.intensity = dev.on ? 1.2 : 0;
          pool.material.opacity = dev.on ? 0.28 : 0;
          if (dev.on && mode === 'steady') { for (let i = 0; i < nB; i++) warm(i, 0.9); pgeo.attributes.color.needsUpdate = true; }
          dev.state = s ? (dev.on ? 'On' : 'Off') : ''; dev.active = dev.on; dev.color = '255,181,74';
        };
        dev.tick = (dt, t) => {
          if (!dev.on || mode === 'steady') return false;
          if (mode === 'twinkle') {
            for (let i = 0; i < nB; i++) warm(i, 0.5 + 0.5 * Math.max(0, Math.sin(t * 2.2 + i * 1.7) * Math.sin(t * 0.9 + i * 0.37)));
            stars.forEach((sObj, i) => { const b = 0.5 + 0.5 * Math.sin(t * 1.3 - i * 0.6); sObj.mat.emissiveIntensity = 1.1 + 0.6 * b; sObj.halo.material.opacity = 0.3 + 0.3 * b; });
          } else {
            for (let i = 0; i < nB; i++) warm(i, BASE + (1 - BASE) * run(bulbPhase[i], t));
            stars.forEach((sObj) => { const b = run(sObj.phase, t); sObj.mat.emissiveIntensity = 0.7 + 2.0 * b; sObj.halo.material.opacity = 0.18 + 0.6 * b; });
          }
          pgeo.attributes.color.needsUpdate = true;
          return 'slow';
        };
        dev.toggle = 'switch';
        break;
      }

      case 'firestick': {
        this._box(0.12, 0.04, 0.12, '#111', 0, 0.44, 0, g);
        const led = new T.Mesh(new T.SphereGeometry(0.018, 8, 6), new T.MeshBasicMaterial({ color: '#222' }));
        led.position.set(-0.065, 0.45, 0); g.add(led);
        dev.labelY = 0.62;
        dev.update = (s) => {
          const on = s && s.state === 'on';
          led.material.color.set(on ? '#ff9a1f' : '#222');
          dev.state = s ? (on ? 'On' : 'Off') : ''; dev.active = on; dev.color = '255,154,31';
        };
        dev.toggle = 'switch';
        break;
      }

      case 'speakers': {
        const rings = [];
        for (const dx of [-0.75, 0.75]) {
          this._box(0.34, 0.16, 0.24, '#1a1c20', dx, 0.08, -0.5, g);
          const cone = new T.Mesh(new T.CircleGeometry(0.055, 16), this._mat('#333'));
          cone.position.set(dx, 0.08, -0.621); cone.rotation.y = Math.PI; g.add(cone);
          for (let i = 0; i < 2; i++) {
            const rr = new T.Mesh(new T.RingGeometry(0.2, 0.24, 40), new T.MeshBasicMaterial({ color: '#b48cff', transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending }));
            rr.rotation.x = -Math.PI / 2; rr.position.set(dx, 0.02, -0.7); rr.userData.ph = i * 0.5; g.add(rr); rings.push(rr);
          }
        }
        dev.labelY = 0.75;
        dev.update = (s) => {
          dev.on = s && s.state === 'on';
          dev.state = s ? (dev.on ? 'On' : 'Off') : ''; dev.active = dev.on; dev.color = '180,140,255';
          if (!dev.on) rings.forEach((r) => (r.material.opacity = 0));
        };
        dev.tick = (dt, t) => {
          if (!dev.on) return false;
          for (const r of rings) { const p = (t * 0.9 + r.userData.ph) % 1; r.scale.setScalar(0.6 + p * 2.6); r.material.opacity = 0.55 * (1 - p); }
          return true;
        };
        dev.toggle = 'switch';
        break;
      }

      case 'motor': {
        this._box(0.16, 0.26, 0.3, '#2f6fb0', 0.04, 0.2, 0, g);
        const rotor = this._cyl(0.08, 0.08, 0.2, this._mat('#9aa3ad', { metalness: 0.6, roughness: 0.3 }), 0.12, 0.2, 0, g);
        rotor.rotation.z = Math.PI / 2;
        const sw = this._box(0.03, 0.12, 0.08, '#eee', -0.06, 0.95, 0.25, g);
        const swLed = new T.Mesh(new T.SphereGeometry(0.014, 8, 6), new T.MeshBasicMaterial({ color: '#333' }));
        swLed.position.set(-0.04, 0.99, 0.25); g.add(swLed);
        // Pipe from the pump up the wall and across to the tank (route: plan waypoints).
        const tankIt = this._items.find((t0) => t0.type === 'tank' && (!d.tank || t0.id === d.tank) && this._show(t0.id));
        const pipeMat = new T.MeshStandardMaterial({ color: '#8b939c', roughness: 0.5, metalness: 0.3, emissive: new T.Color('#2a8cff'), emissiveIntensity: 0 });
        const drops = [];
        let path = null;
        if (tankIt) {
          const top = this.TB + this.TH, PY = WH + 0.1;
          const rw = this._toWorld(g, 0.04, 0, 0);
          const [tx, tz] = this._P(tankIt.x, tankIt.y);
          const way = Array.isArray(d.route) && d.route.length ? d.route.map((q) => this._P(q[0], q[1])) : [[rw.x, tz], [tx + (rw.x < tx ? -0.58 : 0.58), tz]];
          const W = [[rw.x, 0.33, rw.z], [rw.x, PY, rw.z]];
          for (const [wx, wz] of way) W.push([wx, PY, wz]);
          const last = W[W.length - 1];
          const ox = Math.sign(last[0] - tx) * 0.12, oz = Math.sign(last[2] - tz) * 0.12;
          W.push([last[0], top + 0.22, last[2]], [tx + ox, top + 0.22, last[2]], [tx + ox, top + 0.22, tz + oz], [tx + ox, top + 0.06, tz + oz]);
          const pts = [];
          for (const q of W) { const v = this._toLocal(g, q[0], q[1], q[2]); if (!pts.length || v.distanceTo(pts[pts.length - 1]) > 1e-3) pts.push(v); }
          path = new T.CurvePath();
          for (let i = 0; i < pts.length - 1; i++) path.add(new T.LineCurve3(pts[i], pts[i + 1]));
          for (let i = 0; i < pts.length - 1; i++) {
            const a0 = pts[i], b0 = pts[i + 1]; const len = a0.distanceTo(b0);
            const seg = this._cyl(0.022, 0.022, len, pipeMat, (a0.x + b0.x) / 2, (a0.y + b0.y) / 2, (a0.z + b0.z) / 2, g, 8);
            seg.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b0.clone().sub(a0).normalize());
          }
          const dm = new T.MeshBasicMaterial({ color: '#58b8ff', transparent: true, opacity: 0.95 });
          for (let i = 0; i < 26; i++) { const s0 = new T.Mesh(new T.SphereGeometry(0.032, 8, 6), dm); s0.visible = false; g.add(s0); drops.push(s0); }
        }
        dev.labelY = 0.62;
        dev.update = (s) => {
          dev.on = s && s.state === 'on';
          pipeMat.emissiveIntensity = dev.on ? 0.35 : 0;
          swLed.material.color.set(dev.on ? '#38e07b' : '#333');
          drops.forEach((d0) => (d0.visible = dev.on));
          let st = s ? (dev.on ? 'Pumping' : 'Off') : '';
          const pw = this._st(d.key + '_power');
          if (dev.on && pw && !isNaN(parseFloat(pw.state))) st += ' · ' + Math.round(parseFloat(pw.state)) + 'W';
          const ov = this._st(d.key + '_overload');
          dev.alarm = !!ov && ov.state === 'on';
          if (dev.alarm) st = 'OVERLOAD' + (dev.on ? ' · on' : '');
          dev.state = st; dev.active = dev.on; dev.color = '88,184,255';
        };
        dev.tick = (dt, t) => {
          if (!dev.on) return false;
          rotor.rotation.x += dt * 25;
          if (path) drops.forEach((d0, i) => d0.position.copy(path.getPointAt(((t * 0.18) + i / drops.length) % 1)));
          return true;
        };
        dev.toggle = 'switch';
        break;
      }

      case 'tank': {
        // Overhead tank on a steel stand, overflow pipe on the east side with the
        // T300 probes inside; a leak = water spilling from the overflow + puddle.
        const TB = this.TB, TH = this.TH, R = 0.42;
        const steel = this._mat('#5c636c', { metalness: 0.45, roughness: 0.45 });
        this._box(1.0, 0.06, 1.0, '#8d8a84', 0, TB - 0.03, 0, g);
        for (const [sx, sz] of [[-0.44, -0.44], [0.44, -0.44], [-0.44, 0.44], [0.44, 0.44]]) this._box(0.06, TB - 0.06, 0.06, steel, sx, (TB - 0.06) / 2, sz, g);
        const dy = TB - 0.3, L = Math.hypot(dy, 0.88);
        for (const s0 of [-1, 1]) {
          const a = this._box(0.03, 0.03, L, steel, s0 * 0.44, 0.12 + dy / 2, 0, g); a.rotation.x = -s0 * Math.atan2(dy, 0.88);
          const b = this._box(L, 0.03, 0.03, steel, 0, 0.12 + dy / 2, s0 * 0.44, g); b.rotation.z = s0 * Math.atan2(dy, 0.88);
        }
        const tankMat = this._mat('#17191c', { roughness: 0.55 });
        this._cyl(R, R * 0.96, TH, tankMat, 0, TB + TH / 2, 0, g, 32);
        for (let i = 1; i <= 4; i++) this._cyl(R + 0.012, R + 0.012, 0.025, '#0d0e10', 0, TB + (i * TH) / 5, 0, g, 32);
        const dome = new T.Mesh(new T.SphereGeometry(R, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2), tankMat);
        dome.scale.y = 0.25; dome.position.y = TB + TH; g.add(dome);
        this._cyl(0.15, 0.15, 0.05, '#24272b', 0, TB + TH + 0.11, 0, g, 24);
        // overflow pipe: out of the south side, elbow down inside the tank room
        const pvc = this._mat('#d7d9dc', { roughness: 0.5 });
        const OY = TB + TH - 0.1, OZ = 0.5, OUT = OY - 0.14;
        const h1 = this._cyl(0.026, 0.026, OZ - R + 0.03, pvc, 0, OY, (R - 0.03 + OZ) / 2, g, 10); h1.rotation.x = Math.PI / 2;
        this._cyl(0.026, 0.026, 0.14, pvc, 0, OY - 0.07, OZ, g, 10);
        this._cyl(0.033, 0.033, 0.035, pvc, 0, OUT + 0.017, OZ, g, 10);
        // T300 sensor on the floor, probe wire running up into the overflow pipe
        const puckMat = new T.MeshStandardMaterial({ color: '#f2f2f2', emissive: new T.Color('#ff2020'), emissiveIntensity: 0, roughness: 0.4 });
        const puck = new T.Mesh(new T.CylinderGeometry(0.055, 0.062, 0.035, 20), puckMat); puck.position.set(0.3, 0.018, 0.42); g.add(puck);
        const wire = new T.CatmullRomCurve3([new T.Vector3(0.3, 0.03, 0.42), new T.Vector3(0.24, 0.5, 0.5), new T.Vector3(0.12, 1.3, 0.51), new T.Vector3(0.02, OUT + 0.02, OZ)]);
        g.add(new T.Mesh(new T.TubeGeometry(wire, 24, 0.005, 5, false), this._mat('#222')));
        // beacon on the lid
        this._cyl(0.045, 0.05, 0.03, '#222', 0, TB + TH + 0.15, 0, g, 16);
        const beaconMat = new T.MeshStandardMaterial({ color: '#5a0d0d', emissive: new T.Color('#ff1a1a'), emissiveIntensity: 0, roughness: 0.3, transparent: true, opacity: 0.95 });
        const beacon = new T.Mesh(new T.SphereGeometry(0.045, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), beaconMat);
        beacon.scale.y = 1.4; beacon.position.y = TB + TH + 0.165; g.add(beacon);
        const bHalo = new T.Sprite(new T.SpriteMaterial({ map: this._glowTex(), color: '#ff2a2a', transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
        bHalo.scale.set(0.9, 0.9, 1); bHalo.position.y = TB + TH + 0.2; g.add(bHalo);
        const pl = new T.PointLight('#ff2a2a', 0, 3.5, 1.2); pl.position.set(0, TB + TH + 0.3, 0.2); g.add(pl);
        // water sheeting over the rim
        const streak = this._canvasTex(64, 128, (c, w, h) => {
          c.clearRect(0, 0, w, h);
          for (let k = 0; k < 40; k++) { const xx = (k * 23) % w, y0 = (k * 37) % h, len = 20 + (k * 13) % 50; const gr = c.createLinearGradient(0, y0, 0, y0 + len); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(xx, y0, 2, len); c.fillRect(xx, y0 - h, 2, len); }
        }, 3, 1);
        const sheetMat = new T.MeshBasicMaterial({ color: '#8fd0ff', map: streak, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending });
        const sheet = new T.Mesh(new T.CylinderGeometry(R + 0.016, R * 0.97 + 0.016, TH * 0.7, 32, 1, true), sheetMat);
        sheet.position.y = TB + TH * 0.65; g.add(sheet);
        // stream, drops, puddle, ripples
        const waterMat = new T.MeshStandardMaterial({ color: '#4ea3ff', transparent: true, opacity: 0, roughness: 0.05, metalness: 0.15, depthWrite: false });
        const puddle = new T.Mesh(new T.CircleGeometry(0.45, 40), waterMat);
        puddle.rotation.x = -Math.PI / 2; puddle.position.set(-0.05, 0.007, 0.32); puddle.scale.setScalar(0.01); g.add(puddle);
        const streamMat = new T.MeshBasicMaterial({ color: '#8fd0ff', transparent: true, opacity: 0, depthWrite: false });
        const stream = new T.Mesh(new T.CylinderGeometry(0.014, 0.022, OUT, 8, 1, true), streamMat);
        stream.position.set(0, OUT / 2, OZ); g.add(stream);
        const drops = [], dmat = new T.MeshBasicMaterial({ color: '#a8dcff', transparent: true, opacity: 0.9 });
        for (let k = 0; k < 12; k++) { const m = new T.Mesh(new T.SphereGeometry(0.018, 8, 6), dmat); m.scale.y = 1.8; m.visible = false; g.add(m); drops.push(m); }
        const ripples = [];
        for (let k = 0; k < 3; k++) {
          const r = new T.Mesh(new T.RingGeometry(0.05, 0.065, 32), new T.MeshBasicMaterial({ color: '#cfeaff', transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false }));
          r.rotation.x = -Math.PI / 2; r.position.set(0, 0.012, OZ - 0.04); g.add(r); ripples.push(r);
        }
        // sight gauge showing the level sensor (if linked)
        const ga = -0.6, gx = Math.sin(ga) * (R + 0.035), gz = Math.cos(ga) * (R + 0.035), GH = TH * 0.86;
        const tube = new T.Mesh(new T.CylinderGeometry(0.024, 0.024, GH, 12, 1, true), new T.MeshStandardMaterial({ color: '#dfe8f0', transparent: true, opacity: 0.28, roughness: 0.1, side: T.DoubleSide, depthWrite: false }));
        tube.position.set(gx, TB + 0.05 + GH / 2, gz); g.add(tube);
        for (const yy of [TB + 0.05, TB + 0.05 + GH]) this._cyl(0.03, 0.03, 0.02, '#2a2d32', gx, yy, gz, g, 12);
        const fillGeo = new T.CylinderGeometry(0.018, 0.018, GH, 12); fillGeo.translate(0, GH / 2, 0);
        const fill = new T.Mesh(fillGeo, new T.MeshBasicMaterial({ color: '#3d9bff' }));
        fill.position.set(gx, TB + 0.05, gz); fill.scale.y = 0.001; fill.visible = false; g.add(fill);
        dev.level = 0;
        dev.labelY = TB + TH + 0.45;
        dev.update = (s) => {
          dev.leak = !!s && s.state === 'on';
          dev.state = s ? (dev.leak ? 'OVERFLOW!' : (s.state === 'off' ? 'Dry' : s.state)) : '';
          const lv = this._st(d.key + '_level'), pct = lv ? parseFloat(lv.state) : NaN;
          fill.visible = !isNaN(pct);
          if (!isNaN(pct)) {
            const f = Math.max(0, Math.min(100, pct)) / 100;
            fill.scale.y = Math.max(0.001, f);
            fill.material.color.set(f < 0.2 ? '#ff6a3d' : f < 0.4 ? '#ffb03f' : '#3d9bff');
            dev.state = (dev.state ? dev.state + ' · ' : '') + Math.round(pct) + '%';
            if (!s) dev.linked = true;
          }
          dev.alarm = dev.leak; dev.active = dev.leak; dev.color = '255,60,60';
          stream.visible = dev.leak; drops.forEach((m) => (m.visible = dev.leak));
          if (!dev.leak) { puckMat.emissiveIntensity = 0; beaconMat.emissiveIntensity = 0; bHalo.material.opacity = 0; sheetMat.opacity = 0; pl.intensity = 0; streamMat.opacity = 0; ripples.forEach((r) => (r.material.opacity = 0)); }
        };
        dev.tick = (dt, t) => {
          dev.level = Math.max(0, Math.min(1, dev.level + (dev.leak ? dt * 0.3 : -dt * 0.12)));
          waterMat.opacity = 0.7 * Math.min(1, dev.level * 3);
          puddle.scale.setScalar(Math.max(0.01, 0.2 + 0.8 * dev.level));
          if (!dev.leak) return dev.level > 0;
          const blink = Math.sin(t * 10) > 0 ? 1 : 0.15;
          puckMat.emissiveIntensity = 0.9 * blink; beaconMat.emissiveIntensity = 2.5 * blink; bHalo.material.opacity = 0.9 * blink; pl.intensity = 2.6 * blink;
          sheetMat.opacity = 0.55; streak.offset.y += dt * 1.1;
          streamMat.opacity = 0.45 + 0.2 * Math.sin(t * 23);
          drops.forEach((m, i) => {
            const p = (t * 1.6 + i / drops.length) % 1;
            m.position.set(Math.sin(i * 7.1) * 0.02, OUT * (1 - p * p), OZ + Math.cos(i * 3.3) * 0.02);
          });
          ripples.forEach((r, i) => { const p = (t * 0.9 + i / 3) % 1; r.scale.setScalar(1 + p * 5 * (0.4 + dev.level)); r.material.opacity = 0.7 * (1 - p); });
          return true;
        };
        dev.toggle = 'info';
        break;
      }

      case 'motion': {
        const [fx, fz] = d.face;
        this._box(0.1, 0.1, 0.04, '#f4f4f4', fx * 0.02, d.y, fz * 0.02, g);
        const lens = new T.Mesh(new T.SphereGeometry(0.04, 12, 8), this._mat('#d0d6dc', { roughness: 0.2 }));
        lens.position.set(fx * 0.05, d.y, fz * 0.05); g.add(lens);
        dev.point = this._toWorld(g, fx * 0.06, d.y, fz * 0.06);
        const coneMat = new T.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending });
        const cone = new T.Mesh(new T.ConeGeometry(0.55, 0.95, 24, 1, true), coneMat);
        cone.position.set(0, d.y - 0.3, fz * 0.42); cone.rotation.x = fz < 0 ? 0.9 : -0.9; g.add(cone);
        dev.labelY = d.y + 0.3;
        dev.update = (s) => {
          dev.on = !!s && s.state === 'on';
          dev.state = s ? (dev.on ? 'Motion' : 'Clear') : ''; dev.active = dev.on; dev.color = '255,210,63';
          if (!dev.on) coneMat.opacity = 0;
        };
        dev.tick = (dt, t) => { if (!dev.on) return false; coneMat.opacity = 0.12 + 0.1 * Math.sin(t * 6); return true; };
        dev.toggle = 'info';
        break;
      }

      case 'temp': {
        this._box(0.12, 0.12, 0.03, '#f4f4f4', 0, d.y, 0.015, g);
        const led = new T.Mesh(new T.SphereGeometry(0.02, 8, 6), new T.MeshBasicMaterial({ color: '#444' }));
        led.position.set(0, d.y, 0.035); g.add(led);
        dev.labelY = d.y + 0.25;
        dev.update = (s) => {
          const v = s ? parseFloat(s.state) : NaN;
          const h = this._st(d.key + '_humidity');
          let txt = isNaN(v) ? (s ? s.state : '') : v.toFixed(1) + '°C';
          if (h && !isNaN(parseFloat(h.state))) txt += ' · ' + Math.round(parseFloat(h.state)) + '%';
          const col = isNaN(v) ? '#444' : v < 25 ? '#3fc8ff' : v < 30 ? '#ffb03f' : '#ff4d3d';
          led.material.color.set(col);
          dev.state = txt; dev.active = !isNaN(v);
          const c = new T.Color(col); dev.color = [c.r, c.g, c.b].map((q) => Math.round(q * 255)).join(',');
        };
        dev.toggle = 'info';
        break;
      }

      case 'display': {
        const mon = new T.Group(); mon.position.y = 0.75; g.add(mon);
        this._box(0.04, 0.34, 0.56, '#111317', 0, 0.26, 0, mon);
        this._box(0.12, 0.02, 0.16, '#222', 0, 0.01, 0, mon);
        this._box(0.03, 0.1, 0.03, '#222', 0, 0.06, 0, mon);
        const scr = new T.Mesh(new T.PlaneGeometry(0.52, 0.3), new T.MeshBasicMaterial({ color: '#05070a' }));
        scr.rotation.y = Math.PI / 2; scr.position.set(0.021, 0.26, 0); mon.add(scr);
        dev.labelY = 1.35;
        dev.update = (s) => {
          const on = !s || s.state === 'on';
          scr.material.color.set(on ? '#1d4e86' : '#05070a');
          dev.state = s ? (on ? 'Online' : 'Off') : ''; dev.active = !!s && on; dev.color = '74,158,255';
        };
        dev.toggle = 'info';
        break;
      }

      case 'nas': {
        this._box(0.2, 0.24, 0.24, '#1b1d21', 0, 0.87, 0, g);
        const leds = [];
        for (let i = 0; i < 4; i++) { const l = new T.Mesh(new T.BoxGeometry(0.01, 0.012, 0.03), new T.MeshBasicMaterial({ color: '#35e06a' })); l.position.set(0.101, 0.94 - i * 0.04, -0.06); g.add(l); leds.push(l); }
        dev.labelY = 1.15;
        dev.update = (s) => {
          const on = !s || s.state === 'on' || s.state === 'home';
          dev.on = !!s && on;   // only blink when linked (keeps an idle kiosk from rendering nonstop)
          leds.forEach((l) => l.material.color.set(on ? '#35e06a' : '#0f3a1c'));
          dev.state = s ? (on ? 'Online' : s.state) : ''; dev.active = dev.on; dev.color = '53,224,106';
        };
        dev.tick = (dt, t) => { if (!dev.on) return false; leds.forEach((l, i) => l.material.color.set(Math.sin(t * (7 + i * 3) + i) > 0.2 ? '#35e06a' : '#0f3a1c')); return true; };
        dev.toggle = 'info';
        break;
      }

      case 'pc': {
        this._box(0.16, 0.34, 0.3, '#20232a', 0, 0.92, 0, g);
        const led = new T.Mesh(new T.SphereGeometry(0.012, 8, 6), new T.MeshBasicMaterial({ color: '#5aa9ff' }));
        led.position.set(-0.081, 1.03, -0.1); g.add(led);
        dev.labelY = 1.3;
        dev.update = (s) => { const on = !s || s.state === 'on'; led.material.color.set(on ? '#5aa9ff' : '#222'); dev.state = s ? (on ? 'On' : 'Off') : ''; dev.active = !!s && on; dev.color = '90,169,255'; };
        dev.toggle = 'info';
        break;
      }

      case 'alexa': {
        const base = 0;
        this._cyl(0.06, 0.065, 0.1, '#23262c', 0, base + 0.05, 0, g, 20);
        const ring = new T.Mesh(new T.TorusGeometry(0.052, 0.008, 6, 28), new T.MeshBasicMaterial({ color: '#0d3a4a' }));
        ring.rotation.x = Math.PI / 2; ring.position.y = base + 0.1; g.add(ring);
        dev.labelY = base + 0.3;
        dev.update = (s) => {
          dev.on = !!s && ['playing', 'on', 'buffering'].includes(s.state);
          if (!dev.on) ring.material.color.set('#0d3a4a');
          dev.state = s ? s.state : ''; dev.active = dev.on; dev.color = '0,200,255';
        };
        dev.tick = (dt, t) => { if (!dev.on) return false; ring.material.color.setHSL(0.53, 1, 0.35 + 0.2 * Math.sin(t * 4)); return true; };
        dev.toggle = 'info';
        break;
      }

      case 'camera': {
        // Pan / tilt follow the real camera: shared input_number helpers if
        // present, otherwise the card counts move-button presses + presets.
        const n = d.key;
        const head = d.heading != null ? +d.heading : (this._cfg[n + '_heading'] != null ? +this._cfg[n + '_heading'] : 180);
        this._cams.push(n);
        const toYaw = (h) => { const r0 = (h * Math.PI) / 180; return Math.atan2(Math.sin(r0), -Math.cos(r0)); };
        this._cyl(0.018, 0.022, 0.84, '#9aa0a8', 0, 0.42, 0, g, 8);
        this._cyl(0.075, 0.075, 0.035, '#ededed', 0, 0.86, 0, g, 20);
        const panG = new T.Group(); panG.position.y = 1.0; g.add(panG);
        this._cyl(0.07, 0.08, 0.1, '#f2f2f2', 0, -0.09, 0, panG, 20);
        const tiltG = new T.Group(); panG.add(tiltG);
        const body = new T.Mesh(new T.SphereGeometry(0.1, 18, 14), this._mat('#f7f7f7', { roughness: 0.3 }));
        tiltG.add(body);
        const lens = new T.Mesh(new T.CircleGeometry(0.048, 18), new T.MeshBasicMaterial({ color: '#0b0d10' }));
        lens.position.z = 0.097; tiltG.add(lens);
        const dot = new T.Mesh(new T.SphereGeometry(0.012, 8, 6), new T.MeshBasicMaterial({ color: '#333' }));
        dot.position.set(0.05, 0.045, 0.085); tiltG.add(dot);
        const coneA = Math.max(0.03, Math.min(0.6, this._cfg.camera_cone_opacity != null ? +this._cfg.camera_cone_opacity : 0.2));
        const TH = Math.tan(0.55), TV = Math.tan(0.3), FL = 1.45, ex = FL * TH, ey = FL * TV;
        const A = [0, 0, 0], TL = [-ex, ey, FL], TR = [ex, ey, FL], BR = [ex, -ey, FL], BL = [-ex, -ey, FL];
        const vtx = [];
        for (const tri of [[A, TL, TR], [A, TR, BR], [A, BR, BL], [A, BL, TL]]) for (const q of tri) vtx.push(q[0], q[1], q[2]);
        const fgeo = new T.BufferGeometry(); fgeo.setAttribute('position', new T.Float32BufferAttribute(vtx, 3));
        const fovMat = new T.ShaderMaterial({
          uniforms: { uColor: { value: new T.Color('#3fe0c5') }, uOpacity: { value: 0 } },
          vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: [
            'uniform vec3 uColor; uniform float uOpacity; varying vec3 vP;',
            'void main() {',
            '  float z = max(vP.z, 1e-4); float t = z / ' + FL.toFixed(3) + ';',
            '  float ax = abs(vP.x) / (z * ' + TH.toFixed(4) + '); float ay = abs(vP.y) / (z * ' + TV.toFixed(4) + ');',
            '  float edge = 1.0 - smoothstep(0.2, 1.0, min(ax, ay));',            // soft side edges
            '  float len = smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.25, 1.0, t));',  // fades out with distance
            '  gl_FragColor = vec4(uColor, uOpacity * edge * len);',
            '  #include <colorspace_fragment>',
            '}'].join('\n'),
          transparent: true, depthWrite: false, side: T.FrontSide,
        });
        const fov = new T.Mesh(fgeo, fovMat);
        fov.rotation.x = 0.35; fov.position.set(0, 0, 0.09); fov.renderOrder = 3; fov.userData.noHit = true; tiltG.add(fov);
        dev.yaw = dev.tYaw = toYaw(head); dev.tilt = dev.tTilt = 0;
        panG.rotation.y = dev.yaw;
        dev.labelY = 0.62;
        dev.update = (s) => {
          const on = this._st(n + '_online');
          const live = on ? on.state === 'on' : (!!s && !['unavailable', 'unknown', 'off'].includes(s.state));
          const m = this._st(n + '_motion');
          dev.motion = !!m && m.state === 'on';
          dev.live = live;
          const pt = this._ptz(n);
          const ny = toYaw(head + pt.pan);
          if (dev.tYaw != null && Math.abs(ny - dev.tYaw) > 1e-3) dev.flash = performance.now() + 900;
          dev.tYaw = ny;
          dev.tTilt = (Math.max(-60, Math.min(60, pt.tilt)) * Math.PI) / 180;
          fovMat.uniforms.uColor.value.set(dev.motion ? '#ff4040' : '#3fe0c5');
          fovMat.uniforms.uOpacity.value = live ? coneA : 0;
          dot.material.color.set(live ? '#ff3030' : '#333');
          const pa = Math.round(pt.pan);
          dev.state = s ? (dev.motion ? 'Motion' : (live ? 'Live' : 'Offline')) + (pa ? ' · ' + Math.abs(pa) + '°' + (pa > 0 ? 'R' : 'L') : '') : '';
          dev.active = live; dev.color = dev.motion ? '255,64,64' : '63,224,197';
        };
        dev.tick = (dt, t) => {
          let dy = dev.tYaw - dev.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          const dtl = dev.tTilt - dev.tilt;
          let moving = Math.abs(dy) > 0.002 || Math.abs(dtl) > 0.002;
          if (moving) {
            const k = Math.min(1, dt * 2.5);
            dev.yaw += dy * k; dev.tilt += dtl * k;
            panG.rotation.y = dev.yaw; tiltG.rotation.x = -dev.tilt;
          }
          if (dev.motion) { fovMat.uniforms.uOpacity.value = coneA * (1 + 0.8 * (0.5 + 0.5 * Math.sin(t * 8))); moving = true; }
          else if (dev.live) {
            const fl = dev.flash && dev.flash > performance.now();
            fovMat.uniforms.uOpacity.value = coneA * (fl || moving ? 2 : 1);
            if (fl) moving = true;
          }
          return moving;
        };
        dev.toggle = 'info';
        break;
      }

      case 'ups': {
        // Tower UPS; power leads to the NAS / PC / monitors next to it.
        const body = this._mat('#1b1d21', { roughness: 0.55 });
        this._box(0.17, 0.34, 0.36, body, 0, 0.17, 0, g);
        this._box(0.005, 0.3, 0.32, this._mat('#26292e', { roughness: 0.3 }), 0.086, 0.17, 0, g);   // front fascia (faces the hall)
        const lcdC = document.createElement('canvas'); lcdC.width = 128; lcdC.height = 64;
        const lcdT = new T.CanvasTexture(lcdC); lcdT.colorSpace = T.SRGBColorSpace;
        const lcd = new T.Mesh(new T.PlaneGeometry(0.15, 0.075), new T.MeshBasicMaterial({ map: lcdT }));
        lcd.rotation.y = Math.PI / 2; lcd.position.set(0.09, 0.25, 0); g.add(lcd);
        const ledMat = new T.MeshBasicMaterial({ color: '#333' });
        const led = new T.Mesh(new T.TorusGeometry(0.022, 0.006, 6, 20), ledMat);
        led.rotation.y = Math.PI / 2; led.position.set(0.09, 0.12, 0); g.add(led);
        // power leads up to the desk gear
        const leadMat = new T.MeshStandardMaterial({ color: '#16181b', emissive: new T.Color('#ffab3d'), emissiveIntensity: 0, roughness: 0.7 });
        // feeds: listed ids, or the NAS / PC / monitors within 2.5 m
        const feeds = this._items.filter((o) => (Array.isArray(d.feeds) ? d.feeds.includes(o.id) : ['nas', 'pc', 'display'].includes(o.type)) && this._show(o.id));
        for (const o of feeds) {
          const [qx, qz] = this._P(o.x, o.y);
          if (!Array.isArray(d.feeds) && Math.hypot(qx - x, qz - z) > 2.5) continue;
          const hy0 = (o.elev != null && o.elev !== '' ? +o.elev : 0.75) + (o.type === 'display' ? 0.01 : 0);
          const q = this._toLocal(g, qx, hy0, qz); const dx = q.x, dz = q.z, hy = q.y;
          const c = new T.CatmullRomCurve3([new T.Vector3(-0.07, 0.3, 0), new T.Vector3(dx * 0.4, 0.42, dz * 0.4 + 0.05), new T.Vector3(dx * 0.85, hy - 0.02, dz * 0.85), new T.Vector3(dx, hy + 0.02, dz)]);
          g.add(new T.Mesh(new T.TubeGeometry(c, 16, 0.007, 5, false), leadMat));
        }
        const draw = (pct, mode) => {
          const c = lcdC.getContext('2d'); c.fillStyle = '#05080b'; c.fillRect(0, 0, 128, 64);
          const col = mode === 'off' ? '#2a3038' : mode === 'batt' ? (pct < 20 ? '#ff4d3d' : '#ffab3d') : '#4ade80';
          c.strokeStyle = col; c.lineWidth = 3; c.strokeRect(8, 16, 56, 32); c.fillStyle = col; c.fillRect(64, 26, 5, 12);
          if (!isNaN(pct)) c.fillRect(12, 20, Math.max(0, Math.min(1, pct / 100)) * 48, 24);
          c.font = 'bold 24px monospace'; c.textBaseline = 'middle'; c.fillText(isNaN(pct) ? '--' : Math.round(pct) + '', 76, 33);
          lcdT.needsUpdate = true;
        };
        draw(NaN, 'off');
        dev.labelY = 0.55;
        dev.update = (s) => {
          const st = s ? String(s.state).toLowerCase() : '';
          const bat = parseFloat((this._st(d.key + '_battery') || {}).state), load = parseFloat((this._st(d.key + '_load') || {}).state);
          dev.onBatt = !!s && st !== 'online' && !['unavailable', 'unknown', ''].includes(st);
          const low = dev.onBatt && !isNaN(bat) && bat < 20;
          draw(bat, !s || ['unavailable', 'unknown'].includes(st) ? 'off' : dev.onBatt ? 'batt' : 'online');
          ledMat.color.set(!s ? '#333' : dev.onBatt ? (low ? '#ff4d3d' : '#ffab3d') : '#4ade80');
          if (!dev.onBatt) leadMat.emissiveIntensity = 0;
          const b = isNaN(bat) ? '' : Math.round(bat) + '%';
          dev.state = !s ? '' : dev.onBatt ? 'On battery' + (b ? ' · ' + b : '') : (b || s.state) + (isNaN(load) ? '' : ' · ' + Math.round(load) + '% load');
          dev.active = !!s; dev.alarm = low;
          dev.color = dev.onBatt ? '255,171,61' : '74,222,128';
        };
        dev.tick = (dt, t) => {
          if (!dev.onBatt) return false;
          const blink = Math.sin(t * 6) > 0;
          ledMat.color.set(blink ? '#ffab3d' : '#3a2a10');
          leadMat.emissiveIntensity = 0.35 + 0.35 * Math.sin(t * 4);
          return true;
        };
        dev.toggle = 'info';
        break;
      }

      case 'plug': {
        const wy = d.y;
        this._box(0.08, 0.11, 0.015, '#f2f2f2', 0, wy, 0.008, g);
        this._box(0.06, 0.07, 0.045, this._mat('#fafafa', { roughness: 0.4 }), 0, wy, 0.035, g);
        const ledM = new T.MeshBasicMaterial({ color: '#333' });
        const led = new T.Mesh(new T.SphereGeometry(0.009, 8, 6), ledM); led.position.set(0.018, wy + 0.022, 0.059); g.add(led);
        const halo = new T.Sprite(new T.SpriteMaterial({ map: this._glowTex(), color: '#3dff8a', transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
        halo.scale.set(0.16, 0.16, 1); halo.position.set(0.018, wy + 0.022, 0.07); g.add(halo);
        dev.labelY = wy + 0.25;
        dev.update = (s) => {
          const on = !!s && s.state === 'on';
          ledM.color.set(on ? '#3dff8a' : '#333'); halo.material.opacity = on ? 0.7 : 0;
          dev.state = s ? (on ? 'On' : s.state === 'off' ? 'Off' : s.state) : ''; dev.active = on; dev.color = '61,255,138';
        };
        dev.toggle = 'switch';
        break;
      }

      case 'sensor':
      case 'contact': {
        const wy = d.y, isC = d.type === 'contact';
        const body = this._mat('#f4f4f4', { roughness: 0.4 });
        this._box(isC ? 0.035 : 0.1, isC ? 0.1 : 0.1, 0.03, body, isC ? -0.03 : 0, wy, 0.015, g);
        const mag = isC ? this._box(0.025, 0.08, 0.025, body, 0.02, wy, 0.0125, g) : null;
        const ledM = new T.MeshBasicMaterial({ color: '#444' });
        const led = new T.Mesh(new T.SphereGeometry(0.012, 8, 6), ledM); led.position.set(isC ? -0.03 : 0, wy + 0.03, 0.032); g.add(led);
        const halo = new T.Sprite(new T.SpriteMaterial({ map: this._glowTex(), color: '#ffb03f', transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
        halo.scale.set(0.3, 0.3, 1); halo.position.set(0, wy, 0.06); g.add(halo);
        dev.labelY = wy + 0.25;
        dev.update = (s) => {
          if (isC || String(this._ent[d.key] || '').startsWith('binary_sensor.')) {
            const open = !!s && s.state === 'on';
            if (mag) mag.position.x = open ? 0.075 : 0.02;
            ledM.color.set(open ? '#ffb03f' : '#444'); halo.material.opacity = open ? 0.6 : 0;
            const dc = s && s.attributes && s.attributes.device_class;
            const words = { door: ['Open', 'Closed'], window: ['Open', 'Closed'], garage_door: ['Open', 'Closed'], opening: ['Open', 'Closed'], moisture: ['Wet', 'Dry'], smoke: ['Smoke!', 'Clear'], gas: ['Gas!', 'Clear'] }[dc] || (isC ? ['Open', 'Closed'] : ['On', 'Off']);
            dev.state = s ? (open ? words[0] : s.state === 'off' ? words[1] : s.state) : '';
            dev.active = open; dev.alarm = open && ['smoke', 'gas', 'moisture'].includes(dc); dev.color = '255,176,63';
          } else {
            const v = s ? parseFloat(s.state) : NaN;
            const u = s && s.attributes ? s.attributes.unit_of_measurement || '' : '';
            dev.state = s ? (isNaN(v) ? s.state : (Math.abs(v) >= 100 ? Math.round(v) : +v.toFixed(1)) + (u ? (u.length > 2 ? ' ' : '') + u : '')) : '';
            ledM.color.set(isNaN(v) ? '#444' : '#4aa8ff'); halo.material.opacity = 0;
            dev.active = !isNaN(v); dev.color = '74,168,255';
          }
        };
        dev.toggle = 'info';
        break;
      }

      case 'ac': {
        const wy = d.y;
        const body = this._mat('#f3f4f6', { roughness: 0.35 });
        this._roundBox(0.84, 0.24, 0.2, 0.04, body, 0, wy, 0.1, g);
        this._box(0.8, 0.01, 0.005, this._mat('#d9dbe0'), 0, wy + 0.06, 0.201, g);
        const flap = this._box(0.72, 0.012, 0.07, this._mat('#e4e6ea', { roughness: 0.4 }), 0, wy - 0.11, 0.17, g);
        const ledM = new T.MeshBasicMaterial({ color: '#333' });
        const led = new T.Mesh(new T.SphereGeometry(0.008, 8, 6), ledM); led.position.set(0.32, wy - 0.05, 0.202); g.add(led);
        // airflow: points streaming out of the vent
        const N = 70, pos = new Float32Array(N * 3), seeds = [];
        for (let i = 0; i < N; i++) seeds.push([(Math.random() - 0.5) * 0.7, Math.random(), Math.random()]);
        const ag = new T.BufferGeometry(); ag.setAttribute('position', new T.BufferAttribute(pos, 3));
        const am = new T.PointsMaterial({ size: 0.05, map: this._glowTex(), color: '#7fd8ff', transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending });
        const air = new T.Points(ag, am); air.visible = false; g.add(air);
        const COL = { cool: '#7fd8ff', heat: '#ffa64d', heat_cool: '#a0ffd0', auto: '#a0ffd0', dry: '#c8e6ff', fan_only: '#eef6ff' };
        dev.labelY = wy + 0.3;
        dev.update = (s) => {
          const st = s ? s.state : 'off';
          dev.on = !!s && !['off', 'unavailable', 'unknown'].includes(st);
          const a = (s && s.attributes) || {};
          const mode = st === 'on' ? 'cool' : st;
          am.color.set(COL[mode] || '#7fd8ff');
          air.visible = dev.on; flap.rotation.x = dev.on ? 0.6 : 0; flap.position.z = dev.on ? 0.19 : 0.17;
          ledM.color.set(dev.on ? (COL[mode] || '#7fd8ff') : '#333');
          const tgt = a.temperature != null ? Math.round(a.temperature * 2) / 2 + '°' : '';
          const cur = a.current_temperature != null ? Math.round(a.current_temperature) + '°' : '';
          const word = { cool: 'Cool', heat: 'Heat', heat_cool: 'Auto', auto: 'Auto', dry: 'Dry', fan_only: 'Fan', on: 'On' }[st] || (st === 'off' ? 'Off' : st);
          dev.state = s ? [word, dev.on ? tgt : '', cur ? '(' + cur + ')' : ''].filter(Boolean).join(' · ').replace(' · (', ' (') : '';
          dev.active = dev.on; const c0 = new T.Color(COL[mode] || '#7fd8ff'); dev.color = [c0.r, c0.g, c0.b].map((q) => Math.round(q * 255)).join(',');
        };
        dev.tick = (dt, t) => {
          if (!dev.on) return false;
          for (let i = 0; i < N; i++) {
            const [sx, sp, ph] = seeds[i]; const p0 = (t * (0.35 + 0.3 * sp) + ph) % 1;
            pos[i * 3] = sx * (1 + p0 * 0.6); pos[i * 3 + 1] = wy - 0.12 - p0 * 0.55 * (0.6 + sp * 0.5); pos[i * 3 + 2] = 0.2 + p0 * (0.9 + sp * 0.5);
          }
          ag.attributes.position.needsUpdate = true; am.opacity = 0.55;
          return 'slow';
        };
        dev.toggle = 'switch';
        break;
      }

      case 'ather': {
        // Socket on the outside of the south wall
        this._box(0.16, 0.16, 0.03, '#efefef', 0, 0.4, 0.015, g);
        const sled = new T.Mesh(new T.SphereGeometry(0.014, 8, 6), new T.MeshBasicMaterial({ color: '#333' }));
        sled.position.set(0.05, 0.45, 0.035); g.add(sled);
        // Ather 450X in white, parked on the grass beside the socket
        const sc = new T.Group(); sc.position.set(0.95, 0, 0.56); g.add(sc);
        this._buildAther(sc);
        // charging cable: socket → port under the seat on the scooter's left side
        const cMat = new T.MeshStandardMaterial({ color: '#202225', emissive: new T.Color('#2bff7a'), emissiveIntensity: 0, roughness: 0.6 });
        const curve = new T.CatmullRomCurve3([new T.Vector3(0, 0.38, 0.035), new T.Vector3(0.12, 0.05, 0.16), new T.Vector3(0.45, 0.03, 0.3), new T.Vector3(0.7, 0.5, sc.position.z - 0.175)]);
        g.add(new T.Mesh(new T.TubeGeometry(curve, 28, 0.012, 6, false), cMat));
        dev.labelY = 0.95;
        dev.update = (s) => {
          dev.on = !!s && s.state === 'on';
          sled.material.color.set(dev.on ? '#2bff7a' : '#333');
          sc.userData.setCharging(dev.on);
          if (!dev.on) cMat.emissiveIntensity = 0;
          dev.state = s ? (dev.on ? 'Charging' : 'Off') : ''; dev.active = dev.on; dev.color = '43,255,122';
        };
        dev.tick = (dt, t) => { if (!dev.on) return false; cMat.emissiveIntensity = 0.5 + 0.5 * Math.sin(t * 3); sc.userData.tick(t); return true; };
        dev.toggle = 'switch';
        break;
      }
    }

    g.traverse((o) => { if (o.isMesh && !o.userData.noHit && !(o.material && o.material.blending === T.AdditiveBlending)) { o.userData.key = d.key; this._hit.push(o); } });
    this._dev[d.key] = dev;
  }

  // White Ather 450X, built from side profiles (x = forward, y = up, z = across).
  _buildAther(sc) {
    const T = this.T;
    const white = new T.MeshStandardMaterial({ color: '#f1f2f4', roughness: 0.28, metalness: 0.08 });
    const grey = this._mat('#4b5058', { roughness: 0.5 });
    const black = this._mat('#141517', { roughness: 0.6 });
    const metal = this._mat('#9aa1aa', { metalness: 0.6, roughness: 0.35 });
    const cl = (v) => Math.max(0, Math.min(1, v));
    const prof = (pts, depth, mat, z, bevel, taper) => {
      const sh = new T.Shape(); sh.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
      const bv = bevel != null ? bevel : 0.025;
      const geo = new T.ExtrudeGeometry(sh, { depth: depth - 2 * bv, bevelEnabled: bv > 0, bevelThickness: bv, bevelSize: bv, bevelSegments: 2, curveSegments: 4 });
      geo.translate(0, 0, -(depth - 2 * bv) / 2);
      if (taper) {   // narrow the panel along its length (pointed nose / tail)
        const pa = geo.attributes.position;
        for (let i = 0; i < pa.count; i++) pa.setZ(i, pa.getZ(i) * taper(pa.getX(i), pa.getY(i)));
        geo.computeVertexNormals();
      }
      const m = new T.Mesh(geo, mat); m.position.z = z || 0; sc.add(m); return m;
    };
    const R = 0.233, FX = 0.646, RX = -0.65;
    // wheels: tyre, dark alloy with 5 spokes, brake disc
    for (const wx of [FX, RX]) {
      const w = new T.Group(); w.position.set(wx, R, 0); sc.add(w);
      const tyre = new T.Mesh(new T.TorusGeometry(R - 0.04, 0.042, 10, 32), black); w.add(tyre);
      const rim = new T.Mesh(new T.CylinderGeometry(R - 0.075, R - 0.075, 0.07, 28, 1, true), this._mat('#2a2d32', { metalness: 0.4, roughness: 0.4 }));
      rim.rotation.x = Math.PI / 2; w.add(rim);
      for (let i = 0; i < 5; i++) { const sp = new T.Mesh(new T.BoxGeometry(0.018, R - 0.09, 0.03), this._mat('#3a3e45', { metalness: 0.4, roughness: 0.4 })); sp.position.y = (R - 0.09) / 2; const a = new T.Group(); a.rotation.z = (i * Math.PI * 2) / 5; a.add(sp); w.add(a); }
      this._cyl(0.03, 0.03, 0.09, metal, 0, 0, 0, w, 12).rotation.x = Math.PI / 2;
      const disc = this._cyl(0.1, 0.1, 0.006, metal, 0, 0, -0.05, w, 24); disc.rotation.x = Math.PI / 2;
    }
    // front fork + steering column
    for (const fz of [-0.075, 0.075]) {
      const a = new T.Vector3(FX, R, fz), b = new T.Vector3(0.47, 0.82, fz), L = a.distanceTo(b);
      const f = this._cyl(0.022, 0.022, L, metal, (a.x + b.x) / 2, (a.y + b.y) / 2, fz, sc, 10);
      f.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    }
    // front fender
    const fend = new T.Mesh(new T.TorusGeometry(R + 0.03, 0.035, 6, 20, Math.PI * 0.62), grey);
    fend.position.set(FX, R, 0); fend.rotation.z = Math.PI * 0.2; fend.scale.z = 1.6; sc.add(fend);
    // front apron (white) with the dark inner leg shield
    prof([[0.30, 0.40], [0.50, 0.46], [0.60, 0.66], [0.63, 0.78], [0.56, 0.93], [0.47, 1.0], [0.39, 1.0], [0.35, 0.88], [0.31, 0.56]], 0.52, white, 0, 0.03,
      (x, y) => (1 - 0.32 * cl((y - 0.45) / 0.55)) * (1 - 0.6 * cl((x - 0.47) / 0.16)));
    prof([[0.29, 0.41], [0.31, 0.56], [0.345, 0.87], [0.33, 0.88], [0.28, 0.56], [0.27, 0.41]], 0.44, black, 0, 0.01);
    // headlamp + DRL across the nose
    const lampMat = new T.MeshStandardMaterial({ color: '#cfd8e3', emissive: new T.Color('#eaf3ff'), emissiveIntensity: 0.15, roughness: 0.2 });
    const lamp = new T.Mesh(new T.BoxGeometry(0.02, 0.05, 0.2), lampMat); lamp.position.set(0.615, 0.79, 0); lamp.rotation.z = -0.25; sc.add(lamp);
    const drl = new T.Mesh(new T.BoxGeometry(0.012, 0.012, 0.34), lampMat); drl.position.set(0.6, 0.7, 0); drl.rotation.z = -0.5; sc.add(drl);
    // handlebar, grips, mirrors and the 7" dashboard
    this._box(0.08, 0.05, 0.5, black, 0.42, 1.05, 0, sc);
    for (const gz of [-0.3, 0.3]) {
      this._cyl(0.018, 0.018, 0.1, black, 0.42, 1.05, gz, sc, 10).rotation.x = Math.PI / 2;
      const st = this._cyl(0.006, 0.006, 0.17, black, 0.42, 1.13, gz * 0.85, sc, 6); st.rotation.x = gz > 0 ? -0.35 : 0.35;
      const mir = new T.Mesh(new T.SphereGeometry(0.045, 12, 8), black); mir.scale.set(0.35, 0.6, 1); mir.position.set(0.43, 1.21, gz * 1.05); sc.add(mir);
    }
    const dash = this._box(0.11, 0.012, 0.19, black, 0.375, 1.085, 0, sc); dash.rotation.z = 0.95;
    const scrMat = new T.MeshBasicMaterial({ color: '#06090c' });
    const scr = new T.Mesh(new T.PlaneGeometry(0.1, 0.16), scrMat); scr.position.set(0.369, 1.092, 0); scr.rotation.set(0, -Math.PI / 2, 0); scr.rotateX(-0.62); sc.add(scr);
    // floorboard
    this._box(0.44, 0.05, 0.33, black, 0.08, 0.37, 0, sc);
    // rear body: white upper panels, grey underbelly, black seat, grab rail, tail lamp
    prof([[-0.10, 0.40], [-0.13, 0.72], [-0.90, 0.80], [-1.05, 0.80], [-0.97, 0.71], [-0.62, 0.60], [-0.22, 0.48]], 0.37, white, 0, 0.03,
      (x) => 1 - 0.5 * cl((-x - 0.3) / 0.75));
    prof([[-0.10, 0.30], [-0.12, 0.46], [-0.22, 0.48], [-0.62, 0.605], [-0.84, 0.66], [-0.86, 0.50], [-0.52, 0.37], [-0.26, 0.28]], 0.32, grey, 0, 0.02,
      (x) => 1 - 0.35 * cl((-x - 0.3) / 0.6));
    prof([[-0.12, 0.72], [-0.15, 0.79], [-0.32, 0.825], [-0.88, 0.86], [-0.94, 0.84], [-0.90, 0.79]], 0.31, black, 0, 0.03,
      (x) => 1 - 0.4 * cl((-x - 0.4) / 0.55));
    // grey accent line along the side panel
    for (const sz of [-1, 1]) { const ln = this._box(0.62, 0.012, 0.006, grey, -0.5, 0.66, sz * 0.15, sc); ln.rotation.z = 0.1; }
    const rail = this._box(0.18, 0.022, 0.22, metal, -0.86, 0.85, 0, sc); rail.rotation.z = 0.12;
    const tailMat = new T.MeshStandardMaterial({ color: '#5a0c0c', emissive: new T.Color('#ff2a2a'), emissiveIntensity: 0.35, roughness: 0.3 });
    const tail = new T.Mesh(new T.BoxGeometry(0.03, 0.025, 0.16), tailMat); tail.position.set(-1.03, 0.775, 0); tail.rotation.z = 0.5; sc.add(tail);
    const hug = new T.Mesh(new T.TorusGeometry(R + 0.025, 0.03, 6, 16, Math.PI * 0.5), black); hug.position.set(RX, R, 0); hug.rotation.z = Math.PI * 0.45; hug.scale.z = 1.8; sc.add(hug);
    // swing-arm / belt drive on the left, rear shock, side stand
    const arm = this._box(0.5, 0.07, 0.05, grey, -0.42, 0.26, -0.12, sc); arm.rotation.z = -0.08;
    const shock = this._cyl(0.02, 0.02, 0.3, this._mat('#c8402e', { roughness: 0.5 }), -0.5, 0.43, 0.1, sc, 8); shock.rotation.z = -0.5;
    const stand = this._cyl(0.012, 0.012, 0.3, metal, -0.1, 0.13, -0.24, sc, 6); stand.rotation.x = 0.85;
    // charging port light (left side, under the seat front)
    const portMat = new T.MeshBasicMaterial({ color: '#2a2d32' });
    const port = new T.Mesh(new T.CircleGeometry(0.018, 14), portMat); port.position.set(-0.25, 0.5, -0.181); port.rotation.y = Math.PI; sc.add(port);
    sc.userData.setCharging = (on) => {
      portMat.color.set(on ? '#2bff7a' : '#2a2d32');
      scrMat.color.set(on ? '#0f3d24' : '#06090c');
      lampMat.emissiveIntensity = on ? 0.35 : 0.15;
    };
    sc.userData.tick = (t) => { portMat.color.setHSL(0.4, 1, 0.3 + 0.2 * (0.5 + 0.5 * Math.sin(t * 3))); };
  }

  // Motion sensor → the light its automation switches (the item's link:):
  // a pulse travels from the sensor to the light while motion is
  // detected; the light flares when it switches on shortly after.
  _buildMotionLink(msKey, target) {
    const T = this.T;
    const ms = this._dev[msKey], lt = target && this._dev[target];
    if (!ms || !lt || !ms.point || !lt.point) return;
    const a = ms.point.clone(), b = lt.point.clone();
    const dist = a.distanceTo(b);
    const lift = Math.max(0.3, Math.min(2.0, dist * 0.35));   // short hop on the same wall, tall arc across the house
    const dir = b.clone().sub(a).setY(0).multiplyScalar(0.25);
    const curve = new T.CubicBezierCurve3(a, a.clone().add(new T.Vector3(dir.x, lift, dir.z)), b.clone().add(new T.Vector3(-dir.x, lift, -dir.z)), b);
    const lineMat = new T.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0, depthWrite: false });
    const line = new T.Mesh(new T.TubeGeometry(curve, 64, 0.008, 5, false), lineMat); line.userData.noHit = true; this._scene.add(line);
    const pMat = new T.SpriteMaterial({ map: this._glowTex(), color: '#ffd23f', transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false });
    const parts = [];
    const nP = Math.round(Math.max(3, Math.min(7, dist * 1.2))), pS = Math.max(0.1, Math.min(0.22, dist * 0.08));
    for (let i = 0; i < nP; i++) { const sp = new T.Sprite(pMat); sp.scale.set(pS, pS, 1); sp.visible = false; this._scene.add(sp); parts.push(sp); }
    const burst = new T.Sprite(new T.SpriteMaterial({ map: this._glowTex(), color: '#fff1c4', transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
    burst.position.copy(b); this._scene.add(burst);
    const L = { motion: false, lightOn: null, trigAt: 0, burstAt: 0, fade: 0 };
    L.update = () => {
      const m = !!(this._st(msKey) && this._st(msKey).state === 'on');
      const ls = this._st(target), on = !!ls && ls.state === 'on';
      if (m && !L.motion) L.trigAt = performance.now();
      if (L.lightOn === false && on && performance.now() - L.trigAt < 20000) { L.burstAt = performance.now(); lt.byMotion = true; }
      if (!on) lt.byMotion = false;
      L.motion = m; L.lightOn = on;
    };
    L.tick = (dt, t) => {
      const now = performance.now();
      L.fade = Math.max(0, Math.min(1, L.fade + (L.motion ? dt * 3 : -dt * 1.5)));
      lineMat.opacity = 0.35 * L.fade;
      parts.forEach((sp, i) => {
        sp.visible = L.fade > 0.01;
        if (sp.visible) { sp.position.copy(curve.getPointAt(((t * (dist < 2 ? 0.9 : 0.55)) + i / parts.length) % 1)); sp.material.opacity = 0.95 * L.fade; }
      });
      const bt = (now - L.burstAt) / 900;
      if (bt >= 0 && bt < 1) { burst.material.opacity = 1 - bt; const s0 = 0.3 + 2.6 * bt; burst.scale.set(s0, s0, 1); }
      else burst.material.opacity = 0;
      return L.fade > 0.01 || (bt >= 0 && bt < 1);
    };
    this._links.push(L);
  }

  _buildLabels() {
    this._labelsEl.innerHTML = '';
    for (const k in this._dev) {
      const dev = this._dev[k];
      const el = document.createElement('div');
      el.className = 'lbl';
      el.innerHTML = '<span class="d"></span><span class="n"></span><span class="s"></span>';
      el.querySelector('.n').textContent = dev.def.name;
      this._attachPress(el, k);
      this._labelsEl.appendChild(el);
      dev.el = el; dev.sEl = el.querySelector('.s');
      dev.anchor = new this.T.Vector3(dev.group.position.x, dev.labelY + dev.group.position.y, dev.group.position.z);
    }
  }

  _attachPress(el, key) {
    let timer = null, long = false;
    el.addEventListener('pointerdown', (e) => { e.stopPropagation(); long = false; timer = setTimeout(() => { long = true; this._longPress(key); }, 550); });
    el.addEventListener('pointerleave', () => clearTimeout(timer));
    el.addEventListener('pointerup', (e) => {
      e.stopPropagation(); clearTimeout(timer);
      if (long) return;
      const dev = this._dev[key];
      if (el.classList.contains('mini')) {
        // collapsed dot: first tap shows the label for a few seconds, next tap acts
        dev.reveal = performance.now() + 4000; this._kick();
        clearTimeout(dev._rvT); dev._rvT = setTimeout(() => this._kick(), 4100);
        return;
      }
      this._tap(key);
    });
  }

  // ───────────────────────────────────────────── state
  _st(key) {
    const id = this._ent[key];
    if (id) return this._hass ? this._hass.states[id] || null : null;
    return this._demo ? this._demoSt[key] || null : null;
  }

  // Pan / tilt in degrees (pan: + = right, tilt: + = up).
  // Pan / tilt in degrees (pan: + = right, tilt: + = up) as the card tracks it.
  _ptz(n) { return this._ptzLocal[n] || { pan: 0, tilt: 0 }; }

  _helperPtz(n) {
    const ps = this._st(n + '_pan');
    if (!ps || isNaN(parseFloat(ps.state))) return null;
    const ts = this._st(n + '_tilt');
    let pan = parseFloat(ps.state), tilt = ts ? parseFloat(ts.state) || 0 : 0;
    if (pan < -185) pan = 0;           // a never-set helper sits at its minimum
    if (tilt < -95) tilt = 0;
    const t = Math.max(Date.parse(ps.last_changed || ps.last_updated) || 0, ts ? Date.parse(ts.last_changed || ts.last_updated) || 0 : 0);
    return { pan, tilt, t };
  }

  // Count move-button presses (a button's state is the time it was last
  // pressed) and preset selections. If the shared helpers exist they are
  // followed whenever they were updated after the latest press; if they lag
  // (automation off), the card's own count keeps the model moving.
  _trackPtz() {
    this._btnPrev = this._btnPrev || {}; this._lastPress = this._lastPress || {};
    this._ptzDiag = this._ptzDiag || {}; this._ptzT = this._ptzT || {};
    for (const n of this._cams || []) {
      const key = 'gsd-fp3d-ptz-' + (this._ent[n] || n);
      if (!this._ptzLocal[n]) {
        let v = null; try { v = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { /* no storage */ }
        this._ptzLocal[n] = v && typeof v.pan === 'number' ? v : { pan: 0, tilt: 0 };
      }
      const loc = this._ptzLocal[n]; let changed = false;
      const diag = this._ptzDiag[n] || (this._ptzDiag[n] = { counted: 0 });
      const ang = parseFloat((this._st(n + '_angle') || {}).state);
      const step = isNaN(ang) ? (+this._cfg.ptz_step || 15) : ang;
      let last = this._lastPress[n] || 0;
      for (const [dir, axis, sign] of [['left', 'pan', -1], ['right', 'pan', 1], ['up', 'tilt', 1], ['down', 'tilt', -1]]) {
        const id = this._ent[n + '_' + dir]; if (!id) continue;
        const st = this._hass.states[id]; const cur = st ? st.state : undefined; const prev = this._btnPrev[id];
        this._btnPrev[id] = cur;
        const pt = st ? Date.parse(st.state) : NaN;
        if (!isNaN(pt)) last = Math.max(last, pt);
        if (prev === undefined || cur === prev || !cur || cur === 'unavailable' || cur === 'unknown' || prev === 'unavailable') continue;
        const lim = axis === 'pan' ? 180 : 90;
        loc[axis] = Math.max(-lim, Math.min(lim, loc[axis] + sign * step)); changed = true;
        diag.counted++; diag.lastDir = dir;
      }
      const pid = this._ent[n + '_preset'];
      if (pid) {
        const st = this._hass.states[pid]; const cur = st ? st.state : undefined; const prev = this._btnPrev[pid];
        this._btnPrev[pid] = cur;
        const m = this._presets(n)[cur];
        if (prev !== undefined && cur !== prev && m != null) {
          loc.pan = typeof m === 'object' ? +m.pan || 0 : +m; loc.tilt = typeof m === 'object' ? +m.tilt || 0 : 0; changed = true;
          last = Math.max(last, Date.parse(st.last_changed) || 0);
        }
      }
      this._lastPress[n] = last;
      const hp = this._helperPtz(n);
      diag.helpers = hp ? (hp.t >= last - 250 ? 'ok' : 'lagging') : 'none';
      if (hp && hp.t >= last - 250) {
        if (hp.pan !== loc.pan || hp.tilt !== loc.tilt) { loc.pan = hp.pan; loc.tilt = hp.tilt; changed = true; }
      } else if (hp) {
        clearTimeout(this._ptzT[n]);          // give the automation a moment, then look again
        this._ptzT[n] = setTimeout(() => this._applyStates(true), 3000);
      }
      if (changed) try { localStorage.setItem(key, JSON.stringify(loc)); } catch (e) { /* no storage */ }
    }
  }

  // Where each preset points: the camera item's presets:, ptz_presets.<id>, or
  // Tapo's default "Viewpoint 1" = home.
  _presets(n) {
    const it = this._items.find((o) => o.id === n) || {};
    return it.presets || (this._cfg.ptz_presets || {})[n] || { 'Viewpoint 1': { pan: 0, tilt: 0 } };
  }

  // Presets without the helper package: picking the same preset again doesn't
  // change the select's state, so listen for the select_option call itself.
  _subscribePresets() {
    if (this._unsubPreset || this._subscribing || !this._hass || !this._hass.connection) return;
    this._subscribing = true;
    this._hass.connection.subscribeEvents((ev) => this._onCallService(ev), 'call_service')
      .then((u) => { this._unsubPreset = u; this._subscribing = false; if (!this.isConnected) { u(); this._unsubPreset = null; } })
      .catch(() => { this._subscribing = false; });   // non-admin users can't subscribe: state tracking still works
  }

  _onCallService(ev) {
    const d = (ev && ev.data) || {};
    if (d.domain !== 'select' || d.service !== 'select_option') return;
    const sd = d.service_data || {};
    const ids = Array.isArray(sd.entity_id) ? sd.entity_id : [sd.entity_id];
    let changed = false;
    for (const n of this._cams || []) {
      if (!ids.includes(this._ent[n + '_preset'])) continue;
      const m = this._presets(n)[sd.option];
      if (m == null) continue;
      const loc = this._ptzLocal[n] || (this._ptzLocal[n] = { pan: 0, tilt: 0 });
      loc.pan = typeof m === 'object' ? +m.pan || 0 : +m; loc.tilt = typeof m === 'object' ? +m.tilt || 0 : 0;
      try { localStorage.setItem('gsd-fp3d-ptz-' + (this._ent[n] || n), JSON.stringify(loc)); } catch (e) { /* no storage */ }
      this._lastPress = this._lastPress || {}; this._lastPress[n] = Math.max(this._lastPress[n] || 0, Date.now());
      changed = true;
    }
    if (changed) this._applyStates(true);
  }

  _applyStates(force) {
    if (!this._built || !this._hass) return;
    const ids = Object.values(this._ent).filter(Boolean);
    const sig = ids.map((id) => { const s = this._hass.states[id]; return s ? s.state + '|' + (s.last_updated || '') + '|' + JSON.stringify(s.attributes && [s.attributes.brightness, s.attributes.rgb_color, s.attributes.percentage, s.attributes.color_temp_kelvin]) : '-'; }).join(';');
    if (!force && sig === this._sig) return;
    this._sig = sig;
    this._trackPtz();
    for (const L of this._links || []) L.update();
    const masterOff = (this._st('master') || {}).state === 'off';
    for (const k in this._dev) {
      const dev = this._dev[k];
      const s = this._st(k);
      dev.linked = !!s;
      try { if (dev.update) dev.update(s); }
      catch (err) { if (!dev.err) console.error('gsd-floorplan-3d: ' + k + ' (' + dev.def.type + ')', err); dev.err = true; dev.state = 'error'; }
      dev.locked = masterOff && !!dev.def.master;
    }
    // Master chip
    const m = this._st('master'); const mc = this._chipEls.master;
    if (m) { mc.style.display = ''; mc.className = 'chip ' + (m.state === 'on' ? 'on' : 'off'); mc.textContent = 'Master ' + (m.state === 'on' ? 'On' : 'Off'); }
    else mc.style.display = 'none';
    // Day / night
    let night = this._cfg.night_mode === 'night';
    if (this._cfg.night_mode === 'auto') { const sun = this._st('sun'); night = !!sun && sun.state === 'below_horizon'; }
    const dayB = Math.max(0.2, Math.min(1.3, this._cfg.day_brightness != null ? +this._cfg.day_brightness : 0.55));
    this._hemi.intensity = night ? 0.28 : 1.2 * dayB;
    this._hemi.color.set(night ? '#8fa6d8' : '#dfe9ff');
    this._sunL.intensity = night ? 0.18 : 1.3 * dayB;
    this._sunL.color.set(night ? '#9fb6ff' : '#fff4e0');
    this._renderLabels();
    this._kick();
  }

  _renderLabels() {
    const mode = this._labelMode;
    for (const k in this._dev) {
      const dev = this._dev[k]; const el = dev.el; if (!el) continue;
      let cls = 'lbl';
      if (dev.alarm) cls += ' alarm'; else if (dev.active) cls += ' act';
      if (!dev.linked) cls += ' nl';
      if (dev.locked) cls += ' lock';
      const hide = mode === 'none' || (mode === 'active' && !dev.active && !dev.alarm) || (!dev.linked && mode !== 'all');
      if (hide) cls += ' hide';
      el.className = cls;
      el.style.setProperty('--c', dev.color || '255,255,255');
      dev.sEl.textContent = dev.linked ? (dev.state || '') : 'not linked';
      dev.lw = hide ? 0 : el.offsetWidth; dev.lh = hide ? 0 : el.offsetHeight;   // full-size, before any collapse
    }
  }

  // ───────────────────────────────────────────── actions
  _tap(key) {
    const dev = this._dev[key]; let id = this._ent[key];
    if (dev.def.type === 'tv' && !id) id = this._ent[key + '_status'] || this._ent[key + '_plug'];
    if (!id && this._demo && this._demoSt[key] && dev.toggle !== 'info') {   // demo: toggle the made-up state
      const cur = this._demoSt[key], isOn = !['off', 'standby'].includes(cur.state);
      this._demoSt[key] = isOn ? { state: 'off', attributes: cur.attributes } : { state: dev.def.type === 'ac' ? 'cool' : 'on', attributes: Object.assign({ brightness: 200, percentage: 66 }, cur.attributes) };
      this._applyStates(true); this._toast(dev.def.name + (isOn ? ' → off' : ' → on') + ' · demo');
      return;
    }
    if (!id) { this._toast(dev.def.name + ' is not linked — pick its entity in the card editor'); return; }
    if (dev.toggle === 'info' || !this._hass.states[id]) { this._moreInfo(key); return; }
    if (dev.locked) { this._toast('Master power is OFF — ' + dev.def.name + ' is locked'); this._shake(dev); return; }
    if (dev.def.type === 'tv') {
      // the TV's own media player switches it; the plug only when it is off
      const ids = [this._ent[key], this._ent[key + '_status'], this._ent[key + '_plug']].filter(Boolean);
      const mpId = ids.find((e) => e.startsWith('media_player.') && this._hass.states[e]);
      const plugId = ids.find((e) => !e.startsWith('media_player.') && this._hass.states[e]);
      const plug = plugId && this._hass.states[plugId];
      if (mpId && (!plug || plug.state === 'on')) {
        const off = ['off', 'standby', 'unavailable', 'unknown'].includes(this._hass.states[mpId].state);
        this._hass.callService('media_player', off ? 'turn_on' : 'turn_off', { entity_id: mpId });
        this._toast(dev.def.name + (off ? ' → on' : ' → off'));
        return;
      }
      if (plugId) id = plugId;
    }
    const [domain, obj] = id.split('.');
    const s = this._hass.states[id];
    const isOn = !['off', 'standby', 'unavailable', 'unknown', 'idle'].includes(s.state);
    if (domain === 'switch') {
      const want = s.state === 'on' ? 'off' : 'on';
      const pre = this._cfg.switch_script;   // e.g. script.plug_ → script.plug_<switch> handles it
      const scr = pre ? (String(pre).startsWith('script.') ? pre : 'script.' + pre) + obj : null;
      if (scr && this._hass.states[scr]) this._hass.callService('script', 'turn_on', { entity_id: scr, variables: { to: want } });
      else {
        this._hass.callService('switch', 'turn_' + want, { entity_id: id });
        setTimeout(() => { const n = this._hass.states[id]; if (n && n.state !== want) this._hass.callService('switch', 'turn_' + want, { entity_id: id }); }, 2500);
      }
    } else if (domain === 'climate' || domain === 'media_player') {
      this._hass.callService(domain, isOn ? 'turn_off' : 'turn_on', { entity_id: id });
    } else if (['light', 'fan', 'input_boolean', 'humidifier', 'siren'].includes(domain)) {
      this._hass.callService(domain, 'toggle', { entity_id: id });
    } else { this._moreInfo(key); return; }
    this._toast(dev.def.name + (isOn ? ' → off' : ' → on'));
  }

  // What the card knows about a camera's pan / tilt — handy for checking setup.
  _ptzToast(n) {
    const pt = this._ptz(n), diag = (this._ptzDiag || {})[n] || {};
    const ids = ['left', 'right', 'up', 'down'].map((d) => this._ent[n + '_' + d]).filter(Boolean);
    const missing = ids.filter((id) => !this._hass.states[id]);
    let last = null;
    for (const d of ['left', 'right', 'up', 'down']) {
      const st = this._st(n + '_' + d); const t = st ? Date.parse(st.state) : NaN;
      if (!isNaN(t) && (!last || t > last.t)) last = { d, t };
    }
    const ago = last ? Math.max(0, Math.round((Date.now() - last.t) / 1000)) : null;
    const pa = Math.round(pt.pan), ti = Math.round(pt.tilt);
    const lines = [this._dev[n].def.name + ' · pan ' + (pa ? Math.abs(pa) + '° ' + (pa > 0 ? 'right' : 'left') : '0° (home)') + ' · tilt ' + ti + '°'];
    lines.push(missing.length ? 'not found: ' + missing.join(', ')
      : (last ? 'last press: ' + last.d + ' ' + (ago < 90 ? ago + ' s' : Math.round(ago / 60) + ' min') + ' ago' : 'no move presses yet') + ' · counted here: ' + (diag.counted || 0));
    lines.push(diag.helpers === 'ok' ? 'shared helpers: in step' : diag.helpers === 'lagging' ? 'shared helpers: not updating — check the GSD camera pan tracker automation' : 'shared helpers: not installed (this screen counts presses)');
    this._toast(lines.join('\n'), 6000);
    this._dev[n].flash = performance.now() + 1500; this._kick();
  }

  _longPress(k) {
    if (this._dev[k] && this._dev[k].def.type === 'camera') this._ptzToast(k);
    else this._moreInfo(k);
  }

  _moreInfo(key) {
    const id = this._ent[key] || this._ent[key + '_status'] || this._ent[key + '_plug'];
    if (!id) { this._toast(this._dev[key].def.name + ' is not linked'); return; }
    this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId: id } }));
  }

  _shake(dev) {
    const el = dev.el; if (!el || !el.animate) return;
    el.animate([{ marginLeft: '0' }, { marginLeft: '-5px' }, { marginLeft: '5px' }, { marginLeft: '-3px' }, { marginLeft: '0' }], { duration: 380 });
  }

  _toast(msg, ms) {
    const t = this._toastEl; t.textContent = msg; t.classList.add('show');
    clearTimeout(this._toastT); this._toastT = setTimeout(() => t.classList.remove('show'), ms || 1800);
  }

  _chip(a, el) {
    if (a === 'master') {
      const id = this._ent.master; if (id && this._hass) this._hass.callService('input_boolean', 'toggle', { entity_id: id });
    } else if (a === 'view') {
      this._top = !this._top;
      el.textContent = this._top ? '3D' : 'Top';
      this._touched = false;   // switching view re-fits it
      const v = this._top ? this._topV : this._home;
      this._goal = Object.assign({}, v, { target: v.target.clone() });
      this._saveView();
    } else if (a === 'labels') {
      const order = ['all', 'active', 'none'];
      this._labelMode = order[(order.indexOf(this._labelMode) + 1) % 3];
      el.textContent = this._labelMode === 'all' ? 'Labels' : this._labelMode === 'active' ? 'Active' : 'No labels';
      this._renderLabels();
      this._saveView();
    } else if (a === 'fit') {
      // fit the plan to the card edges in whichever view is showing (top or 3D)
      this._touched = false;
      this._reframe();
      const v = this._top ? this._topV : this._home;
      this._goal = Object.assign({}, v, { target: v.target.clone() });
      this._saveView();
    }
    this._kick();
  }

  // ───────────────────────────────────────────── input / orbit
  _bindInput() {
    const c = this._renderer.domElement;
    const ptrs = new Map();
    const ts = this._cfg.touch_scroll;
    const phone = window.matchMedia && window.matchMedia('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) < 600;
    if (ts === true || (ts !== false && phone)) c.style.touchAction = 'pan-y';
    let downAt = 0, moved = 0, lpTimer = null, longFired = false, panMode = false, pinch = null;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this._goal = null; this._interacting = true; this._touched = true; this._kick();
      if (ptrs.size === 1) {
        downAt = performance.now(); moved = 0; longFired = false; panMode = e.button === 2 || e.shiftKey;
        clearTimeout(lpTimer);
        const ex = e.clientX, ey = e.clientY;
        lpTimer = setTimeout(() => { if (moved < 8) { const k = this._pick(ex, ey); if (k) { longFired = true; this._longPress(k); } } }, 550);
      } else { clearTimeout(lpTimer); pinch = null; }
    });
    c.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 8) clearTimeout(lpTimer);
      const o = this._orbit;
      if (ptrs.size === 1) {
        if (panMode) this._pan(dx, dy);
        else { o.theta -= dx * 0.008; o.phi = Math.min(1.4, Math.max(0.02, o.phi - dy * 0.006)); }
      } else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (pinch) { o.radius = Math.min(22, Math.max(3.5, o.radius * (pinch.dist / dist))); this._pan(mid.x - pinch.mid.x, mid.y - pinch.mid.y); }
        pinch = { dist, mid };
      }
      this._updateCam(); this._kick();
    });
    const up = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      clearTimeout(lpTimer);
      if (ptrs.size === 0) {
        this._interacting = false; pinch = null;
        if (moved >= 8) this._saveView();
        if (!longFired && moved < 8 && performance.now() - downAt < 500) { const k = this._pick(e.clientX, e.clientY); if (k) this._tap(k); }
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this._goal = null;
      this._orbit.radius = Math.min(22, Math.max(3.5, this._orbit.radius * (1 + e.deltaY * 0.0012)));
      this._touched = true;
      this._updateCam(); this._kick(); this._saveView();
    }, { passive: false });
  }

  _pan(dx, dy) {
    const T = this.T; const o = this._orbit;
    const k = o.radius * 0.0016;
    const right = new T.Vector3(Math.cos(o.theta), 0, -Math.sin(o.theta));
    const fwd = new T.Vector3(Math.sin(o.theta), 0, Math.cos(o.theta));
    o.target.addScaledVector(right, -dx * k).addScaledVector(fwd, -dy * k);
    const [hx, hz] = this._half || [5, 5];
    o.target.x = Math.max(-hx - 1, Math.min(hx + 1, o.target.x)); o.target.z = Math.max(-hz - 1, Math.min(hz + 1.5, o.target.z));
  }

  _pick(cx, cy) {
    const rect = this._renderer.domElement.getBoundingClientRect();
    const v = new this.T.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    this._ray.setFromCamera(v, this._cam);
    const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    const hit = this._ray.intersectObjects(this._hit, false).find((h) => shown(h.object));
    return hit ? hit.object.userData.key : null;
  }

  _updateCam() {
    const o = this._orbit;
    const sp = Math.sin(o.phi);
    this._cam.position.set(o.target.x + o.radius * sp * Math.sin(o.theta), o.target.y + o.radius * Math.cos(o.phi), o.target.z + o.radius * sp * Math.cos(o.theta));
    this._cam.lookAt(o.target);
    this._camMoved = true;
  }

  _resize() {
    const w = this._root.clientWidth, h = this._root.clientHeight;
    if (!w || !h) return;
    this._renderer.setSize(w, h, false);
    this._cam.aspect = w / h;
    this._cam.fov = 38;
    this._cam.updateProjectionMatrix();
    if (w !== this._w) {
      this._root.classList.toggle('narrow', w < 430);
      if (!this._matched && this._cfg.height !== 'fill') {
        const before = this._root.style.height; this._applySize();
        if (this._root.style.height !== before) return;   // ResizeObserver calls us again with the new height
      }
    }
    this._w = w; this._h = h;
    this._reframe();
    if (!this._touched) {
      const v = this._top ? this._topV : this._home;
      Object.assign(this._orbit, { theta: v.theta, phi: v.phi, radius: v.radius });
      this._orbit.target.copy(v.target); this._goal = null; this._updateCam();
    }
    this._camMoved = true; this._kick();
  }

  _reframe() {
    // tall cards get a steeper (more top-down) angle so the plan fills them
    const a = this._cam.aspect, homePhi = this._cfg.tilt != null ? +this._cfg.tilt : (a < 0.9 ? 0.5 : a < 1.3 ? 0.65 : 0.82);
    this._home = this._frameView(0, homePhi);
    this._topV = this._frameView(0, 0.02);
  }

  // Camera distance + centre for a view.
  //   fit: contain (default) → the whole plan incl. tank and cameras, with
  //        `margin` px on every side (plus room for the header chips on top)
  //   fit: cover → the house fills the card, edges cropped (max_crop)
  _frameView(theta, phi) {
    const T = this.T;
    const cover = this._cfg.fit === 'cover';
    if (!this._framePts) {
      const house = [], extra = [];
      const [hx, hz] = this._half;
      for (const x of [-hx - 0.05, hx + 0.05]) for (const z of [-hz - 0.05, hz + 0.05]) for (const y of [0, this.WH]) house.push(new T.Vector3(x, y, z));
      // devices that stand outside the walls or above them (tank, cameras …)
      for (const it of this._items) {
        if (!this._show(it.id)) continue;
        const [x, z] = this._P(it.x, it.y);
        const top = it.type === 'tank' ? this.TB + this.TH + 0.18 : it.type === 'camera' ? 1.12 : ['ceiling_light', 'fan'].includes(it.type) ? this.CEIL : this.WH;
        if (Math.abs(x) < hx - 0.2 && Math.abs(z) < hz - 0.2 && top <= this.WH) continue;
        const r = it.type === 'tank' ? 0.5 : 0.12;
        for (const [dx, dz] of [[-r, -r], [r, r]]) extra.push(new T.Vector3(x + dx, top, z + dz), new T.Vector3(x + dx, 0, z + dz));
      }
      this._framePts = { house, all: house.concat(extra) };
    }
    const pts = cover ? this._framePts.house : this._framePts.all;
    const W = this._w || 400, H = this._h || 400;
    const m = Math.max(0, +this._cfg.margin || 0);
    const padL = m, padR = m, padB = m, padT = m + 38;                 // header chips
    const aX = Math.max(0.2, (W - padL - padR) / W), aY = Math.max(0.2, (H - padT - padB) / H);
    const cxA = (padL - padR) / W, cyA = (padB - padT) / H;           // centre of the free area (NDC)
    const cam = new T.PerspectiveCamera(this._cam.fov, this._cam.aspect, 0.1, 200);
    const tv = Math.tan((cam.fov * Math.PI) / 360);
    const tgt = new T.Vector3(0, 0, 0), v = new T.Vector3(), rt = new T.Vector3(), up = new T.Vector3();
    const keep = 1 - Math.max(0, Math.min(0.6, this._cfg.max_crop != null ? +this._cfg.max_crop : 0.25));
    let r = 14;
    for (let i = 0; i < 10; i++) {
      const sp = Math.sin(phi);
      cam.position.set(tgt.x + r * sp * Math.sin(theta), tgt.y + r * Math.cos(phi), tgt.z + r * sp * Math.cos(theta));
      cam.lookAt(tgt); cam.updateMatrixWorld();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const pt of pts) { v.copy(pt).project(cam); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
      rt.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
      const cx = (x0 + x1) / 2 - (cover ? 0 : cxA), cy = (y0 + y1) / 2 - (cover ? 0 : cyA);
      tgt.addScaledVector(rt, cx * r * tv * cam.aspect).addScaledVector(up, cy * r * tv);
      const sx = (x1 - x0) / 2 / (cover ? 1 : aX), sy = (y1 - y0) / 2 / (cover ? 1 : aY);
      r *= cover ? Math.max(Math.min(sx, sy), Math.max(sx, sy) * keep) : Math.max(sx, sy);
    }
    r /= Math.max(0.3, +this._cfg.zoom || 1);
    return { theta, phi, radius: Math.min(30, Math.max(3.5, r)), target: tgt };
  }

  // ── remember the view (position / zoom / Top-3D / labels) ──
  //   remember_view: browser (default, this device) | user (HA user, all devices) | off
  _viewKey() { return 'gsd-fp3d-view-' + (this._cfg.view_key || this._cfg.title || 'default'); }

  _loadView() {
    const mode = String(this._cfg.remember_view);
    if (mode === 'off' || mode === 'false') return;
    if (mode === 'user' && this._hass && this._hass.callWS) {
      this._hass.callWS({ type: 'frontend/get_user_data', key: this._viewKey() })
        .then((r) => { if (r && r.value) this._restoreView(r.value); }).catch(() => {});
      return;
    }
    let v = null; try { v = JSON.parse(localStorage.getItem(this._viewKey()) || 'null'); } catch (e) { /* no storage */ }
    if (v) this._restoreView(v);
  }

  _restoreView(v) {
    if (!v || v.v !== 1) return;
    if (['all', 'active', 'none'].includes(v.labels)) {
      this._labelMode = v.labels;
      this._chipEls.labels.textContent = v.labels === 'all' ? 'Labels' : v.labels === 'active' ? 'Active' : 'No labels';
      this._renderLabels();
    }
    this._top = !!v.top; this._chipEls.view.textContent = this._top ? '3D' : 'Top';
    const o = this._orbit;
    if (v.mode === 'manual' && Array.isArray(v.target)) {
      Object.assign(o, { theta: +v.theta || 0, phi: Math.min(1.4, Math.max(0.02, +v.phi || 0.8)), radius: Math.min(30, Math.max(3.5, +v.radius || 13)) });
      o.target.set(+v.target[0] || 0, +v.target[1] || 0, +v.target[2] || 0);
      this._touched = true;
    } else {
      this._touched = false;
      const fv = this._top ? this._topV : this._home;
      Object.assign(o, { theta: fv.theta, phi: fv.phi, radius: fv.radius }); o.target.copy(fv.target);
    }
    this._goal = null; this._updateCam(); this._kick();
  }

  _saveView() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => {
      const mode = String(this._cfg.remember_view);
      if (mode === 'off' || mode === 'false') return;
      const o = this._orbit;
      const v = { v: 1, mode: this._touched ? 'manual' : 'fit', top: !!this._top, labels: this._labelMode,
        theta: +o.theta.toFixed(4), phi: +o.phi.toFixed(4), radius: +o.radius.toFixed(3), target: [o.target.x, o.target.y, o.target.z].map((n) => +n.toFixed(3)) };
      if (mode === 'user' && this._hass && this._hass.callWS) this._hass.callWS({ type: 'frontend/set_user_data', key: this._viewKey(), value: v }).catch(() => {});
      else try { localStorage.setItem(this._viewKey(), JSON.stringify(v)); } catch (e) { /* no storage */ }
    }, 400);
  }

  // match_height: <selector> — stretch so the card's bottom lines up with
  // another card on the dashboard (e.g. a camera card in the next column).
  _startMatch() {
    clearInterval(this._matchT);
    const sel = this._cfg.match_height; if (!sel || !this._root) return;
    let misses = 0;
    const tick = () => {
      if (!this.isConnected) return;
      if (this._matchEl && !this._beside(this._matchEl)) { this._matchEl = null; if (this._matched) { this._matched = false; this._applySize(); } }
      if (!this._matchEl || !this._matchEl.isConnected || !this._measure(this._matchEl)) {
        if (misses > 0 && misses % 5) { misses++; return; }
        this._matchEl = this._findDeep(sel);
        if (!this._matchEl) { misses++; return; }
      }
      misses = 0;
      const tr = this._measure(this._matchEl); if (!tr) return;
      const mr = this._root.getBoundingClientRect();
      const hgt = Math.round(tr.bottom - mr.top + (+this._cfg.match_offset || 0));
      if (hgt >= 240) { this._matched = true; if (Math.abs(hgt - mr.height) > 1) this._root.style.height = hgt + 'px'; }
    };
    tick(); this._matchT = setInterval(tick, 1000);
  }

  // true when el is in another column next to this card (not above/below it)
  _beside(el) {
    const r = this._measure(el); if (!r) return false;
    const my = this._root.getBoundingClientRect();
    const sideBySide = r.left >= my.right - 8 || r.right <= my.left + 8;
    return sideBySide && r.top < my.top + my.height && r.bottom > my.top + 120;
  }

  _measure(el) {
    for (const c of [el, el.shadowRoot && el.shadowRoot.querySelector('ha-card'), el.parentElement]) {
      if (!c || !c.getBoundingClientRect) continue;
      const r = c.getBoundingClientRect(); if (r.height > 10) return r;
    }
    return null;
  }

  _findDeep(sel) {
    const my = this._root.getBoundingClientRect(), myC = my.left + my.width / 2;
    const stack = [document.documentElement]; let best = null, bestD = Infinity, seen = 0;
    while (stack.length && seen < 30000) {
      const node = stack.pop(); seen++;
      if (node.shadowRoot) stack.push(node.shadowRoot);
      for (const c of node.children || []) {
        if (c !== this && c.matches && c.matches(sel)) {
          const r = this._measure(c);
          if (r && this._beside(c)) { const dd = Math.abs(r.left + r.width / 2 - myC); if (dd < bestD) { bestD = dd; best = c; } }
        }
        stack.push(c);
      }
    }
    return best;
  }

  // ───────────────────────────────────────────── loop
  _kick() { this._dirty = true; if (this._running && !this._raf) this._raf = requestAnimationFrame(this._frame); }

  _start() {
    if (this._running) return;
    this._running = true;
    this._frame = this._frame || ((ts) => this._loop(ts));
    this._kick();
  }

  _stop() { this._running = false; if (this._raf) cancelAnimationFrame(this._raf); this._raf = null; }

  _loop() {
    this._raf = null;
    if (!this._running) return;
    const dt = Math.min(0.05, this._clock.getDelta()); const t = this._clock.elapsedTime;
    let anim = false;
    if (this._goal) {
      const o = this._orbit, g = this._goal, k = Math.min(1, dt * 5);
      let dth = g.theta - o.theta; dth = Math.atan2(Math.sin(dth), Math.cos(dth));
      o.theta += dth * k; o.phi += (g.phi - o.phi) * k; o.radius += (g.radius - o.radius) * k; o.target.lerp(g.target, k);
      if (Math.abs(dth) < 1e-3 && Math.abs(g.phi - o.phi) < 1e-3 && Math.abs(g.radius - o.radius) < 1e-2) this._goal = null;
      this._updateCam(); anim = true;
    }
    let slow = false;
    for (const k in this._dev) {
      const d = this._dev[k]; if (!d.tick || d.tickErr) continue;
      let r = false;
      try { r = d.tick(dt, t); } catch (err) { d.tickErr = true; console.error('gsd-floorplan-3d: ' + k + ' animation', err); }
      if (r === 'slow') slow = true; else if (r) anim = true;
    }
    for (const L of this._links || []) if (L.tick(dt, t)) anim = true;
    const now = performance.now();
    if (this._visible && (anim || this._dirty || this._interacting || (slow && now - (this._lastRender || 0) > 44))) {
      this._renderer.render(this._scene, this._cam);
      this._placeLabels();
      this._dirty = false; this._lastRender = now;
    }
    if (anim || slow || this._interacting) this._raf = requestAnimationFrame(this._frame);
  }

  // Labels avoid each other: each tries above / below / right / left of its
  // device; if none is free it collapses to a small dot (tap it to reveal).
  // Priority: revealed > alarms > active devices > idle > not linked.
  _placeLabels() {
    const v = new this.T.Vector3(); const W = this._w, H = this._h, now = performance.now();
    const items = [];
    for (const k in this._dev) {
      const dev = this._dev[k]; const el = dev.el;
      if (!el || el.classList.contains('hide')) continue;
      v.copy(dev.anchor).project(this._cam);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { el.style.visibility = 'hidden'; continue; }
      el.style.visibility = '';
      if (!dev.lw) { el.classList.remove('mini'); dev.lw = el.offsetWidth; dev.lh = el.offsetHeight; }
      const rev = dev.reveal && dev.reveal > now;
      items.push({ dev, x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, force: rev || dev.alarm,
        pri: rev ? 5 : dev.alarm ? 4 : dev.active ? 2 : dev.linked ? 1 : 0 });
    }
    items.sort((a, b) => b.pri - a.pri || b.y - a.y);
    const boxes = [];
    const inside = (l, t, w, h) => !(l < 4 || t < 40 || l + w > W - 4 || t + h > H - 4);
    const free = (l, t, w, h) => {
      if (!inside(l, t, w, h)) return false;
      for (const b of boxes) if (l < b[2] + 3 && l + w + 3 > b[0] && t < b[3] + 3 && t + h + 3 > b[1]) return false;
      return true;
    };
    for (const it of items) {
      const { dev, x, y } = it; const w = dev.lw, h = dev.lh;
      const cands = [[x - w / 2, y - h - 4], [x - w / 2, y + 6], [x + 9, y - h / 2], [x - w - 9, y - h / 2]];
      let ci = -1;
      if (dev.lastC != null && free(cands[dev.lastC][0], cands[dev.lastC][1], w, h)) ci = dev.lastC;   // stay put if possible
      else ci = cands.findIndex((c) => free(c[0], c[1], w, h));
      if (ci < 0 && it.force) { ci = cands.findIndex((c) => inside(c[0], c[1], w, h)); if (ci < 0) ci = 0; }
      const el = dev.el;
      if (ci >= 0) {
        const c = cands[ci]; dev.lastC = ci;
        el.classList.remove('mini');
        boxes.push([c[0], c[1], c[0] + w, c[1] + h]);
        el.style.transform = `translate(${c[0].toFixed(1)}px, ${c[1].toFixed(1)}px)`;
        el.style.zIndex = String(it.pri + 2);
      } else {
        dev.lastC = null;
        el.classList.add('mini');
        el.style.transform = `translate(${(x - 6.5).toFixed(1)}px, ${(y - 6.5).toFixed(1)}px)`;
        el.style.zIndex = '1';
      }
    }
    this._camMoved = false;
  }
}

// ───────────────────────────────────────────── floor-plan designer
// Draw rooms / walls, add doors & windows, drop furniture and devices, pick
// their entities, trace an uploaded floor-plan image. Opens full-screen from
// the card editor (or inline on a plain page). Units: plan units, 1 = 1 cm.
const DZ_CATS = ['Lights', 'Climate', 'Sensors', 'Security', 'Media', 'Power', 'Furniture', 'Kitchen & bath', 'Structure', 'Outdoor & decor'];
const DZ_CAT_COLOR = { Lights: '#ffc94a', Climate: '#6fd3ff', Sensors: '#ffd23f', Security: '#3fe0c5', Media: '#b48cff', Power: '#4ade80' };
const DZ_FLOORS = [['tile', 'Tiles'], ['wood', 'Wood'], ['carpet', 'Carpet'], ['grass', 'Grass'], ['plain', 'Plain colour']];
const DZ_SWITCHY = new Set(['tv', 'firestick', 'speakers', 'plug', 'curtain', 'ather', 'motor', 'ceiling_light', 'wall_light', 'lamp', 'fan', 'ac']);
const DZ_COLORED = new Set(['box', 'table', 'chair', 'rug', 'wardrobe']);
const dzEsc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dzR = (v, n) => { const f = Math.pow(10, n == null ? 1 : n); return Math.round(v * f) / f; };

const DZ_CSS = `
  :host { display: block; height: 100%; }
  dialog.dlg { width: 100vw; height: 100vh; max-width: 100vw; max-height: 100vh; margin: 0; padding: 0; border: 0; background: #0b1220; color: #e6edf7; }
  dialog.dlg::backdrop { background: rgba(0,0,0,0.6); }
  .dz { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 520px; background: #0b1220; color: #e6edf7;
    font: 13px/1.35 -apple-system, 'Segoe UI', Roboto, sans-serif; overflow: hidden; }
  .bar { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,0.08); background: #0f1a2c; flex-wrap: wrap; }
  .bar .grow { flex: 1; }
  .ttl { font: 600 11px ui-monospace, 'IBM Plex Mono', monospace; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(255,255,255,0.7); margin-right: 6px; }
  button { font: 600 12px -apple-system, 'Segoe UI', Roboto, sans-serif; color: #dfe6f2; background: #1b2840; border: 1px solid rgba(255,255,255,0.1);
    border-radius: 9px; padding: 6px 10px; cursor: pointer; white-space: nowrap; -webkit-tap-highlight-color: transparent; }
  button:hover { background: #243454; } button:active { transform: scale(0.97); }
  button.on { background: #2f5bd3; border-color: #6b93ff; color: #fff; }
  button.pri { background: #2f6fe0; border-color: #5d8fff; color: #fff; }
  button.warn { background: #4a1f22; border-color: #a5444b; color: #ffd3d5; }
  button.ghost { background: transparent; }
  button:disabled { opacity: 0.4; cursor: default; }
  .seg { display: inline-flex; gap: 0; } .seg button { border-radius: 0; margin-left: -1px; } .seg button:first-child { border-radius: 9px 0 0 9px; margin: 0; } .seg button:last-child { border-radius: 0 9px 9px 0; }
  .main { position: relative; flex: 1; display: flex; min-height: 0; }
  .stage { position: relative; flex: 1; min-width: 0; touch-action: none; }
  .stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: default; }
  .hint { position: absolute; left: 10px; bottom: 10px; right: 90px; pointer-events: none; color: rgba(255,255,255,0.6); font-size: 11.5px; text-shadow: 0 1px 2px #000; }
  .p3d { position: relative; flex: 0 0 40%; min-width: 0; border-left: 1px solid rgba(255,255,255,0.08); display: none; padding: 8px; box-sizing: border-box; }
  .p3d.show { display: block; }
  .p3d .host { position: absolute; inset: 8px; }
  .panel { flex: 0 0 300px; overflow-y: auto; border-left: 1px solid rgba(255,255,255,0.08); background: #0e1828; padding: 10px 12px 40px; box-sizing: border-box; }
  .panel h4 { margin: 14px 0 6px; font: 600 10px ui-monospace, monospace; letter-spacing: 0.14em; text-transform: uppercase; color: rgba(255,255,255,0.5); }
  .panel h4:first-child { margin-top: 2px; }
  .panel .big { font-size: 15px; font-weight: 600; margin: 2px 0 4px; display: flex; gap: 8px; align-items: center; }
  .panel p { margin: 4px 0 8px; color: rgba(255,255,255,0.6); font-size: 12px; }
  .f { display: flex; align-items: center; gap: 8px; margin: 5px 0; }
  .f > span { flex: 0 0 96px; color: rgba(255,255,255,0.65); font-size: 12px; }
  .f input, .f select { flex: 1 1 0; width: 0; min-width: 0; background: #0a1322; color: #e6edf7; border: 1px solid rgba(255,255,255,0.14); border-radius: 7px; padding: 6px 7px; font-size: 12.5px; font-family: inherit; }
  .f input[type=checkbox] { flex: 0 0 18px; width: 18px; height: 18px; accent-color: #4f8cff; }
  .f input[type=color] { padding: 1px; height: 30px; }
  .f input[type=range] { padding: 0; accent-color: #4f8cff; }
  .f .st { flex: 0 0 auto; max-width: 70px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10.5px; color: #7fd8a6; }
  .row2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 8px; } .row2 .f > span { flex: 0 0 18px; }
  .f button { padding: 5px 8px; }
  .btns { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
  .ent { border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 4px 8px; margin: 6px 0; background: rgba(255,255,255,0.02); }
  .pal { position: absolute; z-index: 5; top: 48px; left: 10px; width: min(560px, calc(100% - 20px)); max-height: calc(100% - 70px); overflow-y: auto;
    background: #111d31; border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; padding: 8px 12px 12px; box-shadow: 0 16px 40px rgba(0,0,0,0.55); display: none; }
  .pal.show { display: block; }
  .pal h5 { margin: 10px 0 6px; font: 600 10px ui-monospace, monospace; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(255,255,255,0.5); }
  .pal .g { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
  .pal .g button { text-align: left; display: flex; gap: 6px; align-items: center; font-weight: 500; white-space: normal; line-height: 1.2; }
  .ask { position: absolute; inset: 0; z-index: 9; background: rgba(0,0,0,0.5); display: none; align-items: center; justify-content: center; }
  .ask.show { display: flex; }
  .ask .box { background: #13213a; border: 1px solid rgba(255,255,255,0.15); border-radius: 16px; padding: 16px 18px; width: min(440px, calc(100% - 40px)); }
  .ask .box p { margin: 0 0 12px; white-space: pre-line; }
  .ask textarea, .ask input { width: 100%; box-sizing: border-box; background: #0a1322; color: #e6edf7; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; padding: 8px; font: 12px ui-monospace, monospace; margin-bottom: 10px; }
  .ask textarea { height: 180px; }
  .ask .btns { justify-content: flex-end; }
  .toast { position: absolute; left: 50%; top: 56px; transform: translateX(-50%); background: rgba(16,28,48,0.95); border: 1px solid rgba(255,255,255,0.18); border-radius: 12px;
    padding: 7px 14px; font-size: 12px; opacity: 0; transition: opacity 0.2s; pointer-events: none; z-index: 8; white-space: pre-line; text-align: center; }
  .toast.show { opacity: 1; }
  @media (max-width: 1100px) { .p3d { position: absolute; inset: 0; z-index: 3; background: #0b1220; flex: none; border: 0; } }
  @media (max-width: 760px) {
    .main { flex-direction: column; }
    .panel { flex: 0 0 auto; max-height: 42%; border-left: 0; border-top: 1px solid rgba(255,255,255,0.1); padding-bottom: 16px; }
    .bar .lbl { display: none; }
    .hint.sel { display: none; }
  }
`;

const shade = (hex, k) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return hex;
  const n = parseInt(m[1], 16); const f = (c) => Math.max(0, Math.min(255, Math.round(c * (1 + k))));
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('');
};


// ───────────────────────────────────────────── plan image → walls + rooms
// Thick dark strokes become walls (thin lines, text and furniture symbols are
// removed by a morphological opening); enclosed areas become rooms, coloured
// from the image. Works best on plans with solid dark walls.
function otsu(gray) {
  const hist = new Array(256).fill(0); for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length; let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 100;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue; const wF = total - wB; if (!wF) break;
    sumB += t * hist[t]; const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; thr = t; }
  }
  return thr;
}

// square erode / dilate with radius k on a W×H 0/1 mask (separable running counts)
function morph(src, W, H, k, dilate) {
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H), need = dilate ? 1 : 2 * k + 1;
  for (let y = 0; y < H; y++) {
    let c = 0; const o = y * W;
    for (let x = -k; x < W + k; x++) {
      const a = x + k, b = x - k - 1;
      if (a < W && a >= 0) c += src[o + a]; else if (!dilate && a >= W) c += 0;
      if (b >= 0 && b < W) c -= src[o + b];
      if (x >= 0 && x < W) tmp[o + x] = dilate ? (c > 0 ? 1 : 0) : (c >= need && x - k >= 0 && x + k < W ? 1 : 0);
    }
  }
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = -k; y < H + k; y++) {
      const a = y + k, b = y - k - 1;
      if (a < H && a >= 0) c += tmp[a * W + x];
      if (b >= 0 && b < H) c -= tmp[b * W + x];
      if (y >= 0 && y < H) out[y * W + x] = dilate ? (c > 0 ? 1 : 0) : (c >= need && y - k >= 0 && y + k < H ? 1 : 0);
    }
  }
  return out;
}

function detectPlan(imgEl, im, opt) {
  opt = opt || {};
  const nw = imgEl.naturalWidth || imgEl.width, nh = imgEl.naturalHeight || imgEl.height;
  const imH = im.h || (im.w * nh) / nw;
  let cell = Math.max(1.5, im.w / nw);
  if (Math.max(im.w, imH) / cell > 900) cell = Math.max(im.w, imH) / 900;
  const W = Math.max(8, Math.round(im.w / cell)), H = Math.max(8, Math.round(imH / cell));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H);
  cx.drawImage(imgEl, 0, 0, W, H);
  const px = cx.getImageData(0, 0, W, H).data;           // throws on a cross-origin image
  const N = W * H, gray = new Uint8Array(N);
  for (let i = 0; i < N; i++) gray[i] = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]);
  // walls are the darkest class: split everything, then split the dark half again
  const t1 = otsu(gray);
  const darkVals = []; for (let i = 0; i < N; i++) if (gray[i] < t1) darkVals.push(gray[i]);
  let auto = Math.round(t1 * 0.55);
  if (darkVals.length > 50) {
    const dv = Uint8Array.from(darkVals); let mean = 0; for (const v of dv) mean += v; mean /= dv.length;
    let sd = 0; for (const v of dv) sd += (v - mean) * (v - mean); sd = Math.sqrt(sd / dv.length);
    if (sd > 22) auto = Math.round(otsu(dv) * 0.9);
  }
  auto = Math.max(25, Math.min(160, auto));
  const thr = opt.threshold != null ? +opt.threshold : auto;
  const dark = new Uint8Array(N); for (let i = 0; i < N; i++) dark[i] = gray[i] < thr ? 1 : 0;
  const k = Math.max(1, Math.round((opt.minThick || 6) / cell / 2));
  const mask = morph(morph(dark, W, H, k, false), W, H, k, true);   // opening: drops thin lines and text

  // horizontal / vertical run lengths decide which way each wall cell runs
  const rh = new Uint16Array(N), rv = new Uint16Array(N);
  for (let y = 0; y < H; y++) { let x = 0; while (x < W) { if (!mask[y * W + x]) { x++; continue; } let e = x; while (e < W && mask[y * W + e]) e++; for (let q = x; q < e; q++) rh[y * W + q] = e - x; x = e; } }
  for (let x = 0; x < W; x++) { let y = 0; while (y < H) { if (!mask[y * W + x]) { y++; continue; } let e = y; while (e < H && mask[e * W + x]) e++; for (let q = y; q < e; q++) rv[q * W + x] = e - y; y = e; } }
  const minLen = opt.minLen || 30, maxThick = opt.maxThick || 45;
  const ox = im.x, oy = im.y;
  let walls = [];
  // each connected bar of horizontal (or vertical) wall cells becomes one wall
  for (const horiz of [true, false]) {
    const sel = new Uint8Array(N);
    for (let i = 0; i < N; i++) sel[i] = mask[i] && (horiz ? rh[i] >= rv[i] : rv[i] > rh[i]) ? 1 : 0;
    const seen = new Uint8Array(N), stack = new Int32Array(N);
    for (let s0 = 0; s0 < N; s0++) {
      if (!sel[s0] || seen[s0]) continue;
      let sp = 0; stack[sp++] = s0; seen[s0] = 1;
      let n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, sa = 0;
      while (sp) {
        const i = stack[--sp], x = i % W, y = (i / W) | 0; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        sa += horiz ? y : x;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = yy * W + xx; if (sel[j] && !seen[j]) { seen[j] = 1; stack[sp++] = j; }
        }
      }
      const span = horiz ? x1 - x0 + 1 : y1 - y0 + 1, th = (n / span) * cell, len = span * cell;
      if (th > maxThick || len < minLen || len < th * 1.6) continue;
      const mid = (sa / n + 0.5) * cell, a = (horiz ? x0 : y0) * cell + th / 2, b = ((horiz ? x1 : y1) + 1) * cell - th / 2;
      walls.push(horiz ? [ox + a, oy + mid, ox + b, oy + mid, th] : [ox + mid, oy + a, ox + mid, oy + b, th]);
    }
  }
  // join collinear pieces split by noise (never across a door-sized gap)
  const merged = [];
  for (const horiz of [true, false]) {
    const ws = walls.filter((w) => (Math.abs(w[1] - w[3]) < 0.01) === horiz).sort((p, q) => (horiz ? p[0] - q[0] : p[1] - q[1]));
    for (const w of ws) {
      const p = merged.find((m) => (Math.abs(m[1] - m[3]) < 0.01) === horiz && Math.abs(m[4] - w[4]) <= cell * 3
        && (horiz ? Math.abs(m[1] - w[1]) <= cell * 2 && w[0] - m[2] - (w[4] + m[4]) / 2 <= cell * 3
                  : Math.abs(m[0] - w[0]) <= cell * 2 && w[1] - m[3] - (w[4] + m[4]) / 2 <= cell * 3));
      if (p) { if (horiz) p[2] = Math.max(p[2], w[2]); else p[3] = Math.max(p[3], w[3]); }
      else merged.push(w.slice());
    }
  }
  walls = merged.map((w) => w.map((v) => Math.round(v)));

  // rooms: areas the walls enclose, once door openings are closed by
  // extending each wall end until it meets another wall (up to doorClose)
  let rooms = [];
  if (opt.rooms !== false && walls.length) {
    const block = mask.slice(), base = new Uint8Array(N);
    const maxGap = Math.round((opt.doorClose || 160) / cell);
    const C = (v, o) => (v - o) / cell;
    // the cleaned-up walls block too (closes small breaks in the drawing)
    walls.forEach((w, wi) => {
      const h2 = w[4] / 2, xa = Math.floor(C(Math.min(w[0], w[2]) - h2, ox)), xb = Math.ceil(C(Math.max(w[0], w[2]) + h2, ox));
      const ya = Math.floor(C(Math.min(w[1], w[3]) - h2, oy)), yb = Math.ceil(C(Math.max(w[1], w[3]) + h2, oy));
      for (let y = Math.max(0, ya); y <= Math.min(H - 1, yb); y++) for (let x = Math.max(0, xa); x <= Math.min(W - 1, xb); x++) { block[y * W + x] = 1; base[y * W + x] = wi + 1; }
    });
    walls.forEach((w, wi) => {
      const horiz = Math.abs(w[1] - w[3]) < 0.01, t = Math.max(1, Math.round(w[4] / cell / 2));
      const c = Math.round(horiz ? C(w[1], oy) : C(w[0], ox));
      const ends = horiz ? [[Math.round(C(w[0] - w[4] / 2, ox)) - 1, -1], [Math.round(C(w[2] + w[4] / 2, ox)), 1]]
                         : [[Math.round(C(w[1] - w[4] / 2, oy)) - 1, -1], [Math.round(C(w[3] + w[4] / 2, oy)), 1]];
      for (const [e0, dir] of ends) {
        const hitAt = (s) => { for (let q = -t; q <= t; q++) { const x = horiz ? s : c + q, y = horiz ? c + q : s; if (x < 0 || y < 0 || x >= W || y >= H) return -1; const b0 = base[y * W + x]; if (b0 === wi + 1) return 2; if (b0) return 1; } return 0; };
        let s = e0 + dir, found = -1, n = 1;
        while (n <= maxGap + 3 && hitAt(s) === 2) { s += dir; n++; }   // leave our own wall first
        const start = s;
        for (; n <= maxGap + 3; n++, s += dir) { const h = hitAt(s); if (h === -1) break; if (h === 1) { found = s; break; } }
        if (found >= 0 && Math.abs(found - start) < 2) found = -1;
        if (found < 0) continue;
        if (found >= 0) for (let s2 = e0; s2 !== found; s2 += dir) for (let q = -t; q <= t; q++) {
          const x = horiz ? s2 : c + q, y = horiz ? c + q : s2; if (x >= 0 && y >= 0 && x < W && y < H) block[y * W + x] = 1;
        }
      }
    });
    const lab = new Int32Array(N), stack = new Int32Array(N); let id = 0;
    const ts = walls.map((w) => w[4]).sort((p, q) => p - q), half = ts[Math.floor(ts.length / 2)] / 2;
    const minArea = (opt.minRoom || 10000) / (cell * cell);
    for (let s0 = 0; s0 < N; s0++) {
      if (block[s0] || lab[s0]) continue;
      let sp = 0; stack[sp++] = s0; lab[s0] = ++id;
      let n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0, edge = false, rs = 0, gs = 0, bs = 0;
      while (sp) {
        const i = stack[--sp], x = i % W, y = (i / W) | 0; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
        rs += px[i * 4]; gs += px[i * 4 + 1]; bs += px[i * 4 + 2];
        if (x > 0 && !block[i - 1] && !lab[i - 1]) { lab[i - 1] = id; stack[sp++] = i - 1; }
        if (x < W - 1 && !block[i + 1] && !lab[i + 1]) { lab[i + 1] = id; stack[sp++] = i + 1; }
        if (y > 0 && !block[i - W] && !lab[i - W]) { lab[i - W] = id; stack[sp++] = i - W; }
        if (y < H - 1 && !block[i + W] && !lab[i + W]) { lab[i + W] = id; stack[sp++] = i + W; }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (edge || n < minArea || n / (bw * bh) < 0.5) continue;
      const [r, g, b] = [rs / n, gs / n, bs / n].map((v) => Math.round(v));
      const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
      const floor = g > r * 1.08 && g > b * 1.1 && sat > 0.25 ? 'grass' : (r > g * 1.12 && g > b * 1.05 && sat > 0.28 && mx < 200 ? 'wood' : 'tile');
      const x = ox + x0 * cell - half, y = oy + y0 * cell - half;
      rooms.push({ name: 'Room ' + (rooms.length + 1), x: Math.round(x), y: Math.round(y), w: Math.round(bw * cell + 2 * half), h: Math.round(bh * cell + 2 * half), floor, color: floor === 'wood' ? shade(hex, -0.05) : hex, tile: 60 });
    }
  }
  return { walls, rooms, threshold: thr, auto, cell };
}

class GsdFloorplanDesigner extends HTMLElement {
  constructor() {
    super();
    this._sr = this.attachShadow({ mode: 'open' });
    this.tool = 'select'; this.sel = null; this.hover = null; this._undo = []; this._redo = [];
    this._imgs = {}; this._show3d = false; this._names = true;
  }

  set hass(h) { this._hass = h; if (this._card) this._card.hass = this._mockHass(); }
  get hass() { return this._hass; }

  // o: { layout, hass, config, modal, onSave(layout), onClose() }
  open(o) {
    this._opts = o || {};
    if (o.hass) this._hass = o.hass;
    this._isSample = !o.layout;
    this.L = this._clean(deep(o.layout || SAMPLE_LAYOUT));
    this._committed = JSON.stringify(this.L);
    this._orig = this._committed;
    this._renderShell();
    if (o.modal && this._dlg.showModal) { try { this._dlg.showModal(); } catch (e) { this._dlg.setAttribute('open', ''); } }
    this._ro = new ResizeObserver(() => { this._resize(); });
    this._ro.observe(this._stage);
    requestAnimationFrame(() => { this._resize(); this._fit(); this._panel(); });
    if (this._isSample) this._toast('Starting from the sample home — change it, or pick a template under “Plan”.', 4500);
  }

  close() {
    if (this._ro) this._ro.disconnect();
    if (this._card) { this._card.remove(); this._card = null; }
    if (this._dlg && this._dlg.open && this._dlg.close) this._dlg.close();
    if (this._opts && this._opts.onClose) this._opts.onClose();
  }

  _clean(L) {
    L = Object.assign({ name: 'My home', scale: 100, wall_height: 1.1, wall_thickness: 10 }, L || {});
    for (const k of ['rooms', 'walls', 'openings', 'items']) if (!Array.isArray(L[k])) L[k] = [];
    fixYaml11(L);
    L.walls = L.walls.map((w) => (Array.isArray(w) ? w.map(Number) : [w.x1, w.y1, w.x2, w.y2].map(Number)));
    L.items = L.items.filter((it) => it && typeOf(it.type)).map((it) => Object.assign({}, it, { type: typeOf(it.type) }));
    const used = new Set();
    for (const it of L.items) { let id = it.id || it.type; if (used.has(id)) { let n = 2; while (used.has(id + '_' + n)) n++; id += '_' + n; } it.id = id; used.add(id); }
    return L;
  }

  // ───────── shell
  _renderShell() {
    const pal = DZ_CATS.map((c) => {
      const ts = Object.keys(TYPES).filter((t) => TYPES[t].cat === c);
      return ts.length ? `<h5>${c}</h5><div class="g">${ts.map((t) => `<button data-place="${t}"><span>${TYPES[t].icon}</span>${dzEsc(TYPES[t].label)}</button>`).join('')}</div>` : '';
    }).join('');
    const ui = `
      <div class="dz">
        <div class="bar">
          <span class="ttl">✎ Floor plan</span>
          <div class="seg">
            <button data-tool="select" title="Select / move (V)">⬚<span class="lbl"> Select</span></button>
            <button data-tool="room" title="Draw a room: drag a rectangle (M)">▭<span class="lbl"> Room</span></button>
            <button data-tool="wall" title="Draw walls: click points, double-click to finish (W)">╱<span class="lbl"> Wall</span></button>
            <button data-tool="door" title="Click a wall to add a door (D)">🚪<span class="lbl"> Door</span></button>
            <button data-tool="window" title="Click a wall to add a window">🪟<span class="lbl"> Window</span></button>
          </div>
          <button data-act="add" class="pri">＋ Add</button>
          <button data-act="undo" title="Undo (Ctrl+Z)">↶</button>
          <button data-act="redo" title="Redo (Ctrl+Shift+Z)">↷</button>
          <button data-act="fit" title="Fit the plan">⤢</button>
          <button data-act="3d" title="Live 3D preview">3D</button>
          <span class="grow"></span>
          <button data-act="plan" class="ghost">Plan ▾</button>
          <button data-act="cancel">Cancel</button>
          <button data-act="save" class="pri">Save</button>
        </div>
        <div class="main">
          <div class="stage"><canvas></canvas><div class="hint"></div></div>
          <div class="p3d"><div class="host"></div></div>
          <div class="panel"></div>
          <div class="pal">${pal}</div>
        </div>
        <div class="ask"><div class="box"></div></div>
        <div class="toast"></div>
        <input type="file" class="fimg" accept="image/*" hidden>
        <input type="file" class="fjson" accept=".json,application/json,text/plain" hidden>
      </div>`;
    this._sr.innerHTML = `<style>${DZ_CSS}</style>` + (this._opts.modal ? `<dialog class="dlg">${ui}</dialog>` : ui);
    const q = (s0) => this._sr.querySelector(s0);
    this._dlg = q('dialog');
    this._root = q('.dz'); this._stage = q('.stage'); this._cv = q('canvas'); this._ctx = this._cv.getContext('2d');
    this._hint = q('.hint'); this._pnl = q('.panel'); this._pal = q('.pal'); this._ask = q('.ask'); this._toastEl = q('.toast');
    this._p3d = q('.p3d');
    if (!this._opts.modal) this._root.style.height = this._opts.height || '100%';
    // Esc on the dialog (a file picker's own "cancel" event bubbles up here too — ignore that one)
    if (this._dlg) this._dlg.addEventListener('cancel', (e) => { if (e.target !== this._dlg) return; e.preventDefault(); if (performance.now() - (this._lastEsc || 0) > 150) this._esc(); });
    this._root.querySelector('.bar').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.tool) this._setTool(b.dataset.tool);
      else this._act(b.dataset.act, b);
    });
    this._pal.addEventListener('click', (e) => { const b = e.target.closest('button[data-place]'); if (b) { this._pal.classList.remove('show'); this._setTool('place', b.dataset.place); } });
    this._pnl.addEventListener('input', (e) => this._onField(e, false));
    this._pnl.addEventListener('change', (e) => this._onField(e, true));
    this._pnl.addEventListener('click', (e) => { const b = e.target.closest('button[data-pa]'); if (b) this._panelAct(b.dataset.pa, b); });
    q('.fimg').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this._uploadImage(f); });
    q('.fjson').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) f.text().then((t) => this._importText(t)); });
    this._bindStage();
    this._root.tabIndex = -1;
    this._root.addEventListener('keydown', (e) => this._key(e));
    this._setTool('select');
  }

  _toast(msg, ms) {
    const t = this._toastEl; if (!t) return; t.textContent = msg; t.classList.add('show');
    clearTimeout(this._tT); this._tT = setTimeout(() => t.classList.remove('show'), ms || 2200);
  }

  // small in-page dialog (no native confirm/prompt: they don't work in the HA app)
  _askBox(html, buttons) {
    return new Promise((res) => {
      const box = this._ask.querySelector('.box');
      box.innerHTML = html + `<div class="btns">${buttons.map((b, i) => `<button data-i="${i}" class="${b[1] || ''}">${dzEsc(b[0])}</button>`).join('')}</div>`;
      this._ask.classList.add('show');
      const inp = box.querySelector('input,textarea'); if (inp) setTimeout(() => inp.focus(), 30);
      box.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', () => {
        const v = inp ? inp.value : null; this._ask.classList.remove('show'); res({ i: +b.dataset.i, v });
      }));
    });
  }

  _setTool(t, place) {
    this.tool = t; this.placeType = place || null; this._draft = null; this._calib = null; this._calibMode = t === 'check' ? 'check' : 'set';
    this._root.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    const hints = {
      select: 'Drag things to move them · drag empty space to pan · wheel / pinch to zoom · handles: ⟳ rotate, ◢ resize',
      room: 'Drag a rectangle to add a room · Esc or Select when done',
      wall: 'Click to start a wall, click again for each corner · double-click or Esc to finish',
      door: 'Click on a wall to add a door', window: 'Click on a wall to add a window',
      place: 'Click where the ' + (place ? TYPES[place].label.toLowerCase() : 'item') + ' goes' + (place && (TYPES[place].mount === 'wall' || TYPES[place].snap) ? ' (near a wall: it sticks to the wall)' : ''),
      calib: 'Click two points on the image whose real distance you know',
      check: 'Click both ends of a second length you know — a doorway (80–90 cm) or another wall',
    };
    this._hint.textContent = hints[t] || ''; this._hint.classList.toggle('sel', t === 'select');
    this._cv.style.cursor = t === 'select' ? 'default' : 'crosshair';
    this._draw();
  }

  _esc() {
    if (this._ask.classList.contains('show')) return;
    if (this._pal.classList.contains('show')) { this._pal.classList.remove('show'); return; }
    if (this._draft || this.tool !== 'select') { this._setTool('select'); return; }
    if (this.sel) { this.sel = null; this._panel(); this._draw(); return; }
    this._act('cancel');
  }

  _key(e) {
    const inField = e.composedPath().some((n) => n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT');
    if (e.key === 'Escape') { e.preventDefault(); this._lastEsc = performance.now(); this._esc(); return; }
    if (inField) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); this._act(e.shiftKey ? 'redo' : 'undo'); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this._act('redo'); }
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); this._panelAct('dup'); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (this.sel) { e.preventDefault(); this._panelAct('del'); } }
    else if (e.key === 'Enter' && this._draft) { this._finishWall(); }
    else if (!mod && e.key.toLowerCase() === 'r' && this.sel && this.sel.k === 'item') { const it = this.L.items[this.sel.i]; it.rot = ((+it.rot || 0) + (e.shiftKey ? 270 : 90)) % 360; this._changed(true); }
    else if (!mod && { v: 'select', m: 'room', w: 'wall', d: 'door' }[e.key.toLowerCase()]) this._setTool({ v: 'select', m: 'room', w: 'wall', d: 'door' }[e.key.toLowerCase()]);
    else if (this.sel && this.sel.k === 'item' && e.key.startsWith('Arrow')) {
      const it = this.L.items[this.sel.i], st = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowLeft') it.x -= st; if (e.key === 'ArrowRight') it.x += st; if (e.key === 'ArrowUp') it.y -= st; if (e.key === 'ArrowDown') it.y += st;
      e.preventDefault(); this._changed(true);
    }
  }

  // ───────── toolbar actions
  async _act(a, b) {
    if (a === 'add') { this._pal.classList.toggle('show'); return; }
    if (a === 'undo' || a === 'redo') { this._history(a); return; }
    if (a === 'fit') { this._fit(); return; }
    if (a === '3d') { this._show3d = !this._show3d; b.classList.toggle('on', this._show3d); this._p3d.classList.toggle('show', this._show3d); if (this._show3d) this._update3d(true); requestAnimationFrame(() => { this._resize(); this._fit(); }); return; }
    if (a === 'plan') { this.sel = null; this._panel(); this._draw(); return; }
    if (a === 'save') {
      this._commit();
      const out = this._export(false);
      if (this._opts.onSave) this._opts.onSave(out);
      this.close();
      return;
    }
    if (a === 'cancel') {
      this._commit();
      if (JSON.stringify(this.L) !== this._orig) {
        const r = await this._askBox('<p><b>Discard changes?</b>\nYour edits to the floor plan will be lost.</p>', [['Keep editing'], ['Discard', 'warn']]);
        if (r.i !== 1) return;
      }
      this.close();
    }
  }

  _history(a) {
    this._commit();
    const from = a === 'undo' ? this._undo : this._redo, to = a === 'undo' ? this._redo : this._undo;
    if (!from.length) return;
    to.push(this._committed);
    this._committed = from.pop();
    this.L = JSON.parse(this._committed);
    if (this.sel && !this._selObj()) this.sel = null;
    this._panel(); this._draw(); this._update3d();
  }

  // Record an undo step if the plan changed since the last one.
  _commit() {
    const cur = JSON.stringify(this.L);
    if (cur === this._committed) return;
    this._undo.push(this._committed); if (this._undo.length > 150) this._undo.shift();
    this._redo = []; this._committed = cur;
  }

  _changed(commit, keepPanel) {
    if (commit) this._commit();
    if (!keepPanel) this._panel(); else this._panelLive();
    this._draw(); this._update3d();
  }

  // ───────── geometry helpers
  _isz(it) { const m = TYPES[it.type]; if (it.type === 'curtain') return [+it.w || 300, 6]; return m.scale ? [+it.w || m.size[0], +it.d || m.size[1]] : m.size; }
  _foot(it) {   // [cx, cy, w, d] in the item's own frame (y = towards its front)
    const m = TYPES[it.type], [w, d] = this._isz(it);
    if (m.foot) return m.foot;
    if (m.mount === 'wall' || m.snap) return [0, d / 2, w, d];
    return [0, 0, w, d];
  }
  _loc(it, p) { const a = ((+it.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), dx = p.x - it.x, dy = p.y - it.y; return { x: dx * c + dy * s, y: -dx * s + dy * c }; }
  _wld(it, lx, ly) { const a = ((+it.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return { x: it.x + lx * c - ly * s, y: it.y + lx * s + ly * c }; }
  _segDist(p, w) {
    const dx = w[2] - w[0], dy = w[3] - w[1], L2 = dx * dx + dy * dy || 1e-9;
    let u = ((p.x - w[0]) * dx + (p.y - w[1]) * dy) / L2; const uc = Math.max(0, Math.min(1, u));
    const qx = w[0] + uc * dx, qy = w[1] + uc * dy;
    return { d: Math.hypot(p.x - qx, p.y - qy), u, qx, qy, len: Math.sqrt(L2), ux: dx / Math.sqrt(L2), uy: dy / Math.sqrt(L2) };
  }
  _nearWall(p, maxD) {
    let best = null;
    this.L.walls.forEach((w, i) => { const r = this._segDist(p, w); if (r.u >= -0.02 && r.u <= 1.02 && r.d <= maxD && (!best || r.d < best.d)) best = Object.assign(r, { i, w }); });
    return best;
  }
  _roomPts(r) { return r.points ? r.points : [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]; }
  _inPoly(p, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > p.y) !== (b[1] > p.y) && p.x < ((b[0] - a[0]) * (p.y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  _bounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    for (const r of this.L.rooms) this._roomPts(r).forEach((q) => add(q[0], q[1]));
    for (const w of this.L.walls) { add(w[0], w[1]); add(w[2], w[3]); }
    for (const it of this.L.items) add(it.x, it.y);
    const im = this.L.image; if (im && im.url) { add(im.x || 0, im.y || 0); add((im.x || 0) + (im.w || 0), (im.y || 0) + (im.h || 0)); }
    if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = 1000; y1 = 800; }
    return { x0, y0, x1, y1 };
  }
  _grid() { return Math.max(1, +this.L.grid || 5); }
  _snapV(v) { if (this._noSnap) return v; const g = this._grid(); return Math.round(v / g) * g; }
  // snap to wall ends / room corners nearby, else to the grid
  _snapP(p, exclude) {
    const tol = 10 / this.vw.z; let best = null;
    const tryP = (x, y) => { const d = Math.hypot(p.x - x, p.y - y); if (d < tol && (!best || d < best.d)) best = { x, y, d }; };
    this.L.walls.forEach((w, i) => { if (exclude && exclude.wall === i) { if (exclude.end !== 0) tryP(w[0], w[1]); if (exclude.end !== 1) tryP(w[2], w[3]); return; } tryP(w[0], w[1]); tryP(w[2], w[3]); });
    this.L.rooms.forEach((r, i) => { if (exclude && exclude.room === i) return; this._roomPts(r).forEach((q) => tryP(q[0], q[1])); });
    return best ? { x: best.x, y: best.y } : { x: this._snapV(p.x), y: this._snapV(p.y) };
  }
  // stick a wall-mounted item to the nearest wall face, facing out of it
  _wallSnap(it, p) {
    const m = TYPES[it.type]; if (m.mount !== 'wall' && !m.snap) return null;
    const near = this._nearWall(p, 45); if (!near) return null;
    const t = +this.L.wall_thickness || 10;
    let nx = -near.uy, ny = near.ux;                 // wall normal
    if ((p.x - near.qx) * nx + (p.y - near.qy) * ny < 0) { nx = -nx; ny = -ny; }
    const along = this._snapV(near.u * near.len);
    const bx = near.w[0] + near.ux * along, by = near.w[1] + near.uy * along;
    return { x: dzR(bx + nx * t / 2), y: dzR(by + ny * t / 2), rot: (Math.round((Math.atan2(-nx, ny) * 180) / Math.PI) + 360) % 360 };
  }

  // ───────── view
  _resize() {
    const r = this._stage.getBoundingClientRect(); if (!r.width) return;
    const dpr = window.devicePixelRatio || 1;
    this._cv.width = Math.round(r.width * dpr); this._cv.height = Math.round(r.height * dpr);
    this._W = r.width; this._H = r.height; this._dpr = dpr;
    if (!this.vw) this._fit(); else this._draw();
  }
  _fit() {
    if (!this._W) return;
    const b = this._bounds(), pad = 36;
    const z = Math.min((this._W - 2 * pad) / Math.max(50, b.x1 - b.x0), (this._H - 2 * pad) / Math.max(50, b.y1 - b.y0));
    this.vw = { z, ox: (b.x0 + b.x1) / 2 - this._W / 2 / z, oy: (b.y0 + b.y1) / 2 - this._H / 2 / z };
    this._draw();
  }
  _toP(e) { const r = this._cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / this.vw.z + this.vw.ox, y: (e.clientY - r.top) / this.vw.z + this.vw.oy }; }
  _S(x, y) { return [(x - this.vw.ox) * this.vw.z, (y - this.vw.oy) * this.vw.z]; }
  _zoomAt(sx, sy, f) {
    const v = this.vw, px = sx / v.z + v.ox, py = sy / v.z + v.oy;
    v.z = Math.max(0.05, Math.min(8, v.z * f)); v.ox = px - sx / v.z; v.oy = py - sy / v.z; this._draw();
  }

  // ───────── hit testing
  _selObj() {
    const s = this.sel; if (!s) return null;
    return s.k === 'item' ? this.L.items[s.i] : s.k === 'room' ? this.L.rooms[s.i] : s.k === 'wall' ? this.L.walls[s.i] : s.k === 'open' ? this.L.openings[s.i] : s.k === 'image' ? this.L.image : null;
  }
  _handles() {
    const s = this.sel, o = this._selObj(); if (!o) return [];
    const z = this.vw.z, H = [];
    if (s.k === 'item') {
      const m = TYPES[o.type], f = this._foot(o);
      if (o.type !== 'camera') { if (!(m.round && m.dev)) { const p = this._wld(o, 0, Math.max(f[1] + f[3] / 2, 8) + 22 / z); H.push({ h: 'rot', x: p.x, y: p.y }); } }
      else { const a = ((+o.heading || 0) * Math.PI) / 180, r = 40 / z; H.push({ h: 'head', x: o.x + Math.sin(a) * r, y: o.y - Math.cos(a) * r }); }
      if (m.scale) { const p = this._wld(o, f[0] + f[2] / 2, f[1] + f[3] / 2); H.push({ h: 'size', x: p.x, y: p.y }); }
    } else if (s.k === 'room') this._roomPts(o).forEach((q, i) => H.push({ h: 'corner', i, x: q[0], y: q[1] }));
    else if (s.k === 'wall') { H.push({ h: 'end', i: 0, x: o[0], y: o[1] }); H.push({ h: 'end', i: 1, x: o[2], y: o[3] }); }
    else if (s.k === 'open') {
      const near = this._nearWall(o, 30);
      if (near) { const hw = (+o.w || 90) / 2; H.push({ h: 'ow', i: -1, x: o.x - near.ux * hw, y: o.y - near.uy * hw }, { h: 'ow', i: 1, x: o.x + near.ux * hw, y: o.y + near.uy * hw }); }
    } else if (s.k === 'image') H.push({ h: 'img', x: (o.x || 0) + (o.w || 0), y: (o.y || 0) + (o.h || 0) });
    return H;
  }
  _hit(p, touch) {
    const tol = (touch ? 16 : 8) / this.vw.z;
    for (const h of this._handles()) if (Math.hypot(p.x - h.x, p.y - h.y) < tol * 1.3) return { handle: h };
    const items = this.L.items.map((it, i) => ({ it, i })).sort((a, b) => (TYPES[b.it.type].dev ? 1 : 0) - (TYPES[a.it.type].dev ? 1 : 0));
    for (const { it, i } of items) {
      if (TYPES[it.type].dev && Math.hypot(p.x - it.x, p.y - it.y) < Math.max(tol, 11 / this.vw.z)) return { k: 'item', i };
    }
    for (const { it, i } of items) {
      const l = this._loc(it, p), f = this._foot(it);
      if (Math.abs(l.x - f[0]) <= f[2] / 2 + tol * 0.5 && Math.abs(l.y - f[1]) <= f[3] / 2 + tol * 0.5) return { k: 'item', i };
    }
    for (let i = this.L.openings.length - 1; i >= 0; i--) { const o = this.L.openings[i]; if (Math.hypot(p.x - o.x, p.y - o.y) < Math.max((+o.w || 90) / 2, tol)) return { k: 'open', i }; }
    const t = +this.L.wall_thickness || 10;
    for (let i = this.L.walls.length - 1; i >= 0; i--) { const r = this._segDist(p, this.L.walls[i]); if (r.d < Math.max(t / 2, tol)) return { k: 'wall', i }; }
    for (let i = this.L.rooms.length - 1; i >= 0; i--) if (this._inPoly(p, this._roomPts(this.L.rooms[i]))) return { k: 'room', i };
    const im = this.L.image;
    if (im && im.url && !im.locked && p.x >= (im.x || 0) && p.y >= (im.y || 0) && p.x <= (im.x || 0) + im.w && p.y <= (im.y || 0) + im.h) return { k: 'image' };
    return null;
  }

  // ───────── pointer input on the plan
  _bindStage() {
    const cv = this._cv, ptrs = new Map();
    let drag = null, pinch = null;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this._root.focus({ preventScroll: true });
      this._pal.classList.remove('show');
      if (ptrs.size === 2) { drag = null; pinch = null; return; }
      const p = this._toP(e), touch = e.pointerType === 'touch';
      this._noSnap = e.altKey;
      if (e.button === 1 || e.button === 2) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, ox: this.vw.ox, oy: this.vw.oy }; return; }
      if (this.tool === 'room') { const a = this._snapP(p); drag = { mode: 'room', a, b: a }; this._draft = drag; return; }
      if (this.tool === 'wall') { this._wallClick(this._wallPt(p), e); return; }
      if (this.tool === 'door' || this.tool === 'window') { this._addOpening(p); return; }
      if (this.tool === 'place') { this._placeItem(p); return; }
      if (this.tool === 'calib' || this.tool === 'check') { this._calibClick(p); return; }
      const h = this._hit(p, touch);
      if (h && h.handle) { drag = { mode: 'handle', h: h.handle, p0: p, start: JSON.stringify(this._selObj()) }; return; }
      if (h) {
        const changed = !this.sel || this.sel.k !== h.k || this.sel.i !== h.i;
        this.sel = h; if (changed) this._panel();
        const o = this._selObj();
        drag = { mode: 'move', p0: p, orig: deep(o), moved: false };
      } else {
        if (this.sel) { this.sel = null; this._panel(); }
        drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, ox: this.vw.ox, oy: this.vw.oy };
      }
      this._draw();
    });
    cv.addEventListener('pointermove', (e) => {
      const pt = ptrs.get(e.pointerId);
      if (pt) { pt.px = pt.x; pt.py = pt.y; pt.x = e.clientX; pt.y = e.clientY; }
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], dist = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const r = cv.getBoundingClientRect();
        if (pinch) { this.vw.ox -= (mid.x - pinch.mid.x) / this.vw.z; this.vw.oy -= (mid.y - pinch.mid.y) / this.vw.z; this._zoomAt(mid.x - r.left, mid.y - r.top, dist / pinch.dist); }
        pinch = { dist, mid }; return;
      }
      const p = this._toP(e);
      this._mouse = p; this._noSnap = e.altKey;
      if (this.tool === 'wall' && this._draft) { this._draft.cur = this._wallPt(p, this._draft.pts[this._draft.pts.length - 1]); this._draw(); return; }
      if (this.tool === 'calib' || this.tool === 'check' || this.tool === 'place' || this.tool === 'door' || this.tool === 'window') { this._draw(); }
      if (!drag) {
        if (e.pointerType === 'mouse' && this.tool === 'select') {
          const h = this._hit(p); const hv = h && !h.handle ? h.k + h.i : null;
          if (hv !== this.hover) { this.hover = hv; this._draw(); }
          cv.style.cursor = h ? (h.handle ? 'grab' : 'move') : 'default';
        }
        return;
      }
      if (drag.mode === 'pan') { this.vw.ox = drag.ox - (e.clientX - drag.sx) / this.vw.z; this.vw.oy = drag.oy - (e.clientY - drag.sy) / this.vw.z; this._draw(); return; }
      if (drag.mode === 'room') { drag.b = this._snapP(p); this._draw(); return; }
      if (drag.mode === 'move') { this._dragMove(drag, p); return; }
      if (drag.mode === 'handle') { this._dragHandle(drag, p, e); }
    });
    const up = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (ptrs.size) return;
      pinch = null;
      if (!drag) return;
      if (drag.mode === 'room') {
        const a = drag.a, b = drag.b, w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        this._draft = null;
        if (w >= 20 && h >= 20) {
          const n = this.L.rooms.length + 1;
          this.L.rooms.push({ name: 'Room ' + n, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h, floor: 'tile', color: '#d5c9b3', tile: 60, grout: '#c3b7a0' });
          this.sel = { k: 'room', i: this.L.rooms.length - 1 };
          this._changed(true);
          if (this.L.rooms.length === 1 && !this.L.walls.length) this._toast('Tip: Plan ▾ → “Walls around rooms” adds the walls for you');
        } else this._draw();
      } else if ((drag.mode === 'move' && drag.moved) || drag.mode === 'handle') { this._commit(); this._panel(); this._draw(); }
      drag = null;
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('dblclick', (e) => {
      if (this.tool === 'wall') { this._finishWall(); return; }
      const h = this._hit(this._toP(e)); if (h && h.k === 'wall' && this.tool === 'select') this._toast('Tip: drag a wall end to move it · Plan ▾ for “Split wall”');
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) this._zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
      else { this.vw.ox += e.deltaX / this.vw.z; this._draw(); }
    }, { passive: false });
  }

  _dragMove(drag, p) {
    const o = this._selObj(), k = this.sel.k, dx = p.x - drag.p0.x, dy = p.y - drag.p0.y, g0 = drag.orig;
    if (!drag.moved && Math.hypot(dx, dy) * this.vw.z < 3) return;
    drag.moved = true;
    if (k === 'item') {
      const np = { x: this._snapV(g0.x + dx), y: this._snapV(g0.y + dy) };
      const ws = this._wallSnap(o, { x: g0.x + dx, y: g0.y + dy });
      if (ws) Object.assign(o, ws); else { o.x = np.x; o.y = np.y; }
    } else if (k === 'room') {
      if (o.points) { const sx = this._snapV(dx), sy = this._snapV(dy); o.points = g0.points.map((q) => [q[0] + sx, q[1] + sy]); }
      else { const a = this._snapP({ x: g0.x + dx, y: g0.y + dy }, { room: this.sel.i }); o.x = a.x; o.y = a.y; }
    } else if (k === 'wall') {
      const sx = this._snapV(dx), sy = this._snapV(dy);
      o[0] = g0[0] + sx; o[1] = g0[1] + sy; o[2] = g0[2] + sx; o[3] = g0[3] + sy;
    } else if (k === 'open') {
      const near = this._nearWall({ x: g0.x + dx, y: g0.y + dy }, 40);
      if (near) { const along = this._snapV(near.u * near.len); o.x = dzR(near.w[0] + near.ux * along); o.y = dzR(near.w[1] + near.uy * along); }
      else { o.x = this._snapV(g0.x + dx); o.y = this._snapV(g0.y + dy); }
    } else if (k === 'image') { o.x = dzR(g0.x + dx); o.y = dzR(g0.y + dy); }
    this._panelLive(); this._draw(); this._update3d();
  }

  _dragHandle(drag, p, e) {
    const o = this._selObj(), h = drag.h;
    if (h.h === 'rot') {
      let a = (Math.atan2(-(p.x - o.x), p.y - o.y) * 180) / Math.PI;
      if (!e.shiftKey) a = Math.round(a / 15) * 15;
      o.rot = (Math.round(a) + 360) % 360;
    } else if (h.h === 'head') {
      let a = (Math.atan2(p.x - o.x, -(p.y - o.y)) * 180) / Math.PI;
      if (!e.shiftKey) a = Math.round(a / 5) * 5;
      o.heading = (Math.round(a) + 360) % 360;
    } else if (h.h === 'size') {
      const l = this._loc(o, p), f = this._foot(o);
      const anchorY = TYPES[o.type].mount === 'wall' || TYPES[o.type].snap ? 0 : null;
      o.w = Math.max(10, this._snapV(Math.abs(l.x) * 2));
      if (o.type !== 'curtain') o.d = Math.max(10, this._snapV(anchorY === 0 ? Math.abs(l.y) : Math.abs(l.y) * 2));
      void f;
    } else if (h.h === 'corner') {
      const q = this._snapP(p, { room: this.sel.i });
      if (o.points) o.points[h.i] = [q.x, q.y];
      else {
        const pts = this._roomPts(o), opp = pts[(h.i + 2) % 4];
        o.x = Math.min(q.x, opp[0]); o.y = Math.min(q.y, opp[1]); o.w = Math.max(10, Math.abs(q.x - opp[0])); o.h = Math.max(10, Math.abs(q.y - opp[1]));
        // keep dragging the same visual corner after a flip
        const np = this._roomPts(o); let bi = 0, bd = Infinity; np.forEach((r0, i) => { const d0 = Math.hypot(r0[0] - q.x, r0[1] - q.y); if (d0 < bd) { bd = d0; bi = i; } }); h.i = bi;
      }
    } else if (h.h === 'end') {
      const fixed = h.i === 0 ? [o[2], o[3]] : [o[0], o[1]];
      let q = this._snapP(p, { wall: this.sel.i, end: h.i });
      if (!e.shiftKey && Math.abs(q.x - fixed[0]) < 12 / this.vw.z) q.x = fixed[0];
      if (!e.shiftKey && Math.abs(q.y - fixed[1]) < 12 / this.vw.z) q.y = fixed[1];
      if (h.i === 0) { o[0] = q.x; o[1] = q.y; } else { o[2] = q.x; o[3] = q.y; }
    } else if (h.h === 'ow') {
      o.w = Math.max(30, this._snapV(Math.hypot(p.x - o.x, p.y - o.y) * 2));
    } else if (h.h === 'img') {
      const ar = (o.h || 1) / (o.w || 1);
      o.w = Math.max(50, dzR(p.x - (o.x || 0))); o.h = dzR(o.w * ar);
    }
    this._panelLive(); this._draw(); this._update3d();
  }

  // walls: click-click polyline
  _wallPt(p, prev) {
    let q = this._snapP(p);
    if (prev && !this._noSnap) { if (Math.abs(q.x - prev.x) < 14 / this.vw.z) q.x = prev.x; if (Math.abs(q.y - prev.y) < 14 / this.vw.z) q.y = prev.y; }
    return q;
  }
  _wallClick(q, e) {
    if (!this._draft) { this._draft = { mode: 'wall', pts: [q], cur: q }; this._draw(); return; }
    const pts = this._draft.pts, last = pts[pts.length - 1];
    const q2 = this._wallPt(q, last);
    if (Math.hypot(q2.x - last.x, q2.y - last.y) < 3) { this._finishWall(); return; }
    this.L.walls.push([last.x, last.y, q2.x, q2.y]);
    pts.push(q2);
    if (pts.length > 2 && Math.hypot(q2.x - pts[0].x, q2.y - pts[0].y) < 3) { this._finishWall(); return; }
    this._changed(true);
    void e;
  }
  _finishWall() { this._draft = null; this._commit(); this._draw(); this._panel(); }

  _addOpening(p) {
    const near = this._nearWall(p, 40);
    if (!near) { this._toast('Click on a wall'); return; }
    const along = this._snapV(near.u * near.len);
    const o = { type: this.tool === 'window' ? 'window' : 'door', x: dzR(near.w[0] + near.ux * along), y: dzR(near.w[1] + near.uy * along), w: this.tool === 'window' ? 120 : 90 };
    this.L.openings.push(o);
    this.sel = { k: 'open', i: this.L.openings.length - 1 };
    this._changed(true);
  }

  _newId(base) { const ids = new Set(this.L.items.map((i) => i.id)); if (!ids.has(base)) return base; let n = 2; while (ids.has(base + '_' + n)) n++; return base + '_' + n; }

  _placeItem(p) {
    const t = this.placeType, m = TYPES[t];
    const it = { type: t, id: this._newId(t), x: this._snapV(p.x), y: this._snapV(p.y) };
    if (m.dev) it.name = m.label + (this.L.items.some((o) => o.type === t) ? ' ' + (this.L.items.filter((o) => o.type === t).length + 1) : '');
    const ws = this._wallSnap(it, p); if (ws) Object.assign(it, ws);
    else if (m.back) {   // sofa, bed, wardrobe …: back against the nearest wall, facing into the room
      const d = (m.size[1]) / 2, near = this._nearWall(p, d + 45);
      if (near) {
        const tk = +this.L.wall_thickness || 10; let nx = -near.uy, ny = near.ux;
        if ((p.x - near.qx) * nx + (p.y - near.qy) * ny < 0) { nx = -nx; ny = -ny; }
        it.rot = (Math.round((Math.atan2(-nx, ny) * 180) / Math.PI) + 360) % 360;
        const along = this._snapV(near.u * near.len);
        it.x = dzR(near.w[0] + near.ux * along + nx * (tk / 2 + d)); it.y = dzR(near.w[1] + near.uy * along + ny * (tk / 2 + d));
      }
    }
    if (t === 'camera') it.heading = 180;
    if (t === 'motion') { const lt = this.L.items.filter((o) => ['ceiling_light', 'wall_light', 'lamp'].includes(o.type)).sort((a, b) => Math.hypot(a.x - it.x, a.y - it.y) - Math.hypot(b.x - it.x, b.y - it.y))[0]; if (lt) it.link = lt.id; }
    this.L.items.push(it);
    this.sel = { k: 'item', i: this.L.items.length - 1 };
    this._setTool('select');
    this._changed(true);
  }

  // Scale from two clicked points. "set" scales the image; "check" measures a
  // second known length (a single wall's error spreads to every room) and
  // offers to correct the image — and anything already traced over it.
  _calibClick(p) {
    if (!this._calib) { this._calib = { a: p }; this._draw(); return; }
    const a = this._calib.a, d = Math.hypot(p.x - a.x, p.y - a.y), check = this._calibMode === 'check';
    this._calib.b = p; this._draw();
    const done = () => { this._calib = null; this._setTool('select'); };
    const q = check
      ? `<p><b>Real length of what you measured</b>\nIn centimetres. A doorway is usually 80–90 cm; a wall or room you know is better.\nOn the plan it measures ${Math.round(d)} cm now.</p><input type="number" min="1" value="">`
      : `<p><b>Real distance between the two points</b>\nIn centimetres (e.g. a 3.6 m wall = 360).</p><input type="number" min="1" value="${Math.round(d)}">`;
    this._askBox(q, [['Cancel'], [check ? 'Check' : 'Scale image', 'pri']]).then(async (r) => {
      const real = parseFloat(r.v);
      if (r.i !== 1 || !(real > 0) || d <= 1) { done(); return; }
      const k = real / d;
      if (!check) {
        this._rescale(k, a.x, a.y, false);
        this._calibRef = { k: 1 };
        this._toast('Image scaled — check it with a second length:\n“Check scale”, then click both sides of a doorway or another wall', 5500);
        done(); return;
      }
      const off = (k - 1) * 100;
      if (Math.abs(off) < 2) { this._toast('Scale checks out — within ' + Math.abs(off).toFixed(1) + ' %', 3500); done(); return; }
      const drawn = this.L.rooms.length + this.L.walls.length + this.L.openings.length + this.L.items.length;
      const r2 = await this._askBox(`<p><b>The scale is ${Math.abs(off).toFixed(1)} % ${off > 0 ? 'too small' : 'too big'}</b>\nMeasured ${Math.round(d)} cm, real ${Math.round(real)} cm.${drawn ? '\nThe rooms, walls and devices drawn over the image move with it.' : ''}\nIf the first length and this one disagree, averaging them is usually closest.</p>`,
        [['Keep as is'], ['Average both'], ['Use this length', 'pri']]);
      if (r2.i === 1) this._rescale((1 + k) / 2, a.x, a.y, true);
      if (r2.i === 2) this._rescale(k, a.x, a.y, true);
      if (r2.i) this._toast('Scale corrected by ' + (((r2.i === 1 ? (1 + k) / 2 : k) - 1) * 100).toFixed(1) + ' %');
      done();
    });
  }

  // Scale the image (and, with all = true, the plan traced over it) about a point.
  _rescale(f, ax, ay, all) {
    const L = this.L, im = L.image, P = (x, y) => [dzR(ax + (x - ax) * f), dzR(ay + (y - ay) * f)];
    if (im) { [im.x, im.y] = P(im.x || 0, im.y || 0); im.w = dzR(im.w * f); im.h = dzR(im.h * f); }
    if (all) {
      for (const r0 of L.rooms) {
        if (r0.points) r0.points = r0.points.map((q) => P(q[0], q[1]));
        else { [r0.x, r0.y] = P(r0.x, r0.y); r0.w = dzR(r0.w * f); r0.h = dzR(r0.h * f); }
      }
      L.walls = L.walls.map((w) => [...P(w[0], w[1]), ...P(w[2], w[3])]);
      for (const o of L.openings) { [o.x, o.y] = P(o.x, o.y); if (o.w) o.w = dzR(o.w * f); }
      for (const it of L.items) [it.x, it.y] = P(it.x, it.y);   // furniture keeps its real size
    }
    this._changed(true); this._fit();
  }

  // ───────── drawing
  _img(url) {
    if (!url) return null;
    if (this._imgs[url]) return this._imgs[url].complete ? this._imgs[url] : null;
    const im = new Image(); im.onload = () => this._draw(); im.src = url; this._imgs[url] = im; return null;
  }

  _draw() {
    if (!this._ctx || !this.vw || this._drawPending) return;
    this._drawPending = true;
    requestAnimationFrame(() => { this._drawPending = false; this._paint(); });
  }

  _paint() {
    const c = this._ctx, z = this.vw.z, W = this._W, H = this._H, L = this.L;
    c.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    c.fillStyle = '#0b1220'; c.fillRect(0, 0, W, H);
    // grid: 10 cm minor (when zoomed in), 1 m major
    const grid = (step, col, lw) => {
      if (step * z < 6) return;
      c.strokeStyle = col; c.lineWidth = lw; c.beginPath();
      const x0 = Math.floor(this.vw.ox / step) * step, y0 = Math.floor(this.vw.oy / step) * step;
      for (let x = x0; x < this.vw.ox + W / z; x += step) { const s0 = (x - this.vw.ox) * z; c.moveTo(s0, 0); c.lineTo(s0, H); }
      for (let y = y0; y < this.vw.oy + H / z; y += step) { const s0 = (y - this.vw.oy) * z; c.moveTo(0, s0); c.lineTo(W, s0); }
      c.stroke();
    };
    grid(10, 'rgba(255,255,255,0.03)', 1); grid(100, 'rgba(255,255,255,0.07)', 1);
    const S = (x, y) => this._S(x, y);
    // image
    const im = L.image;
    if (im && im.url) {
      const img = this._img(im.url);
      if (img) { c.globalAlpha = im.opacity != null ? +im.opacity : 0.6; const [ix, iy] = S(im.x || 0, im.y || 0); c.drawImage(img, ix, iy, im.w * z, im.h * z); c.globalAlpha = 1; }
      if (this.sel && this.sel.k === 'image') { const [ix, iy] = S(im.x || 0, im.y || 0); c.strokeStyle = '#4f8cff'; c.setLineDash([6, 4]); c.strokeRect(ix, iy, im.w * z, im.h * z); c.setLineDash([]); }
    }
    // rooms
    const fillOf = (r) => r.floor === 'grass' ? (r.color || '#4f8a3a') : r.floor === 'wood' ? (r.color || '#8a5a36') : (r.color || '#d5c9b3');
    L.rooms.forEach((r, i) => {
      const pts = this._roomPts(r);
      c.beginPath(); pts.forEach((q, j) => { const [sx, sy] = S(q[0], q[1]); if (j) c.lineTo(sx, sy); else c.moveTo(sx, sy); }); c.closePath();
      c.globalAlpha = im && im.url ? 0.35 : 0.5; c.fillStyle = fillOf(r); c.fill(); c.globalAlpha = 1;
      const isSel = this.sel && this.sel.k === 'room' && this.sel.i === i, isHov = this.hover === 'room' + i;
      c.strokeStyle = isSel ? '#6b93ff' : isHov ? 'rgba(160,190,255,0.7)' : 'rgba(255,255,255,0.18)'; c.lineWidth = isSel ? 2 : 1; c.stroke();
      // name + area
      const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
      const [sx, sy] = S(cx, cy);
      let area = 0; for (let j = 0; j < pts.length; j++) { const a = pts[j], b = pts[(j + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
      area = Math.abs(area) / 2 / (L.scale * L.scale);
      if (z > 0.12) {
        c.textAlign = 'center'; c.fillStyle = 'rgba(255,255,255,0.75)'; c.font = '600 ' + Math.max(10, Math.min(15, 13 * z * 1.6)) + 'px -apple-system, Segoe UI, sans-serif';
        c.fillText(r.name || '', sx, sy - 2); c.font = '500 10px -apple-system, Segoe UI, sans-serif'; c.fillStyle = 'rgba(255,255,255,0.45)'; c.fillText(area.toFixed(1) + ' m²', sx, sy + 12);
      }
    });
    // walls with openings
    const t = +L.wall_thickness || 10;
    L.walls.forEach((w, i) => {
      const len = Math.hypot(w[2] - w[0], w[3] - w[1]); if (len < 0.5) return;
      const ux = (w[2] - w[0]) / len, uy = (w[3] - w[1]) / len;
      const cuts = [];
      for (const o of L.openings) { const r = this._segDist(o, w); if (r.d <= t / 2 + 8 && r.u >= -0.01 && r.u <= 1.01) { const hw = (+o.w || 90) / 2, u = r.u * len; cuts.push([Math.max(0, u - hw), Math.min(len, u + hw), o]); } }
      cuts.sort((a, b) => a[0] - b[0]);
      const isSel = this.sel && this.sel.k === 'wall' && this.sel.i === i, isHov = this.hover === 'wall' + i;
      c.lineCap = 'butt'; c.strokeStyle = isSel ? '#8fb0ff' : isHov ? '#f4efe6' : '#d9d2c4'; c.lineWidth = Math.max(2.5, t * z);
      let cur = 0;
      const seg = (a, b) => { if (b - a < 0.1) return; const [x1, y1] = S(w[0] + ux * a, w[1] + uy * a), [x2, y2] = S(w[0] + ux * b, w[1] + uy * b); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
      for (const [a, b, o] of cuts) {
        if (a > cur) seg(cur, a);
        const [x1, y1] = S(w[0] + ux * a, w[1] + uy * a), [x2, y2] = S(w[0] + ux * b, w[1] + uy * b);
        const oi = L.openings.indexOf(o), oSel = this.sel && this.sel.k === 'open' && this.sel.i === oi;
        c.save(); c.lineWidth = Math.max(1.5, 2);
        if (o.type === 'window') { c.strokeStyle = oSel ? '#8fb0ff' : '#7fc4ff'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.lineWidth = Math.max(1, t * z * 0.9); c.globalAlpha = 0.25; c.stroke(); }
        else {
          c.strokeStyle = oSel ? '#8fb0ff' : 'rgba(255,220,160,0.75)'; c.setLineDash([4, 3]);
          const r0 = Math.hypot(x2 - x1, y2 - y1), ang = Math.atan2(y2 - y1, x2 - x1);
          c.beginPath(); c.moveTo(x1, y1); c.arc(x1, y1, r0, ang, ang + Math.PI / 2); c.closePath(); c.stroke(); c.setLineDash([]);
        }
        c.restore();
        cur = Math.max(cur, b);
      }
      if (cur < len) seg(cur, len);
      if (isSel && z > 0.2) { const [mx, my] = S((w[0] + w[2]) / 2, (w[1] + w[3]) / 2); this._tag(c, (len / L.scale).toFixed(2) + ' m', mx, my - 12); }
    });
    // items (furniture first, then devices)
    const order = L.items.map((it, i) => ({ it, i })).sort((a, b) => (TYPES[a.it.type].dev ? 1 : 0) - (TYPES[b.it.type].dev ? 1 : 0));
    for (const { it, i } of order) this._paintItem(c, it, i);
    // draft shapes
    if (this._draft && this._draft.mode === 'room') {
      const a = this._draft.a, b = this._draft.b, [x1, y1] = S(a.x, a.y), [x2, y2] = S(b.x, b.y);
      c.fillStyle = 'rgba(79,140,255,0.15)'; c.strokeStyle = '#6b93ff'; c.lineWidth = 1.5; c.fillRect(x1, y1, x2 - x1, y2 - y1); c.strokeRect(x1, y1, x2 - x1, y2 - y1);
      this._tag(c, (Math.abs(b.x - a.x) / L.scale).toFixed(2) + ' × ' + (Math.abs(b.y - a.y) / L.scale).toFixed(2) + ' m', (x1 + x2) / 2, Math.min(y1, y2) - 12);
    }
    if (this._draft && this._draft.mode === 'wall') {
      const pts = this._draft.pts.concat(this._draft.cur ? [this._draft.cur] : []);
      c.strokeStyle = '#6b93ff'; c.lineWidth = Math.max(2, t * z); c.globalAlpha = 0.7; c.beginPath();
      pts.forEach((q, j) => { const [sx, sy] = S(q.x, q.y); if (j) c.lineTo(sx, sy); else c.moveTo(sx, sy); }); c.stroke(); c.globalAlpha = 1;
      const l2 = pts[pts.length - 1], l1 = pts[pts.length - 2];
      if (l1 && l2) { const [mx, my] = S((l1.x + l2.x) / 2, (l1.y + l2.y) / 2); this._tag(c, (Math.hypot(l2.x - l1.x, l2.y - l1.y) / L.scale).toFixed(2) + ' m', mx, my - 12); }
    }
    if (this._calib) {
      c.strokeStyle = '#ffb347'; c.fillStyle = '#ffb347'; c.lineWidth = 2;
      const a = this._calib.a, b = this._calib.b || this._mouse; const [ax, ay] = S(a.x, a.y);
      c.beginPath(); c.arc(ax, ay, 4, 0, 7); c.fill();
      if (b) { const [bx, by] = S(b.x, b.y); c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); }
    }
    if ((this.tool === 'door' || this.tool === 'window') && this._mouse) {
      const near = this._nearWall(this._mouse, 40);
      if (near) { const along = this._snapV(near.u * near.len), hw = (this.tool === 'window' ? 120 : 90) / 2; const [x1, y1] = S(near.w[0] + near.ux * (along - hw), near.w[1] + near.uy * (along - hw)), [x2, y2] = S(near.w[0] + near.ux * (along + hw), near.w[1] + near.uy * (along + hw)); c.strokeStyle = '#6b93ff'; c.lineWidth = Math.max(3, t * z); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
    }
    if (this.tool === 'place' && this._mouse && this.placeType) {
      const ghost = { type: this.placeType, x: this._snapV(this._mouse.x), y: this._snapV(this._mouse.y), rot: 0 };
      const ws = this._wallSnap(ghost, this._mouse); if (ws) Object.assign(ghost, ws);
      c.globalAlpha = 0.55; this._paintItem(c, ghost, -1); c.globalAlpha = 1;
    }
    // handles
    for (const h of this._handles()) {
      const [sx, sy] = S(h.x, h.y);
      c.fillStyle = '#fff'; c.strokeStyle = '#2f6fe0'; c.lineWidth = 2;
      if (h.h === 'rot' || h.h === 'head') {
        const o = this._selObj(); const [ox, oy] = S(o.x, o.y);
        c.strokeStyle = 'rgba(107,147,255,0.6)'; c.lineWidth = 1; c.beginPath(); c.moveTo(ox, oy); c.lineTo(sx, sy); c.stroke();
        c.strokeStyle = '#2f6fe0'; c.lineWidth = 2; c.beginPath(); c.arc(sx, sy, 7, 0, 7); c.fill(); c.stroke();
        c.fillStyle = '#2f6fe0'; c.font = 'bold 10px sans-serif'; c.textAlign = 'center'; c.fillText(h.h === 'rot' ? '⟳' : '◎', sx, sy + 3.5);
      } else { c.beginPath(); c.rect(sx - 5, sy - 5, 10, 10); c.fill(); c.stroke(); }
    }
    // scale bar
    const m1 = L.scale * z; let len = 1; while (len * m1 < 60) len *= 2; while (len * m1 > 160 && len > 0.25) len /= 2;
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(W - 20 - len * m1, H - 24, len * m1, 3);
    c.font = '600 10px ui-monospace, monospace'; c.textAlign = 'right'; c.fillText(len + ' m', W - 20, H - 30);
  }

  _tag(c, txt, x, y) {
    c.font = '600 11px -apple-system, Segoe UI, sans-serif'; const w = c.measureText(txt).width + 10;
    c.fillStyle = 'rgba(16,28,48,0.92)'; c.fillRect(x - w / 2, y - 9, w, 18); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(txt, x, y + 4);
  }

  _paintItem(c, it, i) {
    const m = TYPES[it.type], z = this.vw.z, f = this._foot(it);
    const isSel = i >= 0 && this.sel && this.sel.k === 'item' && this.sel.i === i, isHov = i >= 0 && this.hover === 'item' + i;
    const [sx, sy] = this._S(it.x, it.y);
    c.save(); c.translate(sx, sy); c.rotate(((+it.rot || 0) * Math.PI) / 180);
    const col = m.dev ? (DZ_CAT_COLOR[m.cat] || '#9fb3cf') : '#9aa8bd';
    const fw = f[2] * z, fd = f[3] * z, fx = f[0] * z, fy = f[1] * z;
    if (m.round) { c.beginPath(); c.ellipse(fx, fy, fw / 2, fd / 2, 0, 0, 7); } else { c.beginPath(); c.rect(fx - fw / 2, fy - fd / 2, fw, fd); }
    if (m.dev) { c.fillStyle = col + '22'; c.fill(); c.strokeStyle = isSel ? '#8fb0ff' : col + (isHov ? 'cc' : '66'); c.lineWidth = isSel ? 2 : 1; c.setLineDash(it.type === 'fan' || it.type === 'ceiling_light' ? [3, 3] : []); c.stroke(); c.setLineDash([]); }
    else { c.fillStyle = it.color && DZ_COLORED.has(it.type) ? it.color + 'cc' : 'rgba(58,70,92,0.85)'; c.fill(); c.strokeStyle = isSel ? '#8fb0ff' : isHov ? '#c8d4ea' : 'rgba(160,176,204,0.55)'; c.lineWidth = isSel ? 2 : 1; c.stroke(); }
    // front marker
    if (m.dev ? !m.round || it.type === 'tank' : m.nf || ['bed', 'sofa', 'chair', 'toilet', 'fridge', 'kitchen', 'counter', 'wardrobe', 'stairs', 'desk', 'tv_unit'].includes(it.type)) {
      if (!m.round && fd > 6) { c.strokeStyle = isSel ? '#8fb0ff' : 'rgba(255,255,255,0.45)'; c.lineWidth = 1.5; const ey = fy + fd / 2 - 2; c.beginPath(); c.moveTo(fx - Math.min(8, fw / 4), ey - 3); c.lineTo(fx, ey); c.lineTo(fx + Math.min(8, fw / 4), ey - 3); c.stroke(); }
    }
    c.restore();
    // icon + name (upright)
    if (m.dev) {
      c.beginPath(); c.arc(sx, sy, 9.5, 0, 7); c.fillStyle = '#0b1220'; c.fill(); c.strokeStyle = isSel ? '#8fb0ff' : col; c.lineWidth = isSel ? 2.5 : 1.6; c.stroke();
      c.font = '11px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText(m.icon, sx, sy + 0.5); c.textBaseline = 'alphabetic';
      if (it.type === 'camera') {
        const a = ((+it.heading || 0) * Math.PI) / 180, r = 34; c.save(); c.translate(sx, sy); c.rotate(a);
        c.fillStyle = 'rgba(63,224,197,0.16)'; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r * Math.max(1, z * 2), -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); c.closePath(); c.fill(); c.restore();
      }
      if (this._names && z > 0.25 && i >= 0) {
        c.font = '600 10px -apple-system, Segoe UI, sans-serif'; c.textAlign = 'center';
        const linked = !!(it.entity || it.status || it.plug);
        c.fillStyle = linked ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.45)'; c.fillText(it.name || m.label, sx, sy + 21);
      }
    } else if (z > 0.18 && Math.min(fw, fd) > 18) {
      c.font = Math.max(10, Math.min(20, Math.min(fw, fd) * 0.45)) + 'px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const cpt = this._wld(it, f[0], f[1]); const [cx, cy] = this._S(cpt.x, cpt.y); c.globalAlpha = 0.85; c.fillText(m.icon, cx, cy); c.globalAlpha = 1; c.textBaseline = 'alphabetic';
    }
  }

  // ───────── side panel
  _entLists() { this._allIds = Object.keys((this._hass && this._hass.states) || {}).sort(); this._dls = {}; return ''; }
  // <datalist> of matching entity ids for an entity field (added to the panel)
  _dl(doms) {
    if (!this._allIds || !this._allIds.length) return '';
    const key = 'dl-' + (doms ? doms.join('-') : 'all');
    if (!this._dls[key]) {
      const st = this._hass.states, ids = doms ? this._allIds.filter((e) => doms.includes(e.split('.')[0])) : this._allIds;
      this._dls[key] = `<datalist id="${key}">${ids.map((e) => `<option value="${dzEsc(e)}">${dzEsc((st[e].attributes || {}).friendly_name || '')}</option>`).join('')}</datalist>`;
    }
    return key;
  }
  _st(id) { const s = id && this._hass && this._hass.states[id]; return s ? s.state : ''; }

  _panel() {
    if (!this._pnl) return;
    const L = this.L, s = this.sel, o = this._selObj();
    const fld = (k, label, val, type, extra) => `<label class="f"><span>${label}</span><input data-k="${k}" type="${type || 'text'}" value="${dzEsc(val == null ? '' : val)}" ${extra || ''}></label>`;
    const sel = (k, label, val, opts) => `<label class="f"><span>${label}</span><select data-k="${k}">${opts.map(([v, l]) => `<option value="${dzEsc(v)}" ${String(v) === String(val == null ? '' : val) ? 'selected' : ''}>${dzEsc(l)}</option>`).join('')}</select></label>`;
    const chk = (k, label, val) => `<label class="f"><span>${label}</span><input data-k="${k}" type="checkbox" ${val ? 'checked' : ''}></label>`;
    let h = this._entLists();
    if (!o) {
      const nDev = L.items.filter((it) => TYPES[it.type].dev).length, nLinked = L.items.filter((it) => TYPES[it.type].dev && (it.entity || it.status)).length;
      const im = L.image || {};
      h += `<h4>Plan</h4>
        ${fld('name', 'Name', L.name)}
        <div class="row2">${fld('wall_height', 'Wall', L.wall_height, 'number', 'step="0.05" min="0.3" max="3" title="Cut-away wall height (m)"')}${fld('wall_thickness', 'Thick', L.wall_thickness, 'number', 'step="1" min="2" max="60" title="Wall thickness (cm)"')}</div>
        ${fld('grid', 'Snap grid (cm)', L.grid || 5, 'number', 'min="1" max="100"')}
        <p>${L.rooms.length} rooms · ${L.walls.length} walls · ${L.openings.length} doors/windows · ${nDev} devices (${nLinked} linked) · ${L.items.length - nDev} furniture</p>
        <div class="btns"><button data-pa="wallsFromRooms">Walls around rooms</button><button data-pa="tpl">Templates…</button></div>
        <h4>Floor-plan image</h4>
        <p>Upload a plan or photo to trace over. Scale it with two points of known distance, then draw rooms and walls on top.</p>
        <div class="btns"><button data-pa="upload">${im.url ? 'Replace image' : 'Upload image'}</button>${im.url ? '<button data-pa="calib">Set scale</button><button data-pa="check">Check scale</button><button data-pa="selimg">Move / size</button><button data-pa="delimg" class="warn">Remove</button>' : ''}</div>
        ${im.url ? `<label class="f"><span>Opacity</span><input data-k="img.opacity" type="range" min="0.1" max="1" step="0.05" value="${im.opacity != null ? im.opacity : 0.6}"></label>
          ${chk('img.locked', 'Lock image', im.locked)}${chk('img.show3d', 'Show on 3D floor', im.show3d)}
          <div class="row2">${fld('img.w', 'W', im.w, 'number')}${fld('img.h', 'H', im.h, 'number')}</div>
          <h4>Detect walls &amp; rooms</h4>
          <p>Finds the thick dark lines (walls) and the areas they enclose (rooms). Set the scale first. Works best on clean plans with solid walls.</p>
          <label class="f"><span>Darkness</span><input class="det-thr" type="range" min="25" max="200" step="5" value="${this._det && this._det.thr != null ? this._det.thr : 80}"><span class="st det-thv">${this._det && this._det.thr != null ? this._det.thr : 'auto'}</span></label>
          <div class="row2"><label class="f"><span title="Thinnest wall to keep (cm)">≥</span><input class="det-min" type="number" min="2" max="60" value="${(this._det && this._det.minThick) || 6}"></label><label class="f"><span>⌂</span><select class="det-rooms"><option value="1">+ rooms</option><option value="0" ${this._det && this._det.rooms === false ? 'selected' : ''}>walls only</option></select></label></div>
          <div class="btns"><button data-pa="detect" class="pri">Detect</button><button data-pa="detauto">Auto darkness</button></div>` : fld('img.url', 'or URL', '', 'text', 'placeholder="/local/plan.png"')}
        <h4>Share / back up</h4>
        <div class="btns"><button data-pa="export">Download JSON</button><button data-pa="copy">Copy JSON</button><button data-pa="import">Import…</button></div>
        <label class="f"><span>Leave out entities</span><input type="checkbox" class="noent" ${this._noEnt ? 'checked' : ''}></label>
        <h4>Tips</h4>
        <p>Select something to edit it · Del deletes · R rotates · Ctrl+D duplicates · Alt while dragging = no snapping · Shift = free angle.</p>`;
    } else if (s.k === 'item') {
      const m = TYPES[o.type];
      h += `<div class="big"><span>${m.icon}</span>${dzEsc(m.label)}</div>`;
      if (m.dev) h += fld('name', 'Name', o.name);
      h += fld('id', 'ID', o.id, 'text', 'title="Used for show/hide and links between devices"');
      h += `<div class="row2">${fld('x', 'X', o.x, 'number')}${fld('y', 'Y', o.y, 'number')}</div>`;
      if (o.type === 'camera') h += fld('heading', 'Facing (°)', o.heading == null ? 180 : o.heading, 'number', 'min="0" max="359" title="0 = up the plan, 90 = right, 180 = down, 270 = left"');
      else if (!(m.round && m.dev)) h += `<label class="f"><span>Rotation (°)</span><input data-k="rot" type="number" step="15" value="${+o.rot || 0}"><button data-pa="rotl" title="-90°">⟲</button><button data-pa="rotr" title="+90°">⟳</button></label>`;
      if (m.scale) h += `<div class="row2">${fld('w', 'W', o.w || m.size[0], 'number', 'min="10"')}${o.type === 'curtain' ? '' : fld('d', 'D', o.d || m.size[1], 'number', 'min="10"')}</div>`;
      if (m.mount || ['alexa', 'box', 'plant'].includes(o.type)) h += fld('elev', m.mount === 'wall' ? 'Height on wall (m)' : 'Stands at (m)', o.elev != null ? o.elev : (m.elev != null ? m.elev : 0), 'number', 'step="0.05" min="0" max="3"');
      if (m.dev) {
        h += `<h4>Entities</h4><div class="ent">`;
        const ent = (k, label, doms) => { const dl = this._dl(doms); return `<label class="f"><span>${dzEsc(label)}</span><input data-k="${k}" value="${dzEsc(o[k] || '')}" ${dl ? `list="${dl}"` : ''} placeholder="${doms ? doms[0] + '.…' : 'any entity'}"><span class="st" data-st="${k}">${dzEsc(this._st(o[k]))}</span></label>`; };
        h += ent('entity', m.ent || 'Entity', m.dom);
        for (const [sub, dom, label] of m.subs || []) h += ent(sub, label, [dom]);
        h += `</div>`;
        h += `<h4>Options</h4>`;
        if (DZ_SWITCHY.has(o.type)) h += chk('master', 'Lock when Master is off', o.master);
        if ((m.opts || []).includes('outdoor')) h += chk('outdoor', 'Outdoor lantern', o.outdoor);
        if (o.type === 'motion') h += sel('link', 'Switches light', o.link || '', [['', '— none —']].concat(L.items.filter((it) => ['ceiling_light', 'wall_light', 'lamp'].includes(it.type)).map((it) => [it.id, it.name || it.id])));
        if (o.type === 'curtain') { h += fld('gap', 'Gap in middle (cm)', o.gap || 0, 'number', 'min="0" title="Leave room for a TV between the strands"'); h += sel('mode', 'Effect', o.mode || '', [['', 'Card default'], ['running', 'Running'], ['twinkle', 'Twinkle'], ['steady', 'Steady']]); }
        if (o.type === 'motor') h += sel('tank', 'Pipe goes to', o.tank || '', [['', 'First tank']].concat(L.items.filter((it) => it.type === 'tank').map((it) => [it.id, it.name || it.id])));
      }
      if (DZ_COLORED.has(o.type)) h += `<label class="f"><span>Colour</span><input data-k="color" type="color" value="${dzEsc(o.color || (o.type === 'rug' ? '#3d4a63' : o.type === 'box' ? '#7a8494' : '#6b4a2e'))}"></label>`;
      if (o.type === 'box') h += fld('height', 'Height (m)', o.height || 0.6, 'number', 'step="0.05" min="0.05" max="3"');
      h += `<div class="btns" style="margin-top:12px"><button data-pa="dup">Duplicate</button><button data-pa="del" class="warn">Delete</button></div>`;
    } else if (s.k === 'room') {
      h += `<div class="big">▭ Room</div>${fld('name', 'Name', o.name)}
        ${sel('floor', 'Floor', o.floor || 'tile', DZ_FLOORS)}
        <label class="f"><span>Colour</span><input data-k="color" type="color" value="${dzEsc(o.color || '#d5c9b3')}"></label>
        ${(o.floor || 'tile') === 'tile' ? fld('tile', 'Tile size (cm)', o.tile || 60, 'number', 'min="10" max="200"') : ''}`;
      if (!o.points) h += `<div class="row2">${fld('x', 'X', o.x, 'number')}${fld('y', 'Y', o.y, 'number')}${fld('w', 'W', o.w, 'number')}${fld('h', 'H', o.h, 'number')}</div>`;
      h += `<div class="btns" style="margin-top:12px"><button data-pa="roomWalls">Add walls around it</button><button data-pa="dup">Duplicate</button><button data-pa="del" class="warn">Delete</button></div>`;
    } else if (s.k === 'wall') {
      h += `<div class="big">╱ Wall · ${(Math.hypot(o[2] - o[0], o[3] - o[1]) / L.scale).toFixed(2)} m</div>
        <div class="row2">${fld('w0', 'X1', o[0], 'number')}${fld('w1', 'Y1', o[1], 'number')}${fld('w2', 'X2', o[2], 'number')}${fld('w3', 'Y2', o[3], 'number')}</div>
        <div class="btns" style="margin-top:12px"><button data-pa="split">Split in two</button><button data-pa="door">Add door here</button><button data-pa="del" class="warn">Delete</button></div>`;
    } else if (s.k === 'open') {
      h += `<div class="big">${o.type === 'window' ? '🪟 Window' : '🚪 Door'}</div>${sel('type', 'Type', o.type || 'door', [['door', 'Door (opening)'], ['window', 'Window']])}${fld('w', 'Width (cm)', o.w || 90, 'number', 'min="20"')}
        <div class="btns" style="margin-top:12px"><button data-pa="del" class="warn">Delete</button></div>`;
    } else if (s.k === 'image') {
      h += `<div class="big">🖼 Floor-plan image</div><p>Drag to move · drag the corner handle to resize.</p>
        <div class="row2">${fld('img.x', 'X', o.x || 0, 'number')}${fld('img.y', 'Y', o.y || 0, 'number')}${fld('img.w', 'W', o.w, 'number')}${fld('img.h', 'H', o.h, 'number')}</div>
        <div class="btns"><button data-pa="calib">Set scale</button><button data-pa="check">Check scale</button><button data-pa="lockimg">Lock</button></div>`;
    }
    this._pnl.innerHTML = h + Object.values(this._dls || {}).join('');
    const ne = this._pnl.querySelector('.noent'); if (ne) ne.addEventListener('change', () => { this._noEnt = ne.checked; });
    const dt = this._pnl.querySelector('.det-thr');
    if (dt) {
      this._det = this._det || {};
      dt.addEventListener('input', () => { this._det.thr = +dt.value; this._pnl.querySelector('.det-thv').textContent = dt.value; });
      this._pnl.querySelector('.det-min').addEventListener('change', (e) => { this._det.minThick = +e.target.value || 6; });
      this._pnl.querySelector('.det-rooms').addEventListener('change', (e) => { this._det.rooms = e.target.value === '1'; });
    }
    this._root.querySelector('[data-act=undo]').disabled = !this._undo.length && JSON.stringify(this.L) === this._committed;
    this._root.querySelector('[data-act=redo]').disabled = !this._redo.length;
  }

  // refresh the numbers in the panel while dragging (without rebuilding it)
  _panelLive() {
    const o = this._selObj(); if (!o || !this.sel) return;
    this._pnl.querySelectorAll('input[data-k]').forEach((inp) => {
      if (this._sr.activeElement === inp) return;
      const k = inp.dataset.k; let v;
      if (this.sel.k === 'wall' && /^w[0-3]$/.test(k)) v = o[+k[1]];
      else if (k.startsWith('img.')) v = (this.L.image || {})[k.slice(4)];
      else if (['x', 'y', 'w', 'd', 'h', 'rot', 'heading'].includes(k)) v = o[k];
      else return;
      if (v != null && inp.type === 'number') inp.value = dzR(+v, 1);
    });
  }

  _onField(e, commit) {
    const inp = e.target; if (!inp.dataset || !inp.dataset.k) return;
    const k = inp.dataset.k, L = this.L;
    let v = inp.type === 'checkbox' ? inp.checked : inp.value;
    if (inp.type === 'number' || inp.type === 'range') { if (v === '') return; v = parseFloat(v); if (isNaN(v)) return; }
    const o = this._selObj();
    if (k.startsWith('img.')) {
      const key = k.slice(4);
      if (key === 'url') { if (commit && v) this._setImage(String(v).trim()); return; }
      L.image = L.image || {};
      if (key === 'w' && L.image.w && L.image.h && e.type === 'change') L.image.h = dzR(v * L.image.h / L.image.w);
      else if (key === 'h' && L.image.w && L.image.h && e.type === 'change') L.image.w = dzR(v * L.image.w / L.image.h);
      L.image[key] = v;
    } else if (!o) {
      if (['wall_height', 'wall_thickness', 'grid'].includes(k)) L[k] = v; else L[k] = v;
    } else if (this.sel.k === 'wall') { const i = +k.slice(1); o[i] = v; }
    else if (this.sel.k === 'item' && k === 'id') {
      if (!commit) return;
      const nid = String(v).trim().replace(/[^a-zA-Z0-9_]/g, '_');
      if (!nid || L.items.some((it) => it !== o && it.id === nid)) { this._toast('That ID is taken'); inp.value = o.id; return; }
      const old = o.id; o.id = nid;
      for (const it of L.items) { if (it.link === old) it.link = nid; if (it.tank === old) it.tank = nid; if (Array.isArray(it.feeds)) it.feeds = it.feeds.map((f) => (f === old ? nid : f)); }
    } else {
      if (v === '' || v === false) delete o[k]; else o[k] = typeof v === 'string' ? v.trim() : v;
      if (this.sel.k === 'room' && k === 'floor' && commit) { this._changed(true); return; }
      const stEl = this._pnl.querySelector(`[data-st="${k}"]`); if (stEl) stEl.textContent = this._st(o[k]);
    }
    if (commit) this._commit();
    this._draw(); this._update3d();
  }

  async _panelAct(a) {
    const L = this.L, o = this._selObj();
    if (a === 'del' && o) {
      if (this.sel.k === 'item') L.items.splice(this.sel.i, 1);
      else if (this.sel.k === 'room') L.rooms.splice(this.sel.i, 1);
      else if (this.sel.k === 'wall') L.walls.splice(this.sel.i, 1);
      else if (this.sel.k === 'open') L.openings.splice(this.sel.i, 1);
      this.sel = null; this._changed(true); return;
    }
    if (a === 'dup' && o) {
      const c = deep(o);
      if (this.sel.k === 'item') { c.id = this._newId(o.id.replace(/_\d+$/, '')); c.x += 30; c.y += 30; if (c.name) c.name += ' copy'; L.items.push(c); this.sel = { k: 'item', i: L.items.length - 1 }; }
      else if (this.sel.k === 'room') { if (c.points) c.points = c.points.map((q) => [q[0] + 30, q[1] + 30]); else { c.x += 30; c.y += 30; } c.name = (c.name || 'Room') + ' copy'; L.rooms.push(c); this.sel = { k: 'room', i: L.rooms.length - 1 }; }
      this._changed(true); return;
    }
    if (a === 'rotl' || a === 'rotr') { o.rot = (((+o.rot || 0) + (a === 'rotr' ? 90 : -90)) % 360 + 360) % 360; this._changed(true); return; }
    if (a === 'split' && o) { const mx = dzR((o[0] + o[2]) / 2), my = dzR((o[1] + o[3]) / 2); L.walls.splice(this.sel.i, 1, [o[0], o[1], mx, my], [mx, my, o[2], o[3]]); this._changed(true); return; }
    if (a === 'door' && o) { L.openings.push({ type: 'door', x: dzR((o[0] + o[2]) / 2), y: dzR((o[1] + o[3]) / 2), w: 90 }); this.sel = { k: 'open', i: L.openings.length - 1 }; this._changed(true); return; }
    if (a === 'roomWalls' && o) { this._addWalls(wallsFromRooms([o])); return; }
    if (a === 'wallsFromRooms') {
      if (!L.rooms.length) { this._toast('Draw some rooms first'); return; }
      let mode = 1;
      if (L.walls.length) { const r = await this._askBox(`<p><b>Walls around rooms</b>\nThere are already ${L.walls.length} walls.</p>`, [['Cancel'], ['Add missing'], ['Replace all', 'pri']]); if (!r.i) return; mode = r.i; }
      if (mode === 2) { L.walls = wallsFromRooms(L.rooms); this._changed(true); this._toast(L.walls.length + ' walls — now add doors and windows'); }
      else this._addWalls(wallsFromRooms(L.rooms));
      return;
    }
    if (a === 'tpl') {
      const r = await this._askBox('<p><b>Start from a template</b>\nThis replaces the current plan (Undo brings it back).</p>', [['Cancel'], ['Blank room'], ['Sample home'], ['Empty (trace an image)', 'pri']]);
      if (!r.i) return;
      const keepImg = L.image;
      const nm = L.name && L.name !== SAMPLE_LAYOUT.name ? L.name : 'My home';
      this.L = this._clean(deep(r.i === 1 ? Object.assign({}, BLANK_LAYOUT, { name: nm }) : r.i === 2 ? SAMPLE_LAYOUT : { name: nm, rooms: [], walls: [], openings: [], items: [] }));
      if (keepImg && r.i === 3) this.L.image = keepImg;
      this.sel = null; this._changed(true); this._fit();
      if (r.i === 3 && !keepImg) this._sr.querySelector('.fimg').click();
      return;
    }
    if (a === 'upload') { this._sr.querySelector('.fimg').click(); return; }
    if (a === 'calib' || a === 'check') { if (!L.image || !L.image.url) return; this._setTool(a); return; }
    if (a === 'detauto') { this._det = Object.assign(this._det || {}, { thr: null }); this._panel(); return; }
    if (a === 'detect') { this._detect(); return; }
    if (a === 'selimg') { if (L.image) { L.image.locked = false; this.sel = { k: 'image' }; this._panel(); this._draw(); } return; }
    if (a === 'lockimg') { if (L.image) { L.image.locked = true; this.sel = null; this._changed(true); } return; }
    if (a === 'delimg') { delete L.image; this.sel = null; this._changed(true); return; }
    if (a === 'export') {
      const txt = JSON.stringify(this._export(this._noEnt), null, 1);
      const url = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
      const el = document.createElement('a'); el.href = url; el.download = (L.name || 'floorplan').replace(/[^\w-]+/g, '_').toLowerCase() + '.json';
      this._sr.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      return;
    }
    if (a === 'copy') {
      const txt = JSON.stringify(this._export(this._noEnt));
      try { await navigator.clipboard.writeText(txt); this._toast('Copied — paste it anywhere, or into the card YAML as layout: …'); }
      catch (err) { this._askBox('<p><b>Copy this</b></p><textarea readonly>' + dzEsc(txt) + '</textarea>', [['Close']]); }
      return;
    }
    if (a === 'import') {
      const r = await this._askBox('<p><b>Import a floor plan</b>\nPaste JSON (from Download / Copy JSON), or open a .json file.</p><textarea placeholder="{ &quot;rooms&quot;: … }"></textarea>', [['Cancel'], ['Open file…'], ['Import', 'pri']]);
      if (r.i === 1) this._sr.querySelector('.fjson').click();
      if (r.i === 2 && r.v) this._importText(r.v);
    }
  }

  async _detect() {
    const L = this.L, im = L.image, img = im && this._img(im.url);
    if (!img) { this._toast('The image is still loading'); return; }
    const d = this._det || {};
    let res;
    try { res = detectPlan(img, im, { threshold: d.thr, minThick: d.minThick || 6, rooms: d.rooms !== false }); }
    catch (e) { this._toast('Can’t read this image’s pixels (it comes from another site) — upload it instead', 4000); return; }
    this._det = Object.assign(d, { auto: res.auto });
    if (!res.walls.length) { this._toast('No walls found — move Darkness up, or lower the thinnest wall', 4000); return; }
    const r = await this._askBox(`<p><b>Found ${res.walls.length} walls${d.rooms !== false ? ' and ' + res.rooms.length + ' rooms' : ''}</b>\nDarkness ${res.threshold}${d.thr == null ? ' (auto)' : ''}. Replace the current ${L.walls.length} walls${d.rooms !== false ? ' and ' + L.rooms.length + ' rooms' : ''}? Undo brings them back.</p>`, [['Cancel'], ['Replace', 'pri']]);
    if (r.i !== 1) return;
    const th = res.walls.map((w) => w[4]).sort((a0, b0) => a0 - b0);
    L.walls = res.walls.map((w) => w.slice(0, 4));
    L.wall_thickness = Math.max(4, Math.min(40, Math.round(th[Math.floor(th.length / 2)] || 10)));
    if (d.rooms !== false) L.rooms = res.rooms;
    L.image.opacity = Math.min(+L.image.opacity || 0.6, 0.45);
    this.sel = null; this._changed(true);
    this._toast('Done — rename the rooms, fix any walls, then add devices', 4000);
  }

  _addWalls(ws) {
    const key = (w) => w.map((n) => Math.round(n)).join(',');
    const have = new Set(this.L.walls.flatMap((w) => [key(w), key([w[2], w[3], w[0], w[1]])]));
    let n = 0;
    for (const w of ws) if (!have.has(key(w))) { this.L.walls.push(w); n++; }
    this._changed(true); this._toast(n ? n + ' walls added' : 'Those walls are already there');
  }

  _importText(t) {
    let j = null;
    try { j = JSON.parse(t); } catch (e) { /* not JSON */ }
    if (j && j.layout) j = j.layout;
    if (!j || typeof j !== 'object' || !(j.rooms || j.walls || j.items)) { this._toast('That is not a floor-plan JSON (needs rooms / walls / items)', 3500); return; }
    this.L = this._clean(j); this.sel = null; this._changed(true); this._fit();
    this._toast('Imported ' + (this.L.name || 'floor plan'));
  }

  _setImage(url) {
    const img = new Image();
    img.onload = () => {
      const b = this.L.rooms.length || this.L.walls.length ? this._bounds() : null;
      const w = b ? Math.max(200, b.x1 - b.x0) : 1000;
      this.L.image = Object.assign({}, this.L.image || {}, { url, x: b ? b.x0 : 0, y: b ? b.y0 : 0, w: dzR(w), h: dzR((w * img.naturalHeight) / img.naturalWidth), opacity: 0.6, locked: false });
      this._imgs[url] = img;
      this.sel = null; this._changed(true); this._fit();
      this._toast('Image added — use “Set scale” and click both ends of a wall you know the length of', 5000);
    };
    img.onerror = () => this._toast('Could not load that image');
    img.src = url;
  }

  async _uploadImage(file) {
    this._toast('Uploading…');
    let url = null;
    const h = this._hass;
    if (h) {
      try {
        const fd = new FormData(); fd.append('file', file);
        const init = { method: 'POST', body: fd };
        const r = h.fetchWithAuth ? await h.fetchWithAuth('/api/image/upload', init)
          : await fetch('/api/image/upload', Object.assign(init, { headers: { authorization: 'Bearer ' + h.auth.data.access_token } }));
        if (r.ok) { const j = await r.json(); if (j && j.id) url = '/api/image/serve/' + j.id + '/original'; }
      } catch (e) { /* fall back to an embedded image */ }
    }
    if (!url) url = await this._dataUrl(file, 1600);
    this._setImage(url);
  }

  _dataUrl(file, max) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => {
        const img = new Image();
        img.onload = () => {
          const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          res(c.toDataURL('image/jpeg', 0.8));
        };
        img.onerror = rej; img.src = r.result;
      };
      r.onerror = rej; r.readAsDataURL(file);
    });
  }

  // The plan as saved: rounded numbers, no empty fields; optionally no entities.
  _export(noEnt) {
    const L = deep(this.L);
    const rn = (v) => (typeof v === 'number' ? dzR(v, 1) : v);
    L.walls = L.walls.map((w) => w.map(rn));
    for (const r of L.rooms) for (const k of ['x', 'y', 'w', 'h']) if (r[k] != null) r[k] = rn(r[k]);
    for (const o of L.openings) for (const k of ['x', 'y', 'w']) o[k] = rn(o[k]);
    L.items = L.items.map((it) => {
      const m = TYPES[it.type], c = {};
      for (const [k, v] of Object.entries(it)) {
        if (v === '' || v == null || v === false) continue;
        if (k === 'rot' && !+v) continue;
        if (k === 'name' && v === m.label) continue;
        if (noEnt && (k === 'entity' || (m.subs || []).some((s0) => s0[0] === k))) continue;
        c[k] = rn(v);
      }
      return c;
    });
    if (L.image && !L.image.url) delete L.image;
    if (noEnt && L.image && /^\/api\/image\//.test(L.image.url)) delete L.image;
    return L;
  }

  // ───────── live 3D preview (the real card)
  _mockHass() { return this._hass || { states: {}, callService: () => Promise.resolve(), connection: null }; }
  _update3d(now) {
    if (!this._show3d) return;
    clearTimeout(this._u3T);
    const go = () => {
      const cfg = Object.assign({}, this._opts.config || {}, { type: 'custom:' + TAG, layout: this._export(false), height: 'fill', remember_view: 'off', match_height: null, title: (this.L.name || 'Home') + ' · preview' });
      delete cfg.view_key;
      if (!this._card) {
        this._card = document.createElement(TAG);
        this._card.setConfig(cfg);
        this._p3d.querySelector('.host').appendChild(this._card);
        this._card.hass = this._mockHass();
      } else this._card.setConfig(cfg);
    };
    if (now) go(); else this._u3T = setTimeout(go, 500);
  }
}

// ───────────────────────────────────────────── visual editor
const TYPE_MDI = {
  ceiling_light: 'mdi:ceiling-light', wall_light: 'mdi:wall-sconce', lamp: 'mdi:floor-lamp', curtain: 'mdi:string-lights', fan: 'mdi:ceiling-fan',
  ac: 'mdi:air-conditioner', temp: 'mdi:thermometer', motion: 'mdi:motion-sensor', contact: 'mdi:door-sensor', sensor: 'mdi:gauge', tank: 'mdi:water',
  camera: 'mdi:cctv', tv: 'mdi:television', firestick: 'mdi:cast', speakers: 'mdi:speaker', alexa: 'mdi:speaker-message', plug: 'mdi:power-socket',
  ups: 'mdi:battery-charging-high', nas: 'mdi:nas', pc: 'mdi:desktop-tower', display: 'mdi:monitor', motor: 'mdi:pump', ather: 'mdi:moped-electric',
};
const EDITOR_LABELS = {
  title: 'Title', background: 'Background', labels: 'Labels at start', night_mode: 'Day / night',
  day_brightness: 'Daytime brightness', camera_cone_opacity: 'Camera view cone opacity', show_lights_mode: 'Curtain lights effect',
  shadows: 'Shadows (heavier on the GPU)', pixel_ratio: 'Render resolution cap',
  fill: 'Fill the space the dashboard gives it', height: 'Height (px)', match_height: 'Line up with the bottom of',
  mobile_aspect: 'Phones: max height ÷ width', fit: 'Framing', margin: 'Margin around the plan (px)', max_crop: 'Cover: max crop',
  zoom: 'Zoom', remember_view: 'Remember zoom / rotation', view_key: 'View key (two cards with the same title)',
  ptz_step: 'Camera: degrees per move press', three_url: 'three.js URL', switch_script: 'Switch script prefix',
  master: 'Master power switch (locks marked plugs)', sun: 'Sun (for day / night)',
};
const EDITOR_HELP = {
  match_height: 'Tag of a card in the next column, e.g. hui-picture-glance-card. Leave empty to use the height.',
  remember_view: 'browser = per screen · user = your HA login on every device',
  three_url: 'auto = three.module.min.js next to this card, else the jsDelivr CDN',
  switch_script: 'Optional: e.g. script.plug_ → tapping switch.x runs script.plug_x with variables { to: on/off }',
};

class GsdFloorplan3dEditor extends HTMLElement {
  setConfig(config) { this._config = Object.assign({}, config); this._render(); }
  set hass(h) { this._hass = h; if (this._form) this._form.hass = h; if (this._dz) this._dz.hass = h; }

  connectedCallback() {
    // make sure HA's form components are loaded (they are lazy-loaded)
    if (!customElements.get('ha-form') && window.loadCardHelpers) {
      window.loadCardHelpers().then((h) => h.createCardElement({ type: 'entities', entities: [] }))
        .then((c) => c.constructor.getConfigElement && c.constructor.getConfigElement()).catch(() => {});
    }
    customElements.whenDefined('ha-form').then(() => this._render());
    this._render();
  }

  _layout() { return normLayout(this._config.layout); }

  _schema(L) {
    const pick = (opts, custom) => ({ select: { mode: 'dropdown', custom_value: !!custom, options: opts.map((o) => (Array.isArray(o) ? { value: o[0], label: o[1] } : { value: o, label: o })) } });
    const num = (min, max, step, mode, unit) => ({ number: { min, max, step, mode: mode || 'box', unit_of_measurement: unit } });
    const devs = L.items.filter((it) => TYPES[it.type].dev);
    const devSchema = devs.map((it) => {
      const m = TYPES[it.type];
      const sel = (dom) => ({ entity: dom ? { domain: dom } : {} });
      return {
        type: 'expandable', name: it.id, title: (it.name || m.label) + (it.entity ? '' : '  ·  not linked'), icon: TYPE_MDI[it.type] || 'mdi:devices',
        schema: [{ name: 'entity', _label: m.ent || 'Entity', selector: sel(m.dom) }].concat((m.subs || []).map(([k, dom, label]) => ({ name: k, _label: label, selector: sel([dom]) }))),
      };
    });
    return [
      { name: 'title', selector: { text: {} } },
      { type: 'grid', name: '', schema: [
        { name: 'background', selector: pick([['navy', 'Navy'], ['midnight', 'Midnight'], ['graphite', 'Graphite'], ['slate', 'Slate'], ['auto', 'Theme card colour'], ['transparent', 'Transparent']], true) },
        { name: 'labels', selector: pick([['all', 'All'], ['active', 'Only active'], ['none', 'None']]) },
      ] },
      { type: 'expandable', name: 'devices', title: 'Devices & entities (' + devs.filter((it) => it.entity).length + ' of ' + devs.length + ' linked)', icon: 'mdi:link-variant', schema: devSchema.length ? devSchema : [{ type: 'constant', name: 'none', value: 'Add devices in the floor-plan designer' }] },
      { type: 'expandable', flatten: true, title: 'Look', icon: 'mdi:palette', schema: [
        { type: 'grid', name: '', schema: [
          { name: 'night_mode', selector: pick([['auto', 'Follow the sun'], ['day', 'Always day'], ['night', 'Always night']]) },
          { name: 'show_lights_mode', selector: pick([['running', 'Running lights'], ['twinkle', 'Twinkle'], ['steady', 'Steady']]) },
        ] },
        { name: 'day_brightness', selector: num(0.2, 1.3, 0.05, 'slider') },
        { name: 'camera_cone_opacity', selector: num(0.05, 0.5, 0.01, 'slider') },
        { type: 'grid', name: '', schema: [
          { name: 'pixel_ratio', selector: num(0.75, 2, 0.25, 'box') },
          { name: 'shadows', selector: { boolean: {} } },
        ] },
      ] },
      { type: 'expandable', flatten: true, title: 'Size & framing', icon: 'mdi:aspect-ratio', schema: [
        { name: 'fill', selector: { boolean: {} } },
        { type: 'grid', name: '', schema: [
          { name: 'height', selector: num(240, 1600, 10, 'box', 'px') },
          { name: 'mobile_aspect', selector: num(0.6, 2, 0.05, 'box') },
        ] },
        { name: 'match_height', selector: { text: {} } },
        { type: 'grid', name: '', schema: [
          { name: 'fit', selector: pick([['contain', 'Whole plan with margins'], ['cover', 'Fill the card (crop)']]) },
          { name: 'margin', selector: num(0, 80, 1, 'box', 'px') },
          { name: 'zoom', selector: num(0.5, 2, 0.05, 'box') },
          { name: 'max_crop', selector: num(0, 0.6, 0.05, 'box') },
        ] },
        { type: 'grid', name: '', schema: [
          { name: 'remember_view', selector: pick([['browser', 'On this screen'], ['user', 'For my HA user'], ['off', 'Off']]) },
          { name: 'view_key', selector: { text: {} } },
        ] },
      ] },
      { type: 'expandable', name: 'assets', title: 'Show / hide in the model', icon: 'mdi:eye', schema: [
        { type: 'grid', name: '', column_min_width: '150px', schema: L.items.map((it) => ({ name: it.id, _label: it.name || TYPES[it.type].label, selector: { boolean: {} } })) },
      ] },
      { type: 'expandable', flatten: true, title: 'Advanced', icon: 'mdi:cog', schema: [
        { name: 'master', selector: { entity: { domain: ['input_boolean', 'switch'] } } },
        { name: 'sun', selector: { entity: { domain: ['sun'] } } },
        { name: 'ptz_step', selector: num(1, 120, 1, 'box', '°') },
        { name: 'switch_script', selector: { text: {} } },
        { name: 'three_url', selector: { text: {} } },
      ] },
    ];
  }

  _data(L) {
    const c = Object.assign({}, CARD_DEFAULTS, this._config);
    const ent = c.entities || {};
    const assets = {}, devices = {};
    for (const it of L.items) {
      assets[it.id] = !(c.assets && c.assets[it.id] === false);
      const m = TYPES[it.type]; if (!m.dev) continue;
      const d = {};
      const e0 = ent[it.id] || it.entity; if (e0) d.entity = e0;
      for (const [k] of m.subs || []) { const v = ent[it.id + '_' + k] || it[k]; if (v) d[k] = v; }
      devices[it.id] = d;
    }
    return Object.assign({}, c, {
      fill: c.height === 'fill', height: c.height === 'fill' ? undefined : +c.height || 560,
      assets, devices, master: ent.master || undefined, sun: ent.sun === undefined ? 'sun.sun' : ent.sun || undefined,
      switch_script: c.switch_script || undefined,
    });
  }

  _render() {
    if (!this._config) return;
    if (!this._top) {
      this._top = document.createElement('div');
      this._top.innerHTML = `<style>
          .fp-top { display: flex; align-items: center; gap: 12px; padding: 12px 14px; margin-bottom: 12px; border-radius: 12px;
            background: var(--secondary-background-color, rgba(127,127,127,0.1)); flex-wrap: wrap; }
          .fp-sum { flex: 1; min-width: 180px; font-size: 13px; line-height: 1.4; color: var(--primary-text-color); }
          .fp-sum small { display: block; color: var(--secondary-text-color); }
          .fp-btn { font: 500 14px var(--mdc-typography-font-family, Roboto, sans-serif); color: var(--text-primary-color, #fff); background: var(--primary-color, #03a9f4);
            border: 0; border-radius: 20px; padding: 9px 18px; cursor: pointer; }
          .fp-btn:hover { filter: brightness(1.08); }
        </style>
        <div class="fp-top"><div class="fp-sum"></div><button class="fp-btn">✏️ Design floor plan</button></div>`;
      this._top.querySelector('.fp-btn').addEventListener('click', () => this._openDesigner());
      this.insertBefore(this._top, this.firstChild);
    }
    const L = this._layout();
    const devs = L.items.filter((it) => TYPES[it.type].dev);
    this._top.querySelector('.fp-sum').innerHTML = this._config.layout
      ? `<b>${dzEsc(L.name || 'Floor plan')}</b> · ${L.rooms.length} rooms · ${devs.length} devices (${devs.filter((it) => it.entity).length} linked)<small>Rooms, walls, furniture and where each device sits</small>`
      : `<b>Sample home</b> — not your plan yet<small>Design your own: draw rooms, or upload a floor-plan image and trace it</small>`;
    if (!customElements.get('ha-form')) return;
    if (!this._form) {
      this._form = document.createElement('ha-form');
      this._form.computeLabel = (s) => s._label || EDITOR_LABELS[s.name] || s.title || s.name;
      this._form.computeHelper = (s) => EDITOR_HELP[s.name];
      this._form.addEventListener('value-changed', (ev) => this._changed(ev.detail.value));
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = this._schema(L);
    this._form.data = this._data(L);
  }

  _fire(cfg) {
    this._config = cfg;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: cfg }, bubbles: true, composed: true }));
  }

  _openDesigner() {
    if (this._dz) return;
    const dz = document.createElement(TAG + '-designer');
    this._dz = dz;
    this.appendChild(dz);
    dz.open({
      layout: this._config.layout || null, hass: this._hass, config: this._config, modal: true,
      onSave: (L) => {
        const cfg = Object.assign({}, this._config, { layout: L });
        // entities now live on the plan's devices: drop old top-level overrides for them
        if (cfg.entities) {
          const ent = Object.assign({}, cfg.entities);
          for (const it of L.items) { delete ent[it.id]; for (const [k] of TYPES[it.type].subs || []) delete ent[it.id + '_' + k]; }
          if (Object.keys(ent).length) cfg.entities = ent; else delete cfg.entities;
        }
        this._fire(cfg); this._render();
      },
      onClose: () => { dz.remove(); this._dz = null; },
    });
  }

  // Write back only what differs from the defaults, so the YAML stays short.
  _changed(v) {
    const cfg = { type: this._config.type };
    const skip = ['fill', 'assets', 'devices', 'height', 'type', 'master', 'sun', 'layout', 'entities'];
    const keep = Object.assign({}, this._config);
    for (const k of Object.keys(v)) {
      if (skip.includes(k)) continue;
      const val = v[k];
      if (val === undefined || val === '' || val === null) { delete keep[k]; continue; }
      if (JSON.stringify(val) === JSON.stringify(CARD_DEFAULTS[k])) delete keep[k]; else keep[k] = val;
    }
    if (v.fill) keep.height = 'fill';
    else if (v.height && +v.height !== CARD_DEFAULTS.height) keep.height = +v.height;
    else delete keep.height;
    const hidden = Object.entries(v.assets || {}).filter(([, on]) => on === false).map(([k]) => k);
    if (hidden.length) keep.assets = Object.fromEntries(hidden.map((k) => [k, false])); else delete keep.assets;
    // whole-house entities
    const ent = Object.assign({}, this._config.entities || {});
    if (v.master) ent.master = v.master; else delete ent.master;
    if (v.sun && v.sun !== 'sun.sun') ent.sun = v.sun; else if (!v.sun) ent.sun = null; else delete ent.sun;
    // device entities → onto the plan's items
    const L = this._layout();
    let touched = false;
    for (const it of L.items) {
      const m = TYPES[it.type]; if (!m.dev) continue;
      const d = (v.devices || {})[it.id] || {};
      for (const k of ['entity'].concat((m.subs || []).map((x) => x[0]))) {
        const cur = ent[it.id + (k === 'entity' ? '' : '_' + k)] || it[k] || undefined, nv = d[k] || undefined;
        if (cur !== nv) {
          touched = true;
          if (nv) it[k] = nv; else delete it[k];
          delete ent[it.id + (k === 'entity' ? '' : '_' + k)];
        }
      }
    }
    if (touched) {
      const out = deep(L);
      out.items = out.items.map((it) => { if (it.name === TYPES[it.type].label) delete it.name; if (!it.rot) delete it.rot; return it; });
      keep.layout = out;
    }
    if (Object.keys(ent).length) keep.entities = ent; else delete keep.entities;
    delete keep.type;
    Object.assign(cfg, keep);
    this._fire(cfg);
    if (touched) this._render();
  }
}

if (!customElements.get(TAG + '-designer')) customElements.define(TAG + '-designer', GsdFloorplanDesigner);
if (!customElements.get(TAG + '-editor')) customElements.define(TAG + '-editor', GsdFloorplan3dEditor);
if (!customElements.get(TAG)) customElements.define(TAG, GsdFloorplan3d);
for (const t of LEGACY_TAGS) if (!customElements.get(t)) customElements.define(t, class extends GsdFloorplan3d {});
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === TAG)) {
  window.customCards.push({ type: TAG, name: 'GSD Floorplan 3D', description: 'Your floor plan in 3D with live devices — draw it or trace an image in the built-in designer', preview: true, documentationURL: 'https://github.com/gera-devp/gsd-floorplan-3d' });
}
console.info('%c GSD-FLOORPLAN-3D %c v' + VERSION + ' ', 'color:#fff;background:#2f6fe0;font-weight:600;border-radius:3px 0 0 3px', 'color:#2f6fe0;background:#e8efff;border-radius:0 3px 3px 0');
