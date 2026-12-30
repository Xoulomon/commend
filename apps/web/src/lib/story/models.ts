/** The things on Tunde's desk, built from simple solids. One unit is about 60 cm; the desk's top is y = 0. */
import {
  BoxGeometry,
  BufferAttribute,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const FLOOR = -1.5;

const paint = (color: string, roughness = 0.6, metalness = 0) =>
  new MeshStandardMaterial({ color, roughness, metalness });

type At = [x: number, y: number, z: number];

function put(parent: Group, geometry: BufferGeometry, material: Material, at: At = [0, 0, 0]) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
const box = (x: number, y: number, z: number, radius = 0.03) =>
  new RoundedBoxGeometry(x, y, z, 3, Math.min(radius, x / 2.1, y / 2.1, z / 2.1));

/** A rod from one point to another. */
function rod(parent: Group, from: Vector3, to: Vector3, radius: number, material: Material) {
  const mesh = put(
    parent,
    new CapsuleGeometry(radius, from.distanceTo(to), 6, 14),
    material,
    from.clone().lerp(to, 0.5).toArray(),
  );
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return mesh;
}

export function makeDesk() {
  const desk = new Group();
  const top = paint('#e9e4d6', 0.55);
  const legs = paint('#0f0f0f', 0.5);
  put(desk, box(4.5, 0.12, 1.9, 0.05), top, [0, -0.06, 0]);
  for (const x of [-2, 2]) {
    for (const z of [-0.75, 0.75]) put(desk, box(0.1, 1.4, 0.1), legs, [x, -0.8, z]);
    put(desk, box(0.08, 0.08, 1.4), legs, [x, -1.3, 0]);
  }
  // Books, a mug and paper notes: somebody has been here for hours.
  const books: [string, number, number][] = [
    ['#00a7b5', 0.78, 0.05],
    ['#0f0f0f', 0.7, -0.08],
    ['#b7ace8', 0.74, 0.12],
  ];
  books.forEach(([color, width, turn], at) => {
    const book = put(desk, box(width, 0.12, 0.52, 0.015), paint(color), [
      -1.62,
      0.06 + at * 0.12,
      0.42,
    ]);
    book.rotation.y = turn;
    const pages = put(desk, box(width - 0.03, 0.085, 0.52, 0.005), paint('#fffdf5'), [
      -1.6,
      0.06 + at * 0.12,
      0.435,
    ]);
    pages.rotation.y = turn;
  });
  const mug = new Group();
  const glaze = paint('#fdda24', 0.3);
  put(
    mug,
    new LatheGeometry(
      [
        [0, 0],
        [0.13, 0],
        [0.145, 0.02],
        [0.145, 0.3],
        [0.13, 0.31],
        [0.125, 0.29],
        [0.12, 0.05],
        [0, 0.04],
      ].map(([x, y]) => new Vector2(x, y)),
      32,
    ),
    glaze,
  );
  put(mug, new CylinderGeometry(0.122, 0.122, 0.01, 24), paint('#2b1509', 0.15), [0, 0.25, 0]);
  put(mug, new TorusGeometry(0.085, 0.022, 10, 24), glaze, [0.16, 0.16, 0]);
  mug.position.set(-1.66, 0.36, 0.42);
  mug.rotation.y = -0.6;
  desk.add(mug);

  // A round rug holds the scene together, as the base of a model does.
  const rug = put(desk, new CylinderGeometry(3.1, 3.1, 0.05, 72), paint('#1d5a94', 0.95), [
    0,
    FLOOR + 0.025,
    0.25,
  ]);
  rug.castShadow = false;
  const ring = put(desk, new TorusGeometry(2.86, 0.025, 8, 96), paint('#d6d2c4', 0.9), [
    0,
    FLOOR + 0.05,
    0.25,
  ]);
  ring.rotation.x = Math.PI / 2;
  ring.castShadow = false;
  return desk;
}

export function makeMonitor(picture: Texture) {
  const monitor = new Group();
  const shell = paint('#17171a', 0.4);
  put(monitor, box(1.72, 1.1, 0.09, 0.05), shell, [0, 0.86, 0]);
  const screen = put(
    monitor,
    new PlaneGeometry(1.62, 1.0125),
    new MeshBasicMaterial({ map: picture, toneMapped: false }),
    [0, 0.865, 0.0465],
  );
  screen.castShadow = false;
  put(monitor, box(0.14, 0.5, 0.06), shell, [0, 0.26, -0.06]);
  put(monitor, box(0.62, 0.04, 0.36, 0.02), shell, [0, 0.02, -0.02]);
  const note = put(monitor, new PlaneGeometry(0.2, 0.2), paint('#fdda24', 0.9), [0.93, 1.2, 0.05]);
  note.rotation.set(0, 0.2, -0.08);
  (note.material as MeshStandardMaterial).side = DoubleSide;
  return monitor;
}

const ROWS = [12, 12, 11, 10];

export function makeKeyboard() {
  const keyboard = new Group();
  put(keyboard, box(1.02, 0.05, 0.4, 0.02), paint('#17171a', 0.5), [0, 0.025, 0]);
  const count = ROWS.reduce((sum, keys) => sum + keys, 0);
  const keys = new InstancedMesh(box(0.066, 0.045, 0.066, 0.012), paint('#f4f1e8', 0.6), count);
  keys.castShadow = true;
  const spots: Vector3[] = [];
  ROWS.forEach((amount, row) => {
    for (let at = 0; at < amount; at++) {
      spots.push(new Vector3((at - (amount - 1) / 2) * 0.079, 0.065, -0.13 + row * 0.082));
    }
  });
  const place = new Matrix4();
  const colors = ['#f4f1e8', '#b7ace8', '#fdda24'].map((color) => new Color(color));
  spots.forEach((spot, at) => {
    keys.setMatrixAt(at, place.makeTranslation(spot));
    keys.setColorAt(at, colors[at === count - 1 ? 2 : at % 12 === 0 ? 1 : 0]!);
  });
  keyboard.add(keys);
  return {
    keyboard,
    /** Pushes a few keys down, chosen by the moment. */
    type(moment: number, amount: number) {
      const beat = Math.floor(moment * 11);
      spots.forEach((spot, at) => {
        const isDown = amount > 0 && (at * 7 + beat * 13) % 23 === 0;
        keys.setMatrixAt(at, place.makeTranslation(spot.x, spot.y - (isDown ? 0.022 : 0), spot.z));
      });
      keys.instanceMatrix.needsUpdate = true;
    },
  };
}

export function makeLamp() {
  const lamp = new Group();
  const metal = paint('#17171a', 0.35, 0.3);
  const shell = paint('#fdda24', 0.35);
  shell.side = DoubleSide;
  put(lamp, new CylinderGeometry(0.25, 0.27, 0.06, 40), metal, [0, 0.03, 0]);
  const elbow = new Vector3(-0.34, 0.92, 0);
  const wrist = new Vector3(0.26, 1.62, 0.1);
  rod(lamp, new Vector3(0, 0.05, 0), elbow, 0.024, metal);
  rod(lamp, elbow, wrist, 0.024, metal);
  for (const joint of [elbow, wrist]) {
    put(lamp, new SphereGeometry(0.052, 20, 14), shell, joint.toArray());
  }
  const head = new Group();
  head.position.copy(wrist);
  head.rotation.set(-0.28, 0, 0.5);
  put(
    head,
    new LatheGeometry(
      [
        [0.055, 0.06],
        [0.09, 0.02],
        [0.13, -0.08],
        [0.29, -0.34],
        [0.3, -0.36],
        [0.28, -0.345],
        [0.12, -0.09],
        [0, -0.05],
      ].map(([x, y]) => new Vector2(x, y)),
      48,
    ),
    shell,
  );
  const bulb = new MeshBasicMaterial({ color: '#fff3c4', toneMapped: false });
  put(head, new SphereGeometry(0.1, 24, 16), bulb, [0, -0.2, 0]).castShadow = false;
  lamp.add(head);
  return { lamp, head, bulb };
}

/** Tunde: a peg figure in a hoodie, with headphones on. */
export function makePerson(hoodie = '#ee6340') {
  const person = new Group();
  const cloth = paint(hoodie, 0.85);
  const skin = paint('#7b4a2d', 0.6);
  const dark = paint('#17171a', 0.6);
  const upper = new Group();
  put(
    upper,
    new LatheGeometry(
      [
        [0, 0],
        [0.4, 0],
        [0.44, 0.1],
        [0.43, 0.42],
        [0.36, 0.76],
        [0.24, 0.94],
        [0.13, 1],
        [0, 1.01],
      ].map(([x, y]) => new Vector2(x, y)),
      40,
    ),
    cloth,
  ).scale.z = 0.78;
  const hood = put(upper, new TorusGeometry(0.2, 0.09, 14, 32), cloth, [0, 0.96, 0.05]);
  hood.rotation.x = Math.PI / 2 + 0.3;
  const head = new Group();
  head.position.set(0, 1.28, -0.02);
  put(head, new SphereGeometry(0.29, 40, 28), skin).scale.set(0.94, 1.05, 0.96);
  const hair = put(
    head,
    new SphereGeometry(0.305, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.53),
    paint('#120c09', 0.95),
    [0, 0.03, 0.025],
  );
  hair.rotation.x = 0.42;
  const band = put(head, new TorusGeometry(0.325, 0.026, 12, 40, Math.PI), dark, [0, 0.02, 0]);
  band.scale.y = 1.04;
  for (const side of [-1, 1]) {
    const cup = put(head, new CylinderGeometry(0.115, 0.115, 0.09, 28), dark, [side * 0.305, 0, 0]);
    cup.rotation.z = Math.PI / 2;
    const pad = put(head, new CylinderGeometry(0.07, 0.07, 0.02, 24), paint('#fdda24', 0.5), [
      side * 0.355,
      0,
      0,
    ]);
    pad.rotation.z = Math.PI / 2;
  }
  upper.add(head);
  const hands: Group[] = [];
  for (const side of [-1, 1]) {
    const arm = new Group();
    const shoulder = new Vector3(side * 0.34, 0.7, -0.04);
    const elbow = new Vector3(side * 0.47, 0.36, -0.3);
    const wrist = new Vector3(side * 0.22, 0.42, -0.72);
    rod(arm, shoulder, elbow, 0.105, cloth);
    rod(arm, elbow, wrist, 0.088, cloth);
    put(arm, new SphereGeometry(0.095, 20, 16), skin, [side * 0.2, 0.42, -0.83]);
    upper.add(arm);
    hands.push(arm);
  }
  upper.position.y = -0.36;
  person.add(upper);
  // The stool.
  put(person, new CylinderGeometry(0.42, 0.4, 0.09, 40), paint('#fdda24', 0.6), [0, -0.42, 0]);
  put(person, new CylinderGeometry(0.05, 0.05, 0.95, 16), dark, [0, -0.92, 0]);
  put(person, new CylinderGeometry(0.34, 0.38, 0.05, 40), dark, [0, FLOOR + 0.08, 0]);
  return { person, upper, head, hands };
}

const PAPER = { width: 0.42, length: 0.84, steps: 48 };

/** A receipt printer. The slip climbs out of the slot, then leans back so that you can read it. */
export function makePrinter(picture: Texture) {
  const printer = new Group();
  const shell = paint('#b7ace8', 0.45);
  const dark = paint('#17171a', 0.5);
  put(printer, box(0.62, 0.3, 0.5, 0.06), shell, [0, 0.15, 0]);
  put(printer, box(0.5, 0.03, 0.05, 0.01), dark, [0, 0.3, -0.04]);
  put(printer, box(0.07, 0.03, 0.07, 0.012), paint('#fdda24', 0.4), [0.21, 0.305, 0.13]);
  put(printer, box(0.3, 0.05, 0.02, 0.008), dark, [-0.08, 0.16, 0.248]);
  const sheet = new PlaneGeometry(PAPER.width, PAPER.length, 1, PAPER.steps);
  const paper = put(
    printer,
    sheet,
    new MeshStandardMaterial({ map: picture, side: DoubleSide, roughness: 0.9 }),
    [0, 0.29, -0.04],
  );
  const spots = sheet.getAttribute('position') as BufferAttribute;
  function print(amount: number) {
    paper.visible = amount > 0.01;
    for (let row = 0; row <= PAPER.steps; row++) {
      const along = (amount - row / PAPER.steps) * PAPER.length;
      let [y, z] = [0, 0];
      const steps = 16;
      for (let step = 0; step < steps && along > 0; step++) {
        const lean = Math.min(0.62, Math.max(0, ((step + 0.5) / steps) * along * 1.5));
        y += (Math.cos(lean) * along) / steps;
        z -= (Math.sin(lean) * along) / steps;
      }
      for (const side of [0, 1]) spots.setXYZ(row * 2 + side, (side - 0.5) * PAPER.width, y, z);
    }
    spots.needsUpdate = true;
    sheet.computeVertexNormals();
  }
  print(0);
  return { printer, print };
}

export const COIN = { radius: 0.17, height: 0.042 };
const coinShape = () => new CylinderGeometry(COIN.radius, COIN.radius, COIN.height * 0.86, 36);
const gold = () => paint('#fdda24', 0.32, 0.25);

/** Coins under a bar. The bar stands where Mina put it, and nothing gets past. */
export function makeLimit(cap: number) {
  const limit = new Group();
  const dark = paint('#17171a', 0.4);
  const height = cap * COIN.height + 0.02;
  put(limit, new CylinderGeometry(0.32, 0.34, 0.03, 40), dark, [0, 0.015, 0]);
  put(limit, box(0.05, 0.95, 0.05, 0.015), dark, [0.27, 0.49, 0]);
  const bar = put(limit, box(0.62, 0.035, 0.12, 0.012), paint('#00a7b5', 0.4), [
    0,
    height + 0.05,
    0,
  ]);
  const coins = Array.from({ length: cap }, () => put(limit, coinShape(), gold()));
  const extra = put(limit, coinShape(), paint('#e5484d', 0.5));
  return { limit, bar, coins, extra, height };
}

/** The tip jar. Its glass is the contract: coins stay in it until their owner comes. */
export function makeJar(tag: Texture) {
  const jar = new Group();
  const glass = new MeshPhysicalMaterial({
    ...{ color: '#e8fbff', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.26 },
    ...{ side: DoubleSide, depthWrite: false, clearcoat: 1, envMapIntensity: 2.2 },
  });
  const outline: [number, number][] = [
    [0, 0.01],
    [0.36, 0.01],
    [0.42, 0.06],
    [0.43, 0.2],
    [0.43, 0.66],
    [0.38, 0.78],
    [0.31, 0.84],
    [0.31, 0.92],
    [0.34, 0.93],
  ];
  const body = put(
    jar,
    new LatheGeometry(
      outline.map(([x, y]) => new Vector2(x, y)),
      56,
    ),
    glass,
  );
  body.castShadow = false;
  body.renderOrder = 2;
  const lid = new Group();
  put(lid, new CylinderGeometry(0.35, 0.35, 0.1, 48), paint('#17171a', 0.4), [0, 0.05, 0]);
  put(lid, box(0.24, 0.012, 0.04, 0.004), paint('#fdda24', 0.4), [0, 0.102, 0]);
  lid.position.y = 0.92;
  jar.add(lid);
  const label = put(
    jar,
    new PlaneGeometry(0.44, 0.1925),
    new MeshStandardMaterial({ map: tag, roughness: 0.9 }),
    [0, 0.4, 0.445],
  );
  label.rotation.x = -0.04;
  label.renderOrder = 3;
  // Where each coin comes to rest: a loose heap, not a stack.
  const rests: [number, number, number, number, number][] = [
    [-0.16, 0.05, 0.08, 0.05, 0],
    [0.17, 0.06, 0.02, -0.1, 0.12],
    [-0.02, 0.09, -0.17, 0.22, -0.05],
    [0.02, 0.13, 0.12, -0.16, 0.2],
    [-0.12, 0.17, -0.06, 0.12, -0.3],
  ];
  const coins = rests.map(() => put(jar, coinShape(), gold()));
  return { jar, lid, label, coins, rests };
}

const CARD = { width: 0.66, height: 0.536 };

/** The bounty wall: listed work with prices, and one outline where nothing was ever listed. */
export function makeWall(pictures: Texture[]) {
  const wall = new Group();
  const dark = paint('#0f0f0f', 0.6);
  put(wall, box(3.5, 1.7, 0.1, 0.03), dark, [0, 3.72, 0]);
  put(wall, box(3.36, 1.56, 0.02, 0.01), paint('#d9b48a', 0.95), [0, 3.72, 0.05]);
  for (const x of [-1.5, 1.5]) put(wall, box(0.1, 3, 0.1), dark, [x, 1.5, -0.02]);
  for (const x of [-1.5, 1.5]) put(wall, box(0.16, 0.08, 0.9), dark, [x, 0.04, 0]);
  const spot = (at: number): At => [((at % 4) - 1.5) * 0.81, 3.72 + (at < 4 ? 0.37 : -0.37), 0.075];
  const cards = pictures.map((map, at) => {
    const card = new Group();
    const face = put(
      card,
      new PlaneGeometry(CARD.width, CARD.height),
      new MeshStandardMaterial({ map, roughness: 0.9, side: DoubleSide }),
      [0, -CARD.height / 2, 0],
    );
    face.castShadow = true;
    put(card, new SphereGeometry(0.032, 16, 12), paint('#00a7b5', 0.4), [0, -0.03, 0.02]);
    const [x, y, z] = spot(at);
    card.position.set(x, y + CARD.height / 2, z);
    card.rotation.z = [0.03, -0.04, 0.02, -0.02, 0.04, -0.03, 0.02][at] ?? 0;
    wall.add(card);
    return card;
  });
  // The catch. Dashes around an empty place.
  const [x, y, z] = spot(7);
  const chalk = new MeshBasicMaterial({ color: '#0f0f0f' });
  const dash = (width: number, height: number, dx: number, dy: number) =>
    (put(wall, new BoxGeometry(width, height, 0.006), chalk, [
      x + dx,
      y + dy,
      z - 0.008,
    ]).castShadow = false);
  for (const step of [-2, -1, 0, 1, 2]) {
    for (const side of [-1, 1]) {
      dash(0.075, 0.016, step * 0.138, (side * CARD.height) / 2);
      dash(0.016, 0.062, (side * CARD.width) / 2, step * 0.112);
    }
  }
  return { wall, cards };
}

/** One desk of many, light enough to draw two hundred of: everything but the lamp and the hoodie. */
export function makeSmallDesk() {
  const parts: BufferGeometry[] = [];
  const add = (geometry: BufferGeometry, color: string, at: At) => {
    const shape = geometry.index ? geometry.toNonIndexed() : geometry;
    shape.translate(...at);
    shape.deleteAttribute('uv');
    const { r, g, b } = new Color(color);
    const { count } = shape.getAttribute('position');
    const colors = new Float32Array(count * 3);
    for (let at = 0; at < count; at++) colors.set([r, g, b], at * 3);
    parts.push(shape.setAttribute('color', new BufferAttribute(colors, 3)));
  };
  add(new BoxGeometry(2.6, 0.12, 1.4), '#e9e4d6', [0, -0.06, 0]);
  for (const x of [-1.2, 1.2]) add(new BoxGeometry(0.1, 1.4, 1.2), '#0f0f0f', [x, -0.8, 0]);
  add(new BoxGeometry(1.3, 0.84, 0.08), '#17171a', [-0.1, 0.62, -0.35]);
  add(new BoxGeometry(1.18, 0.72, 0.02), '#fbfaf5', [-0.1, 0.62, -0.3]);
  add(new BoxGeometry(0.4, 0.2, 0.2), '#17171a', [-0.1, 0.1, -0.38]);
  add(new BoxGeometry(0.9, 0.05, 0.3), '#17171a', [-0.1, 0.03, 0.3]);
  add(new CylinderGeometry(0.04, 0.05, 1.1, 6), '#17171a', [0.95, 0.55, -0.3]);
  add(new CylinderGeometry(0.4, 0.4, 0.1, 14), '#d6d2c4', [-0.1, -0.45, 1.25]);
  add(new CylinderGeometry(0.06, 0.3, 0.95, 8), '#17171a', [-0.1, -1, 1.25]);
  const body = new LatheGeometry(
    [
      [0, 0],
      [0.42, 0],
      [0.44, 0.3],
      [0.34, 0.78],
      [0.12, 1],
      [0, 1.01],
    ].map(([x, y]) => new Vector2(x, y)),
    14,
  );
  body.translate(-0.1, -0.38, 1.25);
  const head = new SphereGeometry(0.3, 16, 12);
  head.translate(-0.1, 0.9, 1.2);
  const shade = new CylinderGeometry(0.12, 0.32, 0.36, 16, 1, false);
  shade.rotateZ(0.35);
  shade.translate(0.84, 1.1, -0.2);
  return { rest: mergeGeometries(parts), body, head, shade };
}
