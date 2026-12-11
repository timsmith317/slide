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
  onNewGame, onReplayIntro, history, onResetStats, onClose, availW,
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
      { key: 'how', label: 'How to Play', live: true, action: () => setView('how') },
      { key: 'stats', label: 'Stats', live: Array.isArray(history), action: () => setView('stats') },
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

  if (view === 'how') {
    const H = ({ children }) => (
      <Text style={[styles.sectionLabel, { color: theme.inkSoft, marginTop: 18 }]}>{children}</Text>
    );
    const P = ({ children }) => (
      <Text style={[styles.howText, { color: theme.ink }]}>{children}</Text>
    );
    const LI = ({ children }) => (
      <Text style={[styles.howItem, { color: theme.ink }]}>•  {children}</Text>
    );
    return (
      <ScrollView contentContainerStyle={styles.settingsBody} showsVerticalScrollIndicator={false}>
        <Text style={[styles.sectionLabel, { color: theme.inkSoft }]}>The goal</Text>
        <P>SLIDE is a rummy game for you and three opponents, played over 12 rounds. The lowest total score wins — so each round you're trying to shed your cards, not hold them.</P>

        <H>Each round</H>
        <P>Every round deals more cards — three in round 1, up to fourteen in round 12 — and has its own wild rank that climbs with the round: 3s are wild in round 1, 4s in round 2, on up to Aces in round 12. Jokers are always wild.</P>

        <H>Your turn</H>
        <LI>Draw one card — the top of the stock, or the top card of any discard pile (including your own).</LI>
        <LI>Then discard a card to end your turn — or slide, if your whole hand is ready.</LI>

        <H>Melds</H>
        <P>Cards only stop counting against you once they're part of a meld. There are two kinds:</P>
        <LI>Set — three or more cards of the same rank, any suits.</LI>
        <LI>Run — three or more cards in sequence in one suit (Aces play high or low — but not both).</LI>
        <P>A wild card — the round's wild rank, or a joker — can stand in for any card in a set or run.</P>

        <H>Sliding out</H>
        <P>When every card in your hand forms melds, you slide: lay your whole hand down — one final discard is required. The first player to slide ends the round; everyone else gets one last turn, and on it you can lay down any complete melds you have to cut your losses.</P>

        <H>Scoring</H>
        <P>At the end of a round, the cards left in your hand count against you:</P>
        <LI>2–10 — face value</LI>
        <LI>J, Q, K — 10 each</LI>
        <LI>Ace — 15</LI>
        <LI>Joker — 20</LI>
        <P>Rounds 10 and 11 count double, and round 12 counts triple, so the late rounds carry the most weight. After all 12 rounds, the lowest total wins.</P>

        <H>Play at home with friends</H>
        <P>Slide uses a special deck, but it's easy to build. A Slide deck is a double deck — two full 52-card decks shuffled together — plus eight jokers, for 112 cards in all.</P>
        <P>A standard deck comes with only two jokers, so you'll want four decks: shuffle two of them together for the main deck, then add the jokers from the other two. That brings you to eight jokers — four from the main pair, four from the extras — and you can set the leftover cards aside.</P>
        <P>Pick decks with matching backs so no card gives itself away, and keep the finished deck together for your next Slide night. Everything above plays exactly the same.</P>
      </ScrollView>
    );
  }

  if (view === 'stats') {
    const games = Array.isArray(history) ? history : [];
    const played = games.length;
    const humanNow = ((playerNames && playerNames[0]) || DEFAULT_PLAYER_NAMES[0]).trim() || DEFAULT_PLAYER_NAMES[0];
    // A win for the human = the game's winner matches who the human was that game
    // (older saves without humanName fall back to the current human name).
    const youWins = games.filter((g) => (g.humanName ? g.winner === g.humanName : g.winner === humanNow)).length;
    const losses = played - youWins;
    const wins = {};
    games.forEach((g) => { if (g.winner) wins[g.winner] = (wins[g.winner] || 0) + 1; });
    const tally = Object.keys(wins).map((n) => ({ name: n, wins: wins[n] })).sort((a, b) => b.wins - a.wins);
    const fmtDate = (ts) => { try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (e) { return ''; } };
    const confirmReset = () => Alert.alert('Reset stats?', 'This clears your game history and win record. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: () => onResetStats && onResetStats() },
    ]);
    return (
      <ScrollView contentContainerStyle={styles.settingsBody} showsVerticalScrollIndicator={false}>
        <View style={[styles.recordCard, { borderColor: theme.line, backgroundColor: theme.card }]}>
          <Text style={[styles.recordLabel, { color: theme.inkSoft }]}>YOUR RECORD</Text>
          <Text style={[styles.recordValue, { color: theme.ink }]}>
            {youWins}<Text style={{ color: theme.inkSoft }}> / </Text>{losses}
          </Text>
          <Text style={[styles.recordSub, { color: theme.inkSoft }]}>
            {youWins} {youWins === 1 ? 'win' : 'wins'} · {losses} {losses === 1 ? 'loss' : 'losses'} · {played} played
          </Text>
        </View>

        {tally.length ? (
          <View style={styles.statsTally}>
            {tally.map((t, i) => (
              <Text key={i} numberOfLines={1} style={[styles.statChip, { color: theme.ink, borderColor: theme.line }]}>
                {t.name} · {t.wins}{t.wins === 1 ? ' win' : ' wins'}
              </Text>
            ))}
          </View>
        ) : null}

        <Text style={[styles.sectionLabel, { color: theme.inkSoft, marginTop: 20 }]}>Recent games</Text>
        {played === 0 ? (
          <Text style={[styles.statsEmpty, { color: theme.inkSoft }]}>No finished games yet.</Text>
        ) : games.map((g, gi) => (
          <View key={gi} style={[styles.historyGame, { borderColor: theme.line }]}>
            <View style={styles.historyHead}>
              <Text style={[styles.historyDate, { color: theme.inkSoft }]}>{fmtDate(g.date)}</Text>
              <Text numberOfLines={1} style={[styles.historyWinner, { color: theme.ink }]}>★ {g.winner}</Text>
            </View>
            <View style={styles.historyScores}>
              {(g.players || []).map((p, pi) => (
                <Text key={pi} style={[styles.historyScore, { color: pi === 0 ? theme.ink : theme.inkSoft }]}>
                  {p.name} {p.total}
                </Text>
              ))}
            </View>
          </View>
        ))}

        <Pressable
          onPress={confirmReset}
          disabled={played === 0}
          style={[styles.resetBtn, { borderColor: theme.cardRed, opacity: played === 0 ? 0.4 : 1 }]}
        >
          <Text style={[styles.resetBtnText, { color: theme.cardRed }]}>Reset stats</Text>
        </Pressable>
      </ScrollView>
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

  // How to Play
  howText: { fontFamily: 'Outfit_400Regular', fontSize: 14, lineHeight: 21, marginTop: 7 },
  howItem: { fontFamily: 'Outfit_400Regular', fontSize: 14, lineHeight: 21, marginTop: 5, paddingLeft: 2 },

  // Stats
  recordCard: { borderWidth: 1, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  recordLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 11, letterSpacing: 1.5 },
  recordValue: { fontFamily: 'Outfit_700Bold', fontSize: 40, marginTop: 2 },
  recordSub: { fontFamily: 'Outfit_500Medium', fontSize: 12, marginTop: 2 },
  statsTally: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  statChip: { fontFamily: 'Outfit_600SemiBold', fontSize: 12, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  statsEmpty: { fontFamily: 'Outfit_500Medium', fontSize: 14, textAlign: 'center', paddingVertical: 18 },
  historyGame: { borderTopWidth: 1, paddingVertical: 10 },
  historyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  historyDate: { fontFamily: 'Outfit_400Regular', fontSize: 12 },
  historyWinner: { fontFamily: 'Outfit_700Bold', fontSize: 14, maxWidth: 180 },
  historyScores: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  historyScore: { fontFamily: 'Outfit_600SemiBold', fontSize: 13 },
  resetBtn: { marginTop: 22, borderWidth: 1, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  resetBtnText: { fontFamily: 'Outfit_700Bold', fontSize: 15 },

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
