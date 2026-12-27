'use strict';

/* ======================================================================
 *  openPlan3D 2D 组件符号（移植）
 *  Ported from openPlan3D — https://github.com/laanlabs/openPlan3D
 *  MIT License, Copyright (c) 2026 theLodgeStudio.
 *  TypeScript 2D symbol drawers adapted to 火场绘图's Canvas symbol engine.
 * ====================================================================== */

const Op3dKit = (function(){

/**
 * Small vocabulary for the plan symbols of the Commercial and Scientific sets.
 *
 * A drawer draws inside the rectangle (−w/2, −d/2) … (w/2, d/2); the context is already moved to
 * the object's centre and turned. −d/2 (up) is the BACK of the object, +d/2 (down) its FRONT, the
 * side a person stands at; in 3D that is +z. On entry `ctx.fillStyle` is the object's colour at
 * about 38 % (`color + '60'`), `ctx.strokeStyle` is the outline ink and `ctx.lineWidth` is 1.
 * `paper` is the opaque sheet colour for parts that must hide what is under them.
 *
 * The same drawer writes the SVG and DXF exports through recording contexts that know only:
 * save, restore, translate, rotate, beginPath, closePath, moveTo, lineTo, quadraticCurveTo, arc,
 * ellipse, fill, stroke, fillRect, strokeRect, fillText and the properties fillStyle, strokeStyle,
 * lineWidth, font, textAlign, textBaseline. Anything else (rect, roundRect, bezierCurveTo, arcTo,
 * setLineDash, globalAlpha, clip, scale, gradients) throws there. tests/set-objects.test.ts runs
 * every drawer through both.
 */

/** Trace a rectangle with rounded corners; follow with fill() and/or stroke(). */
function roundRect(ctx, x, y, w, h, r = 2) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** A filled and outlined plate: the usual body of a symbol. */
function plate(ctx, x, y, w, h, r = 2) {
  roundRect(ctx, x, y, w, h, r);
  ctx.fill(); ctx.stroke();
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

function circle(ctx, x, y, r, fill = true) {
  ctx.beginPath(); ctx.arc(x, y, Math.max(r, 0.1), 0, Math.PI * 2); ctx.closePath();
  if (fill) ctx.fill();
  ctx.stroke();
}

/** An arrow from (x1, y1) to (x2, y2) with an open head: travel direction, flow, the way a beam goes. */
function arrow(ctx, x1, y1, x2, y2, head = 5) {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / length, uy = (y2 - y1) / length;
  const size = Math.min(head, length / 2);
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.moveTo(x2 - ux * size - uy * size * 0.6, y2 - uy * size + ux * size * 0.6);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2 - ux * size + uy * size * 0.6, y2 - uy * size - ux * size * 0.6);
  ctx.stroke();
}

/** The object's colour at a two-digit hex alpha ('40' light, '80' medium, 'cc' strong). Catalog colours are #rrggbb. */
const tint = (color, alpha) => (/^#[0-9a-f]{6}$/i.test(color) ? color + alpha : color);


  return { roundRect: roundRect, plate: plate, line: line, circle: circle, arrow: arrow, tint: tint };
})();

const Op3dParts = (function(){
  const { plate } = Op3dKit;



/** Run `draw` with another fill and put the caller's fill back. */
function fillWith(ctx, fill, draw) {
  const before = ctx.fillStyle;
  ctx.fillStyle = fill;
  draw();
  ctx.fillStyle = before;
}

/** The footprint itself as a plate: the outer outline of most symbols. */
function body(ctx, w, d, r = 2) {
  plate(ctx, -w / 2, -d / 2, w, d, r);
}

/** A sharp-cornered rectangle, filled (with `fill` when given) and outlined. */
function slab(ctx, x, y, w, h, fill) {
  const draw = () => { ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); };
  if (fill) fillWith(ctx, fill, draw); else draw();
}

/** A closed outline through the points (x0, y0, x1, y1, …), filled and outlined. */
function poly(ctx, points, fill) {
  const draw = () => {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  };
  if (fill) fillWith(ctx, fill, draw); else draw();
}

/** `count` evenly spaced strokes between two parallel edges: from (x1, y1)–(x2, y2) shifted step by step by (dx, dy). */
function strokes(ctx, x1, y1, x2, y2, dx, dy, count) {
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    ctx.moveTo(x1 + dx * t, y1 + dy * t);
    ctx.lineTo(x2 + dx * t, y2 + dy * t);
  }
  ctx.stroke();
}

/** A small "opens this way" chevron with its point at (x, y), pointing down the plan (to the front). */
function frontChevron(ctx, x, y, size) {
  ctx.beginPath();
  ctx.moveTo(x - size, y - size * 0.8);
  ctx.lineTo(x, y);
  ctx.lineTo(x + size, y - size * 0.8);
  ctx.stroke();
}


  return { fillWith: fillWith, body: body, slab: slab, poly: poly, strokes: strokes, frontChevron: frontChevron };
})();

const Op3dPeopleIcons = (function(){

/**
 * Scale figures: people of several sizes that show how large a room or a piece of furniture is.
 * They are drawn by the app (no model files), so they need no download and carry no licence.
 * This file holds what the plan view and the 3D view share; the 3D bodies are in peopleModels3d.ts.
 */

const PEOPLE_CATEGORY = 'People';


const adult = { head: 0.132, hip: 0.5, shoulder: 0.8, waist: 0.6, hips: 0.66 };

/** Keyed by catalog id. A figure faces the front of its footprint (down the plan, +Z in 3D). */
const figureBuilds = {
  person_man: adult,
  person_woman: { head: 0.136, hip: 0.5, shoulder: 0.74, waist: 0.54, hips: 0.72 },
  person_tall: { ...adult, head: 0.126, hip: 0.51 },
  person_short: { ...adult, head: 0.14, hip: 0.49 },
  person_child: { head: 0.165, hip: 0.46, shoulder: 0.76, waist: 0.62, hips: 0.66 },
  person_toddler: { head: 0.22, hip: 0.4, shoulder: 0.78, waist: 0.72, hips: 0.74 },
  person_wheelchair: { ...adult, seated: true },
};

const isFigure = (catalogId) => Object.hasOwn(figureBuilds, catalogId);

/** Layout of a wheelchair and its user, as shares of the footprint width (x), depth (z) and height (y). */
const WHEELCHAIR = {
  /** Distance of each large wheel's centre plane from the middle. */
  wheelX: 0.44,
  /** Large wheel: centre behind the middle, diameter as a share of height. */
  wheelZ: -0.2, wheelDiameter: 0.45,
  seatY: 0.37, seatFront: 0.12, seatBack: -0.3, seatHalfWidth: 0.33,
  backTopY: 0.68,
  footrestZ: 0.42, footrestY: 0.1,
  /** Body height of the seated adult if they stood, as a multiple of the item's height. */
  standingHeight: 1.3,
};


function box(ctx, x, y, w, h) {
  ctx.beginPath();
  ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h);
  ctx.closePath();
}

function ellipse(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
  ctx.closePath();
}

/** Plan view of a standing person: shoulders across the width, the head above them, a tick for the way they face. */
function drawStanding(build) {
  return (ctx, w, d, color) => {
    const shoulders = w / 2, body = d * 0.36, head = Math.min(w * (0.12 + build.head * 0.55), d * 0.42);
    const base = ctx.fillStyle;
    ellipse(ctx, 0, -d * 0.08, shoulders, body);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = color + 'b0';
    ellipse(ctx, 0, d * 0.02, head, head);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.moveTo(0, d * 0.02 + head); ctx.lineTo(0, d / 2);
    ctx.stroke();
  };
}

/** Plan view of a wheelchair user: two wheels, the seat with the person on it, and the footrest in front. */
const drawWheelchair = (ctx, w, d, color) => {
  const c = WHEELCHAIR, wheel = c.wheelDiameter * 1.35 * d / 2 * 0.85;
  const base = ctx.fillStyle;
  for (const side of [-1, 1]) {
    const x = side * c.wheelX * w;
    box(ctx, x - w * 0.035, c.wheelZ * d - wheel, w * 0.07, wheel * 2);
    ctx.fill(); ctx.stroke();
  }
  box(ctx, -c.seatHalfWidth * w, c.seatBack * d, c.seatHalfWidth * 2 * w, (c.seatFront - c.seatBack) * d);
  ctx.fill(); ctx.stroke();
  // Thighs and footrest
  box(ctx, -w * 0.2, c.seatFront * d, w * 0.4, (c.footrestZ - c.seatFront) * d);
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-w * 0.26, c.footrestZ * d); ctx.lineTo(w * 0.26, c.footrestZ * d);
  ctx.stroke();
  // Shoulders and head
  ellipse(ctx, 0, -d * 0.16, w * 0.36, d * 0.11);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = color + 'b0';
  ellipse(ctx, 0, -d * 0.11, Math.min(w * 0.17, d * 0.1), Math.min(w * 0.17, d * 0.1));
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = base;
};

/** Plan symbols by catalog id; same contract as the drawers in furnitureIcons.ts. */
const figureIconDrawers = Object.fromEntries(
  Object.entries(figureBuilds).map(([id, build]) => [id, build.seated ? drawWheelchair : drawStanding(build)]),
);


  return figureIconDrawers;
})();

const Op3dRetailIcons = (function(){
  const { arrow, circle, line, plate, roundRect, tint } = Op3dKit;
  const { body, frontChevron, poly, slab, strokes } = Op3dParts;



// Counters & kiosks, racks & displays. Front (+d/2) is where the customer or operator stands.

const checkoutLane = (ctx, w, d, color, paper) => {
  const L = -w / 2, T = -d / 2, edge = -0.08 * d;
  // Cashier's side at the back: the till desk and the stool.
  slab(ctx, 0.02 * w, T, 0.3 * w, edge - T, tint(color, '80'));
  slab(ctx, 0.1 * w, T + 0.1 * d, 0.14 * w, 0.14 * d, paper);
  circle(ctx, -0.14 * w, T + 0.21 * d, Math.min(w * 0.05, d * 0.14));
  // The counter runs along the customer aisle.
  plate(ctx, L, edge, w, d / 2 - edge);
  const by = edge + 0.09 * d, bh = d / 2 - edge - 0.18 * d;
  slab(ctx, L + 0.04 * w, by, 0.46 * w, bh, tint(color, '90'));
  arrow(ctx, L + 0.1 * w, by + bh / 2, L + 0.44 * w, by + bh / 2, Math.min(bh * 0.35, w * 0.04));
  // Scanner glass, then the bagging well.
  slab(ctx, 0.05 * w, by, 0.14 * w, bh, paper);
  line(ctx, 0.05 * w, by, 0.19 * w, by + bh); line(ctx, 0.19 * w, by, 0.05 * w, by + bh);
  roundRect(ctx, 0.24 * w, by, 0.22 * w, bh, Math.min(w, d) * 0.05); ctx.stroke();
};

const selfCheckout = (ctx, w, d, color, paper) => {
  const L = -w / 2, T = -d / 2;
  body(ctx, w, d);
  // Bagging shelf on the left with two bag bays.
  roundRect(ctx, L + 0.05 * w, T + 0.14 * d, 0.4 * w, 0.72 * d, Math.min(w, d) * 0.06); ctx.stroke();
  line(ctx, L + 0.25 * w, T + 0.14 * d, L + 0.25 * w, T + 0.86 * d);
  // Scanner unit on the right: screen at the back facing the front, glass in the middle.
  slab(ctx, 0, T, w / 2, d, tint(color, '70'));
  slab(ctx, 0.06 * w, T + 0.07 * d, 0.38 * w, 0.12 * d, tint(color, 'd0'));
  slab(ctx, 0.08 * w, -0.14 * d, 0.34 * w, 0.36 * d, paper);
  line(ctx, 0.08 * w, 0.04 * d, 0.42 * w, 0.04 * d);
  slab(ctx, 0.34 * w, 0.3 * d, 0.1 * w, 0.12 * d);
};

const ticketKiosk = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2;
  body(ctx, w, d, Math.min(w, d) * 0.08);
  // Tower at the back, the sloping screen in front of it.
  slab(ctx, L + 0.1 * w, T + 0.08 * d, 0.8 * w, 0.24 * d, tint(color, '80'));
  poly(ctx, [L + 0.14 * w, T + 0.32 * d, w / 2 - 0.14 * w, T + 0.32 * d, w / 2 - 0.08 * w, 0.24 * d, L + 0.08 * w, 0.24 * d], tint(color, 'c0'));
  // Ticket slot.
  line(ctx, -0.2 * w, 0.37 * d, 0.2 * w, 0.37 * d);
};

const receptionDesk = (ctx, w, d, color, paper) => {
  const L = -w / 2, T = -d / 2, R = w / 2, B = d / 2;
  body(ctx, w, d);
  // Raised visitor ledge along the front, returning along the left end.
  poly(ctx, [L, T, L + 0.14 * w, T, L + 0.14 * w, B - 0.3 * d, R, B - 0.3 * d, R, B, L, B], tint(color, 'a0'));
  // Staff side: screen with its back to the ledge, keyboard behind it.
  slab(ctx, 0.08 * w, B - 0.44 * d, 0.24 * w, 0.05 * d, tint(color, 'd0'));
  slab(ctx, 0.1 * w, T + 0.26 * d, 0.2 * w, 0.14 * d, paper);
};

const gondolaShelving = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2;
  body(ctx, w, d, 1);
  // Shelf edges stand back from the base deck on both sides of the spine.
  strokes(ctx, L, T + 0.14 * d, w / 2, T + 0.14 * d, 0, 0.72 * d, 2);
  slab(ctx, L, -0.04 * d, w, 0.08 * d, tint(color, 'c0'));
  const post = Math.min(0.06 * w, 0.2 * d);
  slab(ctx, L, -0.1 * d, post, 0.2 * d, tint(color, 'e0'));
  slab(ctx, w / 2 - post, -0.1 * d, post, 0.2 * d, tint(color, 'e0'));
};

const glassDisplayCase = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, inset = Math.min(w, d) * 0.08;
  slab(ctx, L, T, w, d, tint(color, '30'));
  ctx.strokeRect(L + inset, T + inset, w - inset * 2, d - inset * 2);
  // Service doors at the back; the glass front faces the customer.
  slab(ctx, L, T, w, 0.16 * d, tint(color, 'a0'));
  line(ctx, 0, T, 0, T + 0.16 * d);
  // Sheen strokes say "glass".
  const s = Math.min(w, d) * 0.22;
  line(ctx, -0.12 * w - s / 2, 0.12 * d + s / 2, -0.12 * w + s / 2, 0.12 * d - s / 2);
  line(ctx, -0.12 * w + s * 0.1, 0.12 * d + s / 2, -0.12 * w + s * 0.9, 0.12 * d - s * 0.3);
};

const garmentRack = (ctx, w, d, color, paper) => {
  const L = -w / 2, T = -d / 2, foot = 0.045 * w;
  // Hangers across the rail; the rack is open, so no filled footprint.
  strokes(ctx, -0.37 * w, -0.36 * d, -0.34 * w, 0.36 * d, 0.71 * w, 0, 8);
  slab(ctx, L + foot, -0.035 * d, w - foot * 2, 0.07 * d, paper);
  slab(ctx, L, T, foot, d, tint(color, 'a0'));
  slab(ctx, w / 2 - foot, T, foot, d, tint(color, 'a0'));
};

const refrigeratedDisplay = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, side = 0.04 * w;
  slab(ctx, L, T, w, d, tint(color, '40'));
  // Solid back and ends; shelves step toward the open front.
  slab(ctx, L, T, w, 0.16 * d, tint(color, 'd0'));
  slab(ctx, L, T, side, d, tint(color, '90'));
  slab(ctx, w / 2 - side, T, side, d, tint(color, '90'));
  strokes(ctx, L + side, T + 0.4 * d, w / 2 - side, T + 0.4 * d, 0, 0.24 * d, 2);
  // Front bumper rail.
  slab(ctx, L + side, d / 2 - 0.08 * d, w - side * 2, 0.08 * d);
};

const palletRack = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, post = Math.min(0.05 * w, 0.14 * d), beam = 0.07 * d;
  // Pallet positions in the bay, outline only.
  ctx.strokeRect(L + 0.07 * w, T + 0.12 * d, 0.4 * w, 0.76 * d);
  ctx.strokeRect(0.03 * w, T + 0.12 * d, 0.4 * w, 0.76 * d);
  // Beams at the front and back, upright frames at the ends.
  slab(ctx, L, T, w, beam, tint(color, 'a0'));
  slab(ctx, L, d / 2 - beam, w, beam, tint(color, 'a0'));
  for (const x of [L, w / 2 - post]) {
    ctx.strokeRect(x + post * 0.25, T, post * 0.5, d);
    slab(ctx, x, T, post, post, tint(color, 'f0'));
    slab(ctx, x, d / 2 - post, post, post, tint(color, 'f0'));
  }
};

const serverRack = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, door = 0.1 * d;
  slab(ctx, L, T, w, d, tint(color, '70'));
  // Mounting rails inside, a thin rear door, and the perforated front door.
  strokes(ctx, L + 0.12 * w, T + 0.05 * d, L + 0.12 * w, d / 2 - door, 0.76 * w, 0, 2);
  line(ctx, L, T + 0.05 * d, w / 2, T + 0.05 * d);
  slab(ctx, L, d / 2 - door, w, door, tint(color, 'd0'));
  strokes(ctx, L + 0.15 * w, d / 2 - door * 0.75, L + 0.15 * w, d / 2 - door * 0.25, 0.7 * w, 0, 6);
  frontChevron(ctx, 0, d / 2 - door - 0.08 * d, Math.min(0.22 * w, 0.16 * d));
};

const openFrameServerRack = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, post = Math.min(0.14 * w, 0.12 * d);
  // Base rails join the four posts; nothing closes the sides.
  ctx.strokeRect(L + post * 0.2, T + post / 2, post * 0.6, d - post);
  ctx.strokeRect(w / 2 - post * 0.8, T + post / 2, post * 0.6, d - post);
  // Equipment hangs from the front posts and stops short of the back.
  plate(ctx, L + post, d / 2 - post * 0.6 - 0.62 * d, w - post * 2, 0.62 * d, 1);
  slab(ctx, L + post, d / 2 - post * 0.6 - 0.07 * d, w - post * 2, 0.07 * d, tint(color, 'c0'));
  for (const x of [L, w / 2 - post]) for (const y of [T, d / 2 - post]) slab(ctx, x, y, post, post, tint(color, 'f0'));
};

const retailIcons = {
  checkout_lane: checkoutLane,
  self_checkout: selfCheckout,
  ticket_kiosk: ticketKiosk,
  reception_desk: receptionDesk,
  gondola_shelving: gondolaShelving,
  glass_display_case: glassDisplayCase,
  garment_rack: garmentRack,
  refrigerated_display: refrigeratedDisplay,
  pallet_rack: palletRack,
  server_rack: serverRack,
  open_frame_server_rack: openFrameServerRack,
};


  return retailIcons;
})();

const Op3dHandlingIcons = (function(){
  const { arrow, circle, line, plate, roundRect, tint } = Op3dKit;
  const { body, fillWith, poly, slab, strokes } = Op3dParts;



// Material handling. Goods travel left to right on both conveyors, as the arrows say.

const beltConveyor = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, rail = 0.12 * d, roller = Math.min(0.04 * w, 0.3 * d);
  body(ctx, w, d, 1);
  slab(ctx, L + roller, T + rail, w - roller * 2, d - rail * 2, tint(color, 'a0'));
  // End rollers the belt turns around.
  slab(ctx, L, T + rail, roller, d - rail * 2);
  slab(ctx, w / 2 - roller, T + rail, roller, d - rail * 2);
  arrow(ctx, -0.3 * w, 0, 0.3 * w, 0, Math.min(0.22 * d, 0.08 * w));
};

const rollerConveyor = (ctx, w, d, color, paper) => {
  const L = -w / 2, T = -d / 2, rail = 0.1 * d;
  const count = Math.max(4, Math.min(22, Math.round(w / d * 4)));
  fillWith(ctx, paper, () => ctx.fillRect(L, T, w, d));
  strokes(ctx, L + 0.03 * w, T + rail, L + 0.03 * w, d / 2 - rail, 0.94 * w, 0, count);
  slab(ctx, L, T, w, rail, tint(color, 'c0'));
  slab(ctx, L, d / 2 - rail, w, rail, tint(color, 'c0'));
  line(ctx, L, T, L, d / 2); line(ctx, w / 2, T, w / 2, d / 2);
  // The arrow sits on a clear plaque so the roller lines do not swallow it.
  fillWith(ctx, paper, () => plate(ctx, -0.2 * w, -0.2 * d, 0.4 * w, 0.4 * d, Math.min(w, d) * 0.08));
  arrow(ctx, -0.15 * w, 0, 0.15 * w, 0, Math.min(0.14 * d, 0.06 * w));
};

const palletJack = (ctx, w, d, color, paper) => {
  const L = -w / 2, T = -d / 2, fork = 0.3 * w, pumpTop = 0.2 * d;
  // Forks point to the back; the operator pulls from the front.
  for (const x of [L, w / 2 - fork]) {
    plate(ctx, x, T, fork, pumpTop - T + 0.02 * d, Math.min(fork * 0.4, d * 0.03));
    line(ctx, x + fork / 2, T + 0.06 * d, x + fork / 2, T + 0.12 * d);
  }
  plate(ctx, L, pumpTop, w, 0.14 * d, Math.min(w, d) * 0.06);
  fillWith(ctx, tint(color, 'd0'), () => circle(ctx, 0, pumpTop + 0.07 * d, Math.min(0.16 * w, 0.06 * d)));
  // Tiller and its loop handle.
  slab(ctx, -0.05 * w, pumpTop + 0.14 * d, 0.1 * w, 0.1 * d, tint(color, 'd0'));
  fillWith(ctx, paper, () => plate(ctx, -0.36 * w, d / 2 - 0.06 * d, 0.72 * w, 0.06 * d, Math.min(w, d) * 0.03));
};

const shippingPallet = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2;
  // Stringers show in the gaps between the deck boards.
  for (const x of [L, -0.06 * w, w / 2 - 0.12 * w]) slab(ctx, x, T, 0.12 * w, d, tint(color, '40'));
  // Wide, narrow, wide, narrow, wide: the top deck of a EUR pallet.
  const boards = [0.18, 0.125, 0.18, 0.125, 0.18], gap = (1 - 0.79) / 4;
  let y = T;
  for (const share of boards) {
    slab(ctx, L, y, w, share * d, tint(color, '90'));
    y += (share + gap) * d;
  }
};

const liftTable = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, ix = 0.1 * w, iy = 0.14 * d;
  body(ctx, w, d);
  // The scissor frame under the platform.
  ctx.strokeRect(L + ix, T + iy, w - ix * 2, d - iy * 2);
  line(ctx, L + ix, T + iy, w / 2 - ix, d / 2 - iy);
  line(ctx, L + ix, d / 2 - iy, w / 2 - ix, T + iy);
  fillWith(ctx, tint(color, 'd0'), () => circle(ctx, 0, 0, Math.min(w, d) * 0.05));
  // Foot pedal at the front right corner.
  slab(ctx, w / 2 - 0.16 * w, d / 2 - 0.12 * d, 0.12 * w, 0.12 * d, tint(color, 'c0'));
};

const rollingToolCart = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, cab = 0.86 * w, rim = Math.min(w, d) * 0.08;
  // Push handle on the right end.
  roundRect(ctx, L + cab - 0.04 * w, T + 0.14 * d, w - cab + 0.04 * w, 0.72 * d, Math.min(w, d) * 0.1); ctx.stroke();
  plate(ctx, L, T, cab, d);
  ctx.strokeRect(L + rim, T + rim, cab - rim * 2, d - 0.2 * d - rim * 1.4);
  // Drawer fronts and pull at the front.
  slab(ctx, L, d / 2 - 0.2 * d, cab, 0.2 * d, tint(color, 'b0'));
  slab(ctx, L + cab * 0.3, d / 2 - 0.13 * d, cab * 0.4, 0.06 * d);
};

const shoppingCart = (ctx, w, d, color) => {
  const L = -w / 2, T = -d / 2, R = w / 2, nose = 0.34 * w, end = 0.3 * d;
  // Basket narrows to the nose at the back so carts nest.
  poly(ctx, [-nose, T, nose, T, R, end, L, end], tint(color, '30'));
  for (const t of [0.25, 0.5, 0.75]) {
    const y = T + (end - T) * t, half = nose + (R - nose) * t;
    line(ctx, -half, y, half, y);
  }
  for (const t of [-0.33, 0, 0.33]) line(ctx, nose * t * 2, T, R * t * 2, end);
  // Handle across the front on two arms.
  line(ctx, L + 0.04 * w, end, L + 0.04 * w, d / 2 - 0.06 * d);
  line(ctx, R - 0.04 * w, end, R - 0.04 * w, d / 2 - 0.06 * d);
  slab(ctx, L, d / 2 - 0.08 * d, w, 0.08 * d, tint(color, 'd0'));
};

const packingStation = (ctx, w, d, color, paper) => {
  const L = -w / 2, T = -d / 2, post = Math.min(0.04 * w, 0.1 * d);
  body(ctx, w, d);
  // Overhead shelf and the paper roll hang over the back of the table.
  slab(ctx, L, T, w, 0.34 * d, tint(color, '90'));
  fillWith(ctx, paper, () => plate(ctx, -0.28 * w, T + 0.09 * d, 0.56 * w, 0.14 * d, Math.min(w, d) * 0.04));
  line(ctx, -0.34 * w, T + 0.16 * d, -0.28 * w, T + 0.16 * d);
  line(ctx, 0.28 * w, T + 0.16 * d, 0.34 * w, T + 0.16 * d);
  slab(ctx, L, T, post, post, tint(color, 'f0'));
  slab(ctx, w / 2 - post, T, post, post, tint(color, 'f0'));
  // A carton being packed, flaps open.
  const bx = -0.36 * w, by = T + 0.46 * d, bw = 0.26 * w, bh = 0.4 * d;
  slab(ctx, bx, by, bw, bh, paper);
  line(ctx, bx, by, bx + bw, by + bh); line(ctx, bx + bw, by, bx, by + bh);
};

const handlingIcons = {
  belt_conveyor: beltConveyor,
  roller_conveyor: rollerConveyor,
  pallet_jack: palletJack,
  shipping_pallet: shippingPallet,
  lift_table: liftTable,
  rolling_tool_cart: rollingToolCart,
  shopping_cart: shoppingCart,
  packing_station: packingStation,
};


  return handlingIcons;
})();

// 商业设备与科学仪器符号：后续由手动/扩展抽屉补全（缺失时使用通用回退图形）
const Op3dEquipmentIcons = (typeof OP3D_EXTRA_EQUIPMENT_ICONS !== 'undefined') ? OP3D_EXTRA_EQUIPMENT_ICONS : {};
const Op3dScientificIcons = (typeof OP3D_EXTRA_SCIENTIFIC_ICONS !== 'undefined') ? OP3D_EXTRA_SCIENTIFIC_ICONS : {};
const Op3dSetIcons = Object.assign({}, Op3dRetailIcons, Op3dHandlingIcons, Op3dEquipmentIcons, Op3dScientificIcons);

const Op3dGeneralIcons = (function(figureIconDrawers, setIconDrawers){

/**
 * Architectural top-down furniture renderers for 2D canvas.
 * Each function draws within a normalized rect: (-w/2, -d/2) to (w/2, d/2)
 * where w = width*zoom, d = depth*zoom. Context is already translated & rotated.
 */



// Opaque backing of symbol plates. White everywhere except the editor's dark canvas; set on every drawFurnitureIcon call.
let paper = '#ffffff';

// Helper: rounded rect
function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const drawSofa = (ctx, w, d, color) => {
  const armW = w * 0.12;
  const backD = d * 0.25;
  // Back
  roundRect(ctx, -w/2, -d/2, w, backD, 3);
  ctx.fill(); ctx.stroke();
  // Seat
  roundRect(ctx, -w/2 + armW, -d/2 + backD, w - armW*2, d - backD, 2);
  ctx.fillStyle = color + '40';
  ctx.fill(); ctx.stroke();
  // Arms
  ctx.fillStyle = color + '80';
  roundRect(ctx, -w/2, -d/2 + backD, armW, d - backD, 2);
  ctx.fill(); ctx.stroke();
  roundRect(ctx, w/2 - armW, -d/2 + backD, armW, d - backD, 2);
  ctx.fill(); ctx.stroke();
  // Cushion lines
  ctx.beginPath();
  const cushions = 3;
  for (let i = 1; i < cushions; i++) {
    const x = -w/2 + armW + (w - armW*2) * i / cushions;
    ctx.moveTo(x, -d/2 + backD + 2);
    ctx.lineTo(x, d/2 - 2);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.5;
  ctx.stroke();
};

const drawLoveseat = (ctx, w, d, color) => {
  // Same as sofa but 2 cushions
  const armW = w * 0.14;
  const backD = d * 0.25;
  roundRect(ctx, -w/2, -d/2, w, backD, 3);
  ctx.fill(); ctx.stroke();
  roundRect(ctx, -w/2 + armW, -d/2 + backD, w - armW*2, d - backD, 2);
  ctx.fillStyle = color + '40';
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = color + '80';
  roundRect(ctx, -w/2, -d/2 + backD, armW, d - backD, 2);
  ctx.fill(); ctx.stroke();
  roundRect(ctx, w/2 - armW, -d/2 + backD, armW, d - backD, 2);
  ctx.fill(); ctx.stroke();
  // One cushion line
  ctx.beginPath();
  ctx.moveTo(0, -d/2 + backD + 2);
  ctx.lineTo(0, d/2 - 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.5;
  ctx.stroke();
};

const drawChair = (ctx, w, d, color) => {
  const backD = d * 0.2;
  const armW = w * 0.15;
  // Back
  roundRect(ctx, -w/2, -d/2, w, backD, 3);
  ctx.fill(); ctx.stroke();
  // Seat
  roundRect(ctx, -w/2 + armW, -d/2 + backD, w - armW*2, d - backD, 2);
  ctx.fillStyle = color + '40';
  ctx.fill(); ctx.stroke();
  // Arms
  ctx.fillStyle = color + '80';
  roundRect(ctx, -w/2, -d/2 + backD, armW, d - backD - d*0.1, 2);
  ctx.fill(); ctx.stroke();
  roundRect(ctx, w/2 - armW, -d/2 + backD, armW, d - backD - d*0.1, 2);
  ctx.fill(); ctx.stroke();
};

const drawTable = (ctx, w, d) => {
  // Simple rectangle with slightly rounded corners
  roundRect(ctx, -w/2, -d/2, w, d, 3);
  ctx.fill(); ctx.stroke();
};

const drawBed = (ctx, w, d, color) => {
  // Mattress
  roundRect(ctx, -w/2, -d/2, w, d, 3);
  ctx.fill(); ctx.stroke();
  // Headboard (top)
  ctx.fillStyle = color;
  roundRect(ctx, -w/2, -d/2, w, d * 0.08, 2);
  ctx.fill(); ctx.stroke();
  // Pillows
  ctx.fillStyle = '#ffffff90';
  const pw = w * 0.38;
  const ph = d * 0.15;
  const py = -d/2 + d * 0.1;
  roundRect(ctx, -w/2 + w*0.06, py, pw, ph, 3);
  ctx.fill(); ctx.stroke();
  roundRect(ctx, w/2 - w*0.06 - pw, py, pw, ph, 3);
  ctx.fill(); ctx.stroke();
  // Blanket line
  ctx.beginPath();
  ctx.moveTo(-w/2 + 3, d * 0.05);
  ctx.lineTo(w/2 - 3, d * 0.05);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();
};

const drawNightstand = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Drawer line
  ctx.beginPath();
  ctx.moveTo(-w/2 + 3, 0);
  ctx.lineTo(w/2 - 3, 0);
  ctx.stroke();
  // Knob
  ctx.beginPath();
  ctx.arc(0, -d*0.25, Math.min(w, d) * 0.06, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, d*0.25, Math.min(w, d) * 0.06, 0, Math.PI * 2);
  ctx.stroke();
};

const drawDresser = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Drawer lines
  const drawers = 4;
  for (let i = 1; i < drawers; i++) {
    const y = -d/2 + (d * i / drawers);
    ctx.beginPath();
    ctx.moveTo(-w/2 + 2, y);
    ctx.lineTo(w/2 - 2, y);
    ctx.stroke();
  }
  // Knobs
  for (let i = 0; i < drawers; i++) {
    const y = -d/2 + d * (i + 0.5) / drawers;
    ctx.beginPath();
    ctx.arc(0, y, Math.min(w, d) * 0.04, 0, Math.PI * 2);
    ctx.fill();
  }
};

const drawWardrobe = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Center line (doors)
  ctx.beginPath();
  ctx.moveTo(0, -d/2 + 2);
  ctx.lineTo(0, d/2 - 2);
  ctx.stroke();
  // Knobs
  ctx.beginPath();
  ctx.arc(-3, 0, 2, 0, Math.PI * 2);
  ctx.arc(3, 0, 2, 0, Math.PI * 2);
  ctx.fill();
};

const drawToilet = (ctx, w, d) => {
  // Tank (back rectangle)
  const tankD = d * 0.3;
  roundRect(ctx, -w/2 + w*0.1, -d/2, w*0.8, tankD, 2);
  ctx.fill(); ctx.stroke();
  // Bowl (ellipse)
  ctx.beginPath();
  const bowlCy = -d/2 + tankD + (d - tankD) * 0.5;
  const bowlRx = w * 0.42;
  const bowlRy = (d - tankD) * 0.48;
  ctx.ellipse(0, bowlCy, bowlRx, bowlRy, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff90';
  ctx.fill(); ctx.stroke();
  // Seat opening
  ctx.beginPath();
  ctx.ellipse(0, bowlCy + bowlRy*0.05, bowlRx*0.7, bowlRy*0.7, 0, 0, Math.PI * 2);
  ctx.stroke();
};

const drawBathtub = (ctx, w, d) => {
  // Outer
  roundRect(ctx, -w/2, -d/2, w, d, 6);
  ctx.fill(); ctx.stroke();
  // Inner
  ctx.fillStyle = '#ffffff60';
  roundRect(ctx, -w/2 + 3, -d/2 + 3, w - 6, d - 6, 4);
  ctx.fill(); ctx.stroke();
  // Drain
  ctx.beginPath();
  ctx.arc(w*0.3, 0, 2, 0, Math.PI*2);
  ctx.fill(); ctx.stroke();
  // Faucet
  ctx.beginPath();
  ctx.arc(-w*0.35, 0, 3, 0, Math.PI*2);
  ctx.stroke();
};

const drawShower = (ctx, w, d) => {
  // Floor tray
  roundRect(ctx, -w/2, -d/2, w, d, 4);
  ctx.fill(); ctx.stroke();
  // Drain
  ctx.beginPath();
  ctx.arc(0, 0, 3, 0, Math.PI*2);
  ctx.stroke();
  // Showerhead indicator (corner)
  ctx.beginPath();
  ctx.arc(-w/2 + 8, -d/2 + 8, 4, 0, Math.PI*2);
  ctx.stroke();
  // Water dots
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(-w/2 + 8 + (i+1)*3, -d/2 + 8 + (i+1)*3, 1, 0, Math.PI*2);
    ctx.fill();
  }
};

const drawSink = (ctx, w, d) => {
  // Counter
  roundRect(ctx, -w/2, -d/2, w, d, 3);
  ctx.fill(); ctx.stroke();
  // Basin (ellipse)
  ctx.beginPath();
  ctx.ellipse(0, d*0.05, w*0.35, d*0.35, 0, 0, Math.PI*2);
  ctx.fillStyle = '#ffffff80';
  ctx.fill(); ctx.stroke();
  // Faucet
  ctx.beginPath();
  ctx.arc(0, -d*0.3, 2, 0, Math.PI*2);
  ctx.fill();
};

const drawStove = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // 4 burners
  const positions = [[-1,-1],[1,-1],[-1,1],[1,1]];
  const br = Math.min(w, d) * 0.16;
  for (const [px, py] of positions) {
    ctx.beginPath();
    ctx.arc(px * w * 0.2, py * d * 0.2, br, 0, Math.PI*2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px * w * 0.2, py * d * 0.2, br * 0.5, 0, Math.PI*2);
    ctx.stroke();
  }
};

const drawFridge = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Door line
  ctx.beginPath();
  ctx.moveTo(-w/2 + 2, -d*0.1);
  ctx.lineTo(w/2 - 2, -d*0.1);
  ctx.stroke();
  // Handle
  ctx.beginPath();
  ctx.moveTo(w*0.3, -d*0.35);
  ctx.lineTo(w*0.3, -d*0.15);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w*0.3, d*0.05);
  ctx.lineTo(w*0.3, d*0.35);
  ctx.stroke();
};

const drawCounter = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 1);
  ctx.fill(); ctx.stroke();
};

const drawDishwasher = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Handle
  ctx.beginPath();
  ctx.moveTo(-w*0.25, -d*0.3);
  ctx.lineTo(w*0.25, -d*0.3);
  ctx.lineWidth = 1.5;
  ctx.stroke();
};

const drawDesk = (ctx, w, d) => {
  // Desktop
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Keyboard area indication
  ctx.strokeStyle = ctx.strokeStyle + '60';
  roundRect(ctx, -w*0.25, -d*0.05, w*0.5, d*0.2, 1);
  ctx.stroke();
};

const drawOfficeChair = (ctx, w, d) => {
  // Base (circle)
  ctx.beginPath();
  ctx.arc(0, 0, Math.min(w, d) * 0.45, 0, Math.PI*2);
  ctx.fill(); ctx.stroke();
  // Backrest
  ctx.beginPath();
  ctx.arc(0, -d*0.25, w*0.3, Math.PI*1.2, Math.PI*1.8);
  ctx.lineWidth = 2;
  ctx.stroke();
};

const drawDiningTable = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 4);
  ctx.fill(); ctx.stroke();
};

const drawDiningChair = (ctx, w, d, color) => {
  // Seat
  roundRect(ctx, -w/2, -d/2 + d*0.2, w, d*0.8, 2);
  ctx.fillStyle = color + '40';
  ctx.fill(); ctx.stroke();
  // Back
  ctx.fillStyle = color + '80';
  roundRect(ctx, -w/2, -d/2, w, d*0.2, 2);
  ctx.fill(); ctx.stroke();
};

const drawBookshelf = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 1);
  ctx.fill(); ctx.stroke();
  // Shelf lines
  const shelves = 4;
  for (let i = 1; i < shelves; i++) {
    const x = -w/2 + w * i / shelves;
    ctx.beginPath();
    ctx.moveTo(x, -d/2 + 2);
    ctx.lineTo(x, d/2 - 2);
    ctx.stroke();
  }
};

const drawSideTable = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 3);
  ctx.fill(); ctx.stroke();
};

const drawTvStand = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // TV line at back
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-w*0.4, -d*0.35);
  ctx.lineTo(w*0.4, -d*0.35);
  ctx.stroke();
};

// Decor icons
const drawRug = (ctx, w, d, color) => {
  roundRect(ctx, -w/2, -d/2, w, d, 4);
  ctx.fill(); ctx.stroke();
  // Border pattern
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  roundRect(ctx, -w/2 + 4, -d/2 + 4, w - 8, d - 8, 3);
  ctx.stroke();
  // Inner pattern lines
  ctx.lineWidth = 0.5;
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-w/2 + 8, -d/2 + d * i / 4);
    ctx.lineTo(w/2 - 8, -d/2 + d * i / 4);
    ctx.stroke();
  }
};

const drawRoundRug = (ctx, w, d, color) => {
  ctx.beginPath();
  ctx.ellipse(0, 0, w/2, d/2, 0, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  // Inner ring
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 0, w/2 - 6, d/2 - 6, 0, 0, Math.PI * 2);
  ctx.stroke();
};

const drawPlant = (ctx, w, d, color) => {
  // Pot (trapezoid)
  ctx.fillStyle = '#8B6914';
  ctx.beginPath();
  ctx.moveTo(-w*0.3, d*0.1);
  ctx.lineTo(w*0.3, d*0.1);
  ctx.lineTo(w*0.25, d*0.45);
  ctx.lineTo(-w*0.25, d*0.45);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // Foliage circle
  ctx.fillStyle = color + '90';
  ctx.beginPath();
  ctx.arc(0, -d*0.1, Math.min(w, d) * 0.4, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
};

const drawCurtain = (ctx, w, d, color) => {
  roundRect(ctx, -w/2, -d/2, w, d, 1);
  ctx.fill(); ctx.stroke();
  // Vertical fold lines
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.5;
  for (let i = 1; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(-w/2 + w * i / 5, -d/2 + 2);
    ctx.lineTo(-w/2 + w * i / 5, d/2 - 2);
    ctx.stroke();
  }
};

const drawWallArt = (ctx, w, d, color) => {
  // Frame
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Inner matting
  ctx.fillStyle = '#ffffff80';
  roundRect(ctx, -w/2 + 3, -d/2 + 3, w - 6, d - 6, 1);
  ctx.fill(); ctx.stroke();
  // Simple landscape indication
  ctx.fillStyle = color + '40';
  ctx.fillRect(-w/2 + 5, -d/2 + 5, w - 10, d - 10);
};

const drawMirror = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fillStyle = '#c0d8e880';
  ctx.fill(); ctx.stroke();
  // Reflection lines
  ctx.strokeStyle = '#ffffff60';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-w*0.2, -d*0.3);
  ctx.lineTo(-w*0.1, d*0.3);
  ctx.stroke();
};

const drawClock = (ctx, w, d) => {
  const r = Math.min(w, d) * 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  // Clock hands
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -r * 0.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(r * 0.4, 0);
  ctx.stroke();
};

// Lighting icons
const drawCeilingLight = (ctx, w, d) => {
  const r = Math.min(w, d) * 0.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  // Rays
  ctx.strokeStyle = '#f59e0b80';
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 1.1, Math.sin(a) * r * 1.1);
    ctx.lineTo(Math.cos(a) * r * 1.5, Math.sin(a) * r * 1.5);
    ctx.stroke();
  }
};

const drawChandelier = (ctx, w, d) => {
  const r = Math.min(w, d) * 0.35;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  // Decorative arms with bulbs
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ex = Math.cos(a) * r * 1.4;
    const ey = Math.sin(a) * r * 1.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex, ey, 3, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
};

const drawFloorLamp = (ctx, w, d) => {
  // Base circle
  const r = Math.min(w, d) * 0.35;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  // Center pole
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2);
  ctx.fillStyle = '#555';
  ctx.fill();
};

const drawTableLamp = (ctx, w, d) => {
  const r = Math.min(w, d) * 0.4;
  // Shade (circle)
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  // Base
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2);
  ctx.fillStyle = '#666';
  ctx.fill();
};

const drawWallSconce = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Light indication
  ctx.beginPath();
  ctx.arc(0, 0, Math.min(w, d) * 0.25, 0, Math.PI * 2);
  ctx.fillStyle = '#fef08a80';
  ctx.fill();
};

const drawPendantLight = (ctx, w, d) => {
  const r = Math.min(w, d) * 0.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  // Inner glow
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
  ctx.fillStyle = '#fef08a60';
  ctx.fill();
};

const drawRecessedLight = (ctx, w, d) => {
  const r = Math.min(w, d) * 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2);
  ctx.strokeStyle = '#fef08a80';
  ctx.stroke();
};

const drawOven = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Oven door window
  ctx.fillStyle = '#00000020';
  roundRect(ctx, -w*0.3, -d*0.2, w*0.6, d*0.5, 2);
  ctx.fill(); ctx.stroke();
  // Handle
  ctx.beginPath();
  ctx.moveTo(-w*0.25, -d*0.3);
  ctx.lineTo(w*0.25, -d*0.3);
  ctx.lineWidth = 1.5;
  ctx.stroke();
};

const drawWasherDryer = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Drum circle
  ctx.beginPath();
  const r = Math.min(w, d) * 0.3;
  ctx.arc(0, d*0.05, r, 0, Math.PI*2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, d*0.05, r*0.6, 0, Math.PI*2);
  ctx.stroke();
  // Control panel area
  ctx.beginPath();
  ctx.moveTo(-w*0.4, -d*0.3);
  ctx.lineTo(w*0.4, -d*0.3);
  ctx.stroke();
};

const drawFireplace = (ctx, w, d) => {
  // Mantel/surround
  roundRect(ctx, -w/2, -d/2, w, d, 3);
  ctx.fill(); ctx.stroke();
  // Firebox opening
  ctx.fillStyle = '#1a1a1a40';
  roundRect(ctx, -w*0.35, -d*0.1, w*0.7, d*0.5, 2);
  ctx.fill(); ctx.stroke();
  // Flame hint
  ctx.fillStyle = '#f59e0b60';
  ctx.beginPath();
  ctx.moveTo(-w*0.1, d*0.3);
  ctx.quadraticCurveTo(0, -d*0.05, w*0.1, d*0.3);
  ctx.fill();
};

const drawTelevision = (ctx, w, d) => {
  // Thin rectangle (flat panel)
  roundRect(ctx, -w/2, -d/2, w, d, 1);
  ctx.fill(); ctx.stroke();
  // Screen
  ctx.fillStyle = '#00000030';
  roundRect(ctx, -w*0.45, -d*0.3, w*0.9, d*0.6, 1);
  ctx.fill();
  // Stand
  ctx.beginPath();
  ctx.moveTo(-w*0.15, d*0.4);
  ctx.lineTo(w*0.15, d*0.4);
  ctx.lineWidth = 2;
  ctx.stroke();
};

const drawStorage = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 2);
  ctx.fill(); ctx.stroke();
  // Two doors
  ctx.beginPath();
  ctx.moveTo(0, -d/2 + 2);
  ctx.lineTo(0, d/2 - 2);
  ctx.stroke();
  // Shelf line
  ctx.beginPath();
  ctx.moveTo(-w/2 + 2, 0);
  ctx.lineTo(w/2 - 2, 0);
  ctx.stroke();
  // Knobs
  ctx.beginPath();
  ctx.arc(-w*0.1, -d*0.25, 1.5, 0, Math.PI*2);
  ctx.arc(w*0.1, -d*0.25, 1.5, 0, Math.PI*2);
  ctx.fill();
};

const drawGenericTable = (ctx, w, d) => {
  roundRect(ctx, -w/2, -d/2, w, d, 3);
  ctx.fill(); ctx.stroke();
};

// ─── Electrical Symbols ─────────────────────────────────────────────────

const drawSymOutlet = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  // Circle
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = paper;
  ctx.fill(); ctx.stroke();
  // Two vertical slots
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-r * 0.3, -r * 0.35);
  ctx.lineTo(-r * 0.3, r * 0.35);
  ctx.moveTo(r * 0.3, -r * 0.35);
  ctx.lineTo(r * 0.3, r * 0.35);
  ctx.strokeStyle = color;
  ctx.stroke();
};

const drawSymSwitch = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = paper;
  ctx.fill(); ctx.stroke();
  // "S" text
  ctx.fillStyle = color;
  ctx.font = `bold ${r * 1.2}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('S', 0, 0);
};

const drawSymCeilingLight = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  // Circle with X
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#fef9c3';
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r * 0.7, -r * 0.7);
  ctx.lineTo(r * 0.7, r * 0.7);
  ctx.moveTo(r * 0.7, -r * 0.7);
  ctx.lineTo(-r * 0.7, r * 0.7);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
};

const drawSymRecessedLight = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#fef9c3';
  ctx.fill(); ctx.stroke();
  // Dot in center
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
};

const drawSymPendant = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#fef9c3';
  ctx.fill(); ctx.stroke();
  // Pendant line + small circle
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.6);
  ctx.lineTo(0, 0);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, r * 0.2, r * 0.3, 0, Math.PI * 2);
  ctx.stroke();
};

const drawSymCeilingFan = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = paper;
  ctx.fill(); ctx.stroke();
  // 4 blades
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
    ctx.stroke();
  }
  // Center hub
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
};

const drawSymJunction = (ctx, w, d, color) => {
  const s = Math.min(w, d) * 0.8;
  // Square box
  ctx.fillStyle = paper;
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.strokeRect(-s / 2, -s / 2, s, s);
  // "J" label
  ctx.fillStyle = color;
  ctx.font = `bold ${s * 0.6}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('J', 0, 0);
};

const drawSymSmoke = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.stroke();
  // "SD" text
  ctx.fillStyle = color;
  ctx.font = `bold ${r * 0.85}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SD', 0, 0);
};

// ─── Plumbing Symbols ───────────────────────────────────────────────────

const drawSymWaterSupply = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  // Triangle pointing up (water supply)
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.87, r * 0.5);
  ctx.lineTo(-r * 0.87, r * 0.5);
  ctx.closePath();
  ctx.fillStyle = color + '40';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.stroke();
  // "W" label
  ctx.fillStyle = color;
  ctx.font = `bold ${r * 0.8}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('W', 0, r * 0.05);
};

const drawSymDrain = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  // Circle with grid pattern (drain)
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.stroke();
  // Cross-hatch
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-r * 0.7, 0);
  ctx.lineTo(r * 0.7, 0);
  ctx.moveTo(0, -r * 0.7);
  ctx.lineTo(0, r * 0.7);
  ctx.moveTo(-r * 0.5, -r * 0.5);
  ctx.lineTo(r * 0.5, r * 0.5);
  ctx.moveTo(r * 0.5, -r * 0.5);
  ctx.lineTo(-r * 0.5, r * 0.5);
  ctx.strokeStyle = color;
  ctx.stroke();
};

const drawSymWaterHeater = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  // Circle
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.stroke();
  // "WH" label
  ctx.fillStyle = color;
  ctx.font = `bold ${r * 0.75}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WH', 0, 0);
};

const drawSymWasherHookup = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  // Square with valve symbol
  const s = r * 1.4;
  ctx.fillStyle = paper;
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.strokeStyle = color;
  ctx.strokeRect(-s / 2, -s / 2, s, s);
  // Two circles (hot/cold)
  ctx.beginPath();
  ctx.arc(-s * 0.2, 0, s * 0.15, 0, Math.PI * 2);
  ctx.strokeStyle = '#dc2626';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(s * 0.2, 0, s * 0.15, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.stroke();
};

const drawSymGasLine = (ctx, w, d, color) => {
  const r = Math.min(w, d) * 0.45;
  // Diamond shape
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(-r, 0);
  ctx.closePath();
  ctx.fillStyle = color + '30';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.stroke();
  // "G" label
  ctx.fillStyle = color;
  ctx.font = `bold ${r * 0.9}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('G', 0, 0);
};

/** Registry mapping catalogId → custom draw function */
const iconDrawers = {
  stairs: (ctx, w, d) => {
    ctx.fillRect(-w / 2, -d / 2, w, d);
    ctx.strokeRect(-w / 2, -d / 2, w, d);
    ctx.beginPath();
    for (let i = 1; i < 10; i++) {
      const y = -d / 2 + d * i / 10;
      ctx.moveTo(-w / 2, y); ctx.lineTo(w / 2, y);
    }
    ctx.moveTo(0, d * 0.35); ctx.lineTo(0, -d * 0.35);
    ctx.moveTo(-w * 0.15, -d * 0.2); ctx.lineTo(0, -d * 0.35); ctx.lineTo(w * 0.15, -d * 0.2);
    ctx.stroke();
  },
  sofa: drawSofa,
  loveseat: drawLoveseat,
  chair: drawChair,
  coffee_table: drawTable,
  tv_stand: drawTvStand,
  bookshelf: drawBookshelf,
  side_table: drawSideTable,
  bed_queen: drawBed,
  bed_twin: drawBed,
  nightstand: drawNightstand,
  dresser: drawDresser,
  wardrobe: drawWardrobe,
  stove: drawStove,
  fridge: drawFridge,
  sink_k: drawSink,
  counter: drawCounter,
  dishwasher: drawDishwasher,
  oven: drawOven,
  toilet: drawToilet,
  bathtub: drawBathtub,
  shower: drawShower,
  sink_b: drawSink,
  washer_dryer: drawWasherDryer,
  desk: drawDesk,
  office_chair: drawOfficeChair,
  dining_table: drawDiningTable,
  dining_chair: drawDiningChair,
  fireplace: drawFireplace,
  television: drawTelevision,
  storage: drawStorage,
  table: drawGenericTable,
  // Decor
  rug: drawRug,
  round_rug: drawRoundRug,
  runner_rug: drawRug,
  potted_plant: drawPlant,
  floor_plant: drawPlant,
  hanging_plant: drawPlant,
  curtain: drawCurtain,
  sheer_curtain: drawCurtain,
  wall_art: drawWallArt,
  mirror: drawMirror,
  clock: drawClock,
  // Lighting
  ceiling_light: drawCeilingLight,
  chandelier: drawChandelier,
  recessed_light: drawRecessedLight,
  floor_lamp: drawFloorLamp,
  table_lamp: drawTableLamp,
  wall_sconce: drawWallSconce,
  pendant_light: drawPendantLight,
  // Electrical symbols
  sym_outlet: drawSymOutlet,
  sym_switch: drawSymSwitch,
  sym_ceiling_light: drawSymCeilingLight,
  sym_recessed_light: drawSymRecessedLight,
  sym_pendant: drawSymPendant,
  sym_ceiling_fan: drawSymCeilingFan,
  sym_junction: drawSymJunction,
  sym_smoke: drawSymSmoke,
  // Plumbing symbols
  sym_water_supply: drawSymWaterSupply,
  sym_drain: drawSymDrain,
  sym_water_heater: drawSymWaterHeater,
  sym_washer_hookup: drawSymWasherHookup,
  sym_gas_line: drawSymGasLine,
};



  return iconDrawers;
})(Op3dPeopleIcons, Op3dSetIcons);

Op3dSetIcons.figureIconDrawers = Op3dPeopleIcons;
