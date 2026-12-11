// File: theme/theme.js
//
// SLIDE — theme tokens + settings provider.
// Theme mode is System / Light / Dark; "System" follows the device appearance.
// Also holds the selected card-back id, the editable player names, and the
// randomize-player-order flag — one provider covers every user setting.
//
// Player names + randomize order are PERSISTED (AsyncStorage) so they survive
// reloads and app launches. Mode / card-back remain session values for now
// (unchanged behavior).

import React, { createContext, useContext, useMemo, useState, useEffect, useRef } from 'react';
import { useColorScheme } from 'react-native';
import { DEFAULT_BACK } from '../lib/cardBacks';
import { loadSettings, saveSettings } from '../lib/slideStorage';

// Combine a 6-digit hex color with an opacity percentage (0-100).
// e.g. alpha('#b03a2e', 80) -> '#b03a2eCC'. Keeps colors as plain hex and
// opacity as a readable percentage everywhere in the app.
export function alpha(hex, percent) {
  const a = Math.max(0, Math.min(255, Math.round((percent / 100) * 255)));
  return hex + a.toString(16).padStart(2, '0').toUpperCase();
}

export const THEMES = {
  ivory: {
    name: 'ivory',
    ink: '#1f2933', inkSoft: '#5b6068',
    paper: '#f4f1ea', paper2: '#ece7dc',
    card: '#fffdf8', line: '#dcd6c8',
    accent: '#b03a2e', gold: '#9a7b3f', ok: '#2d7a4f',
    cardBlk: '#1f2933', cardRed: '#b03a2e',
    jokerInk: '#1f2933', jokerInkSoft: '#3a4756',
    overlay: alpha('#14181E', 45),
    shadow: alpha('#1F2933', 16),
  },
  slate: {
    name: 'slate',
    ink: '#ede9e0', inkSoft: '#9aa1ad',
    paper: '#1b1f26', paper2: '#13161c',
    card: '#262b34', line: '#363c47',
    accent: '#b03a2e', gold: '#9a7b3f', ok: '#2d7a4f',
    cardBlk: '#ede9e0', cardRed: '#e3624f',
    jokerInk: '#ede9e0', jokerInkSoft: '#a8aebb',
    overlay: alpha('#000000', 55),
    shadow: alpha('#000000', 50),
  },
};

// 'system' | 'light' | 'dark'
export const THEME_MODES = ['system', 'light', 'dark'];

// Player 0 is always the human ("You"); 1-3 are the AI opponents. These are the
// defaults the name fields seed from, and the fallback when a field is cleared.
export const DEFAULT_PLAYER_NAMES = ['You', 'Sawyer', 'Parker', 'Emerson'];

const ThemeContext = createContext({
  theme: THEMES.ivory,
  mode: 'system',
  setMode: () => {},
  scheme: 'ivory',
  cardBack: DEFAULT_BACK,
  setCardBack: () => {},
  playerNames: DEFAULT_PLAYER_NAMES,
  setPlayerNames: () => {},
  randomizeOrder: false,
  setRandomizeOrder: () => {},
});

function resolveScheme(mode, systemScheme) {
  if (mode === 'light') return 'ivory';
  if (mode === 'dark') return 'slate';
  // system
  return systemScheme === 'dark' ? 'slate' : 'ivory';
}

export function ThemeProvider({ children, initialMode = 'system', initialBack = DEFAULT_BACK }) {
  const systemScheme = useColorScheme(); // 'light' | 'dark' | null
  const [mode, setMode] = useState(initialMode);
  const [cardBack, setCardBack] = useState(initialBack);
  const [playerNames, setPlayerNames] = useState(DEFAULT_PLAYER_NAMES);
  const [randomizeOrder, setRandomizeOrder] = useState(false);

  // Load persisted settings once, then save on every change (the `loaded` guard
  // keeps the first save from clobbering storage with defaults before load runs).
  const loaded = useRef(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      const s = await loadSettings();
      if (alive && s) {
        if (Array.isArray(s.playerNames) && s.playerNames.length === 4) setPlayerNames(s.playerNames);
        if (typeof s.randomizeOrder === 'boolean') setRandomizeOrder(s.randomizeOrder);
      }
      loaded.current = true;
    })();
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    saveSettings({ playerNames, randomizeOrder });
  }, [playerNames, randomizeOrder]);

  const scheme = resolveScheme(mode, systemScheme);
  const theme = THEMES[scheme];

  const value = useMemo(
    () => ({ theme, mode, setMode, scheme, cardBack, setCardBack, playerNames, setPlayerNames, randomizeOrder, setRandomizeOrder }),
    [theme, mode, scheme, cardBack, playerNames, randomizeOrder]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
