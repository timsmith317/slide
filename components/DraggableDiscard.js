// File: components/DraggableDiscard.js
//
// SLIDE — the top card of an opponent's discard pile, made draggable so it feels
// like you can pull it toward your hand to take it. Drag it any meaningful
// distance (or tap) to draw; it springs back if you let go in place. Only active
// when drawing is currently legal (your turn, draw phase).

import React, { useEffect } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
} from 'react-native-reanimated';
import Card from './Card';

const DRAW_THRESHOLD = 36; // px of drag that counts as "pull it off the pile"

export default function DraggableDiscard({ card, width, drawable, onDraw }) {
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scale = useSharedValue(1);
  const canSV = useSharedValue(drawable ? 1 : 0);

  useEffect(() => { canSV.value = drawable ? 1 : 0; }, [drawable]);
  // Reset position if the top card changes (drawn / replaced).
  useEffect(() => {
    tx.value = 0; ty.value = 0; scale.value = 1;
  }, [card ? card.id : null]); // eslint-disable-line react-hooks/exhaustive-deps

  const draw = () => onDraw && onDraw();

  const pan = Gesture.Pan()
    .onBegin(() => { if (canSV.value) scale.value = withSpring(1.06, { damping: 18, stiffness: 220 }); })
    .onUpdate((e) => {
      if (!canSV.value) return;
      tx.value = e.translationX;
      ty.value = e.translationY;
    })
    .onEnd((e) => {
      const dist = Math.sqrt(e.translationX * e.translationX + e.translationY * e.translationY);
      if (canSV.value && dist > DRAW_THRESHOLD) runOnJS(draw)();
      tx.value = withSpring(0, { damping: 20, stiffness: 240 });
      ty.value = withSpring(0, { damping: 20, stiffness: 240 });
      scale.value = withSpring(1, { damping: 20, stiffness: 240 });
    });

  const tap = Gesture.Tap().onEnd(() => { if (canSV.value) runOnJS(draw)(); });

  const gesture = Gesture.Race(pan, tap);

  const aStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={aStyle}>
        <Card rank={card.rank} suit={card.suit} width={width} />
      </Animated.View>
    </GestureDetector>
  );
}