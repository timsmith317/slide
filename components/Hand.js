// File: components/Hand.js
//
// SLIDE — the human's hand.
// Every card is absolutely positioned and eases its own translateX to its slot.
// ONE pan gesture owns the hand: it grabs the card you pressed at touch-DOWN and
// drives it directly. The grabbed card floats ON TOP, anchored to where you
// grabbed it (not to its slot), so it tracks your finger and never jumps. As you
// slide across a neighbour the order reorders LIVE — that neighbour eases to its
// final slot right away, at normal spacing — so on release nothing collapses: the
// card simply settles into the slot it's already hovering over.
//
// Drag LEFT/RIGHT to reorder, UP (or a fast flick up) to discard. When laying down
// is allowed, TAP a card to stand it up / select it. Reorder is UI-only — the
// engine ignores hand order — so we keep a local id ordering and reconcile it
// whenever cards are drawn, discarded, or laid down.

import React, { useState, useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  Easing,
  runOnJS,
  FadeOut,
} from 'react-native-reanimated';
import Card from './Card';

const CARD_ASPECT = 1.4;
// Lift bands (px, measured as how far UP you've dragged). A short lift drops the
// card onto the set-aside tray; a bigger lift (or an upward flick) discards. This
// lets the tray sit just above the hand without stealing the discard gesture.
const ASIDE_MIN = 55;          // lift at least this far to set a card aside
const ASIDE_MAX = 165;         // lift past this (or flick up) to discard instead
const FLICK_VELOCITY = 900;    // flick up faster than this (px/s) to discard
const DRAG_SCALE = 1.05;       // subtle "picked up" growth
const GRAB_OFFSET = 8;         // px of movement before a drag (vs a tap) begins
const SETTLE = { damping: 26, stiffness: 320, overshootClamping: true };
const DROP = { duration: 180, easing: Easing.out(Easing.cubic) };  // grabbed card settling home
const MOVE = { duration: 160, easing: Easing.out(Easing.cubic) };  // a neighbour easing to its new slot

// Which set-aside stack (if any) sits under window-x `x`. ranges is [{l,r,gi}];
// returns that stack's group index, or -1 for "none — start a new stack".
function groupAtX(ranges, x, y) {
  'worklet';
  if (!ranges) return -1;
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (x >= r.l && x <= r.r && (y == null || r.t == null || (y >= r.t && y <= r.b))) return r.gi;
  }
  return -1;
}

function HandCard({ card, index, cardW, step, selected, grabbedId, grabStartX, tx, ty, grabScale }) {
  const lift = useSharedValue(0);              // selection "stand up" offset
  const posX = useSharedValue(index * step);   // this card's resting slot x (starts put — no fly-in)
  useEffect(() => { lift.value = withSpring(selected ? -Math.round(cardW * 0.22) : 0, SETTLE); }, [selected, cardW]);
  useEffect(() => { posX.value = withTiming(index * step, MOVE); }, [index, step]); // ease to new slot on reorder

  const aStyle = useAnimatedStyle(() => {
    const isGrabbed = grabbedId.value === card.id;
    // Honour the fan layering while dragging sideways: the grabbed card sits at its
    // live slot (behind the card to its right, over the card to its left), so there's
    // no layer-snap on drop. Only lifting it up to discard pops it clearly on top.
    const liftedToDiscard = isGrabbed && ty.value < -20;
    return {
      zIndex: liftedToDiscard ? 999 : index * 2,
      transform: [
        // Grabbed: follow the finger from where it was grabbed. Else: rest at slot.
        { translateX: isGrabbed ? grabStartX.value + tx.value : posX.value },
        { translateY: (isGrabbed ? ty.value : 0) + lift.value },
        { scale: isGrabbed ? grabScale.value : 1 },
      ],
    };
  });

  return (
    <Animated.View style={[styles.card, aStyle]} exiting={FadeOut.duration(140)}>
      <Card rank={card.rank} suit={card.suit} width={cardW} />
    </Animated.View>
  );
}

export default function Hand({ cards, cardW, overlap, canDiscard, discardGuard, selectable, selectedIds, onDiscard, onDiscardBlocked, onToggleSelect, onSetAside, asideRanges, hoverGroup, trayActive, dropActive, dragActive, discardRect, trayRect }) {
  const safeCards = Array.isArray(cards) ? cards : [];
  const [order, setOrder] = useState(() => safeCards.map((c) => c.id));
  const idKey = safeCards.map((c) => c.id).join(',');

  const grabbedId = useSharedValue('');
  const grabbedIndex = useSharedValue(-1);   // the grabbed card's LIVE index (moves as it reorders)
  const grabStartIndex = useSharedValue(-1); // the index it was grabbed from (fixed)
  const grabStartX = useSharedValue(0);      // that index's slot x — the finger anchor
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const grabScale = useSharedValue(1);
  const grabY = useSharedValue(0);           // finger's offset from the grabbed card's TOP, so we
                                             // can place the card's top edge in window space mid-drag
  // Card under the finger at touch-DOWN, before the drag threshold can nudge it.
  const pendingGrab = useSharedValue(-1);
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
  const rowWidth = count > 0 ? (count - 1) * step + cardW : cardW;
  const cardH = cardW * CARD_ASPECT;         // for card-position discard detection
  // Discard / set-aside LIFT thresholds scale with card height. The fixed px values were tuned
  // for full-size portrait cards; a full 13-card landscape hand on the cover screen shrinks the
  // cards so much that the discard pile ends up less than 165px above the hand — so a drag up to
  // the pile fell just short of ASIDE_MAX and only a flick discarded. Scaling keeps the lift
  // reachable when cards are small; at full size liftScale=1 so portrait behaves exactly as before.
  const REF_CARD_H = 104;                                 // portrait full-card height the fixed thresholds were tuned at
  const liftScale = Math.min(1, (cardW * CARD_ASPECT) / REF_CARD_H);
  const asideMin = Math.round(ASIDE_MIN * liftScale);
  const asideMax = Math.round(ASIDE_MAX * liftScale);
  const selSet = {};
  (selectedIds || []).forEach((id) => { selSet[id] = true; });

  // Any change to the set of cards (draw / discard / lay-down) cancels an in-flight
  // grab and clears its transforms.
  useEffect(() => {
    grabbedId.value = '';
    grabbedIndex.value = -1;
    grabStartIndex.value = -1;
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
  // Card ids are numbers starting at 0 (the Ace of Spades is id 0), and the
  // "nothing grabbed" sentinel is '' — so test against the sentinel, NOT falsiness.
  // A plain `if (id && …)` would silently drop id 0 and make the A♠ un-discardable.
  const hasId = (id) => id !== '' && id != null;
  const doDiscard = (id) => { if (hasId(id) && onDiscard) onDiscard(id); };
  const doToggle = (id) => { if (hasId(id) && onToggleSelect) onToggleSelect(id); };
  const doSetAside = (id, gi, x, y) => { if (hasId(id) && onSetAside) onSetAside(id, gi, x, y); };

  const pan = Gesture.Pan()
    .activeOffsetX([-GRAB_OFFSET, GRAB_OFFSET])
    .activeOffsetY([-GRAB_OFFSET, GRAB_OFFSET])
    .onBegin((e) => {
      let i = Math.floor(e.x / step);
      if (i < 0) i = 0;
      if (i > count - 1) i = count - 1;
      pendingGrab.value = i;
      grabY.value = e.y;   // finger offset from the card's top (cards fill the row height, bottom-aligned)
    })
    .onStart(() => {
      const i = pendingGrab.value >= 0 ? pendingGrab.value : 0;
      grabbedIndex.value = i;
      grabStartIndex.value = i;
      grabStartX.value = i * step;
      grabbedId.value = ids[i];
      tx.value = 0;
      ty.value = 0;
      grabScale.value = withSpring(DRAG_SCALE, { damping: 22, stiffness: 240, overshootClamping: true });
      if (dragActive) dragActive.value = 1;
    })
    .onUpdate((e) => {
      const g = grabbedIndex.value;
      if (g < 0) return;
      tx.value = e.translationX;
      ty.value = e.translationY;
      const up = -e.translationY;
      const canDisc = canDiscardSV.value === 1;
      // Card-POSITION discard: the dragged card's top edge = finger window-Y minus where it was
      // grabbed. Arm the discard only when at least HALF the card's height overlaps the pile — the
      // pile sits right above the hand, so a looser test would fire on a sideways reorder at rest.
      // The big-lift (asideMax) path stays as a fallback until the rect is measured.
      let nearDiscard = false;
      const haveRect = !!(canDisc && discardRect && discardRect.value);
      if (haveRect) {
        const dr = discardRect.value;
        const cardTop = e.absoluteY - grabY.value;
        const ov = Math.min(cardTop + cardH, dr.y + dr.h) - Math.max(cardTop, dr.y); // vertical overlap px
        const marginX = cardW * 0.6;
        nearDiscard = ov >= cardH * 0.5 && e.absoluteX >= dr.x - marginX && e.absoluteX <= dr.x + dr.w + marginX;
      }
      // Distance-discard is only a fallback for when the pile rect isn't measured yet — once it
      // is, a big upward drag sets a card aside (not discard), so lifting onto the scratch tray
      // never reads as a discard. Discard then needs the pile itself or a flick.
      const inDiscard = nearDiscard || (canDisc && !haveRect && up >= asideMax);
      // With a measured tray band (two-row tablet tray), a card is "over the tray" whenever the
      // finger is at or above the band's bottom edge — so the LOWER row counts, where a pure lift
      // distance falls short. Otherwise use the lift threshold (phone single-row / landscape).
      const overAside = !inDiscard && onSetAside != null && (trayRect && trayRect.value ? e.absoluteY <= trayRect.value.bottom : up >= asideMin);
      if (trayActive) trayActive.value = overAside ? 1 : 0;
      if (dropActive) dropActive.value = inDiscard ? 1 : 0;
      // Highlight the stack the card would join (or none = new stack) as you hover.
      if (hoverGroup) hoverGroup.value = overAside ? groupAtX(asideRanges ? asideRanges.value : null, e.absoluteX, e.absoluteY) : -2;
      if (inDiscard || overAside) return; // lifting out (discard / set aside) — hold the order
      // Live reorder: as the finger crosses into a new slot, move the card there now
      // so the neighbour eases to its final position immediately.
      let target = grabStartIndex.value + Math.round(e.translationX / step);
      if (target < 0) target = 0;
      if (target > count - 1) target = count - 1;
      if (target !== g) {
        grabbedIndex.value = target;
        runOnJS(doReorder)(g, target);
      }
    })
    .onEnd((e) => {
      const g = grabbedIndex.value;
      if (dropActive) dropActive.value = 0;
      if (trayActive) trayActive.value = 0;
      if (hoverGroup) hoverGroup.value = -2;
      if (g < 0) { if (dragActive) dragActive.value = 0; return; }
      const up = -e.translationY;
      const flungUp = e.velocityY < -FLICK_VELOCITY && Math.abs(e.velocityY) > Math.abs(e.velocityX) && e.translationY < 0;
      const canDisc = canDiscardSV.value === 1;
      let nearDiscard = false;
      const haveRect = !!(canDisc && discardRect && discardRect.value);
      if (haveRect) {
        const dr = discardRect.value;
        const cardTop = e.absoluteY - grabY.value;
        const ov = Math.min(cardTop + cardH, dr.y + dr.h) - Math.max(cardTop, dr.y); // vertical overlap px
        const marginX = cardW * 0.6;
        nearDiscard = ov >= cardH * 0.5 && e.absoluteX >= dr.x - marginX && e.absoluteX <= dr.x + dr.w + marginX;
      }
      // Discard only on the pile itself or a flick up; the big-lift distance is a fallback for
      // before the pile rect is measured, so lifting a card onto the scratch tray never discards.
      const wantDiscard = canDisc && (nearDiscard || flungUp || (!haveRect && up >= asideMax));
      // Same tray-band test as the hover above: a drop anywhere in the band sets aside (lower row
      // included); the exact row is derived from dropY in setAsideOne. Fallback = lift threshold.
      const wantAside = !wantDiscard && onSetAside != null && (trayRect && trayRect.value ? e.absoluteY <= trayRect.value.bottom : up >= asideMin);
      if (wantDiscard) {
        if (discardGuardSV.value === 1) {
          // Hold a layable meld — don't burn it. Settle home; the screen asks first.
          if (onDiscardBlocked) runOnJS(onDiscardBlocked)(grabbedId.value);
          if (dragActive) dragActive.value = 0;
          const slotX = grabbedIndex.value * step;
          ty.value = withTiming(0, DROP);
          grabScale.value = withTiming(1, DROP);
          tx.value = withTiming(slotX - grabStartX.value, DROP, (fin) => {
            if (fin) { grabbedId.value = ''; grabbedIndex.value = -1; tx.value = 0; }
          });
        } else {
          if (dragActive) dragActive.value = 0;
          runOnJS(doDiscard)(grabbedId.value);
        }
      } else if (wantAside) {
        // Set the card aside onto the tray. It leaves the main hand (which re-renders
        // without it); clear the grab now so nothing is left floating.
        const sid = grabbedId.value;
        const gi = groupAtX(asideRanges ? asideRanges.value : null, e.absoluteX, e.absoluteY); // stack under the finger, or -1 = new
        const dropY = e.absoluteY;
        if (dragActive) dragActive.value = 0;
        grabScale.value = withTiming(1, DROP);
        ty.value = withTiming(0, DROP);
        tx.value = withTiming(0, DROP);
        grabbedId.value = ''; grabbedIndex.value = -1;
        runOnJS(doSetAside)(sid, gi, e.absoluteX, dropY);
      } else {
        // Order is already final (live reorder). Ease this card the last bit into
        // its slot; every other card is already placed, so nothing else moves.
        const slotX = grabbedIndex.value * step;
        ty.value = withTiming(0, DROP);
        grabScale.value = withTiming(1, DROP);
        tx.value = withTiming(slotX - grabStartX.value, DROP, (fin) => {
          if (fin) { grabbedId.value = ''; grabbedIndex.value = -1; tx.value = 0; }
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
      <View style={[styles.row, { width: rowWidth, height: Math.round(cardW * CARD_ASPECT) }]}>
        {ordered.map((c, i) => (
          <HandCard
            key={c.id}
            card={c}
            index={i}
            cardW={cardW}
            step={step}
            selected={!!selSet[c.id]}
            grabbedId={grabbedId}
            grabStartX={grabStartX}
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
  row: { position: 'relative' },
  card: { position: 'absolute', left: 0, bottom: 0 },
});
