// File: components/MenuOverlay.js
//
// SLIDE — hamburger menu + settings.
// A bottom sheet that shows the nav menu, or the settings panel
// (Appearance: System/Light/Dark, and the card-back picker).

import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, THEME_MODES, alpha } from '../theme/theme';
import { BACK_ORDER, CARD_BACKS } from '../lib/cardBacks';
import CardBack from './CardBack';

const MODE_LABELS = { system: 'System', light: 'Light', dark: 'Dark' };

export default function MenuOverlay({ visible, onClose, onNewGame, onReplayIntro }) {
  const { theme, mode, setMode, cardBack, setCardBack } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [view, setView] = useState('menu');

  // Reset to the menu root each time it opens
  useEffect(() => {
    if (visible) setView('menu');
  }, [visible]);

  const backCols = 3;
  const gridGap = 12;
  const sheetPad = 20;
  const backW = (width - sheetPad * 2 - gridGap * (backCols - 1)) / backCols;

  return (
    <Modal supportedOrientations={['landscape']} visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: theme.overlay }]} onPress={onClose} />
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.paper, paddingBottom: insets.bottom + 16, borderColor: theme.line },
        ]}
      >
        {/* Header */}
        <View style={styles.header}>
          {view === 'settings' ? (
            <Pressable hitSlop={10} onPress={() => setView('menu')} style={styles.headerBtn}>
              <Text style={[styles.headerBtnText, { color: theme.inkSoft }]}>‹ Menu</Text>
            </Pressable>
          ) : (
            <View style={styles.headerBtn} />
          )}
          <Text style={[styles.title, { color: theme.ink }]}>
            {view === 'settings' ? 'Settings' : 'Menu'}
          </Text>
          <Pressable hitSlop={10} onPress={onClose} style={[styles.headerBtn, styles.headerBtnRight]}>
            <Text style={[styles.headerBtnText, { color: theme.inkSoft }]}>Done</Text>
          </Pressable>
        </View>

        {view === 'menu' ? (
          <View style={styles.menuList}>
            {[
              {
                key: 'new',
                label: 'New Game',
                live: true,
                action: () =>
                  Alert.alert('Start a new game?', 'This ends your current game.', [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'New Game',
                      style: 'destructive',
                      onPress: () => { onClose(); onNewGame && onNewGame(); },
                    },
                  ]),
              },
              { key: 'settings', label: 'Settings', action: () => setView('settings'), live: true },
              { key: 'how', label: 'How to Play', action: null, live: false },
              { key: 'stats', label: 'Stats', action: null, live: false },
            ].map((row) => (
              <Pressable
                key={row.key}
                disabled={!row.live}
                onPress={row.action}
                style={[styles.menuRow, { borderColor: theme.line }]}
              >
                <Text style={[styles.menuLabel, { color: row.live ? theme.ink : theme.inkSoft }]}>
                  {row.label}
                </Text>
                <Text style={[styles.menuChevron, { color: theme.inkSoft }]}>
                  {row.live ? '›' : 'Soon'}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.settingsBody} showsVerticalScrollIndicator={false}>
            {/* Appearance */}
            <Text style={[styles.sectionLabel, { color: theme.inkSoft }]}>Appearance</Text>
            <View style={[styles.segment, { borderColor: theme.line, backgroundColor: theme.card }]}>
              {THEME_MODES.map((m) => {
                const active = mode === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setMode(m)}
                    style={[styles.segmentBtn, active && { backgroundColor: theme.ink }]}
                  >
                    <Text
                      style={[styles.segmentText, { color: active ? theme.paper : theme.inkSoft }]}
                    >
                      {MODE_LABELS[m]}
                    </Text>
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
                    style={[
                      styles.backCell,
                      {
                        width: backW,
                        borderColor: selected ? theme.accent : 'transparent',
                        backgroundColor: selected ? alpha(theme.accent, 10) : 'transparent',
                      },
                    ]}
                  >
                    <CardBack id={id} width={backW - 20} shadow={false} />
                    <Text style={[styles.backName, { color: selected ? theme.accent : theme.inkSoft }]}>
                      {CARD_BACKS[id].name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* About (temporary home for the intro replay) */}
            <Text style={[styles.sectionLabel, { color: theme.inkSoft, marginTop: 26 }]}>About</Text>
            <Pressable
              onPress={() => {
                onClose();
                // The menu is a Modal (native layer above the app), so the splash
                // would otherwise play hidden behind the closing sheet. Let it
                // dismiss first, then fire.
                if (onReplayIntro) setTimeout(onReplayIntro, 400);
              }}
              style={({ pressed }) => [
                styles.aboutBtn,
                { borderColor: theme.line, backgroundColor: pressed ? theme.card : 'transparent' },
              ]}
            >
              <Text style={[styles.aboutBtnText, { color: theme.ink }]}>Replay intro animation</Text>
              <Text style={[styles.aboutBtnChevron, { color: theme.inkSoft }]}>›</Text>
            </Pressable>
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject },
  sheet: {
    position: 'absolute',
    left: 0, right: 0, bottom: 0,
    maxHeight: '88%',
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  headerBtn: { minWidth: 64 },
  headerBtnRight: { alignItems: 'flex-end' },
  headerBtnText: { fontFamily: 'Outfit_600SemiBold', fontSize: 15 },
  title: { fontFamily: 'Outfit_700Bold', fontSize: 18 },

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
