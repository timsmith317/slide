// File: lib/useSlideGame.js
//
// React binding for the SLIDE engine. Holds the game state in a reducer, drives
// AI turns on a "thinking" timer, and persists after every action so the game
// survives a force-close / reboot (crash-proof resume).
//
// Design:
//   * The reducer clones state (JSON) before applying an engine action, so React
//     always gets a fresh reference and the stored state stays serializable.
//   * On mount we load the saved game; if it's mid-play we resume it, otherwise
//     we start a fresh one. If it's an AI's turn on resume, the AI effect re-arms
//     automatically — and because the AI's "thinking" delay happens before it
//     commits, a force-close during the delay never persists a half-done turn.

import { useReducer, useEffect, useRef, useState, useCallback, useMemo } from 'react';
import * as R from './slideRules';
import * as G from './slideGame';
import { aiTurn } from './slideAI';
import { loadGame, saveGame, clearGame, loadHistory, appendHistory, clearHistory } from './slideStorage';

const DEFAULT_NAMES = ['You', 'Sawyer', 'Parker', 'Emerson'];
const AI_MIN_MS = 1400;
const AI_MAX_MS = 2300;

function aiDelay() {
  return AI_MIN_MS + Math.floor(Math.random() * (AI_MAX_MS - AI_MIN_MS));
}

function clone(s) {
  return JSON.parse(JSON.stringify(s));
}

function reducer(state, action) {
  switch (action.type) {
    case 'HYDRATE':
      return action.state;
    case 'NEW_GAME': {
      const names = action.names || DEFAULT_NAMES || ['You', 'Sawyer', 'Parker', 'Emerson'];
      const s = G.createGame(names, action.options || { dealerMode: 'rotate' });
      G.startRound(s);
      return s;
    }
    case 'SET_NAMES': {
      // Live-rename seats from Settings without disturbing the game in progress.
      if (!state || !Array.isArray(state.players) || !Array.isArray(action.names)) return state;
      let changed = false;
      const players = state.players.map((p, i) => {
        const nm = action.names[i];
        if (typeof nm === 'string' && nm !== p.name) { changed = true; return { ...p, name: nm }; }
        return p;
      });
      return changed ? { ...state, players } : state;
    }
    case 'NEXT_ROUND': { const s = clone(state); G.startRound(s); return s; }
    case 'DRAW_STOCK': { const s = clone(state); G.drawFromStock(s); return s; }
    case 'DRAW_DISCARD': { const s = clone(state); G.drawFromDiscard(s, action.from); return s; }
    case 'DISCARD': { const s = clone(state); G.discardCard(s, action.cardId); return s; }
    case 'SLIDE': {
      const s = clone(state);
      const d = G.trySlide(s);
      if (d) G.commitSlide(s, d);
      return s;
    }
    case 'LAY_DOWN': { const s = clone(state); G.layDownMeld(s, action.cardIds); return s; }
    case 'PICK_UP': { const s = clone(state); G.pickUpMeld(s, action.meldIndex); return s; }
    case 'AI_STEP': { const s = clone(state); aiTurn(s); return s; }
    default:
      return state;
  }
}

export function useSlideGame(humanIndex = 0) {
  const [state, dispatch] = useReducer(reducer, null);
  const [loading, setLoading] = useState(true);
  const [aiThinking, setAiThinking] = useState({ active: false, name: '' });
  const loadedRef = useRef(false);
  const aiTimer = useRef(null);

  // Load saved game (or start fresh) on mount.
  useEffect(() => {
    let alive = true;
    (async () => {
      let saved = null;
      try { saved = await loadGame(); } catch (e) { saved = null; }
      if (!alive) return;
      // Only hydrate a save that has the shape the UI expects. A malformed or
      // older-shaped save (e.g. a player whose hand/discardPile is missing)
      // would crash on render — toss it and deal a fresh game instead.
      const okPlayer = (p) =>
        p && Array.isArray(p.hand) && Array.isArray(p.discardPile) && Array.isArray(p.roundScores);
      const looksValid =
        saved && Array.isArray(saved.stock) &&
        Array.isArray(saved.players) && saved.players.length > 0 &&
        saved.players.every(okPlayer);
      if (looksValid && saved.phase !== 'gameOver') {
        dispatch({ type: 'HYDRATE', state: saved });
      } else {
        if (saved && !looksValid) { try { await clearGame(); } catch (e) {} }
        dispatch({ type: 'NEW_GAME' });
      }
      loadedRef.current = true;
      setLoading(false);
    })();
    return () => { alive = false; };
  }, []);

  // Persist after every committed change (once the initial load is done).
  useEffect(() => {
    if (!loadedRef.current || !state) return;
    saveGame(state);
  }, [state]);

  // Completed-game history (last 10). Loaded once, and appended once each time a
  // game reaches its final standings.
  const [history, setHistory] = useState([]);
  const recordedRef = useRef(false);
  useEffect(() => { loadHistory().then(setHistory); }, []);
  useEffect(() => {
    if (!state) return;
    if (state.phase === 'gameOver') {
      if (!recordedRef.current) {
        recordedRef.current = true;
        const ranked = G.standings(state).map((s) => ({ name: s.name, total: s.total, slot: s.slot }));
        const human = state.players.find((p) => p.isHuman);
        const entry = {
          date: Date.now(),
          players: ranked,
          winner: ranked[0] ? ranked[0].name : null,
          // Seat slot of each player/winner, so Stats can show the seat's CURRENT
          // Settings name rather than whatever it was called when the game ended.
          winnerSlot: ranked[0] ? ranked[0].slot : null,
          humanName: human ? human.name : null,
        };
        appendHistory(entry).then((list) => { if (list) setHistory(list); });
      }
    } else {
      recordedRef.current = false;
    }
  }, [state ? state.phase : null]);

  // Drive AI turns: when it's a bot's turn, show "thinking" then act after a delay.
  useEffect(() => {
    if (aiTimer.current) { clearTimeout(aiTimer.current); aiTimer.current = null; }
    if (!state || state.phase !== 'playing') {
      setAiThinking({ active: false, name: '' });
      return;
    }
    const cur = state.players[state.currentPlayer];
    if (cur.isHuman) {
      setAiThinking({ active: false, name: '' });
      return;
    }
    setAiThinking({ active: true, name: cur.name });
    aiTimer.current = setTimeout(() => { dispatch({ type: 'AI_STEP' }); }, aiDelay());
    return () => { if (aiTimer.current) { clearTimeout(aiTimer.current); aiTimer.current = null; } };
  }, [state]);

  const isMyTurn = !!state && state.phase === 'playing' && state.currentPlayer === humanIndex;

  // Can the human go out right now? canGoOut is expensive, so the early return
  // keeps it from running except during the human's own discard phase.
  const canSlide = useMemo(() => {
    if (!isMyTurn || state.turnPhase !== 'awaitingDiscard') return false;
    return !!G.trySlide(state);
  }, [state, isMyTurn]);

  const drawStock = useCallback(() => {
    if (isMyTurn && state.turnPhase === 'awaitingDraw') dispatch({ type: 'DRAW_STOCK' });
  }, [isMyTurn, state]);

  const drawDiscard = useCallback((from) => {
    if (isMyTurn && state.turnPhase === 'awaitingDraw') dispatch({ type: 'DRAW_DISCARD', from });
  }, [isMyTurn, state]);

  const discard = useCallback((cardId) => {
    if (isMyTurn && state.turnPhase === 'awaitingDiscard') dispatch({ type: 'DISCARD', cardId });
  }, [isMyTurn, state]);

  const slide = useCallback(() => {
    if (canSlide) dispatch({ type: 'SLIDE' });
  }, [canSlide]);

  // Laying down melds is only allowed once someone has slid, on the human's
  // discard phase (their final turn). Used to reduce deadwood at round end.
  const canLayDown = isMyTurn
    && state.turnPhase === 'awaitingDiscard'
    && state.firstSliderIndex !== null;

  // Once someone has slid, does the human actually hold a meld they could lay
  // down (3+, leaving a card to discard)? findMelds finds one iff any exists, so
  // the UI can prompt a lay-down only when it's possible — and otherwise just
  // tell the player to discard, rather than asking for cards they don't have.
  const hasLayableMeld = useMemo(() => {
    if (!canLayDown || !state) return false;
    // If the meld-finder isn't available for any reason, don't crash — fall back
    // to showing the lay-down UI and let the player try.
    if (typeof R.findMelds !== 'function') return true;
    const wild = G.getRoundInfo(state).wild;
    return R.findMelds(state.players[humanIndex].hand, wild).length > 0;
  }, [canLayDown, state, humanIndex]);

  // Can this selection of card ids be laid down right now — as one meld OR several
  // at once (e.g. three 9s + three 5s)? decompose() returns a partition into valid
  // melds, or null if the whole selection can't be split into complete melds.
  const checkMeld = useCallback((cardIds) => {
    if (!state || !cardIds || cardIds.length < 3) return false;
    const idset = {};
    cardIds.forEach((id) => { idset[id] = true; });
    const cards = state.players[humanIndex].hand.filter((c) => idset[c.id]);
    if (cards.length !== cardIds.length) return false;
    const parts = R.decompose(cards, G.getRoundInfo(state).wild);
    return Array.isArray(parts) && parts.length > 0;
  }, [state, humanIndex]);

  const layMeld = useCallback((cardIds) => {
    if (canLayDown && checkMeld(cardIds)) dispatch({ type: 'LAY_DOWN', cardIds });
  }, [canLayDown, checkMeld]);

  // Take a laid-down meld back into the hand (before discarding) to rework it.
  const pickUp = useCallback((meldIndex) => {
    if (canLayDown) dispatch({ type: 'PICK_UP', meldIndex });
  }, [canLayDown]);

  const nextRound = useCallback(() => {
    if (state && state.phase === 'scoring') dispatch({ type: 'NEXT_ROUND' });
  }, [state]);

  // cfg: { names?: string[4], options? }. names[0] is the human; 1-3 the AI already
  // in the desired seat order. Omitted → DEFAULT_NAMES (handled in the reducer).
  const newGame = useCallback((cfg) => {
    dispatch({ type: 'NEW_GAME', names: cfg?.names, options: cfg?.options });
  }, []);

  // Rename the seated players in place (from a live Settings edit).
  const setNames = useCallback((names) => {
    dispatch({ type: 'SET_NAMES', names });
  }, []);

  // Wipe the completed-game history (Stats → Reset).
  const resetStats = useCallback(async () => {
    await clearHistory();
    setHistory([]);
  }, []);

  const endGame = useCallback(async (cfg) => {
    await clearGame();
    dispatch({ type: 'NEW_GAME', names: cfg?.names, options: cfg?.options });
  }, []);

  return {
    state, loading, aiThinking, isMyTurn, canSlide, canLayDown, hasLayableMeld, history,
    drawStock, drawDiscard, discard, slide, layMeld, pickUp, checkMeld, nextRound, newGame, endGame, setNames, resetStats,
  };
}