/** Puts the city, the interface and the simulation together. */
import { findDesktop } from '../net/browser.ts';
import { bankApp } from './bankApp.ts';
import { copyText } from './copy.ts';
import type { GameData } from '../data/schemas/index.ts';
import type { Look } from '../game/art.ts';
import { createAudio } from '../game/audio.ts';
import { SOLO_SIZE } from '../demo.ts';
import { homeOfResident, placeInfo, placeName, type Place, useMap } from '../game/map.ts';
import { policeArmed, starsOf } from '../sim/life/law.ts';
import { knownAs, personOf, residentOptions } from '../sim/life/residents.ts';
import { carLotScreen, carPicture } from './cars.ts';
import { find, suggest, type Finder, type Hit } from './find.ts';
import { searchBox } from './searchBox.ts';
import { cityMap } from './cityMap.ts';
import type { ChaseView } from '../game/pursuit.ts';
import { createCity, type City, type SceneView } from '../game/scene.ts';
import type { Player } from '../net/protocol.ts';
import type { SharedWorld } from '../net/world.ts';
import { dayOf, hourOfDay } from '../sim/core/clock.ts';
import { createGame } from '../sim/core/newGame.ts';
import { giveHeadStart, NO_START } from '../sim/work/headStart.ts';
import { formatMoney, netWorth } from '../sim/core/prices.ts';
import { armOf, armsOf, bedPlace, liquid } from '../sim/core/status.ts';
import { HUSTLES } from '../sim/work/workSystem.ts';
import { interiorOf, NO_DWELLING, standFor, type Interior, insideOf } from '../game/rooms.ts';
import { packRoomOf } from '../game/packs.ts';
import { RENTALS } from '../game/homes.ts';
import { direct, goalThing, thingsIn, type Thing } from './things.ts';
import { spotGame } from './spotGame.ts';
import {
  DIFFICULTIES,
  type Action,
  type ActionOption,
  type Arm,
  type GameState,
  type PlaceId,
} from '../sim/core/types.ts';
import { canPlayOn, playOn } from '../sim/events/endings.ts';
import { viewEvent } from '../sim/events/eventSystem.ts';
import { carOf } from '../sim/life/streetSystem.ts';
import { npcPlace } from '../sim/npc/npcSystem.ts';
import { debugPanel } from './debugPanel.ts';
import { DIFFICULTY_NAMES, DIFFICULTY_NOTES } from './difficulty.ts';
import { closeAllDialogs, dialogOpen, onDialogs, openDialog } from './dialog.ts';
import { h, installExplanations, refill } from './dom.ts';
import { createFaceMenu } from './faceMenu.ts';
import { currentGoal } from './goals.ts';
import { createHud } from './hud.ts';
import { quickOptions } from './quick.ts';
import { applyChance, interviewWins } from '../sim/work/workSystem.ts';
import { jobList } from './jobList.ts';
import { DAILY_DAYS, isDaily, makeLink, readLink } from './link.ts';
import { openLobby } from './lobby.ts';
import { createPanel, type PanelView } from './panel.ts';
import { actionButton, capital, keyHint, portrait, trustWords, playerLook } from './parts.ts';
import { downloadSave, pickSaveFile, readSaveFile, downloadWorld } from './saveFile.ts';
import { talkWindow } from './people.ts';
import { resultScreen } from './result.ts';
import {
  lifeScreen,
  moneyScreen,
  newsScreen,
  peopleScreen,
  settingsScreen,
  type Screen,
} from './screens.ts';
import { Session, type Speed } from './session.ts';
import { sourcesScreen } from './sources.ts';
import {
  addEnding,
  endingsFound,
  clearRun,
  loadRun,
  loadSettings,
  saveRun,
  saveSettings,
  type Settings,
} from './storage.ts';
import {
  banner,
  dayNumber,
  lossOf,
  newDay,
  openedDay,
  paydayOf,
  recapScreen,
  watch,
  type Banner,
  type Day,
} from './recap.ts';
import { nextTip } from './tips.ts';
import { titleScreen, type NewRun } from './title.ts';
import { storesScreen } from './stores.ts';
import { shopScreen } from './shop.ts';
import { createTogether, webLink } from './together.ts';
import { createTutorial, lessons } from './tutorial.ts';
import { isLeaving, leaving } from './leaving.ts';
import { workButton, workChoices, type WorkButton } from './work.ts';

const SPEEDS: readonly Speed[] = [0, 1, 2, 4];

export function startApp(root: HTMLElement, data: GameData): void {
  const settings = loadSettings();
  /** The way to other players: the app, or the game that handed out this page. */
  const desktop = findDesktop();
  const audio = createAudio();
  let stopRun: (() => void) | null = null;
  /** The world shared with friends, while the player is in one. */
  let shared: SharedWorld | null = null;

  function applySettings(next: Settings): void {
    document.documentElement.style.fontSize = `${next.textSize}%`;
    document.documentElement.classList.toggle('still', next.reducedMotion);
    audio.setVolume(next.volume);
    saveSettings(next);
    settingsChanged();
  }
  let settingsChanged = (): void => undefined;
  const openSettings = (): void => {
    openDialog(settingsScreen(settings, applySettings).el, { title: 'Settings' });
  };
  const openSources = (cityId: string): void => {
    openDialog(sourcesScreen(data, cityId), {
      title: 'Where do these numbers come from?',
      look: 'wide',
    });
  };

  function showPage(...nodes: Node[]): void {
    stopRun?.();
    stopRun = null;
    closeAllDialogs();
    root.replaceChildren(...nodes);
    installExplanations(root);
    window.scrollTo(0, 0);
  }

  function showTitle(): void {
    shared?.leave();
    shared = null;
    useMap(SOLO_SIZE);
    audio.setMusic('off');
    const saved = loadRun();
    const link = readLink(location.hash);
    // Playing puts the run in the address, so after a reload the link can be the player's own.
    const own = saved !== null && link.seed === saved.seed && link.cityId === saved.cityId;
    const title = titleScreen({
      data,
      link: own ? { cityId: link.cityId, seed: null } : link,
      saved,
      found: endingsFound(),
      onStart: (run) => {
        const begin = (): void => title.setOff(run, () => startNew(run));
        if (!saved || saved.ending) {
          begin();
          return;
        }
        const close = openDialog(
          h(
            'div',
            { class: 'action-group' },
            h('p', null, 'Starting a new run deletes the one saved in this browser.'),
            h(
              'button',
              {
                type: 'button',
                class: 'primary',
                onClick: () => {
                  close();
                  begin();
                },
              },
              'Start new run',
            ),
            h(
              'button',
              { type: 'button', class: 'secondary', onClick: () => downloadSave(saved) },
              'Export the old run first',
            ),
            h(
              'button',
              { type: 'button', class: 'secondary', onClick: () => close() },
              'Keep my run',
            ),
          ),
          { title: 'Replace your run?' },
        );
      },
      onContinue: play,
      onExport: downloadSave,
      onImport: () => importSave(loadRun()),
      onSettings: openSettings,
      onSources: openSources,
      onFriends: desktop ? playTogether : null,
      guestOf: desktop?.guestOf ?? null,
    });
    showPage(title.el);
  }
  function playTogether(run: NewRun): void {
    openLobby({
      ...{ desktop: desktop!, data, run, name: settings.friendName },
      onEnter: (world, name) => {
        settings.friendName = name;
        saveSettings(settings);
        shared = world;
        world.onEnd = (why) => {
          shared = null;
          // Reading how a life turned out does not need the others.
          if (stopRun === null) return;
          showTitle();
          openDialog(
            h('p', null, `${why} Your life in ${world.world.name} is saved on this computer.`),
            { title: 'You are not in the world any more' },
          );
        };
        history.replaceState(null, '', location.pathname + location.search);
        const saved = loadRun(world.world.id);
        if (saved && !saved.ending && saved.seed === world.world.seed) play(saved);
        else startShared(world, { ...run, name });
      },
    });
  }
  /** A new life in a shared world: the same bench, on the first day, in the same city. */
  function startShared(
    { world, rules }: SharedWorld,
    { name, sprite, difficulty, who }: Pick<NewRun, 'name' | 'sprite' | 'difficulty' | 'who'>,
  ): void {
    const { cityId, seed } = world;
    const state = createGame(data, { cityId, seed, name, sprite, shared: true });
    // Who somebody is, is up to them. What they begin with is up to the host.
    giveHeadStart(state, data, who, rules.start ?? NO_START);
    if (difficulty) state.difficulty = difficulty;
    play(state, true);
  }
  function startNew(run: NewRun): void {
    history.replaceState(null, '', makeLink(location.href, run.cityId, run.seed));
    const state = createGame(data, run);
    giveHeadStart(state, data, run.who, run.start ?? NO_START);
    if (run.difficulty) state.difficulty = run.difficulty;
    play(state, true);
  }
  /** `current` is the run that loading another one would replace. */
  function importSave(current: Readonly<GameState> | null): void {
    const tell = (title: string, ...body: Node[]): (() => void) =>
      openDialog(h('div', { class: 'action-group' }, ...body), { title });
    const load = (state: GameState): void => {
      history.replaceState(null, '', makeLink(location.href, state.cityId, state.seed));
      const kept = saveRun(state);
      play(state);
      if (!kept) {
        tell(
          'Not saved',
          h('p', null, 'The run is loaded, but this browser is not letting the game save it.'),
        );
      }
    };
    pickSaveFile((text) => {
      let state: GameState;
      try {
        state = readSaveFile(data, text);
      } catch (error) {
        tell('That file did not load', h('p', null, (error as Error).message));
        return;
      }
      if (!current || current.ending) {
        load(state);
        return;
      }
      const close = tell(
        'Replace your run?',
        h('p', null, 'The file takes the place of the run saved in this browser.'),
        h('button', { type: 'button', class: 'primary', onClick: () => load(state) }, 'Load file'),
        h('button', { type: 'button', class: 'secondary', onClick: () => close() }, 'Keep my run'),
      );
    });
  }
  function showResult(state: Readonly<GameState>): void {
    const worldId = shared?.world.id ?? null;
    clearRun(worldId);
    audio.setMusic('off');
    audio.play('ending');
    const { cityId, seed, player } = state;
    showPage(
      resultScreen(
        state,
        data,
        (same) => {
          if (state.shared) {
            if (same && shared) startShared(shared, { ...player, difficulty: state.difficulty });
            else showTitle();
          } else if (same) {
            const { difficulty = 'easy' } = state;
            startNew({ cityId, seed, name: player.name, sprite: player.sprite, difficulty });
          } else {
            history.replaceState(null, '', location.pathname + location.search);
            showTitle();
          }
        },
        canPlayOn(state)
          ? () => {
              playOn(state as GameState);
              if (worldId !== null && shared === null) {
                // The world closed while the player was reading. This life waits there for them, and
                // does not take the place of the one they play alone.
                saveRun(state, worldId);
                showTitle();
              } else play(state as GameState);
            }
          : null,
        addEnding(state.ending!.id),
      ),
    );
  }

  /** `fresh` is a life that starts now, not one that goes on. */
  function play(initial: GameState, fresh = false): void {
    useMap(shared?.world.size ?? SOLO_SIZE);
    // Easy unless a level has been picked. The rules themselves read "no level" as normal, which
    // is what the balance runs measure.
    initial.difficulty ??= 'easy';
    let at: PlaceId | null = initial.player.place;
    let lastPlace: PlaceId = initial.player.place;
    let shownNotices = initial.events.notices.at(-1) ?? null;
    let money = liquid(initial);
    let shownEntry = initial.finance.ledger.at(-1) ?? null;
    let day = openedDay(initial);
    let asleep = false;
    let wokeUp = false;
    let nextBanner: Banner | null = null;
    let open: Screen | null = null;
    let eventOpen = false;
    let finished = false;
    let city: City | null = null;
    let things = new Map<number, Thing>();
    /** Something to do as soon as the player gets to where it is done. */
    let onArrival: { place: PlaceId; action: Action } | null = null;

    const world = shared;
    const session = new Session(data, initial, () => render(), world);
    const stage = h('div', { class: 'stage', 'aria-hidden': 'true' });
    const toasts = h('div', {
      class: 'toasts',
      role: 'log',
      'aria-live': 'polite',
      'aria-label': 'What just happened',
    });

    const goToGoal = (): void => {
      const { place } = currentGoal(session.state as GameState, data);
      const { screen } = currentGoal(session.state as GameState, data);
      if (place) walkTo(place);
      else if (screen) openScreen(screen);
      else if (session.state.mode === 'day') openScreen('you');
    };
    const touch = matchMedia('(pointer: coarse)').matches;
    const hud = createHud(data, goToGoal);
    const panel = createPanel({
      act,
      walkTo,
      talkTo,
      open: (screen, wanted) => openScreen(screen, wanted),
    });

    // ------------------------------------------------------------- controls
    const speedButtons = SPEEDS.map((speed) =>
      h(
        'button',
        {
          type: 'button',
          'aria-label': speed === 0 ? 'Pause' : `Speed ${speed}`,
          onClick: () => setSpeed(speed),
        },
        speed === 0 ? 'Pause' : `${speed}x`,
      ),
    );
    let lastSpeed: Speed = 1;
    function setSpeed(speed: Speed): void {
      if (speed !== 0) lastSpeed = speed;
      session.speed = speed;
      speedButtons.forEach((button, i) => {
        button.setAttribute('aria-pressed', String(SPEEDS[i] === speed));
      });
    }
    const speeds = h(
      'div',
      { class: 'speeds', role: 'group', 'aria-label': 'Speed of time' },
      ...speedButtons,
    );
    const controls = createFaceMenu(
      portrait(playerLook(session.state.player.sprite), 5),
      [
        ['Banking app', 'bank'],
        ['Money', 'money'],
        ['People', 'people'],
        ['You', 'you'],
        ['Stores', 'stores'],
        ['News', 'news'],
        ['More', 'more'],
      ],
      (screen) => openScreen(screen),
      () => tutorial.did('options'),
    );

    // -------------------------------------------------------- work and panel
    const workLabel = h('span', { class: 'work-label' });
    const workNote = h('span', { class: 'work-note' });
    let working: WorkButton | null = null;
    const workEl = h(
      'button',
      { type: 'button', class: 'work', 'aria-keyshortcuts': 'J', onClick: () => goToWork() },
      workLabel,
      workNote,
    );
    const foldEl = h('button', {
      type: 'button',
      class: 'fold',
      'aria-keyshortcuts': 'B',
      onClick: () => toggleList(),
    });
    const mapEl = h(
      'button',
      {
        type: 'button',
        class: 'fold',
        'aria-keyshortcuts': 'C',
        onClick: () => openScreen('map'),
      },
      'Map',
      keyHint('C'),
    );
    const finder = (): Finder => ({
      state: session.state,
      data,
      from: city?.position() ?? placeInfo('park').door,
      home: homeOf(session.state)?.lot ?? null,
      at,
    });
    const answers = (typed: string): Hit[] =>
      typed.trim() === ''
        ? suggest(finder(), currentGoal(session.state as GameState, data).place)
        : find(finder(), typed);
    const keepZoom = (steps: number): void => {
      settings.closer = steps;
      saveSettings(settings);
    };
    const zoomButton = (text: string, label: string, step: number, key: string): HTMLElement =>
      h(
        'button',
        {
          type: 'button',
          'aria-label': label,
          'aria-keyshortcuts': key,
          onClick: () => zoomBy(step),
        },
        text,
      );
    const zoomBy = (step: number): void => {
      if (city) keepZoom(city.zoom(step));
    };
    const zoomEl = h(
      'div',
      { class: 'zoom', role: 'group', 'aria-label': 'Zoom' },
      zoomButton('+', 'Closer', 1, ']'),
      zoomButton('−', 'Farther away', -1, '['),
    );
    const findEl = searchBox({
      id: 'where-to',
      label: 'Where to?',
      placeholder: touch ? 'Where to? Try mall' : 'Where to? Try mall (/)',
      answers,
      pick: goFor,
    });
    /** Goes there, and once inside opens the shelf or the showroom the player asked for. */
    let cameFor: Hit | null = null;
    function goFor(hit: Hit): void {
      if (hit.place === null) {
        toast('info', `${hit.label} is not around at this hour.`);
        return;
      }
      if (hit.place === at) {
        cameFor = hit;
        arrivedFor();
        return;
      }
      walkTo(hit.place);
      cameFor = hit;
      tutorial.did('go');
    }
    function arrivedFor(): void {
      const hit = cameFor;
      cameFor = null;
      if (!hit || hit.place !== at || dialogOpen()) return;
      if (hit.key.startsWith('good-')) openScreen('shop', hit.key.slice('good-'.length));
      if (hit.key.startsWith('car-')) openScreen('cars');
    }
    const skipEl = h(
      'button',
      { type: 'button', class: 'fold', hidden: true, onClick: () => city?.skipWalk() },
      'Skip walk',
    );
    const tools = h('div', { class: 'stage-tools' }, findEl, mapEl, foldEl, skipEl);
    /** Very small, and only for whoever has keys. */
    const stopHint = h('p', { class: 'whisper stop-hint', hidden: true }, 'X to stop');
    /** What makes most sense here, in the corner and out of the way. Keys 1 and 2 pick them. */
    const quickEl = h('div', { class: 'quick' });
    const corner = h(
      'div',
      { class: 'corner', role: 'group', 'aria-label': 'What you could do now' },
      quickEl,
      workEl,
    );
    let quickNow = '';
    const bannerEl = h('div', { class: 'banners', role: 'log', 'aria-live': 'polite' });
    function closePayday(): void {
      if (!bannerEl.classList.contains('holding')) return;
      bannerEl.classList.remove('holding');
      bannerEl.replaceChildren();
    }
    bannerEl.addEventListener('click', closePayday);
    const game = h(
      'div',
      { class: 'game' },
      stage,
      tools,
      corner,
      zoomEl,
      stopHint,
      hud.el,
      panel.el,
      speeds,
      controls,
      bannerEl,
      toasts,
    );

    const tutorial = createTutorial({
      ...{ game, touch, lessons: lessons(touch, world !== null) },
      onEnd: () => {
        settings.taught = true;
        // The first tip says the same again.
        if (!settings.tips.includes('walk')) settings.tips.push('walk');
        saveSettings(settings);
      },
    });

    function fold(hidden: boolean): void {
      if (hidden && panel.el.contains(document.activeElement)) foldEl.focus();
      settings.panelHidden = hidden;
      saveSettings(settings);
      game.classList.toggle('folded', hidden);
      foldEl.replaceChildren(hidden ? 'List' : 'Hide list', keyHint('B'));
      foldEl.setAttribute('aria-expanded', String(!hidden));
      updateQuick();
    }
    function toggleList(): void {
      fold(!settings.panelHidden);
      tutorial.did('list');
    }
    function updateWork(): void {
      working = workButton(session.state, data, session.engine.getActions());
      workEl.hidden = working === null;
      if (!working) return;
      // With a job, the button opens your jobs, and its note says what is next.
      const { label, note, press } = working;
      const mine = press !== 'find' && press !== 'stop';
      workLabel.replaceChildren(mine ? 'Jobs' : label, keyHint(press === 'stop' ? 'X' : 'J'));
      workNote.textContent = mine && press !== null ? `${label}: ${note}` : note;
    }
    function updateQuick(): void {
      const { state, engine } = session;
      const free =
        state.mode === 'day' &&
        !state.player.activity &&
        !state.player.skip &&
        settings.panelHidden &&
        !state.events.pending;
      const goal = currentGoal(state as GameState, data);
      const found = free
        ? quickOptions(state, engine.getActions(), at, goal.place)
        : { options: [], goal: false };
      const now = JSON.stringify([
        found.options.map((o) => [o.action, o.label]),
        found.goal && goal.place,
      ]);
      // Left alone while nothing changes, so that it never moves under a finger.
      if (now === quickNow) return;
      quickNow = now;
      const button = (key: string, label: string, run: () => void, i: number): HTMLElement =>
        h(
          'button',
          { type: 'button', class: 'quick-option', 'data-key': key, onClick: run },
          !touch && h('kbd', { 'aria-hidden': 'true' }, String(i + 1)),
          h('span', null, label),
        );
      const buttons = found.options.map((option, i) =>
        button(JSON.stringify(option.action), option.label, () => act(option.action), i),
      );
      if (found.goal) {
        const where = `Go to: ${placeName(goal.place!)}`;
        buttons.push(button('to-goal', where, goToGoal, buttons.length));
      }
      if (!touch && buttons.length > 0) buttons.push(h('p', { class: 'whisper' }, 'B for more'));
      refill(quickEl, ...buttons);
    }
    function goToWork(): void {
      if (!working || dialogOpen()) return;
      const { press } = working;
      if (press === 'find') {
        findWork();
        return;
      }
      if (press === 'stop') {
        act({ type: 'stop_activity' });
        return;
      }
      openMyJobs();
    }
    /** The jobs you hold, each ready to start, and the way to look for more. */
    function openMyJobs(): void {
      audio.play('click');
      const press = working?.press;
      const choices = workChoices(session.state, data, session.engine.getActions(), (action) => {
        if (isLeaving(action)) {
          act(action);
          return;
        }
        close();
        startShift(action);
      });
      if (press && typeof press === 'object' && 'wait' in press) {
        choices.append(
          h(
            'button',
            {
              type: 'button',
              class: 'action',
              onClick: () => {
                close();
                act({ type: 'wait', hours: press.wait });
              },
            },
            h('span', { class: 'action-label' }, 'Wait for your shift'),
            h('span', { class: 'action-cost' }, `${press.wait} hr`),
          ),
        );
      }
      choices.append(
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onClick: () => {
              close();
              findWork();
            },
          },
          'Explore jobs',
        ),
      );
      const close = openDialog(choices, { title: 'Your jobs' });
      tutorial.did('work');
    }
    function startShift(action: Action): void {
      act(action);
      if (session.state.player.activity === null) return;
      // The shift takes the player there, even from halfway down a street.
      at = session.state.player.place;
      render();
    }
    function findWork(): void {
      if (dialogOpen()) return;
      audio.play('click');
      const from = city?.position() ?? placeInfo('park').door;
      const body = jobList(session, from, (place) => {
        close();
        walkTo(place);
      });
      const close = openDialog(body, { title: 'Find work', look: 'wide' });
      tutorial.did('work');
    }

    // -------------------------------------------------------------- windows
    type ScreenName =
      | 'bank'
      | 'money'
      | 'people'
      | 'you'
      | 'stores'
      | 'news'
      | 'shop'
      | 'cars'
      | 'map'
      | 'more'
      | 'jobs';
    function openScreen(name: ScreenName, wanted: string | null = null): void {
      if (dialogOpen()) return;
      if (name === 'jobs') {
        findWork();
        return;
      }
      audio.play('click');
      if (name === 'map') {
        openMap();
        return;
      }
      if (name === 'more') {
        openMore();
        return;
      }
      const [title, screen] = {
        bank: (): [string, Screen] => [
          'Banking app',
          bankApp(session, {
            act,
            goToBank: () => {
              closeAllDialogs();
              walkTo('bank');
            },
          }),
        ],
        money: (): [string, Screen] => ['Money', moneyScreen(session, act)],
        people: (): [string, Screen] => ['People', peopleScreen(session)],
        you: (): [string, Screen] => ['You', lifeScreen(session, act)],
        stores: (): [string, Screen] => ['Stores', storesScreen(session, act, wanted)],
        news: (): [string, Screen] => ['News', newsScreen(session)],
        shop: (): [string, Screen] => [
          placeName(session.state.player.place),
          shopScreen(session, act, wanted),
        ],
        cars: (): [string, Screen] => ['Cars for sale', carLotScreen(session, buyCar)],
      }[name]();
      open = screen;
      openDialog(screen.el, { title, look: 'wide', onClose: () => (open = null) });
      if (name === 'bank') tutorial.did('bank');
    }
    function buyCar(action: Action): void {
      act(action);
      if (action.type !== 'buy_car' || session.state.player.car?.id !== action.car) return;
      closeAllDialogs();
      const car = data.cars.find((one) => one.id === action.car)!;
      audio.play('good');
      openDialog(
        h(
          'div',
          { class: 'event new-car' },
          carPicture(car, 6),
          h(
            'p',
            { class: 'event-text' },
            `The ${car.name.toLowerCase()} is yours. It waits outside.`,
          ),
          h(
            'p',
            null,
            touch
              ? 'Tap your car to get in, then tap where to drive. Tap it again to get out.'
              : 'Press E next to it to get in or out, and drive with the arrow keys.',
          ),
        ),
        { title: 'Your own car' },
      );
    }
    function openMap(): void {
      if (!city) return;
      const body = cityMap({
        from: city.position(),
        home: homeOf(session.state)?.lot ?? null,
        goal: currentGoal(session.state as GameState, data).place,
        owned: storePlaces(session.state),
        answers,
        go: (building) => {
          close();
          walkTo(building.id, building);
        },
      });
      const close = openDialog(body, { title: 'City map', look: 'map' });
      tutorial.did('map');
    }
    function openMore(): void {
      const item = (label: string, note: string, run: () => void): HTMLElement =>
        h(
          'button',
          {
            type: 'button',
            class: 'action',
            onClick: () => {
              close();
              run();
            },
          },
          h('span', { class: 'action-label' }, label),
          h('span', { class: 'action-note' }, note),
        );
      const body = h(
        'div',
        { class: 'action-group' },
        item(
          `Difficulty: ${DIFFICULTY_NAMES[session.state.difficulty ?? 'normal']}`,
          'How fast food, sleep and the rest run down. Change it any time',
          openDifficulty,
        ),
        item('Settings', 'Text size, sound, motion, and the keys', openSettings),
        item('Tutorial', 'The menus one by one, in about a minute', () => tutorial.start()),
        item(
          'Where do these numbers come from?',
          'Every rent, wage and price, with its source',
          () => openSources(session.state.cityId),
        ),
        settings.debug &&
          item('How characters decide', 'Their top three options right now, and why', openDebug),
        item('Export save file', 'Download this run, to keep or to move', () =>
          downloadSave(session.state),
        ),
        !world && item('Import save file', 'Carry on from a file', () => importSave(session.state)),
        item('Save and leave', leaveNote(), () => {
          if (session.save()) showTitle();
          else
            toast(
              'bad',
              'This browser is not letting the game save. Leaving now would lose the run.',
            );
        }),
      );
      const close = openDialog(body, { title: 'More' });
    }
    function leaveNote(): string {
      if (!world) return 'Your run will be waiting on the title screen';
      return world.host
        ? 'Closes the world for everybody. You can open it again later'
        : 'Your life here is saved for the next time you join';
    }
    function openDifficulty(): void {
      const body = h(
        'div',
        { class: 'action-group' },
        ...DIFFICULTIES.map((id) =>
          h(
            'button',
            {
              type: 'button',
              class: 'action',
              'aria-pressed': String(id === (session.state.difficulty ?? 'normal')),
              onClick: () => {
                close();
                session.dispatch({ type: 'set_difficulty', difficulty: id });
                session.save();
                toast('info', `Difficulty is now ${DIFFICULTY_NAMES[id]}.`);
              },
            },
            h('span', { class: 'action-label' }, DIFFICULTY_NAMES[id]),
            h('span', { class: 'action-note' }, DIFFICULTY_NOTES[id]),
          ),
        ),
      );
      const close = openDialog(body, { title: 'Difficulty' });
    }
    function openDebug(): void {
      openDialog(debugPanel(session.state, data), { title: 'How characters decide', look: 'wide' });
    }
    function talkTo(id: string): void {
      const def = data.npcs.find((n) => n.id === id);
      if (!def || dialogOpen()) return;
      const talk = talkWindow(session, def, (action) => {
        if (action.type === 'gig') {
          close();
          act(action, true);
          return;
        }
        session.dispatch(action);
        session.finishActivity();
      });
      open = talk;
      const close = openDialog(talk.el, {
        title: def.name,
        look: 'white',
        onClose: () => (open = null),
      });
    }

    /** A small window about someone or something in the street. */
    function streetWindow(
      title: string,
      look: Look | null,
      text: string,
      options: readonly ActionOption[],
      /** Something to do about it that is not an action of its own. */
      instead: { label: string; note: string; run: () => void } | null = null,
      window = 'white',
    ): void {
      if (dialogOpen() || session.state.mode !== 'day' || session.state.player.activity) return;
      const body = h(
        'div',
        { class: 'event' },
        h(
          'div',
          { class: 'event-ask' },
          look && portrait(look, 4),
          text !== '' && h('p', { class: 'event-text' }, text),
        ),
        h(
          'div',
          { class: 'action-group' },
          ...options.map((option, i) =>
            actionButton(
              option,
              (picked) => {
                close();
                act(picked.action, true);
              },
              i + 1,
            ),
          ),
          instead &&
            h(
              'button',
              {
                type: 'button',
                class: 'action',
                onClick: () => {
                  close();
                  instead.run();
                },
              },
              h('span', { class: 'action-label' }, instead.label),
              h('span', { class: 'action-note' }, instead.note),
            ),
        ),
      );
      const close = openDialog(body, { title, look: window });
      // Space and the arrows are enough: the first thing is already picked.
      if (window === 'bubble') {
        // Except when that would take half the day.
        const at = options.findIndex((option) => option.enabled);
        if (at >= 0 && options[at]!.hours < 3) {
          body.querySelectorAll<HTMLElement>('button.action')[at]?.focus();
        }
      }
    }
    // ------------------------------------------------------ things in a room
    /** The building the player went into last. Each one of a kind can be different inside. */
    let around: Place | null = null;
    let seenRoom: { key: string; room: Interior | null; reach: Set<number> } | null = null;
    /** The room of a place as it is for this player: their furniture, their flat, their cell. */
    function roomOf(place: PlaceId, building?: Place): Interior | null {
      if (building) around = building;
      const { housing, law, things: owned } = session.state.player;
      const jailed = place === 'police' && law.term !== null;
      const goods = Object.keys(owned).filter((id) => owned[id]! > 0);
      const key = JSON.stringify([
        place,
        housing.id,
        housing.homeId,
        goods,
        jailed,
        around?.x,
        around?.y,
      ]);
      if (seenRoom?.key === key) return seenRoom.room;
      const home = data.homes.find((one) => one.id === housing.homeId);
      const rented = place === (housing.id === 'motel' ? 'motel' : 'apartments');
      const own = jailed || (rented && RENTALS[housing.id] !== undefined);
      const drawn = !own && around?.id === place ? packRoomOf(around) : null;
      const room = drawn
        ? insideOf(drawn)
        : interiorOf(
            place,
            {
              ...NO_DWELLING,
              ...{ homeId: home?.id ?? null, kind: home?.kind ?? null, housing: housing.id, goods },
            },
            jailed,
          );
      const reach = new Set(
        room?.fixtures.filter((f) => standFor(room, f, room.door)).map(({ id }) => id),
      );
      seenRoom = { key, room, reach };
      return room;
    }
    let lastWindow = -1000;
    function lookAround(): Map<number, Thing> {
      const { state, engine } = session;
      if (at === null || state.mode !== 'day' || state.player.activity) return new Map();
      const room = roomOf(at);
      if (!room) return new Map();
      return thingsIn(state, room, at, engine.getActions(), ({ id }) => seenRoom!.reach.has(id));
    }
    function useThing(id: number): void {
      // Whoever was just pressing keys in a window does not start something new by accident.
      if (dialogOpen() || performance.now() - lastWindow < 700) return;
      if (id < 0) {
        useBench();
        return;
      }
      const thing = things.get(id);
      if (!thing) return;
      const next = onArrival?.action;
      onArrival = null;
      const wanted = JSON.stringify(next);
      const planned =
        thing.options.find((o) => o.enabled && JSON.stringify(o.action) === wanted) ??
        thing.options.find((o) => o.enabled && o.action.type === next?.type);
      const now = planned ?? direct(thing);
      if (now) {
        act(now.action, true);
        return;
      }
      if (thing.options.length === 0 && thing.screen) {
        openScreen(thing.screen.name);
        return;
      }
      const { screen } = thing;
      streetWindow(
        thing.title,
        null,
        '',
        thing.options,
        screen && {
          label: screen.label,
          note: '',
          run: () => openScreen(screen.name),
        },
        'bubble',
      );
    }
    /** In the open air there is no furniture: everything is done from one spot. */
    function useBench(): void {
      const options = session.engine
        .getActions()
        .filter((o) => ['place', 'spot', 'life'].includes(o.group) && o.action.type !== 'quit_job')
        .sort((a, b) => Number(b.enabled) - Number(a.enabled));
      streetWindow(at === null ? 'Here' : placeName(at), null, '', options, null, 'bubble');
    }
    /** What is done at home or at work is done there: the player goes, and does it on arrival. */
    function goFirst(action: Action): boolean {
      if (settings.reducedMotion || !city || session.state.mode !== 'day') return false;
      if (session.state.player.activity) return false;
      const { player } = session.state;
      let place: PlaceId | null = null;
      if (action.type === 'work') {
        const id = action.job ?? player.job?.id;
        place = data.jobs.find((job) => job.id === id)?.place ?? null;
      } else if (
        (action.type === 'sleep' && action.where === 'home') ||
        (action.type === 'wash' && action.where === 'home') ||
        (action.type === 'eat' && action.meal === 'home')
      ) {
        place = bedPlace(session.state);
      }
      if (place !== null && at !== place) {
        walkTo(place);
        onArrival = { place, action };
        return true;
      }
      // Everything else in a room is done where it is done: at the counter, the desk, the bed.
      // Whoever has a window open there, such as a shop's, is being served already.
      if (at === null || dialogOpen()) return false;
      const wanted = JSON.stringify(action);
      const spot = [...things].find(([, t]) =>
        t.options.some((o) => o.enabled && JSON.stringify(o.action) === wanted),
      );
      if (!spot) return false;
      onArrival = { place: at, action };
      city.useThing(spot[0]);
      return true;
    }

    // ------------------------------------------------------------ shop games
    function playSpot(id: string): void {
      const spot = data.spots.find((one) => one.id === id);
      if (!spot || dialogOpen()) return;
      const finish = (score: number): void => {
        close();
        session.dispatch({ type: 'play_spot', spot: id, score });
        const text = session.state.events.lastOutcome?.text;
        audio.play(score >= 2 ? 'good' : 'click');
        if (text) toast(score >= 2 ? 'good' : 'info', text);
      };
      if (spot.kind === 'luck') {
        session.dispatch({ type: 'play_spot', spot: id, score: 0 });
        const text = session.state.events.lastOutcome?.text;
        if (text) toast('info', text);
        return;
      }
      const game = spotGame(spot, {
        still: settings.reducedMotion,
        touch,
        sound: (kind) => audio.play(({ hit: 'coin', miss: 'bad', tick: 'click' } as const)[kind]),
        done: finish,
      });
      const close = openDialog(game.el, {
        title: spot.title,
        look: 'arcade-window',
        onClose: () => {
          game.stop();
          lastWindow = performance.now();
        },
      });
    }

    /** Getting a job is up to the player: three rounds, and how many they need depends on them. */
    function interview(id: string): void {
      const job = data.jobs.find((one) => one.id === id);
      if (!job || dialogOpen() || session.state.player.activity) return;
      const wins = interviewWins(applyChance(session.state as GameState, session.ctx, job));
      // Steady hands for work done with the hands, a good memory for the rest.
      const hands = job.mainSkill === 'labor' || job.mainSkill === 'service';
      const game = spotGame(
        {
          title: 'The interview',
          keeper: `${job.employer} is looking at you. Win ${wins} of 3 rounds and the job is yours.`,
          kind: hands ? 'timing' : 'memory',
          pace: [0.8, 1, 1.2][job.level - 1]!,
        },
        {
          still: settings.reducedMotion,
          touch,
          sound: (kind) => audio.play(({ hit: 'coin', miss: 'bad', tick: 'click' } as const)[kind]),
          done: (score) => {
            close();
            session.dispatch({ type: 'apply', job: id, score });
          },
        },
      );
      // No way out halfway: that would be a way to start over until it goes well.
      const close = openDialog(game.el, {
        ...{ title: `Interview: ${job.title}`, look: 'arcade-window', closable: false },
        onClose: () => {
          game.stop();
          lastWindow = performance.now();
        },
      });
    }

    const meetStranger = (who: number): void => {
      // Behind the counter of a shop there is something better to talk about.
      if (at !== null && session.engine.getActions().some((o) => o.action.type === 'buy')) {
        openScreen('shop');
        return;
      }
      const { state, ctx, engine } = session;
      const person = personOf(state as GameState, ctx, who);
      const known = knownAs(state as GameState, who);
      const met = known.met > 0;
      streetWindow(
        met ? person.name : 'Someone on the street',
        person.look,
        met
          ? `${capital(person.work)}, from ${homeOfResident(who)}. ${trustWords(known)}`
          : `Somebody from ${homeOfResident(who)}. ${at === null ? 'They slow down, a little.' : 'They look up.'}`,
        residentOptions(state as GameState, who, engine.getActions()),
      );
    };
    const cheapestCar = (): string =>
      formatMoney(
        Math.round(
          Math.min(...data.cars.map((c) => c.price)) * 100 * session.state.economy.priceIndex,
        ),
      );
    function nearCar(id: string): void {
      const car = data.cars.find((c) => c.id === id);
      if (!car) return;
      const text = `${car.blurb} It is not yours.`;
      const steal = session.engine.getActions().filter((o) => o.action.type === 'steal_car');
      streetWindow(
        car.name,
        null,
        text,
        steal.map((o) => ({ ...o, action: { type: 'steal_car', car: id } })),
        session.state.player.car === null
          ? {
              label: 'Buy one of your own',
              note: `The car lot sells them from ${cheapestCar()}.`,
              run: () => walkTo('car_lot'),
            }
          : null,
      );
    }

    // ------------------------------------------------------------- the chase
    const starEl = h('span', { class: 'chase-stars' });
    const chaseText = h('span', { class: 'chase-text', role: 'status' });
    const lostFill = h('span', { class: 'chase-fill' });
    const chaseEl = h(
      'div',
      { class: 'chase', hidden: true },
      starEl,
      chaseText,
      h('span', { class: 'chase-track', 'aria-hidden': 'true' }, lostFill),
    );
    function showChase(view: ChaseView | null): void {
      chaseEl.hidden = view === null;
      if (!view) return;
      const stars = '★'.repeat(view.stars) + '☆'.repeat(5 - view.stars);
      if (starEl.textContent !== stars) {
        if (starEl.textContent !== '') audio.play('siren');
        starEl.textContent = stars;
        starEl.setAttribute('aria-label', `${view.stars} of 5 stars`);
      }
      const now = view.seen ? 'They see you. Break away!' : 'Out of sight. Stay hidden';
      if (chaseText.textContent !== now) chaseText.textContent = now;
      lostFill.style.width = `${view.lost * 100}%`;
      chaseEl.classList.toggle('hidden-now', !view.seen);
      chaseEl.classList.toggle('car-low', view.car !== null && view.car < 0.4);
    }
    tools.before(chaseEl);
    // ---------------------------------------------------------- other players
    const together =
      world &&
      createTogether({
        world,
        download: () => downloadWorld(world.world, session.state),
        touch,
        walkTo: (building) => walkTo(building.id, building),
        onSay: (id, name, text, open) => {
          city?.say(id === world.you ? null : id, text);
          if (id === world.you) {
            city?.answer(text);
            return;
          }
          audio.play('click');
          if (!open) toast('info', `${name}: ${text}`);
        },
        onKnock: () => audio.play('event'),
        busy: () => chasing || alarmed,
        onOpen: () => tutorial.did('chat'),
      });
    if (together) {
      foldEl.before(together.button);
      tools.before(together.el, together.waitEl);
    }
    const invite = world ? webLink(world) : null;
    if (invite)
      toast('info', `Friends can join in a web browser at ${invite}. The link is in the chat too.`);
    const tellOthers = (): void => {
      if (!world || !city) return;
      const spot = city.self();
      if (spot) world.tellSpot(spot);
      const { hour } = session.state;
      const { waiting } = session;
      const life = { day: dayOf(hour), hour: hourOfDay(hour), place: at };
      world.tellLife(life, session.running && waiting.length === 0 && !session.held);
      together?.waiting(waiting);
    };
    const telling = world ? setInterval(tellOthers, 100) : undefined;
    let chasing = false;
    function startChase(): void {
      endAlarm();
      chasing = true;
      game.classList.add('chasing');
      closeAllDialogs();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      starEl.textContent = '';
      city?.chase();
    }

    // ------------------------------------------------- the police arriving
    // The moment before a chase is played on the map: a few seconds, and the player's own move.
    let alarmed = false;
    const armedPolice = (): boolean => {
      const { scene } = session.state;
      return scene?.kind === 'chase' && policeArmed(scene);
    };
    const count = h('p', { class: 'alarm-count', role: 'status' });
    const hideButton = h(
      'button',
      { type: 'button', onClick: () => answerPolice('Hide') },
      touch ? 'Hide' : 'Hide (H)',
    );
    const alarmEl = h(
      'div',
      { class: 'alarm', hidden: true },
      count,
      h(
        'div',
        { class: 'alarm-choices' },
        h('button', { type: 'button', class: 'primary', onClick: () => startChase() }, 'Run'),
        hideButton,
        h(
          'button',
          { type: 'button', onClick: () => answerPolice('Stop') },
          touch ? 'Hands up' : 'Hands up (Q)',
        ),
      ),
    );
    tools.before(alarmEl);
    const punch = h(
      'button',
      { type: 'button', class: 'punch', onClick: () => city?.attack() },
      'Punch',
    );
    if (touch) tools.before(punch);
    const ARMS: Record<Arm, string> = {
      ...{ fist: 'Fists', bat: 'Bat', handgun: 'Handgun', shotgun: 'Shotgun', rifle: 'Rifle' },
    };
    const armEl = h('button', {
      ...{ type: 'button', class: 'fold arm', hidden: true, 'aria-keyshortcuts': 'R' },
      onClick: () => nextArm(),
    });
    skipEl.before(armEl);
    // ------------------------------------------------- somebody is after the player
    const fightText = h('strong', { role: 'status' });
    const pockets = h('div', { class: 'pockets', role: 'group', 'aria-label': 'In your hand' });
    const fightEl = h('div', { class: 'fight-bar', hidden: true }, fightText, pockets);
    tools.before(fightEl);
    let fighting = 0;
    function showFight(angry: number): void {
      if (angry > 0 && fighting === 0) audio.play('event');
      fighting = angry;
      fightEl.hidden = angry === 0 || chasing;
      if (angry === 0) return;
      const who = angry === 1 ? 'Somebody is after you!' : `${angry} people are after you!`;
      fightText.textContent = `${who} ${touch ? 'Hit back' : 'Space to hit back'}, or run.`;
      const { player } = session.state;
      const now = armOf(player);
      refill(
        pockets,
        ...armsOf(player).map((arm) =>
          h(
            'button',
            {
              ...{ type: 'button', class: 'place', 'aria-pressed': String(arm === now) },
              'data-key': `arm-${arm}`,
              onClick: () => {
                session.dispatch({ type: 'wield', arm });
                showFight(fighting);
              },
            },
            ARMS[arm],
          ),
        ),
      );
    }
    function nextArm(): void {
      const arms = armsOf(session.state.player);
      if (arms.length < 2) return;
      const now = arms.indexOf(armOf(session.state.player));
      session.dispatch({ type: 'wield', arm: arms[(now + 1) % arms.length]! });
      audio.play('click');
      if (fighting > 0) showFight(fighting);
    }
    function choiceAt(start: string): number {
      const view = viewEvent(session.state as GameState, session.ctx);
      return view?.choices.findIndex((c) => c.label.startsWith(start)) ?? -1;
    }
    function startAlarm(): void {
      alarmed = true;
      closeAllDialogs();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      game.classList.add('alarmed');
      alarmEl.hidden = false;
      hideButton.hidden = choiceAt('Hide') < 0;
      audio.play('event');
      city?.alarm(armedPolice());
    }
    function endAlarm(): void {
      alarmed = false;
      alarmEl.hidden = true;
      game.classList.remove('alarmed');
    }
    function answerPolice(start: 'Hide' | 'Stop'): void {
      const choice = choiceAt(start);
      if (!alarmed || choice < 0) return;
      endAlarm();
      // Settled either way. A failed hiding place leaves the chase on, and they call out again.
      session.dispatch({ type: 'choose', choice });
      if (session.state.scene?.kind !== 'chase') city?.standDown();
    }
    function alarmLeft(left: number | null): void {
      if (left === null) return;
      const { scene } = session.state;
      if (scene?.kind !== 'chase') return;
      count.textContent = `${armedPolice() ? 'ARMED POLICE!' : 'POLICE!'} ${left}`;
      alarmEl.title = scene.text;
    }
    /** Shot or beaten down while running: there is no chase left to finish. */
    function chaseCutShort(): void {
      if (!(chasing || alarmed) || session.state.scene?.kind === 'chase') return;
      chasing = false;
      game.classList.remove('chasing');
      endAlarm();
      city?.standDown();
    }
    function chaseOver(away: boolean): void {
      chasing = false;
      game.classList.remove('chasing');
      session.dispatch({ type: 'chase_over', away });
      if (at === null) session.dispatch({ type: 'step_out' });
      const text = session.state.events.lastOutcome?.text;
      if (away && text) toast('good', text);
    }

    function showEvent(): void {
      const { state } = session;
      const view = viewEvent(state as GameState, session.ctx);
      if (!view) return;
      closeAllDialogs();
      eventOpen = true;
      audio.play('event');
      const def = data.npcs.find((n) => n.id === view.npc);
      const body = h('div', { class: 'event' });
      const ask = h(
        'div',
        { class: 'event-ask' },
        def ? portrait(def.look, 4) : view.stranger && portrait(view.stranger.look, 4),
        h('p', { class: 'event-text' }, view.text),
      );
      const choices = h(
        'div',
        { class: 'action-group' },
        ...view.choices.map((choice, i) =>
          h(
            'button',
            {
              type: 'button',
              class: 'action',
              'aria-disabled': choice.enabled ? undefined : 'true',
              onClick: () => {
                if (choice.enabled) answer(i);
              },
            },
            h('kbd', { 'aria-hidden': 'true' }, String(i + 1)),
            h('span', { class: 'action-label' }, choice.label),
            h(
              'span',
              { class: `action-note ${choice.enabled ? '' : 'blocked'}` },
              choice.blockedReason ?? choice.hint,
            ),
          ),
        ),
      );
      const answer = (index: number): void => {
        // Running is done on the map, unless the player has asked for less movement.
        if (session.state.scene?.kind === 'chase' && index === 0 && !settings.reducedMotion) {
          startChase();
          return;
        }
        session.dispatch({ type: 'choose', choice: index });
        const text = session.state.events.lastOutcome?.text;
        // A fight or a chase goes straight to its next round.
        if (!text || session.state.events.pending) {
          close();
          return;
        }
        const next = h(
          'button',
          { type: 'button', class: 'primary', onClick: () => close() },
          'Carry on',
        );
        body.replaceChildren(h('p', { class: 'event-text', role: 'status' }, text), next);
        next.focus();
      };
      body.append(ask, choices);
      const close = openDialog(body, {
        title: view.title,
        look: 'triplicate',
        closable: false,
        onClose: () => {
          eventOpen = false;
          render();
        },
      });
    }

    // ---------------------------------------------------------------- doing
    /** `here` when the player already stands at the thing they are using. */
    function act(action: Action, here = false): void {
      if (action.type !== 'hustle') audio.play('click');
      if (action.type === 'end_run') {
        confirmEnd();
        return;
      }
      if (isLeaving(action)) {
        confirmLeaving(action);
        return;
      }
      if (!here && goFirst(action)) return;
      if (action.type === 'play_spot') {
        playSpot(action.spot);
        return;
      }
      if (action.type === 'apply' && action.score === undefined) {
        interview(action.job);
        return;
      }
      if (action.type === 'pickpocket' || action.type === 'shoplift') {
        // On the street itself, rather than in a window, unless things should not move.
        const live = city !== null && !settings.reducedMotion;
        const caught = (): number => session.state.player.lastDone['caught_count'] ?? 0;
        const before = caught();
        session.dispatch({ ...action, live });
        if (caught() === before) return;
        const who = session.state.player.lastDone['caught_by'] ?? -1;
        closeAllDialogs();
        audio.play('event');
        city?.provoke(who < 0 ? null : who);
        return;
      }
      session.dispatch(action);
    }
    /** Nobody loses a job or a home by one wrong click. */
    function confirmLeaving(action: Action): void {
      const terms = leaving(session.state, data, action);
      if (!terms) return;
      const sold = session.state.player.housing.id === 'owned' && action.type === 'move_out';
      const close = openDialog(
        h(
          'div',
          { class: 'action-group' },
          ...terms.lines.map((line) => h('p', null, line)),
          h(
            'div',
            { class: 'leave-buttons' },
            h('button', { type: 'button', class: 'secondary', onClick: () => close() }, terms.no),
            h(
              'button',
              {
                type: 'button',
                class: 'primary',
                onClick: () => {
                  // What is behind this shows the job or the home that is about to be gone.
                  closeAllDialogs();
                  session.dispatch(action);
                  if (action.type === 'move_out') {
                    toast('info', sold ? 'Your home is sold.' : 'You moved out. No more rent.');
                  }
                },
              },
              terms.yes,
            ),
          ),
        ),
        { title: terms.title },
      );
    }
    function confirmEnd(): void {
      closeAllDialogs();
      const close = openDialog(
        h(
          'div',
          { class: 'action-group' },
          h('p', null, 'The run ends here, and you see how it turned out. This cannot be undone.'),
          h(
            'button',
            {
              type: 'button',
              class: 'primary',
              onClick: () => {
                close();
                session.dispatch({ type: 'end_run' });
              },
            },
            'End this run',
          ),
          h('button', { type: 'button', class: 'secondary', onClick: () => close() }, 'Keep going'),
        ),
        { title: 'End this run?', look: 'pinkslip' },
      );
    }
    function walkTo(place: PlaceId, building?: Place): void {
      if (session.state.mode !== 'day') session.dispatch({ type: 'set_mode', mode: 'day' });
      cameFor = null;
      onArrival = null;
      if (session.state.player.activity) {
        // Finish what is under way first, then go.
        toast('info', 'You are busy. Press X to stop first.');
        return;
      }
      city?.walkTo(place, building);
    }

    function toast(tone: 'good' | 'bad' | 'info', text: string, showFor = 7000): void {
      const word = { good: 'Good news', bad: 'Trouble', info: '' }[tone];
      const el = h(
        'p',
        { class: `toast ${tone}` },
        word !== '' && h('strong', null, `${word}. `),
        text,
      );
      toasts.append(el);
      while (toasts.children.length > 2) toasts.firstElementChild!.remove();
      setTimeout(() => el.remove(), showFor);
    }

    let quietUntil = 0;
    /** The tip on screen, and where it was given: it goes when the player does. */
    let shownTip: { el: Element; at: string } | null = null;
    const tipPlace = (): string => `${at ?? ''} ${session.state.player.activity?.type ?? ''}`;
    function teach(): void {
      if (shownTip && shownTip.at !== tipPlace()) {
        shownTip.el.remove();
        shownTip = null;
      }
      if (tutorial.active()) return;
      if (dialogOpen() || performance.now() < quietUntil || toasts.children.length > 0) return;
      const tip = nextTip(session.state, data, settings.tips, touch);
      if (!tip) return;
      settings.tips.push(tip.id);
      saveSettings(settings);
      quietUntil = performance.now() + 9000;
      toast('info', tip.text, 12_000);
      shownTip = { el: toasts.lastElementChild!, at: tipPlace() };
    }

    const storePlaces = ({ player }: Readonly<GameState>): PlaceId[] =>
      data.stores.flatMap(({ id, place }) => (player.stores[id] ? [place as PlaceId] : []));
    const homeOf = ({ player }: Readonly<GameState>): SceneView['home'] => {
      if (player.housing.id !== 'owned') return null;
      const home = data.homes.find((h) => h.id === player.housing.homeId) ?? data.homes[0]!;
      return { lot: home.lot, kind: home.kind };
    };

    // ------------------------------------------------------------ rendering
    function render(): void {
      if (finished) return;
      const { state } = session;
      if (state.ending) {
        finished = true;
        showResult(state);
        return;
      }
      const { notices } = state.events;
      const from = shownNotices ? notices.lastIndexOf(shownNotices) + 1 : 0;
      const { ledger } = state.finance;
      const fresh = ledger.slice(shownEntry ? ledger.lastIndexOf(shownEntry) + 1 : 0);
      shownEntry = ledger.at(-1) ?? null;
      const payday = state.mode === 'day' ? paydayOf(state as GameState, data, fresh) : null;
      if (payday) nextBanner = payday;
      for (const note of notices.slice(from).slice(-3)) {
        const loss = state.mode === 'day' ? lossOf(note.text) : null;
        if (loss) nextBanner = loss;
        else {
          toast(note.tone, note.text);
          if (note.tone !== 'info') audio.play(note.tone);
        }
      }
      shownNotices = notices.at(-1) ?? null;
      const now = liquid(state as GameState);
      if (now !== money && state.mode === 'day' && !payday) {
        audio.play(now > money ? 'coin' : 'spend');
      }
      money = now;

      const { activity } = state.player;
      if (state.mode === 'day') watch(day, state);
      else day = newDay(state);
      // A nap is not the end of a day.
      if (asleep && !activity && state.mode === 'day') wokeUp = state.hour - day.since >= 12;
      asleep = activity?.type === 'sleep' && activity.hoursTotal >= 4;
      // Only when the simulation moves the player. Stepping away from a door is not arriving at it.
      if (state.player.place !== lastPlace) {
        lastPlace = state.player.place;
        at = lastPlace;
      }
      const hour = hourOfDay(state.hour);
      const people: { id: string; place: PlaceId; staff: boolean }[] = [];
      for (const def of data.npcs) {
        const place = state.npcs[def.id]!.gone ? null : npcPlace(def, state.hour);
        // Whoever starts their week here works here.
        const staff = def.employed && def.schedule[0]!.place === place;
        if (place) people.push({ id: def.id, place, staff });
      }
      hud.update(state);
      updateWork();
      updateQuick();
      panel.update(session, view());
      session.still = settings.reducedMotion;
      things = lookAround();
      const arm = armOf(state.player);
      const outdoors = at === 'park' || at === 'bus_stop';
      const wanted = state.scene?.kind === 'chase' ? starsOf(state.scene) : 0;
      city?.update({
        hour,
        weather: state.world.weather,
        people,
        place: state.player.place,
        target: state.mode === 'day' ? currentGoal(state as GameState, data).place : null,
        home: homeOf(state),
        sleeping: activity?.type === 'sleep',
        jailed: state.player.law.term !== null,
        car: carOf(state as GameState, session.ctx),
        stores: storePlaces(state),
        health: state.player.needs.health,
        arm,
        stars: wanted,
        things: new Map([...things].map(([id, thing]) => [id, thing.text])),
        goalThing:
          !activity && at !== null && currentGoal(state as GameState, data).place === at
            ? goalThing(things)
            : null,
        bench: outdoors && !activity ? 'Sit down, look around' : null,
        shift:
          (activity?.type === 'work' || activity?.type === 'gig') &&
          at !== null &&
          !outdoors &&
          !settings.reducedMotion
            ? { left: HUSTLES - (activity.hustled ?? 0) }
            : null,
      });
      punch.textContent =
        at !== null && !outdoors
          ? 'Use'
          : arm === 'fist'
            ? 'Punch'
            : arm === 'bat'
              ? 'Swing'
              : 'Shoot';
      // Nothing runs while the player walks around, so there is nothing to speed up.
      game.classList.toggle(
        'idle',
        state.mode === 'day' && !activity && !state.player.skip && !settings.reducedMotion,
      );
      armEl.hidden = armsOf(state.player).length < 2;
      if (!armEl.hidden) armEl.replaceChildren(ARMS[arm], keyHint('R'));
      const tense = state.player.needs.health < 25 || state.player.housing.eviction !== null;
      audio.setMusic(
        !settings.music ? 'off' : tense ? 'tense' : hour >= 20 || hour < 6 ? 'night' : 'day',
      );
      open?.refresh();
      hold();
      chaseCutShort();
      if (state.events.pending && !eventOpen && !chasing && !alarmed) {
        if (state.scene?.kind === 'chase' && city && !settings.reducedMotion) startAlarm();
        else showEvent();
      }
      showMoments();
      teach();
    }
    /** The large notes and the recap, one at a time, and never over a question. */
    function showMoments(): void {
      const { state } = session;
      if (dialogOpen() || state.events.pending || chasing) return;
      if (nextBanner) {
        const el = banner(nextBanner, settings.reducedMotion);
        audio.play(nextBanner.tone === 'good' ? 'payday' : 'bad');
        const paid = nextBanner.tone === 'good';
        nextBanner = null;
        bannerEl.replaceChildren(el);
        bannerEl.classList.toggle('holding', paid);
        // Money is worth a look, so it stays until it is put away. Bad news goes by itself.
        if (paid) {
          el.append(
            h('span', { class: 'banner-close' }, `${touch ? 'Tap' : 'Click'} anywhere to close`),
          );
        } else setTimeout(() => el.remove(), 5500);
      }
      if (!wokeUp) return;
      wokeUp = false;
      const past = day;
      day = newDay(state);
      const close = openDialog(
        h(
          'div',
          { class: 'action-group' },
          recapScreen(state as GameState, data, past, settings.reducedMotion),
          dailyResult(past),
          h('button', { type: 'button', class: 'primary', onClick: () => close() }, 'Get up'),
        ),
        { title: `Day ${dayNumber(past.since)} is over`, look: 'white day-over' },
      );
      audio.play('good');
    }
    /** A daily run is a race over the first week. This is where it finishes. */
    function dailyResult(past: Day): HTMLElement | null {
      const { state } = session;
      if (!isDaily(state.seed) || dayNumber(past.since) !== DAILY_DAYS) return null;
      const worth = formatMoney(netWorth(state as GameState));
      const city = data.cities[state.cityId]!.name;
      const text = `American Dream, ${state.seed.replace('daily-', '')}: ${worth} after ${DAILY_DAYS} days in ${city}, starting from $0.${desktop ? '' : ` ${makeLink(location.href, state.cityId, state.seed)}`}`;
      const button = h(
        'button',
        {
          type: 'button',
          class: 'secondary',
          onClick: () => {
            void copyText(text).then((done) => {
              button.textContent = done ? 'Copied. Send it to someone' : text;
            });
          },
        },
        'Copy your result',
      );
      return h(
        'section',
        { class: 'next-move' },
        h('h3', null, "Today's challenge is done"),
        h(
          'p',
          null,
          `${worth} after ${DAILY_DAYS} days. This life goes on for as long as you like.`,
        ),
        button,
      );
    }
    let district = 'Old Town';
    const view = (): PanelView => ({ at, walking: city?.isWalking() ?? false, district });
    function hold(): void {
      session.held = dialogOpen();
      if (!dialogOpen()) tutorial.did('close');
      tutorial.place();
      city?.setActive(
        !dialogOpen() &&
          session.state.mode === 'day' &&
          (session.state.player.activity === null ||
            (session.state.player.activity.type === 'work' && !settings.reducedMotion)),
      );
    }

    // ------------------------------------------------------------- keyboard
    function onKey(event: KeyboardEvent): void {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const typing = (event.target as Element).matches('input, select, textarea');
      if (typing) return;
      // Any key puts the pay note away, and still does what it always does.
      closePayday();
      if (alarmed) {
        const key = event.key.toLowerCase();
        if (key === 'h') answerPolice('Hide');
        if (key === 'q') answerPolice('Stop');
        return;
      }
      const digit = /^[1-9]$/.test(event.key) ? Number(event.key) : 0;
      const top = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
      if (top) {
        if (digit > 0)
          top.querySelectorAll<HTMLButtonElement>('.sheet-body button.action')[digit - 1]?.click();
        return;
      }
      if (digit > 0) {
        // Numbers you cannot see should not do anything.
        if (!settings.panelHidden) panel.pick(digit);
        else quickEl.querySelectorAll<HTMLButtonElement>('button')[digit - 1]?.click();
        return;
      }
      const whereTo = (): void => {
        // The letter that opened the box does not belong in it.
        event.preventDefault();
        findEl.querySelector('input')?.focus();
      };
      const run: Record<string, () => void> = {
        p: () => setSpeed(session.speed === 0 ? lastSpeed : 0),
        '+': () => setSpeed(session.speed === 0 ? 1 : session.speed === 1 ? 2 : 4),
        '=': () => setSpeed(session.speed === 0 ? 1 : session.speed === 1 ? 2 : 4),
        '-': () => setSpeed(session.speed === 4 ? 2 : 1),
        k: () => openScreen('bank'),
        m: () => openScreen('money'),
        f: () => openScreen('people'),
        y: () => openScreen('you'),
        o: () => openScreen('stores'),
        n: () => openScreen('news'),
        c: () => openScreen('map'),
        j: () => {
          // A second press must not walk out of the shift just started.
          if (working?.press !== 'stop') goToWork();
        },
        x: () => {
          if (!city?.stopWalk()) {
            act({ type: 'stop_activity' });
            return;
          }
          // Whatever was to happen on arrival is off as well.
          cameFor = null;
          onArrival = null;
        },
        r: nextArm,
        b: toggleList,
        ']': () => zoomBy(1),
        '[': () => zoomBy(-1),
        g: whereTo,
        t: () => {
          event.preventDefault();
          together?.open();
        },
        '/': whereTo,
      };
      run[event.key.toLowerCase()]?.();
    }
    const saveNow = (): void => void session.save();

    showPage(game);
    fold(settings.panelHidden);
    city = createCity({
      parent: stage,
      cityId: initial.cityId,
      sprite: initial.player.sprite,
      npcs: data.npcs,
      cars: data.cars,
      reducedMotion: settings.reducedMotion,
      touch,
      onArrive: (place) => {
        at = place;
        audio.play('door');
        session.dispatch({ type: 'travel', place });
        render();
        arrivedFor();
        if (onArrival?.place === place) {
          const { action } = onArrival;
          onArrival = null;
          act(action);
        }
      },
      onWalking: (walking) => {
        skipEl.hidden = !walking;
        stopHint.hidden = !walking || touch;
      },
      onDistrict: (name) => {
        district = name;
        if (at === null) render();
      },
      onLeave: () => {
        at = null;
        session.dispatch({ type: 'step_out' });
        render();
      },
      onTalk: talkTo,
      onStranger: meetStranger,
      onCar: nearCar,
      onShowroom: () => openScreen('cars'),
      zoom: settings.closer,
      onZoom: keepZoom,
      onNote: (text) => toast('info', text),
      interior: roomOf,
      onThing: useThing,
      onTask: () => {
        audio.play('coin');
        session.dispatch({ type: 'hustle' });
        // Busy hands make the hours go faster.
        session.engine.advance(1);
      },
      onSwing: (arm) => audio.play(arm === 'fist' || arm === 'bat' ? 'punch' : 'shot'),
      onShot: () => audio.play('shot'),
      onGrab: (car) => session.dispatch({ type: 'grab_car', car }),
      onWreck: () => {
        audio.play('crash');
        session.dispatch({ type: 'wreck_car' });
      },
      onChase: showChase,
      onChaseEnd: chaseOver,
      onAlarm: alarmLeft,
      onAlarmEnd: (how) => (how === 'run' ? startChase() : answerPolice('Stop')),
      onStrike: (weapon, hit, who, officer) => {
        session.dispatch({
          ...{ type: 'strike', weapon, hit },
          ...(who === undefined ? {} : { who }),
          ...(officer ? { officer } : {}),
        });
      },
      onStruck: (by) => session.dispatch({ type: 'struck', by }),
      onStep: () => {
        audio.play('step');
        tutorial.did('step');
      },
      onFight: showFight,
      words: (about) => {
        const lines = data.residents.lines.street[about];
        return lines[Math.floor(Math.random() * lines.length)]!;
      },
      wronged: (who) => {
        const { note, trust } = knownAs(session.state as GameState, who);
        return trust < 30 && (note === 'stole' || note === 'robbed' || note === 'fought');
      },
      others: world && ((): Iterable<Player> => world.players.values()),
      onOther: () => together?.open(),
    });
    document.addEventListener('keydown', onKey);
    window.addEventListener('pagehide', saveNow);
    onDialogs(hold);
    settingsChanged = render;
    stopRun = () => {
      clearInterval(telling);
      together?.destroy();
      session.stop();
      city?.destroy();
      city = null;
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('pagehide', saveNow);
      onDialogs(() => undefined);
      settingsChanged = () => undefined;
    };
    setSpeed(1);
    session.start();
    // A saved run opens at a place, not between two of them.
    if (initial.player.outside) session.dispatch({ type: 'travel', place: initial.player.place });
    // Before the first tip, which would say the same.
    if (fresh && !settings.taught) tutorial.start();
    render();
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('test')) {
      // Lets the browser tests jump to a situation instead of playing up to it.
      Object.assign(window, { __session: session, __city: city });
    }
  }

  document.addEventListener('pointerdown', () => audio.unlock(), { once: true });
  document.addEventListener('keydown', () => audio.unlock(), { once: true });
  applySettings(settings);
  showTitle();
  window.addEventListener('hashchange', () => {
    if (stopRun === null) showTitle();
  });
}
