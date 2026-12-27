// BotArena UI — five screens over the deterministic engine in engine.js.
// Arena (live duel), Replay (step a finished duel from its seed),
// Leaderboard (round-robin), Version comparison (X vs Y, same opponents
// and seeds), Developer (bot interface, custom-bot lab, JSON export/import).
// Deep links: ?screen=replay&seed=424242&a=taktik-v2&b=sprint&step=41

import { playDuel, duelSteps, runningTotals, validateDuelLog, ORDERS_PER_LEG, START_CAPACITY } from "./engine.js";
import { BUILTIN_BOTS, botById, makeCustomBot } from "./bots.js";

const params = new URLSearchParams(location.search);
const app = document.getElementById("app");

const state = {
  screen: params.get("screen") || "arena",
  seed: params.get("seed") || "424242",
  botA: params.get("a") || "taktik-v2",
  botB: params.get("b") || "marge",
  step: Number(params.get("step") || 0), // 0-based step into the 60-step duel
  playing: false,
  timer: null,
  customBots: [],
  compareX: params.get("x") || "taktik-v1",
  compareY: params.get("y") || "taktik-v2",
  importedLog: null,
  importNote: "",
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const allBots = () => [...BUILTIN_BOTS, ...state.customBots];
const bot = (id) => botById(id, state.customBots);

function botOptions(selected) {
  return allBots().map((b) =>
    `<option value="${b.id}" ${b.id === selected ? "selected" : ""}>${esc(b.name)}</option>`).join("");
}

function seedHashStrip(log, big = false) {
  return `<div class="seedhash ${big ? "big" : ""}">
    <span><span class="k">Seed&nbsp;</span><span class="v">${esc(log.seed)}</span></span>
    <span><span class="k">Duel-log hash&nbsp;</span><span class="v">#${log.hash}</span></span>
    <span class="note">Same seed + same bots ⇒ identical log, every time. Seat A wins equal bids; seats swap for leg 2.</span>
  </div>`;
}

// --- Arena / Replay shared duel view -----------------------------------------

function botCard(botObj, seat, row, totals, isWinner) {
  const bid = row.bids.find((x) => x.seat === seat);
  const capacity = row.capacityAfter[seat];
  const legScore = row.scoreAfter[seat];
  return `<section class="bot-card ${isWinner ? "winner" : ""}" style="border-top:6px solid ${botObj.color}">
    <div class="seat">Seat ${seat}${seat === "A" ? " · tie priority" : ""}</div>
    <div class="name" style="color:${botObj.color}">${esc(botObj.name)}</div>
    <div class="blurb">${esc(botObj.blurb)}</div>
    <div class="big-score">${totals[botObj.id]} <small>total pts (both legs) · ${legScore} this leg</small></div>
    <div class="bar"><div style="width:${(capacity / START_CAPACITY) * 100}%;background:${botObj.color}"></div></div>
    <div class="bar-label"><span>Capacity left</span><span><b>${capacity}</b> / ${START_CAPACITY} units</span></div>
    <div class="bid-box">
      <span class="why">Sealed bid on this order</span><br>
      <span class="bid">${bid.bid === null ? "PASS" : bid.bid + " pts"}</span>
      <span class="why">— ${esc(bid.why)}${isWinner ? " · <b>wins +" + row.profit + " pts</b>" : ""}</span>
    </div>
  </section>`;
}

function duelView(log, step, mode) {
  const steps = duelSteps(log);
  const clamped = Math.max(0, Math.min(steps.length - 1, step));
  const row = steps[clamped];
  const left = bot(row.leftBotId);
  const right = bot(row.rightBotId);
  const totals = runningTotals(log, clamped);
  const finished = clamped === steps.length - 1;
  const verdict = finished
    ? (log.winnerBotId
        ? `🏁 Duel over: <b>${esc(bot(log.winnerBotId).name)}</b> wins ${log.totals[log.bots[0]]}–${log.totals[log.bots[1]]} over both legs.`
        : `🏁 Duel over: draw, ${log.totals[log.bots[0]]}–${log.totals[log.bots[1]]}.`)
    : row.winnerBotId
      ? `${esc(bot(row.winnerBotId).name)} takes order ${row.order} — ${esc(row.reason)}, profit +${row.profit} pts.`
      : `Order ${row.order} goes to nobody — ${esc(row.reason)}.`;
  const recent = steps.slice(Math.max(0, clamped - 5), clamped + 1).map((r, i, arr) => {
    const idx = clamped - arr.length + 1 + i;
    return `<tr class="${idx === clamped ? "current" : ""}">
      <td>Leg ${r.leg} · #${r.order}</td><td>${r.size} units</td><td>≤ ${r.ceiling}</td>
      <td>${r.bids[0].bid ?? "pass"}</td><td>${r.bids[1].bid ?? "pass"}</td>
      <td>${r.winnerBotId ? esc(bot(r.winnerBotId).name) + " +" + r.profit : "—"}</td>
      <td style="text-align:left">${esc(r.reason)}</td></tr>`;
  }).join("");
  return `
    ${seedHashStrip(log, mode === "replay")}
    <div class="duel-grid">
      ${botCard(left, "A", row, totals, row.winnerSeat === "A")}
      <div class="vs">
        <div class="order-card">
          <div class="k">Leg ${row.leg} of 2 · Order ${row.order} / ${ORDERS_PER_LEG}</div>
          <div class="size">${row.size} units</div>
          <div class="meta">ceiling <b>${row.ceiling} pts</b> · cost <b>${row.cost} pts</b><br>
          valid bid: ${row.cost + 1}–${row.ceiling} pts</div>
        </div>
        <div class="verdict">${verdict}</div>
      </div>
      ${botCard(right, "B", row, totals, row.winnerSeat === "B")}
    </div>
    <div class="transport">
      <button class="ghost" data-act="restart" title="Back to order 1">⏮</button>
      <button class="ghost" data-act="back">◀ Step back</button>
      <button class="action" data-act="play">${state.playing ? "⏸ Pause" : "▶ Play"}</button>
      <button class="ghost" data-act="forward">Step forward ▶</button>
      <input type="range" id="stepRange" min="0" max="${steps.length - 1}" value="${clamped}" aria-label="Duel step">
      <span class="step-label">step ${clamped + 1} / ${steps.length}</span>
    </div>
    <table aria-label="Recent orders">
      <tr><th>Order</th><th>Size</th><th>Ceiling</th><th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th style="text-align:left">Why</th></tr>
      ${recent}
    </table>`;
}

function duelControls(mode) {
  return `<div class="controls">
    <div class="field"><label>${mode === "replay" ? "Bot X" : "Bot A (Seat A in leg 1)"}</label>
      <select id="botA">${botOptions(state.botA)}</select></div>
    <div class="field"><label>${mode === "replay" ? "Bot Y" : "Bot B (Seat A in leg 2)"}</label>
      <select id="botB">${botOptions(state.botB)}</select></div>
    <div class="field"><label>Seed</label>
      <input type="text" id="seedInput" value="${esc(state.seed)}" size="12"></div>
    <button class="action" data-act="run">${mode === "replay" ? "Open replay" : "Run duel"}</button>
    <button class="ghost" data-act="random-seed">🎲 Random seed</button>
  </div>`;
}

function renderDuelScreen(mode) {
  const log = state.importedLog && mode === "replay"
    ? state.importedLog
    : playDuel(bot(state.botA), bot(state.botB), state.seed);
  const title = mode === "replay" ? "↺ Replay — step through a finished duel" : "⚔ Arena — live duel, order by order";
  const sub = mode === "replay"
    ? "Reopen any duel from its seed and step through every order. The “why” column shows exactly why each order was won, lost, or went to nobody."
    : "Pick two bots and a seed, then play the duel order by order: both sealed bids, the winner, capacity left and running score are always visible.";
  app.innerHTML = `<section class="panel"><h2>${title}</h2><p class="sub">${sub}</p>
    ${duelControls(mode)}${state.importNote ? `<p class="sub">${esc(state.importNote)}</p>` : ""}
    ${duelView(log, state.step, mode)}</section>`;
  wireDuelControls(log);
}

function wireDuelControls(log) {
  const steps = duelSteps(log).length;
  const go = (step) => { state.step = Math.max(0, Math.min(steps - 1, step)); render(); };
  app.querySelectorAll("[data-act]").forEach((el) => el.addEventListener("click", () => {
    const act = el.dataset.act;
    if (act === "run") {
      state.botA = document.getElementById("botA").value;
      state.botB = document.getElementById("botB").value;
      state.seed = document.getElementById("seedInput").value.trim() || "1";
      state.importedLog = null; state.importNote = ""; state.step = 0; stopPlay(); render();
    } else if (act === "random-seed") {
      state.seed = String(Math.floor(Math.random() * 900000) + 100000);
      state.importedLog = null; state.step = 0; stopPlay(); render();
    } else if (act === "forward") { stopPlay(); go(state.step + 1); }
    else if (act === "back") { stopPlay(); go(state.step - 1); }
    else if (act === "restart") { stopPlay(); go(0); }
    else if (act === "play") {
      if (state.playing) { stopPlay(); render(); return; }
      if (state.step >= steps - 1) state.step = 0;
      state.playing = true; render();
      state.timer = setInterval(() => {
        if (state.step >= steps - 1) { stopPlay(); render(); return; }
        state.step += 1; render();
      }, 650);
    }
  }));
  const range = document.getElementById("stepRange");
  if (range) range.addEventListener("input", () => { stopPlay(); state.step = Number(range.value); render(); });
}

function stopPlay() {
  state.playing = false;
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
}

// --- Leaderboard ---------------------------------------------------------------

const LEAGUE_SEEDS = [101, 202, 303];

function leagueTable() {
  const rows = new Map(allBots().map((b) => [b.id,
    { bot: b, w: 0, d: 0, l: 0, pts: 0, score: 0, margin: 0, orders: 0, duels: 0 }]));
  const bots = allBots();
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of LEAGUE_SEEDS) {
        // One duel already plays both seat orders (leg 1 + swapped leg 2).
        const log = playDuel(bots[i], bots[j], seed);
        const a = rows.get(bots[i].id), b = rows.get(bots[j].id);
        a.duels++; b.duels++;
        a.score += log.totals[bots[i].id]; b.score += log.totals[bots[j].id];
        a.margin += log.totals[bots[i].id] - log.totals[bots[j].id];
        b.margin += log.totals[bots[j].id] - log.totals[bots[i].id];
        a.orders += log.legs[0].ordersWon.A + log.legs[1].ordersWon.B;
        b.orders += log.legs[0].ordersWon.B + log.legs[1].ordersWon.A;
        if (!log.winnerBotId) { a.d++; b.d++; a.pts++; b.pts++; }
        else {
          const w = rows.get(log.winnerBotId);
          const l = w === a ? b : a;
          w.w++; l.l++; w.pts += 3;
        }
      }
    }
  }
  return [...rows.values()].sort((x, y) => y.pts - x.pts || y.margin - x.margin || y.score - x.score);
}

function renderLeaderboard() {
  const rows = leagueTable();
  const body = rows.map((r, i) => `<tr>
    <td>${i + 1}. <span class="dot" style="background:${r.bot.color}"></span><b>${esc(r.bot.name)}</b></td>
    <td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td><b>${r.pts}</b></td>
    <td>${(r.score / r.duels).toFixed(1)}</td><td>${r.margin > 0 ? "+" : ""}${r.margin}</td><td>${r.orders}</td></tr>`).join("");
  app.innerHTML = `<section class="panel">
    <h2>🏆 Leaderboard — round-robin of all built-in bots</h2>
    <p class="sub">Every pair meets on seeds ${LEAGUE_SEEDS.join(", ")}; each duel plays both seat orders
    (30 orders, then the same 30 with seats swapped). League points: 3 per win, 1 per draw.
    Capacity is the scarce resource — demand is ~90 units against 48 on the table — so margin discipline beats volume.</p>
    <table><tr><th>Bot</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score / duel</th><th>Total margin</th><th>Orders won</th></tr>
    ${body}</table>
    <div class="kpi-row">${rows.slice(0, 1).map((r) =>
      `<div class="kpi"><div class="k">League leader</div><div class="v" style="color:${r.bot.color}">${esc(r.bot.name)}</div></div>
       <div class="kpi"><div class="k">Duels per bot</div><div class="v">${r.duels}</div></div>
       <div class="kpi"><div class="k">Orders per duel</div><div class="v">60</div></div>`).join("")}
    </div></section>`;
}

// --- Version comparison --------------------------------------------------------

const COMPARE_SEEDS = [101, 202, 303];
const COMPARE_OPPONENTS = ["sprint", "marge", "zufall-fix"];

function compareVersions(xId, yId) {
  const perOpponent = [];
  const changed = [];
  let totalX = 0, totalY = 0, winsX = 0, winsY = 0, draws = 0;
  for (const oppId of COMPARE_OPPONENTS) {
    const opp = bot(oppId);
    let sx = 0, sy = 0, soX = 0, soY = 0;
    for (const seed of COMPARE_SEEDS) {
      const logX = playDuel(bot(xId), opp, seed);
      const logY = playDuel(bot(yId), opp, seed);
      sx += logX.totals[xId]; sy += logY.totals[yId];
      soX += logX.totals[oppId]; soY += logY.totals[oppId];
      if (logX.winnerBotId === xId) winsX++; else if (!logX.winnerBotId) draws++;
      if (logY.winnerBotId === yId) winsY++; else if (!logY.winnerBotId) draws++;
      // Orders whose outcome changed between versions, on identical tasks.
      const stepsX = duelSteps(logX), stepsY = duelSteps(logY);
      for (let i = 0; i < stepsX.length; i++) {
        const rx = stepsX[i], ry = stepsY[i];
        const outcomeX = rx.winnerBotId === xId ? "won +" + rx.profit : rx.winnerBotId ? "lost" : "nobody";
        const outcomeY = ry.winnerBotId === yId ? "won +" + ry.profit : ry.winnerBotId ? "lost" : "nobody";
        if (outcomeX !== outcomeY) {
          changed.push({ opp: opp.name, seed, leg: rx.leg, order: rx.order, size: rx.size,
            ceiling: rx.ceiling, outcomeX, outcomeY });
        }
      }
    }
    totalX += sx; totalY += sy;
    perOpponent.push({ opp, sx, sy, soX, soY });
  }
  return { perOpponent, changed, totalX, totalY, winsX, winsY, draws };
}

function renderCompare() {
  const x = bot(state.compareX), y = bot(state.compareY);
  const result = compareVersions(x.id, y.id);
  const diff = result.totalY - result.totalX;
  const rows = result.perOpponent.map((r) => `<tr>
    <td><span class="dot" style="background:${r.opp.color}"></span>${esc(r.opp.name)}</td>
    <td>${r.sx} <span class="why">(opp ${r.soX})</span></td>
    <td>${r.sy} <span class="why">(opp ${r.soY})</span></td>
    <td class="${r.sy - r.sx >= 0 ? "delta-pos" : "delta-neg"}">${r.sy - r.sx >= 0 ? "+" : ""}${r.sy - r.sx}</td></tr>`).join("");
  const changedRows = result.changed.slice(0, 14).map((c) => `<tr class="changed">
    <td>${esc(c.opp)} · seed ${c.seed}</td><td>Leg ${c.leg} #${c.order}</td>
    <td>${c.size} units ≤ ${c.ceiling}</td><td>${esc(c.outcomeX)}</td><td>${esc(c.outcomeY)}</td></tr>`).join("");
  app.innerHTML = `<section class="panel">
    <h2>⇄ Version comparison — same opponents, same seeds, identical tasks</h2>
    <p class="sub">Run two versions of your bot against the same three opponents
    (${COMPARE_OPPONENTS.map((id) => esc(bot(id).name)).join(", ")}) on seeds ${COMPARE_SEEDS.join(", ")}.
    Every difference below is the version change, not luck: the order sequences are identical.</p>
    <div class="controls">
      <div class="field"><label>Version X (old)</label><select id="compareX">${botOptions(x.id)}</select></div>
      <div class="field"><label>Version Y (new)</label><select id="compareY">${botOptions(y.id)}</select></div>
      <button class="action" data-act="compare">Compare versions</button>
    </div>
    <div class="kpi-row">
      <div class="kpi"><div class="k">${esc(x.name)} total</div><div class="v" style="color:${x.color}">${result.totalX}</div></div>
      <div class="kpi"><div class="k">${esc(y.name)} total</div><div class="v" style="color:${y.color}">${result.totalY}</div></div>
      <div class="kpi"><div class="k">Difference (Y − X)</div>
        <div class="v ${diff >= 0 ? "delta-pos" : "delta-neg"}">${diff >= 0 ? "+" : ""}${diff} pts</div></div>
      <div class="kpi"><div class="k">Duel wins X / Y</div><div class="v">${result.winsX} / ${result.winsY}</div></div>
      <div class="kpi"><div class="k">Orders changed</div><div class="v">${result.changed.length}</div></div>
    </div>
    <table><tr><th>Opponent (3 seeds each)</th><th>${esc(x.name)} score</th><th>${esc(y.name)} score</th><th>Δ</th></tr>${rows}</table>
    <h2 style="margin-top:22px">Orders where the result changed</h2>
    <p class="sub">First ${Math.min(14, result.changed.length)} of ${result.changed.length} changed orders — replay any seed to see the full story.</p>
    <table><tr><th>Opponent · seed</th><th>Order</th><th>Task</th><th>${esc(x.name)}</th><th>${esc(y.name)}</th></tr>${changedRows}</table>
  </section>`;
  app.querySelector("[data-act=compare]").addEventListener("click", () => {
    state.compareX = document.getElementById("compareX").value;
    state.compareY = document.getElementById("compareY").value;
    render();
  });
}

// --- Developer -----------------------------------------------------------------

function renderDeveloper() {
  const log = playDuel(bot(state.botA), bot(state.botB), state.seed);
  app.innerHTML = `<section class="panel">
    <h2>&lt;/&gt; Developer — write a bot, export a duel</h2>
    <p class="sub">A bot is a JavaScript function that receives only the visible state
    (order size, ceiling, own capacity, seat, position) and returns an integer bid or
    <code>null</code> to pass. It never sees the opponent's bid, capacity or score.</p>
    <div class="grid2">
      <div>
        <h2 style="font-size:19px">Bot interface</h2>
        <pre>// my-bot.js — drop this object into bots.js
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  blurb: "What it tries to do, in one line.",
  bid(state, rng) {
    // state: { orderIndex, ordersTotal, ordersLeft,
    //   orderSize, ceiling, costPerUnit, cost,
    //   ownCapacity, seat, leg }
    // rng: seeded stream private to this bot —
    //   use it (never Math.random) to stay replayable.
    if (state.ownCapacity &lt; state.orderSize) return null;
    const headroom = state.ceiling - state.cost;
    if (headroom &lt; 2) return null;      // pass thin orders
    return state.cost + Math.ceil(headroom * 0.6);
  },
};</pre>
        <p class="sub">Valid bid: integer, above cost (3/unit), not above the ceiling,
        enough capacity left. Lowest valid bid wins; Seat A wins ties.
        Add the bot to <code>BUILTIN_BOTS</code> and it appears in every screen,
        the leaderboard and the comparison.</p>
      </div>
      <div>
        <h2 style="font-size:19px">Custom-bot lab (no code)</h2>
        <div class="field"><label>Name</label><input type="text" id="customName" value="My Taktik"></div>
        <div class="field"><label>Margin share of headroom: <span id="marginVal">70%</span></label>
          <input type="range" id="customMargin" min="5" max="100" value="70"></div>
        <div class="field"><label>Minimum profit (pts)</label>
          <input type="number" id="customMin" value="2" min="1" max="20"></div>
        <div class="field"><label>Capacity reserve (units)</label>
          <input type="number" id="customReserve" value="0" min="0" max="20"></div>
        <p><button class="action" data-act="add-custom">Add bot &amp; open in Arena</button></p>
        <p class="sub">${state.customBots.length
          ? "Your bots: " + state.customBots.map((b) => esc(b.name)).join(", ")
          : "Tune the three knobs, then duel it against the built-ins."}</p>
      </div>
    </div>
  </section>
  <section class="panel">
    <h2 style="font-size:19px">Duel-log JSON export / import</h2>
    <p class="sub">Export the current Arena duel (${esc(bot(state.botA).name)} vs ${esc(bot(state.botB).name)},
    seed ${esc(state.seed)}, hash #${log.hash}) as JSON, or paste a log to import it into Replay.
    Import re-checks the hash, so a tampered log is caught.</p>
    <textarea id="logJson" spellcheck="false">${esc(JSON.stringify(log))}</textarea>
    <p class="transport">
      <button class="action" data-act="download">⬇ Download duel log (.json)</button>
      <button class="ghost" data-act="import">Import into Replay</button>
      <span class="step-label" id="importStatus">${esc(state.importNote)}</span>
    </p>
  </section>`;
  document.getElementById("customMargin").addEventListener("input", (e) => {
    document.getElementById("marginVal").textContent = e.target.value + "%";
  });
  app.querySelector("[data-act=add-custom]").addEventListener("click", () => {
    const custom = makeCustomBot({
      name: document.getElementById("customName").value,
      marginShare: Number(document.getElementById("customMargin").value) / 100,
      minProfit: Number(document.getElementById("customMin").value) || 1,
      reserve: Number(document.getElementById("customReserve").value) || 0,
    });
    state.customBots = state.customBots.filter((b) => b.id !== custom.id).concat(custom);
    state.botA = custom.id; state.screen = "arena"; state.step = 0; render();
  });
  app.querySelector("[data-act=download]").addEventListener("click", () => {
    const blob = new Blob([document.getElementById("logJson").value], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-duel-${log.seed}-${log.hash}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  app.querySelector("[data-act=import]").addEventListener("click", () => {
    const status = document.getElementById("importStatus");
    try {
      const parsed = JSON.parse(document.getElementById("logJson").value);
      const problem = validateDuelLog(parsed);
      if (problem) throw new Error(problem);
      // Recompute from seed+bots when both bots are known: identical hash
      // proves the log is exactly the duel those inputs produce.
      const known = parsed.bots.every((id) => allBots().some((b) => b.id === id));
      if (known) {
        const fresh = playDuel(bot(parsed.bots[0]), bot(parsed.bots[1]), parsed.seed);
        if (fresh.hash !== parsed.hash) throw new Error("hash mismatch — log does not match seed+bots");
        state.importNote = `Imported and verified: seed ${parsed.seed}, hash #${parsed.hash} reproduced exactly.`;
        state.importedLog = fresh;
      } else {
        state.importNote = `Imported log with unknown bots (${parsed.bots.join(", ")}); showing as recorded.`;
        state.importedLog = parsed;
      }
      state.seed = String(parsed.seed); state.botA = parsed.bots[0]; state.botB = parsed.bots[1];
      state.screen = "replay"; state.step = 0; render();
    } catch (err) {
      status.textContent = "Import failed: " + err.message;
    }
  });
}

// --- shell ---------------------------------------------------------------------

function render() {
  document.querySelectorAll(".tab").forEach((t) =>
    t.classList.toggle("active", t.dataset.screen === state.screen));
  if (state.screen === "arena") renderDuelScreen("arena");
  else if (state.screen === "replay") renderDuelScreen("replay");
  else if (state.screen === "leaderboard") renderLeaderboard();
  else if (state.screen === "compare") renderCompare();
  else renderDeveloper();
}

document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  stopPlay();
  state.screen = t.dataset.screen;
  render();
}));

render();
