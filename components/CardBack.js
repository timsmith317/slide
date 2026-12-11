// File: components/CardBack.js
//
// SLIDE — renders a card back. The artwork is the prototype's exact SVG,
// drawn with react-native-svg's SvgXml so nothing had to be hand-ported.

import React from 'react';
import { View, Image, StyleSheet } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { CARD_BACKS, DEFAULT_BACK } from '../lib/cardBacks';
import { useTheme } from '../theme/theme';

// These backs are heavy (clip-path / <symbol>+<use> tiling) and render
// unreliably via SvgXml, so they ship as crisp rasterized PNGs instead.
const BACK_IMAGES = {
  D: require('../assets/backs/D.png'),
  H10: require('../assets/backs/H10.png'),
};

export default function CardBack({ id, width = 74, style, shadow = true }) {
  const { theme, cardBack } = useTheme();
  const backId = id || cardBack || DEFAULT_BACK;
  const back = CARD_BACKS[backId] || CARD_BACKS[DEFAULT_BACK];
  const height = width * 1.4;

  return (
    <View
      style={[
        styles.wrap,
        {
          width,
          height,
          borderRadius: width * 0.09,
          shadowColor: shadow ? theme.shadow : 'transparent',
          shadowOpacity: shadow ? 0.5 : 0,
        },
        style,
      ]}
    >
      {BACK_IMAGES[backId] ? (
        <Image source={BACK_IMAGES[backId]} style={{ width, height }} resizeMode="stretch" />
      ) : (
        <SvgXml xml={back.svg} width={width} height={height} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 8,
    elevation: 4,
  },
});