import Phaser from 'phaser';
import type { Car as CarDef, Home, NpcDef } from '../data/schemas/index.ts';
import type { HomeLot, PlaceId, Weather } from '../sim/core/types.ts';
import type { Arm } from '../sim/core/types.ts';
import { Brawl, type Words } from './brawl.ts';
import { clearLine, officerHealth, Pursuit, type ChaseView, type Officer } from './pursuit.ts';
import { drawCar, drawPerson, PLAYER_LOOKS, themeFor, type Look } from './art.ts';
import { FACES, faceOf } from '../sim/life/residents.ts';
import { drawBlock, drawBlockLights } from './cityArt.ts';
import {
  BLOCK_H,
  BLOCK_W,
  BLOCKS,
  blockAt,
  buildingAt,
  COLS,
  DISTRICT_NAMES,
  districtAt,
  findPath,
  isWalkable,
  MAP_H,
  MAP_W,
  nearest,
  NEIGHBORS,
  placeInfo,
  ROWS,
  TILE,
  type Block,
  type Building,
  type Cell,
  type Place,
  houseAt,
} from './map.ts';
import { PALETTE } from './palette.ts';
import type { Player, Spot } from '../net/protocol.ts';
import { DEMO } from '../demo.ts';
import { Others } from './others.ts';
import { drawRoom, roomPath, roomWalkable, standFor, type Interior, insideOf } from './rooms.ts';
import { packRoomOf } from './packs.ts';
import type { PackRoom } from './fronts.ts';

const color = (hex: string): number => Number.parseInt(hex.slice(1), 16);
const WALK_SPEED = 110; // map pixels per second
/** Only the people and cars around the player exist. They are reused as the player moves on. */
const CROWD = DEMO ? 10 : 30;
const CARS = DEMO ? 6 : 16;
/** Cars going up and down the side streets, and a few left at their curbs. */
const SIDE_CARS = DEMO ? 4 : 10;
const PARKED = DEMO ? 2 : 4;
/** They all go the same speed, so one never runs into the back of another. */
const SIDE_SPEED = 62;
/** Seconds in a side street before the main road lets a car out. */
const PATIENCE = 2;
const DRIVE_SPEED = 210;
/** With a car, only the longest trips across town are cut short. */
const DRIVE_TILES = 140;
/** How close, in map pixels, the player has to come for E to work. Counters are in the way inside. */
const TALK_REACH = 30;
const TALK_REACH_INSIDE = 44;
const CAR_REACH = 20;
/** A car on the move only counts from the curb, so that traffic does not keep offering itself. */
const MOVING_REACH = 6;
/** Half the length and half the width of a car. */
const CAR_LONG = 17;
const CAR_WIDE = 9;
/** Where the cars stand in the showroom, in tiles. */
const SHOW_CARS = [3, 8, 13] as const;
const ALARM_SECONDS = 5;
/** How close, in map pixels, to stand to use a thing in a room. */
/** Stands for furniture that is not there yet, and what the sign over its outline says. */
const OUTLINE = -2;
const OUTLINES: Record<string, string> = {
  ...{
    O: 'Room for a sofa',
    Q: 'Room for a screen',
    K: 'Room for a bookcase',
    T: 'Room for a table',
  },
  ...{ D: 'Room for a desk', A: 'Room for a picture', L: 'Room for a lamp', I: 'Room for a piano' },
  ...{ U: 'Room for an aquarium', G: 'Room for weights', P: 'Room for a plant' },
};
const THING_REACH = 15;
/** Longer walks than this, in tiles, are made by bus. */
const RIDE_TILES = 100;
/** Blocks kept as pictures. A wide screen shows about nine, and many more from far away. */
const MAX_BLOCKS = 48;
/** The blue among the shirt colors. */
const OFFICER_TOP = 0;
/** The current room is drawn off to the side of the city. */
let ROOM_X = 0;
const BLOCK_PX_W = BLOCK_W * TILE;
const BLOCK_PX_H = BLOCK_H * TILE;

/** The picture of a car: its paint, and its shape if it has one of its own. */
const carKey = ({ color: paint, shape }: Pick<CarDef, 'color' | 'shape'>): string =>
  `car_${paint}${shape ? `_${shape}` : ''}`;

export interface SceneView {
  hour: number;
  weather: Weather;
  /** Where each visible character is. */
  people: { id: string; place: PlaceId; staff: boolean }[];
  place: PlaceId;
  /** The home the player owns, if any. */
  home: { lot: HomeLot; kind: Home['kind'] } | null;
  /** The place the current goal points to. */
  target: PlaceId | null;
  /** Asleep, wherever that is. */
  sleeping: boolean;
  /** In a cell, not at the front desk. */
  jailed: boolean;
  /** The car the player has, bought or not. */
  car: { color: CarDef['color']; shape?: CarDef['shape']; speed: number } | null;
  /** What the player owns stores in. */
  stores: readonly PlaceId[];
  /** 0-100. Tired or hurt people run slower. */
  health: number;
  /** What is in the player's hand. */
  arm: Arm;
  /** How badly the police want them, 0 to 5. */
  stars: number;
  /** What the furniture around the player is good for, by its number in the room. */
  things: ReadonlyMap<number, string>;
  /** What there is to do at a place in the open air, such as a park bench. */
  bench: string | null;
  /** At work right now, and how many good turns can still be done this shift. */
  shift: { left: number } | null;
  /** The thing in this room that serves the player's goal, which gets the arrow. */
  goalThing: number | null;
}
export type StreetWords =
  | Words
  | 'chat'
  | 'clerk'
  | 'wronged'
  | 'hello'
  | 'sorry'
  | 'question'
  | 'reply'
  | 'home'
  | 'trespass';
export interface CityOptions {
  parent: HTMLElement;
  cityId: string;
  sprite: number;
  npcs: readonly NpcDef[];
  cars: readonly CarDef[];
  reducedMotion: boolean;
  /** Without a keyboard, what is close by can be tapped instead. */
  touch: boolean;
  /** The player reached a place, by any means of walking. */
  onArrive(place: PlaceId): void;
  /** A walk to a place has begun or ended, so that skipping it can be offered. */
  onWalking?(walking: boolean): void;
  /** The player crossed into another part of town. */
  onDistrict(name: string): void;
  /** The player walked away from the place they were at. */
  onLeave(): void;
  /** Tapped or bumped into a character. */
  onTalk(npc: string): void;
  /** Tapped someone who is not a named character. */
  onStranger(who: number): void;
  /** Tapped a car that belongs to someone else. */
  onCar(id: string): void;
  /** Tapped one of the cars for sale. */
  onShowroom(): void;
  /** Steps closer (or farther, below 0) than normal. */
  zoom: number;
  onZoom(steps: number): void;
  /** Something the player should know, such as where their car is. */
  onNote(text: string): void;
  /** The room of a place, as it looks for this player today. Null in the open air. */
  interior(place: PlaceId, building: Place): Interior | null;
  /** The player used something in the room. */
  onThing(id: number): void;
  /** The player did one of the things that came up during a shift. */
  onTask(): void;
  onSwing(arm: Arm): void;
  /** An officer fired. */
  onShot(): void;
  /** Jumped into a car during a chase, and lost one. */
  onGrab(car: string): void;
  onWreck(): void;
  /** How the chase is going, or null when it is over. */
  onChase(view: ChaseView | null): void;
  onChaseEnd(away: boolean): void;
  /** Seconds left to decide what to do about the police, or null when that is over. */
  onAlarm(left: number | null): void;
  /** The player moved (run), or did nothing until the officers reached them. */
  onAlarmEnd(how: 'run' | 'still'): void;
  onStrike(weapon: 'fist' | 'bat' | 'gun', hit: boolean, who?: number, officer?: boolean): void;
  onStruck(by: 'fist' | 'bullet'): void;
  /** How many people are after the player, when that changes. Not counting the police. */
  onFight(angry: number): void;
  /** What somebody would say about this. */
  words(about: StreetWords): string;
  /** Whether this resident has a reason to be angry with the player. */
  wronged(who: number): boolean;
  onStep(): void;
  /** The other players in a shared world, or null when playing alone. */
  others: (() => Iterable<Player>) | null;
  /** Pressed E next to another player, or tapped them. */
  onOther(id: string): void;
}
export interface City {
  update(view: SceneView): void;
  /** To the closest one of its kind, or to one particular building. */
  walkTo(place: PlaceId, building?: Place): void;
  /** Where the player stands, in tiles. */
  position(): Cell;
  /** Free walking and tapping work only while this is on. */
  setActive(active: boolean): void;
  isWalking(): boolean;
  /** Jumps to where the current walk is going. Walking costs no game time. */
  skipWalk(): void;
  /** Stops where they are. False when nobody was on the way anywhere. */
  stopWalk(): boolean;
  zoom(step: number): number;
  /** The police come after the player, who steers. Ends with `onChaseEnd`. */
  chase(): void;
  /** The police arrive and give the player a few seconds. Ends with `onAlarmEnd`. */
  alarm(armed: boolean): void;
  /** Sends the police away without a word, whatever they were doing. */
  standDown(): void;
  /** Punches, or shoots, whoever is ahead. */
  attack(): void;
  /** Walks up to something in the room and uses it. */
  useThing(id: number): void;
  /** What the other players should see of this one. */
  self(): Spot | null;
  /** Puts words over a player's head. Null is this player. */
  say(id: string | null, text: string): void;
  /** Somebody noticed what the player did. Without a number, it is whoever runs this shop. */
  provoke(who: number | null): void;
  /** The closest passer-by answers what the player said out loud. */
  answer(text: string): void;
  /** How many are after the player, for the tests. */
  angry(): number;
  /** Blocks across and down. */
  size(): { cols: number; rows: number };
  /** Puts the player on a tile of the street, for the tests. */
  standAt(cell: Cell): void;
  /** The other players on screen, for the tests. */
  seen(): { id: string; x: number; y: number }[];
  /** Where the player is in the room, for the browser tests. */
  room(): { place: PlaceId; x: number; y: number; thing: string | null } | null;
  /** What is on the road just now. For the browser tests, which cannot read a canvas. */
  traffic(): Traffic;
  destroy(): void;
}
export interface Traffic {
  driving: boolean;
  player: { x: number; y: number };
  vehicle: { x: number; y: number };
  /** What E would do just now. */
  near: string | null;
  people: { who: number; x: number; y: number; screenX: number; screenY: number }[];
  /** Screen position is in CSS pixels from the corner of the map. */
  cars: {
    x: number;
    y: number;
    speed: number;
    parked: boolean;
    screenX: number;
    screenY: number;
  }[];
}

class Walker {
  path: Cell[] = [];
  facing = 0;
  flip = false;
  distance = 0;
  constructor(
    readonly sprite: Phaser.GameObjects.Sprite,
    public speed: number,
  ) {}

  get cell(): Cell {
    return { x: Math.floor(this.sprite.x / TILE), y: Math.floor(this.sprite.y / TILE) };
  }
  face(dx: number, dy: number): void {
    if (Math.abs(dx) > Math.abs(dy)) {
      this.facing = 2;
      this.flip = dx < 0;
    } else if (dy !== 0) this.facing = dy < 0 ? 1 : 0;
  }
  show(moving: boolean): void {
    const step = moving ? 1 + (Math.floor(this.distance / 7) % 2) : 0;
    this.sprite.setFrame(this.facing * 3 + step);
    this.sprite.setFlipX(this.facing === 2 && this.flip);
    this.sprite.setDepth(10 + this.sprite.y / 1000);
  }
  /** Moves along the path. Returns true when it has just ended. */
  follow(seconds: number): boolean {
    let left = this.speed * seconds;
    while (left > 0 && this.path.length > 0) {
      const next = this.path[0]!;
      const dx = next.x * TILE + TILE / 2 - this.sprite.x;
      const dy = next.y * TILE + TILE / 2 - this.sprite.y;
      const gap = Math.hypot(dx, dy);
      this.face(dx, dy);
      if (gap <= left) {
        this.sprite.x += dx;
        this.sprite.y += dy;
        this.path.shift();
        left -= gap;
        this.distance += gap;
        if (this.path.length === 0) {
          this.show(false);
          return true;
        }
      } else {
        this.sprite.x += (dx / gap) * left;
        this.sprite.y += (dy / gap) * left;
        this.distance += left;
        left = 0;
      }
    }
    this.show(this.path.length > 0);
    return false;
  }
}

const centre = (cell: Cell): [number, number] => [
  cell.x * TILE + TILE / 2,
  cell.y * TILE + TILE / 2,
];

/** Light over the city by hour: colour and strength of the shade. */
function shadeAt(hour: number): { tint: number; alpha: number; lights: number } {
  const night = { tint: color(PALETTE.night), alpha: 0.62, lights: 1 };
  if (hour >= 21 || hour < 5) return night;
  if (hour === 5 || hour === 20) return { tint: color(PALETTE.plum), alpha: 0.42, lights: 0.85 };
  if (hour === 6 || hour === 19) return { tint: color(PALETTE.orange), alpha: 0.2, lights: 0.35 };
  if (hour === 18) return { tint: color(PALETTE.gold), alpha: 0.1, lights: 0.1 };
  return { tint: color(PALETTE.paper), alpha: 0, lights: 0 };
}

interface Painted {
  ground: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  signs: Phaser.GameObjects.Text[];
  used: number;
}
interface Car {
  sprite: Phaser.GameObjects.Image;
  def: CarDef;
  /** Zero for a parked car, and for one that has stopped for the player. */
  speed: number;
  /** What a stopped car goes back to, and the seconds until it does. */
  cruise: number;
  wait: number;
  parked: boolean;
  /** In a side street, going up and down. `speed` is then along y. */
  vertical: boolean;
  /** Standing still for the others on the road, and in a side street for how many seconds. */
  held: boolean;
  waited: number;
}
/** Someone or something close enough to do something with. */
interface Near {
  text: string;
  x: number;
  /** The sign hangs above this, or under `bottom` when the player is standing up there. */
  top: number;
  bottom: number;
  run(): void;
}
/** Turns a car seen from the side to where it is going. */
function aim(car: Phaser.GameObjects.Image, dx: number, dy: number): void {
  if (Math.abs(dx) + Math.abs(dy) < 0.01) return;
  if (Math.abs(dx) >= Math.abs(dy)) car.setAngle(0).setFlipX(dx < 0);
  else car.setFlipX(false).setAngle(dy > 0 ? 90 : -90);
}
const LABEL = {
  fontFamily: 'Verdana, "DejaVu Sans", sans-serif',
  color: PALETTE.paper,
  backgroundColor: PALETTE.ink,
  // Set later than this, it is ignored by browsers without WebGL.
  resolution: 4,
} as const;

/** Letters typed into a box are not steps. */
const typing = (): boolean => document.activeElement?.matches('input, select, textarea') ?? false;

class CityScene extends Phaser.Scene {
  private options!: CityOptions;
  private player!: Walker;
  private crowd: Walker[] = [];
  /** Which resident each of the crowd is just now. */
  private who: number[] = [];
  /** The player's own car, and whether they are in it. */
  private vehicle!: Phaser.GameObjects.Image;
  private driving = false;
  private brawl!: Brawl;
  private others!: Others;
  private warning: { left: number; armed: boolean; still: boolean; officers: Officer[] } | null =
    null;
  private torches!: Phaser.GameObjects.Graphics;
  private hands!: Phaser.GameObjects.Graphics;
  private pursuit: Pursuit | null = null;
  /** The thing in reach, its sign, and the one the player is on the way to. */
  private thing: { id: number; text: string; x: number; y: number } | null = null;
  private thingHint!: Phaser.GameObjects.Text;
  private toUse = -1;
  /** Where something needs doing during a shift, and the arrow over it. */
  private task = -1;
  private taskMark!: Phaser.GameObjects.Graphics;
  /** The bed the player got into, and where they stood before. */
  private lying: { x: number; y: number } | null = null;
  private usedBed = -1;
  private dim!: Phaser.GameObjects.Rectangle;
  private cars: Car[] = [];
  private painted = new Map<Block, Painted>();
  private frame = 0;
  private people = new Map<
    string,
    { sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text }
  >();
  private clerks: Phaser.GameObjects.Sprite[] = [];
  private shadeRect!: Phaser.GameObjects.Rectangle;
  private marker!: Phaser.GameObjects.Container;
  private sleepMark!: Phaser.GameObjects.Text;
  private rain!: Phaser.GameObjects.Graphics;
  private homeSign: Phaser.GameObjects.Text | null = null;
  private hint!: Phaser.GameObjects.Text;
  private near: Near | null = null;
  /** Which of the crowd is standing still to talk, or -1. */
  private talking = -1;
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};
  private view: SceneView | null = null;
  private active = false;
  private destination: Place | null = null;
  private atPlace: PlaceId | null = null;
  /** The building that was last visited: one of many diners, say. */
  private spot: Place = placeInfo('park');
  private district = '';
  private goal: { place: PlaceId; x: number; y: number; building: Place } | null = null;
  /** The room the player is in, or null in the street. */
  private inside: { place: PlaceId; building: Place; interior: Interior; visit: boolean } | null =
    null;
  private riding = false;
  private stepClock = 0;
  private going = false;
  ready = false;

  constructor() {
    super('city');
  }
  init(options: CityOptions): void {
    this.options = options;
  }

  private paint(
    key: string,
    w: number,
    h: number,
    draw: (c: CanvasRenderingContext2D) => void,
  ): void {
    if (this.textures.exists(key)) this.textures.remove(key);
    const texture = this.textures.createCanvas(key, w, h)!;
    draw(texture.getContext());
    texture.refresh();
  }
  private paintPerson(key: string, look: Look): void {
    if (this.textures.exists(key)) return;
    this.paint(key, TILE * 3, TILE * 3, (c) => drawPerson(c, 0, 0, look));
    const texture = this.textures.get(key);
    for (let i = 0; i < 9; i++) {
      texture.add(i, 0, (i % 3) * TILE, Math.floor(i / 3) * TILE, TILE, TILE);
    }
  }
  private get home(): HomeLot | null {
    return this.view?.home?.lot ?? null;
  }

  create(): void {
    const { sprite } = this.options;
    this.paintPerson('player', PLAYER_LOOKS[sprite % PLAYER_LOOKS.length]!);
    FACES.forEach((look, i) => this.paintPerson(`crowd_${i}`, look));
    for (const def of this.options.cars) {
      this.paint(carKey(def), 34, 18, (c) =>
        drawCar(c, PALETTE[def.color], 0, 0, false, def.shape),
      );
    }
    // The finest ones are only ever driven by whoever bought them.
    const common = this.options.cars.filter((def) => !def.prestige);
    this.paint('car_police', 34, 18, (c) => drawCar(c, PALETTE.paper, 0, 0, true));
    this.paintPerson('officer', { skin: 2, hair: 0, top: OFFICER_TOP, style: 'cap' });

    this.shadeRect = this.add
      .rectangle(0, 0, MAP_W * TILE, MAP_H * TILE, 0, 0)
      .setOrigin(0)
      .setDepth(20);
    this.rain = this.add.graphics().setDepth(22);

    const start = placeInfo(this.view?.place ?? 'park', this.home);
    const [px, py] = centre(start.door);
    this.spot = start;
    this.player = new Walker(this.add.sprite(px, py, 'player', 0).setOrigin(0.5, 0.75), WALK_SPEED);
    this.atPlace = this.view?.place ?? 'park';
    for (let i = 0; i < CROWD; i++) {
      const cell = this.spotNear(start.door, 3, 20);
      const [x, y] = centre(cell);
      this.who.push(this.someoneFrom(cell));
      this.crowd.push(
        new Walker(
          this.add.sprite(x, y, `crowd_${faceOf(this.who[i]!)}`, 0).setOrigin(0.5, 0.75),
          24 + (i % 4) * 7,
        ),
      );
    }
    for (let i = 0; i < CARS + SIDE_CARS + PARKED; i++) {
      const def = common[i % common.length]!;
      const sprite = this.add.image(0, 0, carKey(def)).setDepth(9);
      const parked = i >= CARS + SIDE_CARS;
      const vertical = i >= CARS && !parked;
      this.cars.push({
        sprite,
        def,
        speed: 0,
        cruise: 0,
        wait: 0,
        parked,
        vertical,
        held: false,
        waited: 0,
      });
      this.sendCar(this.cars[i]!, start.door, true);
    }
    this.vehicle = this.add.image(0, 0, 'car_police').setVisible(false);

    const arrow = this.add.graphics();
    arrow.fillStyle(color(PALETTE.ink)).fillTriangle(-8, -11, 8, -11, 0, 1);
    arrow.fillStyle(color(PALETTE.gold)).fillTriangle(-6, -10, 6, -10, 0, -2);
    this.marker = this.add.container(0, 0, [arrow]).setDepth(25).setVisible(false);
    if (!this.options.reducedMotion) {
      this.tweens.add({
        targets: arrow,
        y: -4,
        duration: 520,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.inOut',
      });
    }
    this.sleepMark = this.add
      .text(0, 0, 'z z', {
        fontFamily: 'Verdana, sans-serif',
        fontSize: '8px',
        fontStyle: 'bold',
        color: PALETTE.paper,
        resolution: 4,
      })
      .setDepth(25)
      .setVisible(false);

    this.hint = this.add
      .text(0, 0, '', {
        ...LABEL,
        color: PALETTE.ink,
        backgroundColor: PALETTE.gold,
        fontSize: '7px',
        padding: { x: 2, y: 0 },
      })
      .setOrigin(0.5, 1)
      .setAlpha(0.85)
      .setDepth(26)
      .setVisible(false);

    this.torches = this.add.graphics().setDepth(26);
    this.hands = this.add.graphics().setDepth(12);
    this.thingHint = this.add
      .text(0, 0, '', {
        ...LABEL,
        color: PALETTE.ink,
        backgroundColor: PALETTE.paper,
        fontSize: '7px',
        fontStyle: 'bold',
        padding: { x: 3, y: 1 },
      })
      .setOrigin(0.5, 1)
      .setDepth(27)
      .setVisible(false);
    this.taskMark = this.add.graphics().setDepth(26).setVisible(false);
    this.taskMark.fillStyle(color(PALETTE.ink)).fillTriangle(-8, -11, 8, -11, 0, 1);
    this.taskMark.fillStyle(color(PALETTE.mint)).fillTriangle(-6, -10, 6, -10, 0, -2);
    this.dim = this.add
      .rectangle(ROOM_X * TILE, 0, 10, 10, color(PALETTE.night), 0.55)
      .setOrigin(0)
      .setDepth(22)
      .setVisible(false);
    this.others = new Others(this, (look) => {
      const key = `look_${look % PLAYER_LOOKS.length}`;
      this.paintPerson(key, PLAYER_LOOKS[look % PLAYER_LOOKS.length]!);
      return key;
    });
    this.brawl = new Brawl({
      scene: this,
      player: () => this.player,
      crowd: () => this.crowd,
      who: (index) => this.who[index]!,
      route: findPath,
      awayFrom: (from) => this.spotNear(from, 10, 18),
      officers: () => this.pursuit?.officers ?? this.warning?.officers ?? [],
      hurtOfficer: (index, damage, dx, dy) => this.hurtOfficer(index, damage, dx, dy),
      free: clearLine,
      onSwing: (arm) => this.options.onSwing(arm),
      onStrike: (weapon, hit, who, officer) => this.options.onStrike(weapon, hit, who, officer),
      onStruck: (by) => this.options.onStruck(by),
      onWords: (index, about) => this.speak(index, about),
    });

    this.cameras.main.setRoundPixels(true);
    this.cameras.main.startFollow(this.player.sprite, true, 0.15, 0.15);
    this.fitCamera();
    this.scale.on('resize', this.fitCamera, this);

    const keyboard = this.input.keyboard;
    if (keyboard) {
      // Keys are shared with the page, so typing in menus keeps working.
      this.keys = keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT', false) as typeof this.keys;
      keyboard.on('keydown-E', (event: KeyboardEvent) => {
        // Holding the key down is one press.
        if (event.repeat || typing()) return;
        if (this.pursuit) this.grabOrLeave();
        else if (this.active) this.interact();
      });
      keyboard.on('keydown-SPACE', (event: KeyboardEvent) => {
        if (typing() || !(this.active || this.pursuit || this.warning)) return;
        // A button left focused by a click must not be pressed as well.
        event.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        if (event.repeat) return;
        // Indoors the same key uses what is in front of the player.
        if (this.inside) this.useNear();
        else this.attack();
      });
    }
    this.input.addPointer(1);
    this.input.on('pointermove', () => this.pinched());
    this.input.on('wheel', (_: unknown, __: unknown, ___: number, down: number) => {
      if (this.time.now - this.lastWheel < 120 || down === 0) return;
      this.lastWheel = this.time.now;
      this.options.onZoom(this.zoom(down < 0 ? 1 : -1));
    });
    this.closer = this.options.zoom;
    this.fitCamera();
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      // Lifting two fingers is not a tap.
      if (this.time.now - this.lastPinch < 400) return;
      if (!(this.active || this.pursuit || this.warning)) return;
      if (this.riding || pointer.getDistance() > 12) return;
      this.tapped(pointer.worldX, pointer.worldY);
    });
    this.ready = true;
    this.enter(this.spot);
    this.cameras.main.centerOn(this.player.sprite.x, this.player.sprite.y);
    if (this.view) this.show(this.view);
  }

  /** One step closer or farther than what fits the window best. */
  zoom(step: number): number {
    this.closer += step;
    this.fitCamera();
    this.cameras.main.centerOn(this.player.sprite.x, this.player.sprite.y);
    return this.closer;
  }
  private closer = 0;
  /** Names stay about as large as the rest of the screen's text, however close the street is. */
  private sizeWords(): void {
    const names = this.wordScale(12, 6);
    const signs = this.wordScale(14, 7);
    this.others.size(names);
    for (const { label } of this.people.values()) label.setScale(names);
    for (const block of this.painted.values()) block.signs.forEach((sign) => sign.setScale(signs));
  }
  /** Makes words drawn `font` high come out at most `pixels` high on the screen. */
  private wordScale(pixels: number, font: number): number {
    return Math.min(1, pixels / (font * this.cameras.main.zoom));
  }
  /** How far apart two fingers were when they last changed the zoom. */
  private pinch = 0;
  private pinched(): void {
    const { pointer1, pointer2 } = this.input;
    if (!pointer1.isDown || !pointer2.isDown) {
      this.pinch = 0;
      return;
    }
    const apart = Math.hypot(pointer1.x - pointer2.x, pointer1.y - pointer2.y);
    if (this.pinch === 0) this.pinch = apart;
    if (Math.abs(apart - this.pinch) < 45) return;
    this.options.onZoom(this.zoom(apart > this.pinch ? 1 : -1));
    this.pinch = apart;
    this.lastPinch = this.time.now;
  }
  private lastPinch = -1000;
  private lastWheel = -1000;
  private fitCamera(): void {
    const { width, height } = this.scale;
    // Whole-number zoom keeps every pixel square.
    // A room is brought closer, as long as it fits.
    const room = this.inside?.interior;
    const [w0, h0] = room ? [(room.w + 1) * TILE, (room.h + 1) * TILE] : [239, 175];
    const least = this.inside ? 1 : 2;
    // On a tall screen a room may be wider than what is seen: the view follows the player across it.
    const across = room && height > width ? w0 * 0.55 : w0;
    // Close to the street to begin with, so there is less to take in at once.
    const most = room || width < 2400 ? 4 : 6;
    const normal = Math.max(
      least,
      Math.min(most, Math.floor(Math.min(width / across, height / h0))),
    );
    // From far away more of the street has to be drawn: never more blocks than are kept.
    const farthest = this.inside
      ? 1
      : Math.ceil(Math.sqrt((width * height) / (BLOCK_W * BLOCK_H * TILE * TILE * 14)));
    const zoom = Math.max(Math.min(farthest, normal), Math.min(6, normal + this.closer));
    this.closer = zoom - normal;
    const { main } = this.cameras;
    main.setZoom(zoom);
    this.sizeWords();
    if (room) {
      // A room smaller than the screen sits in the middle of it.
      const w = Math.max(room.w * TILE, width / zoom);
      const h = Math.max(room.h * TILE, height / zoom);
      main.setBounds(ROOM_X * TILE - (w - room.w * TILE) / 2, -(h - room.h * TILE) / 2, w, h);
    } else main.setBounds(0, 0, MAP_W * TILE, MAP_H * TILE);
  }

  // ------------------------------------------------------------------- blocks

  /** The names over the doors. The player's own stores say so, in gold. */
  private signsOf(block: Block): Phaser.GameObjects.Text[] {
    const owned = this.view?.stores ?? [];
    return block.buildings.flatMap((b) => {
      if (!b.id) return [];
      return owned.includes(b.id)
        ? [this.sign(b, `Your ${b.name.toLowerCase()}`, PALETTE.gold)]
        : [this.sign(b)];
    });
  }
  private paintBlock(block: Block): Painted {
    const key = `block_${block.col}_${block.row}`;
    const theme = themeFor(this.options.cityId);
    this.paint(key, BLOCK_PX_W, BLOCK_PX_H, (c) => drawBlock(c, theme, block));
    this.paint(`${key}_glow`, BLOCK_PX_W, BLOCK_PX_H, (c) => drawBlockLights(c, block));
    const x = block.col * BLOCK_PX_W;
    const y = block.row * BLOCK_PX_H;
    const signs = this.signsOf(block);
    const made: Painted = {
      ground: this.add.image(x, y, key).setOrigin(0).setDepth(0),
      glow: this.add.image(x, y, `${key}_glow`).setOrigin(0).setDepth(21),
      signs,
      used: this.frame,
    };
    this.painted.set(block, made);
    return made;
  }
  private forget(block: Block): void {
    const old = this.painted.get(block);
    if (!old) return;
    old.ground.destroy();
    old.glow.destroy();
    old.signs.forEach((sign) => sign.destroy());
    this.textures.remove(`block_${block.col}_${block.row}`);
    this.textures.remove(`block_${block.col}_${block.row}_glow`);
    this.painted.delete(block);
  }
  /** Paints what the camera can see, and at most one neighbour ahead of time per frame. */
  private showBlocks(lights: number): void {
    this.frame++;
    if (this.inside) return;
    const { worldView } = this.cameras.main;
    const range = (from: number, size: number, step: number, max: number): [number, number] => [
      Math.max(0, Math.floor(from / step)),
      Math.min(max - 1, Math.floor((from + size) / step)),
    ];
    const [c0, c1] = range(worldView.x, worldView.width, BLOCK_PX_W, COLS);
    const [r0, r1] = range(worldView.y, worldView.height, BLOCK_PX_H, ROWS);
    let spare = 1;
    for (let row = Math.max(0, r0 - 1); row <= Math.min(ROWS - 1, r1 + 1); row++) {
      for (let col = Math.max(0, c0 - 1); col <= Math.min(COLS - 1, c1 + 1); col++) {
        const block = BLOCKS[row * COLS + col]!;
        const seen = row >= r0 && row <= r1 && col >= c0 && col <= c1;
        const old = this.painted.get(block);
        if (!old && !seen && spare-- <= 0) continue;
        const made = old ?? this.paintBlock(block);
        made.used = this.frame;
        made.glow.setAlpha(lights);
      }
    }
    if (this.painted.size > MAX_BLOCKS) {
      const oldest = [...this.painted].sort((a, b) => a[1].used - b[1].used)[0]!;
      if (oldest[1].used < this.frame) this.forget(oldest[0]);
    }
  }
  private sign(b: Building, text = b.name, paper?: string): Phaser.GameObjects.Text {
    const top =
      b.id === 'bus_stop'
        ? (b.y + b.h) * TILE + 2
        : b.shape === 'open'
          ? b.y * TILE - 2
          : b.y * TILE + 3;
    return this.add
      .text((b.x + b.w / 2) * TILE, top, text, {
        ...LABEL,
        ...(paper ? { backgroundColor: paper, color: PALETTE.ink } : {}),
        fontSize: '7px',
        fontStyle: 'bold',
        padding: { x: 3, y: 1 },
      })
      .setOrigin(0.5, 0)
      .setScale(this.wordScale(14, 7))
      .setDepth(24);
  }

  // -------------------------------------------------------------- in and out

  /** Puts the player inside a place, or at its spot in the open air. */
  private enter(building: Place, house: PackRoom | null = null): void {
    const place = building.id;
    this.spot = building;
    const interior = house ? insideOf(house) : this.options.interior(place, building);
    this.forgetRoom();
    this.park(building.door);
    this.inside = interior ? { place, building, interior, visit: house !== null } : null;
    if (this.inside) this.brawl.reset();
    this.clerks.forEach((clerk) => clerk.destroy());
    this.clerks = [];
    const old = this.children.getByName('room');
    old?.destroy();
    if (interior) {
      const { w, h, door } = interior;
      this.paint('room', w * TILE, h * TILE, (c) => drawRoom(c, interior));
      this.dim.setSize(w * TILE, h * TILE).setOrigin(0);
      this.add
        .image(ROOM_X * TILE, 0, 'room')
        .setOrigin(0)
        .setDepth(1)
        .setName('room');
      const [x, y] = centre({ x: ROOM_X + door.x, y: door.y });
      this.player.sprite.setPosition(x, y);
      this.player.facing = 1;
      this.player.show(false);
    } else {
      const [x, y] = centre(building.door);
      this.player.sprite.setPosition(x, y);
    }
    this.fitCamera();
    this.cameras.main.centerOn(this.player.sprite.x, this.player.sprite.y);
  }
  /** Into somebody else's home. For the rest of the game the player is still out in the street. */
  private visit(house: Building): void {
    const plan = packRoomOf(house);
    if (!plan || this.pursuit || this.driving || this.brawl.angry() > 0) return;
    this.leave();
    this.enter({ ...house, id: 'home' }, plan);
    if (this.view) this.show(this.view);
    const who = this.clerkAt(this.inside!.building, 0);
    const { inside } = this;
    const unwelcome = house.look % 3 === 0 || this.options.wronged(who);
    const say = (about: StreetWords): void => {
      const host = this.clerks[0];
      if (this.inside === inside && host) {
        this.others.say('clerk', this.options.words(about), host);
      }
    };
    this.time.delayedCall(700, () => say(unwelcome ? 'trespass' : 'home'));
    if (!unwelcome) return;
    // Whoever stays anyway is shown the way out.
    this.time.delayedCall(6000, () => {
      if (this.inside !== inside) return;
      say('trespass');
      this.behind = who;
    });
  }
  /** Back out to the pavement in front of the door. */
  private exit(): void {
    const { inside } = this;
    if (!inside) return;
    this.forgetRoom();
    this.inside = null;
    this.children.getByName('room')?.destroy();
    this.clerks.forEach((clerk) => clerk.destroy());
    this.clerks = [];
    const [x, y] = centre(inside.building.door);
    this.player.path = [];
    this.player.sprite.setPosition(x, y);
    this.player.facing = 0;
    this.fitCamera();
    this.cameras.main.centerOn(x, y);
    if (this.view) this.show(this.view);
    // The crowd was waiting wherever it was last seen.
    this.crowd.forEach((_, i) => this.bringBack(i));
    this.followOut(inside.building);
  }
  private walkable(x: number, y: number): boolean {
    return this.inside ? roomWalkable(this.inside.interior, x - ROOM_X, y) : isWalkable(x, y);
  }

  // -------------------------------------------------------------------- driving

  /** Leaves the car on the road nearest to a tile. */
  private park(near: Cell): void {
    this.driving = false;
    this.vehicle
      .setPosition(near.x * TILE + 8, (Math.floor(near.y / BLOCK_H) * BLOCK_H + 9) * TILE + 10)
      .setAngle(0)
      .setFlipX(false);
  }
  private getInOrOut(): void {
    if (!this.view?.car) return;
    if (this.inside) {
      this.options.onNote('Your car is outside. Leave the building first.');
      return;
    }
    if (this.driving) {
      this.driving = false;
      this.player.path = [];
      return;
    }
    const { sprite } = this.player;
    const dx = this.vehicle.x - sprite.x;
    const dy = this.vehicle.y - sprite.y;
    if (Math.hypot(dx, dy) > TILE * 7) {
      const way =
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : dy > 0 ? 'south' : 'north';
      const steps = Math.round(Math.hypot(dx, dy) / TILE);
      this.options.onNote(`Your car is about ${steps} steps ${way} of here.`);
      return;
    }
    this.player.path = [];
    this.driving = true;
    this.leave();
  }

  // ------------------------------------------------------- things in the room

  /** What a piece of furniture is good for just now, or null. */
  private usable(id: number): string | null {
    if (this.view?.shift) return id === this.task ? 'Lend a hand' : null;
    return this.view?.things.get(id) ?? null;
  }
  private forgetRoom(): void {
    this.toUse = -1;
    this.task = -1;
    this.thing = null;
    if (this.lying) this.player.sprite.setCrop();
    this.lying = null;
    this.usedBed = -1;
    this.dim.setVisible(false);
    this.taskMark.setVisible(false);
  }
  /** Something was bought, or the key to somewhere else: the room looks different now. */
  private refurnish(view: SceneView): void {
    if (!this.inside || this.riding) return;
    const { place, building, visit } = this.inside;
    if (view.place !== place || visit) return;
    const now = this.options.interior(place, building);
    if (now && now !== this.inside.interior) {
      const { x, y } = this.player.sprite;
      const { cell, facing } = this.player;
      this.enter(this.inside.building);
      // The room changed around the player, who has not moved.
      if (roomWalkable(now, cell.x - ROOM_X, cell.y)) {
        this.player.sprite.setPosition(x, y);
        this.player.facing = facing;
        this.player.show(false);
        this.cameras.main.centerOn(x, y);
      }
    }
    if (view.shift && this.task < 0) this.nextTask(view.shift.left);
    if (!view.shift) {
      this.task = -1;
      const cells =
        view.goalThing === null ? null : this.inside?.interior.fixtures[view.goalThing]?.cells;
      this.taskMark.setVisible(!!cells);
      if (cells) this.taskMark.setPosition(...this.over(cells));
    }
  }
  /** Into bed for the night, and next to it again in the morning. */
  private lieDown(view: SceneView): void {
    const { inside, player } = this;
    if (!inside) return;
    if (!view.sleeping) {
      if (this.lying) player.sprite.setPosition(this.lying.x, this.lying.y).setCrop();
      this.lying = null;
      this.dim.setVisible(false);
      return;
    }
    if (this.lying) return;
    const beds = inside.interior.fixtures.filter((f) => f.letter === 'B');
    const couch = inside.interior.fixtures.filter((f) => f.letter === 'O');
    const all = beds.length > 0 ? beds : couch;
    const bed = all.find((f) => f.id === this.usedBed) ?? all[0];
    this.dim.setVisible(true);
    if (!bed) return;
    player.path = [];
    this.lying = { x: player.sprite.x, y: player.sprite.y };
    const [x, y] = centre({ x: ROOM_X + bed.cells[0]!.x, y: bed.cells[0]!.y });
    player.sprite.setPosition(x, y + 3);
    player.facing = 0;
    player.show(false);
    // Under the blanket, up to the chin.
    player.sprite.setCrop(0, 0, TILE, 9);
  }
  private within(): Cell {
    const { cell } = this.player;
    return { x: cell.x - ROOM_X, y: cell.y };
  }
  useThing(id: number): void {
    const { inside } = this;
    const fixture = inside?.interior.fixtures[id];
    if (!inside || !fixture || !this.active) return;
    const from = this.within();
    const to = standFor(inside.interior, fixture, from);
    if (!to) return;
    this.toUse = id;
    const path = roomPath(inside.interior, from, to);
    this.player.path = path.map((c) => ({ x: c.x + ROOM_X, y: c.y }));
    if (path.length === 0) this.reached();
  }
  private reached(): void {
    const id = this.toUse;
    this.toUse = -1;
    const cell = this.inside?.interior.fixtures[id]?.cells[0];
    if (!cell || this.usable(id) === null) return;
    const [x, y] = centre({ x: cell.x + ROOM_X, y: cell.y });
    this.player.face(x - this.player.sprite.x, y - this.player.sprite.y);
    this.player.show(false);
    this.press(id);
  }
  private press(id: number): void {
    if (this.view?.shift) {
      this.brawl.flash(this.taskMark.x, this.taskMark.y + 10, 7, PALETTE.mint, 200);
      this.task = -1;
      this.taskMark.setVisible(false);
      this.options.onTask();
      return;
    }
    if (this.inside?.interior.fixtures[id]?.letter === 'B') this.usedBed = id;
    this.options.onThing(id);
  }
  /** Space indoors: the thing in reach, or else whoever is. */
  private useNear(): void {
    if (!this.active || (this.thing && this.thing.id === OUTLINE)) return;
    if (this.thing) this.press(this.thing.id);
    else if (this.near) this.use(this.near);
  }
  private nextTask(left: number): void {
    const { inside } = this;
    if (!inside || left <= 0) return;
    const from = this.within();
    const { interior } = inside;
    const places = interior.fixtures.filter(({ letter, cells }) => {
      const far = Math.abs(cells[0]!.x - from.x) + Math.abs(cells[0]!.y - from.y);
      return far > 2 && !'PLAt'.includes(letter);
    });
    for (let i = 0; i < 8 && places.length > 0; i++) {
      const [pick] = places.splice(Math.floor(Math.random() * places.length), 1);
      if (!standFor(interior, pick!, from)) continue;
      this.task = pick!.id;
      const [x, y] = this.over(pick!.cells);
      this.taskMark.setPosition(x, y).setVisible(true);
      return;
    }
  }
  /** Above the middle of a piece of furniture. */
  private over(cells: readonly Cell[]): [number, number] {
    const xs = cells.map((c) => c.x);
    const middle = (Math.min(...xs) + Math.max(...xs) + 1) / 2;
    return [(ROOM_X + middle) * TILE, Math.min(...cells.map((c) => c.y)) * TILE - 6];
  }
  private showThing(time: number): void {
    const { inside, thingHint } = this;
    this.thing = null;
    // On the mat by the door nothing is in reach yet, so that coming in never starts anything.
    const mat = inside?.interior.door;
    const here = this.within();
    const arriving = mat !== undefined && here.x === mat.x && here.y >= mat.y;
    if (inside && this.active && !this.lying && !arriving) {
      const { x, y } = this.player.sprite;
      let least = THING_REACH;
      for (const { id, cells } of inside.interior.fixtures) {
        const text = this.usable(id);
        if (text === null) continue;
        for (const cell of cells) {
          const left = (cell.x + ROOM_X) * TILE;
          const top = cell.y * TILE;
          const gap = Math.hypot(
            Math.max(left - x, 0, x - left - TILE),
            Math.max(top - y, 0, y - top - TILE),
          );
          if (gap >= least) continue;
          least = gap;
          this.thing = { id, text, x: left + TILE / 2, y: top - 9 };
        }
      }
    }
    if (inside && this.active && !this.thing && !arriving) {
      const { x, y } = this.within();
      const gap = inside.interior.empty.find(
        (cell) =>
          OUTLINES[cell.letter] !== undefined && Math.abs(cell.x - x) + Math.abs(cell.y - y) <= 1,
      );
      if (gap) {
        const [gx, gy] = centre({ x: gap.x + ROOM_X, y: gap.y });
        this.thing = { id: OUTLINE, text: OUTLINES[gap.letter]!, x: gx, y: gy - 17 };
      }
    }
    if (this.taskMark.visible && !this.options.reducedMotion) {
      this.taskMark.setAlpha(0.75 + Math.sin(time / 160) * 0.25);
    }
    thingHint.setVisible(this.thing !== null);
    if (!this.thing) return;
    const text =
      this.options.touch || this.thing.id === OUTLINE
        ? this.thing.text
        : `Space  ${this.thing.text}`;
    if (thingHint.text !== text) thingHint.setText(text);
    thingHint.setScale(Math.min(1, (this.options.touch ? 13 : 11) / (7 * this.cameras.main.zoom)));
    // Never off the edge of the room, and never over the player's own head.
    const half = thingHint.displayWidth / 2;
    const right = (ROOM_X + inside!.interior.w) * TILE;
    const under = this.player.sprite.y < this.thing.y + 14;
    thingHint
      .setOrigin(0.5, under ? 0 : 1)
      .setPosition(
        Math.max(ROOM_X * TILE + half, Math.min(right - half, this.thing.x)),
        under ? this.thing.y + 27 : this.thing.y,
      );
  }
  /** What the player holds, so that everybody can see it. */
  private drawHands(): void {
    const { hands, player } = this;
    hands.clear();
    const arm = this.view?.arm ?? 'fist';
    if (arm === 'fist' || this.driving || this.lying || !player.sprite.visible) return;
    const { x, y } = player.sprite;
    const [dx, dy] =
      player.facing === 2 ? [player.flip ? -1 : 1, 0] : [0, player.facing === 1 ? -1 : 1];
    const long = { bat: 11, handgun: 5, shotgun: 10, rifle: 13 }[arm];
    const [hx, hy] = [x + (dy === 0 ? dx * 4 : 5), y - 3];
    hands.lineStyle(arm === 'bat' ? 2.4 : 1.8, color(arm === 'bat' ? PALETTE.clay : PALETTE.ink));
    hands.lineBetween(hx, hy, hx + dx * long, hy + dy * long - (arm === 'bat' ? 4 : 0));
    hands.setDepth(player.sprite.depth + (dy < 0 ? -0.0001 : 0.0001));
  }
  /** The same words for the same room on every computer. A cell is not the front desk. */
  private get roomName(): string | null {
    if (!this.inside) return null;
    const { x, y } = this.inside.building;
    return `${this.inside.place} ${x} ${y}${this.view?.jailed ? ' cell' : ''}`;
  }
  self(): Spot | null {
    // Halfway across town on a bus there is nowhere to be seen.
    if (!this.ready || this.riding) return null;
    const { sprite, facing, flip } = this.player;
    const car = this.driving && this.view?.car ? carKey(this.view.car) : null;
    return {
      ...{ x: Math.round(sprite.x), y: Math.round(sprite.y), face: facing, flip, car },
      ...{ room: this.roomName, asleep: this.view?.sleeping ?? false },
    };
  }
  say(id: string | null, text: string): void {
    if (this.ready) this.others.say(id ?? '', text, id === null ? this.player.sprite : null);
  }
  // ------------------------------------------------- what passers-by say
  private nextWords = 4;
  private angryNow = 0;
  /** Who runs out of the shop behind the player. */
  private behind: number | null = null;
  /** Residents who have already made a scene about it today. */
  private readonly settled = new Set<number>();
  private speak(index: number, about: StreetWords): void {
    const walker = this.crowd[index];
    if (!walker?.sprite.visible || this.inside) return;
    this.others.say(`npc${index}`, this.options.words(about), walker.sprite);
  }
  provoke(who: number | null): void {
    if (!this.ready) return;
    if (this.inside) {
      const clerk = this.clerks[0];
      this.behind = who ?? this.clerkAt(this.inside.building, 0);
      if (clerk) this.others.say('clerk', this.options.words('clerk'), clerk);
      return;
    }
    const index = who === null ? -1 : this.who.indexOf(who);
    if (index < 0) return;
    this.settled.add(this.who[index]!);
    this.brawl.provoke(index);
    this.speak(index, 'angry');
  }
  /** Out of the door a moment after the player. */
  private followOut(building: Place): void {
    const who = this.behind;
    this.behind = null;
    if (who === null) return;
    const walker = this.crowd[0]!;
    this.who[0] = who;
    this.settled.add(who);
    walker.sprite.setTexture(`crowd_${faceOf(who)}`).setVisible(true);
    walker.path = [];
    const { x, y } = building.door;
    const beside = [x - 2, x + 2, x - 1, x + 1].find((at) => isWalkable(at, y)) ?? x;
    walker.sprite.setPosition(...centre({ x: beside, y }));
    this.brawl.provoke(0);
    this.speak(0, 'clerk');
  }
  answer(text: string): void {
    if (!this.ready || this.inside) return;
    const { x, y } = this.player.sprite;
    const near = this.crowd
      .map(({ sprite }, i) => ({ i, sprite, gap: Math.hypot(sprite.x - x, sprite.y - y) }))
      .filter(({ i, sprite, gap }) => sprite.visible && gap < 80 && !this.brawl.holds(i))
      .sort((a, b) => a.gap - b.gap)[0];
    if (!near) return;
    const about = /\b(hi|hey|hello|yo|morning|howdy)\b/i.test(text)
      ? 'hello'
      : /\bsorry\b/i.test(text)
        ? 'sorry'
        : text.includes('?')
          ? 'question'
          : 'reply';
    this.time.delayedCall(900, () => this.speak(near.i, about));
  }
  standAt(cell: Cell): void {
    this.leave();
    if (this.inside) this.exit();
    this.player.path = [];
    this.player.sprite.setPosition(...centre(cell));
    this.cameras.main.centerOn(this.player.sprite.x, this.player.sprite.y);
  }
  angry(): number {
    return this.ready ? this.brawl.angry() : 0;
  }
  /** Bubbles stay over the heads they came from, and now and then somebody has something to say. */
  private chatter(seconds: number): void {
    this.crowd.forEach(({ sprite }, i) => this.others.follow(`npc${i}`, sprite.x, sprite.y));
    const angry = this.brawl.angry();
    if (angry !== this.angryNow) {
      this.angryNow = angry;
      this.options.onFight(angry);
    }
    if (this.inside || !this.active || this.driving || this.pursuit) return;
    const { x, y } = this.player.sprite;
    this.nextWords -= seconds;
    if (this.nextWords > 0) return;
    this.nextWords = 1.5;
    const close = this.crowd.flatMap(({ sprite }, i) =>
      sprite.visible && !this.brawl.holds(i) && Math.hypot(sprite.x - x, sprite.y - y) < 120
        ? [i]
        : [],
    );
    const angryOne = close.find(
      (i) =>
        !this.settled.has(this.who[i]!) &&
        Math.hypot(this.crowd[i]!.sprite.x - x, this.crowd[i]!.sprite.y - y) < 70 &&
        this.options.wronged(this.who[i]!),
    );
    if (angryOne !== undefined && angry === 0) {
      this.settled.add(this.who[angryOne]!);
      this.speak(angryOne, 'wronged');
      // Some only shout.
      if (Math.random() < 0.6) this.brawl.provoke(angryOne);
      return;
    }
    if (angry > 0 || close.length === 0 || Math.random() < 0.6) return;
    this.speak(close[Math.floor(Math.random() * close.length)]!, 'chat');
    this.nextWords = 6;
  }

  seen(): ReturnType<City['seen']> {
    return this.ready ? this.others.visible() : [];
  }
  room(): ReturnType<City['room']> {
    if (!this.inside) return null;
    return { place: this.inside.place, ...this.within(), thing: this.thing?.text ?? null };
  }

  // ------------------------------------------------------------ within reach

  /** The closest person or car the player could do something with. */
  private lookForNear(): Near | null {
    const run = (): void => this.grabOrLeave();
    if (this.pursuit && !this.driving) {
      const mine = this.vehicle;
      if (this.view?.car) {
        return mine.visible && this.gapTo(mine, mine.angle % 180 !== 0) < CAR_REACH
          ? { ...{ text: 'Get in', x: mine.x, top: mine.y - 12, bottom: mine.y + 12 }, run }
          : null;
      }
      const car = this.reachableCar();
      if (!car) return null;
      const { x, y } = car.sprite;
      return { ...{ text: 'Take the car', x, top: y - 12, bottom: y + 12 }, run };
    }
    if (!this.active || this.riding || this.pursuit || this.driving) return null;
    if (this.view?.shift) return null;
    const { inside } = this;
    const { x, y } = this.player.sprite;
    let best: Near | null = null;
    let least = Infinity;
    const closer = (gap: number, reach: number): boolean => {
      if (gap > reach || gap >= least) return false;
      least = gap;
      return true;
    };
    const talk = inside ? TALK_REACH_INSIDE : TALK_REACH;
    const other = this.others.near(x, y, TALK_REACH);
    if (other && closer(Math.hypot(other.x - x, other.y - y), TALK_REACH)) {
      const run = (): void => this.options.onOther(other.id);
      best = { text: 'Chat', x: other.x, top: other.y - 15, bottom: other.y + 14, run };
    }
    type Spot = Pick<Near, 'x' | 'top' | 'bottom'>;
    const person = (sprite: Phaser.GameObjects.Sprite, name = 0): Spot => ({
      x: sprite.x,
      top: sprite.y - 15,
      bottom: sprite.y + 6 + name,
    });
    const vehicle = (car: { x: number; y: number }, upright: boolean): Spot => {
      const half = (upright ? CAR_LONG : CAR_WIDE) + 2;
      return { x: car.x, top: car.y - half, bottom: car.y + half };
    };
    for (const [id, { sprite, label }] of this.people) {
      if (sprite.visible && closer(Math.hypot(sprite.x - x, sprite.y - y), talk)) {
        const run = (): void => this.options.onTalk(id);
        best = { text: `Talk to ${label.text}`, ...person(sprite, label.displayHeight), run };
      }
    }
    if (inside) {
      for (const [i, clerk] of this.clerks.entries()) {
        if (clerk.visible && closer(Math.hypot(clerk.x - x, clerk.y - y), talk)) {
          const run = (): void => this.options.onStranger(this.clerkAt(inside.building, i));
          best = { text: 'Talk', ...person(clerk), run };
        }
      }
      if (inside.place !== 'car_lot') return best;
      for (const at of SHOW_CARS) {
        const car = { x: (ROOM_X + at) * TILE, y: 6 * TILE };
        if (closer(this.gapTo(car, false), CAR_REACH)) {
          const run = (): void => this.options.onShowroom();
          best = { text: 'Look at the cars', ...vehicle(car, false), run };
        }
      }
      return best;
    }
    for (const [i, { sprite }] of this.crowd.entries()) {
      if (sprite.visible && closer(Math.hypot(sprite.x - x, sprite.y - y), talk)) {
        best = { text: 'Talk', ...person(sprite), run: () => this.meet(i) };
      }
    }
    for (const car of this.cars) {
      const { sprite, def, parked, vertical, speed, held, waited } = car;
      if (!sprite.visible) continue;
      const still = parked || speed === 0 || held || waited > 0;
      const upright = parked || vertical;
      if (closer(this.gapTo(sprite, upright), still ? CAR_REACH : MOVING_REACH)) {
        best = { text: def.name, ...vehicle(sprite, upright), run: () => this.lookAt(car) };
      }
    }
    const mine = this.vehicle;
    const upright = mine.angle % 180 !== 0;
    if (mine.visible && closer(this.gapTo(mine, upright), CAR_REACH)) {
      best = { text: 'Get in', ...vehicle(mine, upright), run: () => this.getInOrOut() };
    }
    const { bench } = this.view ?? { bench: null };
    if (!best && bench && this.atPlace === this.spot.id && this.spot.shape === 'open') {
      best = { text: bench, x, top: y + 9, bottom: y + 9, run: () => this.options.onThing(-1) };
    }
    return best;
  }
  /** From the player to the side of a car. */
  private gapTo(car: { x: number; y: number }, upright: boolean): number {
    const { sprite } = this.player;
    const dx = Math.abs(car.x - sprite.x) - (upright ? CAR_WIDE : CAR_LONG);
    const dy = Math.abs(car.y - sprite.y) - (upright ? CAR_LONG : CAR_WIDE);
    return Math.hypot(Math.max(0, dx), Math.max(0, dy));
  }
  private showNear(): void {
    this.near = this.lookForNear();
    const { near, hint } = this;
    hint.setVisible(near !== null);
    if (!near) return;
    const text = this.options.touch ? near.text : `E  ${near.text}`;
    if (hint.text !== text) hint.setText(text);
    // The same small size on screen however close the camera is. Fingers need a little more.
    hint.setScale(Math.min(1, (this.options.touch ? 12 : 9) / (7 * this.cameras.main.zoom)));
    const under = this.player.sprite.y < (near.top + near.bottom) / 2 - 3;
    hint.setOrigin(0.5, under ? 0 : 1).setPosition(near.x, under ? near.bottom : near.top);
  }
  private interact(): void {
    const near = this.lookForNear();
    if (near) this.use(near);
    else if (this.inside) this.useNear();
    else if (this.view?.car) this.getInOrOut();
    else this.options.onNote('Walk up to somebody, a car or a door first.');
  }
  private use(near: Near): void {
    // Whoever stops to talk is not on the way somewhere any more.
    this.player.path = [];
    this.destination = null;
    near.run();
  }
  /** Someone in the street stops, turns to the player and waits until they are done. */
  private meet(index: number): void {
    const walker = this.crowd[index]!;
    walker.path = [];
    walker.face(this.player.sprite.x - walker.sprite.x, this.player.sprite.y - walker.sprite.y);
    walker.show(false);
    this.talking = index;
    this.options.onStranger(this.who[index]!);
  }
  private lookAt(car: Car): void {
    if (!car.parked) {
      if (car.speed !== 0) car.cruise = car.speed;
      car.speed = 0;
      car.wait = 1.2;
    }
    this.options.onCar(car.def.id);
  }
  private get pace(): number {
    const { car, health } = this.view ?? { car: null, health: 100 };
    if (this.driving && car) return DRIVE_SPEED * car.speed;
    return WALK_SPEED * (this.pursuit ? Math.min(1, 0.82 + (health ?? 100) / 400) : 1);
  }
  /** Keeps the car under the player, turned the way they went. */
  private showVehicle(from: { x: number; y: number }): void {
    const { sprite } = this.player;
    this.vehicle.setVisible(this.view?.car != null && !this.inside);
    sprite.setVisible(!this.driving);
    if (this.driving) {
      aim(this.vehicle, sprite.x - from.x, sprite.y - from.y);
      this.vehicle.setPosition(sprite.x, sprite.y);
    }
    this.vehicle.setDepth(10 + this.vehicle.y / 1000);
  }

  // -------------------------------------------------------------- the police

  attack(): void {
    // The round button on phones does what Space does.
    if (this.ready && this.inside) {
      this.useNear();
      return;
    }
    if (!this.ready || this.inside || this.driving || this.riding) return;
    if (!(this.active || this.pursuit || this.warning)) return;
    this.brawl.attack(this.view?.arm ?? 'fist');
  }
  private chasing(): Pursuit | null {
    return this.pursuit;
  }
  private hurtOfficer(index: number, damage: number, dx: number, dy: number): void {
    if (this.pursuit) {
      this.pursuit.hurt(index, damage, dx, dy);
      return;
    }
    // Hands up is no longer on offer.
    if (!this.warning) return;
    this.options.onAlarm(null);
    this.options.onAlarmEnd('run');
    this.chasing()?.hurt(index, damage, dx, dy);
  }

  /** Out in the street, standing, with nothing else going on. */
  private takeToStreet(): void {
    if (this.inside) this.exit();
    this.leave();
    this.destination = null;
    this.player.path = [];
    this.driving = this.view?.car != null;
  }

  alarm(armed: boolean): void {
    if (this.pursuit) return;
    const officers = this.warning?.officers ?? [];
    this.takeToStreet();
    this.warning = { left: ALARM_SECONDS, armed, still: false, officers };
    while (officers.length < 2) officers.push(this.newOfficer(7, 10));
    this.options.onAlarm(ALARM_SECONDS);
  }

  standDown(): void {
    const officers = this.warning?.officers ?? [];
    this.pursuit?.destroy();
    for (const { walker, car } of officers) {
      walker.sprite.destroy();
      car?.destroy();
    }
    if (this.warning) this.options.onAlarm(null);
    if (this.pursuit) this.options.onChase(null);
    this.warning = null;
    this.pursuit = null;
    this.torches.clear();
  }

  private warn(seconds: number): void {
    const { warning, player } = this;
    if (!warning) return;
    const before = Math.ceil(warning.left);
    warning.left -= seconds;
    for (const { walker, car } of warning.officers) {
      const { x, y } = walker.sprite;
      const gap = Math.hypot(player.sprite.x - x, player.sprite.y - y);
      walker.face(player.sprite.x - x, player.sprite.y - y);
      // They close in at the pace that has them arrive as the time runs out.
      if (gap > 22 && !car) {
        if (walker.path.length === 0) walker.path = findPath(walker.cell, player.cell);
        walker.speed = (gap - 20) / Math.max(warning.left, 0.5);
        walker.follow(seconds);
      } else walker.show(false);
    }
    const pressed = Object.values(this.keys).some((key) => key.isDown);
    // A key that was already down when they arrived is not a decision: it has to be let go first.
    warning.still ||= !pressed;
    const running = (pressed && warning.still) || player.path.length > 0;
    if (running || warning.left <= 0) {
      this.options.onAlarm(null);
      this.options.onAlarmEnd(running ? 'run' : 'still');
      return;
    }
    if (Math.ceil(warning.left) !== before) this.options.onAlarm(Math.ceil(warning.left));
  }

  /** Police lights, and after dark their torches, on whoever is after the player. */
  private drawTorches(time: number): void {
    this.torches.clear();
    const officers = this.warning?.officers ?? this.pursuit?.officers;
    if (!officers) return;
    const hour = this.view?.hour ?? 12;
    const dark = hour >= 19 || hour < 6;
    const { sprite } = this.player;
    const still = this.options.reducedMotion;
    for (const [i, { walker }] of officers.entries()) {
      const { x, y } = walker.sprite;
      const red = still || (Math.floor(time / 350) + i) % 2 === 0;
      this.torches.fillStyle(color(red ? PALETTE.rose : PALETTE.sky), 0.28);
      this.torches.fillCircle(x, y - 6, 20);
      if (!dark) continue;
      const to = Math.atan2(sprite.y - y, sprite.x - x);
      const sweep = to + (still ? 0 : Math.sin(time / 260 + i * 2) * 0.12);
      this.torches.fillStyle(color(PALETTE.canary), 0.3);
      this.torches.slice(x, y - 6, 100, sweep - 0.26, sweep + 0.26, false);
      this.torches.fillPath();
    }
  }

  chase(): void {
    const waiting = this.warning?.officers ?? [];
    this.warning = null;
    this.takeToStreet();
    this.pursuit = new Pursuit(
      {
        scene: this,
        player: () => this.player,
        driving: () => this.driving,
        pace: () => (this.driving ? DRIVE_SPEED : WALK_SPEED),
        stars: () => Math.max(1, this.view?.stars ?? 1),
        dark: () => (this.view?.hour ?? 12) >= 19 || (this.view?.hour ?? 12) < 6,
        tracer: (x1, y1, x2, y2) => this.brawl.tracer(x1, y1, x2, y2),
        newOfficer: (least, most) => this.newOfficer(least, most),
        around: (cell) => this.spotNear(cell, 2, 12),
        onChase: (view) => this.options.onChase(view),
        onShot: () => this.options.onShot(),
        onStruck: () => this.options.onStruck('bullet'),
        onWreck: () => this.wreck(),
        onEnd: (away) => this.endChase(away),
      },
      waiting,
    );
  }
  private newOfficer(least: number, most: number): Officer {
    const [x, y] = centre(this.spotNear(this.player.cell, least, most));
    const sprite = this.add.sprite(x, y, 'officer', 0).setOrigin(0.5, 0.75);
    const car = this.driving ? this.add.image(x, y, 'car_police') : null;
    sprite.setVisible(car === null);
    const health = officerHealth(this.view?.stars ?? 1);
    return { walker: new Walker(sprite, 0), car, health, dazed: 0, wait: 1, aim: null };
  }
  /** E with the police behind: into the nearest car, whoever it belongs to, or out of this one. */
  private grabOrLeave(): void {
    if (this.driving) {
      this.driving = false;
      return;
    }
    if (this.view?.car && this.gapTo(this.vehicle, this.vehicle.angle % 180 !== 0) < CAR_REACH) {
      this.driving = true;
      return;
    }
    const car = this.reachableCar();
    if (!car || this.view?.car) return;
    car.speed = 0;
    this.options.onGrab(car.def.id);
  }
  private reachableCar(): Car | null {
    let best: Car | null = null;
    let least: number = CAR_REACH + 6;
    for (const car of this.cars) {
      if (!car.sprite.visible) continue;
      const gap = this.gapTo(car.sprite, car.parked || car.vertical);
      if (gap >= least) continue;
      least = gap;
      best = car;
    }
    return best;
  }
  private wreck(): void {
    const { x, y } = this.vehicle;
    this.driving = false;
    for (let i = 0; i < 5; i++) {
      this.brawl.flash(
        x + i * 6 - 12,
        y - (i % 2) * 8,
        9 - i,
        i % 2 ? PALETTE.gold : PALETTE.orange,
        500,
      );
    }
    this.cameras.main.shake(260, 0.012);
    this.options.onWreck();
  }
  private endChase(away: boolean): void {
    this.torches.clear();
    this.pursuit?.destroy();
    this.pursuit = null;
    this.player.path = [];
    this.options.onChase(null);
    this.options.onChaseEnd(away);
  }

  private tapped(x: number, y: number): void {
    if (this.near && this.hint.visible && this.hint.getBounds().contains(x, y)) {
      this.use(this.near);
      return;
    }
    const near = (sprite: Phaser.GameObjects.Sprite): boolean =>
      sprite.visible && Math.abs(sprite.x - x) < 11 && y > sprite.y - 18 && y < sprite.y + 14;
    const { pursuit } = this;
    const other = pursuit ? null : this.others.near(x, y + 4, 12);
    if (other) {
      this.options.onOther(other.id);
      return;
    }
    for (const [id, person] of this.people) {
      if (!pursuit && near(person.sprite)) {
        this.options.onTalk(id);
        return;
      }
    }
    const cell = { x: Math.floor(x / TILE), y: Math.floor(y / TILE) };
    if (this.inside) {
      if (this.thing && this.thingHint.visible && this.thingHint.getBounds().contains(x, y)) {
        this.useNear();
        return;
      }
      const clerk = this.clerks.findIndex(near);
      if (clerk >= 0) {
        this.options.onStranger(this.clerkAt(this.inside.building, clerk));
        return;
      }
      const shift = (c: Cell, by: number): Cell => ({ x: c.x + by, y: c.y });
      if (this.inside.building.id === 'car_lot' && (cell.y === 5 || cell.y === 6)) {
        this.options.onShowroom();
        return;
      }
      // Furniture is taller than its tile, so the one below counts as well.
      const touched = this.inside.interior.fixtures.find(
        ({ id, cells }) =>
          this.usable(id) !== null &&
          cells.some((c) => c.x + ROOM_X === cell.x && (c.y === cell.y || c.y === cell.y + 1)),
      );
      if (touched) {
        this.useThing(touched.id);
        return;
      }
      this.toUse = -1;
      const from = shift(this.player.cell, -ROOM_X);
      this.player.path = roomPath(this.inside.interior, from, shift(cell, -ROOM_X)).map((c) =>
        shift(c, ROOM_X),
      );
      return;
    }
    if (!pursuit) {
      const index = this.crowd.findIndex((w) => near(w.sprite) && this.closeTo(w.sprite));
      if (index >= 0 && !this.brawl.holds(index)) {
        this.meet(index);
        return;
      }
      const over = (car: Phaser.GameObjects.Image): boolean =>
        car.visible && Math.abs(car.x - x) < 18 && Math.abs(car.y - y) < 18 && this.closeTo(car);
      if (over(this.vehicle)) {
        this.getInOrOut();
        return;
      }
      const car = this.cars.find(({ sprite }) => over(sprite));
      if (car && !this.driving) {
        this.lookAt(car);
        return;
      }
    }
    const hit = blockAt(cell.x, cell.y)?.buildings.find(
      (b) => cell.x >= b.x && cell.x < b.x + b.w && cell.y >= b.y - 1 && cell.y <= b.y + b.h,
    );
    if (hit?.id && !pursuit) this.walkTo(hit.id, hit as Place);
    else if (hit?.lot && hit.lot === this.home && !pursuit) this.walkTo('home');
    else {
      const path = findPath(this.player.cell, hit ? hit.door : cell);
      if (path.length === 0) return;
      this.destination = null;
      this.player.path = path;
      this.calling = hit ?? null;
      this.leave();
    }
  }
  private closeTo(thing: { x: number; y: number }): boolean {
    const { sprite } = this.player;
    return Math.hypot(thing.x - sprite.x, thing.y - sprite.y) < TILE * 6;
  }
  /** The same person is always behind the same counter. */
  private clerkAt({ x, y, door }: Place, index: number): number {
    const first = Math.max(0, DISTRICT_NAMES.indexOf(districtAt(door))) * NEIGHBORS;
    return first + ((x * 31 + y * 17 + index * 7) % NEIGHBORS);
  }

  walkTo(place: PlaceId, wanted?: Place): void {
    if (!this.ready || this.riding || this.pursuit) return;
    if (this.inside) {
      if (this.inside.place === place && !wanted) return;
      this.leave();
      this.exit();
    }
    const { cell } = this.player;
    const building = wanted ?? nearest(place, cell, this.home);
    this.destination = building;
    const { door } = building;
    if (cell.x === door.x && cell.y === door.y) {
      this.arrive(building);
      return;
    }
    const path = findPath(cell, door);
    this.leave();
    if (this.view?.car && path.length > 8) this.driving = true;
    if (path.length === 0 || path.length > (this.driving ? DRIVE_TILES : RIDE_TILES))
      this.ride(building);
    else this.player.path = path;
  }
  /** Across town by bus: a short fade instead of a minute of walking. */
  private ride(building: Place): void {
    const { main } = this.cameras;
    this.player.path = [];
    if (this.options.reducedMotion) {
      this.arrive(building);
      return;
    }
    this.riding = true;
    main.fadeOut(220, 20, 18, 31);
    main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.riding = false;
      this.arrive(building);
      this.options.onNote('Too far to walk, so you took the bus.');
      main.fadeIn(260, 20, 18, 31);
    });
  }

  private leave(): void {
    if (this.atPlace === null) return;
    this.atPlace = null;
    this.options.onLeave();
  }
  private arrive(building: Place): void {
    this.destination = null;
    this.player.path = [];
    this.atPlace = building.id;
    const { cell } = this.player;
    const here = this.inside ? null : buildingAt(cell.x, cell.y, this.home);
    if (building.shape === 'open' && here?.x === building.x && here.y === building.y) {
      // Already on its grass: whoever walks into the park stays where they walked in.
      this.spot = building;
      if (this.driving) this.park(building.door);
    } else this.enter(building);
    this.options.onArrive(building.id);
  }

  position(): Cell {
    return this.inside ? this.inside.building.door : this.player.cell;
  }
  /** The closest building of the kind the goal asks for, worked out again only after a walk. */
  private towards(place: PlaceId): Place {
    const { x, y } = this.position();
    if (this.goal?.place !== place || Math.abs(this.goal.x - x) + Math.abs(this.goal.y - y) > 12) {
      this.goal = { place, x, y, building: nearest(place, { x, y }, this.home) };
    }
    return place === 'home' ? placeInfo('home', this.home) : this.goal.building;
  }
  /** The house the player tapped, to go in once they are there. */
  private calling: Building | null = null;
  private lookAround(): void {
    const name = districtAt(this.position());
    if (name === this.district || name === '') return;
    this.district = name;
    this.options.onDistrict(name);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active && this.destination === null && this.ready) this.player.path = [];
  }
  isWalking(): boolean {
    return this.ready && (this.riding || this.player.path.length > 0);
  }
  stopWalk(): boolean {
    if (this.player.path.length === 0 || this.pursuit || this.riding) return false;
    this.player.path = [];
    this.player.show(false);
    this.destination = null;
    this.calling = null;
    this.toUse = -1;
    return true;
  }
  skipWalk(): void {
    const end = this.player.path.at(-1);
    if (!end || !this.destination || this.pursuit || this.riding) return;
    this.player.sprite.setPosition(...centre(end));
    this.cameras.main.centerOn(this.player.sprite.x, this.player.sprite.y);
    this.arrive(this.destination);
  }

  // ------------------------------------------------------- crowd and traffic

  /** A pavement tile some way from a spot. Cosmetic only, so it does not use the game's seed. */
  private spotNear(from: Cell, least: number, most: number): Cell {
    for (let tries = 0; tries < 40; tries++) {
      const row = Math.floor(from.y / BLOCK_H) + Phaser.Math.Between(-1, 1);
      const cell = {
        x: from.x + Phaser.Math.Between(least, most) * (Math.random() < 0.5 ? -1 : 1),
        y: row * BLOCK_H + (Math.random() < 0.5 ? 8 : 1),
      };
      if (cell.y > 1 && isWalkable(cell.x, cell.y)) return cell;
    }
    return from;
  }
  /** One of the people who live around here, and is not already in the street. */
  private someoneFrom(cell: Cell): number {
    const first = Math.max(0, DISTRICT_NAMES.indexOf(districtAt(cell))) * NEIGHBORS;
    let who = first + Phaser.Math.Between(0, NEIGHBORS - 1);
    for (let i = 0; i < NEIGHBORS && this.who.includes(who); i++) {
      who = first + ((who - first + 1) % NEIGHBORS);
    }
    return who;
  }
  /** Someone who has wandered out of sight is replaced by someone about to come into it. */
  private bringBack(index: number): void {
    const walker = this.crowd[index]!;
    const { cell } = this.player;
    const gap = Math.abs(walker.cell.x - cell.x) + Math.abs(walker.cell.y - cell.y) * 1.5;
    if (gap < 46) return;
    const spot = this.spotNear(cell, 12, 26);
    const [x, y] = centre(spot);
    this.who[index] = this.someoneFrom(spot);
    walker.sprite.setTexture(`crowd_${faceOf(this.who[index])}`);
    walker.sprite.setPosition(x, y);
    walker.path = [];
  }
  private sendCar(car: Car, near: Cell, anywhere: boolean): void {
    if (car.parked || car.vertical) {
      this.sendSideCar(car, near, anywhere);
      return;
    }
    const row = Math.max(
      0,
      Math.min(ROWS - 2, Math.floor(near.y / BLOCK_H) + Phaser.Math.Between(-1, 1)),
    );
    car.held = false;
    const right = Math.random() < 0.5;
    const reach = 34 * TILE;
    const at = anywhere ? Phaser.Math.Between(-reach, reach) : right ? -reach : reach;
    car.wait = 0;
    car.speed = Phaser.Math.Between(48, 80) * (right ? 1 : -1);
    car.sprite
      .setAngle(0)
      .setPosition(near.x * TILE + at, (row * BLOCK_H + 9) * TILE + (right ? 34 : 10))
      .setFlipX(!right);
  }

  /** Side streets are four tiles wide: the curb on the left, then a lane each way. */
  private sendSideCar(car: Car, near: Cell, anywhere: boolean): void {
    const k = this.cars.indexOf(car) - CARS;
    const col =
      Math.floor(near.x / BLOCK_W) + (car.parked ? (k % 3) - 1 : Phaser.Math.Between(-1, 1));
    const left = (Math.max(0, Math.min(COLS - 1, col)) * BLOCK_W + 20) * TILE;
    car.wait = 0;
    car.held = false;
    car.waited = 0;
    if (car.parked) {
      const line = Math.floor(near.y / BLOCK_H) + (Math.floor(k / 3) % 3) - 1;
      const row = Math.max(0, Math.min(ROWS - 1, line)) * BLOCK_H + 5;
      car.speed = 0;
      car.sprite
        .setFlipX(false)
        .setAngle(90)
        .setPosition(left + 16, row * TILE);
      return;
    }
    const down = k % 2 === 0;
    const x = left + (down ? 1.75 : 3.1) * TILE;
    const reach = 25 * TILE;
    // Spread out to begin with; later ones come in from the far end.
    let y =
      near.y * TILE +
      (anywhere ? (((k * 3) % SIDE_CARS) / SIDE_CARS) * 2 * reach - reach : down ? -reach : reach);
    const taken = (): boolean =>
      this.cars.some(
        (other) =>
          other !== car &&
          other.vertical &&
          other.sprite.x === x &&
          Math.abs(other.sprite.y - y) < 3 * TILE,
      );
    for (let tries = 0; tries < SIDE_CARS && taken(); tries++) y += (down ? -3 : 3) * TILE;
    car.speed = down ? SIDE_SPEED : -SIDE_SPEED;
    car.sprite
      .setFlipX(false)
      .setAngle(down ? 90 : -90)
      .setPosition(x, y);
  }

  /**
   * The side streets give way before a crossing that has something coming, and keep their distance
   * from the car ahead.
   */
  private givesWay(car: Car, seconds: number): boolean {
    const way = Math.sign(car.speed);
    const { x, y } = car.sprite;
    const queued = this.cars.some((other) => {
      const ahead = (other.sprite.y - y) * way;
      return other !== car && other.vertical && other.sprite.x === x && ahead > 0 && ahead < 40;
    });
    if (queued) return true;
    const front = y + way * 16;
    const next = front + car.speed * seconds;
    const top = (Math.floor(next / (BLOCK_H * TILE)) * BLOCK_H + 9) * TILE;
    const within = (at: number): boolean => at >= top && at <= top + 3 * TILE;
    // One that is already in the crossing gets out of it.
    if (!within(next) || within(front)) return false;
    return this.cars.some((other) => {
      if (other.vertical || other.parked || !other.sprite.visible) return false;
      if (Math.abs(other.sprite.y - (top + 24)) > 30) return false;
      // How far it still has to come before it is level with this lane.
      const distance = (x - other.sprite.x) * (Math.sign(other.speed) || 1);
      return other.speed === 0 || other.held
        ? Math.abs(distance) < 34
        : distance > -30 && distance < 130;
    });
  }

  /**
   * The main roads go first, but not forever: they keep their distance from the car ahead, stop for
   * whoever is in the crossing, and let somebody out who has waited there for a while.
   */
  private keepsBack(car: Car): boolean {
    const way = Math.sign(car.speed);
    const { x, y } = car.sprite;
    let ahead: Car | null = null;
    let gap = 44;
    for (const other of this.cars) {
      if (other === car || other.vertical || other.parked || other.sprite.y !== y) continue;
      const distance = (other.sprite.x - x) * way;
      if (distance <= 0 || distance >= gap) continue;
      gap = distance;
      ahead = other;
    }
    car.held =
      (ahead !== null && (ahead.held || ahead.speed === 0)) ||
      this.cars.some((other) => {
        if (!other.vertical) return false;
        // In the crossing already, or waiting at its edge.
        const middle = (Math.floor(y / (BLOCK_H * TILE)) * BLOCK_H + 10.5) * TILE;
        const away = Math.abs(other.sprite.y - middle);
        if (away > (other.waited > PATIENCE ? 46 : 38)) return false;
        const left = (Math.floor(other.sprite.x / (BLOCK_W * TILE)) * BLOCK_W + 20) * TILE;
        // Far enough back that the other car sees the way as clear. Closer, and both wait forever.
        const line = way > 0 ? left + 6 : left + 72;
        const toLine = (line - (x + way * 18)) * way;
        return toLine >= 0 && toLine < 24;
      });
    return car.held || ahead !== null;
  }

  traffic(): Traffic {
    const { worldView, zoom } = this.cameras.main;
    const spot = ({ x, y }: { x: number; y: number }): { x: number; y: number } => ({ x, y });
    return {
      driving: this.driving,
      player: spot(this.player.sprite),
      vehicle: spot(this.vehicle),
      near: this.near?.text ?? null,
      people: this.crowd.flatMap(({ sprite }, i) =>
        sprite.visible
          ? [
              {
                ...{ ...spot(sprite), who: this.who[i]! },
                screenX: (sprite.x - worldView.x) * zoom,
                screenY: (sprite.y - worldView.y) * zoom,
              },
            ]
          : [],
      ),
      cars: this.cars.map(({ sprite, speed, parked }) => ({
        ...{ ...spot(sprite), speed, parked },
        screenX: (sprite.x - worldView.x) * zoom,
        screenY: (sprite.y - worldView.y) * zoom,
      })),
    };
  }

  // -------------------------------------------------------------------- state

  show(view: SceneView): void {
    const last = this.view;
    this.view = view;
    if (!this.ready) return;
    const shade = shadeAt(view.hour);
    const gloomy = view.weather === 'rain' ? 0.12 : 0;
    this.shadeRect.setFillStyle(
      gloomy > shade.alpha ? color(PALETTE.steel) : shade.tint,
      Math.max(shade.alpha, gloomy * 1.6),
    );
    if (view.car) this.vehicle.setTexture(carKey(view.car));
    else this.driving = false;
    if (view.car && last && !last.car && !this.inside) {
      // Just taken: the player is behind the wheel, and the owner's car is not there any more.
      this.driving = true;
      const taken = this.cars.find((car) => car.speed === 0 && this.closeTo(car.sprite));
      if (taken) taken.sprite.x = -1e4;
    }
    if (view.home?.lot !== last?.home?.lot) {
      this.homeSign?.destroy();
      this.homeSign = view.home ? this.sign(placeInfo('home', view.home.lot)) : null;
    }
    if (view.stores.join() !== (last?.stores.join() ?? '')) {
      // Bought or sold: the signs in the streets around change with it.
      for (const [block, made] of this.painted) {
        made.signs.forEach((sign) => sign.destroy());
        made.signs = this.signsOf(block);
      }
    }
    // The simulation moved the player: work, home, the hospital.
    if (
      this.player.path.length === 0 &&
      !this.riding &&
      !this.pursuit &&
      ((this.atPlace !== view.place && last?.place !== view.place) ||
        (last?.jailed ?? false) !== view.jailed)
    ) {
      this.atPlace = view.place;
      this.enter(nearest(view.place, this.player.cell, this.home));
    }
    if (this.inside?.place === 'home' && !this.inside.visit && !view.home) {
      // Sold, or taken by the bank: out on the pavement in front of what was theirs.
      this.leave();
      this.exit();
      return;
    }
    this.refurnish(view);
    this.lieDown(view);
    this.player.sprite.setVisible(!this.driving);
    this.sleepMark
      .setVisible(view.sleeping)
      .setPosition(this.player.sprite.x + 5, this.player.sprite.y - 20);

    if (view.target) {
      const b = this.towards(view.target);
      this.marker.setPosition(
        b.door.x * TILE + 8,
        (b.shape === 'open' ? b.y * TILE : b.door.y * TILE) - 24,
      );
    }
    this.marker.setVisible(view.target !== null && view.target !== this.atPlace);
    this.showPeople(view);
    const crowdSize =
      view.hour >= 22 || view.hour < 6 ? 3 : view.weather === 'rain' ? Math.min(8, CROWD) : CROWD;
    this.crowd.forEach((walker, i) => walker.sprite.setVisible(i < crowdSize));
    this.cars.forEach((car, i) => car.sprite.setVisible(car.parked || view.hour >= 6 || i < 2));
  }

  /** Characters stand in the room the player is in, or in the open where there is no room. */
  private showPeople(view: SceneView): void {
    const { inside } = this;
    const seen = new Set<string>();
    const taken = { staff: 0, visitors: 0, open: new Map<PlaceId, number>() };
    for (const { id, place, staff } of view.people) {
      let x: number;
      let y: number;
      if (inside) {
        if (place !== inside.place || view.jailed) continue;
        const { interior } = inside;
        const spot =
          (staff ? interior.staff[taken.staff++] : undefined) ??
          interior.visitors[taken.visitors++ % interior.visitors.length]!;
        [x, y] = centre({ x: ROOM_X + spot.x, y: spot.y });
        // More people than spots: they stand close together.
        x += Math.floor((taken.visitors - 1) / interior.visitors.length) * 10;
      } else {
        const b = this.spot.id === place ? this.spot : placeInfo(place, this.home);
        if (b.shape !== 'open') continue;
        const index = taken.open.get(place) ?? 0;
        taken.open.set(place, index + 1);
        const side = (index % 2 === 0 ? 1 : -1) * (Math.floor(index / 2) + 1);
        x = b.door.x * TILE + 8 + side * 21;
        y = b.door.y * TILE + 5;
      }
      seen.add(id);
      const person = this.person(id);
      person.sprite
        .setPosition(x, y)
        .setVisible(true)
        .setDepth(10 + y / 1000);
      person.label.setPosition(x, y + 5).setVisible(true);
    }
    for (const [id, person] of this.people) {
      if (seen.has(id)) continue;
      person.sprite.setVisible(false);
      person.label.setVisible(false);
    }
    // Counters without a named character still have someone behind them during the day.
    if (inside && (inside.visit || inside.place !== 'home')) {
      const free = inside.visit
        ? inside.interior.visitors.slice(0, 1)
        : inside.interior.staff.slice(taken.staff);
      const open = inside.visit || (view.hour >= 7 && view.hour < 22);
      if (this.clerks.length !== free.length) {
        this.clerks.forEach((clerk) => clerk.destroy());
        this.clerks = free.map((spot, i) => {
          const [x, y] = centre({ x: ROOM_X + spot.x, y: spot.y });
          const look = faceOf(this.clerkAt(inside.building, i));
          return this.add
            .sprite(x, y, `crowd_${look}`, 0)
            .setOrigin(0.5, 0.75)
            .setDepth(10 + y / 1000);
        });
      }
      this.clerks.forEach((clerk) => clerk.setVisible(open));
    }
  }
  private person(id: string): {
    sprite: Phaser.GameObjects.Sprite;
    label: Phaser.GameObjects.Text;
  } {
    const old = this.people.get(id);
    if (old) return old;
    const def = this.options.npcs.find((n) => n.id === id)!;
    this.paintPerson(`npc_${id}`, def.look);
    const made = {
      sprite: this.add.sprite(0, 0, `npc_${id}`, 0).setOrigin(0.5, 0.75),
      label: this.add
        .text(0, 0, def.name.split(' ')[0]!, {
          ...LABEL,
          fontSize: '6px',
          padding: { x: 2, y: 0 },
        })
        .setOrigin(0.5, 0)
        .setScale(this.wordScale(12, 6))
        .setDepth(23),
    };
    this.people.set(id, made);
    return made;
  }

  // -------------------------------------------------------------------- frame

  private steer(seconds: number): void {
    const down = (...names: string[]): boolean =>
      !typing() && names.some((n) => this.keys[n]?.isDown);
    let dx = Number(down('D', 'RIGHT')) - Number(down('A', 'LEFT'));
    let dy = Number(down('S', 'DOWN')) - Number(down('W', 'UP'));
    if (dx === 0 && dy === 0) {
      if (this.player.path.length === 0) this.player.show(false);
      return;
    }
    this.player.path = [];
    this.destination = null;
    this.toUse = -1;
    const length = Math.hypot(dx, dy);
    const reach = this.pace * seconds;
    // A fast car on a slow computer covers most of a tile at once. In short steps it can follow a
    // wall instead of stopping dead in front of it.
    const steps = Math.ceil(reach / 5);
    dx = ((dx / length) * reach) / steps;
    dy = ((dy / length) * reach) / steps;
    const { sprite } = this.player;
    const open = (x: number, y: number): boolean =>
      this.walkable(Math.floor((x - 4) / TILE), Math.floor(y / TILE)) &&
      this.walkable(Math.floor((x + 4) / TILE), Math.floor(y / TILE));
    for (let i = 0; i < steps; i++) {
      if (open(sprite.x + dx, sprite.y)) sprite.x += dx;
      if (open(sprite.x, sprite.y + dy)) sprite.y += dy;
    }
    this.player.distance += reach;
    this.player.face(dx, dy);
    this.player.show(true);
    const { cell } = this.player;
    if (this.inside || this.pursuit) return;
    const near = buildingAt(cell.x, cell.y, this.home);
    // Driving through the park or past the bus stop is not a visit. Getting out there is.
    const here = near && this.driving && near.shape === 'open' ? null : near;
    if (!near && dy < 0) {
      const house = houseAt(cell.x, cell.y);
      if (house) {
        this.visit(house);
        return;
      }
    }
    if ((here?.id ?? null) !== this.atPlace) {
      // In the street, walking up to a door is not going in: that takes a step towards it.
      if (here && here.shape !== 'open') {
        this.leave();
        if (dy < 0 && Math.abs(cell.x - here.door.x) < 1) this.arrive(here);
      } else if (here) this.arrive(here);
      else this.leave();
    }
  }

  override update(time: number, delta: number): void {
    const seconds = Math.min(delta, 60) / 1000;
    const from = { x: this.player.sprite.x, y: this.player.sprite.y };
    this.player.speed = this.pace;
    if (this.player.path.length > 0) {
      const steering = this.pursuit && Object.values(this.keys).some((key) => key.isDown);
      if (steering) this.player.path = [];
      const there = this.player.follow(seconds);
      if (there && this.inside && this.toUse >= 0) this.reached();
      if (there && !this.inside && !this.pursuit) {
        const { cell } = this.player;
        const building = this.destination ?? buildingAt(cell.x, cell.y, this.home);
        if (building) this.arrive(building);
        else if (this.calling && houseAt(cell.x, cell.y) === this.calling) this.visit(this.calling);
        this.calling = null;
      }
    } else if ((this.active || this.pursuit) && !this.warning && !this.riding) this.steer(seconds);
    this.warn(seconds);
    this.drawTorches(time);
    // Nobody swings while the player is reading something.
    if (this.active || this.pursuit || this.warning) this.brawl.update(seconds);
    this.showVehicle(from);
    this.pursuit?.update(seconds);
    this.pursuit?.draw();
    this.drawHands();
    const going = this.destination !== null && this.player.path.length > 0 && !this.pursuit;
    if (going !== this.going) {
      this.going = going;
      this.options.onWalking?.(going);
    }
    // Over the mat and out of the door
    if (this.inside && this.player.cell.y >= this.inside.interior.h - 1) {
      if (this.view?.shift) {
        this.player.path = [];
        this.player.sprite.y = (this.inside.interior.h - 1) * TILE - 6;
        this.options.onNote('You are on shift. Press X to walk out.');
      } else {
        this.leave();
        this.exit();
      }
    }
    if (Math.floor(this.player.distance / 22) !== this.stepClock) {
      this.stepClock = Math.floor(this.player.distance / 22);
      this.options.onStep();
    }
    if (!this.options.reducedMotion && !this.inside) {
      for (const [i, walker] of this.crowd.entries()) {
        if (!walker.sprite.visible || this.brawl.holds(i)) continue;
        if (i === this.talking) {
          if (!this.active) continue;
          this.talking = -1;
        }
        this.bringBack(i);
        if (walker.path.length === 0) {
          walker.path = findPath(walker.cell, this.spotNear(walker.cell, 4, 14)).slice(0, 40);
        }
        walker.follow(seconds);
      }
      const { cell } = this.player;
      for (const car of this.cars) {
        // Waits as long as the player is deciding, then drives on.
        if (car.wait > 0 && this.active) {
          car.wait -= seconds;
          if (car.wait <= 0) car.speed = car.cruise;
        }
        const axis = car.vertical ? 'y' : 'x';
        const stays =
          car.speed !== 0 && (car.vertical ? this.givesWay(car, seconds) : this.keepsBack(car));
        if (car.vertical) car.waited = stays ? car.waited + seconds : 0;
        if (!stays) car.sprite[axis] += car.speed * seconds;
        const dx = car.sprite.x - this.player.sprite.x;
        const dy = car.sprite.y - this.player.sprite.y;
        const away = car.vertical ? dy : dx;
        const gone = Math.abs(dx) > (car.vertical ? 52 : 36) * TILE || Math.abs(dy) > 26 * TILE;
        if (gone && away * car.speed >= 0) this.sendCar(car, cell, false);
      }
    }
    this.others.update(seconds, this.options.others?.() ?? [], this.roomName);
    this.others.follow('', this.player.sprite.x, this.player.sprite.y);
    if (!this.options.reducedMotion) this.chatter(seconds);
    this.showNear();
    this.showThing(time);
    this.lookAround();
    this.showBlocks(shadeAt(this.view?.hour ?? 12).lights);
    this.drawWeather(time);
  }

  private drawWeather(time: number): void {
    this.rain.clear();
    const weather = this.view?.weather;
    if (this.inside) return;
    if (weather !== 'rain' && weather !== 'cold') return;
    const { worldView } = this.cameras.main;
    const still = this.options.reducedMotion;
    this.rain.fillStyle(
      color(weather === 'rain' ? PALETTE.sky : PALETTE.paper),
      weather === 'rain' ? 0.5 : 0.7,
    );
    const drops = still ? 26 : 70;
    for (let i = 0; i < drops; i++) {
      const speed = weather === 'rain' ? 0.28 : 0.03;
      const t = still ? 0 : time * speed * (0.8 + (i % 5) * 0.1);
      const x = worldView.x + ((i * 97 + t * 0.25) % worldView.width);
      const y = worldView.y + ((i * 53 + t) % worldView.height);
      if (weather === 'rain') this.rain.fillRect(x, y, 1, 5);
      else this.rain.fillRect(x, y, 1.5, 1.5);
    }
  }
}

export function createCity(options: CityOptions): City {
  ROOM_X = MAP_W + 40;
  const scene = new CityScene();
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: options.parent,
    pixelArt: true,
    backgroundColor: PALETTE.ink,
    banner: false,
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
    input: { keyboard: { capture: [] } },
  });
  game.scene.add('city', scene, true, options);
  // The space for the map changes with the window, the text size and the HUD's own height.
  const watcher = new ResizeObserver(() => {
    // Measure first: a refresh on its own draws the size from before this change.
    game.scale.getParentBounds();
    game.scale.refresh();
  });
  watcher.observe(options.parent);
  return {
    update: (view) => scene.show(view),
    walkTo: (place, building) => scene.walkTo(place, building),
    position: () => scene.position(),
    setActive: (active) => scene.setActive(active),
    isWalking: () => scene.isWalking(),
    skipWalk: () => scene.skipWalk(),
    stopWalk: () => scene.stopWalk(),
    zoom: (step) => scene.zoom(step),
    chase: () => scene.chase(),
    alarm: (armed) => scene.alarm(armed),
    standDown: () => scene.standDown(),
    attack: () => scene.attack(),
    useThing: (id) => scene.useThing(id),
    self: () => scene.self(),
    say: (id, text) => scene.say(id, text),
    provoke: (who) => scene.provoke(who),
    answer: (text) => scene.answer(text),
    angry: () => scene.angry(),
    size: () => ({ cols: COLS, rows: ROWS }),
    standAt: (cell) => scene.standAt(cell),
    seen: () => scene.seen(),
    room: () => scene.room(),
    traffic: () => scene.traffic(),
    destroy: () => {
      watcher.disconnect();
      game.destroy(true);
    },
  };
}
