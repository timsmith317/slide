// File: components/Card.js
//
// SLIDE — Card face renderer (React Native / react-native-svg)
// Geometry ported 1:1 from the prototype's cardSVG()/jokerSVG().

import React from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { SUIT_DATA, NAT_H, JOKER_HAT, HAT } from '../lib/cards';
import { useTheme } from '../theme/theme';

const VB_W = 240;
const VB_H = 336;
const ASPECT = VB_H / VB_W; // 1.4

// One suit glyph, positioned/scaled exactly like suitGlyphPath() in the web build.
function SuitGlyph({ suit, cx, baseline, height, color }) {
  const d = SUIT_DATA[suit];
  const scale = height / NAT_H;
  const bboxCx = (d.xMin + d.xMax) / 2;
  const transform = `translate(${cx}, ${baseline}) scale(${scale}, ${-scale}) translate(${-bboxCx}, 0)`;
  return (
    <G transform={transform}>
      <Path d={d.d} fill={color} />
    </G>
  );
}

function NumberOrPipFace({ rank, suit, color, fontFamily }) {
  const rankSize = VB_W * 0.38;
  const rankBaseline = VB_H * 0.26;
  const rankX = VB_W * 0.1;

  const cornerH = rankSize * 0.73;
  const cornerScale = cornerH / NAT_H;
  const cornerW = (SUIT_DATA[suit].xMax - SUIT_DATA[suit].xMin) * cornerScale;
  const cornerCx = VB_W * 0.9 - cornerW / 2;

  // Center is always the large suit glyph now — including J/Q/K, which used to
  // show a big rank letter. The corner still carries the rank + small suit, so
  // face cards stay identifiable while the suit reads at a glance when fanned.
  const centerH = VB_W * 0.82 * 0.73;
  const centerBaseline = VB_H * 0.86;

  return (
    <>
      <SvgText
        x={rankX}
        y={rankBaseline}
        fontFamily={fontFamily}
        fontWeight="700"
        fontSize={rankSize}
        fill={color}
      >
        {rank}
      </SvgText>
      <SuitGlyph suit={suit} cx={cornerCx} baseline={rankBaseline} height={cornerH} color={color} />
      <SuitGlyph suit={suit} cx={VB_W / 2} baseline={centerBaseline} height={centerH} color={color} />
    </>
  );
}

function JokerLetters({ x, y, rot, color, fontFamily }) {
  const letterSize = 22;
  const letterGap = 22;
  const transform = `translate(${x}, ${y})${rot ? ` rotate(${rot})` : ''}`;
  return (
    <G transform={transform}>
      {['J', 'O', 'K', 'E', 'R'].map((l, i) => (
        <SvgText
          key={i}
          x={0}
          y={i * letterGap}
          textAnchor="middle"
          fontFamily={fontFamily}
          fontWeight="700"
          fontSize={letterSize}
          fill={color}
        >
          {l}
        </SvgText>
      ))}
    </G>
  );
}

function JokerFace({ theme, fontFamily }) {
  const resolve = (f) => (f === 'jokerInk' ? theme.jokerInk : f === 'jokerInkSoft' ? theme.jokerInkSoft : f);
  const hatScale = 0.09;
  const hatTop = VB_H / 2 - (HAT.H * hatScale) / 2;
  const hatTransform = `translate(${VB_W / 2}, ${hatTop}) scale(${hatScale}) translate(${-HAT.CX}, ${-HAT.TOP})`;
  return (
    <>
      <G transform={hatTransform}>
        {JOKER_HAT.map((el, i) =>
          el.type === 'rect' ? (
            <Rect key={i} x={el.x} y={el.y} width={el.w} height={el.h} fill={resolve(el.fill)} />
          ) : (
            <Path key={i} d={el.d} fill={resolve(el.fill)} />
          )
        )}
      </G>
      <JokerLetters x={VB_W * 0.085} y={VB_H * 0.1} rot={0} color={theme.jokerInk} fontFamily={fontFamily} />
      <JokerLetters x={VB_W * 0.915} y={VB_H * 0.9} rot={180} color={theme.jokerInk} fontFamily={fontFamily} />
    </>
  );
}

export default function Card({ rank, suit, width = 74, style, fontFamily = 'Outfit_700Bold' }) {
  const { theme } = useTheme();
  const height = width * ASPECT;
  const isRed = suit === 'H' || suit === 'D';
  const color = isRed ? theme.cardRed : theme.cardBlk;

  return (
    <View
      style={[
        styles.card,
        {
          width,
          height,
          backgroundColor: theme.card,
          borderColor: theme.line,
          borderRadius: width * 0.09,
          shadowColor: theme.shadow,
        },
        style,
      ]}
    >
      <Svg width={width} height={height} viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="xMidYMid meet">
        {rank === 'JOKER' ? (
          <JokerFace theme={theme} fontFamily={fontFamily} />
        ) : (
          <NumberOrPipFace rank={rank} suit={suit} color={color} fontFamily={fontFamily} />
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 4,
  },
});
