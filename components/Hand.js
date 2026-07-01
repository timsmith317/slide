// File: components/Hand.js
//
// SLIDE — the human's hand.
// ONE pan gesture owns the whole hand. It works out which card you grabbed from
// where you pressed, then drives that card directly. Doing it this way (instead
// of a gesture per card) means a neighbour layered in front can never steal the
// touch, and re-layering the dragged card mid-drag can't cancel the gesture —
// both of which were ending the hold early.
//
// Drag a card LEFT/RIGHT to reorder, UP to discard. The grabbed card follows
// your finger and slides UNDER the cards to its right (like a real fan), so the
// card in front shows where it'll drop — let go and it tucks in behind it. The
// other cards ease aside to open the gap. When laying down is allowed (after
// someone slides, on your final turn), TAP a card to stand it up/select it.
// Reorder is UI-only — the engine ignores hand order — so we keep a local id
// ordering and reconcile it whenever cards are drawn, discarded, or laid down.

import React, { useState, useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useDerivedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
  FadeOut,
} from 'react-native-reanimated';
import Card from './Card';

const DISCARD_THRESHOLD = 95;  // drag up this far to discard
const DRAG_SCALE = 1.05;       // subtle "picked up" growth so it still tucks cleanly
const GRAB_OFFSET = 8;         // px of movement before a drag (vs a tap) begins
const SETTLE = { damping: 26, stiffness: 320, overshootClamping: true }; // drop, no bounce
const SHUFFLE = { damping: 24, stiffness: 260 }; // neighbours easing aside
const Z_SELECTED = 900;        // a stood-up (lay-down) card floats above the fan

function HandCard({ card, index, cardW, step, marginLeft, selected,
                    grabbedId, grabbedIndex, dropIndex, tx, ty, grabScale }) {
  const lift = useSharedValue(0); // selection "stand up" offset
  useEffect(() => { lift.value = withSpring(selected ? -22 : 0, SETTLE); }, [selected]);

  // Make-room shuffle: every non-grabbed card slides one slot toward the gap so
  // there's an opening at the current target. The grabbed card hovers the gap.
  const shift = useDerivedValue(() => {
    const from = grabbedIndex.value;
    const to = dropIndex.value;
    let s = 0;
    if (from >= 0 && to >= 0 && from !== index) {
      if (to > from && index > from && index <= to) s = -step;      // slide left
      else if (to < from && index < from && index >= to) s = step;  // slide right
    }
    return withSpring(s, SHUFFLE);
  });

  const aStyle = useAnimatedStyle(() => {
    const isGrabbed = grabbedId.value === card.id;
    const from = grabbedIndex.value;
    const to = dropIndex.value;
    // A card's VISUAL slot after the make-room shift (not its raw index) is what
    // decides layering — otherwise a card dragged to the far right tucks behind
    // the old last card instead of landing in front of it.
    let slot = index;
    if (from >= 0 && to >= 0 && from !== index) {
      if (to > from && index > from && index <= to) slot = index - 1;
      else if (to < from && index < from && index >= to) slot = index + 1;
    }
    // Fan layering: each slot sits in front of the one to its left (slot*2).
    // Grabbed card: gap*2 - 1, i.e. just UNDER the card at the slot it's heading
    // for and everything right of it, but OVER everything to its left.
    let z;
    if (isGrabbed) {
      const gap = to >= 0 ? to : index;
      z = gap * 2 - 1;
    } else if (selected) {
      z = Z_SELECTED;
    } else {
      z = slot * 2;
    }
    return {
      zIndex: z,
      transform: [
        { translateX: isGrabbed ? tx.value : shift.value },
        { translateY: (isGrabbed ? ty.value : 0) + lift.value },
        { scale: isGrabbed ? grabScale.value : 1 },
      ],
    };
  });

  return (
    <Animated.View style={[{ marginLeft }, aStyle]} exiting={FadeOut.duration(140)}>
      <Card rank={card.rank} suit={card.suit} width={cardW} />
    </Animated.View>
  );
}

export default function Hand({ cards, cardW, overlap, canDiscard, discardGuard, selectable, selectedIds, onDiscard, onDiscardBlocked, onToggleSelect, dropActive, dragActive }) {
  const safeCards = Array.isArray(cards) ? cards : [];
  const [order, setOrder] = useState(() => safeCards.map((c) => c.id));
  const idKey = safeCards.map((c) => c.id).join(',');

  // Hand-wide drag state (one card at a time). grabbedId tracks the card by id
  // so it keeps following the finger across a reorder; grabbedIndex/dropIndex
  // drive the make-room shuffle and fan layering.
  const grabbedId = useSharedValue('');
  const grabbedIndex = useSharedValue(-1);
  const dropIndex = useSharedValue(-1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const grabScale = useSharedValue(1);
  const canDiscardSV = useSharedValue(canDiscard ? 1 : 0);
  const selectableSV = useSharedValue(selectable ? 1 : 0);
  const discardGuardSV = useSharedValue(discardGuard ? 1 : 0);

  useEffect(() => { canDiscardSV.value = canDiscard ? 1 : 0; }, [canDiscard]);
  useEffect(() => { selectableSV.value = selectable ? 1 : 0; }, [selectable]);
  useEffect(() => { discardGuardSV.value = discardGuard ? 1 : 0; }, [discardGuard]);

  useEffect(() => {
    setOrder((prev) => {
      const ids = safeCards.map((c) => c.id);
      const kept = prev.filter((id) => ids.includes(id));
      const added = ids.filter((id) => !kept.includes(id));
      return [...kept, ...added];
    });
  }, [idKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = {};
  safeCards.forEach((c) => { byId[c.id] = c; });
  const ordered = order.map((id) => byId[id]).filter(Boolean);
  const ids = ordered.map((c) => c.id);
  const step = Math.max(1, cardW - overlap);
  const count = ordered.length;
  const selSet = {};
  (selectedIds || []).forEach((id) => { selSet[id] = true; });

  // Any change to the set of cards (draw / discard / lay-down) cancels an
  // in-flight grab and clears its transforms.
  useEffect(() => {
    grabbedId.value = '';
    grabbedIndex.value = -1;
    dropIndex.value = -1;
    tx.value = 0;
    ty.value = 0;
    grabScale.value = 1;
    if (dragActive) dragActive.value = 0;
    if (dropActive) dropActive.value = 0;
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  const doReorder = (from, to) => {
    setOrder((prev) => {
      if (from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };
  const doDiscard = (id) => { if (id && onDiscard) onDiscard(id); };
  const doToggle = (id) => { if (id && onToggleSelect) onToggleSelect(id); };

  const pan = Gesture.Pan()
    .activeOffsetX([-GRAB_OFFSET, GRAB_OFFSET])
    .activeOffsetY([-GRAB_OFFSET, GRAB_OFFSET])
    .onStart((e) => {
      // Right card is on top, so the card under the press is the rightmost slot
      // whose left edge is left of the finger.
      let i = Math.floor(e.x / step);
      if (i < 0) i = 0;
      if (i > count - 1) i = count - 1;
      grabbedIndex.value = i;
      dropIndex.value = i;
      grabbedId.value = ids[i];
      tx.value = 0;
      ty.value = 0;
      grabScale.value = withSpring(DRAG_SCALE, { damping: 18, stiffness: 220 });
      if (dragActive) dragActive.value = 1;
    })
    .onUpdate((e) => {
      const from = grabbedIndex.value;
      if (from < 0) return;
      tx.value = e.translationX;
      ty.value = e.translationY;
      const inDiscard = canDiscardSV.value === 1 && e.translationY < -DISCARD_THRESHOLD;
      if (dropActive) dropActive.value = inDiscard ? 1 : 0;
      if (inDiscard) {
        dropIndex.value = from; // hold the gap home while aiming at the discard slot
      } else {
        let to = from + Math.round(e.translationX / step);
        if (to < 0) to = 0;
        if (to > count - 1) to = count - 1;
        dropIndex.value = to;
      }
    })
    .onEnd((e) => {
      const from = grabbedIndex.value;
      if (dropActive) dropActive.value = 0;
      if (from < 0) { if (dragActive) dragActive.value = 0; return; }
      if (canDiscardSV.value === 1 && e.translationY < -DISCARD_THRESHOLD) {
        if (discardGuardSV.value === 1) {
          // You still hold a layable meld — don't burn it. Snap the card home
          // and let the screen ask before discarding.
          if (onDiscardBlocked) runOnJS(onDiscardBlocked)(grabbedId.value);
          if (dragActive) dragActive.value = 0;
          ty.value = withSpring(0, SETTLE);
          grabScale.value = withSpring(1, SETTLE);
          tx.value = withSpring(0, SETTLE, (fin) => {
            if (fin) {
              grabbedId.value = '';
              grabbedIndex.value = -1;
              dropIndex.value = -1;
            }
          });
        } else {
          // Leave the card where you let go; the [count] effect clears grab state
          // when the engine removes it, and FadeOut handles the vanish.
          if (dragActive) dragActive.value = 0;
          runOnJS(doDiscard)(grabbedId.value);
        }
      } else {
        let to = from + Math.round(e.translationX / step);
        if (to < 0) to = 0;
        if (to > count - 1) to = count - 1;
        if (to !== from) {
          // Pre-compensate tx for the index change so the card stays put on
          // screen as the new order renders, then settles into the open gap.
          tx.value = tx.value - (to - from) * step;
          runOnJS(doReorder)(from, to);
          grabbedIndex.value = to;
          dropIndex.value = to;
        }
        ty.value = withSpring(0, SETTLE);
        grabScale.value = withSpring(1, SETTLE);
        tx.value = withSpring(0, SETTLE, (fin) => {
          if (fin) {
            grabbedId.value = '';
            grabbedIndex.value = -1;
            dropIndex.value = -1;
          }
        });
        if (dragActive) dragActive.value = 0;
      }
    });

  const tap = Gesture.Tap()
    .maxDistance(12)
    .onEnd((e) => {
      if (selectableSV.value !== 1) return;
      let i = Math.floor(e.x / step);
      if (i < 0) i = 0;
      if (i > count - 1) i = count - 1;
      runOnJS(doToggle)(ids[i]);
    });

  const gesture = Gesture.Race(tap, pan);

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.row}>
        {ordered.map((c, i) => (
          <HandCard
            key={c.id}
            card={c}
            index={i}
            cardW={cardW}
            step={step}
            marginLeft={i === 0 ? 0 : -overlap}
            selected={!!selSet[c.id]}
            grabbedId={grabbedId}
            grabbedIndex={grabbedIndex}
            dropIndex={dropIndex}
            tx={tx}
            ty={ty}
            grabScale={grabScale}
          />
        ))}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end' },
});