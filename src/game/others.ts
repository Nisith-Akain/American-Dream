/** The other players in a shared world: where they walk, what they drive and what they say. */
import type Phaser from 'phaser';
import type { Player } from '../net/protocol.ts';
import { TILE } from './map.ts';
import { PALETTE } from './palette.ts';

/** Further off than this they came by bus, or through a door, and are simply there. */
const JUMP = TILE * 10;
/** Places arrive ten times a second. Moving a share of the way each frame hides the steps. */
const CATCH_UP = 11;
const BUBBLE_MS = 7000;
const LABEL = {
  fontFamily: 'Verdana, "DejaVu Sans", sans-serif',
  resolution: 4,
} as const;

interface Other {
  sprite: Phaser.GameObjects.Sprite;
  car: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  distance: number;
  shown: boolean;
}
interface Bubble {
  text: Phaser.GameObjects.Text;
  until: number;
}

export class Others {
  private readonly all = new Map<string, Other>();
  private readonly bubbles = new Map<string, Bubble>();

  private scale = 1;

  constructor(
    private readonly scene: Phaser.Scene,
    /** The picture for a look, painted when it is first needed. */
    private readonly texture: (look: number) => string,
  ) {}

  private make(player: Player): Other {
    const { scene } = this;
    return {
      sprite: scene.add.sprite(0, 0, this.texture(player.look), 0).setOrigin(0.5, 0.75),
      car: scene.add.image(0, 0, 'car_police').setVisible(false),
      label: scene.add
        .text(0, 0, player.name, {
          ...LABEL,
          ...{ fontSize: '6px', fontStyle: 'bold', color: PALETTE.ink },
          ...{ backgroundColor: PALETTE.mint, padding: { x: 2, y: 0 } },
        })
        .setOrigin(0.5, 0)
        .setScale(this.scale)
        .setDepth(23),
      distance: 0,
      shown: false,
    };
  }

  /** How large names and words are drawn, for the camera of the moment. */
  size(scale: number): void {
    this.scale = scale;
    for (const { label } of this.all.values()) label.setScale(scale);
    for (const { text } of this.bubbles.values()) text.setScale(scale);
  }
  /** Whether somebody has just said something. */
  talks(id: string): boolean {
    return this.bubbles.has(id);
  }
  update(seconds: number, players: Iterable<Player>, room: string | null): void {
    const here = new Set<string>();
    for (const player of players) {
      here.add(player.id);
      let other = this.all.get(player.id);
      if (!other) {
        other = this.make(player);
        this.all.set(player.id, other);
      }
      this.move(other, player, seconds, room);
    }
    for (const [id, other] of this.all) {
      if (here.has(id)) continue;
      for (const thing of [other.sprite, other.car, other.label]) thing.destroy();
      this.all.delete(id);
      this.hush(id);
    }
    const now = performance.now();
    for (const [id, { text, until }] of this.bubbles) {
      if (now > until) this.hush(id);
      const over = this.all.get(id);
      if (over) text.setVisible(over.shown).setPosition(over.sprite.x, over.sprite.y - 17);
    }
  }

  private move(other: Other, player: Player, seconds: number, room: string | null): void {
    const { sprite, car, label } = other;
    const { spot } = player;
    const shown = spot !== null && spot.room === room;
    if (!spot || !shown) {
      other.shown = false;
      for (const thing of [sprite, car, label]) thing.setVisible(false);
      return;
    }
    const dx = spot.x - sprite.x;
    const dy = spot.y - sprite.y;
    const gap = Math.hypot(dx, dy);
    const jump = !other.shown || gap > JUMP;
    other.shown = true;
    const share = jump || gap < 0.5 ? 1 : 1 - Math.exp(-CATCH_UP * seconds);
    sprite.setPosition(sprite.x + dx * share, sprite.y + dy * share);
    other.distance += jump ? 0 : gap * share;
    const walking = !jump && gap > 1.5;
    const step = walking ? 1 + (Math.floor(other.distance / 7) % 2) : 0;
    const depth = 10 + sprite.y / 1000;
    // The name of a car is only a name: a picture this game does not have is not shown.
    const picture = spot.car?.startsWith('car_') && this.scene.textures.exists(spot.car);
    const driving = spot.car !== null && picture === true;
    sprite
      .setFrame(spot.face * 3 + step)
      .setFlipX(spot.face === 2 && spot.flip)
      .setDepth(depth)
      .setVisible(!driving);
    car.setVisible(driving);
    if (driving) {
      car.setTexture(spot.car!).setPosition(sprite.x, sprite.y).setDepth(depth);
      if (spot.face === 2) car.setAngle(0).setFlipX(spot.flip);
      else car.setFlipX(false).setAngle(spot.face === 0 ? 90 : -90);
    }
    const name = spot.asleep ? `${player.name}  z z` : player.name;
    if (label.text !== name) label.setText(name);
    label.setVisible(true).setPosition(sprite.x, sprite.y + (driving ? 11 : 5));
  }

  /** Words over a head. `at` is where the player's own go, who is not in the list. */
  say(id: string, words: string, at: { x: number; y: number } | null = null): void {
    this.hush(id);
    const short = words.length > 90 ? `${words.slice(0, 88)}…` : words;
    const text = this.scene.add
      .text(at?.x ?? 0, (at?.y ?? 0) - 17, short, {
        ...LABEL,
        ...{ fontSize: '6px', color: PALETTE.ink, backgroundColor: PALETTE.paper },
        ...{ padding: { x: 2, y: 1 }, wordWrap: { width: 110, useAdvancedWrap: true } },
      })
      .setOrigin(0.5, 1)
      .setScale(this.scale)
      .setDepth(28)
      .setVisible(at !== null);
    this.bubbles.set(id, { text, until: performance.now() + BUBBLE_MS });
  }
  /** The player's own words walk along with them. */
  follow(id: string, x: number, y: number): void {
    this.bubbles.get(id)?.text.setPosition(x, y - 17);
  }
  private hush(id: string): void {
    this.bubbles.get(id)?.text.destroy();
    this.bubbles.delete(id);
  }

  /** The closest one within reach. */
  near(x: number, y: number, reach: number): { id: string; x: number; y: number } | null {
    let best: { id: string; x: number; y: number } | null = null;
    let least = reach;
    for (const [id, { sprite, shown }] of this.all) {
      const gap = Math.hypot(sprite.x - x, sprite.y - y);
      if (!shown || gap > least) continue;
      least = gap;
      best = { id, x: sprite.x, y: sprite.y };
    }
    return best;
  }
  /** Who is on screen and where, for the tests. */
  visible(): { id: string; x: number; y: number }[] {
    return [...this.all].flatMap(([id, { sprite, shown }]) =>
      shown ? [{ id, x: sprite.x, y: sprite.y }] : [],
    );
  }
}
