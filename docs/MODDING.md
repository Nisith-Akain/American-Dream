# Modding

Cities, jobs, gigs, characters, events and dialogue are JSON files in `src/data/`. Adding one
needs no code. The game finds every file when it is built.

After any change, run:

```sh
npm run check:data   # names the file entry and the problem if something is wrong
npm test
```

| To add      | Put it in                                            |
| ----------- | ---------------------------------------------------- |
| a city      | a new file, `src/data/cities/<id>.json` (one object) |
| a job       | a list in `src/data/jobs/*.json` (not `gigs.json`)   |
| a gig       | the list in `src/data/jobs/gigs.json`                |
| a character | a list in `src/data/npcs/characters*.json`           |
| dialogue    | a list in `src/data/npcs/dialogue*.json`             |
| an event    | a list in `src/data/events/*.json`                   |

Ids are `lower_snake_case` (city ids are `lower-kebab-case`) and must be unique within their kind.
Unknown fields are rejected, so a typo cannot be silently ignored. The full rules are in
`src/data/schemas/index.ts`.

## A city, start to finish

Save this as `src/data/cities/millbrook.json`. Millbrook is made up, and every number in it is an
openly marked estimate.

Every number is a "figure". It is one of two things:

- **sourced**: `"isEstimate": false`, with a `sourceUrl` and a `sourceDate`;
- **estimated**: `"isEstimate": true`, `sourceUrl` set to `null`, and a `note` saying how you got it.

Never present an estimate as sourced. List estimates for real cities in `docs/DATA.md`.

```json
{
  "id": "millbrook",
  "name": "Millbrook",
  "state": "OH",
  "blurb": "A made-up river town. Cheap rooms, thin pay, long bus waits.",
  "minimumWage": {
    "value": 11,
    "unit": "usd_per_hour",
    "sourceUrl": null,
    "sourceDate": null,
    "isEstimate": true,
    "note": "Invented."
  },
  "wages": {
    "dishwasher": {
      "value": 14,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "line_cook": {
      "value": 16,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "kitchen_manager": {
      "value": 27,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "laborer": {
      "value": 19,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "trades_apprentice": {
      "value": 19,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "electrician": {
      "value": 28,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "office_clerk": {
      "value": 19,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "bookkeeper": {
      "value": 22,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "operations_manager": {
      "value": 40,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "home_health_aide": {
      "value": 15,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "nursing_assistant": {
      "value": 18,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "licensed_practical_nurse": {
      "value": 29,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "gigs": {
    "dayLabor": {
      "value": 13,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "movingHelp": {
      "value": 17,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "delivery": {
      "value": 11,
      "unit": "usd_per_hour",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "canRedemption": {
      "value": 0.02,
      "unit": "usd_per_container",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "housing": {
    "motelWeekly": {
      "value": 320,
      "unit": "usd_per_week",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "sharedRoom": {
      "value": 520,
      "unit": "usd_per_month",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "studio": {
      "value": 780,
      "unit": "usd_per_month",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "oneBedroom": {
      "value": 920,
      "unit": "usd_per_month",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "homePrice": {
      "value": 140000,
      "unit": "usd",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "food": {
    "groceriesWeek": {
      "value": 68,
      "unit": "usd_per_week",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "cheapMeal": {
      "value": 8,
      "unit": "usd_per_meal",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "restaurantMeal": {
      "value": 17,
      "unit": "usd_per_meal",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "transport": {
    "busFare": {
      "value": 1.75,
      "unit": "usd_per_ride",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "monthlyPass": {
      "value": 55,
      "unit": "usd_per_month",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "usedBike": {
      "value": 90,
      "unit": "usd",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "shelter": {
    "beds": {
      "value": 180,
      "unit": "count",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "unsheltered": {
      "value": 240,
      "unit": "count",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "healthcare": {
    "hospitalVisit": {
      "value": 2100,
      "unit": "usd",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "clinicVisit": {
      "value": 35,
      "unit": "usd",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "tax": {
    "stateIncome": {
      "value": 2.75,
      "unit": "percent",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "localIncome": {
      "value": 1.5,
      "unit": "percent",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "sales": {
      "value": 7,
      "unit": "percent",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "climate": {
    "summerHigh": {
      "value": 85,
      "unit": "degrees_f",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    },
    "winterLow": {
      "value": 21,
      "unit": "degrees_f",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  },
  "documents": {
    "stateId": {
      "value": 10,
      "unit": "usd",
      "sourceUrl": null,
      "sourceDate": null,
      "isEstimate": true,
      "note": "Invented."
    }
  }
}
```

`npm run check:data` should now list `millbrook` among the cities. Amounts are today's dollars on
day one; inflation is applied by the game.

To see how a city plays before you share it, run the balance tool, `npm run balance`, and compare
its results with the other cities'. Tune the game in `src/data/balance.json`, never by bending a
city's real numbers.

### Gun law for the new city

`src/data/balance.json` needs one entry under `crime.gunLaw`, or the game refuses to start and says
so. Look the rules up for the state, and note the source in DATA.md:

```json
"your-city": { "waitDays": 0, "permit": true, "license": false, "assaultBarYears": 0 }
```

`permit` means carrying needs one, `license` that buying needs one, and `assaultBarYears` how long an
assault conviction stops a sale.

## A job

Add an object to a list in `src/data/jobs/`:

```json
{
  "id": "night_stocker",
  "track": "food",
  "level": 1,
  "title": "Night stocker",
  "employer": "Corner Market",
  "wageKey": "dishwasher",
  "place": "market",
  "days": [0, 1, 2, 3, 4],
  "startHour": 17,
  "hours": 6,
  "requires": { "items": ["id_card"], "skills": {}, "trackDays": 0, "address": false },
  "mainSkill": "labor",
  "skillGains": { "labor": 0.3 },
  "strain": { "sleep": -1, "food": -0.5, "hygiene": -1.5, "calm": -0.4, "health": 0 },
  "openings": 0.5,
  "layoffRisk": 0.03
}
```

- `track` is `food`, `trades`, `office` or `care`; `level` is 1 to 3.
- `wageKey` picks which wage in the city file pays this job. New keys need code.
- `days` run from 0 (Monday) to 6 (Sunday).
- `requires.trackDays` is days already worked in the same track.
- `strain` is the change to each need per hour worked.
- `openings` is the chance of being hired before the player's own odds; `layoffRisk` is monthly.

A gig has the same spirit but its own fields: copy one in `gigs.json`. Its `payKey` is one of
`dayLabor`, `movingHelp`, `delivery`, `canRedemption` or `dishwasher`.

Places are fixed: `shelter`, `labor_office`, `diner`, `park`, `library`, `clinic`, `bank`,
`loan_shop`, `market`, `motel`, `apartments`, `offices`, `county`, `bus_stop`. Items are `id_card`,
`phone`, `bike`, `work_clothes`, `bus_pass`. Skills are `labor`, `service`, `technical`, `people`.

## A character

```json
{
  "id": "noor",
  "name": "Noor Haddad",
  "age": 34,
  "pronouns": "she",
  "role": "Runs the laundromat",
  "blurb": "Knows whose socks are whose, and says nothing.",
  "traits": { "generosity": 0.6, "honesty": 0.8, "ambition": 0.5, "patience": 0.7 },
  "start": { "met": false, "trust": 35, "affection": 30, "respect": 40, "mood": 55 },
  "employed": true,
  "romance": false,
  "canHost": false,
  "canHire": false,
  "help": "cash",
  "goal": {
    "text": "buy a second dryer",
    "pace": 4,
    "risk": 0.05,
    "achieved": "bought the second dryer",
    "failed": "had to sell the first dryer"
  },
  "schedule": [{ "days": "all", "from": 8, "to": 20, "place": "market" }],
  "links": [{ "to": "mei", "strength": 0.5 }],
  "look": { "skin": 2, "hair": 1, "top": 4, "style": "bun" }
}
```

- `traits` run from 0 to 1. `help` is `none`, `food`, `cash`, `work`, `address`, `vouch` or
  `training`.
- `schedule` says where they are; hours not listed mean they cannot be found.
- `links` are who they gossip to. Each `to` must be an existing character.
- `goal.achieved` and `goal.failed` finish the sentence "Noor ...".
- `romance`, `canHost` (has a couch) and `canHire` (can work for the player) switch those options on.

A few characters have special parts in the code (`gus` is the landlord, `ray` runs day labor,
`dolores` the shelter, `walt` helps businesses, `derek` is the rival). New characters get all the
ordinary behaviour, but not those parts.

**Give every new character their own lines.** There are no shared lines for `greet`, `greet_warm`,
`greet_cold`, `chat` or `goal`, so write at least one of each (three or more is better). A
character with `romance` also needs `flirt_yes`, `flirt_no`, `date_good`, `date_flat`,
`commit_yes`, `commit_no` and `break_up`.

## Dialogue

```json
{
  "id": "noor_greet_1",
  "npc": "noor",
  "intent": "greet",
  "conditions": [],
  "text": "Dryer three eats quarters. Hi."
}
```

- `npc` is a character id, or `any` for a line anyone can say.
- `text` is up to 240 characters and may use `{player}`, `{city}`, `{month}`, `{detail}`, `{from}`
  and `{goal}`.
- A line with `"intent": "memory"` also needs `"memory"`, the kind of memory it quotes. Lines with
  `{from}` are only used for things heard second hand; lines without it only for things seen first
  hand, so write both.

## An event

```json
{
  "id": "lost_sock",
  "category": "luck",
  "trigger": "random",
  "weight": 1,
  "cooldownDays": 60,
  "once": false,
  "conditions": [["money", ">=", 5]],
  "npc": null,
  "title": "The odd sock",
  "text": "A sock in the dryer is not yours. It is a very good sock.",
  "choices": [
    {
      "label": "Pay $2 to wash it and keep it",
      "hint": "Costs $2. Warm feet.",
      "conditions": [["money", ">=", 2]],
      "blocked": "You need $2",
      "outcomes": [
        {
          "weight": 1,
          "text": "It is the best thing you own.",
          "effects": [
            { "type": "money", "amount": -2, "reason": "Laundry" },
            { "type": "need", "need": "calm", "amount": 4 }
          ]
        }
      ]
    },
    {
      "label": "Leave it",
      "hint": "No cost.",
      "conditions": [],
      "outcomes": [{ "weight": 1, "text": "Someone will miss it.", "effects": [] }]
    }
  ]
}
```

- **Always include one choice with no conditions**, so nobody gets stuck. A test checks this.
- Write money in day-one dollars, both in numbers and in `$` amounts in text. The game shows and
  charges today's prices.
- A condition is `[fact, operator, value]`. Operators: `== != >= <= > < in not_in`. All must hold.
  Facts include `money`, `savings`, `debt`, `networth`, `credit`, `day`, `year`, `season`,
  `weekend`, `housing`, `housing_rank`, `rent_owed`, `eviction`, `job`, `employed`, `track`,
  `job_level`, `performance`, `days_on_job`, `business`, `phase`, `weather`, `friends`, `partner`,
  `collapses`, `city`, `sleeping_rough`, `need.<need>`, `skill.<skill>`, `has.<item or bank>`,
  `flag.<name>` and `npc.<id>.<met|gone|employed|trust|affection|respect|mood|romance|owes_you|you_owe>`.
- `weight` sets how often an event or outcome is picked compared with the others.
- Effects: `money`, `need`, `skill`, `credit`, `debt`, `item`, `relationship`, `remember`,
  `schedule`, `flag`, `npc_loan`, `npc_leaves`, `npc_job`, `performance`, `lose_job`, `couch`,
  `lose_housing`, `time`, `crisis`, `moment`.
- **A consequence later:** give the follow-up `"trigger": "chained"` and start it with
  `{ "type": "schedule", "event": "<id>", "minDays": 7, "maxDays": 14 }`.
- **Something a character starts:** use `"trigger": "npc"` with an `initiative` (`invite_out`,
  `ask_loan`, `offer_work`, `offer_couch`, `give_gift`, `share_news`, `ask_favor`, `betray`,
  `confess` or `move_away`). Inside it, the id `self` means that character and `{npc}` their name.
- **A stranger:** use `"trigger": "stranger"`. `{stranger}` is their name, which is random, as is their
  face, so write "they". `"places": ["cafe"]` limits where it can happen.
- **Violence and the law:** `fight` (`weapon`, `robbery`, `opener`) starts a confrontation, `arrest`
  (`crime`) and `fighting` (`amount`) do what they say. Facts: `armed`, `record`, `charged`,
  `fighting`, `stocks`.
- Keep it kind: homelessness, addiction, disability and illness are never the joke.

## A home, a trip or a company

- **Homes** are in `src/data/homes.json`. Each stands on one of 24 lots, `lot_1` to `lot_24`.
  `priceShare` is the price as a share of the city's typical home.
- **Trips** are in `src/data/trips.json`, with days, cost in day-one dollars and a `note` on what the
  cost includes.
- **Companies** are in `src/data/stocks.json`. `beta` is how strongly the price follows the market and
  `volatility` how much it swings by itself in a year. Use invented names only.

## Something to buy

Add an entry to `src/data/goods.json`:

```json
{
  "id": "kite",
  "name": "Paper kite",
  "blurb": "Needs wind, and an afternoon.",
  "price": 9,
  "aisle": "hobby",
  "places": ["mall", "market"],
  "use": { "calm": 4 },
  "comfort": 0.05
}
```

`use` is what it does once, when it is bought. Leave out `comfort` for things that are used up; with
it, the thing is kept and adds that much calm each day. Add `"needsRoom": true` for furniture. The
aisles are listed in `AISLES` in `src/data/schemas/index.ts`.

## A car

Cars are in `src/data/cars.json`. `speed` is 1 for an ordinary car, `lock` is how hard it is to steal
from 0 to 1, and `color` must be one that the map can draw. Use invented names, not brands.

## People in the street

`src/data/residents.json` holds first names, last names, jobs and the lines they say: `first` when
they meet the player, `again` later on, `warm` to a friend and `cold` to someone they distrust. Never
use the full name of a real person.

## The city itself

`src/game/map.ts` lays out the city. `PLAN` and `NAMED` are the middle, by hand. `OUTER` lists the
other districts with their center and their mix, and `BRANCHES` says what can stand behind a door. A
new kind of place needs an id in `PLACE_IDS`, a name and a shape in `map.ts`, a room in `rooms.ts`,
and a sign and an icon in `cityArt.ts`. The tests say which of these is missing.
