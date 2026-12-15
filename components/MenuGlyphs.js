// File: components/MenuGlyphs.js → ~/Projects/slide/components/MenuGlyphs.js
//
// SLIDE — Duo control glyphs, built from bars like the hamburger so they stay
// crisp and match its weight. X = close/cancel; ‹ chevron = back; › chevron =
// forward (menu row affordance). Shared by the landscape control strip
// (TableScreen), the portrait menu header (MenuOverlay) and the menu rows.
// `scale` grows the whole glyph (e.g. 1.5 to match the enlarged tablet hamburger).

import React from 'react';
import { View, StyleSheet } from 'react-native';

export function CloseGlyph({ color, scale = 1 }) {
  const s = (v) => v * scale;
  return (
    <View style={[styles.glyphBox, { width: s(20), height: s(18) }]}>
      <View style={[styles.glyphBar, { backgroundColor: color, width: s(18), height: Math.max(2.2, s(2.2)), transform: [{ rotate: '45deg' }] }]} />
      <View style={[styles.glyphBar, { backgroundColor: color, width: s(18), height: Math.max(2.2, s(2.2)), transform: [{ rotate: '-45deg' }] }]} />
    </View>
  );
}

export function BackGlyph({ color, scale = 1 }) {
  const s = (v) => v * scale;
  return (
    <View style={[styles.glyphBox, { width: s(20), height: s(18) }]}>
      <View style={[styles.chevBar, { backgroundColor: color, left: s(4), width: s(11), height: Math.max(2.2, s(2.2)), top: s(4), transform: [{ rotate: '-45deg' }] }]} />
      <View style={[styles.chevBar, { backgroundColor: color, left: s(4), width: s(11), height: Math.max(2.2, s(2.2)), bottom: s(4), transform: [{ rotate: '45deg' }] }]} />
    </View>
  );
}

// Right-pointing chevron — a horizontal mirror of BackGlyph. Same thin bar weight,
// so a menu-row › reads as light as the back ‹ instead of a heavy font glyph.
export function ForwardGlyph({ color, scale = 1 }) {
  const s = (v) => v * scale;
  // Anchored on the RIGHT (own style, not chevBar which hardcodes left:4).
  const bar = { position: 'absolute', right: s(4), width: s(11), height: Math.max(2.2, s(2.2)), borderRadius: 2, backgroundColor: color };
  return (
    <View style={[styles.glyphBox, { width: s(20), height: s(18) }]}>
      <View style={[bar, { top: s(4), transform: [{ rotate: '45deg' }] }]} />
      <View style={[bar, { bottom: s(4), transform: [{ rotate: '-45deg' }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  glyphBox: { width: 20, height: 18, alignItems: 'center', justifyContent: 'center' },
  glyphBar: { position: 'absolute', width: 18, height: 2.2, borderRadius: 2 },
  chevBar: { position: 'absolute', left: 4, width: 11, height: 2.2, borderRadius: 2 },
});
