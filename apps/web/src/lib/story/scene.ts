/** The welcome story's one set: a desk that changes as the page scrolls. Nothing here holds words that
 * the page doesn't also say, and the page works without it. */
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Raycaster,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  SpotLight,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CHAPTERS, KINDS, LISTED, PER_TIP, type Kind } from './chapters.ts';
import {
  COIN,
  FLOOR,
  makeDesk,
  makeJar,
  makeKeyboard,
  makeLamp,
  makeLimit,
  makeMonitor,
  makePerson,
  makePrinter,
  makeSmallDesk,
  makeWall,
} from './models.ts';
import { paintCard, paintScreen, paintSlip, paintTag, sheet, type Slip } from './screens.ts';

/** What the visitor did on the page. The scene only reads it. */
export interface Play {
  isLampOn: boolean;
  taken: number;
  command: string;
  reply: string;
  slip: Slip;
  /** Goes up by one with each comment, so that the slip prints again. */
  sent: number;
  tryAmount: number;
  isClaimed: boolean;
  kind: Kind | null;
}

interface Shot {
  /** Around the desk, in degrees from the front, then above it. */
  around: number;
  above: number;
  far: number;
  at: [number, number, number];
}
/** One for each chapter, in the same order. */
const SHOTS: Shot[] = [
  { around: 33, above: 16, far: 10.2, at: [0, 0.62, 0.1] },
  { around: 31, above: 17, far: 5.4, at: [-0.35, 0.72, -0.1] },
  { around: 40, above: 20, far: 7.6, at: [-0.1, 0.4, 0.2] },
  { around: 9, above: 5, far: 11.2, at: [0, 1.05, -0.6] },
  { around: 26, above: 18, far: 6.6, at: [0.1, 0.62, 0] },
  { around: 40, above: 16, far: 5, at: [0.95, 0.42, 0.3] },
  { around: 30, above: 15, far: 7.2, at: [0.75, 0.4, 0.1] },
  { around: 38, above: 23, far: 27, at: [0, 0, -1.5] },
];

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const ease = (value: number) => {
  const at = clamp(value);
  return at * at * (3 - 2 * at);
};
const mix = (from: number, to: number, at: number) => from + (to - from) * at;
/** 1 in this chapter, fading to 0 by the ones beside it. */
const near = (place: number, chapter: number) => ease(1.5 - Math.abs(place - chapter) * 1.7);

function scaleTo(thing: Group, amount: number) {
  thing.visible = amount > 0.01;
  thing.scale.setScalar(Math.max(0.01, amount));
}

/** The same "random" numbers on every visit. */
function dice(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

export function createScene(canvas: HTMLCanvasElement, play: () => Play, isStill: boolean) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.5, 90);
  const room = new PMREMGenerator(renderer);
  scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
  const fog = new Fog('#00264d', 24, 60);

  const sky = new HemisphereLight('#ffffff', '#8c8577', 1);
  const sun = new DirectionalLight('#fff4de', 2.4);
  sun.position.set(-4.5, 7, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -4, near: 1, far: 20 });
  scene.add(sky, sun);

  const floor = new Mesh(new PlaneGeometry(80, 80), new ShadowMaterial({ opacity: 0.22 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR;
  floor.receiveShadow = true;
  scene.add(floor);

  // The desk and what stands on it.
  const set = new Group();
  scene.add(set);
  set.add(makeDesk());
  const screen = sheet(1024, 640);
  const monitor = makeMonitor(screen.texture);
  monitor.position.set(-0.35, 0, -0.42);
  monitor.rotation.y = 0.12;
  const { keyboard, type } = makeKeyboard();
  keyboard.position.set(-0.3, 0, 0.42);
  const { lamp, bulb } = makeLamp();
  lamp.position.set(-1.72, 0, -0.45);
  const { person, upper, head, hands } = makePerson();
  person.position.set(-0.42, 0, 1.36);
  person.rotation.y = 0.05;
  const receipt = sheet(420, 840);
  const { printer, print } = makePrinter(receipt.texture);
  printer.position.set(0.98, 0, -0.18);
  printer.rotation.y = 0.12;
  const { limit, bar, coins: stack, extra, height: capHeight } = makeLimit(PER_TIP);
  limit.position.set(1.18, 0, 0.55);
  const tag = sheet(320, 140);
  const { jar, lid, label, coins: kept, rests } = makeJar(tag.texture);
  jar.position.set(1.82, 0, -0.2);
  jar.rotation.y = 0.3;
  set.add(monitor, keyboard, lamp, person, printer, limit, jar);

  const glow = new SpotLight('#ffd27a', 0, 9, 0.72, 0.65, 1.2);
  glow.castShadow = true;
  glow.shadow.mapSize.set(1024, 1024);
  glow.shadow.normalBias = 0.03;
  glow.position.set(-1.38, 1.42, -0.32);
  glow.target.position.set(-0.55, 0, 0.42);
  const light = new PointLight('#cfe6ff', 0, 4, 1.6);
  light.position.set(-0.3, 0.9, 0.25);
  set.add(glow, glow.target, light);

  const cardSheets = LISTED.map(() => sheet(320, 260));
  const { wall, cards } = makeWall(cardSheets.map(({ texture }) => texture));
  wall.position.set(0.2, FLOOR, -1.75);
  set.add(wall);
  const cardHomes = cards.map(({ position, rotation }) => ({
    y: position.y,
    z: position.z,
    turn: rotation.z,
  }));

  // Everybody else.
  const roll = dice(4242);
  const others = Array.from({ length: 170 }, (_, at) => {
    const ring = 6.2 + Math.sqrt(at) * 2.05;
    const angle = at * 2.39996 + roll() * 0.3;
    const x = Math.cos(angle) * ring;
    const z = Math.sin(angle) * ring * 0.95 - 2;
    return {
      x,
      z,
      turn: (roll() - 0.5) * 0.9,
      wait: ring / 36 + roll() * 0.08,
      kind: at % KINDS.length,
    };
  });
  const small = makeSmallDesk();
  const crowd = new Group();
  const solid = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const plain = () => new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
  const desks = new InstancedMesh(small.rest, solid, others.length);
  const bodies = new InstancedMesh(small.body, plain(), others.length);
  const heads = new InstancedMesh(small.head, plain(), others.length);
  const shades = new InstancedMesh(
    small.shade,
    new MeshBasicMaterial({ toneMapped: false }),
    others.length,
  );
  const pool = new PlaneGeometry(4.6, 4.6);
  pool.rotateX(-Math.PI / 2);
  pool.translate(0.2, 0.03, 0.2);
  const pools = new InstancedMesh(
    pool,
    new MeshBasicMaterial({
      ...{ map: halo(), transparent: true, depthWrite: false, blending: AdditiveBlending },
      ...{ toneMapped: false, opacity: 0.75 },
    }),
    others.length,
  );
  crowd.add(desks, bodies, heads, shades, pools);
  for (const mesh of [desks, bodies, heads, shades, pools]) mesh.frustumCulled = false;
  scene.add(crowd);
  const skins = ['#7b4a2d', '#e3b794', '#a8704a', '#4c2c1b', '#f0cdb0', '#c68d63'];
  const clothes = ['#00a7b5', '#b7ace8', '#d6d2c4', '#fdda24', '#e8674a', '#3c78b4'];
  const dye = new Color();
  others.forEach((_, at) => {
    bodies.setColorAt(at, dye.set(clothes[(at * 5) % clothes.length]!));
    heads.setColorAt(at, dye.set(skins[(at * 7) % skins.length]!));
  });
  const lamps = KINDS.map(({ lamp: color }) => new Color(color));
  const unlit = new Color('#0b3056');

  // Thanks on their way from desk to desk.
  const flying = new InstancedMesh(
    new SphereGeometry(0.16, 14, 10),
    new MeshBasicMaterial({ color: '#fdda24', toneMapped: false }),
    26,
  );
  flying.frustumCulled = false;
  crowd.add(flying);
  const trips = Array.from({ length: 26 }, (_, at) => ({
    from: others[Math.floor(roll() * 90)]!,
    to: at % 4 === 0 ? { x: 0, z: 0 } : others[Math.floor(roll() * 90)]!,
    start: roll(),
    pace: 0.12 + roll() * 0.1,
  }));

  let place = 0;
  let goal = 0;
  let lampLevel = 1;
  let claimed = 0;
  let printed = 0;
  let sent = 0;
  let stackLevel = 0;
  const falls = cards.map(() => 0);
  const lit = others.map(() => 0);
  let turn = 0;
  let turnGoal = 0;
  const lean = new Vector2();
  const leanGoal = new Vector2();
  let size = { width: 1, height: 1 };
  const spot = new Object3D();
  const matrix = new Matrix4();
  const ground = new Color();
  const next = new Color();
  const look = new Vector3();

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    size = { width, height };
    renderer.setPixelRatio(Math.min(devicePixelRatio, width < 768 ? 1.5 : 1.75) * detail);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
  }
  let detail = 1;

  function update(time: number, step: number) {
    const now = play();
    const quick = isStill ? 1 : 1 - Math.exp(-step * 7);
    place = isStill ? Math.round(goal) : mix(place, goal, quick);
    const first = Math.min(SHOTS.length - 2, Math.floor(place));
    const between = ease((place - first - 0.36) / 0.56);
    const [a, b] = [SHOTS[first]!, SHOTS[first + 1]!];
    const dayOf = (at: number) => (CHAPTERS[at]!.isNight ? 0 : 1);
    const day = mix(dayOf(first), dayOf(first + 1), between);
    ground.set(CHAPTERS[first]!.ground).lerp(next.set(CHAPTERS[first + 1]!.ground), between);
    canvas.parentElement!.style.backgroundColor = `#${ground.getHexString()}`;

    // The camera. Wide screens put the words beside the desk, narrow ones under it.
    turn = mix(turn, turnGoal, quick);
    lean.lerp(leanGoal, quick * 0.5);
    const isNarrow = size.width < 768;
    const around = ((mix(a.around, b.around, between) + turn + lean.x * 3) * Math.PI) / 180;
    const above = ((mix(a.above, b.above, between) - lean.y * 2) * Math.PI) / 180;
    const fit = isNarrow
      ? Math.max(1.15, 1.02 / Math.max(0.45, camera.aspect))
      : Math.max(1, 1.75 / camera.aspect);
    const far = mix(a.far, b.far, between) * (isNarrow ? mix(fit, 1.9, ease(place - 6)) : fit);
    look.set(...a.at).lerp(new Vector3(...b.at), between);
    camera.position.set(
      look.x + Math.sin(around) * Math.cos(above) * far,
      look.y + Math.sin(above) * far,
      look.z + Math.cos(around) * Math.cos(above) * far,
    );
    camera.lookAt(look);
    const aside = isNarrow ? 0 : 0.2 * (1 - 0.35 * near(place, 7));
    camera.setViewOffset(
      size.width,
      size.height,
      -size.width * aside,
      isNarrow ? size.height * 0.2 : 0,
      size.width,
      size.height,
    );

    // Light. The lamp is out in the third chapter, unless the visitor turns it on again.
    const wantsLamp = now.isLampOn && (day < 0.5 || place > 6.5) ? 1 : 0;
    lampLevel = isStill ? wantsLamp : mix(lampLevel, wantsLamp, 1 - Math.exp(-step * 14));
    glow.intensity = lampLevel * 46;
    bulb.color.set(lampLevel > 0.4 ? '#fff3c4' : '#8d8a7c');
    const isDark = place > 1.5 && place < 2.6;
    sun.intensity = mix(isDark && !now.isLampOn ? 0.18 : 0.42, 2.5, day);
    sun.color.set(day > 0.5 ? '#fff6e6' : '#9cc4f2');
    sky.intensity = mix(0.3, 0.75, day);
    scene.environmentIntensity = mix(isDark && !now.isLampOn ? 0.07 : 0.17, 0.5, day);
    const isScreenOff = place > 6.55 ? false : isDark && !now.isLampOn && place > 2.4;
    light.intensity = mix(isScreenOff ? 0 : 2.2, 0, day);
    floor.material.opacity = mix(0.4, 0.2, day);

    // The monitor tells the same story as the words beside it.
    const catchWords = 'If this line retries, everyone gets paid twice.';
    const shown =
      place < 0.55
        ? 'code'
        : place < 1.55
          ? 'catch'
          : place < 3.55
            ? 'thumbs'
            : place < 6.6
              ? now.sent > 0
                ? 'reply'
                : 'command'
              : 'code';
    const words =
      shown === 'command'
        ? now.command
        : shown === 'reply'
          ? `${now.command}\n${now.reply}`
          : catchWords;
    screen.draw(shown + words, (pen) => paintScreen(pen, shown, words));

    // Tunde types at night, slumps at the thumbs-up, and looks up when the jar opens.
    const typing = isStill ? 0 : clamp(1.7 - place) + near(place, 7);
    if (!isStill) type(time, typing);
    const slump = near(place, 2) * (now.isLampOn ? 0.35 : 1);
    upper.rotation.x = -0.06 - slump * 0.16 + (isStill ? 0 : Math.sin(time * 1.3) * 0.008);
    head.rotation.x = 0.06 - slump * 0.42 + claimed * near(place, 6) * 0.1;
    head.rotation.y = -claimed * near(place, 6) * 0.9 + (isStill ? 0 : Math.sin(time * 0.6) * 0.06);
    hands.forEach((hand, at) => {
      hand.position.y =
        typing > 0 ? Math.max(0, Math.sin(time * 13 + at * 2.1)) * 0.018 * typing : 0;
    });

    // The bounty wall stands up from the floor behind the desk.
    const up = ease((place - 2.3) / 0.6) * (1 - ease((place - 3.35) / 0.5));
    wall.visible = up > 0.01;
    wall.rotation.x = (1 - up) * -1.5;
    wall.scale.setScalar(mix(0.6, 1, up));
    cards.forEach((card, at) => {
      const isTaken = at < now.taken;
      falls[at] = isStill
        ? Number(isTaken)
        : mix(falls[at]!, isTaken ? 1 : 0, 1 - Math.exp(-step * 5));
      const fall = falls[at]!;
      const home = cardHomes[at]!;
      card.position.set(
        card.position.x,
        home.y - fall * 0.06,
        home.z + Math.sin(fall * Math.PI) * 0.3,
      );
      card.rotation.set(Math.sin(fall * Math.PI) * -0.7, fall * Math.PI * 2, home.turn);
      cardSheets[at]!.draw(String(isTaken), (pen) => paintCard(pen, LISTED[at]!, isTaken));
    });

    // The slip.
    if (now.sent !== sent) {
      sent = now.sent;
      printed = 0;
    }
    const shouldPrint = now.sent > 0 && place > 3.5 && place < 6.8;
    printed = isStill
      ? Number(shouldPrint)
      : clamp(printed + (shouldPrint ? step * 0.75 : -step * 2));
    print(isStill ? printed : Math.floor(printed * 24) / 24);
    const slip = { ...now.slip, state: now.isClaimed ? 'Paid' : now.slip.state };
    receipt.draw(JSON.stringify(slip), (pen) => paintSlip(pen, slip));

    // Each thing comes out for its own part of the story.
    scaleTo(printer, ease((place - 3.3) / 0.4) * (1 - ease((place - 6.3) / 0.3)));
    scaleTo(limit, ease((place - 4.35) / 0.4) * (1 - ease((place - 5.4) / 0.35)));
    label.visible = place > 5.2 && place < 6.8;

    // The coins under the bar.
    const isOver = now.tryAmount > PER_TIP;
    const wanted = Math.min(now.tryAmount, PER_TIP);
    stackLevel = isStill ? wanted : mix(stackLevel, wanted, 1 - Math.exp(-step * 9));
    stack.forEach((coin, at) => {
      const drop = clamp(stackLevel - at);
      coin.visible = drop > 0.02;
      coin.position.set(
        Math.sin(at * 2.4) * 0.012,
        0.03 + (at + 0.5) * COIN.height + (1 - drop) * 0.3,
        Math.cos(at * 1.7) * 0.012,
      );
    });
    const knock = isStill ? 0 : Math.abs(Math.sin(time * 5)) * 0.05;
    extra.visible = isOver;
    extra.position.set(0, capHeight + 0.13 + knock, 0);
    extra.rotation.z = 0.12 + knock;
    bar.position.y = capHeight + 0.05 - (isOver ? knock * 0.12 : 0);

    // The jar: coins fall in, and leave when their owner comes.
    const filled = ease((place - 5.25) / 0.7);
    const wantsOut = now.isClaimed && place > 5.4 ? 1 : 0;
    claimed = isStill ? wantsOut : mix(claimed, wantsOut, 1 - Math.exp(-step * 2.6));
    tag.draw(now.slip.to, (pen) => paintTag(pen, now.slip.to));
    lid.position.set(
      claimed * -0.3,
      0.92 + Math.sin(clamp(claimed) * Math.PI) * 0.4 - claimed * 0.92,
      claimed * 0.78,
    );
    kept.forEach((coin, at) => {
      const [x, y, z, tiltX, tiltZ] = rests[at]!;
      const drop = clamp(filled * 2.2 - at * 0.28);
      const out = ease(claimed * 1.9 - at * 0.18);
      coin.visible = drop > 0.01 && out < 0.995 && place < 6.85;
      // Out through the neck, over the desk, to Tunde.
      coin.position.set(
        mix(x, -2.1, Math.max(0, out - 0.25) / 0.75),
        mix(0.9, y, drop * drop) + Math.sin(out * Math.PI) * 1.15 + out * 0.1,
        mix(z, 1.1, Math.max(0, out - 0.25) / 0.75),
      );
      coin.rotation.set(tiltX + out * 7, 0, tiltZ + (1 - drop) * 2);
    });

    // Every desk. They light up from the middle outwards.
    const spread = ease((place - 6.15) / 0.85);
    crowd.visible = spread > 0.001;
    scene.fog = spread > 0 ? fog : null;
    if (crowd.visible) {
      fog.color.copy(ground);
      fog.near = far * 0.95;
      fog.far = far * 2.3;
      others.forEach(({ x, z, turn: facing, wait, kind }, at) => {
        const rise = ease((spread - wait * 0.42) / 0.45);
        spot.position.set(x, mix(-1.2, 0, rise), z);
        spot.rotation.y = facing;
        spot.scale.setScalar(Math.max(0.0001, rise));
        spot.updateMatrix();
        for (const mesh of [desks, bodies, heads, shades]) mesh.setMatrixAt(at, spot.matrix);
        const isChosen = now.kind === null || KINDS[kind]!.id === now.kind;
        const wantsLight = isChosen && spread > 0.35 + wait * 0.5 ? 1 : 0;
        lit[at] = isStill ? wantsLight : mix(lit[at]!, wantsLight, 1 - Math.exp(-step * 5));
        shades.setColorAt(at, next.copy(unlit).lerp(lamps[kind]!, lit[at]!));
        pools.setColorAt(at, next.copy(lamps[kind]!).multiplyScalar(lit[at]!));
        spot.scale.setScalar(Math.max(0.0001, rise * lit[at]!));
        spot.updateMatrix();
        pools.setMatrixAt(at, spot.matrix);
      });
      for (const mesh of [desks, bodies, heads, shades, pools])
        mesh.instanceMatrix.needsUpdate = true;
      shades.instanceColor!.needsUpdate = pools.instanceColor!.needsUpdate = true;
      trips.forEach(({ from, to, start, pace }, at) => {
        const way = isStill ? start : (start + time * pace) % 1;
        const scale = spread > 0.9 ? Math.sin(way * Math.PI) : 0;
        matrix.makeTranslation(
          mix(from.x, to.x, way),
          1 + Math.sin(way * Math.PI) * 3.2,
          mix(from.z, to.z, way),
        );
        matrix.scale(look.setScalar(Math.max(0.0001, scale)));
        flying.setMatrixAt(at, matrix);
      });
      flying.instanceMatrix.needsUpdate = true;
    }
  }

  // Slow machines get fewer pixels rather than fewer frames.
  let last = 0;
  let slow = 0;
  let frame = 0;
  let isVisible = true;
  function draw(at: number) {
    frame = 0;
    const step = Math.min(0.1, (at - last) / 1000 || 0.016);
    if (last && step > 0.034) slow++;
    else slow = Math.max(0, slow - 1);
    last = at;
    if (slow > 24 && detail > 0.45) {
      detail *= 0.75;
      slow = 0;
      // Without a graphics chip, shadows cost the most.
      if (detail < 0.6) sun.castShadow = glow.castShadow = false;
      resize();
    }
    update(at / 1000, step);
    renderer.render(scene, camera);
    if (!isStill) ask();
  }
  function ask() {
    if (!frame && isVisible && !document.hidden) frame = requestAnimationFrame(draw);
  }
  const wake = () => {
    last = 0;
    ask();
  };
  document.addEventListener('visibilitychange', wake);
  const watcher = new ResizeObserver(() => {
    resize();
    ask();
  });
  watcher.observe(canvas);
  resize();
  ask();

  const ray = new Raycaster();
  const point = new Vector2();
  const things = [
    ['lamp', lamp],
    ['jar', jar],
    ['printer', printer],
    ['wall', wall],
  ] as const;
  return {
    /** Where the page is: 2.5 is halfway between the third chapter and the fourth. */
    go(to: number) {
      goal = Math.min(SHOTS.length - 1, Math.max(0, to));
      ask();
    },
    ask,
    turn(degrees: number) {
      turnGoal = Math.min(70, Math.max(-70, degrees));
      ask();
    },
    lean(x: number, y: number) {
      leanGoal.set(x, y);
    },
    show(isShown: boolean) {
      isVisible = isShown;
      wake();
    },
    /** What is under the pointer, if it does something. */
    find(x: number, y: number) {
      const { left, top, width, height } = canvas.getBoundingClientRect();
      point.set(((x - left) / width) * 2 - 1, 1 - ((y - top) / height) * 2);
      ray.setFromCamera(point, camera);
      return things.find(
        ([, thing]) => thing.visible && ray.intersectObject(thing).length > 0,
      )?.[0];
    },
    stop() {
      cancelAnimationFrame(frame);
      isVisible = false;
      watcher.disconnect();
      document.removeEventListener('visibilitychange', wake);
      room.dispose();
      renderer.dispose();
    },
  };
}

/** A soft pool of lamplight. */
function halo() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext('2d')!;
  const light = pen.createRadialGradient(64, 64, 4, 64, 64, 64);
  light.addColorStop(0, 'rgb(255 255 255 / 80%)');
  light.addColorStop(0.45, 'rgb(255 255 255 / 26%)');
  light.addColorStop(1, 'rgb(255 255 255 / 0%)');
  pen.fillStyle = light;
  pen.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}
