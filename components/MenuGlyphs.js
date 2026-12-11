// File: components/MenuGlyphs.js → ~/Projects/slide/components/MenuGlyphs.js
//
// SLIDE — Duo control glyphs, built from bars like the hamburger so they stay
// crisp and match its weight. X = close/cancel; ‹ chevron = back. Shared by the
// landscape control strip (TableScreen) and the portrait menu header (MenuOverlay).

import React from 'react';
import { View, StyleSheet } from 'react-native';

export function CloseGlyph({ color }) {
  return (
    <View style={styles.glyphBox}>
      <View style={[styles.glyphBar, { backgroundColor: color, transform: [{ rotate: '45deg' }] }]} />
      <View style={[styles.glyphBar, { backgroundColor: color, transform: [{ rotate: '-45deg' }] }]} />
    </View>
  );
}

export function BackGlyph({ color }) {
  return (
    <View style={styles.glyphBox}>
      <View style={[styles.chevBar, { backgroundColor: color, top: 4, transform: [{ rotate: '-45deg' }] }]} />
      <View style={[styles.chevBar, { backgroundColor: color, bottom: 4, transform: [{ rotate: '45deg' }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  glyphBox: { width: 20, height: 18, alignItems: 'center', justifyContent: 'center' },
  glyphBar: { position: 'absolute', width: 18, height: 2.2, borderRadius: 2 },
  chevBar: { position: 'absolute', left: 4, width: 11, height: 2.2, borderRadius: 2 },
});
