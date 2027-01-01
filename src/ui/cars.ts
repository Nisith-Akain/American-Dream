/** The car lot's showroom: every car with its picture, what it costs and how fast it is. */
import { drawCar } from '../game/art.ts';
import { PALETTE } from '../game/palette.ts';
import type { GameData } from '../data/schemas/index.ts';
import { formatMoney } from '../sim/core/prices.ts';
import type { Action, ActionOption } from '../sim/core/types.ts';
import { h, refill } from './dom.ts';
import { actionButton, bar } from './parts.ts';
import type { Screen } from './screens.ts';
import type { Session } from './session.ts';

type CarDef = GameData['cars'][number];
export function carPicture({ color, shape }: CarDef, scale = 4): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'portrait', width: 34, height: 18, 'aria-hidden': 'true' });
  canvas.style.width = `${34 * scale}px`;
  canvas.style.height = `${18 * scale}px`;
  drawCar(canvas.getContext('2d')!, PALETTE[color], 0, 0, false, shape);
  return canvas;
}
const speedWords = (speed: number): string =>
  speed < 1
    ? 'Slow'
    : speed < 1.15
      ? 'Ordinary'
      : speed < 1.35
        ? 'Quick'
        : speed < 1.7
          ? 'Very fast'
          : 'Absurd';

export function carLotScreen(session: Session, act: (action: Action) => void): Screen {
  const el = h('div', { class: 'screen' });
  const draw = (): void => {
    const { state, data } = session;
    const options = session.engine.getActions();
    const offers = options.filter((o) => o.action.type === 'buy_car');
    const sell = options.find((o) => o.action.type === 'sell_car');
    const { cash, bank, savings } = state.finance;
    const top = Math.max(...data.cars.map((car) => car.speed));
    const card = (car: CarDef, option: ActionOption): HTMLElement =>
      h(
        'li',
        { class: 'car-card' },
        carPicture(car),
        h('strong', null, car.name),
        h(
          'p',
          null,
          car.month === undefined
            ? car.blurb
            : `${car.blurb} ${formatMoney(Math.round(car.month * 100 * state.economy.priceIndex))} a month to run.`,
        ),
        h(
          'div',
          { class: 'car-speed' },
          h('span', null, speedWords(car.speed)),
          h('div', { class: 'meter-track', 'aria-hidden': 'true' }, bar(car.speed / top)),
        ),
        actionButton(
          { ...option, label: `Buy for ${formatMoney(option.cost)}`, cost: 0, hint: '' },
          (picked) => act(picked.action),
        ),
      );
    const cards = offers
      .map((option) => {
        const id = (option.action as { car: string }).car;
        return { option, car: data.cars.find((one) => one.id === id)! };
      })
      .sort((a, b) => a.option.cost - b.option.cost);
    const fine = cards.filter(({ car }) => car.prestige);
    const month = formatMoney(
      Math.round(data.balance.street.carMonth * 100 * state.economy.priceIndex),
    );
    refill(
      el,
      h(
        'p',
        { class: 'panel-note' },
        `You have ${formatMoney(cash + bank + savings)}. Most cars cost about ${month} a month to run.${
          state.player.car && state.player.housing.id === 'owned'
            ? ' The one you have goes in your garage.'
            : ''
        }`,
      ),
      state.player.car === null && !state.player.items.includes('id_card')
        ? h(
            'p',
            { class: 'panel-note' },
            'You need a state ID to buy a car. County services makes them.',
          )
        : null,
      sell ? actionButton(sell, (picked) => act(picked.action)) : null,
      ...options
        .filter((o) => o.action.type === 'switch_car')
        .map((o) => actionButton(o, (picked) => act(picked.action))),
      h(
        'ul',
        { class: 'car-cards' },
        ...cards.filter(({ car }) => !car.prestige).map(({ car, option }) => card(car, option)),
      ),
      fine.length > 0 && h('h3', null, 'The back room'),
      fine.length > 0 &&
        h(
          'p',
          { class: 'panel-note' },
          'Being seen in one lifts your mood, and your name in town a little. Second cars need a home of your own.',
        ),
      h(
        'ul',
        { class: 'car-cards fine-cars' },
        ...fine.map(({ car, option }) => card(car, option)),
      ),
    );
  };
  draw();
  return { el, refresh: draw };
}
