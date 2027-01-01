import { loadGameDataFromDisk } from './loadData.ts';

/** Validates every data file and prints a content summary. */
const count = (items: string[]): string => {
  const totals: Record<string, number> = {};
  for (const item of items) totals[item] = (totals[item] ?? 0) + 1;
  return Object.entries(totals)
    .sort()
    .map(([key, total]) => `${key} ${total}`)
    .join(', ');
};
try {
  const data = loadGameDataFromDisk();
  const chains = data.events.filter((event) =>
    event.choices.some((c) => c.outcomes.some((o) => o.effects.some((e) => e.type === 'schedule'))),
  );
  console.log(`cities    ${Object.keys(data.cities).join(', ')}`);
  console.log(`jobs      ${data.jobs.length}, gigs ${data.gigs.length}, npcs ${data.npcs.length}`);
  console.log(`events    ${data.events.length}: ${count(data.events.map((e) => e.category))}`);
  console.log(`triggers  ${count(data.events.map((e) => e.trigger))}`);
  console.log(`chains    ${chains.length} events start a later consequence`);
  console.log(`dialogue  ${data.dialogue.length}: ${count(data.dialogue.map((d) => d.intent))}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
