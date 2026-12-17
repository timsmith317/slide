// File: lib/slideRules.js
//
// SLIDE — Rules Engine (ES module port)
// Pure functions. No UI dependencies. No game-state side effects.
// Logic is identical to the validated slide-rules.js; only the
// export wrapper changed (UMD -> ES named exports).

// =========================================================
// Constants
// =========================================================

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export const POINTS = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10,
  J: 10, Q: 10, K: 10,
  A: 15,
  JOKER: 20,
};

// 12-round table: deal size, wild rank, scoring multiplier
export const ROUNDS = [
  { round: 1, deal: 3, wild: '3', mult: 1 },
  { round: 2, deal: 4, wild: '4', mult: 1 },
  { round: 3, deal: 5, wild: '5', mult: 1 },
  { round: 4, deal: 6, wild: '6', mult: 1 },
  { round: 5, deal: 7, wild: '7', mult: 1 },
  { round: 6, deal: 8, wild: '8', mult: 1 },
  { round: 7, deal: 9, wild: '9', mult: 1 },
  { round: 8, deal: 10, wild: '10', mult: 1 },
  { round: 9, deal: 11, wild: 'J', mult: 1 },
  { round: 10, deal: 12, wild: 'Q', mult: 2 },
  { round: 11, deal: 13, wild: 'K', mult: 2 },
  { round: 12, deal: 14, wild: 'A', mult: 3 },
];

export const SUIT_GLYPHS = { S: '\u2660', H: '\u2665', D: '\u2666', C: '\u2663' };

// =========================================================
// Helpers
// =========================================================

export function isWild(card, wildRank) {
  return card.rank === 'JOKER' || card.rank === wildRank;
}

export function rankToNum(rank, aceHigh = false) {
  if (rank === 'A') return aceHigh ? 14 : 1;
  if (rank === 'J') return 11;
  if (rank === 'Q') return 12;
  if (rank === 'K') return 13;
  return parseInt(rank, 10);
}

// =========================================================
// Meld Validation
// =========================================================

export function isValidSet(cards, wildRank) {
  if (cards.length < 3) return false;
  const naturals = cards.filter((c) => !isWild(c, wildRank));
  if (naturals.length === 0) return true;
  const targetRank = naturals[0].rank;
  return naturals.every((c) => c.rank === targetRank);
}

export function isValidRun(cards, wildRank) {
  const N = cards.length;
  if (N < 3 || N > 13) return false;

  const naturals = cards.filter((c) => !isWild(c, wildRank));
  if (naturals.length === 0) return true;

  const suit = naturals[0].suit;
  if (!naturals.every((c) => c.suit === suit)) return false;

  const hasAce = naturals.some((c) => c.rank === 'A');
  const aceTries = hasAce ? [false, true] : [false];

  for (const aceHigh of aceTries) {
    const positions = naturals.map((c) => rankToNum(c.rank, aceHigh));
    if (new Set(positions).size !== positions.length) continue;

    const minPos = Math.min(...positions);
    const maxPos = Math.max(...positions);
    const minStart = Math.max(1, maxPos - N + 1);
    const maxStart = Math.min(14 - N + 1, minPos);

    if (minStart <= maxStart) return true;
  }
  return false;
}

export function isValidMeld(cards, wildRank) {
  return isValidSet(cards, wildRank) || isValidRun(cards, wildRank);
}

export function meldType(cards, wildRank) {
  if (isValidSet(cards, wildRank)) return 'set';
  if (isValidRun(cards, wildRank)) return 'run';
  return null;
}

// =========================================================
// Going Out
// =========================================================

export function canGoOut(hand, wildRank) {
  if (hand.length < 4) return null;
  // Among the ways to go out, prefer the one that discards a NON-wild card: a wild sent to
  // the discard pile hands the next player a wild, which helps them (and hurts you long term).
  // So keep looking past a wild-discard option until a non-wild discard also goes out; only
  // fall back to discarding a wild if no non-wild discard works.
  let best = null;
  for (let i = 0; i < hand.length; i++) {
    const remaining = [...hand.slice(0, i), ...hand.slice(i + 1)];
    const melds = meldAll(remaining, wildRank);
    if (!melds) continue;
    if (!best || (isWild(best.discard, wildRank) && !isWild(hand[i], wildRank))) {
      best = { discard: hand[i], melds };
    }
    if (!isWild(best.discard, wildRank)) break; // a non-wild discard is the best we can do
  }
  return best;
}

function meldAll(cards, wildRank, memo) {
  if (!memo) memo = new Map();
  if (cards.length === 0) return [];
  if (cards.length < 3) return null;

  const key = cards.map((c) => c.id).sort((a, b) => a - b).join(',');
  if (memo.has(key)) return memo.get(key);

  const anchor = cards[0];
  const possibleMelds = meldsContaining(anchor, cards, wildRank);

  for (const meld of possibleMelds) {
    const meldIds = new Set(meld.map((c) => c.id));
    const rest = cards.filter((c) => !meldIds.has(c.id));
    const tail = meldAll(rest, wildRank, memo);
    if (tail !== null) {
      const result = [meld, ...tail];
      memo.set(key, result);
      return result;
    }
  }
  memo.set(key, null);
  return null;
}

function meldsContaining(anchor, cards, wildRank) {
  const others = cards.filter((c) => c.id !== anchor.id);
  const wilds = others.filter((c) => isWild(c, wildRank));
  const naturalOthers = others.filter((c) => !isWild(c, wildRank));

  let setPool, runPool;
  if (isWild(anchor, wildRank)) {
    setPool = others;
    runPool = others;
  } else {
    const sameRankNats = naturalOthers.filter((c) => c.rank === anchor.rank);
    const sameSuitNats = naturalOthers.filter((c) => c.suit === anchor.suit);
    setPool = [...sameRankNats, ...wilds];
    runPool = [...sameSuitNats, ...wilds];
  }

  const melds = [];
  const seen = new Set();

  enumerateSubsets(setPool, (subset) => {
    if (subset.length < 2) return;
    const meld = [anchor, ...subset];
    if (isValidSet(meld, wildRank)) {
      const k = meld.map((c) => c.id).sort((a, b) => a - b).join(',');
      if (!seen.has(k)) { seen.add(k); melds.push(meld); }
    }
  });

  enumerateSubsets(runPool, (subset) => {
    if (subset.length < 2) return;
    const meld = [anchor, ...subset];
    if (isValidRun(meld, wildRank)) {
      const k = meld.map((c) => c.id).sort((a, b) => a - b).join(',');
      if (!seen.has(k)) { seen.add(k); melds.push(meld); }
    }
  });

  melds.sort((a, b) => b.length - a.length);
  return melds;
}

function enumerateSubsets(arr, callback) {
  const n = arr.length;
  for (let mask = 0; mask < (1 << n); mask++) {
    const subset = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) subset.push(arr[i]);
    callback(subset);
  }
}

// =========================================================
// Scoring
// =========================================================

export function scoreHand(hand, multiplier) {
  if (multiplier == null) multiplier = 1;
  return hand.reduce((sum, c) => sum + POINTS[c.rank], 0) * multiplier;
}

export function scoreCard(card) {
  return POINTS[card.rank];
}

// =========================================================
// Deck
// =========================================================

export function buildDeck() {
  const deck = [];
  let id = 0;
  for (let d = 0; d < 2; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        deck.push({ id: id++, rank, suit });
      }
    }
  }
  for (let j = 0; j < 8; j++) {
    deck.push({ id: id++, rank: 'JOKER', suit: null });
  }
  return deck;
}

export function shuffle(deck) {
  const a = [...deck];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// =========================================================
// Display helpers
// =========================================================

export function cardLabel(card) {
  if (card.rank === 'JOKER') return 'JOKER';
  return card.rank + SUIT_GLYPHS[card.suit];
}

// Greedy disjoint melds a player could lay down, always leaving at least one
// card behind to discard. Prefers larger melds first. Used by the AI on its
// post-slide turn to shed deadwood (the human does this by hand-selecting).
export function findMelds(hand, wildRank) {
  let remaining = [...hand];
  const melds = [];
  let found = true;
  while (found) {
    found = false;
    for (let i = 0; i < remaining.length; i++) {
      const candidates = meldsContaining(remaining[i], remaining, wildRank); // sorted longest-first
      let chosen = null;
      for (const m of candidates) {
        if (m.length >= 3 && remaining.length - m.length >= 1) { chosen = m; break; }
      }
      if (chosen) {
        const ids = new Set(chosen.map((c) => c.id));
        remaining = remaining.filter((c) => !ids.has(c.id));
        melds.push(chosen);
        found = true;
        break;
      }
    }
  }
  return melds;
}

// Decompose a chosen SET of cards into valid melds (each 3+), using every card.
// Returns an array of melds, or null if the cards can't be fully partitioned. Lets
// the player lay several melds in one action (select 3 nines + 3 fives → two melds).
export function decompose(cards, wildRank) {
  return meldAll(cards, wildRank);
}

export default {
  SUITS, RANKS, POINTS, ROUNDS, SUIT_GLYPHS,
  isWild, rankToNum, isValidSet, isValidRun, isValidMeld, meldType,
  canGoOut, scoreHand, scoreCard, buildDeck, shuffle, cardLabel, findMelds, decompose,
};