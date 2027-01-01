/** The two or three things that make most sense right now, for the corner of the screen. */
import { hourOfDay } from '../sim/core/clock.ts';
import type { ActionOption, GameState, PlaceId } from '../sim/core/types.ts';

const MOST = 2;

/** How much a player in this state would want to do something. Zero is never suggested. */
function worth(state: Readonly<GameState>, { action, group }: ActionOption): number {
  if (!['place', 'life', 'spot'].includes(group)) return 0;
  const { needs, job } = state.player;
  const late = hourOfDay(state.hour) >= 19 || hourOfDay(state.hour) < 5;
  switch (action.type) {
    case 'work':
      return 95;
    case 'apply':
      return job ? 35 : 90;
    case 'sleep':
    case 'shelter_bed':
      return needs.sleep < 35 || late ? 88 : 0;
    case 'see_doctor':
      return needs.health < 40 ? 86 : 25;
    case 'eat':
      return needs.food < 60 ? 85 : 20;
    case 'gig':
      return job ? 30 : 80;
    case 'wash':
      return needs.hygiene < 50 ? 60 : 15;
    case 'play_spot':
      return 45;
    // Big or final decisions are for the full list, where they can be read first.
    case 'quit_job':
    case 'buy_home':
    case 'buy_car':
    case 'move_out':
    case 'set_mode':
      return 0;
    case 'skip':
    case 'wait':
      return 10;
    default:
      return group === 'place' ? 40 : 5;
  }
}

/** The best of each kind, best first. `more` leaves room for a way to the current goal. */
export function quickOptions(
  state: Readonly<GameState>,
  options: readonly ActionOption[],
  at: PlaceId | null,
  goal: PlaceId | null,
): { options: ActionOption[]; goal: boolean } {
  const seen = new Set<string>();
  const ranked = options
    .filter((o) => o.enabled && (at !== null || o.group === 'life'))
    .map((option) => ({ option, value: worth(state, option) }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value)
    .filter(({ option }) => {
      const { type } = option.action;
      return !seen.has(type) && seen.add(type);
    });
  const towards = goal !== null && goal !== at;
  const best = ranked.slice(0, MOST);
  // Going where the goal is beats passing the time.
  const useGoal = towards && (best.length < MOST || best[MOST - 1]!.value < 70);
  return {
    options: best.slice(0, useGoal ? MOST - 1 : MOST).map(({ option }) => option),
    goal: useGoal,
  };
}
