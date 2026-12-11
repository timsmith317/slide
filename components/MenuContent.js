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
import { View, Text, StyleSheet, Pressable, ScrollView, Alert, TextInput, Switch } from 'react-native';
import { THEME_MODES, DEFAULT_PLAYER_NAMES, alpha } from '../theme/theme';
import { BACK_ORDER, CARD_BACKS } from '../lib/cardBacks';
import CardBack from './CardBack';

const MODE_LABELS = { system: 'System', light: 'Light', dark: 'Dark' };
const BACK_COLS = 4; // card backs shown this many across (smaller previews)
const PLAYER_TAG_W = 96; // room for the player label so it never wraps

export default function MenuContent({
  view, setView, theme, mode, setMode, cardBack, setCardBack,
  playerNames, setPlayerNames, randomizeOrder, setRandomizeOrder,
  onNewGame, onReplayIntro, onClose, availW,
}) {
  const gridGap = 10;
  // Floor so 4 cells + 3 gaps never exceed availW by a sub-pixel and wrap early.
  const backW = Math.floor((availW - gridGap * (BACK_COLS - 1)) / BACK_COLS);
  const names = playerNames && playerNames.length === 4 ? playerNames : DEFAULT_PLAYER_NAMES;
  // Name field: comfortably sized, not the full modal width, so the row stays balanced.
  const nameInputW = Math.min(196, Math.max(140, availW - PLAYER_TAG_W));
  const setName = (i, t) => setPlayerNames && setPlayerNames(names.map((n, idx) => (idx === i ? t : n)));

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
    <ScrollView contentContainerStyle={styles.settingsBody} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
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
      <Text style={[styles.sectionLabel, { color: theme.inkSoft, marginTop: 22 }]}>Card Back</Text>
      <View style={[styles.grid, { gap: gridGap }]}>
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
              <CardBack id={id} width={backW - 14} shadow={false} />
              <Text numberOfLines={1} style={[styles.backName, { color: selected ? theme.accent : theme.inkSoft }]}>{CARD_BACKS[id].name}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Players */}
      <Text style={[styles.sectionLabel, { color: theme.inkSoft, marginTop: 22 }]}>Players</Text>
      {names.map((nm, i) => (
        <View key={i} style={styles.playerRow}>
          <Text numberOfLines={1} style={[styles.playerTag, { width: PLAYER_TAG_W, color: theme.inkSoft }]}>{i === 0 ? 'You' : `Player ${i}`}</Text>
          <TextInput
            value={nm}
            onChangeText={(t) => setName(i, t)}
            placeholder={DEFAULT_PLAYER_NAMES[i]}
            placeholderTextColor={theme.inkSoft}
            maxLength={16}
            selectTextOnFocus
            style={[styles.nameInput, { width: nameInputW, color: theme.ink, borderColor: theme.line, backgroundColor: theme.card }]}
          />
        </View>
      ))}
      <View style={[styles.toggleRow, { borderColor: theme.line }]}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          <Text style={[styles.toggleLabel, { color: theme.ink }]}>Randomize player order</Text>
          <Text style={[styles.toggleSub, { color: theme.inkSoft }]}>Shuffle the seats each new game.</Text>
        </View>
        <Switch
          value={!!randomizeOrder}
          onValueChange={(v) => setRandomizeOrder && setRandomizeOrder(v)}
          trackColor={{ true: theme.accent, false: theme.line }}
        />
      </View>
      <Text style={[styles.hint, { color: theme.inkSoft }]}>Player order changes take effect on your next new game.</Text>

      {/* About */}
      <Text style={[styles.sectionLabel, { color: theme.inkSoft, marginTop: 22 }]}>About</Text>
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

  settingsBody: { paddingVertical: 8, paddingBottom: 28 },
  sectionLabel: {
    fontFamily: 'Outfit_600SemiBold', fontSize: 11, letterSpacing: 1.5,
    textTransform: 'uppercase', marginBottom: 9,
  },

  // Appearance — slightly smaller than before
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 11, padding: 3 },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segmentText: { fontFamily: 'Outfit_600SemiBold', fontSize: 13 },

  // Card back — smaller, 4 across
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  backCell: { alignItems: 'center', paddingVertical: 7, borderRadius: 11, borderWidth: 2, gap: 5 },
  backName: { fontFamily: 'Outfit_500Medium', fontSize: 10 },

  // Players
  playerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  playerTag: { fontFamily: 'Outfit_600SemiBold', fontSize: 13 },
  nameInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontFamily: 'Outfit_500Medium', fontSize: 15 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, marginTop: 4, borderTopWidth: 1 },
  toggleLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 15 },
  toggleSub: { fontFamily: 'Outfit_400Regular', fontSize: 12, marginTop: 2 },
  hint: { fontFamily: 'Outfit_400Regular', fontSize: 12, marginTop: 8, fontStyle: 'italic' },

  aboutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 14, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1,
  },
  aboutBtnText: { fontFamily: 'Outfit_500Medium', fontSize: 16 },
  aboutBtnChevron: { fontFamily: 'Outfit_500Medium', fontSize: 16 },
});
