# Balance report

Written by `npm run balance`. 300 runs per bot per city, 2700 full games, 145 seconds.
Net worth is in day-one dollars.

## Targets

| Target                                 | Goal         | Result |     |
| -------------------------------------- | ------------ | ------ | --- |
| Random reaches Stable or better        | under 5%     | 0.0%   | met |
| Sensible reaches Stable or better      | 45-65%       | 56.6%  | met |
| Sensible reaches Rich                  | 2-8%         | 7.6%   | met |
| Greedy reaches Rich more than Sensible | over 7.6%    | 56.2%  | met |
| Greedy collapses far more              | over 2x 0.0% | 19.1%  | met |
| Greedy ends Rich and Alone far more    | over 2x 3.0% | 56.2%  | met |

## By city

| Bot      | City          | Worst 10% | Median   | Best 10% | Stable or better | Rich  | Collapsed | Ever evicted |
| -------- | ------------- | --------- | -------- | -------- | ---------------- | ----- | --------- | ------------ |
| random   | detroit       | -$38,770  | -$13,644 | -$5,337  | 0.0%             | 0.0%  | 96.7%     | 0.0%         |
| random   | phoenix       | -$30,135  | -$16,454 | -$7,794  | 0.0%             | 0.0%  | 96.7%     | 0.0%         |
| random   | san-francisco | -$47,267  | -$19,492 | -$7,862  | 0.0%             | 0.0%  | 96.7%     | 0.0%         |
| sensible | detroit       | -$2,323   | $27,760  | $93,805  | 47.3%            | 5.7%  | 0.0%      | 0.0%         |
| sensible | phoenix       | $10,331   | $35,962  | $90,991  | 57.0%            | 5.3%  | 0.0%      | 0.0%         |
| sensible | san-francisco | $18,676   | $47,570  | $118,769 | 65.3%            | 11.7% | 0.0%      | 0.3%         |
| greedy   | detroit       | -$3,406   | $111,751 | $174,920 | 82.0%            | 61.0% | 17.0%     | 0.0%         |
| greedy   | phoenix       | $39,900   | $113,174 | $169,391 | 85.7%            | 57.7% | 9.3%      | 0.0%         |
| greedy   | san-francisco | -$5,408   | $105,145 | $167,709 | 65.0%            | 50.0% | 31.0%     | 0.0%         |

The gap between the easiest and hardest city for the sensible player is 18.0%.

## Endings

| Ending        | random | sensible | greedy |
| ------------- | ------ | -------- | ------ |
| rich          | 0.0%   | 4.6%     | 0.0%   |
| rich_alone    | 0.0%   | 3.0%     | 56.2%  |
| comfortable   | 0.0%   | 9.1%     | 0.0%   |
| stable        | 0.0%   | 39.9%    | 21.3%  |
| paycheck      | 0.0%   | 30.0%    | 3.3%   |
| broke_loved   | 0.0%   | 13.4%    | 0.0%   |
| back_to_start | 0.0%   | 0.0%     | 0.0%   |
| collapsed     | 96.7%  | 0.0%     | 19.1%  |
| walked_away   | 0.0%   | 0.0%     | 0.0%   |

## Does one strategy dominate?

Sensible runs that finished, by the job held at the end:

| Track       | Runs | Median   | Stable or better | Rich  |
| ----------- | ---- | -------- | ---------------- | ----- |
| food        | 234  | $30,962  | 50.0%            | 0.4%  |
| hospitality | 203  | $33,052  | 50.7%            | 4.9%  |
| office      | 178  | $76,927  | 89.9%            | 20.2% |
| care        | 147  | $21,022  | 30.6%            | 0.0%  |
| trades      | 92   | $33,564  | 47.8%            | 2.2%  |
| none        | 28   | $64,994  | 78.6%            | 21.4% |
| logistics   | 15   | $154,045 | 100.0%           | 80.0% |
| retail      | 3    | $45,954  | 100.0%           | 33.3% |

By business owned at the end:

| Business    | Runs | Median  | Stable or better | Rich  |
| ----------- | ---- | ------- | ---------------- | ----- |
| none        | 795  | $34,336 | 52.6%            | 6.5%  |
| cleaning    | 44   | $62,612 | 84.1%            | 6.8%  |
| food_cart   | 39   | $82,675 | 87.2%            | 28.2% |
| repair_shop | 22   | $70,966 | 90.9%            | 9.1%  |

## What went wrong

The last serious setback in sensible and greedy runs that ended below Stable:

| Setback                                                                                                 | Runs | Share |
| ------------------------------------------------------------------------------------------------------- | ---- | ----- |
| Robbed of $ on the street.                                                                              | 107  | 18.0% |
| Collapsed and woke up in the hospital. You had been hungry and exhausted for too long.                  | 71   | 12.0% |
| Collapsed and woke up in the hospital. You had been hungry for too long.                                | 57   | 9.6%  |
| Lost a job. Fired after 3 missed shifts.                                                                | 55   | 9.3%  |
| Collapsed and woke up in the hospital. You had gone too long without real sleep.                        | 39   | 6.6%  |
| Ana left. There had not been much time for them.                                                        | 27   | 4.6%  |
| Lost a job. Laid off from The Velvet Gasket, as announced. They gave you severance.                     | 26   | 4.4%  |
| Low income, no single disaster                                                                          | 25   | 4.2%  |
| Lost a job. Laid off from Kettledrum Field, as announced. They gave you severance and a good reference. | 21   | 3.5%  |
| Lost a job. Laid off from Mudlark Acres, as announced. They gave you severance and a good reference.    | 21   | 3.5%  |

## Pacing (sensible)

- First lease: day 20 at the median. 0.3% never got one.
- Days in Day mode: 35 at the median. Week mode: 474.
- Events per run: 54 at the median, 44 of them different.
