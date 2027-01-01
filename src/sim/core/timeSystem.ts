import { hourOfDay, summerness } from './clock.ts';
import { DIFFICULTIES } from './types.ts';
import type { GameSystem } from './engine.ts';
import { cityOf } from './prices.ts';
import { housingRank, modeBlocked, ownsStores } from './status.ts';
import { LONGEST_WAIT, nextMoment } from './moments.ts';
import { skipCheck, skipHint } from './skip.ts';
import { option } from './options.ts';
import { worldRng } from './rng.ts';
import type { ActionOption, Mode } from './types.ts';

const MODE_LABELS: Record<Mode, string> = {
  day: 'Live day by day',
  week: 'Live week by week',
  month: 'Live month by month',
};

/** Moving around, waiting, weather, and how fast life goes by. */
export const timeSystem: GameSystem = {
  id: 'time',

  onDay(state, ctx) {
    const { climate } = cityOf(state, ctx.data);
    const rng = worldRng(state, ctx.rng, 'weather');
    const summer = summerness(state.hour);
    const average =
      climate.winterLow.value + summer * (climate.summerHigh.value - climate.winterLow.value);
    const temperature = Math.round(average + rng.range(-9, 9));
    state.world.temperature = temperature;
    state.world.weather =
      temperature >= 98
        ? 'heat'
        : temperature <= 36
          ? 'cold'
          : rng.chance(climate.summerHigh.value > 95 ? 0.07 : 0.22)
            ? 'rain'
            : 'clear';

    if (state.mode !== 'day') {
      const { job, business, housing } = state.player;
      if (!job && !business && !ownsStores(state)) ctx.crisis('no steady income');
      else if (housing.eviction) ctx.crisis('eviction notice');
      else if (housingRank(housing.id) < 3) ctx.crisis('nowhere to live');
    }
  },

  getActions(state, ctx) {
    const options: ActionOption[] = [
      {
        action: { type: 'wait', hours: 1 },
        label: 'Wait an hour',
        hint: 'Free. Food and sleep keep running down.',
        hours: 1,
        cost: 0,
        enabled: true,
        group: 'life',
      },
    ];
    const next = state.mode === 'day' ? nextMoment(state, ctx) : null;
    if (next) {
      const clock = `${next.hour % 12 || 12} ${next.hour < 12 ? 'am' : 'pm'}`;
      options.push({
        action: { type: 'wait', hours: next.away },
        label: `Wait until ${clock}`,
        hours: next.away,
        cost: 0,
        enabled: true,
        hint: next.why,
        group: 'life',
      });
    }
    if (state.mode === 'day') {
      const shift = skipCheck(state, ctx, 'shift');
      const morning = skipCheck(state, ctx, 'morning');
      const [to, label] = shift
        ? (['shift', 'Skip ahead and work your next shift'] as const)
        : (['morning', 'Skip to tomorrow morning'] as const);
      const found = shift ?? morning;
      if (found) {
        options.push(option({ type: 'skip', to }, label, 'life', found, skipHint(state, ctx, to)));
      }
    }
    for (const mode of ['day', 'week', 'month'] as const) {
      if (mode === state.mode) continue;
      const reason = modeBlocked(state, ctx.data, mode);
      options.push({
        action: { type: 'set_mode', mode },
        label: MODE_LABELS[mode],
        hours: 0,
        cost: 0,
        enabled: reason === null,
        ...(reason === null ? {} : { blockedReason: reason }),
        group: 'meta',
      });
    }
    return options;
  },

  handleAction(state, action, ctx) {
    switch (action.type) {
      case 'travel':
        state.player.place = action.place;
        state.player.outside = false;
        return true;
      case 'step_out':
        state.player.outside = true;
        return true;
      case 'wait': {
        const hours = Math.max(1, Math.min(LONGEST_WAIT, Math.floor(action.hours)));
        ctx.startActivity({ type: 'wait', ref: 'wait', label: 'Waiting', hoursLeft: hours });
        return true;
      }
      case 'skip': {
        const result = skipCheck(state, ctx, action.to);
        if (result && result.blocked === null) {
          state.player.skip = { until: state.hour + result.hours, to: action.to };
        }
        return true;
      }
      case 'set_mode':
        state.player.skip = null;
        if (modeBlocked(state, ctx.data, action.mode) === null) state.mode = action.mode;
        return true;
      case 'set_routine':
        state.player.routine = { ...action.routine };
        return true;
      case 'set_difficulty':
        if (DIFFICULTIES.includes(action.difficulty)) state.difficulty = action.difficulty;
        return true;
      default:
        return false;
    }
  },
};

export const isNight = (hour: number): boolean => hourOfDay(hour) >= 21 || hourOfDay(hour) < 6;
