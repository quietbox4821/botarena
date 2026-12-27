# botarena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/quietbox4821/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/quietbox4821/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Two bot strategies
bid on delivery orders in sealed-bid duels; developers watch a duel live,
replay a loss order by order, and compare two versions of their own bot on
identical tasks.

## The duel

- Exactly **30 delivery orders**, played **twice with the seats swapped**.
- Each order needs **1–5 capacity units** and has a price ceiling of **8–28 points**.
- Each bot starts each playing with **24 capacity units**; cost is **3 points per unit**.
- A bid is valid only if it is an integer **above cost**, **not above the ceiling**,
  and the bot has enough capacity left. Passing is always allowed.
- The **lowest valid bid wins**; on equal bids the fixed seat priority decides
  (**Seat A wins ties** — priority follows the seat, so the swapped second
  playing swaps who benefits). No valid bid: the order goes to nobody.
- The winner spends the capacity and earns `bid − cost`. Higher total over both
  playings wins the duel; equal totals are a draw.
- **Deterministic:** the same seed and the same two bots always produce exactly
  the same duel log. The seed and a short log hash are shown large on the
  Arena and Replay screens.

Capacity is the scarce resource — demand is ~90 units against 48 on the
table — so margin discipline beats winning cheap volume. The leaderboard
makes that lesson visible: Sprint (cost+1) wins the most orders and finishes
last.

## Screens

1. **Arena** — choose bot A, bot B and a seed; play order by order with both
   bids, the winner, capacity left and running score visible; play, pause,
   step forward and back.
2. **Replay** — open any finished duel from its seed and step through every
   order, with the reason each order was won, lost, or went to nobody.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders, three seeds), with wins/draws/losses, league points (3/1/0) and
   average score.
4. **Version comparison** — run version X and version Y against the same
   three opponents on the same seeds; see the score difference and the list
   of orders where the result changed. Default: Taktik v1 → v2 (+86 pts).
5. **Developer** — the bot interface, a no-code custom-bot lab (margin share,
   minimum profit, capacity reserve), and JSON export/import of a full duel
   log (import re-verifies the hash).

Built-in bots: **Sprint** (volume), **Marge** (margin), **Taktik v1/v2**
(capacity-pricing, two versions), **Zufall-fix** (seeded pseudo-random),
**Sparfuchs** (hoarder).

## Open the app

Static files, no build step, no network. Serve the folder and open it:

```sh
python3 -m http.server --directory game 8080
# then open http://localhost:8080
```

Deep links work too, e.g. `index.html?screen=replay&seed=424242&a=taktik-v2&b=marge&step=41`.
(Chrome does not load ES modules from a double-clicked file, hence the tiny server.)

## Bot interface

A bot is a JavaScript object whose `bid(state, rng)` receives only the
visible state and returns an integer bid or `null` to pass:

```js
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  blurb: "What it tries to do, in one line.",
  bid(state, rng) {
    // state: { orderIndex, ordersTotal, ordersLeft, orderSize, ceiling,
    //          costPerUnit, cost, ownCapacity, seat, leg }
    // rng: seeded stream private to this bot — use it (never Math.random)
    //      so duels stay replayable.
    if (state.ownCapacity < state.orderSize) return null;
    const headroom = state.ceiling - state.cost;
    if (headroom < 2) return null;
    return state.cost + Math.ceil(headroom * 0.6);
  },
};
```

To add a bot: put it in `game/src/bots.js`, add it to `BUILTIN_BOTS`, and it
appears in every screen, the leaderboard and the comparison.

## Run the entry program

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

This copies `game/` and `screenshots/` to the output directory and writes
`dossier.json` with the vendored make.fun library.

## Layout

- `game/index.html` — page shell and screen tabs
- `game/src/engine.js` — seeded orders, duel rules, log hash, validation
- `game/src/bots.js` — the six reference bots and the custom-bot factory
- `game/src/main.js` — Arena, Replay, Leaderboard, Comparison, Developer screens
- `game/src/style.css` — arena theme
- `screenshots/` — real captures of the app (cover first)
- `main.ts` + `vendor/makefun-game.ts` — the make.fun hand-in program

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
