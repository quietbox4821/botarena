// BotArena reference bots — deterministic strategies shipped with the app.
//
// A bot is a plain object { id, name, blurb, bid(state, rng) }.
// state is only what the brief lets a bot see: the order's size and ceiling,
// its own remaining capacity, its seat and where the sequence stands.
// bid() returns an integer bid, or null to pass. rng() is a seeded stream
// private to this bot in this duel, so behaviour is fully reproducible.

function clampBid(state, wanted) {
  // Keep a bot honest: never bid at/below cost or above the ceiling, and
  // pass when the order cannot fit in the remaining capacity.
  if (state.ownCapacity < state.orderSize) return null;
  const bid = Math.round(wanted);
  if (bid <= state.cost || bid > state.ceiling) return null;
  return bid;
}

function headroom(state) {
  return state.ceiling - state.cost; // points between cost and ceiling
}

// Sprint — bids one point above cost and tries to win on volume. Burns its
// 24 capacity early, then has to pass while the other bot picks up the rest.
export const sprint = {
  id: "sprint",
  name: "Sprint",
  color: "#ffb020",
  blurb: "Bids cost+1 to win volume. Fast out of the gate, empty tank by order 20.",
  bid(state) {
    return clampBid(state, state.cost + 1);
  },
};

// Marge — bids for margin: asks for about 55% of the headroom and refuses
// thin orders. Loses cheap orders, keeps capacity for profitable ones.
export const marge = {
  id: "marge",
  name: "Marge",
  color: "#2dd4bf",
  blurb: "Bids for margin (~55% of headroom), passes when the order is thin.",
  bid(state) {
    if (headroom(state) < 3) return null;
    return clampBid(state, state.cost + Math.ceil(headroom(state) * 0.55));
  },
};

// Taktik v1 — adapts to scarcity: capacity per remaining order decides how
// much margin to demand. Spends freely late, guards capacity early.
export const taktikV1 = {
  id: "taktik-v1",
  name: "Taktik v1",
  color: "#60a5fa",
  blurb: "Adapts margin to remaining capacity vs. orders left. The baseline version.",
  bid(state) {
    const perOrder = state.ownCapacity / Math.max(1, state.ordersLeft);
    const share = perOrder > 1.6 ? 0.25 : perOrder > 1.0 ? 0.45 : 0.7;
    if (headroom(state) < 2) return null;
    return clampBid(state, state.cost + Math.max(1, Math.round(headroom(state) * share)));
  },
};

// Taktik v2 — the improved version used on the comparison screen. It prices
// capacity by its future value: early capacity is precious (many orders to
// come), late capacity is worthless if unspent, so the margin it demands
// falls as the sequence runs out, and it undercuts on large orders where a
// win also denies the opponent a big chunk of capacity-efficient profit.
export const taktikV2 = {
  id: "taktik-v2",
  name: "Taktik v2",
  color: "#a78bfa",
  blurb: "Prices capacity by future value; demands less margin as orders run out.",
  bid(state) {
    if (headroom(state) < 1) return null;
    const progress = state.orderIndex / state.ordersTotal; // 0..1
    // Demand is ~90 capacity units against 48 on the table, so capacity —
    // not orders — is the scarce resource. v1 underpriced it; v2 asks for
    // most of the headroom early and only discounts when capacity would
    // otherwise be stranded unspent at the end of the sequence.
    const expectedDemandLeft = state.ordersLeft * 3; // average order size
    const surplus = state.ownCapacity - expectedDemandLeft;
    let share = 0.9 - 0.22 * progress;
    if (surplus > 0) share -= Math.min(0.55, surplus * 0.06); // burn surplus
    if (state.orderSize >= 4) share -= 0.05; // big orders are worth denying
    share = Math.min(0.95, Math.max(0.1, share));
    const profit = Math.max(1, Math.round(headroom(state) * share));
    if (state.ordersLeft <= 2 && state.ownCapacity >= state.orderSize) {
      return clampBid(state, state.cost + 1); // last chance to spend capacity
    }
    return clampBid(state, state.cost + profit);
  },
};

// Zufall-fix — seeded pseudo-random bids across the whole valid range, with
// the occasional pass. Same seed, same bids: "random" but replayable.
export const zufallFix = {
  id: "zufall-fix",
  name: "Zufall-fix",
  color: "#f472b6",
  blurb: "Seeded pseudo-random valid bids (15% pass). Chaos, but reproducible.",
  bid(state, rng) {
    if (headroom(state) < 1 || rng() < 0.15) return null;
    const span = headroom(state);
    return clampBid(state, state.cost + 1 + Math.floor(rng() * span));
  },
};

// Sparfuchs — the hoarder: only bids when the margin per capacity unit is
// rich, so it often finishes with capacity unspent. A cautionary tale.
export const sparfuchs = {
  id: "sparfuchs",
  name: "Sparfuchs",
  color: "#94a3b8",
  blurb: "Only bids on rich margins. Often ends with capacity it never spent.",
  bid(state) {
    const profitPerUnit = headroom(state) / state.orderSize;
    if (profitPerUnit < 1.6 && state.ordersLeft > 4) return null;
    return clampBid(state, state.cost + Math.ceil(headroom(state) * 0.4));
  },
};

export const BUILTIN_BOTS = [sprint, marge, taktikV1, taktikV2, zufallFix, sparfuchs];

export function botById(id, extraBots = []) {
  return [...BUILTIN_BOTS, ...extraBots].find((b) => b.id === id) || BUILTIN_BOTS[0];
}

// Build a parameterised custom bot from the Developer page sliders — no eval,
// just three knobs: margin share, minimum profit, capacity reserve.
export function makeCustomBot({ name, marginShare, minProfit, reserve }) {
  const clean = String(name || "Custom").trim().slice(0, 24) || "Custom";
  return {
    id: "custom-" + clean.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: clean,
    color: "#facc15",
    blurb: "Your parameterised bot: margin " + Math.round(marginShare * 100) + "%, min profit " + minProfit + ", reserve " + reserve + ".",
    bid(state) {
      if (state.ownCapacity - state.orderSize < reserve && state.ordersLeft > 3) return null;
      const profit = Math.max(minProfit, Math.round(headroom(state) * marginShare));
      if (profit > headroom(state)) return null;
      return clampBid(state, state.cost + profit);
    },
  };
}
