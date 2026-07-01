// File: theme/theme.js
//
// SLIDE — theme tokens + settings provider.
// Theme mode is System / Light / Dark; "System" follows the device appearance.
// Also holds the selected card-back id (a setting), so one provider covers both.

import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { DEFAULT_BACK } from '../lib/cardBacks';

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

const ThemeContext = createContext({
  theme: THEMES.ivory,
  mode: 'system',
  setMode: () => {},
  scheme: 'ivory',
  cardBack: DEFAULT_BACK,
  setCardBack: () => {},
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

  const scheme = resolveScheme(mode, systemScheme);
  const theme = THEMES[scheme];

  const value = useMemo(
    () => ({ theme, mode, setMode, scheme, cardBack, setCardBack }),
    [theme, mode, scheme, cardBack]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
