# American Dream

**You start homeless with $0 in a real US city, with real rents, wages and prices. Can you make it?**

![A pixel person climbs a flight of stairs from homeless to millionaire, and their clothes change on the way](docs/media/climb.gif)

### [Play the demo in your browser](https://nisith-akain.github.io/American-Dream/play/) or [download the game](https://nisith-akain.github.io/American-Dream/)

The demo is the same game in a smaller city. The whole game is free, for Windows 10 or newer, and news
about it is on the download page.

![The start screen: choose a city and who to be](docs/media/start.png)

## What the numbers say

Bots played 2,700 full games to check the balance.

- **Getting rich mostly meant ending up alone.** A bot that chased money and ignored its health and
  its friends got rich in 54% of its games. In all of those, nobody was left to call. In 19% it collapsed
  instead. A bot that looked after itself got rich 8% of the time and almost never collapsed.
- **The city with the lowest rent was the hardest.** The sensible bot reached a stable life in 46% of
  its games in Detroit, against 56% in Phoenix and 68% in San Francisco, where a studio costs more
  than twice as much. Pay is higher there too.

These are results of this game's model, not a study of real lives. The full numbers are in
[docs/BALANCE.md](docs/BALANCE.md).

## Play with friends

Everybody has to be on the same network. Up to eight can play.

1. One player picks **Play with friends**, chooses how big the world is, and opens it.
2. The others pick **Play with friends** and join it from the list.
3. The first player gets a question for each of them, and lets them in.

Everybody walks the same city with the same weather, prices and stock market, and can talk in the chat
(**T**). Each player lives their own life, which is saved on their own computer. The world is open for
as long as the player who started it is in it.

Friends without the game can join too, from a phone or any computer on the same network: they open the
address shown in the host's chat, such as `http://192.168.1.20:47625`, in a web browser.

**Download this world**, in the chat, saves the city and your life in it as a `.dream` file. Anybody can open
that file under **Play with friends** and go on from there.

## Run it from the code

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
npm install
npm run dev          # play it locally
npm run check        # types, lint, formatting, data and tests
npm run balance      # play thousands of games without a browser and report how they went
npm run desktop:exe  # make the Windows files in release/
npm run build:demo   # make the browser demo in docs/play/
```

There is no account, and the game sends nothing over the internet.

## Add a city, job, character or event

These are JSON files in `src/data/`, and so are homes, trips, companies, stores and cars. No code needed.
[docs/MODDING.md](docs/MODDING.md) walks through each, including a complete new city you can copy.

## Where the numbers come from

Wages, rents, prices and taxes carry a source and a date, or are openly marked as estimates. Not every
number is official: some come from third-party pages, and a good share are estimates.
[docs/DATA.md](docs/DATA.md) lists them all, and the game has a "Where do these numbers come from?" screen.

Some things are changed to make a game of it, and those changes live in `src/data/balance.json`,
apart from the real figures.

## What brought me to make this game

I started out experimenting with a simple banking system, but when Opus 5.6 released, I saw an opportunity
to expand that basic concept into a much deeper, more immersive game.

## License

Copyright (c) 2026-2027 Nisith Akain. The game belongs to me.

You may play it, read the code, change it and share it for free, as long as it is not commercial and
this notice stays with it. Nobody else may sell it or make money from it. The terms are the
[PolyForm Noncommercial License 1.0.0](LICENSE).

The fonts and libraries in it belong to their makers: see [docs/CREDITS.md](docs/CREDITS.md).
