// File: components/MenuOverlay.js → ~/Projects/slide/components/MenuOverlay.js
//
// SLIDE — PORTRAIT / folded hamburger menu. A floating panel in the UPPER half of
// the screen (above the fold crease), with NO grey scrim so it reads as a pop-out
// over the board — just like the landscape in-tree panel. Duo-convention nav glyphs
// (✕ close, ‹ back) live in the top-right control strip, not in the panel. The body
// is the shared <MenuContent> so it never drifts from the landscape panel.

import React, { useState, useEffect } from 'react';
import { Modal, View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { useTheme } from '../theme/theme';
import MenuContent from './MenuContent';
import { CloseGlyph, BackGlyph } from './MenuGlyphs';

export default function MenuOverlay({
  visible, onClose, onNewGame, onReplayIntro, history, onResetStats,
  panelTop = 0, panelHeight = 0, panelLeft = 16, panelRight = 16, stripTop = 0, stripRight = 8, stripStep = 46,
  tablet = false, uik = 1,
}) {
  const { theme, mode, setMode, cardBack, setCardBack, playerNames, setPlayerNames, randomizeOrder, setRandomizeOrder } = useTheme();
  const { width } = useWindowDimensions();
  const [view, setView] = useState('menu');

  // Reset to the menu root each time it opens
  useEffect(() => {
    if (visible) setView('menu');
  }, [visible]);

  const padH = 16;
  const panelW = width - panelLeft - panelRight;
  const title = view === 'settings' ? 'Settings' : view === 'stats' ? 'Stats' : view === 'how' ? 'How to Play' : 'Menu';

  return (
    <Modal supportedOrientations={['portrait', 'landscape']} visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* Transparent catcher — dismiss on an outside tap, no grey dim, so the panel floats. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

      <View style={[styles.panel, {
        left: panelLeft, right: panelRight, top: panelTop, height: panelHeight,
        backgroundColor: theme.paper, borderColor: theme.line,
      }]}>
        <Text style={[styles.title, tablet && { fontSize: Math.round(24 * uik), paddingBottom: 10 }, { color: theme.ink }]} numberOfLines={1}>{title}</Text>
        <View style={[{ flex: 1, minHeight: 0, overflow: 'hidden' }, tablet && { paddingTop: Math.round(10 * uik) }]}>
          <MenuContent
            view={view}
            setView={setView}
            theme={theme}
            tablet={tablet}
            uik={uik}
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
            availW={panelW - padH * 2}
          />
        </View>
      </View>

      {/* Control strip (top-right): ✕ close, with ‹ back below it in a sub-view. */}
      <Pressable hitSlop={10} onPress={onClose} style={[styles.stripBtn, { top: stripTop, right: stripRight, backgroundColor: theme.card, borderColor: theme.line }]}>
        <CloseGlyph color={theme.ink} />
      </Pressable>
      {view !== 'menu' ? (
        <Pressable hitSlop={10} onPress={() => setView('menu')} style={[styles.stripBtn, { top: stripTop + stripStep, right: stripRight, backgroundColor: theme.card, borderColor: theme.line }]}>
          <BackGlyph color={theme.ink} />
        </Pressable>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.22, shadowRadius: 28, elevation: 16,
  },
  title: { fontFamily: 'Outfit_700Bold', fontSize: 17, paddingBottom: 6 },
  stripBtn: { position: 'absolute', zIndex: 60, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
});
