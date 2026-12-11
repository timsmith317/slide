// File: lib/slideAI.js
//
// SLIDE — Baseline AI (ES module port)
// Provides aiTurn(state): picks a draw source, then either slides or discards.
// Pure logic; it mutates state through the slideGame action functions exactly
// as a human's actions would, so a turn is atomic and persistence-safe.
//
// Strategy v0 (intentionally simple, tuned for a relaxed pace):
//   1. If any draw source lets us go out, take it.
//   2. Otherwise prefer a discard-pile top that pairs with what we hold;
//      fall back to stock when nothing visible is useful enough.
//   3. If the post-draw hand can go out, slide.
//   4. Otherwise discard the most isolated / highest-value card. Never a wild.

import * as R from './slideRules.js';
import * as G from './slideGame.js';

export function aiTurn(state) {
  if (state.phase !== 'playing') return;
  const player = state.players[state.currentPlayer];
  if (player.hasSlid) return;
  const wild = G.getRoundInfo(state).wild;

  // -------- DRAW PHASE --------
  const drawChoice = chooseDrawSource(state, wild);
  if (drawChoice.kind === 'stock') {
    G.drawFromStock(state);
  } else {
    G.drawFromDiscard(state, drawChoice.from);
  }

  // -------- SLIDE OR DISCARD --------
  const slideOption = G.trySlide(state);
  if (slideOption) {
    G.commitSlide(state, slideOption);
    return;
  }
  // Once someone has slid, shed deadwood by laying down any complete melds
  // (keeping one card to discard), then discard the worst leftover. Guarded so a
  // missing finder degrades to "just discard" rather than throwing — an uncaught
  // throw here happens inside the AI's setTimeout and silently freezes the turn.
  if (state.firstSliderIndex !== null && typeof R.findMelds === 'function') {
    const melds = R.findMelds(player.hand, wild);
    for (let i = 0; i < melds.length; i++) {
      G.layDownMeld(state, melds[i].map(function (c) { return c.id; }));
    }
  }
  const cardToDiscard = chooseDiscard(state, wild);
  G.discardCard(state, cardToDiscard.id);
}

// ============================================================
// Helpers
// ============================================================

function chooseDrawSource(state, wild) {
  const player = state.players[state.currentPlayer];
  const hand = player.hand;

  // 1) Prefer a draw that lets us slide
  for (let i = 0; i < state.players.length; i++) {
    const pile = state.players[i].discardPile;
    if (pile.length === 0) continue;
    const top = pile[pile.length - 1];
    if (R.canGoOut(hand.concat([top]), wild)) {
      return { kind: 'discard', from: i };
    }
  }

  // 2) Otherwise take the most useful visible discard top, if useful enough.
  let bestDiscardScore = -Infinity;
  let bestDiscardSource = null;
  for (let i = 0; i < state.players.length; i++) {
    const pile = state.players[i].discardPile;
    if (pile.length === 0) continue;
    const top = pile[pile.length - 1];
    const score = drawUsefulness(top, hand, wild);
    if (score > bestDiscardScore) {
      bestDiscardScore = score;
      bestDiscardSource = i;
    }
  }

  // Useful threshold: otherwise stock is safer (reveals no information).
  if (bestDiscardScore >= 2 && bestDiscardSource != null) {
    return { kind: 'discard', from: bestDiscardSource };
  }
  // If the stock is gone (post-slide final turns can run it dry), we MUST draw from
  // a discard pile — a stock draw would be a no-op and stall the turn. Take the most
  // useful pile, or any non-empty one.
  if (state.stock.length === 0) {
    if (bestDiscardSource != null) return { kind: 'discard', from: bestDiscardSource };
    for (let i = 0; i < state.players.length; i++) {
      if (state.players[i].discardPile.length > 0) return { kind: 'discard', from: i };
    }
  }
  return { kind: 'stock' };
}

// How useful would drawing this card be?
function drawUsefulness(card, hand, wild) {
  if (R.isWild(card, wild)) return 5; // wilds always useful

  let score = 0;
  const sameRank = hand.filter(function (c) { return c.rank === card.rank; }).length;
  if (sameRank >= 2) score += 4;       // completes a set
  else if (sameRank === 1) score += 2; // grows a set

  const sameSuit = hand.filter(function (c) { return c.suit === card.suit && !R.isWild(c, wild); });
  const cardNum = rankNum(card.rank);
  sameSuit.forEach(function (c) {
    const diff = Math.abs(rankNum(c.rank) - cardNum);
    if (diff === 1) score += 2;
    else if (diff === 2) score += 1;
  });
  return score;
}

function rankNum(r) {
  if (r === 'A') return 1; // simplified; ace-high handled in rules
  if (r === 'J') return 11;
  if (r === 'Q') return 12;
  if (r === 'K') return 13;
  return parseInt(r, 10);
}

// Pick the card to discard: shed the most isolated, highest-value card.
// Never discard a wild unless the entire hand is wilds.
function chooseDiscard(state, wild) {
  const player = state.players[state.currentPlayer];
  const hand = player.hand;

  const nonWild = hand.filter(function (c) { return !R.isWild(c, wild); });
  const candidates = nonWild.length > 0 ? nonWild : hand;

  let bestCard = candidates[0];
  let bestScore = -Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const remainingHand = hand.filter(function (x) { return x.id !== c.id; });
    const sameRank = remainingHand.filter(function (x) { return x.rank === c.rank; }).length;
    const sameSuitAdj = remainingHand.filter(function (x) {
      return x.suit === c.suit && !R.isWild(x, wild) && Math.abs(rankNum(x.rank) - rankNum(c.rank)) <= 2;
    }).length;
    const usefulness = sameRank * 3 + sameSuitAdj * 2;
    const pointValue = R.scoreCard(c);
    const shedScore = pointValue - usefulness * 2;
    if (shedScore > bestScore) {
      bestScore = shedScore;
      bestCard = c;
    }
  }
  return bestCard;
}

export default { aiTurn };