// File: components/StatsBody.js → ~/Projects/slide/components/StatsBody.js
//
// SLIDE — the Stats CONTENT (record, per-player win tally, recent games, and
// reset), shared by the in-tree menu panel (MenuContent → Stats) and the
// grey-backdrop Stats modal reached from the SCORE overlay, so the two never
// drift. Pass `style` to bound the scroll (flex:1 in the panel, flexShrink in a
// modal card). On tablet, `tablet`/`uik` bump the body text to a readable size.

import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Alert } from 'react-native';
import { DEFAULT_PLAYER_NAMES } from '../theme/theme';

export default function StatsBody({ theme, history, playerNames, onResetStats, style, tablet, uik = 1 }) {
  const R = (v) => Math.round(v * uik);
  // One readable size for the Stats body text on tablet (R(22)=16 on the mini), matching
  // the rest of the modal; the big record number keeps its own display size. Phone keeps
  // the base stylesheet sizes.
  const tBody = tablet ? { fontSize: R(22) } : null;
  const games = Array.isArray(history) ? history : [];
  const played = games.length;

  // Stats follow the seat, not the name used at game time: show each seat's
  // CURRENT Settings name. New games store a slot per player; older games fall
  // back to matching the stored name against the defaults to recover its seat.
  const nameForSlot = (slot) =>
    ((playerNames && playerNames[slot] != null ? String(playerNames[slot]) : '').trim()) ||
    DEFAULT_PLAYER_NAMES[slot] || '';
  const slotOf = (storedSlot, name) => {
    if (storedSlot != null) return storedSlot;
    const i = DEFAULT_PLAYER_NAMES.indexOf(name);
    return i >= 0 ? i : null;
  };
  const displayName = (storedSlot, name) => {
    const slot = slotOf(storedSlot, name);
    return slot != null && slot < DEFAULT_PLAYER_NAMES.length ? nameForSlot(slot) : name;
  };
  const isHumanWin = (g) => {
    const slot = slotOf(g.winnerSlot, g.winner);
    if (slot != null) return slot === 0;
    return g.humanName != null && g.winner === g.humanName;
  };

  const youWins = games.filter(isHumanWin).length;
  const losses = played - youWins;
  const wins = {};
  games.forEach((g) => {
    const nm = displayName(g.winnerSlot, g.winner);
    if (nm) wins[nm] = (wins[nm] || 0) + 1;
  });
  const tally = Object.keys(wins).map((n) => ({ name: n, wins: wins[n] })).sort((a, b) => b.wins - a.wins);
  const fmtDate = (ts) => { try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (e) { return ''; } };
  const confirmReset = () => Alert.alert('Reset stats?', 'This clears your game history and win record. This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Reset', style: 'destructive', onPress: () => onResetStats && onResetStats() },
  ]);

  return (
    <ScrollView style={[{ flexShrink: 1 }, style]} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
      <View style={[styles.recordCard, { borderColor: theme.line, backgroundColor: theme.card }]}>
        <Text style={[styles.recordLabel, tBody, { color: theme.inkSoft }]}>YOUR RECORD</Text>
        <Text style={[styles.recordValue, tablet && { fontSize: R(56) }, { color: theme.ink }]}>
          {youWins}<Text style={{ color: theme.inkSoft }}> / </Text>{losses}
        </Text>
        <Text style={[styles.recordSub, tBody, { color: theme.inkSoft }]}>
          {youWins} {youWins === 1 ? 'win' : 'wins'} · {losses} {losses === 1 ? 'loss' : 'losses'} · {played} played
        </Text>
      </View>

      {tally.length ? (
        <View style={styles.statsTally}>
          {tally.map((t, i) => (
            <Text key={i} numberOfLines={1} style={[styles.statChip, tBody, { color: theme.ink, borderColor: theme.line }]}>
              {t.name} · {t.wins}{t.wins === 1 ? ' win' : ' wins'}
            </Text>
          ))}
        </View>
      ) : null}

      <Text style={[styles.sectionLabel, tBody, { color: theme.inkSoft, marginTop: 20 }]}>Recent games</Text>
      {played === 0 ? (
        <Text style={[styles.statsEmpty, tBody, { color: theme.inkSoft }]}>No finished games yet.</Text>
      ) : games.map((g, gi) => (
        <View key={gi} style={[styles.historyGame, { borderColor: theme.line }]}>
          <View style={styles.historyHead}>
            <Text style={[styles.historyDate, tBody, { color: theme.inkSoft }]}>{fmtDate(g.date)}</Text>
            <Text numberOfLines={1} style={[styles.historyWinner, tBody, { color: theme.ink }]}>★ {displayName(g.winnerSlot, g.winner)}</Text>
          </View>
          <View style={styles.historyScores}>
            {(g.players || []).map((p, pi) => (
              <Text key={pi} style={[styles.historyScore, tBody, { color: pi === 0 ? theme.ink : theme.inkSoft }]}>
                {displayName(p.slot, p.name)} {p.total}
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
        <Text style={[styles.resetBtnText, tBody, { color: theme.cardRed }]}>Reset stats</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { paddingVertical: 8, paddingBottom: 20 },
  sectionLabel: {
    fontFamily: 'Outfit_600SemiBold', fontSize: 11, letterSpacing: 1.5,
    textTransform: 'uppercase', marginBottom: 9,
  },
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
});
