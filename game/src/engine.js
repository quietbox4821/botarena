// BotArena engine — the sealed-bid delivery duel, exactly as the brief lays it out.
//
// Rules implemented here (and shown in the app):
//   * A duel is 30 delivery orders, played twice with the seats swapped.
//   * Each order needs 1..5 capacity units and has a price ceiling of 8..28 points.
//   * Each bot starts each playing with 24 capacity units. Cost is 3 points per unit.
//   * A bid is valid only if it is an integer above cost, not above the ceiling,
//     and the bot still has enough capacity. Passing is always allowed.
//   * The lowest valid bid wins; on equal bids the fixed seat priority decides
//     (Seat A / left wins ties — priority follows the seat, so swapping seats
//     in the second playing swaps who benefits from a tie).
//   * The winner spends the capacity and earns bid - cost. No valid bid: nobody wins.
//   * Higher total over both playings wins the duel; equal totals are a draw.
//   * Determinism: orders and every bot's private randomness derive only from
//     the seed, so seed + two bots always reproduce the identical duel log.

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_SEAT = "A"; // fixed seat priority: left seat wins equal bids

// --- seeded randomness -------------------------------------------------------

// Hash any seed text/number into a 32-bit integer (xmur3-style finaliser).
export function hashSeed(seed) {
  const text = String(seed);
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

// mulberry32: small, fast, deterministic PRNG stream from a 32-bit state.
export function rngFrom(seed) {
  let state = hashSeed(seed) || 1;
  return function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Short readable hash of a duel log (cyrb53, shown as 8 hex digits).
export function logHash(log) {
  const text = JSON.stringify(log);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0")).slice(0, 8);
}

// --- order sequence ----------------------------------------------------------

// The 30 orders for a seed. Most ceilings leave real headroom over cost; a few
// "tight" orders sit at or below cost, where the only correct move is to pass
// (or bid and be invalid) and the order goes to nobody.
export function makeOrders(seed) {
  const rng = rngFrom("orders:" + seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    const size = 1 + Math.floor(rng() * 5); // 1..5 capacity units
    const cost = size * COST_PER_UNIT;
    let ceiling;
    if (rng() < 0.14) {
      ceiling = Math.max(8, cost - 2 + Math.floor(rng() * 4)); // tight: cost-2 .. cost+1
    } else {
      const perUnit = 3.7 + rng() * 3.1; // 3.7 .. 6.8 points per unit of headroom
      ceiling = Math.round(size * perUnit);
    }
    ceiling = Math.min(28, Math.max(8, ceiling));
    orders.push({ index: i + 1, size, ceiling, cost });
  }
  return orders;
}

// --- one playing (leg) -------------------------------------------------------

// Why a bid did or did not count, in words a developer can act on.
export function bidVerdict(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, why: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, why: "not an integer bid" };
  if (capacityLeft < order.size) return { valid: false, why: "not enough capacity left" };
  if (bid <= order.cost) return { valid: false, why: "bid not above cost (" + order.cost + ")" };
  if (bid > order.ceiling) return { valid: false, why: "bid above ceiling (" + order.ceiling + ")" };
  return { valid: true, why: "valid bid" };
}

// Play one leg: leftBot sits in Seat A (tie priority), rightBot in Seat B.
// Bots see only what the brief allows: order size, ceiling, own capacity,
// plus position in the sequence. Each bot gets its own seeded rng stream.
export function playLeg(orders, leftBot, rightBot, seed, legNumber) {
  const seats = [
    { seat: "A", bot: leftBot, capacity: START_CAPACITY, score: 0, won: 0, rng: rngFrom(seed + ":leg" + legNumber + ":" + leftBot.id) },
    { seat: "B", bot: rightBot, capacity: START_CAPACITY, score: 0, won: 0, rng: rngFrom(seed + ":leg" + legNumber + ":" + rightBot.id) },
  ];
  const rows = [];
  for (const order of orders) {
    const bids = seats.map((s) => {
      const state = {
        orderIndex: order.index,
        ordersTotal: ORDERS_PER_LEG,
        ordersLeft: ORDERS_PER_LEG - order.index + 1,
        orderSize: order.size,
        ceiling: order.ceiling,
        costPerUnit: COST_PER_UNIT,
        cost: order.cost,
        ownCapacity: s.capacity,
        seat: s.seat,
        leg: legNumber,
      };
      let bid = null;
      try {
        bid = s.bot.bid(state, s.rng);
      } catch {
        bid = null; // a crashing bot passes; the log says so via the verdict
      }
      const verdict = bidVerdict(bid, order, s.capacity);
      return { seat: s.seat, botId: s.bot.id, bid: bid ?? null, valid: verdict.valid, why: verdict.why };
    });

    const [a, b] = bids;
    let winner = null;
    let reason;
    if (a.valid && b.valid) {
      if (a.bid < b.bid) { winner = seats[0]; reason = "lowest valid bid"; }
      else if (b.bid < a.bid) { winner = seats[1]; reason = "lowest valid bid"; }
      else { winner = seats[0]; reason = "equal bids — Seat A tie priority"; }
    } else if (a.valid || b.valid) {
      winner = a.valid ? seats[0] : seats[1];
      reason = "only valid bid";
    } else {
      reason = "no valid bid — order goes to nobody";
    }

    let profit = 0;
    if (winner) {
      const winningBid = winner.seat === "A" ? a.bid : b.bid;
      profit = winningBid - order.cost;
      winner.capacity -= order.size;
      winner.score += profit;
      winner.won += 1;
    }
    rows.push({
      leg: legNumber,
      order: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids,
      winnerSeat: winner ? winner.seat : null,
      winnerBotId: winner ? winner.bot.id : null,
      profit,
      reason,
      capacityAfter: { A: seats[0].capacity, B: seats[1].capacity },
      scoreAfter: { A: seats[0].score, B: seats[1].score },
    });
  }
  return {
    leg: legNumber,
    leftBotId: leftBot.id,
    rightBotId: rightBot.id,
    rows,
    score: { A: seats[0].score, B: seats[1].score },
    ordersWon: { A: seats[0].won, B: seats[1].won },
    capacityLeft: { A: seats[0].capacity, B: seats[1].capacity },
  };
}

// --- a full duel -------------------------------------------------------------

// Both playings of the same order sequence, seats swapped for the second.
// Totals are reported per bot (not per seat) so the swap is transparent.
export function playDuel(botX, botY, seed) {
  const orders = makeOrders(seed);
  const leg1 = playLeg(orders, botX, botY, seed, 1); // X in Seat A
  const leg2 = playLeg(orders, botY, botX, seed, 2); // Y in Seat A (swapped)
  const totalX = leg1.score.A + leg2.score.B;
  const totalY = leg1.score.B + leg2.score.A;
  const log = {
    format: "botarena-duel/1",
    seed: String(seed),
    bots: [botX.id, botY.id],
    tieSeat: TIE_SEAT,
    orders,
    legs: [leg1, leg2],
    totals: { [botX.id]: totalX, [botY.id]: totalY },
    winnerBotId: totalX === totalY ? null : totalX > totalY ? botX.id : botY.id,
  };
  log.hash = logHash({ ...log, hash: undefined });
  return log;
}

// Flatten both legs into one steppable timeline (60 steps) for Arena/Replay.
export function duelSteps(log) {
  const steps = [];
  for (const leg of log.legs) {
    for (const row of leg.rows) steps.push({ ...row, leftBotId: leg.leftBotId, rightBotId: leg.rightBotId });
  }
  return steps;
}

// Structural check for an imported duel log before Replay trusts it:
// right format, two legs of 30 orders, totals that match the rows.
export function validateDuelLog(log) {
  if (!log || log.format !== "botarena-duel/1") return "not a botarena-duel/1 log";
  if (!Array.isArray(log.bots) || log.bots.length !== 2) return "log must name two bots";
  if (!Array.isArray(log.legs) || log.legs.length !== 2) return "log must hold two legs";
  for (const leg of log.legs) {
    if (!Array.isArray(leg.rows) || leg.rows.length !== ORDERS_PER_LEG) {
      return "each leg must hold " + ORDERS_PER_LEG + " orders";
    }
  }
  const totals = { [log.bots[0]]: 0, [log.bots[1]]: 0 };
  for (const step of duelSteps(log)) {
    if (step.winnerBotId) totals[step.winnerBotId] += step.profit;
  }
  for (const id of log.bots) {
    if (log.totals?.[id] !== totals[id]) return "totals do not match the order rows";
  }
  return null; // valid
}

// Running totals per bot after each step, for the score bars.
export function runningTotals(log, uptoStep) {
  const [x, y] = log.bots;
  const totals = { [x]: 0, [y]: 0 };
  const steps = duelSteps(log);
  for (let i = 0; i <= Math.min(uptoStep, steps.length - 1); i++) {
    if (steps[i].winnerBotId) totals[steps[i].winnerBotId] += steps[i].profit;
  }
  return totals;
}
