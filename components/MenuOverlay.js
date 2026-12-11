// File: components/MenuOverlay.js → ~/Projects/slide/components/MenuOverlay.js
//
// SLIDE — PORTRAIT / folded hamburger menu: a bottom sheet with a text header
// (‹ Menu · title · Done). The scrollable body is the shared <MenuContent> so it
// never drifts from the landscape in-tree panel. Landscape uses its own in-tree
// panel + vertical control strip (see TableScreen), not this sheet.

import React, { useState, useEffect } from 'react';
import { Modal, View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/theme';
import MenuContent from './MenuContent';

export default function MenuOverlay({ visible, onClose, onNewGame, onReplayIntro, history, onResetStats }) {
  const { theme, mode, setMode, cardBack, setCardBack, playerNames, setPlayerNames, randomizeOrder, setRandomizeOrder } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [view, setView] = useState('menu');

  // Reset to the menu root each time it opens
  useEffect(() => {
    if (visible) setView('menu');
  }, [visible]);

  const sheetPad = 20;

  return (
    <Modal supportedOrientations={['portrait', 'landscape']} visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: theme.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: theme.paper, paddingBottom: insets.bottom + 16, borderColor: theme.line }]}>
        {/* Header */}
        <View style={styles.header}>
          {view !== 'menu' ? (
            <Pressable hitSlop={10} onPress={() => setView('menu')} style={styles.headerBtn}>
              <Text style={[styles.headerBtnText, { color: theme.inkSoft }]}>‹ Menu</Text>
            </Pressable>
          ) : (
            <View style={styles.headerBtn} />
          )}
          <Text style={[styles.title, { color: theme.ink }]}>{view === 'settings' ? 'Settings' : view === 'stats' ? 'Stats' : view === 'how' ? 'How to Play' : 'Menu'}</Text>
          <Pressable hitSlop={10} onPress={onClose} style={[styles.headerBtn, styles.headerBtnRight]}>
            <Text style={[styles.headerBtnText, { color: theme.inkSoft }]}>Done</Text>
          </Pressable>
        </View>

        <MenuContent
          view={view}
          setView={setView}
          theme={theme}
          mode={mode}
          setMode={setMode}
          cardBack={cardBack}
          setCardBack={setCardBack}
          playerNames={playerNames}
          setPlayerNames={setPlayerNames}
          randomizeOrder={randomizeOrder}
          setRandomizeOrder={setRandomizeOrder}
          onNewGame={onNewGame}
          onReplayIntro={onReplayIntro}
          history={history}
          onResetStats={onResetStats}
          onClose={onClose}
          availW={width - sheetPad * 2}
        />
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
});
