// File: lib/slideGame.js
//
// SLIDE — Game State Machine (ES module port)
// Layers on top of slideRules.js. Manages state across turns and rounds.
//
// CONTRACT
// --------
// * State is a PLAIN, JSON-serializable object: no class instances, no Maps/
//   Sets, no functions. This is what makes crash-proof resume possible — the
//   whole object can be JSON.stringify'd to storage after every action and
//   rehydrated verbatim on launch.
// * These functions MUTATE the state they are given (faithful to the validated
//   prototype) and return the action's *result* (drawn card / boolean /
//   decomposition). The React layer clones before applying, so the engine
//   stays framework-agnostic and node-testable while React still sees a fresh
//   reference each action.
// * Nothing in here touches the UI, timers, storage, or randomness beyond
//   shuffle()/the starting-dealer roll.
//
// State shape:
// {
//   version: number,
//   phase: 'preGame' | 'playing' | 'scoring' | 'gameOver',
//   round: 0-12,                      // 0 before the first startRound()
//   dealerIndex: 0..(N-1),
//   currentPlayer: 0..(N-1),
//   turnPhase: null | 'awaitingDraw' | 'awaitingDiscard',
//   firstSliderIndex: null | 0..(N-1),
//   stock: Card[],
//   players: PlayerState[],
//   settings: { dealerMode: 'rotate'|'fixed', humanIndex: number },
//   log: LogEntry[],
//   roundSnapshots: RoundSnapshot[],  // for the end-of-round review screen
// }
//
// PlayerState:
// {
//   name, isHuman,
//   hand: Card[],
//   discardPile: Card[],          // top is last element
//   hasSlid: boolean,
//   hadPostSlideTurn: boolean,    // took their final post-slide turn
//   meldsLaidDown: Meld[] | null, // public melds at slide time
//   roundScores: number[],        // one per completed round
//   totalScore: number,
// }

import * as R from './slideRules.js';

// Bump when the persisted shape changes in a way that needs migration.
export const STATE_VERSION = 1;

export const DEALER_MODES = { ROTATE: 'rotate', FIXED: 'fixed' };

// ============================================================
// Construction
// ============================================================

export function createGame(playerNames, options) {
  options = options || {};
  const humanIndex = options.humanIndex != null ? options.humanIndex : 0;
  const dealerMode = options.dealerMode === DEALER_MODES.FIXED
    ? DEALER_MODES.FIXED
    : DEALER_MODES.ROTATE;

  // Starting dealer:
  //   fixed  -> always the human (they "deal on them" every round)
  //   rotate -> caller-supplied, else a random seat (then clockwise each round)
  let dealerIndex;
  if (dealerMode === DEALER_MODES.FIXED) {
    dealerIndex = humanIndex;
  } else if (options.startingDealer != null) {
    dealerIndex = options.startingDealer;
  } else {
    dealerIndex = Math.floor(Math.random() * playerNames.length);
  }

  return {
    version: STATE_VERSION,
    phase: 'preGame',
    round: 0,
    dealerIndex: dealerIndex,
    currentPlayer: 0,
    turnPhase: null,
    firstSliderIndex: null,
    stock: [],
    players: playerNames.map(function (name, i) {
      return {
        name: name,
        // Which Settings name slot this seat shows (0 = human). Lets the UI
        // re-read live names from Settings even when seats were randomized.
        slot: (options.slots && options.slots[i] != null) ? options.slots[i] : i,
        isHuman: i === humanIndex,
        hand: [],
        discardPile: [],
        hasSlid: false,
        hadPostSlideTurn: false,
        meldsLaidDown: null,
        roundScores: [],
        totalScore: 0,
      };
    }),
    settings: { dealerMode: dealerMode, humanIndex: humanIndex },
    log: [],
    roundSnapshots: [],
  };
}

export function getRoundInfo(state) {
  return R.ROUNDS[state.round - 1];
}

// ============================================================
// Round lifecycle
// ============================================================

export function startRound(state) {
  // Advance round
  state.round += 1;
  if (state.round > 12) {
    state.phase = 'gameOver';
    return;
  }
  const info = getRoundInfo(state);

  // Rotate dealer clockwise — only in 'rotate' mode, and never on round 1
  // (round 1 keeps whatever createGame seeded). In 'fixed' mode the dealer
  // stays on the human every round.
  if (state.settings.dealerMode === DEALER_MODES.ROTATE && state.round > 1) {
    state.dealerIndex = (state.dealerIndex + 1) % state.players.length;
  }

  // Reset per-round player state
  state.players.forEach(function (p) {
    p.hand = [];
    p.discardPile = [];
    p.hasSlid = false;
    p.hadPostSlideTurn = false;
    p.meldsLaidDown = null;
  });
  state.firstSliderIndex = null;

  // Shuffle and deal
  state.stock = R.shuffle(R.buildDeck());
  for (let i = 0; i < info.deal; i++) {
    for (let p = 0; p < state.players.length; p++) {
      state.players[p].hand.push(state.stock.pop());
    }
  }

  // Flip first card onto the dealer's discard pile
  state.players[state.dealerIndex].discardPile.push(state.stock.pop());

  // First turn: player to the dealer's left (clockwise)
  state.currentPlayer = (state.dealerIndex + 1) % state.players.length;
  state.turnPhase = 'awaitingDraw';
  state.phase = 'playing';

  state.log.push({
    type: 'roundStart',
    round: state.round,
    wild: info.wild,
    deal: info.deal,
    mult: info.mult,
    dealer: state.dealerIndex,
    firstPlayer: state.currentPlayer,
  });
}

// ============================================================
// Turn actions
// ============================================================

export function drawFromStock(state) {
  if (state.turnPhase !== 'awaitingDraw') return null;
  // Empty stock is a no-op: the player draws from a discard pile instead. (endTurn
  // owns the deck-out decision at the turn boundary — pre-slide an empty stock ends
  // the hand there; post-slide the owed final turns continue off the discard piles.)
  if (state.stock.length === 0) {
    return null;
  }
  const card = state.stock.pop();
  state.players[state.currentPlayer].hand.push(card);
  state.turnPhase = 'awaitingDiscard';
  state.log.push({ type: 'draw', player: state.currentPlayer, source: 'stock', card: card });
  return card;
}

export function drawFromDiscard(state, fromPlayerIndex) {
  if (state.turnPhase !== 'awaitingDraw') return null;
  const pile = state.players[fromPlayerIndex].discardPile;
  if (pile.length === 0) return null;
  const card = pile.pop();
  state.players[state.currentPlayer].hand.push(card);
  state.turnPhase = 'awaitingDiscard';
  state.log.push({
    type: 'draw',
    player: state.currentPlayer,
    source: 'discard',
    fromPlayer: fromPlayerIndex,
    card: card,
  });
  return card;
}

export function discardCard(state, cardId) {
  if (state.turnPhase !== 'awaitingDiscard') return false;
  const player = state.players[state.currentPlayer];
  const idx = player.hand.findIndex(function (c) { return c.id === cardId; });
  if (idx < 0) return false;
  const card = player.hand[idx];
  player.hand.splice(idx, 1);
  player.discardPile.push(card);
  state.log.push({ type: 'discard', player: state.currentPlayer, card: card });
  endTurn(state);
  return true;
}

// Can the current player slide right now? Returns { discard, melds } or null.
export function trySlide(state) {
  if (state.turnPhase !== 'awaitingDiscard') return null;
  const player = state.players[state.currentPlayer];
  const wild = getRoundInfo(state).wild;
  return R.canGoOut(player.hand, wild);
}

// Commit a slide. decomposition = { discard, melds } from trySlide().
export function commitSlide(state, decomposition) {
  if (state.turnPhase !== 'awaitingDiscard') return false;
  const player = state.players[state.currentPlayer];
  player.meldsLaidDown = decomposition.melds;
  player.discardPile.push(decomposition.discard);
  player.hand = [];
  player.hasSlid = true;
  if (state.firstSliderIndex === null) {
    state.firstSliderIndex = state.currentPlayer;
  }
  state.log.push({
    type: 'slide',
    player: state.currentPlayer,
    melds: decomposition.melds,
    discard: decomposition.discard,
  });
  endTurn(state);
  return true;
}

// Lay down a complete meld (set/run of 3+) to reduce deadwood. Allowed ONLY
// after someone has slid (each remaining player's final turn), during the
// player's discard phase, and must leave at least one card to discard. Cards
// are validated as a real meld, removed from hand, and set aside; at round end
// only the remaining hand is scored. cardIds is an array of card ids.
export function layDownMeld(state, cardIds) {
  if (state.phase !== 'playing') return false;
  if (state.turnPhase !== 'awaitingDiscard') return false; // must have drawn
  if (state.firstSliderIndex === null) return false;       // only after a slide
  const player = state.players[state.currentPlayer];
  if (player.hasSlid) return false;
  if (!cardIds || cardIds.length < 3) return false;

  const idset = {};
  cardIds.forEach(function (id) { idset[id] = true; });
  const chosen = player.hand.filter(function (c) { return idset[c.id]; });
  if (chosen.length !== cardIds.length) return false;        // all must be in hand
  if (player.hand.length - chosen.length < 1) return false;  // keep a card to discard

  const wild = getRoundInfo(state).wild;
  // The selection may be ONE meld or several at once (e.g. three 9s + three 5s).
  // decompose() partitions it into valid melds, or returns null if it can't — so a
  // single click lays every complete meld in the selection.
  const parts = R.decompose(chosen, wild);
  if (!parts || parts.length === 0) return false;

  player.hand = player.hand.filter(function (c) { return !idset[c.id]; });
  if (!player.meldsLaidDown) player.meldsLaidDown = [];
  parts.forEach(function (m) {
    player.meldsLaidDown.push(m);
    state.log.push({ type: 'layDown', player: state.currentPlayer, meld: m });
  });
  return true;
}

// Take a laid-down meld back into the hand. Legal only on the player's own
// discard phase, before they discard — you can rearrange your hand any way you
// like until you commit. (A slider's melds are locked: their turn ended when
// they slid.) meldIndex is the position in player.meldsLaidDown.
export function pickUpMeld(state, meldIndex) {
  if (state.phase !== 'playing') return false;
  if (state.turnPhase !== 'awaitingDiscard') return false; // your turn, drawn, not yet discarded
  const player = state.players[state.currentPlayer];
  if (player.hasSlid) return false;
  if (!player.meldsLaidDown || meldIndex < 0 || meldIndex >= player.meldsLaidDown.length) return false;
  const meld = player.meldsLaidDown[meldIndex];
  player.meldsLaidDown.splice(meldIndex, 1);
  player.hand = player.hand.concat(meld);
  state.log.push({ type: 'pickUp', player: state.currentPlayer, meld: meld });
  return true;
}

export function endTurn(state) {
  // Mark post-slide turn completion for non-sliders
  const player = state.players[state.currentPlayer];
  if (state.firstSliderIndex !== null && !player.hasSlid) {
    player.hadPostSlideTurn = true;
  }

  // Round-end conditions
  const everyoneSlid = state.players.every(function (p) { return p.hasSlid; });
  const sliderTriggeredEveryoneDone =
    state.firstSliderIndex !== null &&
    state.players.every(function (p) { return p.hasSlid || p.hadPostSlideTurn; });

  if (everyoneSlid || sliderTriggeredEveryoneDone) {
    endRound(state);
    return;
  }

  // Advance to the next player who hasn't slid.
  state.currentPlayer = nextPlayerIndex(state);
  state.turnPhase = 'awaitingDraw';

  // Deck-out handling. Before anyone slides, the simple rule holds: an exhausted
  // stock ends the hand. But once someone HAS slid, every remaining player is owed
  // one final turn — an empty stock must not cut that short, because they can still
  // draw from a discard pile, and the hand ends through the slide-completion check
  // above. So post-slide we only hard-stop when the next player can't draw from any
  // source at all (stock empty AND every discard pile empty too).
  if (state.stock.length === 0) {
    const anyDiscard = state.players.some(function (p) { return p.discardPile.length > 0; });
    if (state.firstSliderIndex === null || !anyDiscard) {
      endRound(state);
    }
  }
}

function nextPlayerIndex(state) {
  const n = state.players.length;
  let next = (state.currentPlayer + 1) % n;
  for (let i = 0; i < n; i++) {
    if (!state.players[next].hasSlid) return next;
    next = (next + 1) % n;
  }
  return state.currentPlayer; // everyone slid (already handled by endTurn)
}

export function endRound(state) {
  const info = getRoundInfo(state);
  state.players.forEach(function (p) {
    const roundScore = p.hasSlid ? 0 : R.scoreHand(p.hand, info.mult);
    p.roundScores.push(roundScore);
    p.totalScore += roundScore;
  });

  // Snapshot the round so the UI can show everyone's final hands / melds later
  state.roundSnapshots.push({
    round: state.round,
    wild: info.wild,
    mult: info.mult,
    players: state.players.map(function (p) {
      return {
        name: p.name,
        hand: p.hand.slice(),
        meldsLaidDown: p.meldsLaidDown ? p.meldsLaidDown.map(function (m) { return m.slice(); }) : null,
        hasSlid: p.hasSlid,
        score: p.roundScores[p.roundScores.length - 1],
      };
    }),
  });

  state.phase = 'scoring';
  state.log.push({
    type: 'roundEnd',
    round: state.round,
    scores: state.players.map(function (p) {
      return { player: p.name, score: p.roundScores[p.roundScores.length - 1], slid: p.hasSlid };
    }),
  });

  if (state.round >= 12) {
    state.phase = 'gameOver';
    state.log.push({
      type: 'gameOver',
      finalScores: state.players.map(function (p) { return { name: p.name, total: p.totalScore }; }),
    });
  }
}

// ============================================================
// Read helpers (UI convenience)
// ============================================================

export function currentPlayer(state) {
  return state.players[state.currentPlayer];
}

export function isPlayerTurn(state, playerIndex) {
  return state.currentPlayer === playerIndex
      && state.phase === 'playing'
      && !state.players[playerIndex].hasSlid;
}

// What draws are legal for the current player right now?
// 'stock' plus { kind:'discard', from:i } for every non-empty discard pile.
export function legalDrawSources(state) {
  if (state.turnPhase !== 'awaitingDraw') return [];
  const sources = ['stock'];
  state.players.forEach(function (p, i) {
    if (p.discardPile.length > 0) sources.push({ kind: 'discard', from: i });
  });
  return sources;
}

// Standings, lowest score first (the winner). Returns [{ index, name, total }].
export function standings(state) {
  return state.players
    .map(function (p, i) {
      return { index: i, slot: p.slot != null ? p.slot : i, name: p.name, total: p.totalScore };
    })
    .sort(function (a, b) { return a.total - b.total; });
}

export default {
  STATE_VERSION, DEALER_MODES,
  createGame, getRoundInfo, startRound,
  drawFromStock, drawFromDiscard, discardCard,
  trySlide, commitSlide, layDownMeld, pickUpMeld, endTurn, endRound,
  currentPlayer, isPlayerTurn, legalDrawSources, standings,
};