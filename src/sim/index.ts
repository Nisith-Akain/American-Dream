/** The whole game with no browser. Tests, bots and the interface all start here. */
import type { GameData } from '../data/schemas/index.ts';
import { createEngine, type GameSystem } from './core/engine.ts';
import { createGame, newNpc, type NewGameOptions } from './core/newGame.ts';
import { planRoutine } from './core/routine.ts';
import { timeSystem } from './core/timeSystem.ts';
import type { Engine, GameState } from './core/types.ts';
import { creditSystem } from './economy/creditSystem.ts';
import { empireSystem } from './economy/empireSystem.ts';
import { economySystem } from './economy/economySystem.ts';
import { listStocks, stockSystem } from './economy/stockSystem.ts';
import { eventSystem } from './events/eventSystem.ts';
import { housingSystem } from './needs/housingSystem.ts';
import { needsSystem } from './needs/needsSystem.ts';
import { npcSystem } from './npc/npcSystem.ts';
import { brawlSystem } from './life/brawlSystem.ts';
import { crimeSystem } from './life/crimeSystem.ts';
import { milestoneSystem } from './life/milestones.ts';
import { shopSystem } from './life/shopSystem.ts';
import { spotSystem } from './life/spotSystem.ts';
import { streetSystem } from './life/streetSystem.ts';
import { tripSystem } from './life/tripSystem.ts';
import { businessSystem } from './work/businessSystem.ts';
import { workSystem } from './work/workSystem.ts';

/** Order matters only for ties within one hour. Events go last, so they see the final state. */
export const SYSTEMS: readonly GameSystem[] = [
  timeSystem,
  needsSystem,
  housingSystem,
  workSystem,
  businessSystem,
  tripSystem,
  crimeSystem,
  brawlSystem,
  streetSystem,
  shopSystem,
  spotSystem,
  empireSystem,
  economySystem,
  stockSystem,
  creditSystem,
  npcSystem,
  milestoneSystem,
  eventSystem,
];

export function resumeRun(data: GameData, state: GameState): Engine {
  // A save from before a character existed still has to meet them.
  for (const def of data.npcs) state.npcs[def.id] ??= newNpc(def);
  listStocks(state, data);
  return createEngine(data, state, SYSTEMS, planRoutine);
}

export const startRun = (data: GameData, options: NewGameOptions): Engine =>
  resumeRun(data, createGame(data, options));
