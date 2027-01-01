/** "Where do these numbers come from?" Every real-world figure, and what the game changes. */
import type { Balance, Figure, GameData } from '../data/schemas/index.ts';

/** Plain-language heading and name for every figure in the city and national schemas. */
export const FIGURES: readonly [heading: string, figures: Record<string, string>][] = [
  [
    'Pay',
    {
      minimumWage: 'Minimum wage, per hour',
      'wages.dishwasher': 'Dishwasher, typical hourly pay',
      'wages.line_cook': 'Line cook, typical hourly pay',
      'wages.kitchen_manager': 'Kitchen manager, typical hourly pay',
      'wages.laborer': 'Laborer, typical hourly pay',
      'wages.trades_apprentice': 'Trades apprentice, typical hourly pay',
      'wages.electrician': 'Electrician, typical hourly pay',
      'wages.office_clerk': 'Office clerk, typical hourly pay',
      'wages.bookkeeper': 'Bookkeeper, typical hourly pay',
      'wages.operations_manager': 'Operations manager, typical hourly pay',
      'wages.home_health_aide': 'Home health aide, typical hourly pay',
      'wages.nursing_assistant': 'Nursing assistant, typical hourly pay',
      'wages.licensed_practical_nurse': 'Licensed practical nurse, typical hourly pay',
      'wages.retail_salesperson': 'Retail salesperson, typical hourly pay',
      'wages.stock_clerk': 'Stock clerk, typical hourly pay',
      'wages.retail_supervisor': 'Retail supervisor, typical hourly pay',
      'wages.warehouse_worker': 'Warehouse worker, typical hourly pay',
      'wages.delivery_driver': 'Delivery driver, typical hourly pay',
      'wages.hotel_desk_clerk': 'Hotel desk clerk, typical hourly pay',
      'wages.lodging_manager': 'Lodging manager, typical hourly pay',
      'wages.barista': 'Barista, typical hourly pay',
      'wages.security_guard': 'Security guard, typical hourly pay',
      'wages.registered_nurse': 'Registered nurse, typical hourly pay',
      'wages.it_support': 'IT support worker, typical hourly pay',
      'wages.software_developer': 'Software developer, typical hourly pay',
      'wages.real_estate_agent': 'Real estate agent, typical hourly pay',
      'wages.teaching_assistant': 'Teaching assistant, typical hourly pay',
      'gigs.dayLabor': 'Day labor, per hour',
      'gigs.movingHelp': 'Moving help, per hour',
      'gigs.delivery': 'Delivery work, per hour',
      'gigs.canRedemption': 'Returning a can or bottle',
    },
  ],
  [
    'Housing',
    {
      'housing.motelWeekly': 'Motel room, per week',
      'housing.sharedRoom': 'Room in a shared home, per month',
      'housing.studio': 'Studio rent, per month',
      'housing.oneBedroom': 'One-bedroom rent, per month',
      'housing.homePrice': 'Price of a modest home',
      'shelter.beds': 'Emergency shelter beds',
      'shelter.unsheltered': 'People sleeping outside',
    },
  ],
  [
    'Food and everyday costs',
    {
      'food.groceriesWeek': 'Groceries for one person, per week',
      'food.cheapMeal': 'A cheap meal',
      'food.restaurantMeal': 'A sit-down restaurant meal',
      'living.prepaidPhoneMonth': 'Prepaid phone plan, per month',
      'living.basicPhone': 'A basic phone',
      'living.laundryLoad': 'One load of laundry',
      'living.workClothes': 'A set of work clothes',
      'living.communityClass': 'One community college credit',
      'documents.stateId': 'State ID card',
    },
  ],
  [
    'Getting around',
    {
      'transport.busFare': 'One bus ride',
      'transport.monthlyPass': 'Monthly transit pass',
      'transport.usedBike': 'A used bicycle',
    },
  ],
  [
    'Health',
    {
      'healthcare.hospitalVisit': 'A hospital visit without insurance',
      'healthcare.clinicVisit': 'A community clinic visit',
    },
  ],
  [
    'Taxes',
    {
      'tax.ficaEmployee': 'Social Security and Medicare, taken from pay',
      'tax.standardDeduction': 'Income not taxed by the federal government, per year',
      'tax.bracket10Top': 'Top of the 10% federal tax bracket',
      'tax.bracket12Top': 'Top of the 12% federal tax bracket',
      'tax.bracket22Top': 'Top of the 22% federal tax bracket',
      'tax.stateIncome': 'State income tax',
      'tax.localIncome': 'City income tax',
      'tax.sales': 'Sales tax',
    },
  ],
  [
    'Borrowing, saving and prices',
    {
      'credit.paydayFeePer100': 'Payday loan fee for each $100, two weeks',
      'credit.creditCardApr': 'Credit card interest, per year',
      'credit.personalLoanApr': 'Personal loan interest, per year',
      'credit.savingsApy': 'Savings account interest, per year',
      'credit.mortgageRate': 'Mortgage interest, per year',
      'market.indexFundReturn': 'Long-run stock index fund return, per year',
      'market.inflation': 'Long-run price rises, per year',
    },
  ],
  [
    'Weather',
    {
      'climate.summerHigh': 'Typical hottest summer month, daytime high',
      'climate.winterLow': 'Typical coldest winter month, night-time low',
    },
  ],
];

const dollars = (value: number): string =>
  value.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
  });
const count = (value: number): string => value.toLocaleString('en-US');

export function formatFigure({ value, unit }: Figure): string {
  const per: Record<string, string> = {
    usd: '',
    usd_per_hour: ' an hour',
    usd_per_week: ' a week',
    usd_per_month: ' a month',
    usd_per_meal: ' a meal',
    usd_per_ride: ' a ride',
    usd_per_container: ' each',
  };
  if (unit in per) return `${dollars(value)}${per[unit]}`;
  if (unit === 'percent') return `${value}%`;
  if (unit === 'degrees_f') return `${value} °F`;
  if (unit === 'count') return count(value);
  return `${count(value)} ${unit.replaceAll('_', ' ')}`;
}

export interface FigureRow {
  label: string;
  value: string;
  /** Null for an estimate. */
  source: { url: string; host: string; date: string } | null;
  note: string;
}

export interface SourcesModel {
  title: string;
  summary: string;
  groups: { heading: string; figures: FigureRow[] }[];
  changes: string[];
}

const lookUp = (root: object, path: string): Figure | undefined =>
  path
    .split('.')
    .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], root) as
    Figure | undefined;

function row(label: string, figure: Figure): FigureRow {
  const { sourceUrl, sourceDate, isEstimate } = figure;
  const source =
    !isEstimate && sourceUrl !== null && sourceDate !== null
      ? {
          url: sourceUrl,
          host: new URL(sourceUrl).hostname.replace(/^www\./, ''),
          date: sourceDate,
        }
      : null;
  return { label, value: formatFigure(figure), source, note: figure.note ?? '' };
}

/** What balance.json does to the real numbers, in plain words. */
export function balanceChanges(balance: Balance): string[] {
  const { work, housing, hospital, credit, living, economy } = balance;
  const pc = (share: number): string => `${Math.round(share * 100)}%`;
  const bills = living.billsByHousing;
  const phases = (rate: Record<'boom' | 'normal' | 'slowdown' | 'recession', number>): string =>
    `${rate.boom}% in a boom, ${rate.normal}% in normal times, ${rate.slowdown}% in a slowdown and ${rate.recession}% in a recession`;
  return [
    `New hires are paid ${pc(work.wageShareOfMedian)} of the local typical wage, and never less than the minimum wage.`,
    `Pay is reviewed every ${work.raiseEveryDays} days. Raises stop at ${pc(work.wageCeiling)} of the local typical wage.`,
    `Renting a home of your own takes a monthly income of ${housing.incomeMultiple} times the rent, plus a deposit of ${housing.depositMonths} month's rent.`,
    `Buying a home takes ${pc(housing.downPaymentShare)} down.`,
    `A partner who moves in pays ${pc(housing.partnerRentShare)} of the rent.`,
    `A collapse keeps you in hospital for ${hospital.hours} hours and bills you ${pc(hospital.billShare)} of the visit price.`,
    `Payday lenders lend up to ${dollars(credit.paydayMax)}. Credit cards allow ${dollars(credit.cardLimit)} from a credit score of ${credit.cardMinScore}, and personal loans up to ${dollars(credit.personalMax)} from ${credit.personalMinScore}.`,
    `Other monthly bills depend on where you live, from ${dollars(bills.couch)} on a couch to ${dollars(bills.owned)} in a home you own, plus ${pc(living.incomeShare)} of income above ${dollars(living.incomeFloor)} a month.`,
    `Prices rise with the economy instead of at one long-run rate: ${phases(economy.inflation)}, per year.`,
    `The index fund earns by the economy too: ${phases(economy.fundReturn)}, per year, and swings from month to month.`,
    `Starting a business costs ${dollars(balance.business.cleaning.startup)} for cleaning, ${dollars(balance.business.food_cart.startup)} for a food cart and ${dollars(balance.business.repair_shop.startup)} for a repair shop. A week's takings run from ${pc(balance.businessLuck[0])} to ${pc(balance.businessLuck[1])} of usual, and ${balance.businessFailWeeks} losing weeks in a row close it. These are invented for the game.`,
  ];
}

export function sourcesModel(data: GameData, cityId: string): SourcesModel {
  const city = data.cities[cityId];
  if (!city) throw new Error(`Unknown city: ${cityId}`);
  // The city and national files share the "tax" key, so each path is looked up in both.
  const groups = FIGURES.map(([heading, labels]) => ({
    heading,
    figures: Object.entries(labels).flatMap(([path, label]) => {
      const figure = lookUp(city, path) ?? lookUp(data.national, path);
      return figure ? [row(label, figure)] : [];
    }),
  }));
  const all = groups.flatMap((g) => g.figures);
  const sourced = all.filter((f) => f.source !== null).length;
  return {
    title: `${city.name}, ${city.state}`,
    summary:
      sourced === all.length
        ? `All ${all.length} figures have a source.`
        : `${sourced} of ${all.length} figures have a source. The rest are estimates, marked below.`,
    groups,
    changes: balanceChanges(data.balance),
  };
}

function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function figureItem({ label, value, source, note }: FigureRow): HTMLElement {
  let from: HTMLElement;
  if (source) {
    const link = el('a', '', `Source: ${source.host}, ${source.date}`) as HTMLAnchorElement;
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noreferrer';
    from = el('span', 'figure-source', link);
  } else {
    from = el('span', 'figure-source estimate', note ? `Estimate. ${note}` : 'Estimate');
  }
  return el(
    'li',
    'figure',
    el('span', 'figure-label', label),
    ' ',
    el('span', 'figure-value', value),
    ' ',
    from,
  );
}

export function sourcesScreen(data: GameData, cityId: string): HTMLElement {
  const model = sourcesModel(data, cityId);
  const section = (heading: string, items: HTMLElement[]): HTMLElement =>
    el('section', 'sources-group', el('h3', '', heading), el('ul', '', ...items));
  return el(
    'div',
    'sources',
    el('h3', '', model.title),
    el('p', '', model.summary),
    ...model.groups.map((g) => section(g.heading, g.figures.map(figureItem))),
    section(
      'Changed for the game',
      model.changes.map((change) => el('li', '', change)),
    ),
  );
}
