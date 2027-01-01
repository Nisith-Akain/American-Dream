# Decisions

Choices the specification left open, and the few places where the game departs from it.

## Time and pace

- **Every year has 365 days** and the run starts on Monday, March 1. A run is 43,800 hours.
- **Walking is free.** Time passes when you do something, not when you cross the street. Charging
  hours for it would have punished exploring. Trips across town are a short bus ride on screen, and
  the game says so.
- **Real time at normal speed:** no single activity takes longer than 2.4 seconds to watch, a week
  takes 10 seconds and a month 7. The specification suggested 20 and 10. With those, a successful
  run took over an hour, because careers need more weeks than the specification assumed.
- **"Three months of expenses"** for Month mode counts rent, groceries, phone, transport and debt
  payments, and accepts money in the index fund. Counting every bill kept players in Week mode for
  nearly two years.
- **A job offer counts as proof of income.** Landlords use your promised pay if it is higher than
  your last 30 days. Real landlords accept offer letters.
- **Big decisions happen in Day mode.** In Week and Month mode, buttons such as "Look for a better
  home" return you to Day mode and walk you there, so the faster modes need no rules of their own.

## Money

- **The ledger covers all money held:** cash, bank and savings together. Moving money between them
  is not an entry. Replaying the ledger always gives the current balance, and a test checks it.
- **Spending draws on cash, then the bank, then savings.** What is still missing becomes a debt.
- **Saving, investing and repaying work at any time,** as they would on a phone. Everything else
  needs you to be free.
- **Losing a home settles its mortgage.** It is sold for 80% of its value, or 94% if you sell it
  yourself. Any shortfall stays as a debt.
- **Leaving with rent unpaid follows you,** even if you move out before the removal date.

## People

- **One relationship at a time.** Starting to see someone ends any other, and the other person
  remembers.
- **Conversations are instant on screen.** They still cost their hour.
- **Friendship needs upkeep.** Closeness fades slowly without contact, and faster when you are close.
- **A ninth ending, Walked Away,** covers players who stop within 60 days. Broke but Loved applies
  only below the Stable amount.

## The bigger city

The goal was a much larger city, buildings to walk into, homes to buy, vacations, strangers and
many more characters, and later a city 10 to 20 times larger still. It has 1,280 blocks now. The
specification had one small map.

- **The middle is laid out by hand; the rest follows rules.** Each district has its own mix of homes,
  shops, towers, works, parks and fields. The same rules give the same city every time, so none of it
  is stored in a save.
- **There are many diners, and one kind of diner.** A job, a price or a character belongs to the kind
  of place. The player goes to the closest one, or picks a building on the city map.
- **Only what is near exists.** Blocks are drawn as the player comes close and forgotten behind them.
  The people and cars around the player are the same few, sent ahead again as the player moves on.
- **The people in the street are worked out from a number.** There are 50 for each part of town. A
  save holds only those the player has met, and at most 250 of them.
- **Things can be bought freely, but do not buy happiness by the pound.** The second treat of the day
  does less than the first, and everything a player owns adds at most 2.5 points of calm a day.
- **Three times as many jobs, each a little harder to get.** With 102 jobs instead of 32 there was
  always an opening somewhere, and careers went too fast. The chance of being hired is 30% lower for
  each application, set by playing games with the bots.
- **One room at a time.** Every place has an interior, drawn when the player walks in. Characters who
  work somewhere stand behind the counter there.
- **Homes belong to addresses.** Twenty-four homes stand on the map with prices as a share of the city's
  typical home. A lender takes 5, 10 or 20% down.
- **Strangers are events with a random name and face,** three a day at most. The people met by
  tapping them in the street are the same people the next time.
- **Vacations need a boss who agrees** and are worth less when they come close together.

## Stocks, violence and the law

The goal was realistic stocks, fighting and guns. The specification's tone still holds:
no gore, and no victim or attacker as a punchline.

- **Violence is fast and its consequences are slow.** A fight takes a few choices. Injury, arrest,
  court, a record and what people remember last for months.
- **Handing over the money almost always ends a robbery.** Fighting an armed person is a bad bet, and
  the game says so before the choice.
- **Death is possible, but never out of nowhere.** It takes a fight with someone armed, and it is the
  player who chose to stay in it.
- **Guns follow each state in outline:** background check, waiting period, purchase license and carry
  permit. DATA.md says which rules were confirmed on official pages and which were not.
- **Crime pays badly,** and a test checks that it does.
- **Single companies move daily** around the same yearly return as the index fund, so picking stocks
  is more exciting and not more profitable on average. Trades cost nothing, and gains are not taxed.
- **Left out:** gun brands, ammunition, drug dealing, violence at home, and harm to children or to
  oneself.

## Cars, police and a name in town

- **A chase is played on the map** for 22 seconds, on foot or by car. With less movement switched on,
  it is a short set of choices with dice instead. A simulated runner on the same map got away about
  six times in ten.
- **Jail is a place, not a pause.** Longer terms pass in a few stretches, and each one is a choice.
  Walking out is possible and rarely pays.
- **Reputation runs from 0 to 100** and starts in the middle. It counts with strangers, on first
  meetings and in job applications, and it drifts back slowly, because people forget.
- **Stolen cars sell for almost nothing,** so that stealing them is a story and not a career.

## Interface

- **Panels look like carbonless forms.** White is ordinary business, canary is what you can do, pink
  is trouble. The opponent is paperwork, so the interface is made of it.
- **Teaching is ten short tips,** each shown once when it becomes useful, instead of a tutorial.
- **The goal line is specific about work.** It names a job the player can apply for now, or exactly
  what the nearest one still needs.
- **One search box instead of a list of places.** Typing a place, a thing, a job, a car or a person
  goes there, and opens the right shelf. The side panel only holds what can be done here and now;
  the rest is folded, never removed.
- **E is the one key for whatever is in front of you.** A small sign over the closest person or car
  says what it will do. A car on the move only counts from the curb, so passing traffic does not
  keep offering itself. Clicking and tapping still work, from a little farther away.
- **The map is for looking, the search is for going.** Buildings are colored by use and named when
  close enough to read. Picking one shows the way, and a button goes there.
- **Zoom moves in whole steps** so that pixels stay square, and never so far out that more blocks are
  drawn than are kept ready.
- **Pay, a lost shift and the end of a day get a large moment.** Pay counts up with a sound. After a
  night's sleep a recap shows what was earned, what nearly went wrong and what is due. With reduced
  motion the sums appear at once.
- **Milestones reward and never punish.** Nothing is lost by missing a day, and no timer exists only
  to bring the player back.
- **The first paid day is certain.** Until anything has been earned, same-day work never turns the
  player away.
- **System fonts only.** Nothing is downloaded while playing.
- **Blocked actions stay visible with their reason,** and can still be reached by keyboard, because
  working out what is in the way is the early game.
- **Saves live in the browser** and are written once per day played, or once a week in the faster
  modes. There is one save. Starting a new run replaces it.
- **`?test` in the address** exposes the running game to the browser tests. It adds no other feature.

## Being rich

- **Money has somewhere to go.** From about $45,000 of net worth (day-one dollars) the player can buy
  stores, pay to change the city, and later buy cars nobody needs. Everyone can look before that, and
  is told how far they have to go.
- **Somebody else runs the store.** The player sets prices and pay and is paid every Monday. Owning
  is a decision now and then, not a second job on top of living.
- **Owning a cafe means every cafe.** The rules do not tell branches apart, so all of them carry the
  player's name, sell at half price to them, and are run from the same window.
- **No setting is simply the best.** High prices earn more now and cost standing; good pay costs more
  and brings it back. In an ordinary year stores bring roughly 20 to 25% of their price before tax. A recession
  makes restaurants, clubs and the hotel lose money, and makes every store cheaper to buy.
- **A store counts as an income** for living week by week or month by month.
- **A store loan is separate from other debts,** and routine payments do not pay it off early. After
  four missed payments the bank takes the store, not the player's home.
- **Influence is visible and limited.** Prices and pay in owned stores move the whole city by at most
  about 0.6% a month. Projects move wages, rents, prices or confidence for some months, two at a time.
  The Stores window always says what is the player's doing. The harmful ones cost reputation.
- **The finest cars are never parked on the street,** so they cannot be stolen. They only ever belong
  to whoever paid for them. A second car needs a home of one's own to stand at.
- **The five years still end the run,** with the same card. Whoever is alive and free may then keep
  playing the same life for as long as they like.

## The physical world

- **Things are done where they stand.** Every home, rental and shop has its own floor plan. Sleeping
  means walking to the bed, washing to the shower, cooking to the stove. Space uses the thing in front
  of the player indoors, and strikes outdoors.
- **The list of actions is folded away, not removed.** It opens with B. It stays open for players who
  ask for reduced motion, and everything can still be done from it.
- **Furniture that is not bought yet is a chalk outline,** so a home shows what it could become.
- **Shop games are played once a day and pay little.** They make places differ. They are not a living,
  and a test checks that.
- **Guns have plain names** (handgun, shotgun, rifle), and ammunition is not counted.
- **A chase is worth one to five stars.** More stars bring more officers, guns and a helicopter. What
  was taken from a till is only paid to someone who gets away, and an arrest takes every weapon.
- **A layoff is announced two weeks ahead** and pays severance, so that losing a job is a setback to
  plan for and not a surprise.
- **The forecast of net worth leaves out investment growth** and says so, because it is a straight line
  from this month and not a promise.
- **The daily challenge is the same city and seed for everyone,** by UTC date. There is no server, so
  results are compared by sending them to each other. Missing a day costs nothing.

## Playing with friends

The goal was a download, a server on the local network, a question to the host for everyone who
wants in, one world for everybody, and a chat room.

- **One world, separate lives.** The city, the weather, the economy and the stock market are the same for
  everybody. Money, needs, jobs, homes and what characters think of you are each player's own.
- **The shared part is worked out, not sent.** In a shared world its luck comes from the seed and the day
  alone (`worldRng`). Someone who joins on day 40 lives through the same 40 days. Playing alone uses the
  same numbers as before, so old saves and the balance report still hold.
- **Money can still bend the world a little.** City projects and store prices move the economy of the
  player who pays for them, as they do alone. Others do not feel it.
- **Nobody gets more than a day ahead.** Time passes when a player does something, so clocks drift. At
  midnight the game waits for whoever is up to three days behind. It does not wait for somebody who has
  touched nothing for a minute, or who joined much later. The host can switch it off.
- **Players cannot hurt or rob each other.**
- **The server is part of the game** of whoever starts it, and closes with it. It passes on places and
  chat, and knows nothing about money.
- **Everybody has to be let in once.** After that they hold a pass for that world, until they are removed.
- **A browser is enough to join.** The host's game hands out its own page on the port it already uses, and
  talks WebSocket with it (`src/net/web.ts`). Only the page that came from there may connect, only under a
  local address, and the host is asked as always. It is plain http, like the rest of the game's traffic.
  Lives and passes stay in that browser. The host can switch it off.
- **Local networks only.** Connections from other addresses are cut, every message is checked against a
  fixed shape, and floods are dropped. Chat is not encrypted, as is usual for games on a home network.
- **The page never touches the network.** It talks to the app through seven checked messages.

## A quieter screen

- **Only the city, and what floats on it.** There is no bar along the top. The clock, the money and the
  goal float on the street, and the five needs are circles that empty next to the face.
- **At most three things in the corner.** Two that fit the moment (`src/ui/quick.ts`), and the work button.
  Big or final decisions are never suggested there. The full list is still one key away (B).
- **The street starts close up.** The usual view is one step nearer on a computer screen.
- **An interview is played, not rolled.** Three rounds; how many must be won (one, two or three) comes from
  the same odds as before, so skills, a phone, a clean shirt and a record still count. The rounds it takes
  are an estimate. Bots send no score and still roll, so the balance report does not measure how often a
  person is hired.

## A city worth looking at

- **Four sizes, chosen by the host.** Town, city, big city and huge. The middle of the city is the same in
  each, and everything needed to live is there. A game played alone uses the size `city`, as before.
- **The demo is the same game, smaller.** `npm run build:demo` puts it in `docs/play/`, where the game's page
  serves it: the size `town`, a third of the people in the street and under half of the cars. See `src/demo.ts`.
- **Many drawings, one city.** 211 rooms and 156 fronts are data in `src/game/packs/`, checked by
  `npm test`. Which one a building gets follows from where it stands, so everybody sees the same.
  The best known place of each kind keeps its old look.
- **Every house has a door that opens.** Someone lives there. One in three does not want visitors.
- **A thief caught in the act is dealt with in the street.** Whoever was robbed comes after the player,
  who can hit back with what they carry, or run. Bots, and players with reduced motion, still get the
  older result, so the balance report does not measure this. Half of the shoplifters who are caught meet
  the staff instead of the police: an estimate.
- **Choices are carried out where they belong.** Picking one walks the player to the counter, desk or bed
  first. With reduced motion it happens at once.
- **A world can be kept.** The file holds the city, its size and seed, and the life of whoever saved it,
  not the lives of the other players.

- **The bank is an app.** Behind the face, under Options (K): accounts, investing, debts and activity, with
  any amount typed in. It uses the rules that were there already. Opening the account still takes a visit.
- **Closer from the start, with smaller words.** Names, signs and speech have a size on the screen, not in
  the street, so they no longer grow with the zoom.

## Technology

- **TypeScript 6.0, not 7.** The linter did not support 7 when this was built.
- **No build step for tools.** The bots and checks run directly in Node 22.18 or later.
- **No dependencies beyond Phaser and Zod** at run time. The desktop app adds Electron.

## The first minute

- A new life offers a tutorial that asks for one thing at a time and waits until it has been done. Doing beats
  reading, and nothing is blocked meanwhile: every key keeps working, and any step can be skipped.
- "I've played before" is on every card. The answer is kept on the computer, so nobody is asked twice.
- Tips stay quiet until it is over, so there is never more than one voice.

## An easier start

- The usual start is still nobody with nothing. Money, a job and a more able person are choices, not the default.
- Every person is worse at something, except the usual one. What the page says about them is read from the numbers.
- In a shared world the host decides the money and the job, so that it is fair, and everybody picks who they are.
- The money is in the bank with an ID to go with it: cash would be stolen on the first night.
- The daily challenge starts the same for everybody, or the results could not be compared.

## The start screen

- It is the player's own street: the city, the person, the money, the job and the difficulty all show in the picture.
- Only a city, a person and a name are asked for. Everything else has a sensible default and is behind Options.
- The sign of day one leaves by itself after a few seconds, or at once with its button, so nobody has to wait.
- A new city needs no new art to be playable: it borrows one of the three streets.
