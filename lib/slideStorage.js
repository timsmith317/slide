// File: lib/slideStorage.js
//
// Persistence for the live game. Isolated here so the storage backend is a
// one-line swap. Requires @react-native-async-storage/async-storage:
//   npx expo install @react-native-async-storage/async-storage
// (native module -> one dev-client rebuild, then JS-only reloads as usual).
//
// All calls are best-effort: a storage failure never throws into the game.

import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'slide:save:v1'; // bump alongside slideGame STATE_VERSION migrations
const HISTORY_KEY = 'slide:history:v1';
const HISTORY_MAX = 10;

export async function loadGame() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export async function saveGame(state) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    // ignore — a dropped save just means resume falls back to the last good one
  }
}

export async function clearGame() {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch (e) {}
}

// ---- Completed-game history (most-recent first, capped at HISTORY_MAX) ----

export async function loadHistory() {
  try {
    const raw = await AsyncStorage.getItem(HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

export async function appendHistory(entry) {
  try {
    const list = await loadHistory();
    const next = [entry, ...list].slice(0, HISTORY_MAX);
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    return next;
  } catch (e) {
    return null;
  }
}

export async function clearHistory() {
  try {
    await AsyncStorage.removeItem(HISTORY_KEY);
  } catch (e) {}
}

// ---- User settings (player names, randomize order, …) ----
// A small JSON blob, separate from the live game so it survives New Game / resets.

const SETTINGS_KEY = 'slide:settings:v1';

export async function loadSettings() {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    const obj = raw ? JSON.parse(raw) : null;
    return obj && typeof obj === 'object' ? obj : null;
  } catch (e) {
    return null;
  }
}

export async function saveSettings(settings) {
  try {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {
    // ignore — settings just fall back to defaults next launch
  }
}