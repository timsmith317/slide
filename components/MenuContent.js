// File: components/MenuContent.js → ~/Projects/slide/components/MenuContent.js
//
// SLIDE — the menu / settings BODY, shared by the portrait bottom-sheet
// (MenuOverlay) and the landscape in-tree panel (TableScreen). The CONTAINER
// owns the close / back / confirm controls (a header sheet in portrait, the
// vertical control strip in landscape); this file is purely the scrollable
// content so the two presentations never drift apart.
//
// `availW` is the width available for the card-back grid (full sheet width in
// portrait, the narrower panel width in landscape).

import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Alert } from 'react-native';
import { THEME_MODES, alpha } from '../theme/theme';
import { BACK_ORDER, CARD_BACKS } from '../lib/cardBacks';
import CardBack from './CardBack';

const MODE_LABELS = { system: 'System', light: 'Light', dark: 'Dark' };

export default function MenuContent({
  view, setView, theme, mode, setMode, cardBack, setCardBack,
  onNewGame, onReplayIntro, onClose, availW,
}) {
  const backCols = 3;
  const gridGap = 12;
  const backW = (availW - gridGap * (backCols - 1)) / backCols;

  if (view === 'menu') {
    const rows = [
      {
        key: 'new', label: 'New Game', live: true,
        action: () => Alert.alert('Start a new game?', 'This ends your current game.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'New Game', style: 'destructive', onPress: () => { onClose && onClose(); onNewGame && onNewGame(); } },
        ]),
      },
      { key: 'settings', label: 'Settings', live: true, action: () => setView('settings') },
      { key: 'how', label: 'How to Play', live: false, action: null },
      { key: 'stats', label: 'Stats', live: false, action: null },
    ];
    return (
      <View style={styles.menuList}>
        {rows.map((row) => (
          <Pressable key={row.key} disabled={!row.live} onPress={row.action} style={[styles.menuRow, { borderColor: theme.line }]}>
            <Text style={[styles.menuLabel, { color: row.live ? theme.ink : theme.inkSoft }]}>{row.label}</Text>
            <Text style={[styles.menuChevron, { color: theme.inkSoft }]}>{row.live ? '›' : 'Soon'}</Text>
          </Pressable>
        ))}
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.settingsBody} showsVerticalScrollIndicator={false}>
      {/* Appearance */}
      <Text style={[styles.sectionLabel, { color: theme.inkSoft }]}>Appearance</Text>
      <View style={[styles.segment, { borderColor: theme.line, backgroundColor: theme.card }]}>
        {THEME_MODES.map((m) => {
          const active = mode === m;
          return (
            <Pressable key={m} onPress={() => setMode(m)} style={[styles.segmentBtn, active && { backgroundColor: theme.ink }]}>
              <Text style={[styles.segmentText, { color: active ? theme.paper : theme.inkSoft }]}>{MODE_LABELS[m]}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Card back */}
      <Text style={[styles.sectionLabel, { color: theme.inkSoft, marginTop: 26 }]}>Card Back</Text>
      <View style={styles.grid}>
        {BACK_ORDER.map((id) => {
          const selected = cardBack === id;
          return (
            <Pressable
              key={id}
              onPress={() => setCardBack(id)}
              style={[styles.backCell, {
                width: backW,
                borderColor: selected ? theme.accent : 'transparent',
                backgroundColor: selected ? alpha(theme.accent, 10) : 'transparent',
              }]}
            >
              <CardBack id={id} width={backW - 20} shadow={false} />
              <Text style={[styles.backName, { color: selected ? theme.accent : theme.inkSoft }]}>{CARD_BACKS[id].name}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* About */}
      <Text style={[styles.sectionLabel, { color: theme.inkSoft, marginTop: 26 }]}>About</Text>
      <Pressable
        onPress={() => { onClose && onClose(); if (onReplayIntro) setTimeout(onReplayIntro, 400); }}
        style={({ pressed }) => [styles.aboutBtn, { borderColor: theme.line, backgroundColor: pressed ? theme.card : 'transparent' }]}
      >
        <Text style={[styles.aboutBtnText, { color: theme.ink }]}>Replay intro animation</Text>
        <Text style={[styles.aboutBtnChevron, { color: theme.inkSoft }]}>›</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  menuList: { paddingVertical: 8 },
  menuRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 18, borderBottomWidth: 1,
  },
  menuLabel: { fontFamily: 'Outfit_500Medium', fontSize: 17 },
  menuChevron: { fontFamily: 'Outfit_500Medium', fontSize: 16 },

  settingsBody: { paddingVertical: 8, paddingBottom: 24 },
  sectionLabel: {
    fontFamily: 'Outfit_600SemiBold', fontSize: 11, letterSpacing: 1.5,
    textTransform: 'uppercase', marginBottom: 10,
  },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, padding: 3 },
  segmentBtn: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: 'center' },
  segmentText: { fontFamily: 'Outfit_600SemiBold', fontSize: 14 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  backCell: { alignItems: 'center', paddingVertical: 10, borderRadius: 14, borderWidth: 2, gap: 8 },
  backName: { fontFamily: 'Outfit_500Medium', fontSize: 11 },

  aboutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 14, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1,
  },
  aboutBtnText: { fontFamily: 'Outfit_500Medium', fontSize: 16 },
  aboutBtnChevron: { fontFamily: 'Outfit_500Medium', fontSize: 16 },
});
